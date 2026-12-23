// Gives an account a plan without a payment: npm run grant -- someone@example.com pro
import { openDb } from "../src/db.ts";
import { loadDotEnv, readConfig } from "../src/env.ts";
loadDotEnv(new URL("../.env", import.meta.url).pathname);
const [email, plan] = process.argv.slice(2);
if (!email || !["free", "pro", "premium"].includes(plan ?? "")) { console.error("Usage: npm run grant -- <email> <free|pro|premium>"); process.exit(1); }
const c = readConfig(process.env), db = await openDb(c.databaseUrl, c.dataDir);
const r = await db.q("update users set plan=$2, plan_until=null where email=$1 returning id", [email.toLowerCase(), plan]);
console.log(r.length ? `Done: that account is now on ${plan}.` : "No account has that email.");
await db.close();
