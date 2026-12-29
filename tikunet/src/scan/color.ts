type RGB = [number, number, number];
const parse = (h: string): RGB | null => { const m = /^#([0-9a-f]{6})$/i.exec(h); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) as RGB : null; };
const hex = (c: RGB) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
const lum = (c: RGB) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const ratio = (a: RGB, b: RGB) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** Nearest shade of the same text colour that reaches the needed contrast. */
export function fixColor(fg: string, bg: string, need: number): string | null {
  const f = parse(fg), b = parse(bg);
  if (!f || !b) return null;
  for (const end of lum(b) > 0.18 ? [0, 255] : [255, 0]) {
    for (let k = 1; k <= 50; k++) {
      const c = f.map((v) => Math.round(v + ((end - v) * k) / 50)) as RGB;
      if (ratio(c, b) >= need) return hex(c);
    }
  }
  return null;
}
