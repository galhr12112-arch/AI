/** Tagged template that escapes every value unless it is already Html. */
export class Html { constructor(public s: string) {} toString() { return this.s; } }
export const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
type V = Html | string | number | null | undefined | false | V[];
const render = (v: V): string => (v instanceof Html ? v.s : Array.isArray(v) ? v.map(render).join("") : v === false || v == null ? "" : esc(v));
export const html = (s: TemplateStringsArray, ...vals: V[]) => new Html(s.reduce((o, part, i) => o + part + (i < vals.length ? render(vals[i]) : ""), ""));
export const raw = (s: string) => new Html(s);
const TZ = "Asia/Jerusalem";
export const day = (d: unknown) => new Date(d as any).toLocaleDateString("he-IL", { timeZone: TZ, day: "numeric", month: "numeric", year: "numeric" });
export const when = (d: unknown) => new Date(d as any).toLocaleString("he-IL", { timeZone: TZ, dateStyle: "short", timeStyle: "short" });
/** Date in Israel as YYYY-MM-DD. */
export const isoDay = (d = new Date()) => d.toLocaleDateString("en-CA", { timeZone: TZ });
