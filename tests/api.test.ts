import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import Stripe from "stripe";
import { openDb } from "../server/db.js";
import { createApp } from "../server/app.js";
import { Billing } from "../server/billing.js";
import { FixtureAnalyzer } from "./fixtureAnalyzer.js";

const WEBHOOK_SECRET = "whsec_test_secret";
const db = openDb(":memory:");
const stripe = new Stripe("sk_test_offline_dummy");
const billing = new Billing(
  db,
  { secretKey: "sk_test_offline_dummy", webhookSecret: WEBHOOK_SECRET, priceMonthly: "price_m", priceYearly: "price_y", appUrl: "http://x", trialDays: 7 },
  stripe,
);
let server: Server;
let baseUrl = "";

before(async () => {
  const app = createApp({
    db,
    analyzer: new FixtureAnalyzer(),
    billing,
    freeDailyScans: 2,
    secureCookies: false,
    authAttemptsPer15Min: 1000,
    prices: { monthly: "$7.99", yearly: "$39.99", trialDays: 7 },
  });
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

class Client {
  cookie = "";
  async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(baseUrl + path, {
      method,
      headers: { "content-type": "application/json", "x-forkcast": "1", cookie: this.cookie, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    const text = await res.text();
    let json: any = text;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: res.status, body: json, headers: res.headers };
  }
}

const today = new Date().toISOString().slice(0, 10);
const profile = {
  sex: "female",
  birthYear: 1992,
  heightCm: 168,
  weightKg: 72,
  activity: "light",
  goal: "lose",
  paceKgPerWeek: 0.5,
  goalWeightKg: 65,
  units: "metric",
  customKcal: null,
};

async function newUser(email: string) {
  const c = new Client();
  const r = await c.req("POST", "/api/auth/signup", { email, password: "correct horse 1" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return c;
}

test("auth: signup, duplicate, login, logout, protected routes", async () => {
  const anon = new Client();
  assert.equal((await anon.req("GET", "/api/me")).status, 401);
  assert.equal((await anon.req("POST", "/api/auth/signup", { email: "bad", password: "x" })).status, 400);
  const c = await newUser("Ana@Example.com");
  const me = await c.req("GET", "/api/me");
  assert.equal(me.body.email, "ana@example.com");
  assert.equal(me.body.billing.pro, false);
  assert.equal(me.body.scans.remaining, 2);
  assert.equal((await new Client().req("POST", "/api/auth/signup", { email: "ana@example.com", password: "another pass" })).status, 409);
  const wrong = await new Client().req("POST", "/api/auth/login", { email: "ana@example.com", password: "nope nope" });
  assert.equal(wrong.status, 401);
  const c2 = new Client();
  assert.equal((await c2.req("POST", "/api/auth/login", { email: "ANA@example.com", password: "correct horse 1" })).status, 200);
  await c2.req("POST", "/api/auth/logout");
  assert.equal((await c2.req("GET", "/api/me")).status, 401);
});

test("csrf header required for mutations", async () => {
  const c = await newUser("csrf@example.com");
  const r = await c.req("PUT", "/api/profile", profile, { "x-forkcast": "" });
  assert.equal(r.status, 403);
});

test("profile, plan preview, and day view", async () => {
  const c = await newUser("plan@example.com");
  const preview = await c.req("POST", "/api/plan/preview", profile);
  assert.equal(preview.status, 200);
  assert.ok(preview.body.kcal >= 1200);
  assert.equal((await c.req("PUT", "/api/profile", { ...profile, heightCm: 20 })).status, 400);
  assert.equal((await c.req("PUT", "/api/profile", profile)).status, 200);
  const day = await c.req("GET", `/api/day/${today}`);
  assert.equal(day.body.targets.kcal, preview.body.kcal);
  assert.equal(day.body.entries.length, 0);
  assert.equal((await c.req("GET", "/api/day/2026-13-01")).status, 400);
});

test("entries: create, update, delete, copy, recent, isolation", async () => {
  const c = await newUser("diary@example.com");
  await c.req("PUT", "/api/profile", profile);
  const created = await c.req("POST", "/api/entries", {
    entries: [
      { date: today, meal: "breakfast", name: "Oats", portion: "1/2 cup", grams: 40, kcal: 152, protein: 5.3, carbs: 27, fat: 2.6, source: "database" },
      { date: today, meal: "breakfast", name: "Banana", grams: 118, kcal: 105, protein: 1.3, carbs: 27, fat: 0.4, source: "database" },
    ],
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.length, 2);
  const id = created.body[0].id;
  const upd = await c.req("PATCH", `/api/entries/${id}`, { kcal: 200, meal: "lunch" });
  assert.equal(upd.body.kcal, 200);
  assert.equal(upd.body.meal, "lunch");
  assert.equal(upd.body.name, "Oats");

  const other = await newUser("intruder@example.com");
  assert.equal((await other.req("PATCH", `/api/entries/${id}`, { kcal: 1 })).status, 404);
  assert.equal((await other.req("DELETE", `/api/entries/${id}`)).status, 404);

  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const copied = await c.req("POST", "/api/entries/copy", { from: today, to: tomorrow, meal: "breakfast" });
  assert.equal(copied.body.length, 1);
  assert.equal(copied.body[0].name, "Banana");
  assert.equal(copied.body[0].date, tomorrow);

  const recent = await c.req("GET", "/api/recent");
  assert.ok(recent.body.some((r: any) => r.name === "Banana"));

  assert.equal((await c.req("DELETE", `/api/entries/${id}`)).status, 200);
  const day = await c.req("GET", `/api/day/${today}`);
  assert.equal(day.body.entries.length, 1);
  assert.equal(day.body.streak, 1);
  assert.equal((await c.req("POST", "/api/entries", { entries: [{ date: today, meal: "brunch", name: "x", kcal: 1, source: "quick" }] })).status, 400);
});

test("favorites, water, weights", async () => {
  const c = await newUser("fav@example.com");
  await c.req("PUT", "/api/profile", profile);
  const f = await c.req("POST", "/api/favorites", { name: "My breakfast", items: [{ name: "Eggs", kcal: 155, protein: 12.6 }] });
  assert.equal(f.status, 201);
  assert.equal((await c.req("GET", "/api/favorites")).body[0].items[0].name, "Eggs");
  assert.equal((await c.req("DELETE", `/api/favorites/${f.body.id}`)).status, 200);
  await c.req("PUT", `/api/water/${today}`, { ml: 750 });
  assert.equal((await c.req("GET", `/api/day/${today}`)).body.waterMl, 750);
  assert.equal((await c.req("PUT", `/api/weights/${today}`, { kg: 71.4 })).status, 200);
  const prog = await c.req("GET", "/api/progress");
  assert.equal(prog.body.locked, true);
  assert.equal(prog.body.weights.at(-1).kg, 71.4);
  assert.equal(prog.body.forecast, undefined);
});

test("AI: free quota, corrections are free, non-food doesn't count", async () => {
  const c = await newUser("ai@example.com");
  await c.req("PUT", "/api/profile", profile);
  const img = { mediaType: "image/jpeg", base64: "A".repeat(200) };
  const first = await c.req("POST", "/api/ai/analyze", { image: img });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.result.items.length, 3);
  assert.equal(first.body.scans.remaining, 1);

  const fix = await c.req("POST", "/api/ai/analyze", { image: img, analysisId: first.body.analysisId, correction: "no rice, 2 chicken breasts" });
  assert.equal(fix.status, 200);
  assert.equal(fix.body.result.items.length, 2);
  assert.equal(fix.body.result.items[0].grams, 300);
  assert.equal(fix.body.scans.remaining, 1, "corrections must not use a scan");

  const notFood = await c.req("POST", "/api/ai/analyze", { text: "a keyboard" });
  assert.equal(notFood.body.result.is_food, false);
  assert.equal(notFood.body.scans.remaining, 1);

  assert.equal((await c.req("POST", "/api/ai/analyze", { text: "two eggs and toast" })).status, 200);
  const blocked = await c.req("POST", "/api/ai/analyze", { text: "pizza" });
  assert.equal(blocked.status, 402);
  assert.equal(blocked.body.code, "scan_limit");
  assert.equal((await c.req("POST", "/api/ai/analyze", {})).status, 400);
  const other = await newUser("ai2@example.com");
  assert.equal((await other.req("POST", "/api/ai/analyze", { text: "x", analysisId: first.body.analysisId, correction: "y" })).status, 404);
});

function signed(payload: object) {
  const body = JSON.stringify(payload);
  const header = stripe.webhooks.generateTestHeaderString({ payload: body, secret: WEBHOOK_SECRET });
  return { body, header };
}

function subEvent(id: string, type: string, customer: string, status: string, userId?: number) {
  const now = Math.floor(Date.now() / 1000);
  return {
    id,
    object: "event",
    type,
    data: {
      object: {
        id: "sub_123",
        object: "subscription",
        customer,
        status,
        cancel_at_period_end: false,
        trial_end: status === "trialing" ? now + 7 * 86400 : null,
        metadata: userId ? { user_id: String(userId) } : {},
        items: { data: [{ current_period_end: now + 30 * 86400, price: { recurring: { interval: "month" } } }] },
      },
    },
  };
}

test("billing webhook: signature, idempotency, entitlement on and off", async () => {
  const c = await newUser("pro@example.com");
  await c.req("PUT", "/api/profile", profile);
  const me = (await c.req("GET", "/api/me")).body;

  const bad = await fetch(baseUrl + "/api/billing/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": "t=1,v1=deadbeef" },
    body: JSON.stringify(subEvent("evt_bad", "customer.subscription.created", "cus_1", "active", me.id)),
  });
  assert.equal(bad.status, 400);

  const send = async (evt: object) => {
    const { body, header } = signed(evt);
    return fetch(baseUrl + "/api/billing/webhook", { method: "POST", headers: { "content-type": "application/json", "stripe-signature": header }, body });
  };

  const ok = await send(subEvent("evt_1", "customer.subscription.created", "cus_ABC", "trialing", me.id));
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).handled, true);
  let now = (await c.req("GET", "/api/me")).body;
  assert.equal(now.billing.pro, true);
  assert.equal(now.billing.status, "trialing");
  assert.equal(now.billing.trialAvailable, false);
  assert.equal(now.scans.limit, null);

  // Pro unlocks forecast + insights.
  const prog = await c.req("GET", "/api/progress");
  assert.equal(prog.body.locked, false);
  assert.ok(prog.body.forecast);
  assert.ok(prog.body.insights);

  // Replayed event is ignored.
  const dup = await send(subEvent("evt_1", "customer.subscription.created", "cus_ABC", "trialing", me.id));
  assert.equal((await dup.json()).handled, false);

  // Lookup by customer id (no metadata) works, and cancellation removes Pro.
  await send(subEvent("evt_2", "customer.subscription.deleted", "cus_ABC", "canceled"));
  now = (await c.req("GET", "/api/me")).body;
  assert.equal(now.billing.pro, false);
  assert.equal(now.billing.status, "canceled");
});

test("export CSV escapes formulas and includes weights", async () => {
  const c = await newUser("csv@example.com");
  await c.req("PUT", "/api/profile", profile);
  await c.req("POST", "/api/entries", { entries: [{ date: today, meal: "snack", name: '=HYPERLINK("x")', kcal: 10, source: "quick" }] });
  const r = await c.req("GET", "/api/export.csv");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type")!, /text\/csv/);
  assert.match(r.body, /"'=HYPERLINK\(""x""\)"/);
  assert.match(r.body, /weight,.*72/);
});

test("account deletion requires password and removes data", async () => {
  const c = await newUser("bye@example.com");
  assert.equal((await c.req("POST", "/api/account/delete", { password: "wrong" })).status, 401);
  assert.equal((await c.req("POST", "/api/account/delete", { password: "correct horse 1" })).status, 200);
  assert.equal((await c.req("GET", "/api/me")).status, 401);
  assert.equal((await new Client().req("POST", "/api/auth/login", { email: "bye@example.com", password: "correct horse 1" })).status, 401);
});
