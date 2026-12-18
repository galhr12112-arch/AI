import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "./db.js";
import { createApp } from "./app.js";
import { ClaudeAnalyzer, GeminiAnalyzer, type Analyzer } from "./ai.js";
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
  if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE) {
    console.log("[forkcast] AI scanning: Claude");
    aiProvider = "claude";
    return new ClaudeAnalyzer(env.AI_MODEL ?? "claude-opus-5-5");
  }
  if (env.GEMINI_API_KEY) {
    console.log("[forkcast] AI scanning: Google Gemini");
    aiProvider = "gemini";
    return new GeminiAnalyzer(env.GEMINI_API_KEY, env.GEMINI_MODEL || undefined);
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

const app = createApp({
  barcode,
  db,
  analyzer: await makeAnalyzer(),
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
app.listen(port, host, () => {
  if (!fs.existsSync(path.resolve(here, "../dist/web/index.html"))) {
    console.log(`[forkcast] API listening on port ${port}. Open the app at http://localhost:5173 (npm run dev).`);
  } else {
    console.log(`[forkcast] Open the app at http://localhost:${port}`);
  }
});
