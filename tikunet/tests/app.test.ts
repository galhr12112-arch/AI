import { agent, boot, SELLER, signup } from "./helpers.ts";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { setRepaired, startFixture } from "./fixture.ts";
let s: Awaited<ReturnType<typeof boot>>, fx: Awaited<ReturnType<typeof startFixture>>;
let owner: ReturnType<typeof agent>;
before(async () => { s = await boot(); fx = await startFixture(); owner = agent(s.url); await owner.post("/login", { email: "owner@example.com", password: "owner-password-1" }); });
after(async () => { fx.close(); await s.close(); });
const drain = async () => { const { runQueue } = await import("../src/worker.ts"); for (let i = 0; i < 100; i++) { await runQueue(); if (!(await s.db.one("SELECT 1 FROM scans WHERE status IN ('queued','running')"))) return; await new Promise((r) => setTimeout(r, 200)); } throw new Error("queue stuck"); };
const order = async (a: ReturnType<typeof agent>, sku = "one") => { const r = await a.post("/app/buy", { sku }); return (await s.db.one("SELECT * FROM orders WHERE id = $1", [r.to.split("/").pop()]))!; };
const signed = async (body: object, o: { secret?: string; ts?: number } = {}) => {
  const { hmac } = await import("../src/auth.ts"); const b = JSON.stringify(body), ts = String(o.ts ?? Math.floor(Date.now() / 1000));
  return fetch(s.url + "/webhooks/payment", { method: "POST", body: b, headers: { "x-timestamp": ts, "x-signature": hmac(o.secret ?? "whsec-test", `${ts}.${b}`) } });
};

test("public pages answer and carry security headers", async () => {
  const a = agent(s.url);
  for (const p of ["/", "/sample", "/pricing", "/guides", "/guides/pricing-accessibility", "/support", "/terms", "/privacy", "/accessibility", "/login", "/signup", "/forgot", "/sitemap.xml", "/robots.txt", "/health"]) { const r = await a.get(p); assert.equal(r.status, 200, p); assert.match(r.headers.get("content-security-policy") ?? "", /default-src 'none'/); }
  assert.equal((await a.get("/nothing")).status, 404);
});
test("accounts: validation, duplicate, wrong password, sign-out", async () => {
  const a = agent(s.url);
  assert.equal((await a.post("/signup", { name: "x", email: "a@example.com", password: "short", terms: "1" })).status, 400);
  assert.equal((await a.post("/signup", { name: "x", email: "a@example.com", password: "long-password-1" })).status, 400);
  assert.equal((await signup(a, "owner@example.com")).status, 400, "the admin address cannot be claimed");
  assert.equal((await signup(a, "A@Example.com")).status, 303);
  assert.equal((await a.get("/app")).status, 200);
  assert.equal((await signup(agent(s.url), "a@example.com")).status, 400);
  await a.post("/logout"); assert.equal((await a.get("/app")).status, 302);
  assert.equal((await a.post("/login", { email: "a@example.com", password: "wrong-password" })).status, 401);
  assert.equal((await a.post("/login", { email: "a@example.com", password: "long-password-1", next: "//evil.com" })).to, "/app");
  const row = await s.db.one("SELECT pass_hash FROM users WHERE email = 'a@example.com'"); assert.doesNotMatch(row!.pass_hash, /long-password/);
});
test("repeated wrong passwords are blocked", async () => {
  await signup(agent(s.url), "brute@example.com"); let last = 0;
  for (let i = 0; i < 11; i++) last = (await agent(s.url).post("/login", { email: "brute@example.com", password: "nope-nope-" + i })).status;
  assert.equal(last, 429);
});
test("posts from other sites are refused", async () => {
  const a = agent(s.url);
  assert.equal((await a.post("/scan", { url: "x.com" }, { origin: "https://evil.example" })).status, 403);
  assert.equal((await fetch(s.url + "/logout", { method: "POST" })).status, 403);
});
test("admin pages are closed to visitors and customers", async () => {
  const v = agent(s.url), c = agent(s.url); await signup(c, "nosy@example.com");
  for (const p of ["", "/orders", "/approvals", "/leads", "/support", "/log", "/settings"]) {
    assert.equal((await v.get("/admin" + p)).to, "/login?next=/admin", p);
    assert.equal((await c.get("/admin" + p)).status, 404, p);
    assert.equal((await owner.get("/admin" + p)).status, 200, p);
  }
  assert.equal((await c.post("/admin/settings", SELLER)).status, 404); assert.equal((await c.post("/admin/backup")).status, 404);
  assert.equal((await s.db.getSettings()).businessName, "");
});
test("nothing can be bought before the seller details exist", async () => {
  const a = agent(s.url); await signup(a, "early@example.com");
  assert.match((await a.get("/app/buy")).text, /התשלום באתר עוד ל/);
  assert.equal((await a.post("/app/buy", { sku: "one" })).to, "/app/buy?m=cant");
  await owner.post("/admin/settings", SELLER);
  assert.doesNotMatch((await a.get("/app/buy")).text, /התשלום באתר עוד ל/);
});
test("a claim alone never opens anything; the owner must confirm the exact amount", async () => {
  const a = agent(s.url), b = agent(s.url); await signup(a, "buyer@example.com"); await signup(b, "other@example.com");
  const o = await order(a, "five");
  assert.equal((await b.get(`/app/orders/${o.id}`)).status, 404);
  await b.post(`/app/orders/${o.id}/claim`, { method: "bit", payer: "z" });
  await a.post(`/app/orders/${o.id}/claim`, { method: "bit", payer: "<b>דנה</b>" });
  const { credits } = await import("../src/orders.ts");
  assert.equal(await credits(o.user_id), 0); assert.equal((await a.get("/app/new")).to, "/app/buy?m=nocredit");
  const list = (await owner.get("/admin/orders")).text; assert.match(list, /&lt;b&gt;דנה/); assert.doesNotMatch(list, /<b>דנה/);
  await a.post(`/admin/orders/${o.id}/paid`, { amount: "449", seen: "1", evidence: "x" });
  await owner.post(`/admin/orders/${o.id}/paid`, { amount: "449", evidence: "x" });
  await owner.post(`/admin/orders/${o.id}/paid`, { amount: "440", seen: "1", evidence: "x" });
  await owner.post(`/admin/orders/${o.id}/paid`, { amount: "449", seen: "1", evidence: " " });
  assert.equal(await credits(o.user_id), 0);
  await Promise.all([1, 2, 3].map(() => owner.post(`/admin/orders/${o.id}/paid`, { amount: "₪449", seen: "1", evidence: "29.12 אסמכתא 1" })));
  assert.equal(await credits(o.user_id), 5, "confirming three times credits once");
});
test("payment webhook: signature, freshness, amount, repeats", async () => {
  const a = agent(s.url); await signup(a, "hook@example.com"); const o = await order(a), { credits } = await import("../src/orders.ts");
  const good = { transaction_id: "T1", order_ref: o.ref, amount: 119, currency: "ILS", status: "paid" };
  assert.equal((await signed(good, { secret: "wrong" })).status, 401);
  assert.equal((await signed(good, { ts: 1000 })).status, 401);
  assert.equal((await signed({ ...good, amount: 1 })).status, 422);
  assert.equal((await signed({ ...good, currency: "USD" })).status, 400);
  assert.equal((await signed({ ...good, order_ref: "TKNOPE" })).status, 422);
  assert.deepEqual(await (await signed({ ...good, status: "failed" })).json(), { ignored: true });
  assert.equal(await credits(o.user_id), 0);
  assert.deepEqual(await (await signed(good)).json(), { ok: true, repeated: false });
  assert.deepEqual(await (await signed(good)).json(), { ok: true, repeated: true });
  const o2 = await order(a); assert.equal((await signed({ ...good, order_ref: o2.ref })).status, 422, "one payment cannot pay two orders");
  assert.equal(await credits(o.user_id), 1);
});
test("refund takes back only unused projects", async () => {
  const { credits, markPaid, markRefunded } = await import("../src/orders.ts");
  const a = agent(s.url); await signup(a, "refund@example.com"); const o = await order(a, "five");
  await markPaid({ id: o.id }, { agorot: 44900, via: "bank", by: "t", evidence: "e" });
  await s.db.q("INSERT INTO credit_ledger (id, user_id, delta, reason) VALUES ('used1', $1, -1, 'project')", [o.user_id]);
  assert.equal(await markRefunded(o.id, "הוחזר בהעברה"), 35920);
  assert.equal(await credits(o.user_id), 0);
  await assert.rejects(markRefunded(o.id, "שוב"));
});
test("full journey: free scan, purchase, project, quote, approval, re-scan", { timeout: 120_000 }, async () => {
  const a = agent(s.url);
  const r = await a.post("/scan", { url: fx.url }); assert.equal(r.status, 303); await drain();
  const free = (await a.get(r.to)).text;
  assert.match(free, /תמונות בלי טקסט חלופי/); assert.match(free, /סוגי ליקויים בעמוד הזה/);
  assert.equal((await a.get(r.to.replace("/s/", "/shot/") + ".jpg")).headers.get("content-type"), "image/jpeg");
  await signup(a, "journey@example.com");
  const { markPaid } = await import("../src/orders.ts"); const o = await order(a); await markPaid({ id: o.id }, { agorot: 11900, via: "bank", by: "t", evidence: "e" });
  const made = await Promise.all([1, 2].map(() => a.post("/app/new", { name: "מאפייה", url: fx.url, ok: "1" })));
  assert.equal(made.filter((m) => m.to.startsWith("/app/p/")).length, 1, "one credit opens one project even with two clicks");
  const p = made.find((m) => m.to.startsWith("/app/p/"))!.to; await drain();
  const full = (await a.get(p)).text; assert.match(full, /העמודים שנבדקו/); assert.match(full, /צור קשר/);
  const x = agent(s.url); await signup(x, "stranger@example.com");
  for (const t of ["", "/quote", "/statement"]) assert.equal((await x.get(p + t)).status, 404);
  assert.equal((await x.post(p + "/quote", { title: "x", hours: "1", price: "1", valid: "2030-01-01" })).status, 404);
  await a.post("/app/brand", { studio: "סטודיו <i>ענבר</i>", color: "#aa0000", rate: "300", vat: "18", terms: "תנאי", logo: "data:image/svg+xml;base64,AAAA" });
  assert.equal((await s.db.one("SELECT brand FROM users WHERE email = 'journey@example.com'"))!.brand.studio, undefined, "a bad logo is refused");
  await a.post("/app/brand", { studio: "סטודיו <i>ענבר</i>", color: "#aa0000", rate: "300", vat: "18", terms: "תנאי" });
  assert.match((await a.get(p + "/quote")).text, /תיקון: תמונות/);
  const qt = async () => (await s.db.one("SELECT * FROM quotes WHERE project_id = $1", [p.split("/").pop()]))!;
  const pub = "/q/" + (await qt()).token, client = agent(s.url);
  assert.equal((await client.get(pub)).status, 404, "a draft is not visible");
  await a.post(p + "/quote", { title: ["תיקון תמונות", "בדיקה"], hours: ["2", "1"], price: ["", "250"], intro: "שלום", vat: "18", valid: "2099-01-01" });
  await a.post(p + "/quote/send");
  let page = (await client.get(pub)).text;
  assert.match(page, /₪1,003/); assert.doesNotMatch(page, /תיקונט/); assert.match(page, /סטודיו &lt;i&gt;/); assert.doesNotMatch((await client.get("/r/" + (await s.db.one("SELECT share_token FROM projects WHERE id = $1", [p.split("/").pop()]))!.share_token)).text, /תיקונט/);
  const v = /name="v" value="(\d+)"/.exec(page)![1];
  await a.post(p + "/quote", { title: "תיקון תמונות", hours: "2", price: "900", intro: "שלום", vat: "0", valid: "2099-01-01" });
  assert.equal((await client.post(pub, { name: "לקוח", ok: "1", v })).status, 409, "a changed price must be read again");
  page = (await client.get(pub)).text;
  assert.equal((await client.post(pub, { name: "לקוח", ok: "1", v: /name="v" value="(\d+)"/.exec(page)![1] })).status, 303);
  assert.equal((await qt()).status, "approved");
  assert.match((await a.post(p + "/quote", { title: "אחר", hours: "1", price: "1", vat: "0", valid: "2099-01-01" })).to, /m=cant/, "an approved quote is locked");
  assert.match((await client.get(pub)).text, /₪900/);
  await a.post(p + "/statement", { org: "מאפייה", contact: "נועה", phone: "", email: "n@example.com", place: "" });
  assert.match((await a.get(p + "/statement")).text, /איש קשר: נועה/);
  setRepaired(true); await a.post(p + "/rescan"); await a.post(p + "/rescan"); await drain(); setRepaired(false);
  const after = (await a.get(p)).text; assert.match(after, /הציון עבר מ־/); assert.match(after, /נשארו 4/); assert.match(after, /תוקנו:.*תמונות בלי טקסט חלופי/);
  assert.equal((await a.post(p + "/feedback", { rating: "4", body: "טוב" })).to, `${p}?m=thanks`);
});
test("a site that cannot be scanned gives the credit back", { timeout: 60_000 }, async () => {
  const { credits, markPaid } = await import("../src/orders.ts"); const a = agent(s.url); await signup(a, "fail@example.com"); const o = await order(a);
  await markPaid({ id: o.id }, { agorot: 11900, via: "bank", by: "t", evidence: "e" });
  const p = (await a.post("/app/new", { name: "חסר", url: fx.url + "/missing", ok: "1" })).to;
  assert.equal((await a.post(p + "/return")).to, "/app?m=cant", "not while it is waiting"); await drain();
  assert.match((await a.get(p)).text, /שגיאה 404/);
  assert.equal((await a.post(p + "/return")).to, "/app?m=returned"); assert.equal(await credits(o.user_id), 1);
  assert.equal((await a.post(p + "/return")).to, "/app?m=cant"); assert.equal(await credits(o.user_id), 1);
});
test("hostile page content is shown as text, and free scans are limited", { timeout: 60_000 }, async () => {
  const a = agent(s.url, "10.9.9.9"), r = await a.post("/scan", { url: fx.url + "/xss" }); await drain();
  assert.doesNotMatch((await a.get(r.to)).text, /<script>window/);
  await a.post("/scan", { url: "file:///etc/passwd" });
  for (let i = 0; i < 2; i++) assert.equal((await a.post("/scan", { url: "http://127.0.0.1:1/" })).status, 303);
  assert.equal((await a.post("/scan", { url: fx.url })).status, 400); await drain();
});
test("support: FAQ answer, money goes to a person, follow-up goes to a person", async () => {
  const { tick } = await import("../src/operator.ts"), a = agent(s.url);
  const q1 = (await a.post("/support", { email: "q@example.com", subject: "מחיר", body: "כמה עולה, ויש מנוי לחודש?" })).to.split("?")[0];
  const q2 = (await a.post("/support", { email: "q@example.com", subject: "תשלום", body: "שילמתי ולא נפתח" })).to.split("?")[0];
  await tick();
  assert.match((await a.get(q1)).text, /תשובה אוטומטית/); assert.doesNotMatch((await a.get(q2)).text, /תשובה אוטומטית/);
  await a.post(q1, { body: "עדיין לא ברור" }); await tick();
  assert.equal((await s.db.one("SELECT status FROM tickets WHERE token = $1", [q1.split("/").pop()]))!.status, "open");
  const id = (await s.db.one("SELECT id FROM tickets WHERE token = $1", [q2.split("/").pop()]))!.id;
  await owner.post(`/admin/support/${id}`, { body: "בודקים", do: "reply" }); assert.match((await a.get(q2)).text, /בודקים/);
});
test("leads: one permission request, findings only after a reply, nothing is sent by the system", { timeout: 60_000 }, async () => {
  await owner.post("/admin/leads/import", { csv: `name,website,channel,contact,source_url,notes\n"סטודיו, אחד",${fx.url},אימייל,one@example.com,javascript:alert(1),\n"סטודיו, אחד",${fx.url},אימייל,one@example.com,,\n` });
  const lead = async () => (await s.db.one("SELECT * FROM leads"))!; const l = await lead();
  assert.equal(l.source_url, ""); assert.equal((await s.db.q("SELECT 1 FROM leads")).length, 1);
  const pending = async () => await s.db.one("SELECT * FROM approvals WHERE type = 'outreach' AND status IN ('pending','approved') ORDER BY created_at DESC");
  await owner.post(`/admin/leads/${l.id}/draft`); await owner.post(`/admin/leads/${l.id}/draft`);
  const d = (await pending())!; assert.match(d.body, /אפשר לשלוח לכם דוגמה/); assert.doesNotMatch(d.body, /ליקויי נגישות באתר שלכם|\/s\//);
  await owner.post(`/admin/approvals/${d.id}`, { do: "done", body: "" }); assert.equal((await pending())!.status, "pending", "cannot be marked sent before approval");
  await owner.post(`/admin/approvals/${d.id}`, { do: "approved", body: d.body }); await owner.post(`/admin/approvals/${d.id}`, { do: "done", body: "" });
  assert.equal((await lead()).status, "contacted");
  await owner.post(`/admin/leads/${l.id}/draft`); assert.equal(await pending(), undefined, "no second message without a reply");
  await owner.post(`/admin/leads/${l.id}/status`, { status: "interested" }); await owner.post(`/admin/leads/${l.id}/draft`); await drain();
  assert.match((await pending())!.body, /\/s\/[\w-]+/);
  assert.equal((await s.db.one("SELECT count(*)::int AS n FROM outbox WHERE recipient = 'one@example.com'"))!.n, 0);
});
test("password reset link works once and signs out old sessions", async () => {
  const a = agent(s.url); await signup(a, "reset@example.com");
  const t = (await owner.post("/admin/reset", { email: "reset@example.com" })).to.split("reset=")[1], b = agent(s.url);
  assert.equal((await b.post(`/reset/${t}`, { password: "brand-new-pass-2" })).status, 303);
  assert.equal((await a.get("/app")).status, 302); assert.equal((await agent(s.url).post(`/reset/${t}`, { password: "another-pass-33" })).to, "/forgot");
  assert.equal((await agent(s.url).post("/login", { email: "reset@example.com", password: "brand-new-pass-2" })).to, "/app");
});
test("dashboard numbers come from confirmed payments and recorded costs", async () => {
  await owner.post("/admin/costs", { day: "2026-12-01", label: "דומיין", amount: "50" });
  const { stats } = await import("../src/operator.ts"), t = await stats(new Date(0));
  const sum = (await s.db.one("SELECT sum(agorot - refunded_agorot)::int AS n FROM orders WHERE status IN ('paid','refunded')"))!.n;
  assert.equal(t.revenue, sum); assert.equal(t.costs, 5000);
  const page = (await owner.get("/admin")).text, { ils } = await import("../src/catalog.ts"); assert.ok(page.includes(ils(sum - 5000)));
});
test("cron needs its secret; the encrypted backup restores into an empty database", async () => {
  assert.equal((await fetch(s.url + "/cron/tick", { method: "POST" })).status, 404);
  assert.equal((await fetch(s.url + "/cron/tick", { method: "POST", headers: { authorization: "Bearer cron-test" } })).status, 200);
  const r = await fetch(s.url + "/cron/backup", { method: "POST", headers: { authorization: "Bearer cron-test" } }), file = Buffer.from(await r.arrayBuffer());
  assert.equal(file.includes("journey@example.com"), false);
  const { readBackup, restore } = await import("../src/backup.ts");
  assert.throws(() => readBackup(file, "wrong-key-wrong-key")); const b = readBackup(file, "backup-key-for-tests");
  await assert.rejects(restore(b), /already has users/);
  const before = await s.db.q("SELECT id, email, brand, created_at FROM users ORDER BY id"), money = await s.db.q("SELECT id, status, agorot, paid_at FROM orders ORDER BY id");
  await s.db.q(`TRUNCATE ${s.db.TABLES.join(", ")} CASCADE`); await restore(b);
  assert.deepEqual(await s.db.q("SELECT id, email, brand, created_at FROM users ORDER BY id"), before); assert.deepEqual(await s.db.q("SELECT id, status, agorot, paid_at FROM orders ORDER BY id"), money);
});
