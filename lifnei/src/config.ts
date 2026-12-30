import { existsSync } from "node:fs";
if (existsSync(".env")) process.loadEnvFile(".env");
const e = process.env;
const int = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

export const config = {
  port: int(e.PORT, 8791),
  // Render supplies its public address by itself.
  appUrl: (e.APP_URL || e.RENDER_EXTERNAL_URL || "http://localhost:8791").replace(/\/$/, ""),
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
  freeChecksPerDay: int(e.FREE_CHECKS_PER_DAY, 8),
  brevoKey: e.BREVO_API_KEY || "",
  mailFrom: e.MAIL_FROM || "",
  cronSecret: e.CRON_SECRET || "",
  backupKey: e.BACKUP_KEY || "",
  metaToken: e.META_PAGE_TOKEN || "",
  metaPageId: e.META_PAGE_ID || "",
  metaInstagramId: e.META_INSTAGRAM_ID || "",
  metaVersion: e.META_GRAPH_VERSION || "",
  metaBase: e.NODE_ENV === "test" && e.META_BASE ? e.META_BASE : "https://graph.facebook.com",
};
