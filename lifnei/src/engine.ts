import { sumLines, VAT, withVat, type Quote } from "./quote.ts";
import { REFS, topicsFor, type Kind, type Level, type Topic } from "./topics.ts";

export interface Finding { id: string; level: Level; title: string; why: string; ask: string; line?: string; amount?: number; src?: { by: string; url: string } }
export type Cover = "yes" | "no" | "none";
export interface Report { findings: Finding[]; good: string[]; cover: Record<string, Cover>; base: number | null; min: number | null; max: number | null; open: number }
export const nis = (v: number) => "₪" + Math.round(v).toLocaleString("en-US");
/** A range kept in reading order inside Hebrew text. */
export const span = (a: number, b: number) => `\u2066${nis(a)}–${nis(b)}\u2069`;
const NEG = /(?:לא|אינו|אינה|אינם|איננו)\s+(?:כולל|כלול|כוללת|כלולים|כוללים|נכלל)\S*|(?:^|\s)ללא\s|על חשבון (?:ה)?(?:לקוח|מזמין)|באחריות (?:ה)?(?:לקוח|מזמין)|לא (?:יבוצע|נבצע|מבוצע)/;

/** Is the subject in the quote, left out on purpose, or never mentioned? */
export function coverage(q: Quote, x: Topic): Cover {
  const parts = [...q.lines.map((l) => `${l.qty && l.unit ? `${l.qty} ${l.unit} ` : ""}${l.t}`), ...q.notes.split(/\n|(?<=[^\d])\.(?=\s|$)|;/)];
  let found: Cover = "none";
  for (const p of parts) {
    const m = x.re.exec(p);
    if (!m) continue;
    const neg = NEG.exec(p);
    // "Not including X": the negation comes first, or directly after the subject ("X is not included")
    if (neg && (neg.index < m.index || neg.index - (m.index + m[0].length) < 14)) { if (found === "none") found = "no"; } else return "yes";
  }
  return found;
}

export function analyse(q: Quote, kind: Kind): Report {
  const f: Finding[] = [], good: string[] = [], cover: Record<string, Cover> = {};
  const sum = sumLines(q), base = q.total ?? (sum || null), v = withVat(q);
  let open = 0;

  // Arithmetic is done here and never by a language model.
  for (const l of q.lines) if (l.qty !== null && l.price !== null && l.total !== null && Math.abs(l.qty * l.price - l.total) > Math.max(2, l.total * 0.01))
    f.push({ id: "math-line", level: "mid", title: `החשבון בסעיף לא יוצא: ${l.t}`, why: `${l.qty} × ${nis(l.price)} הם ${nis(l.qty * l.price)}, ובהצעה כתוב ${nis(l.total)}.`, ask: `בסעיף "${l.t}" הכמות כפול המחיר לא שווה לסכום. מה נכון?`, line: l.t, amount: Math.abs(l.qty * l.price - l.total) });
  if (q.total && q.lines.filter((l) => l.total).length > 1) {
    const fits = [q.total, q.total / (1 + VAT)].some((t) => Math.abs(sum - t) <= Math.max(5, t * 0.01));
    if (!fits) f.push({ id: "math-sum", level: "high", title: `הסעיפים לא מסתכמים לסך הכול`, why: `סכום הסעיפים הוא ${nis(sum)}, וסך הכול שכתוב הוא ${nis(q.total)}. ההפרש: ${nis(Math.abs(q.total - sum))}. ייתכן שיש הנחה, או סעיף שלא קראנו.`, ask: `סכום הסעיפים יוצא ${nis(sum)} וסך הכול הוא ${nis(q.total)}. מה מסביר את ההפרש?`, amount: Math.abs(q.total - sum) });
    else good.push("הסעיפים מסתכמים לסך הכול");
  }
  if (base && q.vat !== "in") {
    const add = Math.round(base * VAT); open += add;
    f.push(q.vat === "out" ? { id: "vat-out", level: "high", title: `המחיר לפני מע"מ`, why: `אחרי מע"מ תשלמו ${nis(base + add)}, ולא ${nis(base)}.`, ask: `לכתוב בבקשה את המחיר הסופי כולל מע"מ.`, amount: add }
      : { id: "vat-unknown", level: "high", title: `לא כתוב אם המחיר כולל מע"מ`, why: `אם הוא לא כולל, תשלמו עוד ${nis(add)}.`, ask: `האם ${nis(base)} כולל מע"מ? לכתוב את זה בהצעה בבקשה.`, amount: add });
  } else if (q.vat === "in") good.push(`כתוב שהמחיר כולל מע"מ`);

  if (!base) f.push({ id: "no-total", level: "high", title: "לא מצאנו מחיר סופי", why: "בלי סכום אחד ברור אין למה להתחייב.", ask: "מה המחיר הסופי לכל העבודה, כולל הכול?" });
  if (q.lines.length < 3 && base) f.push({ id: "no-detail", level: "high", title: "אין פירוט לפי סעיפים", why: "כשיש סכום אחד לכל העבודה, אי אפשר להשוות, ולא ברור מה מגיע לכם אם משהו לא בוצע.", ask: "אפשר לקבל פירוט: כל עבודה, כמות ומחיר?" });
  if (base) for (const l of q.lines) if (q.lines.length >= 3 && l.total && l.total >= base * 0.2 && l.qty === null && l.t.split(/\s+/).length <= 5) {
    open += l.total;
    f.push({ id: "vague", level: "mid", title: `סעיף גדול בלי פירוט: ${l.t}`, why: `${nis(l.total)}, שהם ${Math.round((l.total / base) * 100)}% מההצעה, בלי כמות ובלי הסבר מה כלול.`, ask: `מה בדיוק כלול בסעיף "${l.t}"? כמויות, חומרים ומה לא.`, line: l.t, amount: l.total });
  }

  // Payments
  const p = q.pay.filter((x) => x.pct !== null) as { t: string; pct: number }[];
  if (!p.length) f.push({ id: "pay-none", level: "high", title: "אין לוח תשלומים", why: "תשלום לפי התקדמות שומר על שני הצדדים. בלי זה תתבקשו לשלם לפי לחץ ולא לפי ביצוע.", ask: "אפשר לכתוב לוח תשלומים לפי שלבים שהסתיימו, עם יתרה שמשולמת אחרי תיקון הליקויים?" });
  else {
    const total = p.reduce((a, x) => a + x.pct, 0), first = p[0], last = p.at(-1)!;
    if (Math.abs(total - 100) > 0.5) f.push({ id: "pay-sum", level: "mid", title: `התשלומים מסתכמים ל־${total}%`, why: "הם צריכים להגיע ל־100%.", ask: `לוח התשלומים מסתכם ל־${total}%. מה חסר?` });
    if (first.pct > 20) f.push({ id: "pay-advance", level: "high", title: `מקדמה גבוהה: ${first.pct}%`, why: `${base ? `זה ${nis((base * first.pct) / 100)} לפני שנעשתה עבודה. ` : ""}ככל שהמקדמה גדולה יותר, כך קשה יותר לעצור אם משהו משתבש.`, ask: `אפשר להוריד את המקדמה ל־10%, ולשלם על חומרים כשהם מגיעים לדירה?`, line: first.t, ...(base ? { amount: Math.round((base * first.pct) / 100) } : {}) });
    else good.push(`המקדמה היא ${first.pct}%`);
    if (p.length > 1 && last.pct < 10) f.push({ id: "pay-last", level: "mid", title: `נשאר רק ${last.pct}% לסוף`, why: "היתרה שבסוף היא מה שמחזיר את הקבלן לתקן ליקויים.", ask: "אפשר להשאיר לפחות 10% לתשלום אחרי סיום ותיקון ליקויים?", line: last.t });
    else if (p.length > 1) good.push(`${last.pct}% נשארים לסוף העבודה`);
  }

  // Published prices
  for (const l of q.lines) {
    const r = REFS.find((x) => x.re.test(l.t) && !x.not?.test(l.t) && (x.per.startsWith("לד") || x.per === "ללוח" || x.unit.test(l.unit)));
    const got = r && (/^ל(?:דירה|לוח)$/.test(r.per) ? l.total : l.price ?? (l.qty && l.total ? l.total / l.qty : null));
    if (!r || !got) continue;
    const range = `${span(r.min, r.max)} ${r.per}`, vat = r.vat === "in" ? 'כולל מע"מ' : r.vat === "out" ? 'לפני מע"מ' : 'המקור לא אומר אם כולל מע"מ', src = { by: r.by, url: r.url };
    if (got > r.max * 1.2) f.push({ id: "price-high", level: "mid", title: `מעל הטווח שפורסם: ${l.t}`, why: `בהצעה ${nis(got)} ${r.per}. הטווח שפורסם ל"${r.name}" הוא ${range} (${vat}). ייתכן שיש סיבה טובה, כמו חומר יקר או עבודה מורכבת.`, ask: `המחיר של "${l.t}" הוא ${nis(got)} ${r.per}. מה כלול בו?`, line: l.t, src });
    else if (got < r.min * 0.8) f.push({ id: "price-low", level: "mid", title: `מתחת לטווח שפורסם: ${l.t}`, why: `בהצעה ${nis(got)} ${r.per}. הטווח שפורסם ל"${r.name}" הוא ${range} (${vat}). מחיר נמוך מדי מתברר לפעמים כתוספת בהמשך.`, ask: `המחיר של "${l.t}" נמוך מהמקובל. האם הכול כלול, גם חומרים והכנה?`, line: l.t, src });
    else good.push(`${l.t}: בתוך הטווח שפורסם (${range})`);
  }

  // What the quote settles in writing
  const small: string[] = [];
  for (const x of topicsFor(kind)) {
    const c = (cover[x.id] = coverage(q, x));
    if (c === "yes") { if (x.level !== "low") good.push(`כתוב בהצעה: ${x.name}`); continue; }
    if (x.level === "low") { small.push(c === "no" ? `${x.ask} (כתוב שלא כלול)` : x.ask); continue; }
    if (c === "no") f.push({ id: `out-${x.id}`, level: x.level, title: `לא כלול במחיר: ${x.name}`, why: `ההצעה אומרת את זה במפורש. כשמשווים מחירים צריך להוסיף את העלות הזאת, ולדעת מי מבצע.`, ask: `כתוב שלא כלול: ${x.name}. כמה זה יעלה, ומי מבצע?` });
    else f.push({ id: `miss-${x.id}`, level: x.level, title: `לא כתוב: ${x.name}`, why: x.why, ask: x.ask });
  }
  if (small.length) f.push({ id: "small", level: "low", title: `עוד ${small.length === 1 ? "דבר אחד שלא סגור" : `${small.length} דברים שלא סגורים`}`, why: `${small.join(", ")}.`, ask: `מה לגבי ${small.map((s) => s.replace(/ \(.*/, "")).join(", ")}? כלול או לא?` });
  if (!q.license) f.push({ id: "license", level: "mid", title: "אין מספר קבלן רשום", why: "רישום בפנקס הקבלנים לא מבטיח עבודה טובה, אבל כדאי לדעת עם מי חותמים. את הבדיקה עושים באתר משרד הבינוי והשיכון.", ask: "האם אתה רשום בפנקס הקבלנים? מה מספר הרישום ובאיזה סיווג?" });
  const rank = { high: 0, mid: 1, low: 2 };
  return { findings: f.map((x, i) => [x, i] as const).sort(([a, i], [b, j]) => rank[a.level] - rank[b.level] || (b.amount ?? 0) - (a.amount ?? 0) || i - j).map(([x]) => x), good, cover, base, min: v?.min ?? null, max: v?.max ?? null, open: Math.min(open, v?.max ?? open) };
}

/** A message to the contractor: polite, numbered, ready to paste. */
export function message(q: Quote, r: Report): string {
  const asks = [...new Set(r.findings.map((x) => x.ask))].slice(0, 14);
  return `היי${q.contractor ? ` ${q.contractor}` : ""}, תודה על ההצעה. לפני שאני מחליט או מחליטה, אשמח לתשובות בכתב:\n\n${asks.map((a, i) => `${i + 1}. ${a}`).join("\n")}\n\nאפשר לשלוח הצעה מעודכנת עם התשובות. תודה!`;
}

export interface Compared { rows: { topic: Topic; cover: Cover[] }[]; money: { min: number | null; max: number | null; open: number; high: number }[]; summary: string[] }
export function compare(qs: { label: string; q: Quote }[], kind: Kind): Compared {
  const rs = qs.map((x) => analyse(x.q, kind));
  const rows = topicsFor(kind).map((topic) => ({ topic, cover: rs.map((r) => r.cover[topic.id]) }));
  const money = rs.map((r) => ({ min: r.min, max: r.max, open: r.open, high: r.findings.filter((x) => x.level === "high").length }));
  const summary: string[] = [], priced = money.map((m, i) => ({ ...m, i })).filter((m) => m.min !== null).sort((a, b) => a.min! - b.min!);
  if (priced.length > 1) {
    const [a, b] = priced, lo = b.min! - a.max!, hi = b.max! - a.min!;
    if (a.max! >= b.min!) summary.push(`אי אפשר לדעת עדיין איזו הצעה זולה יותר: ${qs[a.i].label} לא אומרת אם המחיר כולל מע"מ.`);
    else summary.push(`${qs[a.i].label} זולה מ${qs[b.i].label} ב־${lo === hi ? nis(lo) : span(lo, hi)}, כשמשווים כולל מע"מ${lo === hi ? "" : " (תלוי אם המחיר שלא פורט כולל אותו)"}.`);
    const lost = rows.filter((r) => r.topic.level !== "low" && r.cover[a.i] !== "yes" && r.cover[b.i] === "yes").map((r) => r.topic.name);
    if (lost.length) summary.push(`אבל ב${qs[a.i].label} לא סגורים בכתב דברים שכן כתובים ב${qs[b.i].label}: ${lost.join(", ")}.`);
  }
  const none = rows.filter((r) => r.topic.level === "high" && r.cover.every((c) => c !== "yes")).map((r) => r.topic.name);
  if (none.length && qs.length > 1) summary.push(`באף הצעה לא סגור: ${none.join(", ")}.`);
  return { rows, money, summary };
}

/** Payment stages tied to finished work. Percentages add up to 100. */
export function stages(kind: Kind): { t: string; pct: number }[] {
  const s = (...x: [string, number][]) => x.map(([t, pct]) => ({ t, pct }));
  if (kind === "bath") return s(["חתימה ותיאום תאריך התחלה", 10], ["סיום פירוק ופינוי פסולת", 20], ["סיום צנרת, חשמל ואיטום, אחרי בדיקת הצפה תקינה", 30], ["סיום ריצוף וחיפוי", 25], ["סיום העבודה ותיקון ליקויים", 15]);
  if (kind === "kitchen") return s(["חתימה ותיאום תאריך התחלה", 10], ["סיום פירוק, צנרת וחשמל", 30], ["התקנת ארונות ומשטח", 40], ["סיום העבודה ותיקון ליקויים", 20]);
  if (kind === "full") return s(["חתימה ותיאום תאריך התחלה", 10], ["סיום פירוק ובניית קירות", 20], ["סיום צנרת, חשמל ואיטום", 25], ["סיום ריצוף וחיפוי", 20], ["סיום צבע והתקנות", 15], ["מסירה ותיקון ליקויים", 10]);
  return s(["חתימה ותיאום תאריך התחלה", 10], ["אמצע העבודה", 50], ["סיום העבודה ותיקון ליקויים", 40]);
}
