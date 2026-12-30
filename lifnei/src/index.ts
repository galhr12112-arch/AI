import { ensureAdmin } from "./auth.ts";
import { config } from "./config.ts";
import { closeDb, logError, openDb } from "./db.ts";
import { tick } from "./operator.ts";
import { createApp } from "./server.ts";

if (config.production && !config.databaseUrl) console.warn("DATABASE_URL is empty: data is kept on this machine's disk and is lost if the disk is not persistent.");
await openDb();
await ensureAdmin();
const server = createApp().listen(config.port, () => console.log(`Running at ${config.appUrl} (port ${config.port})`));
const timers = [
  setInterval(() => void tick().catch((e) => logError("operator", e)), 60_000),
];
void tick();
process.on("unhandledRejection", (e) => void logError("unhandled", e));
for (const s of ["SIGTERM", "SIGINT"] as const) process.once(s, () => { timers.forEach(clearInterval); server.close(); setTimeout(() => void closeDb().finally(() => process.exit(0)), 1500); });
