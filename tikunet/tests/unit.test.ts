import "./helpers.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fixColor } from "../src/scan/color.ts";
import { isPublicAddress } from "../src/scan/egress.ts";
import { GUIDE, hoursFor } from "../src/scan/rules.ts";
import { merge, normalizeUrl, pickPages } from "../src/scan/scanner.ts";
import { score, type Issue } from "../src/scan/types.ts";
import { linesFrom, parseLines, totals } from "../src/quote.ts";
import { html } from "../src/html.ts";
import { safeNext } from "../src/auth.ts";
import { faqMatch, needsHuman } from "../src/faq.ts";
import { parseCsv } from "../src/leads.ts";
import { statementText } from "../src/statement.ts";

test("private, reserved and tunnelled addresses are refused", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::", "2001:db8::1", "2001::1", "nonsense"]) assert.equal(isPublicAddress(ip), false, ip);
  for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700::1111", "2a00:1450:4001::200e"]) assert.equal(isPublicAddress(ip), true, ip);
});
test("addresses are cleaned and odd ones refused", () => {
  assert.equal(normalizeUrl(" example.co.il "), "https://example.co.il/");
  assert.equal(normalizeUrl("http://example.com/a#b"), "http://example.com/a");
  for (const u of ["", "file:///etc/passwd", "javascript:alert(1)", "ftp://x.com", "https://user:pw@x.com", "a b.com", null, {}]) assert.throws(() => normalizeUrl(u), String(u));
});
test("suggested colours reach the needed contrast", () => {
  assert.equal(fixColor("#aaaaaa", "#ffffff", 4.5), "#747474");
  assert.ok(fixColor("#333333", "#000000", 4.5));
  assert.equal(fixColor("rgb(1,2,3)", "#ffffff", 4.5), null);
});
test("page choice stays on the site and skips files, exits and repeats", () => {
  const got = pickPages("https://a.co.il/", ["https://a.co.il/", "https://www.a.co.il/contact/", "https://a.co.il/contact", "https://b.com/x", "https://a.co.il/f.pdf", "https://a.co.il/wp-admin/", "https://a.co.il/p/1", "https://a.co.il/p/2", "https://a.co.il/p/3", "mailto:x@y.z", "https://a.co.il:8443/z"], 10);
  assert.deepEqual(got, ["https://www.a.co.il/contact/", "https://a.co.il/p/1", "https://a.co.il/p/2"]);
});
test("the same component on many pages counts as one repair, images do not", () => {
  const node = (rule: string, h: string) => ({ rule, impact: "critical" as const, base: true, help: "h", html: h, target: "", why: "" });
  const raw = (n: any[]) => ({ title: "", nodes: n, notes: [], manual: 0, passed: 0, links: [], hasStatement: true });
  const r = merge([{ index: 0, raw: raw([node("button-name", "<button id=m1>"), node("image-alt", "<img src=1>"), node("image-alt", "<img src=2>")]) }, { index: 1, raw: raw([node("button-name", "<button id=m2>")]) }]);
  const by = Object.fromEntries(r.issues.map((i) => [i.rule, i]));
  assert.deepEqual([by["button-name"].places, by["button-name"].count, by["button-name"].pages], [1, 2, [0, 1]]);
  assert.equal(by["image-alt"].places, 2);
});
test("score falls with severity and stays within range", () => {
  const i = (impact: any, places: number) => ({ impact, places }) as Issue;
  assert.equal(score([]), 100);
  assert.ok(score([i("minor", 1)]) > score([i("critical", 1)]) && score([i("critical", 1)]) > score([i("critical", 9)]));
  assert.equal(score(Array(40).fill(i("critical", 50))), 0);
});
test("hours grow with places up to the cap", () => {
  for (const [k, g] of Object.entries(GUIDE)) { assert.ok(hoursFor(k, 1) >= 0.25 && hoursFor(k, 1000) <= Math.max(g.max, 0.25), k); assert.ok(hoursFor(k, 1000) >= hoursFor(k, 1), k); }
});
test("quote totals and edited rows", () => {
  assert.deepEqual(totals([{ title: "a", hours: 1, price: 999 }], 18), { sub: 999, vat: 179.82, total: 1178.82 });
  const l = parseLines({ title: ["א", "", "ב", "ג"], hours: ["2", "1", "-5", "1"], price: ["", "50", "70.4", "-9"] }, 200);
  assert.deepEqual(l, [{ title: "א", hours: 2, price: 400 }, { title: "ב", hours: 0, price: 70 }, { title: "ג", hours: 1, price: 0 }]);
  assert.equal(parseLines({ title: "אחד", hours: "1", price: "5" }, 200).length, 1);
  assert.equal(linesFrom({ pages: [{ url: "x", title: "" }], issues: [], notes: [], manual: 0, passed: 0 }, 200).length, 2);
});
test("templates escape values", () => assert.equal(html`<b title="${'"><script>'}">${["<i>", html`<u>ok</u>`]}</b>`.s, '<b title="&quot;&gt;&lt;script&gt;">&lt;i&gt;<u>ok</u></b>'));
test("redirect targets stay on this site", () => {
  for (const n of ["//evil.com", "https://evil.com", "/\\evil.com", "/a\r\nx: y", undefined, ["/a"]]) assert.equal(safeNext(n), "/app");
  assert.equal(safeNext("/app/new?url=x"), "/app/new?url=x");
});
test("money questions go to a person, known questions get the FAQ", () => {
  assert.ok(needsHuman("שילמתי ועוד לא קיבלתי"));
  assert.match(faqMatch("כמה עולה המנוי לחודש?")!, /אין מנוי/);
  assert.equal(faqMatch("שלום"), null);
});
test("CSV with quotes, commas and line breaks", () => assert.deepEqual(parseCsv('\ufeffname,notes\r\n"א, ב","שורה\n""שתיים"""\n\n'), [{ name: "א, ב", notes: 'שורה\n"שתיים"' }]));
test("the statement lists open faults and never claims full conformance", () => {
  const t = statementText({ org: "עסק", contact: "", phone: "", email: "", place: "" }, "https://x.co.il/", { pages: [], notes: [], manual: 0, passed: 0, issues: [{ rule: "image-alt", title: "תמונות בלי טקסט חלופי" } as Issue] }, "2026-12-29");
  assert.match(t, /תמונות בלי טקסט חלופי/); assert.match(t, /חובה להשלים פרטי קשר/); assert.doesNotMatch(t, /האתר נגיש|עומד בתקן/);
});
