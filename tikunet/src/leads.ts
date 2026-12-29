import { config } from "./config.ts";
import { getSettings, id, one, q, type Row } from "./db.ts";
import { queueScan } from "./orders.ts";
import type { ScanResult } from "./scan/types.ts";

/**
 * Israeli spam law allows one message to a business asking it to agree to hear more, and nothing
 * further without that agreement. So: first message = permission request; findings go out only after a reply.
 */
export async function draftForLead(leadId: string): Promise<string> {
  const l = await one("SELECT * FROM leads WHERE id = $1", [leadId]);
  if (!l) return "הליד לא נמצא";
  if ((await one("SELECT 1 FROM approvals WHERE lead_id = $1 AND status IN ('pending','approved')", [l.id]))) return "כבר יש טיוטה שממתינה לליד הזה";
  if (l.status === "new" || l.status === "drafted") { await firstDraft(l); return "הטיוטה מחכה באישורים"; }
  if (l.status !== "interested") return "אין לשלוח הודעה נוספת לפני שהליד ענה שהוא מעוניין";
  const s = l.scan_id && (await one("SELECT status FROM scans WHERE id = $1", [l.scan_id]));
  if (l.website && !s) {
    const scan = await queueScan(q, { url: l.website, pages: 1 });
    await q("UPDATE leads SET scan_id = $2 WHERE id = $1", [l.id, scan.id]);
    return "סורקים את האתר של הליד. הטיוטה תופיע באישורים כשהסריקה תסתיים";
  }
  if (s && s.status !== "done" && s.status !== "failed") return "הסריקה עדיין רצה";
  await demoDraft(l);
  return "הטיוטה מחכה באישורים";
}
const add = (l: Row, title: string, body: string) => q("INSERT INTO approvals (id, type, title, body, lead_id) VALUES ($1,'outreach',$2,$3,$4)", [id(), title, body, l.id]);

async function firstDraft(l: Row) {
  const s = await getSettings();
  await add(l, `פנייה ראשונה: ${l.name}`, `שלום ${l.name},\n\nאני פונה מ${s.businessName || "תיקונט"}. בנינו כלי בעברית לבוני אתרים: מכניסים כתובת של אתר, ומקבלים רשימת ליקויי נגישות והצעת מחיר לתיקון שאפשר לשלוח ללקוח במיתוג שלכם.\n\nאפשר לשלוח לכם דוגמה? אם תענו ״כן״ אשלח. אם לא, זו ההודעה היחידה שתקבלו ממני.\n\n${s.businessName || "תיקונט"}${s.contactEmail ? `\n${s.contactEmail}` : ""}`);
  await q("UPDATE leads SET status = 'drafted' WHERE id = $1", [l.id]);
}
async function demoDraft(l: Row) {
  const s = await getSettings();
  const scan = l.scan_id && (await one("SELECT * FROM scans WHERE id = $1 AND status = 'done'", [l.scan_id]));
  const top = scan ? (scan.result as ScanResult).issues.slice(0, 2).map((i) => i.title) : [];
  const found = top.length ? `סרקתי את דף הבית שלכם כדי להראות איך זה נראה. בין השאר עלה שם: ${top.join("; ")}.\nהתוצאה המלאה: ${config.appUrl}/s/${scan!.token}\n\n` : "";
  await add(l, `שליחת דוגמה: ${l.name}`, `שלום ${l.name},\n\nתודה על התשובה. ${found}כך נראים הדוח והצעת המחיר שהלקוח שלכם מקבל:\n${config.appUrl}/sample\n\nהסריקה הראשונה חינם ובלי הרשמה: ${config.appUrl}\nלא רוצים לשמוע ממני יותר? ענו ״הסר״.\n\n${s.businessName || "תיקונט"}`);
}
/** When a scan ordered for a lead ends, write its draft. */
export async function onScanDone(scanId: string) {
  const l = await one("SELECT * FROM leads WHERE scan_id = $1 AND status = 'interested'", [scanId]);
  if (l && !(await one("SELECT 1 FROM approvals WHERE lead_id = $1 AND status IN ('pending','approved')", [l.id]))) await demoDraft(l);
}
/** CSV with a header row: name,website,channel,contact,source_url,notes */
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
    const ok = r.name && (await one("INSERT INTO leads (id, name, website, channel, contact, source_url, notes) SELECT $1,$2,$3,$4,$5,$6,$7 WHERE NOT EXISTS (SELECT 1 FROM leads WHERE name = $2 AND website = $3) ON CONFLICT DO NOTHING RETURNING id", [id(), r.name.slice(0, 120), web.slice(0, 300), (r.channel ?? "").slice(0, 60), (r.contact ?? "").slice(0, 200), src.slice(0, 500), (r.notes ?? "").slice(0, 1000)]));
    if (ok) added++; else skipped++;
  }
  return { added, skipped };
}
