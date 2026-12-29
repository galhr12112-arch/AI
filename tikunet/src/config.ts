import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile(".env");
const e = process.env;
const int = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

export const config = {
  port: int(e.PORT, 8790),
  // Render supplies its public address by itself.
  appUrl: (e.APP_URL || e.RENDER_EXTERNAL_URL || "http://localhost:8790").replace(/\/$/, ""),
  production: e.NODE_ENV === "production",
  databaseUrl: e.DATABASE_URL || "",
  dataDir: e.DATA_DIR ?? "./data/pg", // embedded database, used when DATABASE_URL is empty
  adminEmail: (e.ADMIN_EMAIL || "").trim().toLowerCase(),
  adminPassword: e.ADMIN_PASSWORD || "",
  anthropicKey: e.ANTHROPIC_API_KEY || "",
  anthropicModel: e.AI_MODEL || "",
  geminiKey: e.GEMINI_API_KEY || "",
  geminiModel: e.GEMINI_MODEL || "gemini-flash-lite-latest",
  aiDailyLimit: int(e.AI_DAILY_LIMIT, 60),
  brevoKey: e.BREVO_API_KEY || "",
  mailFrom: e.MAIL_FROM || "",
  paymentWebhookSecret: e.PAYMENT_WEBHOOK_SECRET || "",
  cronSecret: e.CRON_SECRET || "",
  backupKey: e.BACKUP_KEY || "",
  freeScansPerDay: int(e.FREE_SCANS_PER_DAY, 5),
  chromiumPath: e.CHROMIUM_PATH || "",
  upstreamProxy: e.SCAN_UPSTREAM_PROXY || "",
  // Test-only: lets the scanner reach fixture sites on this machine. Refused in production.
  allowPrivateScan: e.ALLOW_PRIVATE_SCAN === "1" && e.NODE_ENV !== "production",
};
