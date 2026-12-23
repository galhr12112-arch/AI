import { existsSync, readFileSync } from "node:fs";

/** Loads server/.env for local runs. Real environment variables always win. */
export function loadDotEnv(path: string) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^(['"])(.*)\1$/, "$2");
  }
}

const str = (v: string | undefined) => (v ?? "").trim().replace(/^["']+|["']+$/g, "").trim() || undefined;
const int = (v: string | undefined, d: number) => { const n = Number(str(v)); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : d; };
const bool = (v: string | undefined, d: boolean) => { const s = str(v)?.toLowerCase(); return s === undefined ? d : ["1", "true", "yes", "on"].includes(s); };

export function readConfig(e: Record<string, string | undefined>) {
  return {
    port: int(e.PORT, 8790),
    databaseUrl: str(e.DATABASE_URL),
    dataDir: str(e.DATA_DIR) ?? "./data",
    publicUrl: str(e.PUBLIC_URL)?.replace(/\/+$/, "") ?? str(e.RENDER_EXTERNAL_URL)?.replace(/\/+$/, ""),
    trustProxy: bool(e.TRUST_PROXY, false),
    cloudflare: { account: str(e.CLOUDFLARE_ACCOUNT_ID), token: str(e.CLOUDFLARE_API_TOKEN), imageModel: str(e.CLOUDFLARE_IMAGE_MODEL) ?? "@cf/black-forest-labs/flux-2-klein-4b", chatModel: str(e.CLOUDFLARE_CHAT_MODEL) ?? "@cf/google/gemma-4-26b-a4b-it" },
    gemini: { key: str(e.GEMINI_API_KEY) ?? str(e.GOOGLE_API_KEY), model: str(e.GEMINI_MODEL) },
    /** Community AI is off unless asked for: photos go to volunteers' machines and are shared for research. */
    horde: { enabled: bool(e.ALLOW_COMMUNITY_AI, false), key: str(e.AI_HORDE_KEY) ?? "0000000000" },
    globalDailyDesigns: int(e.GLOBAL_DAILY_DESIGNS, 80),
    billingEnabled: bool(e.BILLING_ENABLED, false),
    revenueCatSecret: str(e.REVENUECAT_WEBHOOK_SECRET),
  };
}
export type Config = ReturnType<typeof readConfig>;
