import { publicAnswer } from "./ai.ts";
import { config } from "./config.ts";
import { getSettings, id, one, q } from "./db.ts";
import { TOPICS } from "./topics.ts";

/**
 * Partners: designers, inspectors, agents, whose customers are about to renovate. Israeli spam law allows one
 * message to a business asking it to agree to hear more, and nothing further without that agreement.
 */
export async function draftForLead(leadId: string): Promise<string> {
  const l = await one("SELECT * FROM leads WHERE id = $1", [leadId]);
  if (!l) return "הליד לא נמצא";
  if (await one("SELECT 1 FROM drafts WHERE lead_id = $1 AND status IN ('pending','approved')", [l.id])) return "כבר יש טיוטה שממתינה לליד הזה";
  const s = await getSettings(), sign = `${s.businessName || "לפני שחותמים"}${s.contactEmail ? `\n${s.contactEmail}` : ""}`;
  if (l.status === "new" || l.status === "drafted") {
    await q("INSERT INTO drafts (id, type, title, body, lead_id) VALUES ($1,'outreach',$2,$3,$4)", [id(), `פנייה ראשונה: ${l.name}`, `שלום ${l.name},\n\nבניתי אתר בעברית שקורא הצעת מחיר של קבלן ומראה מה לא כתוב בה לפני שחותמים. אולי זה יעזור ללקוחות שלכם שעומדים לשפץ.\n\nאפשר לשלוח לכם דוגמה? אם תענו ״כן״ אשלח. אם לא, זו ההודעה היחידה שתקבלו ממני.\n\n${sign}`, l.id]);
    await q("UPDATE leads SET status = 'drafted' WHERE id = $1", [l.id]);
  } else if (l.status === "interested") {
    await q("INSERT INTO drafts (id, type, title, body, lead_id) VALUES ($1,'outreach',$2,$3,$4)", [id(), `שליחת דוגמה: ${l.name}`, `שלום ${l.name},\n\nתודה על התשובה. זו דוגמה של שתי הצעות לאותה אמבטיה ומה עלה מהן:\n${config.appUrl}/sample?ref=p-${l.id.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8)}\n\nהבדיקה הראשונה חינם ובלי הרשמה. אפשר להעביר את הקישור ללקוחות.\nלא רוצים לשמוע ממני יותר? ענו ״הסר״.\n\n${sign}`, l.id]);
  } else return "אין לשלוח הודעה נוספת לפני שהצד השני ענה שהוא מעוניין";
  return "הטיוטה מחכה לאישור";
}
/** A useful reply to a question somebody asked in public. The owner posts it under their own name, where the group's rules allow it. */
export async function draftAnswer(question: string) {
  const hits = TOPICS.filter((t) => t.level !== "low" && t.re.test(question)).slice(0, 4), pick = hits.length ? hits : TOPICS.filter((t) => ["time", "warranty", "extras", "materials"].includes(t.id));
  const ai = await publicAnswer(question, pick.map((t) => `${t.name}: ${t.why} ${t.ask}`).join("\n"));
  const body = ai?.reply ?? `לפני שחותמים הייתי מבקש או מבקשת מהקבלן תשובות בכתב:\n${pick.map((t) => `- ${t.ask}`).join("\n")}\n\n${pick[0].why}\n\nגילוי נאות: יש לי אתר שבודק הצעות מחיר לשיפוץ.`;
  await q("INSERT INTO drafts (id, type, title, body) VALUES ($1,'answer',$2,$3)", [id(), `תשובה לשאלה: ${question.slice(0, 80)}`, body]);
}
/** Public searches where homeowners ask. They open in the owner's browser: nothing is collected automatically. */
export const SEARCHES = ["הצעת מחיר לשיפוץ מה לבדוק", "קבלן ביקש מקדמה 40 אחוז", "שיפוץ אמבטיה הצעת מחיר סביר", "קבלן תוספות באמצע השיפוץ", "הצעת מחיר צביעת דירה יקר", "השוואת הצעות קבלן שיפוצים"].flatMap((s) => [
  { t: `${s} (פורומים וקבוצות)`, u: `https://www.google.com/search?q=${encodeURIComponent(`${s} (site:facebook.com/groups OR site:reddit.com OR פורום)`)}&tbs=qdr:m` },
  { t: `${s} (יוטיוב)`, u: `https://www.youtube.com/results?search_query=${encodeURIComponent(s)}` }]);
/** CSV with a header row: name,role,website,channel,contact,source_url,notes */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[""]];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], row = rows[rows.length - 1];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else if (c === '"') quoted = false; else row[row.length - 1] += c; }
    else if (c === '"') quoted = true;
    else if (c === ",") row.push("");
    else if (c === "\n") rows.push([""]);
    else if (c !== "\r" && c !== "\ufeff") row[row.length - 1] += c;
  }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  return (body ?? []).map((r) => Object.fromEntries(head.map((h, i) => [h.trim().toLowerCase(), (r[i] ?? "").trim()])));
}
export async function importLeads(text: string): Promise<{ added: number; skipped: number }> {
  let added = 0, skipped = 0;
  for (const r of parseCsv(text).slice(0, 500)) {
    const web = /^https?:\/\//.test(r.website ?? "") ? r.website : r.website ? `https://${r.website}` : "";
    const src = /^https?:\/\//.test(r.source_url ?? "") ? r.source_url : "";
    const ok = r.name && (await one("INSERT INTO leads (id, name, website, channel, contact, source_url, notes, role) SELECT $1,$2,$3,$4,$5,$6,$7,$8 WHERE NOT EXISTS (SELECT 1 FROM leads WHERE name = $2 AND website = $3) ON CONFLICT DO NOTHING RETURNING id", [id(), r.name.slice(0, 120), web.slice(0, 300), (r.channel ?? "").slice(0, 60), (r.contact ?? "").slice(0, 200), src.slice(0, 500), (r.notes ?? "").slice(0, 1000), (r.role ?? "").slice(0, 60)]));
    if (ok) added++; else skipped++;
  }
  return { added, skipped };
}
