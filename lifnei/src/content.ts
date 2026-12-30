import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { config } from "./config.ts";
import { id, logError, one, q, type Row } from "./db.ts";

/** Ready pieces. Each one is a caption for a post and the scenes of a short vertical video (scripts/video.ts). */
export interface Scene { k: "say" | "row" | "mark" | "sum" | "end"; t: string; s?: string }
export interface Piece { id: string; title: string; caption: string; scenes: Scene[] }
const END: Scene = { k: "end", t: "לפני שחותמים", s: "מדביקים את ההצעה. הבדיקה הראשונה חינם." };
export const PIECES: Piece[] = [
  { id: "vat", title: "35,900 או 42,362?", caption: "ההצעה אומרת ₪35,900. לא כתוב אם זה כולל מע\"מ.\n\nההפרש הוא ₪6,462, ומגלים אותו בדרך כלל כשמגיע החשבון. שאלה אחת לפני שחותמים: \"המחיר הסופי, כולל מע\"מ?\" ולבקש שזה ייכתב בהצעה.\n\n#שיפוצים", scenes: [{ k: "say", t: "ההצעה אומרת 35,900 ₪" }, { k: "row", t: "סה\"כ", s: "35,900 ₪" }, { k: "mark", t: "כולל מע\"מ?", s: "לא כתוב" }, { k: "sum", t: "אם לא כולל", s: "42,362 ₪" }, { k: "say", t: "שאלה אחת לפני שחותמים:", s: "\"המחיר הסופי, כולל מע\"מ?\"" }, END] },
  { id: "waterproof", title: "המילה שחסרה בהצעה לאמבטיה", caption: "קיבלתם הצעה לשיפוץ אמבטיה? חפשו בה מילה אחת: איטום.\n\nאחרי שמרצפים כבר לא רואים אם הוא נעשה. בקשו שיכתבו באיזה חומר, כמה שכבות, ושתהיה בדיקת הצפה לפני הריצוף.\n\n#שיפוץאמבטיה", scenes: [{ k: "say", t: "חפשו מילה אחת בהצעה לאמבטיה" }, { k: "row", t: "פירוק", s: "3,500 ₪" }, { k: "row", t: "אינסטלציה", s: "12,000 ₪" }, { k: "row", t: "חיפוי קירות", s: "13,640 ₪" }, { k: "mark", t: "איטום", s: "לא מופיע" }, { k: "say", t: "אחרי הריצוף כבר לא רואים אם נעשה", s: "בקשו: חומר, שכבות ובדיקת הצפה" }, END] },
  { id: "advance", title: "40% מראש", caption: "40% מקדמה על שיפוץ של ₪35,900 הם ₪14,360, לפני שמישהו הרים פטיש.\n\nאפשר לבקש אחרת: מקדמה קטנה, תשלום אחרי כל שלב שהסתיים, ויתרה שמשלמים רק אחרי תיקון הליקויים.\n\n#שיפוצים", scenes: [{ k: "say", t: "\"40% מקדמה ומתחילים\"" }, { k: "sum", t: "לפני שהתחילו לעבוד", s: "14,360 ₪" }, { k: "say", t: "אפשר לבקש אחרת:" }, { k: "row", t: "בחתימה", s: "10%" }, { k: "row", t: "אחרי כל שלב שהסתיים", s: "75%" }, { k: "row", t: "אחרי תיקון ליקויים", s: "15%" }, END] },
  { id: "cheaper", title: "הזולה ב־11,300 ₪", caption: "שתי הצעות לאותה אמבטיה. אחת זולה ב־₪11,300.\n\nואז קוראים: בזולה לא כתובים איטום, בדיקת הצפה ואחריות, והאריחים ופינוי הפסולת הוחרגו. ואולי היא גם בלי מע\"מ. לפני שמשווים מחיר, משווים מה כתוב.\n\n(הצעות להמחשה)\n\n#שיפוצים", scenes: [{ k: "say", t: "שתי הצעות לאותה אמבטיה", s: "דוגמה להמחשה" }, { k: "row", t: "הצעה א׳", s: "35,900 ₪" }, { k: "row", t: "הצעה ב׳", s: "47,200 ₪" }, { k: "say", t: "ומה לא כתוב בהצעה א׳?" }, { k: "mark", t: "איטום ובדיקת הצפה", s: "חסר" }, { k: "mark", t: "אחריות", s: "חסר" }, { k: "mark", t: "פינוי פסולת", s: "לא כלול" }, END] },
  { id: "komplet", title: "\"קומפלט\" זה לא פירוט", caption: "\"אינסטלציה קומפלט, ₪12,000\".\n\nאילו צינורות מוחלפים? מאיפה עד איפה? כמה נקודות? אם זה לא כתוב, כל צד זוכר משהו אחר. בקשו כמות, חומר ומה לא כלול.\n\n#שיפוצים", scenes: [{ k: "row", t: "אינסטלציה קומפלט", s: "12,000 ₪" }, { k: "say", t: "מה זה \"קומפלט\"?" }, { k: "mark", t: "אילו צינורות?", s: "לא כתוב" }, { k: "mark", t: "כמה נקודות?", s: "לא כתוב" }, { k: "mark", t: "מה לא כלול?", s: "לא כתוב" }, { k: "say", t: "בקשו כמות, חומר ומה לא כלול" }, END] },
  { id: "extras", title: "משפט אחד נגד תוספות", caption: "משפט אחד שכדאי להוסיף לכל הצעה לשיפוץ:\n\n\"אין תוספת מחיר בלי סכום ואישור בכתב מראש.\"\n\nהוא לא מונע שינויים. הוא מונע ויכוח עליהם.\n\n#שיפוצים", scenes: [{ k: "say", t: "משפט אחד שכדאי להוסיף להצעה" }, { k: "say", t: "\"אין תוספת מחיר", s: "בלי סכום ואישור בכתב מראש\"" }, { k: "say", t: "הוא לא מונע שינויים", s: "הוא מונע ויכוח עליהם" }, END] },
  { id: "paint", title: "צביעה: 4 שאלות", caption: "הצעה לצביעת דירה? ארבע שאלות:\nכמה שכבות?\nהתקרות כלולות?\nאילו תיקוני קיר נעשים לפני?\nאיזה צבע, יצרן ושם מוצר?\n\nשתי הצעות באותו מחיר יכולות להיות שתי עבודות שונות לגמרי.\n\n#צביעתדירה", scenes: [{ k: "say", t: "הצעה לצביעה? 4 שאלות" }, { k: "row", t: "1. כמה שכבות?" }, { k: "row", t: "2. התקרות כלולות?" }, { k: "row", t: "3. אילו תיקוני קיר?" }, { k: "row", t: "4. איזה צבע בדיוק?" }, END] },
  { id: "deadline", title: "\"בערך שלושה שבועות\"", caption: "\"בערך שלושה שבועות\" הוא לא תאריך.\n\nבלי תאריך סיום בהצעה אין איחור, ואין על מה לדבר. בקשו תאריך התחלה, מספר ימי עבודה, ומה קורה כשמאחרים.\n\n#שיפוצים", scenes: [{ k: "say", t: "\"בערך שלושה שבועות\"" }, { k: "mark", t: "תאריך סיום", s: "לא כתוב" }, { k: "say", t: "בלי תאריך סיום אין איחור" }, { k: "say", t: "בקשו: התחלה, ימי עבודה", s: "ומה קורה כשמאחרים" }, END] },
  { id: "floor", title: "להדביק או לפרק?", caption: "\"ריצוף 80 מ\"ר\" יכול להיות שתי עבודות שונות: הדבקה על הרצפה הקיימת, או פירוק והנחה מחדש.\n\nההבדל הוא במחיר, בגובה הדלתות ובפסולת. ודאו שהשיטה כתובה.\n\n#ריצוף", scenes: [{ k: "row", t: "ריצוף 80 מ\"ר" }, { k: "say", t: "להדביק על הקיים, או לפרק?" }, { k: "mark", t: "שיטת ההנחה", s: "לא כתוב" }, { k: "say", t: "זה משנה את המחיר, את גובה הדלתות", s: "ואת הפסולת" }, END] },
];
export const CHANNELS = ["Instagram", "TikTok", "YouTube Shorts", "Facebook"] as const;
const SLOTS = [{ dow: 0, h: 19 }, { dow: 2, h: 19 }, { dow: 4, h: 12 }]; // Israel time, three pieces a week
const offset = (d: Date) => new Date(d.toLocaleString("en-US", { timeZone: "Asia/Jerusalem" })).getTime() - new Date(d.toLocaleString("en-US", { timeZone: "UTC" })).getTime();
/** The given wall-clock time in Israel as an instant. */
export const israelTime = (day: string, h: number, min = 0) => { const u = new Date(`${day}T${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:00Z`); return new Date(u.getTime() - offset(u)); };
export const videoOf = (p?: Piece) => (p && existsSync(fileURLToPath(new URL(`../public/media/${p.id}.mp4`, import.meta.url))) ? `/media/${p.id}.mp4` : "");

export async function addContent(channel: string, title: string, body: string, at: Date, piece = "", video = "") {
  const code = `${channel.toLowerCase().replace(/[^a-z]/g, "").slice(0, 2)}-${id().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5)}`;
  await q("INSERT INTO content (id, piece, channel, title, body, video, code, publish_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [id(), piece, channel, title.slice(0, 200), body.slice(0, 5000), video, code, at]);
}
/** Keeps the next two weeks filled with drafts. Nothing is published before the owner approves it. */
export async function fillCalendar(draft?: (t: string) => Promise<{ caption: string } | null>) {
  for (let i = 1; i <= 14; i++) {
    const day = new Date(Date.now() + i * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Jerusalem" }), slot = SLOTS.find((s) => s.dow === new Date(`${day}T12:00:00Z`).getUTCDay());
    if (!slot) continue;
    const at = israelTime(day, slot.h);
    if (await one("SELECT 1 FROM content WHERE publish_at = $1 AND piece <> ''", [at])) continue;
    const p = PIECES[(await one<{ n: number }>("SELECT count(DISTINCT publish_at)::int AS n FROM content WHERE piece <> ''"))!.n % PIECES.length];
    const again = await one("SELECT 1 FROM content WHERE piece = $1", [p.id]); // on a second round ask for a fresh wording
    const body = (again && (await draft?.(p.caption))?.caption) || p.caption;
    for (const c of CHANNELS) await addContent(c, p.title, body, at, p.id, videoOf(p));
  }
}

/* Official publishing through Meta's Graph API. TikTok and YouTube are posted by hand: their upload APIs need an app review first. */
export const connected = (channel: string) => Boolean(config.metaToken && ((channel === "Facebook" && config.metaPageId) || (channel === "Instagram" && config.metaInstagramId)));
async function graph(path: string, body?: Record<string, string>): Promise<any> {
  const r = await fetch(`${config.metaBase}/${config.metaVersion ? `${config.metaVersion}/` : ""}${path}`, { method: body ? "POST" : "GET", signal: AbortSignal.timeout(60_000), headers: { authorization: `Bearer ${config.metaToken}` }, body: body ? new URLSearchParams(body) : undefined });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok || d.error) throw new Error(`Meta ${r.status}: ${String(d.error?.message ?? "").slice(0, 300)}`);
  return d;
}
export const metaCheck = async () => ({ page: config.metaPageId ? (await graph(`${config.metaPageId}?fields=name`)).name as string : null, instagram: config.metaInstagramId ? (await graph(`${config.metaInstagramId}?fields=username`)).username as string : null });
const linkOf = (c: Row) => `${config.appUrl}/?ref=${c.code}`;
export const fullText = (c: Row) => `${c.body}\n\n${linkOf(c)}`;

async function publish(c: Row): Promise<string> {
  if (c.channel === "Facebook") return (await graph(`${config.metaPageId}/feed`, { message: c.body, link: linkOf(c) })).id;
  if (!c.video) throw new Error("לאינסטגרם צריך סרטון");
  const box = (await graph(`${config.metaInstagramId}/media`, { media_type: "REELS", video_url: `${config.appUrl}${c.video}`, caption: fullText(c) })).id;
  for (let i = 0; i < 30; i++) {
    const s = (await graph(`${box}?fields=status_code`)).status_code;
    if (s === "FINISHED") return (await graph(`${config.metaInstagramId}/media_publish`, { creation_id: box })).id;
    if (s === "ERROR" || s === "EXPIRED") throw new Error(`Instagram could not process the video (${s})`);
    await new Promise((ok) => setTimeout(ok, config.metaBase.includes("127.0.0.1") ? 5 : 5000));
  }
  throw new Error("Instagram is still processing the video");
}
/** Sends out approved pieces whose time has come, on connected channels only. Each piece is taken once, so a crash can never post it twice. */
export async function publishDue() {
  for (const ch of CHANNELS.filter(connected)) {
    const c = await one("UPDATE content SET status = 'publishing' WHERE id = (SELECT id FROM content WHERE status = 'approved' AND channel = $1 AND publish_at <= now() ORDER BY publish_at LIMIT 1) RETURNING *", [ch]);
    if (!c) continue;
    try { await q("UPDATE content SET status = 'published', via = 'api', external_id = $2, published_at = now(), error = NULL WHERE id = $1", [c.id, await publish(c)]); }
    catch (e) { await q("UPDATE content SET status = 'failed', error = $2 WHERE id = $1", [c.id, (e as Error).message]); await logError("publish", e); }
  }
  await q("UPDATE content SET status = 'failed', error = 'הפרסום נקטע. בדקו בערוץ אם עלה לפני ניסיון נוסף' WHERE status = 'publishing' AND publish_at < now() - interval '1 hour'");
}
