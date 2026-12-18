import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "./db.js";
import { createApp } from "./app.js";
import { ClaudeAnalyzer, type Analyzer } from "./ai.js";
import { Billing } from "./billing.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;

const db = openDb(env.DATABASE_PATH ?? path.resolve(here, "../data/forkcast.db"));

async function makeAnalyzer(): Promise<Analyzer | null> {
  // Deterministic analyzer for automated end-to-end tests only. It can never
  // be enabled in production: NODE_ENV must be "test" as well.
  if (env.NODE_ENV === "test" && env.FORKCAST_TEST_ANALYZER === "1") {
    const { FixtureAnalyzer } = await import("../tests/fixtureAnalyzer.js");
    console.log("[forkcast] using test fixture analyzer");
    return new FixtureAnalyzer();
  }
  const hasCreds = env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE;
  if (!hasCreds) {
    console.warn("[forkcast] ANTHROPIC_API_KEY not set: AI scanning disabled (manual logging still works).");
    return null;
  }
  return new ClaudeAnalyzer(env.AI_MODEL ?? "claude-opus-5-5");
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

const app = createApp({
  db,
  analyzer: await makeAnalyzer(),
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
app.listen(port, () => console.log(`[forkcast] listening on http://localhost:${port}`));
