import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanQuote, fixVisual, parseText, redact, withVat } from "../src/quote.ts";
import { analyse, compare, coverage, message, stages } from "../src/engine.ts";
import { KINDS, TOPICS, type Kind } from "../src/topics.ts";
import { A, B } from "./samples.ts";

test("reads a typical messy quote", () => {
  const q = parseText(A);
  assert.equal(q.contractor, "שיפוצי אבי");
  assert.deepEqual(q.lines.map((l) => [l.t, l.qty, l.price, l.total]), [["פירוק חדר אמבטיה קיים", null, null, 3500], ["אינסטלציה קומפלט", null, null, 12000], ['ריצוף רצפה בהדבקה', 6, 240, 1440], ["חיפוי קירות", 22, 620, 13640], ["נקודות חשמל", 5, 450, 2520], ["התקנת כלים סניטריים", null, null, 2800]]);
  assert.equal(q.total, 35900); assert.equal(q.vat, "?");
  assert.deepEqual(q.pay.map((p) => p.pct), [40, 50, 10]);
});
test("finds the right problems in it, with the arithmetic done in code", () => {
  const r = analyse(parseText(A), "bath"), ids = r.findings.map((f) => f.id);
  for (const id of ["vat-unknown", "math-line", "pay-advance", "miss-waterproof", "miss-flood", "vague", "price-high", "out-waste", "miss-time", "license"]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes("miss-demolition") && !ids.includes("math-sum"));
  assert.equal(r.findings.find((f) => f.id === "vat-unknown")!.amount, 6462); assert.equal(r.findings.find((f) => f.id === "pay-advance")!.amount, 14360);
  assert.equal(r.findings[0].level, "high"); assert.deepEqual([r.min, r.max], [35900, 42362]);
});
test("a detailed quote gets few findings", () => {
  const q = parseText(B), r = analyse(q, "bath"); assert.equal(q.vat, "in"); assert.equal(q.total, 47200); assert.equal(q.license, "31245");
  assert.deepEqual(r.findings.filter((f) => f.level === "high").map((f) => f.id), []); assert.ok(r.good.length > 8);
});
test("comparison says what the cheaper quote leaves open", () => {
  const c = compare([{ label: "אבי", q: parseText(A) }, { label: "מ.כ. בנייה", q: parseText(B) }], "bath");
  assert.match(c.summary[0], /אבי זולה.*₪4,838–₪11,300/); assert.match(c.summary[1], /איטום/); assert.deepEqual(c.rows.find((r) => r.topic.id === "waste")!.cover, ["no", "yes"]);
});
test("money formats, table rows, VAT wording", () => {
  const one = (s: string) => parseText(s).lines[0];
  assert.deepEqual(one("ריצוף סלון 35 250 8750"), { t: "ריצוף סלון", qty: 35, unit: "", price: 250, total: 8750 });
  assert.deepEqual(one('1. ריצוף סלון 35 מ"ר 250 ₪ למ"ר'), { t: "ריצוף סלון", qty: 35, unit: 'מ"ר', price: 250, total: 8750 });
  assert.equal(one('- צביעת דירה 4 חדרים 6,500 ש"ח').total, 6500);
  assert.equal(parseText('עבודה 1000 ₪\nסה"כ 1000 ₪ + מע"מ').vat, "out"); assert.equal(parseText('סה״כ לפני מע״מ 10,000\nמע"מ 18% 1,800\nסה"כ כולל מע"מ 11,800').total, 11800);
  assert.equal(parseText('עבודה 1,000\nמע"מ 180\nסה"כ 1,180').vat, "in"); assert.equal(parseText('המחירים אינם כוללים מע"מ\nעבודה 1,000').vat, "out");
  assert.deepEqual(parseText("תנאי תשלום: 30% מקדמה, 60% בסיום ריצוף, 10% בסיום").pay.map((p) => p.t), ["30% מקדמה", "60% בסיום ריצוף", "10% בסיום"]);
  assert.equal(parseText("טלפון 050-1234567\nשיפוץ 20.5.2026").lines.length, 0);
});
test("not included is not the same as included", () => {
  const x = TOPICS.find((t) => t.id === "waste")!, c = (notes: string) => coverage(cleanQuote({ notes }), x);
  assert.equal(c("ההצעה לא כוללת חומרי גמר, פינוי פסולת"), "no"); assert.equal(c("פינוי פסולת על חשבון הלקוח"), "no"); assert.equal(c("כולל פינוי פסולת"), "yes"); assert.equal(c("כלום"), "none");
});
test("Hebrew stored in visual order is turned back", () => assert.equal(fixVisual('₪ 3,500 םימ תרנצ קוריפ\nםירז לש ןמז').split("\n")[0], "פירוק צנרת מים 3,500 ₪"));
test("bad input never breaks the engine", () => {
  for (const s of ["", "שלום", "123", "%%% ₪₪ 9999999999999", "א".repeat(50000), "סה\"כ", "(((((100%"]) for (const k of Object.keys(KINDS) as Kind[]) { const q = parseText(s), r = analyse(q, k); message(q, r); assert.ok(r.findings.every((f) => f.title && f.ask)); }
  assert.deepEqual(cleanQuote({ lines: [{ t: "a", qty: -1, price: "x", total: 1e99 }], vat: "zzz", total: "abc" }), { contractor: "", license: "", total: null, vat: "?", lines: [{ t: "a", qty: null, unit: "", price: null, total: null }], pay: [], notes: "" });
  assert.equal(withVat(cleanQuote({})), null);
});
test("personal details are removed, stages reach 100%", () => {
  assert.equal(redact("אבי 052-123-4567 avi@x.co.il ת.ז. 123456789 מחיר 12,000"), "אבי [טלפון] [אימייל] ת.ז. [הוסר] מחיר 12,000");
  for (const k of Object.keys(KINDS) as Kind[]) assert.equal(stages(k).reduce((a, s) => a + s.pct, 0), 100);
});
