import { contentDraft, lineNotes, supportAnswer } from "./ai.ts";
import { ils } from "./catalog.ts";
import { config } from "./config.ts";
import { fillCalendar, publishDue } from "./content.ts";
import { event, getState, id, logError, one, q, setState, type Row } from "./db.ts";
import { analyse } from "./engine.ts";
import { FACTS, faqMatch, needsHuman } from "./faq.ts";
import { isoDay } from "./html.ts";
import { flushMail, queueMail, tellAdmin } from "./mail.ts";
import type { Quote } from "./quote.ts";
import { KINDS, type Kind } from "./topics.ts";

const TZ = "Asia/Jerusalem";
export const stats = async (from: Date, to = new Date()): Promise<Row> => (await one(`SELECT
  (SELECT count(*)::int FROM events WHERE name = 'visit' AND created_at >= $1 AND created_at < $2) AS visits,
  (SELECT count(*)::int FROM events WHERE name = 'check' AND created_at >= $1 AND created_at < $2) AS checks,
  (SELECT count(*)::int FROM events WHERE name = 'report' AND created_at >= $1 AND created_at < $2) AS reports,
  (SELECT count(*)::int FROM users WHERE NOT is_admin AND created_at >= $1 AND created_at < $2) AS signups,
  (SELECT count(*)::int FROM orders WHERE created_at >= $1 AND created_at < $2) AS orders,
  (SELECT count(*)::int FROM orders WHERE status = 'paid' AND paid_at >= $1 AND paid_at < $2) AS paid,
  (SELECT coalesce(sum(agorot), 0)::int FROM orders WHERE status = 'paid' AND paid_at >= $1 AND paid_at < $2) AS revenue,
  (SELECT coalesce(sum(agorot), 0)::int FROM costs WHERE day >= $1 AND day < $2) AS costs,
  (SELECT count(*)::int FROM errors WHERE created_at >= $1 AND created_at < $2) AS errors`, [from, to]))!;
export const waiting = async () => (await one(`SELECT
  (SELECT count(*)::int FROM orders WHERE status = 'claimed') AS claimed,
  (SELECT count(*)::int FROM orders WHERE status IN ('pending','rejected')) AS pending,
  (SELECT count(*)::int FROM tickets WHERE status = 'open') AS tickets,
  (SELECT count(*)::int FROM drafts WHERE status IN ('pending','approved')) AS drafts,
  (SELECT count(*)::int FROM content WHERE status = 'draft' AND publish_at < now() + interval '7 days') AS content,
  (SELECT count(*)::int FROM content WHERE status = 'failed') AS content_failed`))!;
/** One row per day in Israel, including days when nothing happened. */
export const daily = (days: number) => q<{ day: string; visits: number; checks: number; revenue: number }>(`SELECT to_char(d, 'YYYY-MM-DD') AS day,
  (SELECT count(*)::int FROM events e WHERE e.name = 'visit' AND e.created_at > now() - interval '100 days' AND (e.created_at AT TIME ZONE '${TZ}')::date = d::date) AS visits,
  (SELECT count(*)::int FROM events e WHERE e.name = 'check' AND e.created_at > now() - interval '100 days' AND (e.created_at AT TIME ZONE '${TZ}')::date = d::date) AS checks,
  (SELECT coalesce(sum(o.agorot), 0)::int FROM orders o WHERE o.status = 'paid' AND (o.paid_at AT TIME ZONE '${TZ}')::date = d::date) AS revenue
  FROM generate_series((now() AT TIME ZONE '${TZ}')::date - ($1::int - 1), (now() AT TIME ZONE '${TZ}')::date, interval '1 day') d ORDER BY d`, [Math.min(days, 90)]);
/** Where customers came from, from the first visit to an approved payment. */
export const sources = (days: number) => q(`SELECT s.src, sum(s.v)::int AS visits, sum(s.c)::int AS checks, sum(s.o)::int AS orders, sum(s.p)::int AS paid, sum(s.r)::int AS revenue FROM (
  SELECT src, (name = 'visit')::int AS v, (name = 'check')::int AS c, 0 AS o, 0 AS p, 0 AS r FROM events WHERE name IN ('visit','check') AND created_at > now() - make_interval(days => $1)
  UNION ALL SELECT src, 0, 0, 1, (status = 'paid')::int, CASE WHEN status = 'paid' THEN agorot ELSE 0 END FROM orders WHERE created_at > now() - make_interval(days => $1)
) s GROUP BY s.src ORDER BY sum(s.r) DESC, sum(s.o) DESC, sum(s.c) DESC, sum(s.v) DESC LIMIT 25`, [days]);
export const products = () => q("SELECT sku, count(*)::int AS n, sum(agorot)::int AS agorot FROM orders WHERE status = 'paid' GROUP BY sku");
/** What quotes most often lack. Counts only, and only once there are enough of them to say nothing about any one customer. */
export async function common(): Promise<{ n: number; top: { title: string; n: number }[] }> {
  const rows = await q("SELECT q.data, c.kind FROM quotes q JOIN cases c ON c.id = q.case_id WHERE q.status = 'ready' ORDER BY q.created_at DESC LIMIT 500"), count = new Map<string, number>();
  if (rows.length < 20) return { n: rows.length, top: [] };
  for (const r of rows) for (const t of new Set(analyse(r.data as Quote, r.kind as Kind).findings.filter((f) => !f.line).map((f) => f.title.replace(/: \d+.*|\d+%/, "").trim()))) count.set(t, (count.get(t) ?? 0) + 1);
  return { n: rows.length, top: [...count].map(([title, n]) => ({ title, n })).sort((a, b) => b.n - a.n).slice(0, 8) };
}

export interface Fault { key: string; text: string }
export async function health(): Promise<Fault[]> {
  const r = (await one(`SELECT (SELECT count(*)::int FROM errors WHERE created_at > now() - interval '1 hour') AS errors,
    (SELECT count(*)::int FROM outbox WHERE status = 'failed' AND created_at > now() - interval '1 day') AS mail,
    (SELECT count(*)::int FROM ai_log WHERE NOT ok AND created_at > now() - interval '1 day') AS ai_bad, (SELECT count(*)::int FROM ai_log WHERE created_at > now() - interval '1 day') AS ai_all,
    (SELECT count(*)::int FROM content WHERE status = 'failed') AS content, pg_database_size(current_database())::bigint AS size,
    (SELECT max(created_at) FROM events WHERE name = 'backup') AS backup, (SELECT min(created_at) FROM users) AS born`))!;
  const old = (d: unknown, h: number) => !d || Date.now() - new Date(d as string).getTime() > h * 36e5, f: Fault[] = [];
  if (r.errors >= 5) f.push({ key: "errors", text: `${r.errors} שגיאות בשעה האחרונה` });
  if (r.mail) f.push({ key: "mail", text: `${r.mail} אימיילים לא נשלחו ביממה האחרונה` });
  if (r.ai_bad >= 3 && r.ai_bad * 2 > r.ai_all) f.push({ key: "ai", text: `${r.ai_bad} מתוך ${r.ai_all} פעולות AI נכשלו ביממה האחרונה` });
  if (r.ai_all >= config.aiDailyLimit) f.push({ key: "ai-limit", text: "נוצלה המכסה היומית של ה־AI" });
  if (r.content) f.push({ key: "content", text: `${r.content} פרסומים נכשלו` });
  if (Number(r.size) > 400e6) f.push({ key: "size", text: `מסד הנתונים תופס ${Math.round(Number(r.size) / 1e6)}MB. בדקו מה המגבלה בחבילה החינמית` });
  if (config.production && old(r.backup, 50) && old(r.born, 50)) f.push({ key: "backup", text: "לא נעשה גיבוי ביומיים האחרונים" });
  return f;
}
async function monitor() {
  const now = await health(), told: Record<string, number> = (await getState("alerts")) ?? {}, fresh = now.filter((f) => Date.now() - (told[f.key] ?? 0) > 12 * 36e5);
  if (fresh.length) await tellAdmin("תקלה באתר", `${fresh.map((f) => `- ${f.text}`).join("\n")}\n\n${config.appUrl}/admin/log`);
  await setState("alerts", Object.fromEntries(now.map((f) => [f.key, fresh.includes(f) ? Date.now() : told[f.key]])));
}

export async function reportBody(): Promise<string> {
  const s = await stats(new Date(Date.now() - 864e5)), w = await waiting(), week = await sources(7), faults = await health(), c = await common();
  const fb = await q("SELECT rating, body FROM feedback WHERE created_at > now() - interval '7 days' AND rating <= 3 LIMIT 5"), topics = await q("SELECT subject FROM tickets WHERE created_at > now() - interval '7 days' ORDER BY created_at DESC LIMIT 5");
  const list = (t: string, xs: unknown[]) => (xs.length ? ["", `${t}:`, ...xs.map((x) => `- ${x}`)] : []);
  return ["ב־24 השעות האחרונות:", `כניסות ${s.visits} ← בדיקות ${s.checks} ← הרשמות ${s.signups} ← הזמנות ${s.orders} ← תשלומים מאושרים ${s.paid}`, `הכנסה מאושרת: ${ils(s.revenue)}`,
    ...list("מחכה לך", [w.claimed && `${w.claimed} תשלומים לבדיקה בחשבון`, w.tickets && `${w.tickets} פניות`, w.content && `${w.content} פוסטים לאישור לשבוע הקרוב`, w.drafts && `${w.drafts} טיוטות`].filter(Boolean)),
    ...list("תקלות", faults.map((f) => f.text)),
    ...list("מאיפה הגיעו השבוע", week.slice(0, 5).map((x) => `${x.src || "ישיר"}: ${x.visits} כניסות, ${x.checks} בדיקות, ${x.paid} תשלומים`)),
    ...list("הזדמנויות", [s.visits >= 30 && s.checks * 10 < s.visits && "פחות מ־10% מהנכנסים בודקים הצעה. כדאי לשנות את פתיח העמוד", s.reports >= 10 && !s.orders && "אנשים רואים ממצאים ולא מזמינים. כדאי לבדוק מחיר או את מה שרואים בחינם", c.top[0] && `הממצא הנפוץ ביותר הוא "${c.top[0].title}" (${c.top[0].n} מתוך ${c.n} הצעות). רעיון לסרטון`].filter(Boolean)),
    ...list("מה אמרו לקוחות השבוע", [...fb.map((f) => `דירוג ${f.rating}: ${f.body || "בלי הערה"}`), ...topics.map((t) => `פנייה: ${t.subject}`)])].join("\n");
}
async function dailyReport() {
  const today = isoDay();
  if (await one("SELECT 1 FROM reports WHERE day = $1", [today])) return;
  if (Number(new Date().toLocaleString("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" })) < 7) return;
  const body = await reportBody();
  if (await one("INSERT INTO reports (day, body) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING day", [today, body])) await tellAdmin(`דוח יומי ${today}`, `${body}\n\n${config.appUrl}/admin`);
}

async function answerTickets() {
  for (const t of await q("SELECT t.*, (SELECT body FROM ticket_messages m WHERE m.ticket_id = t.id ORDER BY created_at LIMIT 1) AS body FROM tickets t WHERE status = 'open' AND NOT auto_done LIMIT 5")) {
    await q("UPDATE tickets SET auto_done = true WHERE id = $1", [t.id]);
    const text = `${t.subject}\n${t.body}`;
    let answer: string | null = null;
    if (!needsHuman(text)) {
      const r = await supportAnswer(text, FACTS);
      answer = r ? (r.confident ? r.answer : null) : faqMatch(text);
    }
    if (answer) {
      await q("INSERT INTO ticket_messages (id, ticket_id, author, body) VALUES ($1,$2,'auto',$3)", [id(), t.id, answer.slice(0, 3000)]);
      await q("UPDATE tickets SET status = 'answered' WHERE id = $1", [t.id]);
      await event("auto-answer");
      await queueMail(t.email, `תשובה לפנייה: ${t.subject}`, `${answer}\n\nזו תשובה אוטומטית. אם היא לא פתרה את העניין, כתבו כאן ואדם יענה:\n${config.appUrl}/support/${t.token}`);
    } else await tellAdmin(`פנייה חדשה: ${t.subject}`, `${t.body}\n\n${config.appUrl}/admin/support`);
  }
}

async function orderUpkeep() {
  for (const o of await q("UPDATE orders o SET reminded = true FROM users u WHERE u.id = o.user_id AND o.status = 'pending' AND NOT o.reminded AND o.created_at < now() - interval '1 day' RETURNING o.ref, o.agorot, o.id, u.email"))
    await queueMail(o.email, `הזמנה ${o.ref} מחכה לתשלום`, `פתחתם הזמנה בסך ${ils(o.agorot)} ועוד לא דיווחתם על תשלום.\nפרטי התשלום: ${config.appUrl}/orders/${o.id}\nאם שיניתם את דעתכם אין צורך לעשות דבר. לא נשלח תזכורת נוספת.`);
  await q("UPDATE orders SET status = 'cancelled' WHERE status IN ('pending','rejected') AND created_at < now() - interval '14 days'");
  const late = (await one("SELECT count(*)::int AS n FROM orders WHERE status = 'claimed' AND claimed_at < now() - interval '12 hours'"))!.n, said = (await getState("late-claims")) ?? 0;
  if (late && Date.now() - said > 12 * 36e5) { await tellAdmin(`${late} לקוחות מחכים לאישור תשלום יותר מ־12 שעות`, `${config.appUrl}/admin/orders`); await setState("late-claims", Date.now()); }
}
/** Extra notes on the wording of a paid quote. Written once; the report is complete without them. */
export async function writeNotes() {
  for (const x of await q("SELECT q.*, c.kind FROM quotes q JOIN cases c ON c.id = q.case_id WHERE c.plan <> 'free' AND q.status = 'ready' AND q.notes IS NULL ORDER BY q.created_at LIMIT 3")) {
    const notes = await lineNotes(x.data, KINDS[x.kind as Kind], analyse(x.data, x.kind).findings.map((f) => f.title));
    if (notes) await q("UPDATE quotes SET notes = $2 WHERE id = $1 AND data = $3::jsonb", [x.id, JSON.stringify(notes), JSON.stringify(x.data)]);
    else break; // AI is off, over its limit or failing: try again on a later round
  }
}
const calendar = () => fillCalendar(contentDraft);
async function cleanup() {
  await q("DELETE FROM cases WHERE user_id IS NULL AND created_at < now() - interval '30 days'");
  await q("UPDATE quotes SET status = 'failed', error = 'הקריאה נקטעה. העלו שוב את הקובץ.' WHERE status = 'reading' AND created_at < now() - interval '10 minutes'");
  await q("DELETE FROM proofs p USING orders o WHERE o.id = p.order_id AND ((o.status IN ('paid','refunded') AND o.paid_at < now() - interval '60 days') OR (o.status = 'cancelled' AND o.created_at < now() - interval '60 days'))");
  await q("DELETE FROM sessions WHERE expires_at < now()"); await q("DELETE FROM resets WHERE expires_at < now()"); await q("DELETE FROM rate_limits WHERE resets_at < now()");
  await q("DELETE FROM events WHERE name = 'visit' AND created_at < now() - interval '180 days'");
  await q("DELETE FROM errors WHERE created_at < now() - interval '60 days'"); await q("DELETE FROM outbox WHERE created_at < now() - interval '60 days'");
}

let running = false;
/** One round of background work. Each part fails on its own without stopping the others. */
export async function tick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    for (const [name, job] of Object.entries({ answerTickets, writeNotes, orderUpkeep, calendar, publishDue, monitor, dailyReport, cleanup, flushMail })) await job().catch((e) => logError(`operator:${name}`, e));
    await setState("tick", Date.now());
  } finally { running = false; }
}
