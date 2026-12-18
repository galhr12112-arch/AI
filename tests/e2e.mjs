// End-to-end test: drives the real built app in Chromium (iPhone viewport)
// against a real server with a fresh database. Only the AI model is replaced
// by the deterministic fixture analyzer (NODE_ENV=test), and Stripe webhooks
// are signed with a test secret exactly like Stripe signs them.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import Stripe from "stripe";

// Use the project's Playwright if installed, else the machine-wide one.
const { chromium, devices } = await import("playwright").catch(() => createRequire(import.meta.url)("playwright"));

const PORT = 8899;
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SHOTS_DIR ?? path.resolve("screenshots");
const WEBHOOK_SECRET = "whsec_e2e_secret";
fs.mkdirSync(SHOTS, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "forkcast-e2e-"));

// ---------- a real PNG "meal photo" generated on the fly ----------
function mealPng(w = 320, h = 240) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const dx = x - w / 2, dy = y - h / 2;
      const d = Math.sqrt(dx * dx + dy * dy);
      let c = [120, 90, 60]; // table
      if (d < 110) c = [245, 245, 240]; // plate
      if (d < 90 && dx < 0) c = [250, 250, 245]; // rice
      if (d < 90 && dx >= 0 && dy < 0) c = [200, 150, 90]; // chicken
      if (d < 90 && dx >= 0 && dy >= 0) c = [60, 140, 60]; // broccoli
      raw.set(c, y * (w * 3 + 1) + 1 + x * 3);
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// ---------- a fake camera that films an EAN-13 barcode ----------
// Chromium plays this Y4M file as its camera, so the real in-browser decoder runs.
function ean13Y4m(code, file, w = 640, h = 480) {
  const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
  const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
  const R = L.map((p) => [...p].map((b) => (b === "0" ? "1" : "0")).join(""));
  const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
  const d = [...code].map(Number);
  let bits = "101";
  for (let i = 1; i <= 6; i++) bits += (PARITY[d[0]][i - 1] === "L" ? L : G)[d[i]];
  bits += "01010";
  for (let i = 7; i <= 12; i++) bits += R[d[i]];
  bits += "101";
  const module = 4, left = Math.floor((w - bits.length * module) / 2);
  const Y = Buffer.alloc(w * h, 255);
  for (let y = Math.floor(h * 0.3); y < Math.floor(h * 0.7); y++)
    for (let i = 0; i < bits.length; i++) if (bits[i] === "1") Y.fill(0, y * w + left + i * module, y * w + left + (i + 1) * module);
  const UV = Buffer.alloc((w / 2) * (h / 2) * 2, 128);
  const frame = Buffer.concat([Buffer.from("FRAME\n"), Y, UV]);
  fs.writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${w} H${h} F10:1 Ip A1:1 C420jpeg\n`), ...Array(10).fill(frame)]));
}
const CAMERA = path.join(tmp, "barcode.y4m");
ean13Y4m("5901234123457", CAMERA);

// ---------- server ----------
const server = spawn(process.execPath, ["--import", "tsx", "server/index.ts"], {
  env: {
    ...process.env,
    NODE_ENV: "test",
    FORKCAST_TEST_ANALYZER: "1",
    FORKCAST_TEST_BARCODE: "1",
    PORT: String(PORT),
    DATABASE_PATH: path.join(tmp, "e2e.db"),
    FREE_DAILY_SCANS: "2",
    STRIPE_SECRET_KEY: "sk_test_e2e_offline",
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    STRIPE_PRICE_MONTHLY: "price_month_e2e",
    STRIPE_PRICE_YEARLY: "price_year_e2e",
    APP_URL: BASE,
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));
for (let i = 0; i < 100; i++) {
  try {
    if ((await fetch(`${BASE}/api/health`)).ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 100));
}

const browser = await chromium.launch({ channel: "chromium", args: ["--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${CAMERA}`] });
const context = await browser.newContext({ ...devices["iPhone 13"], permissions: ["camera"] });
const page = await context.newPage();
const consoleErrors = [];
page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && consoleErrors.push(m.text()));
page.on("pageerror", (e) => consoleErrors.push(String(e)));
// Every failing API call must be one the test deliberately triggers.
const EXPECTED_API_ERRORS = [/404 GET \/api\/barcode\/40000000/, /401 GET \/api\/me/, /400 POST \/api\/auth\/signup/, /401 POST \/api\/auth\/login/, /502 POST \/api\/billing\/checkout/];
const unexpectedApi = [];
page.on("response", async (r) => {
  if (r.status() < 400 || !r.url().includes("/api/")) return;
  const line = `${r.status()} ${r.request().method()} ${r.url().replace(BASE, "")} ${await r.text().catch(() => "")}`;
  if (!EXPECTED_API_ERRORS.some((re) => re.test(line))) unexpectedApi.push(line);
});

let step = 0;
const shot = async (name) => (await page.waitForTimeout(450), page.screenshot({ path: path.join(SHOTS, `${String(++step).padStart(2, "0")}-${name}.png`), fullPage: false }));
const passed = [];
async function check(name, fn) {
  try {
    await fn();
    passed.push(name);
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.log(`  ✗ ${name}`);
    await shot(`FAIL-${name.replace(/\W+/g, "-")}`);
    throw e;
  }
}
const local = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const api = (method, url, body) =>
  page.evaluate(
    async ([method, url, body]) => {
      const r = await fetch(url, { method, headers: { "content-type": "application/json", "x-forkcast": "1" }, body: body ? JSON.stringify(body) : undefined });
      return { status: r.status, body: await r.text() };
    },
    [method, url, body],
  );

try {
  await check("landing page renders", async () => {
    await page.goto(BASE);
    await page.getByRole("heading", { name: /Snap it\. Fix it\./ }).waitFor();
    await shot("landing");
  });

  await check("sign up validates and creates account", async () => {
    await page.getByLabel("Email").fill("maya@example.com");
    await page.getByLabel("Password").fill("short");
    await page.getByRole("button", { name: "Get started free" }).click();
    await page.getByRole("alert").filter({ hasText: /8 characters/ }).waitFor();
    await page.getByLabel("First name (optional)").fill("Maya");
    await page.getByLabel("Password").fill("a-strong-password");
    await page.getByRole("button", { name: "Get started free" }).click();
    await page.getByRole("heading", { name: "What's your goal?" }).waitFor();
  });

  await check("onboarding builds a safe plan", async () => {
    await page.getByRole("button", { name: /Lose weight/ }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("radio", { name: "kg / cm" }).click();
    await page.getByRole("radio", { name: "Female" }).click();
    await page.getByLabel("Year of birth").fill("1993");
    await page.getByLabel("Height (cm)").fill("165");
    await page.getByLabel("Current weight (kg)").fill("74");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: /Lightly active/ }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Goal weight (kg)").fill("66");
    await page.getByRole("button", { name: /Steady/ }).click();
    await page.getByRole("button", { name: "See my plan" }).click();
    await page.locator(".plan-kcal").waitFor();
    const kcal = Number((await page.locator(".plan-kcal").innerText()).replace(/\D/g, ""));
    assert.ok(kcal >= 1200 && kcal < 2200, `plan kcal ${kcal}`);
    await shot("plan");
    await page.getByRole("button", { name: "Start tracking" }).click();
    await page.getByRole("heading", { name: "Today" }).waitFor();
    await shot("today-empty");
  });

  await check("search and log a food", async () => {
    await page.getByRole("button", { name: "Add to Breakfast" }).click();
    await page.getByRole("tab", { name: "Search" }).click();
    await page.getByLabel("Search foods").fill("greek yogurt");
    await page.getByRole("button", { name: /Greek yogurt, plain nonfat/ }).click();
    await page.getByRole("radio", { name: "Grams" }).click();
    await page.getByLabel("Grams").fill("200");
    await page.getByRole("button", { name: "Add 118 kcal" }).click();
    await page.getByText("Logged to breakfast.").waitFor();
    await page.locator("section", { has: page.locator("#meal-breakfast") }).getByText("118 kcal").waitFor();
  });

  await check("barcode: camera scan finds a product and logs it; unknown code explains", async () => {
    await page.getByRole("button", { name: "Add to Snacks" }).click();
    await page.getByRole("radio", { name: "Barcode" }).click();
    await page.getByRole("button", { name: /Scan a barcode/ }).click();
    await page.getByRole("heading", { name: "Protein yogurt, vanilla" }).waitFor({ timeout: 15000 });
    await page.getByText("Test Dairy").waitFor();
    await shot("barcode-product");
    await page.getByRole("button", { name: "Add 132 kcal" }).click();
    await page.getByText("Logged to snacks.").waitFor();
    await page.locator("section", { has: page.locator("#meal-snack") }).getByText("132 kcal").waitFor();

    await page.getByRole("button", { name: "Add to Snacks" }).click();
    await page.getByRole("radio", { name: "Barcode" }).click();
    await page.getByLabel("Or type the number under the barcode").fill("40000000");
    await page.getByRole("button", { name: "Look up" }).click();
    await page.getByRole("alert").getByText(/couldn't find product 40000000/).waitFor();
    await page.getByRole("button", { name: "Close" }).first().click();
  });

  await check("photo scan -> review -> adjust -> correct -> log", async () => {
    await page.getByRole("button", { name: "Add to Lunch" }).click();
    await page.getByRole("tab", { name: "Scan" }).click();
    await page.getByRole("radio", { name: "Meal photo" }).click();
    await page.getByTestId("camera-input").setInputFiles({ name: "lunch.png", mimeType: "image/png", buffer: mealPng() });
    await page.getByAltText("Your meal").waitFor();
    await page.getByRole("button", { name: "Analyze meal" }).click();
    await page.getByRole("heading", { name: "Review your meal" }).waitFor();
    await page.getByText("Grilled chicken breast").waitFor();
    // 248 + 208 + 28 + 120 (oil: likely=yes) = 604
    assert.match(await page.locator(".review-total").innerText(), /604/);
    await shot("scan-review");
    // Say no to the oil question -> 484
    await page.getByRole("radio", { name: "No" }).first().click();
    assert.match(await page.locator(".review-total").innerText(), /484/);
    // Correct in plain words (free) -> rice removed, two chicken pieces
    await page.getByPlaceholder(/no rice/).fill("no rice, it was 2 chicken breasts");
    await page.getByRole("button", { name: "Fix" }).click();
    await page.getByText("Estimate updated.").waitFor();
    assert.equal(await page.locator(".review-items li").count(), 2);
    // Halve broccoli with the slider (80 g -> 40 g)
    await page.getByLabel("Broccoli grams").fill("40");
    assert.match(await page.locator(".ri-grams").nth(1).innerText(), /40 g/);
    await page.getByLabel("Save to my meals").check();
    await page.getByRole("button", { name: /^Log \d+ kcal to lunch/ }).click();
    await page.getByText(/Logged \d+ kcal to lunch/).waitFor();
    const lunchSec = page.locator("section", { has: page.locator("#meal-lunch") });
    await lunchSec.getByText("630 kcal").waitFor();
    const lunch = await lunchSec.innerText();
    assert.match(lunch, /Grilled chicken breast/);
    assert.match(lunch, /Broccoli/);
    assert.doesNotMatch(lunch, /White rice/);
    // 496 chicken + 14 broccoli + 120 oil (default yes after correction) = 630
    assert.match(lunch, /630 kcal/);
    assert.match(await page.locator(".quota").innerText(), /1 of 2 free AI scans left/);
    await shot("today-logged");
  });

  await check("describe a meal, then hit the free limit -> paywall", async () => {
    await page.getByRole("button", { name: "Add to Dinner" }).click();
    await page.getByRole("tab", { name: "Describe" }).click();
    await page.getByLabel("Describe what you ate").fill("salmon with rice and broccoli");
    await page.getByRole("button", { name: "Estimate nutrition" }).click();
    await page.getByRole("heading", { name: "Review your meal" }).waitFor();
    await page.getByRole("button", { name: /^Log \d+ kcal to dinner/ }).click();
    await page.getByText(/Logged \d+ kcal to dinner/).waitFor();
    assert.match(await page.locator(".quota").innerText(), /Free AI scans used/);
    await page.getByRole("button", { name: "Add to Snacks" }).click();
    await page.getByRole("tab", { name: "Describe" }).click();
    await page.getByLabel("Describe what you ate").fill("an apple");
    await page.getByRole("button", { name: "Unlock unlimited scans" }).click();
    await page.getByRole("heading", { name: "Know where you're headed." }).waitFor();
    await page.getByRole("button", { name: "Start 7-day free trial" }).waitFor();
    await shot("paywall");
    // Checkout reaches Stripe for real; offline it must fail gracefully, not crash.
    await page.getByRole("button", { name: "Start 7-day free trial" }).click();
    await page.getByText(/couldn't reach our payment provider/).waitFor({ timeout: 30000 });
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").first().getByRole("button", { name: "Close" }).click();
  });

  await check("saved meal re-logs in one tap", async () => {
    await page.getByRole("button", { name: "Add to Snacks" }).click();
    await page.getByRole("tab", { name: "Saved" }).click();
    await page.getByRole("button", { name: /Chicken rice bowl/ }).first().click();
    await page.getByText("Logged to snacks.").waitFor();
    await page.locator("section", { has: page.locator("#meal-snack") }).getByText("Grilled chicken breast").waitFor();
  });

  await check("quick add, edit portion, delete entry", async () => {
    await page.getByRole("button", { name: "Add to Snacks" }).click();
    await page.getByRole("tab", { name: "Quick" }).click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Name").fill("Office cake");
    await dlg.getByRole("spinbutton", { name: "Calories" }).fill("350");
    await dlg.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("button", { name: /Office cake/ }).click();
    await page.getByRole("button", { name: "Less" }).click();
    await page.getByRole("button", { name: "Less" }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.getByRole("button", { name: /Office cake.*175/ }).waitFor();
    await page.getByRole("button", { name: /Office cake/ }).click();
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByText("Removed Office cake.").waitFor();
    assert.equal(await page.getByRole("button", { name: /Office cake/ }).count(), 0);
  });

  await check("water tracking persists", async () => {
    await page.getByRole("button", { name: "Add a glass of water" }).click();
    await page.getByRole("button", { name: "Add a glass of water" }).click();
    await page.waitForTimeout(300);
    await page.reload();
    await page.getByText(/0\.50 \/ /).waitFor();
  });

  await check("copy yesterday's meal", async () => {
    await page.getByRole("button", { name: "Previous day" }).click();
    await page.getByRole("heading", { name: "Yesterday" }).waitFor();
    await page.getByRole("button", { name: "Copy yesterday's breakfast" }).click();
    await page.getByText("Nothing logged for breakfast yesterday.").waitFor();
    await page.getByRole("button", { name: "Next day" }).click();
    await page.getByRole("heading", { name: "Today" }).waitFor();
  });

  await check("progress: log weight, forecast locked on Free", async () => {
    // Seed 3 weeks of history so trend + adaptive estimate have data.
    const today = new Date();
    for (let i = 21; i >= 1; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const date = local(d);
      await api("PUT", `/api/weights/${date}`, { kg: Math.round((74 - (21 - i) * 0.07 + (i % 3 === 0 ? 0.4 : -0.1)) * 10) / 10 });
      await api("POST", "/api/entries", { entries: [{ date, meal: "lunch", name: "Typical day", kcal: 1650 + (i % 4) * 60, protein: 95, carbs: 170, fat: 55, source: "quick" }] });
    }
    await page.getByRole("button", { name: "Progress" }).click();
    await page.getByRole("heading", { name: "Progress" }).waitFor();
    await page.getByLabel("Today's weight in kg").fill("72.4");
    await page.getByRole("button", { name: /^(Log|Update)$/ }).click();
    await page.getByText("Weight logged.").waitFor();
    await page.getByRole("button", { name: "Unlock your forecast" }).waitFor();
    await page.locator(".chart svg").first().hover({ position: { x: 200, y: 60 } });
    await page.locator(".tooltip").first().waitFor();
    await shot("progress-free");
    await page.getByRole("button", { name: "Show all weigh-ins" }).click();
    assert.ok((await page.locator(".data-table tbody tr").count()) >= 22);
  });

  await check("subscription webhook unlocks Pro everywhere", async () => {
    const me = JSON.parse((await api("GET", "/api/me")).body);
    const now = Math.floor(Date.now() / 1000);
    const event = {
      id: "evt_e2e_1",
      object: "event",
      type: "customer.subscription.created",
      data: {
        object: {
          id: "sub_e2e",
          object: "subscription",
          customer: "cus_e2e",
          status: "trialing",
          cancel_at_period_end: false,
          trial_end: now + 7 * 86400,
          metadata: { user_id: String(me.id) },
          items: { data: [{ current_period_end: now + 7 * 86400, price: { recurring: { interval: "year" } } }] },
        },
      },
    };
    const payload = JSON.stringify(event);
    const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
    const r = await fetch(`${BASE}/api/billing/webhook`, { method: "POST", headers: { "content-type": "application/json", "stripe-signature": header }, body: payload });
    assert.equal(r.status, 200);
    await page.reload();
    await page.getByRole("button", { name: "Progress" }).click();
    await page.getByRole("heading", { name: "Forecast" }).waitFor();
    await page.getByRole("heading", { name: "Your metabolism" }).waitFor();
    await page.getByRole("heading", { name: "This week" }).waitFor();
    assert.match(await page.locator(".forecast-card").innerText(), /reach|goal/i);
    await shot("progress-pro");
    await page.locator(".forecast-card").scrollIntoViewIfNeeded();
    await shot("progress-pro-insights");
    await page.getByRole("button", { name: "Today" }).click();
    await page.getByText("Fiber", { exact: true }).waitFor();
    await page.getByText(/Pro trial ends/).waitFor();
    assert.equal(await page.locator(".quota").count(), 0, "Pro has no scan quota");
    await shot("today-pro");
  });

  await check("settings: membership, units, export, dark mode", async () => {
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByText(/Free trial until/).waitFor();
    await page.getByRole("button", { name: "Manage billing or cancel" }).waitFor();
    await shot("settings");
    const csv = await api("GET", "/api/export.csv");
    assert.match(csv.body, /Grilled chicken breast/);
    assert.match(csv.body, /weight,/);
    await page.getByRole("radio", { name: "Imperial" }).click();
    await page.getByText("Units updated.").waitFor();
    await page.getByRole("button", { name: "Progress" }).click();
    await page.getByText(/Trend 1\d\d(\.\d)? lb/).waitFor();
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("radio", { name: "Metric" }).click();
    await page.getByRole("radio", { name: "Dark" }).click();
    await page.getByRole("button", { name: "Today" }).click();
    await page.waitForTimeout(200);
    await shot("today-dark");
    await page.getByRole("button", { name: "Progress" }).click();
    await page.getByRole("heading", { name: "Forecast" }).waitFor();
    await shot("progress-dark");
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("radio", { name: "Light" }).click();
  });

  await check("edit plan round-trip", async () => {
    await page.getByRole("button", { name: "Edit" }).click();
    await page.getByRole("heading", { name: "What's your goal?" }).waitFor();
    await page.getByRole("button", { name: /Maintain weight/ }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: "Save plan" }).click();
    await page.getByText("Plan updated.").waitFor();
  });

  await check("sign out and back in", async () => {
    await page.getByRole("button", { name: "Settings" }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.getByRole("heading", { name: /Snap it/ }).waitFor();
    await page.getByRole("button", { name: "Sign in" }).first().click();
    await page.getByLabel("Email").fill("maya@example.com");
    await page.getByLabel("Password").fill("wrong-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).last().click();
    await page.getByText("Email or password is incorrect.").waitFor();
    await page.getByLabel("Password").fill("a-strong-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).last().click();
    await page.getByRole("heading", { name: "Today" }).waitFor();
  });

  await check("desktop layout", async () => {
    const desk = await browser.newPage({ viewport: { width: 1280, height: 860 } });
    await desk.goto(BASE);
    await desk.getByRole("heading", { name: /Snap it/ }).waitFor();
    await desk.screenshot({ path: path.join(SHOTS, `${String(++step).padStart(2, "0")}-desktop-landing.png`) });
    await desk.close();
  });

  assert.deepEqual(consoleErrors, [], "browser console errors");
  assert.deepEqual(unexpectedApi, [], "unexpected API errors");
  console.log(`\nE2E: ${passed.length} checks passed. Screenshots in ${SHOTS}`);
} catch (e) {
  console.error("\nE2E FAILED:", e.message);
  console.error("Console errors:", consoleErrors);
  console.error("Unexpected API errors:", unexpectedApi);
  console.error("Server log tail:\n", serverLog.slice(-3000));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
