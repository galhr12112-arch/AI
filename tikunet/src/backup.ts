import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { one, q, TABLES, tx } from "./db.ts";
const MAGIC = Buffer.from("TKB1");
/** Every business table as compressed JSON, encrypted with AES-256-GCM. */
export async function makeBackup(key: string): Promise<Buffer> {
  const data: Record<string, unknown[]> = {};
  await tx(async (t) => { await t("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"); for (const n of TABLES) data[n] = (await t(`SELECT to_jsonb(x) AS r FROM ${n} x`)).map((r) => r.r); });
  const salt = randomBytes(16), iv = randomBytes(12), c = createCipheriv("aes-256-gcm", scryptSync(key, salt, 32), iv);
  const body = Buffer.concat([c.update(gzipSync(JSON.stringify({ at: new Date().toISOString(), data }))), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), body]);
}
export function readBackup(file: Buffer, key: string): { at: string; data: Record<string, unknown[]> } {
  if (!file.subarray(0, 4).equals(MAGIC)) throw new Error("This is not a Tikunet backup file");
  const d = createDecipheriv("aes-256-gcm", scryptSync(key, file.subarray(4, 20), 32), file.subarray(20, 32));
  d.setAuthTag(file.subarray(32, 48));
  return JSON.parse(gunzipSync(Buffer.concat([d.update(file.subarray(48)), d.final()])).toString());
}
/** Only fills an empty database, so it can never overwrite live data. */
export async function restore(b: { data: Record<string, unknown[]> }) {
  if (await one("SELECT 1 FROM users LIMIT 1")) throw new Error("The target database already has users. Restore into an empty database.");
  await tx(async (t) => {
    for (const n of TABLES) for (let i = 0; i < (b.data[n]?.length ?? 0); i += 100) await t(`INSERT INTO ${n} SELECT * FROM jsonb_populate_recordset(NULL::${n}, $1::jsonb)`, [JSON.stringify(b.data[n].slice(i, i + 100))]);
  });
  return Object.fromEntries(await Promise.all(TABLES.map(async (n) => [n, (await q<{ c: number }>(`SELECT count(*)::int AS c FROM ${n}`))[0].c])));
}
