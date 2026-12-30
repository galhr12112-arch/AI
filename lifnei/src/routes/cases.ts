import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { aiProvider, answerAboutQuotes, readQuote } from "../ai.ts";
import * as auth from "../auth.ts";
import { FREE, has, ils, limits, planName, priceFrom, productBySku, RANK, type Plan } from "../catalog.ts";
import { config } from "../config.ts";
import { allow, canSell, event, getSettings, id, logError, one, q, token, tx, type Row } from "../db.ts";
import { analyse, message, nis } from "../engine.ts";
import { day, html, isoDay, when, type Html } from "../html.ts";
import { writeNotes } from "../operator.ts";
import { claimPaid, createOrder, PaymentError } from "../orders.ts";
import { cleanQuote, parseText, type Quote } from "../quote.ts";
import { readFiles, sniff } from "../read.ts";
import { noNul, srcOf, str } from "../req.ts";
import { KINDS, type Kind } from "../topics.ts";
import { notice, page, say } from "../views/layout.ts";
import { annexDoc, card, headline, matrix, packs, sheet, type AnnexForm } from "../views/report.ts";

export const cases = Router();
const MB = 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 6 * MB, files: 4, fields: 20, fieldSize: 60_000, parts: 26 } });
const back = (res: Response, to: string, e: string) => res.redirect(303, `${to}${to.includes("?") ? "&" : "?"}${say(e)}`);
/** Runs the upload parser and turns its limits into a readable message. */
const files = (name: string, max: number, to: (req: Request) => string) => (req: Request, res: Response, next: NextFunction) =>
  upload.array(name, max)(req, res, (e: any) => { req.body = noNul(req.body ?? {}); if (!e) return next(); if (e.name !== "MulterError") return next(Object.assign(e, { status: 400 })); back(res, to(req), e.code === "LIMIT_FILE_SIZE" ? "הקובץ גדול מדי. אפשר עד 6MB לקובץ." : `אפשר להעלות עד ${max} קבצים.`); });

export const checkForm = (o: { kind?: string; caseToken?: string; cta?: string } = {}) => html`<form method="post" action="/check" enctype="multipart/form-data" class="check-form" data-busy="קוראים את ההצעה…">${o.caseToken ? html`<input type="hidden" name="case" value="${o.caseToken}">` : html`<div class="field"><label for="kind">מה משפצים?</label><select id="kind" name="kind">${Object.entries(KINDS).map(([k, t]) => html`<option value="${k}"${k === (o.kind ?? "bath") ? html` selected` : null}>${t}</option>`)}</select></div>`}
<div class="field"><label for="text">הדביקו את ההצעה</label><textarea id="text" name="text" rows="6" maxlength="40000" placeholder="פירוק חדר אמבטיה 3,500 ₪&#10;אינסטלציה 12,000 ₪&#10;סה״כ 35,900 ₪"></textarea></div>
<div class="field drop"><label for="files">${aiProvider() ? "או צרפו צילום או PDF" : "או צרפו קובץ PDF"}</label><p class="hint" id="fh">${aiProvider() ? "עד 4 קבצים, 6MB לקובץ. הקובץ נקרא ולא נשמר." : "PDF שנשלח כקובץ, לא סריקה. עד 6MB. הקובץ נקרא ולא נשמר."}</p><input id="files" name="files" type="file" multiple accept="${aiProvider() ? "application/pdf,image/jpeg,image/png,image/webp" : "application/pdf"}" aria-describedby="fh"></div>
<button class="go">${o.cta ?? "בדיקה חינם"}</button></form>`;

/** Opens a check: by its secret link while it belongs to nobody, and only to its owner afterwards. */
async function open(req: Request, res: Response): Promise<Row | null> {
  const c = await one("SELECT * FROM cases WHERE token = $1", [req.params.t]);
  if (c && (!c.user_id || c.user_id === req.user?.id)) return c;
  if (c && !req.user) { res.redirect(303, `/login?next=${encodeURIComponent(`/c/${c.token}`)}`); return null; }
  res.status(404).send(page({ title: "לא נמצא", noindex: true, user: req.user, body: html`<div class="wrap narrow"><h1>הבדיקה לא נמצאה</h1><p>בדיקה חינם בלי חשבון נמחקת אחרי 30 יום. אם פתחתם אותה בחשבון אחר, היכנסו אליו.</p><p><a class="btn" href="/">בדיקה חדשה</a></p></div>` }));
  return null;
}
const quotesOf = (c: Row) => q("SELECT * FROM quotes WHERE case_id = $1 ORDER BY created_at, id", [c.id]);
const labelFor = (x: Quote, n: number) => x.contractor || `הצעה ${["א׳", "ב׳", "ג׳", "ד׳"][n] ?? n + 1}`;
const send = (req: Request, res: Response, title: string, body: Html, o: Partial<{ refresh: number; code: number; wide: boolean }> = {}) =>
  void res.status(o.code ?? 200).send(page({ title: `${title} | לפני שחותמים`, noindex: true, user: req.user, refresh: o.refresh, body: html`<div class="wrap${o.wide ? "" : " narrow"}">${notice(req)}${body}</div>` }));
const tabs = (c: Row, here: string, many: boolean) => html`<nav class="subnav" aria-label="הבדיקה">${([["", "ממצאים"], ["/compare", "השוואה"], ["/annex", "נספח עבודה"], ["/changes", "תוספות ושינויים"]] as const).filter(([p]) => p !== "/compare" || many || has(c, "pro")).map(([p, t]) => html`<a href="/c/${c.token}${p}"${p === here ? html` aria-current="page"` : null}>${t}</a>`)}</nav>`;
const upsell = (c: Row, sku: Plan, text: string) => html`<div class="locked"><p>${text}</p><a class="btn go" href="/c/${c.token}/buy">${planName(sku)}, ${ils(priceFrom(c.plan, productBySku(sku)!))}</a></div>`;

cases.post("/check", files("files", 4, (r) => r.get("referer")?.includes("/c/") ? auth.safeNext(r.get("referer")!.replace(/^https?:\/\/[^/]+/, "").replace(/\?.*/, "")) : "/"), async (req, res) => {
  const given = str(req.body.case, 60), text = typeof req.body.text === "string" ? req.body.text.slice(0, 40_000) : "", up = (req.files as Express.Multer.File[] | undefined)?.filter((f) => f.size) ?? [];
  let c: Row | undefined;
  if (given) { c = await one("SELECT * FROM cases WHERE token = $1", [given]); if (!c || (c.user_id && c.user_id !== req.user?.id)) return void res.redirect(303, "/"); }
  const home = c ? `/c/${c.token}/add` : "/", kind = c?.kind ?? (req.body.kind in KINDS ? req.body.kind : "other");
  if (!text.trim() && !up.length) return back(res, home, "הדביקו את ההצעה או צרפו קובץ.");
  const read = up.map((f) => ({ mime: sniff(f.buffer) ?? "", data: f.buffer }));
  if (read.some((f) => !f.mime)) return back(res, home, "אפשר לצרף רק PDF או תמונה (JPG, PNG, WEBP).");
  if (!aiProvider() && read.some((f) => f.mime !== "application/pdf")) return back(res, home, "קריאת צילומים עוד לא פעילה. הדביקו את הטקסט של ההצעה.");
  if (!(await allow(`check:${auth.ipKey(req)}`, c && has(c, "basic") ? 60 : read.length ? config.freeChecksPerDay : config.freeChecksPerDay * 3, 86400))) return back(res, home, "הגעתם למספר הבדיקות היומי. נסו שוב מחר.");
  let data: Quote | null = null;
  if (!read.length) {
    data = parseText(text);
    if (!data.lines.length && !data.total) data = await readQuote([], text);
    if (!data || (!data.lines.length && !data.total)) return back(res, home, "לא מצאנו בטקסט סעיפים או מחירים. הדביקו את ההצעה עצמה, שורה לכל סעיף.");
  }
  const made = await tx(async (t) => {
    if (!c) c = (await t("INSERT INTO cases (id, token, user_id, kind, src) VALUES ($1,$2,$3,$4,$5) RETURNING *", [id(), token(), req.user?.id ?? null, kind, srcOf(req)]))[0];
    else c = (await t("SELECT * FROM cases WHERE id = $1 FOR UPDATE", [c.id]))[0];
    await t("DELETE FROM quotes WHERE case_id = $1 AND status = 'failed'", [c.id]);
    const n = (await t<{ n: number }>("SELECT count(*)::int AS n FROM quotes WHERE case_id = $1", [c.id]))[0].n;
    if (n >= limits(c.plan).quotes) return null;
    return (await t("INSERT INTO quotes (id, case_id, label, status, data) VALUES ($1,$2,$3,$4,$5) RETURNING *", [id(), c.id, data ? labelFor(data, n) : labelFor(cleanQuote({}), n), data ? "review" : "reading", JSON.stringify(data ?? {})]))[0];
  });
  if (!made) return back(res, `/c/${c!.token}`, `בחבילה הזו אפשר ${limits(c!.plan).quotes === 1 ? "הצעה אחת" : `עד ${limits(c!.plan).quotes} הצעות`}.`);
  await event("check", srcOf(req), { kind, how: read.length ? "file" : "text" });
  if (read.length) void readFiles(made.id, read).catch((e) => logError("read", e));
  res.redirect(303, data ? `/c/${c!.token}/q/${made.id}` : `/c/${c!.token}`);
});
cases.get("/c/:t/status", async (req, res) => {
  const r = await one("SELECT count(*) FILTER (WHERE q.status = 'reading')::int AS n FROM quotes q JOIN cases c ON c.id = q.case_id WHERE c.token = $1", [req.params.t]);
  res.json({ busy: Boolean(r?.n) });
});

cases.get("/c/:t", async (req, res) => {
  const c = await open(req, res); if (!c) return;
  const all = await quotesOf(c), reading = all.find((x) => x.status === "reading"), review = all.find((x) => x.status === "review"), bad = all.find((x) => x.status === "failed"), xs = all.filter((x) => x.status === "ready");
  if (reading) return send(req, res, "קוראים את ההצעה", html`<div data-poll="/c/${c.token}/status"><h1 class="wait">קוראים את ההצעה</h1><p role="status">זה לוקח בדרך כלל פחות מדקה. העמוד יתעדכן לבד.</p></div>`, { refresh: 5 });
  if (review) return void res.redirect(303, `/c/${c.token}/q/${review.id}`);
  if (bad) return send(req, res, "לא הצלחנו לקרוא", html`<h1>לא הצלחנו לקרוא את הקובץ</h1><p>${bad.error}</p><div class="card">${checkForm({ caseToken: c.token })}</div>`);
  if (!xs.length) return send(req, res, "הוספת הצעה", html`<h1>הוסיפו הצעה</h1><div class="card">${checkForm({ caseToken: c.token })}</div>`);
  const x = xs.find((y) => y.id === req.query.q) ?? xs[0], r = analyse(x.data, c.kind as Kind), paid = has(c, "basic"), shown = paid ? r.findings : r.findings.slice(0, FREE.shown), rest = r.findings.slice(shown.length), hi = rest.filter((f) => f.level === "high").length;
  if (paid && !x.notes && aiProvider()) void writeNotes().catch((e) => logError("notes", e));
  const order = await one("SELECT * FROM orders WHERE case_id = $1 AND status IN ('claimed','rejected','pending') ORDER BY created_at DESC LIMIT 1", [c.id]);
  const left = limits(c.plan).edits - c.edits, asks = limits(c.plan).questions - c.questions;
  send(req, res, x.label, html`${order ? html`<div class="msg ${order.status === "rejected" ? "err" : "info"}"><a href="/orders/${order.id}">הזמנה ${order.ref}</a>: ${{ claimed: "בודקים שהתשלום נכנס.", rejected: "התשלום עוד לא אושר. יש הסבר בעמוד ההזמנה.", pending: "מחכה לתשלום." }[order.status as "claimed"]}</div>` : null}
${paid || xs.length > 1 ? tabs(c, "", xs.length > 1) : null}${xs.length > 1 ? html`<nav class="pick" aria-label="בחירת הצעה">${xs.map((y) => html`<a href="/c/${c.token}?q=${y.id}"${y.id === x.id ? html` aria-current="true"` : null}>${y.label}</a>`)}</nav>` : null}
<div class="report"><div><h1>${x.label}</h1><p class="soft">${KINDS[c.kind as Kind]}. קראנו ${x.data.lines.length} סעיפים. <a href="/c/${c.token}/q/${x.id}">${paid ? `עדכון ההצעה (נשארו ${Math.max(0, left)} בדיקות חוזרות)` : "תיקון הפרטים"}</a></p>${headline(r)}
<ol class="finds">${shown.map((f, i) => card(f, i, "h2"))}</ol>
${rest.length ? html`<section class="locked" id="open"><h2>${rest.length === 1 ? "יש עוד נקודה אחת" : `יש עוד ${rest.length} נקודות`}${hi ? `, ${hi === 1 ? "אחת מהן" : `${hi} מהן`} לסגור לפני חתימה` : ""}</h2><p>בדוח המלא: כל הנקודות, מה לבקש בכל אחת, והודעה מוכנה לשליחה לקבלן.</p><p><a class="btn go" href="/c/${c.token}/buy">פתיחת הדוח, ${ils(priceFrom(c.plan, productBySku("basic")!))}</a></p><p class="soft nomargin">תשלום אחד, בלי מנוי. יש כמה הצעות? <a href="/c/${c.token}/buy">אפשר להשוות ביניהן</a>.</p></section>` : null}
${paid && x.notes?.length ? html`<section><h2>עוד על הניסוח</h2><p class="soft">את ההערות האלה כתב AI מתוך ההצעה. ודאו מול המקור.</p><ol class="finds">${x.notes.map((n: any) => html`<li class="find low"><span class="lv">${n.row ? `סעיף ${n.row}: ${x.data.lines[n.row - 1]?.t}` : "תנאי כללי"}</span><p>${n.text}</p><p class="ask"><strong>מה לבקש:</strong> ${n.ask}</p></li>`)}</ol></section>` : null}
${paid ? html`<section class="card"><h2>הודעה לקבלן</h2><p>בלי האשמות, רק שאלות. ערכו כרצונכם ושלחו בעצמכם.</p><label class="vh" for="msg">נוסח ההודעה</label><textarea id="msg" rows="14">${message(x.data, r)}</textarea><p></p><button type="button" data-copy="msg">העתקה</button></section>` : null}
${paid && aiProvider() ? html`<section id="qa"><h2>שאלה על ההצעה</h2>${(c.qa as any[]).map((a) => html`<div class="talk"><strong>${a.q}</strong>\n${a.a}</div>`)}${asks > 0 ? html`<form method="post" action="/c/${c.token}/ask" class="card" data-busy="חושבים…"><label for="question">מה לא ברור?</label><p class="hint" id="qh">נשארו ${asks} שאלות. עונה AI, לפי מה שכתוב בהצעות.</p><textarea id="question" name="question" rows="3" maxlength="600" aria-describedby="qh" required></textarea><p></p><button>שליחה</button></form>` : html`<p>השתמשתם בכל השאלות שבחבילה.</p>`}</section>` : null}
${r.good.length ? html`<section><h2>מה כן סגור</h2><ul class="good">${r.good.slice(0, paid ? 99 : 4).map((g) => html`<li>${g}</li>`)}</ul>${!paid && r.good.length > 4 ? html`<p class="soft">ועוד ${r.good.length - 4}.</p>` : null}</section>` : null}
${paid ? html`<section><h2>עזר לכם?</h2><form method="post" action="/c/${c.token}/feedback" class="row"><label class="vh" for="rating">דירוג</label><select id="rating" name="rating" class="auto"><option value="5">עזר מאוד</option><option value="4">עזר</option><option value="3">ככה ככה</option><option value="2">לא ממש</option><option value="1">לא עזר</option></select><label class="vh" for="fb">מה היה חסר?</label><input id="fb" name="body" placeholder="מה היה חסר?" maxlength="500" class="auto grow"><button class="alt">שליחה</button></form></section>` : null}
<section class="noprint row">${xs.length < limits(c.plan).quotes ? html`<a class="btn alt" href="/c/${c.token}/add">הוספת הצעה להשוואה</a>` : null}${paid ? html`<button type="button" class="alt" data-print>הדפסה או PDF</button>` : null}<form method="post" action="/c/${c.token}/delete" data-confirm="למחוק את הבדיקה וכל מה שיש בה? אי אפשר לשחזר."><button class="danger">מחיקת הבדיקה</button></form></section></div>
<aside>${sheet(x.data, r)}</aside></div>`, { wide: true });
});

const lineRow = (l: Partial<Quote["lines"][number]>, n: number) => html`<tr><td><input name="t" aria-label="סעיף ${n}" value="${l.t}" maxlength="300"></td><td class="p"><input name="qty" aria-label="כמות בסעיף ${n}" inputmode="decimal" placeholder="כמות" value="${l.qty}"></td><td class="p"><input name="unit" aria-label="יחידה בסעיף ${n}" placeholder="יחידה" value="${l.unit}" maxlength="20"></td><td class="p"><input name="price" aria-label="מחיר ליחידה בסעיף ${n}" inputmode="decimal" placeholder="ליחידה ₪" value="${l.price}"></td><td class="p"><input name="lt" aria-label="סכום בסעיף ${n}" inputmode="decimal" placeholder="סכום ₪" value="${l.total}"></td></tr>`;
cases.get("/c/:t/q/:id", async (req, res) => {
  const c = await open(req, res); if (!c) return;
  const x = await one("SELECT * FROM quotes WHERE id = $1 AND case_id = $2 AND status IN ('review','ready')", [req.params.id, c.id]);
  if (!x) return void res.redirect(303, `/c/${c.token}`);
  const d: Quote = x.data, first = x.status === "review", many = (await quotesOf(c)).length > 1;
  send(req, res, "מה קראנו", html`<h1>${first ? "זה מה שקראנו. נכון?" : "עדכון ההצעה"}</h1><p>${first ? "תקנו מה שלא יצא מדויק. הבדיקה מתבססת על הטבלה הזו." : `כל שמירה מפעילה בדיקה חוזרת. נשארו ${Math.max(0, limits(c.plan).edits - c.edits)}.`}</p>
<form method="post" data-busy="בודקים…"><div class="two"><div class="field"><label for="contractor">שם הקבלן</label><input id="contractor" name="contractor" value="${d.contractor}" maxlength="80"></div><div class="field"><label for="license">מספר קבלן רשום, אם כתוב</label><input id="license" name="license" value="${d.license}" maxlength="20"></div></div>
<h2>סעיפים</h2><div class="scroll"><table class="lines"><thead><tr><th>סעיף</th><th>כמות</th><th>יחידה</th><th>מחיר ליחידה</th><th>סכום</th></tr></thead><tbody>${[...d.lines, {}, {}].map((l, i) => lineRow(l, i + 1))}</tbody></table></div><p><button type="button" class="small alt" data-addline>עוד סעיף</button></p>
<div class="two"><div class="field"><label for="total">סך הכול בהצעה (₪)</label><input id="total" name="total" inputmode="decimal" value="${d.total}"></div><fieldset class="field"><legend>המחיר כולל מע"מ?</legend>${([["in", "כולל"], ["out", "לא כולל"], ["?", "לא כתוב"]] as const).map(([v, t]) => html`<label class="check"><input type="radio" name="vat" value="${v}"${d.vat === v ? html` checked` : null}><span>${t}</span></label>`)}</fieldset></div>
<h2>תשלומים</h2><p class="hint">מתי משלמים וכמה אחוזים. אם לא כתוב, השאירו ריק.</p><table class="lines pays"><thead><tr><th>מתי</th><th>אחוז</th></tr></thead><tbody>${[...d.pay, ...Array(Math.max(1, 4 - d.pay.length)).fill({})].map((p: any, i) => html`<tr><td><input name="pt" aria-label="שלב תשלום ${i + 1}" value="${p.t}" maxlength="200"></td><td class="p"><input name="pct" aria-label="אחוז בשלב ${i + 1}" inputmode="decimal" placeholder="%" value="${p.pct}"></td></tr>`)}</tbody></table>
<div class="field"><label for="notes">תנאים והערות</label><p class="hint" id="nh">כל תנאי בשורה: מה לא כלול, חומרים, אחריות, מועדים, ביטוח.</p><textarea id="notes" name="notes" rows="6" maxlength="8000" aria-describedby="nh">${d.notes}</textarea></div>
<button class="go">${first ? "הכול נכון, לבדיקה" : "שמירה ובדיקה חוזרת"}</button></form>${many ? html`<form method="post" action="/c/${c.token}/q/${x.id}/delete" data-confirm="להסיר את ההצעה הזו?"><p></p><button class="small danger">הסרת ההצעה</button></form>` : null}`, { wide: true });
});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
cases.post("/c/:t/q/:id", async (req, res) => {
  const c = await open(req, res); if (!c) return;
  const b = req.body, col = (k: string) => list(b[k]), t = col("t"), qty = col("qty"), unit = col("unit"), price = col("price"), lt = col("lt"), pct = col("pct");
  const data = cleanQuote({ ...b, lines: t.map((x, i) => ({ t: x, qty: qty[i], unit: unit[i], price: price[i], total: lt[i] })), pay: col("pt").map((x, i) => ({ t: x, pct: pct[i] })) });
  for (const l of data.lines) if (l.total === null && l.qty !== null && l.price !== null) l.total = Math.round(l.qty * l.price);
  if (!data.lines.length && !data.total) return back(res, req.path, "צריך לפחות סעיף אחד או סכום כולל.");
  const r = await tx(async (x) => {
    const cc = (await x("SELECT * FROM cases WHERE id = $1 FOR UPDATE", [c.id]))[0], old = (await x("SELECT * FROM quotes WHERE id = $1 AND case_id = $2", [req.params.id, c.id]))[0];
    if (!old || !["review", "ready"].includes(old.status)) return "gone";
    if (old.status === "ready" && cc.edits >= limits(cc.plan).edits) return "limit";
    const n = (await x<{ n: number }>("SELECT count(*)::int AS n FROM quotes WHERE case_id = $1 AND (created_at, id) < ($2, $3)", [c.id, old.created_at, old.id]))[0].n;
    await x("UPDATE quotes SET data = $2, label = $3, status = 'ready', notes = NULL WHERE id = $1", [old.id, JSON.stringify(data), labelFor(data, n)]);
    await x("UPDATE cases SET edits = edits + $2, updated_at = now() WHERE id = $1", [c.id, old.status === "ready" ? 1 : 0]);
    return old.status === "review" ? "first" : "again";
  });
  if (r === "limit") return back(res, `/c/${c.token}`, "השתמשתם בכל הבדיקות החוזרות שבחבילה.");
  if (r === "first") await event("report", c.src, { kind: c.kind });
  res.redirect(303, `/c/${c.token}${r === "gone" ? "" : `?q=${req.params.id}`}`);
});
cases.post("/c/:t/q/:id/delete", async (req, res) => {
  const c = await open(req, res); if (!c) return;
  const gone = await one("DELETE FROM quotes WHERE id = $1 AND case_id = $2 AND (SELECT count(*) FROM quotes WHERE case_id = $2) > 1 RETURNING id", [req.params.id, c.id]);
  if (gone) await q("UPDATE cases SET edits = edits + 1 WHERE id = $1", [c.id]); // swapping quotes uses up re-checks
  res.redirect(303, `/c/${c.token}`);
});
cases.get("/c/:t/add", async (req, res) => {
  const c = await open(req, res); if (!c) return;
  if ((await quotesOf(c)).filter((x) => x.status !== "failed").length >= limits(c.plan).quotes) return send(req, res, "הוספת הצעה", html`<h1>הוספת הצעה</h1>${has(c, "pro") ? html`<p>יש כבר 4 הצעות בבדיקה. אפשר להסיר אחת בעמוד העדכון שלה.</p>` : upsell(c, "pro", "אפשר להשוות עד 4 הצעות, סעיף מול סעיף ועל אותו בסיס מע\"מ.")}`);
  send(req, res, "הוספת הצעה", html`<h1>הצעה נוספת להשוואה</h1><p>אותו סוג עבודה: ${KINDS[c.kind as Kind]}.</p><div class="card">${checkForm({ caseToken: c.token, cta: "הוספה" })}</div>`);
});
cases.get("/c/:t/compare", async (req, res) => {
  const c = await open(req, res); if (!c) return;
  const xs = (await quotesOf(c)).filter((x) => x.status === "ready");
  send(req, res, "השוואה", html`${tabs(c, "/compare", xs.length > 1)}<h1>השוואת הצעות</h1>${!has(c, "pro") ? upsell(c, "pro", "ההשוואה פתוחה בחבילות השוואה ועד החתימה.") : xs.length < 2 ? html`<p>צריך לפחות שתי הצעות.</p><a class="btn" href="/c/${c.token}/add">הוספת הצעה</a>` : html`${matrix(xs.map((x) => ({ label: x.label, q: x.data })), c.kind)}<p class="soft">״כתוב״ אומר שהנושא מופיע בהצעה, ולא שהוא מבוצע טוב. ״הוחרג״ אומר שכתוב שהוא לא כלול.</p><button type="button" class="alt noprint" data-print>הדפסה או PDF</button>`}`, { wide: true });
});

const AF: [keyof AnnexForm, string][] = [["owner", "שם המזמין או המזמינה"], ["contractor", "שם הקבלן או החברה"], ["address", "כתובת העבודה"], ["price", "מחיר סופי כולל מע\"מ (₪)"], ["start", "תאריך התחלה"], ["days", "ימי עבודה"], ["late", "פיצוי ליום איחור (₪)"], ["warranty", "אחריות (חודשים)"]];
cases.get("/c/:t/annex", async (req, res) => {
  const c = await open(req, res); if (!c) return;
  const xs = (await quotesOf(c)).filter((x) => x.status === "ready"), x = xs.find((y) => y.id === (req.query.q ?? c.annex.quote)) ?? xs[0];
  if (!has(c, "premium") || !x) return send(req, res, "נספח עבודה", html`${tabs(c, "/annex", xs.length > 1)}<h1>נספח עבודה</h1>${x ? upsell(c, "premium", "מסמך להדפסה שמצרפים להצעה: מה כלול, מה סוכם על מה שהיה חסר, תשלומים לפי שלבים, מועדים ואחריות.") : html`<p>קודם הוסיפו הצעה.</p>`}`);
  send(req, res, "נספח עבודה", html`<div class="noprint">${tabs(c, "/annex", xs.length > 1)}<h1>נספח עבודה</h1><form method="post" class="card"><div class="two">${xs.length > 1 ? html`<div class="field"><label for="quote">לפי איזו הצעה</label><select id="quote" name="quote">${xs.map((y) => html`<option value="${y.id}"${y.id === x.id ? html` selected` : null}>${y.label}</option>`)}</select></div>` : null}${AF.map(([k, t]) => html`<div class="field"><label for="${k}">${t}</label><input id="${k}" name="${k}" value="${c.annex[k]}" maxlength="120"></div>`)}</div><div class="row"><button>עדכון המסמך</button><button type="button" class="alt" data-print>הדפסה או PDF</button></div></form><p></p></div>${annexDoc(x.data, analyse(x.data, c.kind), c.kind, c.annex)}`, { wide: true });
});
cases.post("/c/:t/annex", async (req, res) => {
  const c = await open(req, res); if (!c) return;
  if (has(c, "premium")) await q("UPDATE cases SET annex = $2, updated_at = now() WHERE id = $1", [c.id, JSON.stringify(Object.fromEntries([...AF.map(([k]) => k), "quote"].map((k) => [k, str(req.body[k], 120)])))]);
  res.redirect(303, `/c/${c.token}/annex`);
});
cases.get("/c/:t/changes", async (req, res) => {
  const c = await open(req, res); if (!c) return;
  const many = (await quotesOf(c)).length > 1, cs = await q("SELECT *, day::text AS d FROM changes WHERE case_id = $1 ORDER BY day, created_at", [c.id]), sum = cs.reduce((a, x) => a + x.agorot, 0);
  send(req, res, "תוספות ושינויים", html`${tabs(c, "/changes", many)}<h1>תוספות ושינויים</h1>${!has(c, "premium") ? upsell(c, "premium", "יומן שמראה בכל רגע כמה נוסף למחיר, ומה אושר ומתי.") : html`${cs.length ? html`<div class="scroll" tabindex="0" role="region" aria-label="יומן שינויים"><table><thead><tr><th>תאריך</th><th>מה השתנה</th><th class="num">מחיר</th><th class="noprint"><span class="vh">פעולה</span></th></tr></thead><tbody>${cs.map((x) => html`<tr><td>${day(x.d)}</td><td>${x.body}</td><td class="num"><bdi>${nis(x.agorot / 100)}</bdi></td><td class="noprint"><form method="post" action="/c/${c.token}/changes/${x.id}/delete"><button class="small danger">מחיקה<span class="vh"> של ${x.body}</span></button></form></td></tr>`)}</tbody><tfoot><tr><td colspan="2">סך השינויים</td><td class="num"><bdi>${nis(sum / 100)}</bdi></td><td class="noprint"></td></tr></tfoot></table></div>` : html`<p>עוד אין שינויים.</p>`}<br><form method="post" class="card noprint"><h2>רישום שינוי</h2><div class="field"><label for="day">תאריך האישור</label><input id="day" name="day" type="date" value="${isoDay()}" required></div><div class="field"><label for="body">מה סוכם</label><input id="body" name="body" maxlength="300" required></div><div class="field"><label for="amount">תוספת למחיר (₪)</label><p class="hint" id="ah">אם המחיר ירד, כתבו מינוס לפני המספר.</p><input id="amount" name="amount" inputmode="text" aria-describedby="ah" required></div><button>הוספה</button></form>`}`);
});
cases.post("/c/:t/changes", async (req, res) => {
  const c = await open(req, res); if (!c) return;
  const n = Math.round(Number(str(req.body.amount).replace(/[₪,\s]/g, "")) * 100), d = str(req.body.day, 10), body = str(req.body.body, 300);
  if (!Number.isFinite(n) || Math.abs(n) > 1e9 || !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)) || !body) return back(res, `/c/${c.token}/changes`, "בדקו את התאריך, התיאור והסכום.");
  if (has(c, "premium")) await q("INSERT INTO changes (id, case_id, day, body, agorot) SELECT $1,$2,$3,$4,$5 WHERE (SELECT count(*) FROM changes WHERE case_id = $2) < 300", [id(), c.id, d, body, n]);
  res.redirect(303, `/c/${c.token}/changes`);
});
cases.post("/c/:t/changes/:id/delete", async (req, res) => { const c = await open(req, res); if (!c) return; await q("DELETE FROM changes WHERE id = $1 AND case_id = $2", [req.params.id, c.id]); res.redirect(303, `/c/${c.token}/changes`); });
cases.post("/c/:t/ask", async (req, res) => {
  const c = await open(req, res); if (!c) return;
  const text = str(req.body.question, 600), to = `/c/${c.token}`;
  if (!text || !has(c, "basic")) return void res.redirect(303, to);
  const mine = await one("UPDATE cases SET questions = questions + 1 WHERE id = $1 AND questions < $2 RETURNING id", [c.id, limits(c.plan).questions]);
  if (!mine) return back(res, to, "השתמשתם בכל השאלות שבחבילה.");
  const a = await answerAboutQuotes(text, (await quotesOf(c)).filter((x) => x.status === "ready").map((x) => ({ label: x.label, q: x.data })), KINDS[c.kind as Kind]);
  if (!a) { await q("UPDATE cases SET questions = questions - 1 WHERE id = $1", [c.id]); return back(res, to, "לא הצלחנו לענות עכשיו. השאלה לא נספרה, נסו שוב מאוחר יותר."); }
  await q("UPDATE cases SET qa = qa || $2::jsonb WHERE id = $1", [c.id, JSON.stringify([{ q: text, a: a.answer.slice(0, 3000) }])]);
  res.redirect(303, `${to}#qa`);
});
cases.post("/c/:t/feedback", async (req, res) => {
  const c = await open(req, res); if (!c) return;
  const n = Number(req.body.rating);
  if (Number.isInteger(n) && n >= 1 && n <= 5 && (await allow(`fb:${c.id}`, 5, 86400))) await q("INSERT INTO feedback (id, user_id, case_id, rating, body) VALUES ($1,$2,$3,$4,$5)", [id(), req.user?.id ?? null, c.id, n, str(req.body.body, 500)]);
  res.redirect(303, `/c/${c.token}?m=thanks`);
});
cases.post("/c/:t/delete", async (req, res) => {
  const c = await open(req, res); if (!c) return;
  const gone = await one("DELETE FROM cases WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM orders WHERE case_id = $1 AND status = 'claimed') RETURNING id", [c.id]);
  if (!gone) return back(res, `/c/${c.token}`, "יש תשלום בבדיקה על ההזמנה הזו. אפשר למחוק אחרי שהוא ייסגר.");
  res.redirect(303, req.user ? "/app?m=deleted" : "/?m=deleted");
});

/* buying */
cases.get("/c/:t/buy", async (req, res) => {
  const c = await open(req, res); if (!c) return;
  const s = await getSettings(), can = canSell(s);
  send(req, res, "בחירת חבילה", html`<h1>בחירת חבילה</h1>${can ? null : html`<div class="msg info">המכירה עוד לא נפתחה. הבדיקה החינמית פעילה.</div>`}${packs((sku) => RANK[sku] <= RANK[c.plan as Plan] ? html`<p><strong>פתוח אצלכם</strong></p>` : can ? html`<form method="post" action="/c/${c.token}/order"><input type="hidden" name="sku" value="${sku}"><button class="${sku === "pro" ? "go" : "alt"}">${c.plan === "free" ? "בחירה" : `שדרוג ב־${ils(priceFrom(c.plan, productBySku(sku)!))}`}</button></form>` : null, "h2")}<p>המחיר סופי. משלמים בביט או בהעברה בנקאית, והחבילה נפתחת אחרי שבדקנו שהתשלום נכנס.${req.user ? "" : " בשלב הבא תפתחו חשבון, כדי שהדוח יישמר אצלכם."}</p>`, { wide: true });
});
cases.post("/c/:t/order", async (req, res) => {
  const c = await open(req, res); if (!c) return;
  const p = productBySku(req.body.sku);
  if (!p || !canSell(await getSettings())) return void res.redirect(303, `/c/${c.token}/buy?m=cant`);
  if (!req.user) return void res.redirect(303, `/signup?next=${encodeURIComponent(`/c/${c.token}/buy`)}`);
  if (!c.user_id && !(await one("UPDATE cases SET user_id = $2 WHERE id = $1 AND user_id IS NULL RETURNING id", [c.id, req.user.id]))) return void res.redirect(303, `/c/${c.token}`);
  try { const o = await createOrder(req.user, c, p, c.src || srcOf(req)); res.redirect(303, `/orders/${o.id}`); } catch (e) { if (!(e instanceof PaymentError)) throw e; back(res, `/c/${c.token}/buy`, e.message); }
});

export const ORDER: Record<string, string> = { pending: "מחכה לתשלום", claimed: "בודקים שהתשלום נכנס", rejected: "התשלום לא אושר", paid: "שולם ונפתח", cancelled: "נסגרה", refunded: "הוחזרה" };
cases.get("/orders/:id", auth.needUser, async (req, res, next) => {
  const o = await one("SELECT o.*, c.token FROM orders o LEFT JOIN cases c ON c.id = o.case_id WHERE o.id = $1 AND o.user_id = $2", [req.params.id, req.user!.id]);
  if (!o) return next();
  const s = await getSettings(), p = productBySku(o.sku)!, v = o.claim ?? {}, form = ["pending", "rejected", "cancelled"].includes(o.status);
  const ways = [s.bit && (["bit", "ביט", s.bit, "פותחים את ביט, שולחים את הסכום, וכותבים את קוד ההזמנה בהערה."] as const), s.bank && (["bank", "העברה בנקאית", s.bank, "כותבים את קוד ההזמנה בתיאור ההעברה."] as const)].filter(Boolean) as (readonly [string, string, string, string])[];
  send(req, res, `הזמנה ${o.ref}`, html`<h1>${o.status === "paid" ? "אישור רכישה" : `תשלום על ״${p.name}״`}</h1>
<dl class="order"><div><dt>הזמנה</dt><dd><bdi>${o.ref}</bdi></dd></div><div><dt>חבילה</dt><dd>${p.name}</dd></div><div><dt>סכום סופי</dt><dd>${ils(o.agorot)}</dd></div><div><dt>מצב</dt><dd>${ORDER[o.status]}</dd></div></dl>
${o.status === "paid" ? html`<p>אושר ב־${when(o.paid_at)}, ${o.paid_via === "bit" ? "ביט" : "העברה בנקאית"}. מוכר: ${s.businessName}${s.ownerId ? `, ${s.ownerId}` : ""}.${o.receipt_no ? ` מספר קבלה: ${o.receipt_no}.` : ""}</p><p class="soft">זה אישור רכישה, ולא קבלה או חשבונית.</p>${o.token ? html`<p><a class="btn go" href="/c/${o.token}">לדוח המלא</a></p>` : null}` : null}
${o.status === "claimed" ? html`<div class="msg info">קיבלנו דיווח על ${ils(v.agorot)} מ${v.payer}, אסמכתא ${v.reference}. אדם בודק שהכסף נכנס לחשבון, ואז החבילה נפתחת לבד${"" /* the mail line depends on mail being on */}. אפשר לסגור את העמוד.</div>` : null}
${o.status === "refunded" ? html`<p>ההזמנה הוחזרה והחבילה נסגרה.</p>` : null}
${o.status === "rejected" ? html`<div class="msg err"><strong>התשלום עוד לא אושר.</strong> ${o.reject_reason}</div>` : null}
${form ? html`<ol class="steps pay"><li><h2>שולחים ${ils(o.agorot)}</h2><p>קוד ההזמנה: <strong id="ref">${o.ref}</strong> <button type="button" class="small alt" data-copy="ref">העתקה</button></p><div class="two">${ways.map(([k, t, d, how]) => html`<div class="card"><h3>${t}</h3><p class="prewrap" id="w-${k}">${d}</p><p class="soft">${how}</p><button type="button" class="small alt" data-copy="w-${k}">העתקת הפרטים</button></div>`)}</div></li>
<li><h2>מספרים לנו ששילמתם</h2><form method="post" action="/orders/${o.id}/claim" enctype="multipart/form-data" class="card" data-busy="שולחים…"><fieldset class="field"><legend>איך שילמתם?</legend>${ways.map(([k, t], i) => html`<label class="check"><input type="radio" name="method" value="${k}"${(v.method ?? ways[0][0]) === k || (i === 0 && !v.method) ? html` checked` : null} required><span>${t}</span></label>`)}</fieldset><div class="two"><div class="field"><label for="payer">שם המשלם</label><p class="hint" id="p1">כמו שהוא מופיע בחשבון שממנו יצא הכסף</p><input id="payer" name="payer" aria-describedby="p1" maxlength="80" value="${v.payer}" required></div><div class="field"><label for="amount">הסכום שהועבר (₪)</label><p class="hint" id="p2">בדיוק ${ils(o.agorot)}</p><input id="amount" name="amount" aria-describedby="p2" inputmode="decimal" value="${v.agorot ? v.agorot / 100 : ""}" required></div><div class="field"><label for="reference">מספר אסמכתא או פעולה</label><p class="hint" id="p3">מופיע באישור הפעולה</p><input id="reference" name="reference" aria-describedby="p3" class="ltr" maxlength="40" value="${v.reference}" required></div><div class="field"><label for="pday">תאריך ההעברה</label><p class="hint" id="p4">היום ששלחתם</p><input id="pday" name="day" type="date" aria-describedby="p4" max="${isoDay()}" value="${v.day ?? isoDay()}" required></div></div><div class="field"><label for="proof">צילום של אישור הפעולה (לא חובה)</label><p class="hint" id="p5">JPG, PNG או PDF עד 6MB. הצילום עוזר לנו למצוא את התשלום, אבל לא מחליף את הבדיקה בחשבון.</p><input id="proof" name="proof" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" aria-describedby="p5"></div><button class="go">שילמתי, אפשר לבדוק</button></form></li></ol>` : null}`);
});
cases.post("/orders/:id/claim", auth.needUser, files("proof", 1, (r) => `/orders/${r.params.id}`), async (req, res) => {
  const b = req.body, to = `/orders/${req.params.id}`, agorot = Math.round(Number(str(b.amount).replace(/[₪,\s]/g, "")) * 100), f = (req.files as Express.Multer.File[] | undefined)?.find((x) => x.size), mime = f && sniff(f.buffer);
  const c = { method: b.method === "bit" ? "bit" as const : "bank" as const, payer: str(b.payer, 80), agorot, reference: str(b.reference, 40), day: str(b.day, 10) };
  const o = await one("SELECT * FROM orders WHERE id = $1 AND user_id = $2", [req.params.id, req.user!.id]);
  if (!o) return void res.redirect(303, "/app");
  if (!c.payer || !/\d{3}/.test(c.reference) || !/^\d{4}-\d{2}-\d{2}$/.test(c.day) || Number.isNaN(Date.parse(c.day)) || c.day > isoDay()) return back(res, to, "מלאו שם משלם, מספר אסמכתא ותאריך שכבר היה.");
  if (agorot !== o.agorot) return back(res, to, `הסכום צריך להיות בדיוק ${ils(o.agorot)}. אם שלחתם סכום אחר, כתבו לנו.`);
  if (f && !mime) return back(res, to, "אפשר לצרף רק תמונה או PDF.");
  if (!(await allow(`claim:${o.id}`, 6, 86400))) return back(res, to, "נשלחו יותר מדי דיווחים. כתבו לנו בעמוד העזרה.");
  res.redirect(303, (await claimPaid(o.id, req.user!.id, c, f && mime ? { mime, b64: f.buffer.toString("base64") } : undefined)) ? `${to}?m=claimed` : to);
});

cases.get("/app", auth.needUser, async (req, res) => {
  const cs = await q("SELECT c.*, (SELECT string_agg(label, ', ' ORDER BY created_at) FROM quotes WHERE case_id = c.id AND status <> 'failed') AS labels FROM cases c WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 100", [req.user!.id]), os = await q("SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50", [req.user!.id]);
  send(req, res, "הבדיקות שלי", html`<h1>הבדיקות שלי</h1>${cs.length ? html`<ul class="caselist">${cs.map((c) => html`<li><a href="/c/${c.token}"><strong>${KINDS[c.kind as Kind]}</strong><span>${c.labels || "עוד אין הצעה"}</span></a><span class="tag ${c.plan === "free" ? "" : "good"}">${planName(c.plan)}</span><span class="soft">${day(c.updated_at)}</span></li>`)}</ul>` : html`<p>עוד לא בדקתם הצעה.</p>`}<p><a class="btn" href="/">בדיקה חדשה</a></p>${os.length ? html`<section><h2>הזמנות</h2><ul class="caselist">${os.map((o) => html`<li><a href="/orders/${o.id}"><strong><bdi>${o.ref}</bdi></strong><span>${productBySku(o.sku)!.name}, ${ils(o.agorot)}</span></a><span class="tag ${o.status === "paid" ? "good" : ""}">${ORDER[o.status]}</span></li>`)}</ul></section>` : null}<section><h2>החשבון</h2><p><bdi>${req.user!.email}</bdi></p><form method="post" action="/app/marketing"><label class="check"><input type="checkbox" name="ok" value="1"${req.user!.marketing_ok ? html` checked` : null}><span>אפשר לשלוח לי עדכונים וטיפים באימייל</span></label><p></p><button class="small alt">שמירה</button></form><p></p><form method="post" action="/logout"><button class="small alt">יציאה מהחשבון</button></form></section>`);
});
cases.post("/app/marketing", auth.needUser, async (req, res) => { await q("UPDATE users SET marketing_ok = $2 WHERE id = $1", [req.user!.id, req.body.ok === "1"]); res.redirect(303, "/app?m=saved"); });
