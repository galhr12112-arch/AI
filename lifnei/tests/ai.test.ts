import { createServer } from "node:http";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { agent, boot, check, formOf, SELLER, signup } from "./helpers.ts";
import { A } from "../src/samples.ts";
/** The AI service is replaced by a local stand-in, so this checks our side only: what is sent, and what happens with good and bad answers. */
const seen: any[] = []; let mode = "ok";
const quote = { contractor: "רונן 052-1234567", license: "", lines: [{ t: "איטום", qty: null, unit: "", price: null, total: 4000 }, { t: "ריצוף", qty: 6, unit: "מ\"ר", price: 250, total: 1600 }], total: 5600, vat: "out", pay: [], notes: "אחריות שנה" };
const api = createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)).on("end", () => {
  const r = JSON.parse(b); seen.push({ ...r, beta: req.headers["anthropic-beta"] }); const props = r.output_config.format.schema.properties;
  const out = props.lines ? quote : props.notes ? { notes: [{ row: 2, text: "לא ברור איזה אריח", ask: "איזה אריח?" }, { row: 99, text: "כללי", ask: "מה?" }] } : props.answer ? { answer: "לא כתוב בהצעה <b>", confident: true } : { reply: "x", caption: "y" };
  res.writeHead(mode === "down" ? 400 : 200, { "content-type": "application/json" });
  res.end(JSON.stringify(mode === "down" ? { type: "error", error: { type: "invalid_request_error", message: "nope" } } : { id: "m", type: "message", role: "assistant", model: r.model, stop_reason: mode === "refusal" ? "refusal" : "end_turn", content: mode === "refusal" ? [] : [{ type: "text", text: JSON.stringify(out) }], usage: { input_tokens: 10, output_tokens: 5 } }));
}); });
let s: Awaited<ReturnType<typeof boot>>;
before(async () => { await new Promise<void>((ok) => api.listen(0, "127.0.0.1", ok)); await import("./helpers.ts"); Object.assign(process.env, { ANTHROPIC_API_KEY: "test", AI_MODEL: "test-model", ANTHROPIC_BASE_URL: `http://127.0.0.1:${(api.address() as any).port}`, TEST_DATABASE_URL: "", DATABASE_URL: "" }); s = await boot(); await s.db.saveSettings(SELLER); });
after(async () => { await s.close(); api.close(); });
const png = () => new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1])]);
const wait = async (a: any, u: string) => { for (let i = 0; i < 40 && /"busy":true/.test((await a.get(`${u}/status`)).text); i++) await new Promise((ok) => setTimeout(ok, 50)); return a.get(u); };

test("a photo becomes rows to confirm, and the photo is not kept", async () => {
  const a = agent(s.url), r = await a.up("/check", { kind: "bath", files: [png() as any, png() as any] }), go = await wait(a, r.to);
  assert.match(go.to, /\/q\//); const f = formOf((await a.get(go.to)).text); assert.deepEqual(f.total, ["5600"]); assert.ok(f.lt.includes("1600"));
  const m = seen.at(-1); assert.equal(m.model, "test-model"); assert.deepEqual(m.messages[0].content.map((c: any) => c.type), ["image", "image", "text"]); assert.equal(m.messages[0].content[0].source.media_type, "image/png"); assert.equal(m.fallbacks, "default"); assert.match(m.beta, /server-side-fallback/);
  const t = await a.post(go.to, f); assert.equal((await a.get(t.to)).status, 200); const { analyse } = await import("../src/engine.ts"), saved = (await s.db.q("SELECT data FROM quotes"))[0].data; assert.match(analyse(saved, "bath").findings.find((x) => x.id === "math-line")!.why, /1,500/); // 6 x 250 is checked by us, whatever the model copied
  assert.equal((await s.db.q("SELECT 1 FROM ai_log WHERE detail LIKE '%רונן%'")).length, 0);
});
test("when the AI fails or refuses, the customer is told and nothing breaks", async () => {
  for (mode of ["down", "refusal"]) { const a = agent(s.url), r = await a.up("/check", { kind: "bath", files: png() }); assert.match((await wait(a, r.to)).text, /לא הצלחנו לקרוא/); }
  mode = "ok";
});
test("paid extras: wording notes and answers, counted, escaped, without phone numbers", async () => {
  const a = agent(s.url), { base } = await check(a, `${A}\nאחריות: לפנות ליוסי 054-7654321`); await signup(a, "ai@example.com"); const o = (await a.post(`${base}/order`, { sku: "basic" })).to.split("/")[2];
  await a.post(`${base}/ask`, { question: "יש איטום?" }); assert.equal((await s.db.q("SELECT 1 FROM ai_log WHERE task = 'question'")).length, 0); // not before payment
  const { markPaid } = await import("../src/orders.ts"); await markPaid({ id: o }, { agorot: 4900, via: "bank", reference: "123123", by: "test", evidence: "test" });
  await (await import("../src/operator.ts")).writeNotes(); const t = (await a.get(base)).text; assert.match(t, /לא ברור איזה אריח/); assert.match(t, /תנאי כללי/);
  await a.post(`${base}/ask`, { question: "יש איטום?" }); const u = (await a.get(base)).text; assert.match(u, /לא כתוב בהצעה &lt;b&gt;/); assert.match(u, /נשארו 4 שאלות/);
  mode = "down"; await a.post(`${base}/ask`, { question: "ועוד?" }); assert.match((await a.get(base)).text, /נשארו 4 שאלות/); mode = "ok";
  assert.ok(!JSON.stringify(seen).includes("7654321"));
});
