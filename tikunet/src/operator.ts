import { config } from "./config.ts";
import { contentDraft, supportAnswer } from "./ai.ts";
import { ils } from "./catalog.ts";
import { event, id, logError, one, q, type Row } from "./db.ts";
import { FACTS, faqMatch, needsHuman } from "./faq.ts";
import { isoDay } from "./html.ts";
import { flushMail, queueMail, tellAdmin } from "./mail.ts";
import { GUIDE } from "./scan/rules.ts";

const TZ = "Asia/Jerusalem";
export async function stats(from: Date, to = new Date()): Promise<Row> {
  const r = (await one(`SELECT
    (SELECT count(*)::int FROM events WHERE name = 'visit' AND created_at >= $1 AND created_at < $2) AS visits,
    (SELECT count(*)::int FROM events WHERE name = 'free-scan' AND created_at >= $1 AND created_at < $2) AS scans,
    (SELECT count(*)::int FROM users WHERE NOT is_admin AND created_at >= $1 AND created_at < $2) AS signups,
    (SELECT count(*)::int FROM orders WHERE created_at >= $1 AND created_at < $2) AS orders,
    (SELECT count(*)::int FROM orders WHERE status = 'paid' AND paid_at >= $1 AND paid_at < $2) AS paid,
    (SELECT coalesce(sum(agorot - refunded_agorot), 0)::int FROM orders WHERE status IN ('paid','refunded') AND paid_at >= $1 AND paid_at < $2) AS revenue,
    (SELECT coalesce(sum(agorot), 0)::int FROM costs WHERE day >= $1 AND day < $2) AS costs,
    (SELECT count(*)::int FROM scans WHERE status = 'failed' AND created_at >= $1 AND created_at < $2) AS failed_scans,
    (SELECT count(*)::int FROM errors WHERE created_at >= $1 AND created_at < $2) AS errors,
    (SELECT count(*)::int FROM leads WHERE created_at >= $1 AND created_at < $2) AS leads`, [from, to]))!;
  return r;
}
export const waiting = async () => (await one(`SELECT
  (SELECT count(*)::int FROM orders WHERE status = 'claimed') AS claimed,
  (SELECT count(*)::int FROM orders WHERE status = 'pending') AS pending,
  (SELECT count(*)::int FROM tickets WHERE status = 'open') AS tickets,
  (SELECT count(*)::int FROM approvals WHERE status IN ('pending','approved')) AS approvals`))!;

async function dailyReport() {
  const today = isoDay();
  if (await one("SELECT 1 FROM reports WHERE day = $1", [today])) return;
  if (Number(new Date().toLocaleString("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" })) < 7) return;
  const s = await stats(new Date(Date.now() - 864e5)), w = await waiting();
  const low = await q("SELECT rating, body FROM feedback WHERE created_at > now() - interval '7 days' AND rating <= 3 LIMIT 5");
  const fails = await q("SELECT error, count(*)::int AS n FROM scans WHERE status = 'failed' AND created_at > now() - interval '7 days' GROUP BY error ORDER BY n DESC LIMIT 3");
  const topics = await q("SELECT subject FROM tickets WHERE created_at > now() - interval '7 days' ORDER BY created_at DESC LIMIT 5");
  const todo = [w.claimed && `${w.claimed} תשלומים שדווחו ומחכים לבדיקה בחשבון`, w.tickets && `${w.tickets} פניות שמחכות לתשובה`, w.approvals && `${w.approvals} טיוטות שמחכות להחלטה`].filter(Boolean);
  const improve = [...low.map((f) => `דירוג ${f.rating}: ${f.body || "בלי הערה"}`), ...fails.map((f) => `סריקות שנכשלו (${f.n}): ${f.error}`), ...topics.map((t) => `פנייה: ${t.subject}`)];
  const body = [`ב־24 השעות האחרונות:`, `כניסות ${s.visits} ← סריקות חינם ${s.scans} ← הרשמות ${s.signups} ← הזמנות ${s.orders} ← תשלומים מאושרים ${s.paid}`, `הכנסה מאושרת: ${ils(s.revenue)}. שגיאות: ${s.errors}.`, "", todo.length ? `מחכה לך:\n${todo.map((t) => `- ${t}`).join("\n")}` : "אין משימות שמחכות לך.", ...(improve.length ? ["", `מה לשפר (שבוע אחרון):\n${improve.map((t) => `- ${t}`).join("\n")}`] : [])].join("\n");
  const added = await one("INSERT INTO reports (day, body) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING day", [today, body]);
  if (added) await tellAdmin(`דוח יומי ${today}`, `${body}\n\n${config.appUrl}/admin`);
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
  for (const o of await q("UPDATE orders o SET reminded = true FROM users u WHERE u.id = o.user_id AND o.status = 'pending' AND NOT o.reminded AND o.created_at < now() - interval '2 days' RETURNING o.ref, o.agorot, o.id, u.email"))
    await queueMail(o.email, `הזמנה ${o.ref} מחכה לתשלום`, `פתחתם הזמנה בסך ${ils(o.agorot)} ועוד לא דיווחתם על תשלום.\nפרטי התשלום: ${config.appUrl}/app/orders/${o.id}\nאם שיניתם את דעתכם אין צורך לעשות דבר. ההזמנה תיסגר לבד, ולא נשלח תזכורת נוספת.`);
  await q("UPDATE orders SET status = 'cancelled' WHERE status = 'pending' AND created_at < now() - interval '14 days'");
}

async function weeklyDrafts() {
  if (!(await one("SELECT 1 FROM approvals WHERE type = 'content' AND created_at > now() - interval '7 days'"))) {
    const rules = Object.keys(GUIDE).slice(0, 24);
    const n = (await one<{ n: number }>("SELECT count(*)::int AS n FROM approvals WHERE type = 'content'"))!.n;
    const g = GUIDE[rules[(n * 5) % rules.length]];
    const ai = await contentDraft(`${g.t}. ${g.who} ${g.fix} ${g.code ?? ""}`);
    await q("INSERT INTO approvals (id, type, title, body) VALUES ($1,'content',$2,$3)", [id(), `פוסט לשבוע: ${g.t}`, ai?.post ?? `${g.t}: איך מתקנים\n\n${g.who}\n\n${g.fix}${g.code ? `\n\n${g.code}` : ""}\n\nהסריקה החינמית בתיקונט מוצאת את הליקוי הזה: ${config.appUrl}`]);
  }
}

async function cleanup() {
  await q("DELETE FROM scans WHERE project_id IS NULL AND created_at < now() - interval '30 days'");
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
    for (const [name, job] of Object.entries({ answerTickets, orderUpkeep, weeklyDrafts, dailyReport, cleanup, flushMail })) await job().catch((e) => logError(`operator:${name}`, e));
  } finally { running = false; }
}
