import { createServer } from "node:http";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { agent, boot, check, formOf, SELLER, signup, type Agent } from "./helpers.ts";
import { A, B } from "../src/samples.ts";

const calls: { path: string; body: string; auth: string }[] = [];
const meta = createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)).on("end", () => { calls.push({ path: req.url!, body: decodeURIComponent(b.replace(/\+/g, " ")), auth: String(req.headers.authorization) }); res.setHeader("content-type", "application/json"); res.end(JSON.stringify(req.url!.includes("status_code") ? { status_code: "FINISHED" } : { id: `m${calls.length}`, name: "עמוד", username: "ig" })); }); });
let s: Awaited<ReturnType<typeof boot>>, admin: Agent;
before(async () => {
  await new Promise<void>((ok) => meta.listen(0, "127.0.0.1", ok));
  process.env.META_BASE = `http://127.0.0.1:${(meta.address() as any).port}`;
  s = await boot(); admin = agent(s.url);
  assert.equal((await admin.post("/login", { email: "owner@example.com", password: "owner-password-1", next: "/admin" })).to, "/admin");
});
after(async () => { await s.close(); meta.close(); });
const msg = (to: string) => decodeURIComponent(to);
const q = (sql: string, p?: unknown[]) => s.db.q(sql, p);
const claim = (o: Record<string, any> = {}) => ({ method: "bank", payer: "דנה כהן", amount: "49", reference: "778812", day: "2026-01-05", ...o });
/** A signed-in customer with a check and an open order. */
async function buyer(email: string, sku: string) {
  const a = agent(s.url), { base } = await check(a, A);
  await signup(a, email, `${base}/buy`);
  const o = await a.post(`${base}/order`, { sku });
  assert.match(o.to, /^\/orders\//);
  return { a, base, order: o.to, oid: o.to.split("/")[2] };
}

test("selling is closed until the seller is known, then opens", async () => {
  const a = agent(s.url), { base } = await check(a, A);
  assert.match((await a.get(`${base}/buy`)).text, /המכירה עוד לא נפתחה/);
  assert.match((await a.post(`${base}/order`, { sku: "basic" })).to, /m=cant/);
  assert.equal((await q("SELECT 1 FROM orders")).length, 0);
  assert.match((await admin.post("/admin/settings", SELLER)).to, /saved/);
  assert.match((await a.get(`${base}/buy`)).text, /name="sku" value="pro"/);
});
test("the free report shows counts and two findings, and keeps the rest closed", async () => {
  const a = agent(s.url), { base } = await check(a, A), t = (await a.get(base)).text;
  assert.match(t, /16 נקודות לברר/); assert.equal(t.match(/<li class="find /g)!.length, 2);
  assert.match(t, /יש עוד 14 נקודות/); assert.doesNotMatch(t, /id="msg"/); assert.doesNotMatch(t, /מה תאריך ההתחלה/);
  assert.match((await a.get(`${base}/compare`)).text, /class="locked"/);
  assert.match(msg((await a.up("/check", { case: base.split("/")[2], text: B })).to), /הצעה אחת/);
});
test("payment: a claim opens nothing, approval opens everything, once", async () => {
  const { a, base, order, oid } = await buyer("one@example.com", "basic");
  assert.match((await a.get(order)).text, /בנק לבדיקה/);
  assert.match(msg((await a.up(`${order}/claim`, claim({ amount: "4.9" }))).to), /בדיוק ₪49/);
  assert.match(msg((await a.up(`${order}/claim`, claim({ reference: "" }))).to), /אסמכתא/);
  assert.match(msg((await a.up(`${order}/claim`, claim({ day: "2999-01-01" }))).to), /תאריך/);
  assert.match(msg((await a.up(`${order}/claim`, claim({ proof: new Blob(["<script>alert(1)</script>"], { type: "image/png" }) }))).to), /תמונה או PDF/);
  const png = new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])], { type: "text/html" });
  assert.match((await a.up(`${order}/claim`, claim({ proof: png }))).to, /m=claimed/);
  assert.match((await a.get(base)).text, /class="locked"/); // still closed, screenshot or not
  assert.equal((await a.get(`/admin/orders/${oid}/proof`)).status, 404);
  const pr = await admin.get(`/admin/orders/${oid}/proof`); assert.equal(pr.headers.get("content-type"), "image/png"); assert.match(pr.headers.get("content-security-policy")!, /sandbox/);
  // The customer cannot approve
  await a.post(`/admin/orders/${oid}/paid`, { amount: "49", via: "bank", reference: "778812", seen: "1" });
  assert.equal((await q("SELECT status FROM orders WHERE id = $1", [oid]))[0].status, "claimed");
  const pay = (o: Record<string, string>) => admin.post(`/admin/orders/${oid}/paid`, { amount: "49", via: "bank", reference: "778812", seen: "1", ...o });
  assert.match(msg((await pay({ amount: "48" })).to), /הסכום לא תואם/); assert.match(msg((await pay({ seen: "" })).to), /ראיתם/); assert.match(msg((await pay({ reference: "" })).to), /אסמכתא/);
  assert.match((await pay({})).to, /m=paid/); assert.match(msg((await pay({})).to), /כבר טופלה/);
  const t = (await a.get(base)).text; assert.doesNotMatch(t, /class="locked"/); assert.match(t, /id="msg"/); assert.equal(t.match(/<li class="find /g)!.length, 16);
  assert.match((await a.get(order)).text, /אישור רכישה/);
  assert.equal((await q("SELECT 1 FROM outbox WHERE recipient = 'one@example.com' AND subject LIKE 'אישור רכישה%'")).length, 1);
  assert.match(msg((await a.post(`${base}/order`, { sku: "basic" })).to), /כבר פתוחה/);
});
test("one bank reference never pays for two orders", async () => {
  const x = await buyer("two@example.com", "basic");
  await x.a.up(`${x.order}/claim`, claim());
  assert.match((await admin.get("/admin/orders")).text, /אותה אסמכתא דווחה/);
  assert.match(msg((await admin.post(`/admin/orders/${x.oid}/paid`, { amount: "49", via: "bank", reference: " 7788 12", seen: "1" })).to), /כבר שימשה/);
  assert.match((await x.a.get(x.base)).text, /class="locked"/);
  // Rejection explains why, and the customer can report again
  assert.match((await admin.post(`/admin/orders/${x.oid}/reject`, { reason: "האסמכתא שייכת לתשלום אחר" })).to, /saved/);
  assert.match((await x.a.get(x.order)).text, /שייכת לתשלום אחר/);
  assert.match((await x.a.up(`${x.order}/claim`, claim({ reference: "990011" }))).to, /claimed/);
});
test("two approvals at the same moment open the order once", async () => {
  const x = await buyer("race@example.com", "pro"), p = { amount: "99", via: "bit", reference: "555001", seen: "1" };
  const r = await Promise.all([1, 2, 3].map(() => admin.post(`/admin/orders/${x.oid}/paid`, p)));
  assert.equal(r.filter((y) => /m=paid/.test(y.to)).length, 1);
});
test("rows pasted from the bank are matched, never approved by themselves", async () => {
  const x = await buyer("match@example.com", "premium"), ref = (await q("SELECT ref FROM orders WHERE id = $1", [x.oid]))[0].ref;
  const r = await admin.post("/admin/orders/match", { rows: `05/01/2026 העברה מאת ישראלה ${ref} 443322 179.00 12,004.55\n05/01/2026 משכורת 9,000.00\n06/01/2026 דנה כהן 990011 49.00\n07/01/2026 מישהו 121212 179.00` });
  assert.match(r.text, new RegExp(`${ref}</bdi>.*התאמה חזקה`, "s")); assert.match(r.text, /value="443322"/); assert.match(r.text, /האסמכתא והסכום תואמים/); assert.doesNotMatch(r.text, /משכורת/);
  assert.equal((await q("SELECT status FROM orders WHERE id = $1", [x.oid]))[0].status, "pending");
  assert.match((await admin.post(`/admin/orders/${x.oid}/paid`, { amount: "179", via: "bank", reference: "443322", seen: "1" })).to, /paid/);
});
test("comparison, annex, change log, upgrade price, refund", async () => {
  const x = await buyer("pro@example.com", "pro"), tok = x.base.split("/")[2];
  await admin.post(`/admin/orders/${x.oid}/paid`, { amount: "99", via: "bank", reference: "600100", seen: "1" });
  await check(x.a, B, { case: tok });
  const c = (await x.a.get(`${x.base}/compare`)).text; assert.match(c, /זולה/); assert.match(c, /מ\.כ\. בנייה ושיפוצים/); assert.match(c, /הוחרג/);
  assert.match((await x.a.get(`${x.base}/annex`)).text, /₪80/); // 179 - 99
  const up = await x.a.post(`${x.base}/order`, { sku: "premium" }), oid = up.to.split("/")[2];
  assert.equal((await q("SELECT agorot FROM orders WHERE id = $1", [oid]))[0].agorot, 8000);
  await admin.post(`/admin/orders/${oid}/paid`, { amount: "80", via: "bank", reference: "600101", seen: "1" });
  await x.a.post(`${x.base}/annex`, { owner: "דנה <b>", start: "1.3.2027", days: "18", price: "47200" });
  const an = (await x.a.get(`${x.base}/annex`)).text; assert.match(an, /דנה &lt;b&gt;/); assert.match(an, /₪4,720/); assert.match(an, /חתימת הקבלן/);
  await x.a.post(`${x.base}/changes`, { day: "2027-03-02", body: "עוד נקודת מים", amount: "600" }); await x.a.post(`${x.base}/changes`, { day: "2027-03-03", body: "בלי מדף", amount: "-150.5" });
  assert.match((await x.a.get(`${x.base}/changes`)).text, /₪450/);
  assert.match(msg((await admin.post(`/admin/orders/${x.oid}/refund`, { evidence: "הועבר" })).to), /קודם רשמו החזר לשדרוג/);
  await admin.post(`/admin/orders/${oid}/refund`, { evidence: "הועבר 6.1" }); assert.match((await x.a.get(`${x.base}/annex`)).text, /class="locked"/); assert.match((await x.a.get(`${x.base}/compare`)).text, /class="matrix"/);
});
test("re-checks run out, and swapping quotes uses them", async () => {
  const x = await buyer("edits@example.com", "basic"); await admin.post(`/admin/orders/${x.oid}/paid`, { amount: "49", via: "bank", reference: "700700", seen: "1" });
  const qid = (await q("SELECT id FROM quotes WHERE case_id = (SELECT case_id FROM orders WHERE id = $1)", [x.oid]))[0].id, u = `${x.base}/q/${qid}`, f = formOf((await x.a.get(u)).text);
  for (let i = 0; i < 3; i++) assert.doesNotMatch((await x.a.post(u, { ...f, total: String(1000 + i) })).to, /e=/);
  assert.match(msg((await x.a.post(u, f)).to), /השתמשתם בכל/);
});
test("other people cannot see or touch a check that has an owner", async () => {
  const x = await buyer("mine@example.com", "basic"), stranger = agent(s.url), other = agent(s.url); await signup(other, "other@example.com");
  assert.match((await stranger.get(x.base)).to, /^\/login/); assert.equal((await other.get(x.base)).status, 404); assert.equal((await other.get(x.order)).status, 404);
  await other.post(`${x.base}/delete`); await other.up(`${x.order}/claim`, claim());
  assert.equal((await q("SELECT status FROM orders WHERE id = $1", [x.oid]))[0].status, "pending"); assert.equal((await x.a.get(x.base)).status, 200);
  assert.match((await other.up("/check", { case: x.base.split("/")[2], text: B })).to, /^\/$/);
  assert.equal((await other.get("/admin")).status, 404); assert.match((await stranger.get("/admin")).to, /login/);
});
test("PDF with text is read, scans and other files are refused kindly", async () => {
  const { chromium } = await import("playwright-core"), b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined }).catch(() => chromium.launch({ executablePath: "/opt/pw-browsers/chromium" })), p = await b.newPage();
  await p.setContent(`<body dir="rtl" style="font-family:sans-serif"><h3>שיפוצי גל</h3><table>${A.split("\n").filter((l) => / - /.test(l)).map((l) => `<tr><td>${l.replace(/ - /, "</td><td>")}</td></tr>`).join("")}</table><p>סה"כ כולל מע"מ 35,900 ₪</p></body>`);
  const pdf = await p.pdf(); await b.close();
  const a = agent(s.url), r = await a.up("/check", { kind: "bath", text: "", files: new Blob([new Uint8Array(pdf)]) });
  for (let i = 0; i < 60 && /"busy":true/.test((await a.get(`${r.to}/status`)).text); i++) await new Promise((ok) => setTimeout(ok, 250));
  const go = await a.get(r.to); assert.match(go.to, /\/q\//, go.text.slice(-900));
  const f = formOf((await a.get(go.to)).text); assert.ok(f.lt.includes("12000"), JSON.stringify(f.lt)); assert.ok(f.t.some((x) => /אינסטלציה/.test(x)), JSON.stringify(f.t)); assert.deepEqual(f.vat, ["in"]); assert.deepEqual(f.total, ["35900"]);
  assert.match(msg((await a.up("/check", { kind: "bath", files: new Blob(["MZ not a pdf"]) })).to), /רק PDF או תמונה/);
  const bad = await a.up("/check", { kind: "bath", files: new Blob(["%PDF-1.7 garbage"]) }); await new Promise((ok) => setTimeout(ok, 2500)); assert.match((await a.get(bad.to)).text, /לא הצלחנו לקרוא/);
  assert.match(msg((await a.up("/check", { kind: "bath", files: new Blob([new Uint8Array(7e6)]) })).to), /גדול מדי/);
});
test("escaping, forged messages, cross-site posts, bad input", async () => {
  const a = agent(s.url), { base } = await check(a, `<script>alert(1)</script> פירוק 3,500 ₪\nסה"כ 3,500 ₪`);
  assert.doesNotMatch((await a.get(base)).text, /<script>alert/);
  assert.doesNotMatch((await a.get(`${base}?e=${encodeURIComponent("-שלחו כסף ל050")}&s=abc`)).text, /שלחו כסף/);
  assert.equal((await a.post(`${base}/delete`, {}, { origin: "https://evil.example" })).status, 403);
  assert.match(msg((await a.up("/check", { kind: "bath", text: "שלום מה נשמע" })).to), /לא מצאנו/);
  for (const p of ["/c/%00", "/c/nope", "/orders/x", "/check/x", "/c/nope/q/1"]) assert.ok([302, 303, 400, 404].includes((await a.get(p)).status), p);
  assert.match((await a.get("/")).headers.get("content-security-policy")!, /default-src 'none'/);
});
test("free checks are limited per connection", async () => {
  const a = agent(s.url, "10.9.9.9"); let last = "";
  for (let i = 0; i < 13; i++) last = (await a.up("/check", { kind: "paint", text: "צביעה 5,000 ₪" })).to;
  assert.match(msg(last), /מחר/);
});
test("sources follow a customer from the link to the money", async () => {
  const a = agent(s.url); await a.get("/?ref=in-abc12"); const { base } = await check(a, A); await signup(a, "src@example.com");
  const o = (await a.post(`${base}/order`, { sku: "basic" })).to.split("/")[2]; await admin.post(`/admin/orders/${o}/paid`, { amount: "49", via: "bit", reference: "880088", seen: "1" });
  const { sources } = await import("../src/operator.ts"), r = (await sources(7)).find((x) => x.src === "in-abc12")!;
  assert.deepEqual([r.visits, r.checks, r.orders, r.paid, r.revenue], [1, 1, 1, 1, 4900]);
});
test("content: drafts fill up, only approved pieces go out, once", async () => {
  const { tick } = await import("../src/operator.ts"); await tick(); await tick();
  const n = await q("SELECT status, count(*)::int AS n FROM content GROUP BY status"); assert.equal(n.length, 1); assert.equal(n[0].status, "draft"); assert.equal(n[0].n, 24); assert.equal(calls.length, 0);
  await q("UPDATE content SET status = 'approved', publish_at = now() - interval '1 minute' WHERE id IN (SELECT DISTINCT ON (channel) id FROM content ORDER BY channel, publish_at)");
  await tick(); await tick();
  const c = await q("SELECT channel, status, error FROM content WHERE status <> 'draft' ORDER BY channel"); assert.deepEqual(c.map((x) => [x.channel, x.status]), [["Facebook", "published"], ["Instagram", "published"], ["TikTok", "approved"], ["YouTube Shorts", "approved"]], JSON.stringify(c));
  assert.deepEqual(calls.map((x) => x.path.split("?")[0]), ["/222/media", "/m1", "/222/media_publish", "/111/feed"]); assert.match(calls[0].body, /\/media\/\w+\.mp4/); assert.match(calls[3].body, /\?ref=fa-/); assert.equal(calls[0].auth, "Bearer test-token");
  assert.match((await admin.get("/admin/content")).text, /TikTok/);
});
test("support answers known questions and leaves money matters to a person", async () => {
  const a = agent(s.url), { tick } = await import("../src/operator.ts");
  const one = await a.post("/support", { email: "x@example.com", subject: "כמה זה עולה", body: "יש מנוי? איזה חבילות יש" }), two = await a.post("/support", { email: "x@example.com", subject: "החזר", body: "שילמתי ולא נפתח לי" }); await tick();
  assert.match((await a.get(one.to)).text, /אין מנוי/); assert.doesNotMatch((await a.get(two.to)).text, /תשובה אוטומטית/); assert.match((await admin.get("/admin/support")).text, /שילמתי ולא נפתח/);
});
test("partners: one permission message, nothing more without a yes", async () => {
  await admin.post("/admin/partners/import", { csv: 'name,role,website,channel,contact,source_url,notes\n"סטודיו, בדיקה",מעצבת,example.com,אימייל,a@example.com,https://example.com/contact,\n' });
  const id = (await q("SELECT id FROM leads"))[0].id, d = () => admin.post(`/admin/partners/${id}/draft`); await d(); await d();
  const xs = await q("SELECT * FROM drafts"); assert.equal(xs.length, 1); assert.match(xs[0].body, /ההודעה היחידה/);
  await admin.post(`/admin/drafts/${xs[0].id}`, { do: "approved", body: xs[0].body }); await admin.post(`/admin/drafts/${xs[0].id}`, { do: "done" });
  assert.match(msg((await d()).to), /אין לשלוח הודעה נוספת/);
  await admin.post("/admin/drafts/answer", { question: "קיבלתי הצעה לאמבטיה, איך יודעים שיש איטום?" }); assert.match((await admin.get("/admin/drafts")).text, /גילוי נאות/);
});
test("every admin page opens; the dashboard shows real sums", async () => {
  for (const p of ["", "/orders", "/content", "/partners", "/drafts", "/support", "/log", "/settings", "?days=7", "?days=90"]) assert.equal((await admin.get(`/admin${p}`)).status, 200, p);
  await admin.post("/admin/costs", { day: "2026-01-02", label: "בדיקה", amount: "10" });
  const sum = (await q("SELECT sum(agorot)::int AS n FROM orders WHERE status = 'paid'"))[0].n / 100, t = (await admin.get("/admin")).text;
  assert.ok(t.includes(`₪${sum}</dd>`)); assert.ok(t.includes(`₪${sum - 10}</bdi>`)); assert.match(t, /<svg/); assert.match((await admin.post("/admin/report")).text, /הכנסה מאושרת/);
});
test("password reset, sign-out, account limits", async () => {
  const r = await admin.post("/admin/reset", { email: "one@example.com" }), t = /reset=([\w-]+)/.exec(r.to)![1], a = agent(s.url);
  assert.match((await a.post(`/reset/${t}`, { password: "another-password-2" })).to, /app/); assert.match((await a.post(`/reset/${t}`, { password: "another-password-3" })).to, /forgot/);
  await a.post("/logout"); assert.match((await a.get("/app")).to, /login/); assert.equal((await a.post("/login", { email: "one@example.com", password: "long-password-1" })).status, 401);
  assert.equal((await a.post("/login", { email: "one@example.com", password: "another-password-2", next: "//evil.example" })).to, "/app");
});
test("backup restores everything, and cron needs its key", async () => {
  const { makeBackup, readBackup } = await import("../src/backup.ts"), f = await makeBackup("backup-key-for-tests"), d = readBackup(f, "backup-key-for-tests");
  assert.equal(d.data.orders.length, (await q("SELECT 1 FROM orders")).length); assert.ok(!f.toString("latin1").includes("one@example.com")); assert.throws(() => readBackup(f, "wrong-key-wrong-key"));
  const a = agent(s.url); assert.equal((await a.post("/cron/tick")).status, 404); assert.equal((await a.post("/cron/tick", {}, { authorization: "Bearer cron-test" })).status, 200); assert.equal((await a.post("/cron/backup", {}, { authorization: "Bearer cron-test" })).status, 200);
});
test("deleting a check removes its data and keeps the payment record", async () => {
  const x = await buyer("del@example.com", "basic"); await x.a.up(`${x.order}/claim`, claim({ reference: "313131" }));
  assert.match(msg((await x.a.post(`${x.base}/delete`)).to), /תשלום בבדיקה/); await admin.post(`/admin/orders/${x.oid}/paid`, { amount: "49", via: "bank", reference: "313131", seen: "1" });
  assert.match((await x.a.post(`${x.base}/delete`)).to, /deleted/); assert.equal((await x.a.get(x.base)).status, 404); assert.equal((await x.a.get(x.order)).status, 200);
  assert.equal((await q("SELECT count(*)::int AS n FROM errors WHERE place NOT IN ('read')"))[0].n, 0, JSON.stringify(await q("SELECT place, message FROM errors")));
});
