import { html, type Html } from "../html.ts";
/** Daily bars. One measure per chart, one hue, hairline grid; the same numbers follow in a table. */
export function bars(o: { id: string; title: string; days: { day: string; v: number }[]; fmt: (v: number) => string; note?: string }): Html {
  const W = 440, H = 190, top = 14, base = 160, pad = 46, n = o.days.length, max = Math.max(...o.days.map((d) => d.v)), nice = niceMax(max), slot = (W - pad - 6) / n, w = Math.min(24, slot - 2);
  const y = (v: number) => base - ((base - top) * v) / nice, short = (d: string) => `${Number(d.slice(8))}.${Number(d.slice(5, 7))}`, total = o.days.reduce((a, d) => a + d.v, 0);
  const bar = (x: number, v: number) => { const h = base - y(v), r = Math.min(4, h, w / 2); return `M${x} ${base}V${y(v) + r}Q${x} ${y(v)} ${x + r} ${y(v)}H${x + w - r}Q${x + w} ${y(v)} ${x + w} ${y(v) + r}V${base}Z`; };
  return html`<figure class="chart"><figcaption><strong>${o.title}</strong><span>${o.fmt(total)} ${o.note ?? ""}</span></figcaption>
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${o.title}: ${o.fmt(total)} ב־${n} ימים. הנתונים בטבלה שמתחת.">${(max ? [0, nice / 2, nice] : [0]).map((v) => html`<line class="grid-l" x1="${pad}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${pad - 8}" y="${y(v) + 4}" text-anchor="end">${o.fmt(v)}</text>`)}${o.days.map((d, i) => { const x = pad + 4 + i * slot + (slot - w) / 2; return html`${d.v ? html`<path class="bar" d="${bar(x, d.v)}"/>` : null}<rect class="hit" x="${pad + 4 + i * slot}" y="${top}" width="${slot}" height="${base - top}" data-tip="${short(d.day)}: ${o.fmt(d.v)}"/>${i % Math.ceil(n / 6) === 0 ? html`<text x="${x + w / 2}" y="${base + 20}" text-anchor="middle">${short(d.day)}</text>` : null}`; })}</svg>
${max ? null : html`<p class="soft">עוד אין נתונים בתקופה הזו.</p>`}</figure>`;
}
const niceMax = (m: number) => { if (m <= 4) return 4; const p = 10 ** Math.floor(Math.log10(m)); return [1, 2, 4, 5, 10].map((k) => k * p).find((k) => k >= m)!; };
