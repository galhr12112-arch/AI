import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "./db.js";
import { createApp } from "./app.js";
import Anthropic from "@anthropic-ai/sdk";
import { ClaudeAnalyzer, GeminiAnalyzer, type Analyzer, type AiStatus } from "./ai.js";
import { chooseAi } from "./aiConfig.js";
import { Billing } from "./billing.js";

const here = path.dirname(fileURLToPath(import.meta.url));

// Load settings from .env in the project root, if there is one. Variables that
// are already set (for example by a hosting provider) take precedence.
const envFile = path.resolve(here, "../.env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
const env = process.env;

const db = openDb(env.DATABASE_PATH ?? path.resolve(here, "../data/forkcast.db"));

let aiProvider: "claude" | "gemini" | null = null;

async function makeAnalyzer(): Promise<Analyzer | null> {
  // Deterministic analyzer for automated end-to-end tests only. It can never
  // be enabled in production: NODE_ENV must be "test" as well.
  if (env.NODE_ENV === "test" && env.FORKCAST_TEST_ANALYZER === "1") {
    const { FixtureAnalyzer } = await import("../tests/fixtureAnalyzer.js");
    console.log("[forkcast] using test fixture analyzer");
    aiProvider = "claude";
    return new FixtureAnalyzer();
  }
  // Claude is used when its credentials are set; otherwise Google Gemini, which has a free tier.
  const choice = chooseAi(env);
  for (const w of choice.warnings) console.warn(`[forkcast] ${w}`);
  if (choice.provider === "claude") {
    console.log("[forkcast] AI scanning: Claude");
    aiProvider = "claude";
    const client = new Anthropic({ timeout: 90_000, maxRetries: 2, ...(choice.key ? { apiKey: choice.key } : {}) });
    return new ClaudeAnalyzer(env.AI_MODEL ?? "claude-opus-5-5", client);
  }
  if (choice.provider === "gemini") {
    console.log("[forkcast] AI scanning: Google Gemini");
    aiProvider = "gemini";
    return new GeminiAnalyzer(choice.key, env.GEMINI_MODEL?.trim() || undefined);
  }
  console.warn("[forkcast] No ANTHROPIC_API_KEY or GEMINI_API_KEY: AI scanning disabled (barcode, search and manual logging still work).");
  return null;
}

function makeBilling(): Billing | null {
  const required = ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PRICE_MONTHLY", "STRIPE_PRICE_YEARLY"];
  const missing = required.filter((k) => !env[k]);
  if (missing.length) {
    console.warn(`[forkcast] Billing disabled: missing ${missing.join(", ")}`);
    return null;
  }
  return new Billing(db, {
    secretKey: env.STRIPE_SECRET_KEY!,
    webhookSecret: env.STRIPE_WEBHOOK_SECRET!,
    priceMonthly: env.STRIPE_PRICE_MONTHLY!,
    priceYearly: env.STRIPE_PRICE_YEARLY!,
    appUrl: env.APP_URL ?? `http://localhost:${env.PORT ?? 8787}`,
    trialDays: Number(env.TRIAL_DAYS ?? 7),
  });
}

// Offline product database for automated end-to-end tests only (NODE_ENV must be "test").
const barcode =
  env.NODE_ENV === "test" && env.FORKCAST_TEST_BARCODE === "1" ? (await import("../tests/fixtureBarcode.js")).fixtureBarcodeLookup() : undefined;

const analyzer = await makeAnalyzer();
// Updated once the key check below finishes; until then scanning is offered.
let aiStatus: AiStatus = "unverified";
const version = (env.RENDER_GIT_COMMIT ?? env.SOURCE_VERSION ?? env.GIT_COMMIT ?? "").slice(0, 7) || "dev";

const app = createApp({
  barcode,
  version,
  aiStatus: () => aiStatus,
  aiModel: () => (analyzer instanceof GeminiAnalyzer ? analyzer.resolvedModel : aiProvider === "claude" ? (env.AI_MODEL ?? "claude-opus-5-5") : null),
  db,
  analyzer,
  aiProvider,
  billing: makeBilling(),
  freeDailyScans: Number(env.FREE_DAILY_SCANS ?? 2),
  secureCookies: env.NODE_ENV === "production",
  staticDir: path.resolve(here, "../dist/web"),
  prices: {
    monthly: env.PRICE_MONTHLY_DISPLAY ?? "$7.99",
    yearly: env.PRICE_YEARLY_DISPLAY ?? "$39.99",
    trialDays: Number(env.TRIAL_DAYS ?? 7),
  },
});

const port = Number(env.PORT ?? 8787);
const host = env.HOST ?? "0.0.0.0";
if (analyzer?.verify) {
  analyzer.verify().then((status) => {
    aiStatus = status;
    if (status === "ready") console.log(`[forkcast] AI key verified (${aiProvider}). Scanning is on.`);
    else if (status === "key_rejected")
      console.error(`[forkcast] The ${aiProvider === "gemini" ? "GEMINI_API_KEY" : "ANTHROPIC_API_KEY"} was rejected. AI scanning is off until it is replaced.`);
    else console.warn("[forkcast] Couldn't verify the AI key (network). Scanning stays on and will report errors if the key is bad.");
  });
}

app.listen(port, host, () => {
  console.log(`[forkcast] version ${version}`);
  if (!fs.existsSync(path.resolve(here, "../dist/web/index.html"))) {
    console.log(`[forkcast] API listening on port ${port}. Open the app at http://localhost:5173 (npm run dev).`);
  } else {
    console.log(`[forkcast] Open the app at http://localhost:${port}`);
  }
});
