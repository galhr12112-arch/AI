/** Social exports, composed on a canvas on the device: no server cost, no upload. */
export interface ShareInput {
  before: string;
  after: string;
  format: "9:16" | "4:5" | "2:3" | "1:1";
  layout: "split" | "stack" | "after";
  title: string;
  subtitle: string;
  watermark: boolean;
}
const SIZE = { "9:16": [1080, 1920], "4:5": [1080, 1350], "2:3": [1000, 1500], "1:1": [1080, 1080] } as const;
const INK = "#14211c", CITRON = "#d6f24b", PAPER = "#f3f4f0";
const FONT = "'Bricolage Grotesque', 'Helvetica Neue', Arial, sans-serif";

const load = (u: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = () => no(new Error("image")); i.src = u; });

function cover(g: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number, zoom = 1, px = 0.5) {
  const s = Math.max(w / img.naturalWidth, h / img.naturalHeight) * zoom, sw = w / s, sh = h / s;
  g.drawImage(img, (img.naturalWidth - sw) * px, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, right = false) {
  g.font = `600 34px ${FONT}`;
  const w = g.measureText(text).width + 44;
  const X = right ? x - w : x;
  g.fillStyle = right ? CITRON : "rgba(20,33,28,.82)";
  g.beginPath(); g.roundRect(X, y, w, 62, 31); g.fill();
  g.fillStyle = right ? INK : PAPER;
  g.textBaseline = "middle"; g.textAlign = "left";
  g.fillText(text, X + 22, y + 33);
}

function fit(g: CanvasRenderingContext2D, text: string, max: number, size: number, weight = 700) {
  do g.font = `${weight} ${size}px ${FONT}`; while (g.measureText(text).width > max && (size -= 2) > 22);
  return size;
}

function footer(g: CanvasRenderingContext2D, W: number, H: number, i: ShareInput) {
  const gr = g.createLinearGradient(0, H - 560, 0, H);
  gr.addColorStop(0, "rgba(10,18,15,0)"); gr.addColorStop(1, "rgba(10,18,15,.86)");
  g.fillStyle = gr; g.fillRect(0, H - 560, W, 560);
  const base = H - (i.format === "9:16" ? 250 : 74); // keeps clear of the TikTok and Reels captions
  g.textAlign = "left"; g.textBaseline = "alphabetic"; g.fillStyle = PAPER;
  fit(g, i.title, W - 128, 92);
  g.fillText(i.title, 64, base - 52);
  g.globalAlpha = 0.82; fit(g, i.subtitle, W - (i.watermark ? 420 : 128), 36, 500); g.fillText(i.subtitle, 64, base); g.globalAlpha = 1;
  if (i.watermark) { g.textAlign = "right"; g.font = `700 32px ${FONT}`; g.fillText("Roomify 3D", W - 64, base); }
}

function handleBar(g: CanvasRenderingContext2D, x: number, y0: number, y1: number, cy: number) {
  g.fillStyle = PAPER; g.fillRect(x - 3, y0, 6, y1 - y0);
  g.beginPath(); g.arc(x, cy, 40, 0, 7); g.fill();
  g.strokeStyle = INK; g.lineWidth = 6; g.lineCap = g.lineJoin = "round";
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(x + s * 11, cy - 11); g.lineTo(x + s * 22, cy); g.lineTo(x + s * 11, cy + 11); g.stroke(); }
}

const ready = () => Promise.race([document.fonts?.ready ?? Promise.resolve(), new Promise((r) => setTimeout(r, 1500))]);

export async function renderShareImage(i: ShareInput) {
  const [b, a] = await Promise.all([load(i.before), load(i.after)]);
  await ready();
  const [W, H] = SIZE[i.format];
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  const top = i.format === "9:16" ? 210 : 52;
  if (i.layout === "after") cover(g, a, 0, 0, W, H);
  else if (i.layout === "stack") {
    cover(g, b, 0, 0, W, H / 2 - 4); g.fillStyle = PAPER; g.fillRect(0, H / 2 - 4, W, 8); cover(g, a, 0, H / 2 + 4, W, H / 2 - 4);
    label(g, "Before", 52, top); label(g, "After", W - 52, H / 2 + 52, true);
  } else {
    cover(g, a, 0, 0, W, H);
    g.save(); g.beginPath(); g.rect(0, 0, W / 2, H); g.clip(); cover(g, b, 0, 0, W, H); g.restore();
    handleBar(g, W / 2, 0, H, H * 0.46); label(g, "Before", 52, top); label(g, "After", W - 52, top, true);
  }
  footer(g, W, H, i);
  return c.toDataURL("image/jpeg", 0.92);
}

const TYPES = ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
export const videoSupport = () => (typeof MediaRecorder !== "undefined" && "captureStream" in HTMLCanvasElement.prototype ? (TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? null) : null);

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** An eight second vertical reveal: hold on the before, sweep to the after, then a slow push in. */
export async function renderShareVideo(i: ShareInput, progress: (p: number) => void) {
  const type = videoSupport();
  if (!type) throw new Error("no recorder");
  const [b, a] = await Promise.all([load(i.before), load(i.after)]);
  await ready();
  const W = 720, H = 1280, S = W / 1080, DUR = 8000;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  const frame = (ms: number) => {
    const t = ms / 1000;
    g.setTransform(S, 0, 0, S, 0, 0);
    const w = 1080, h = 1920, z = 1.04 + 0.1 * (t / 8), pan = 0.5 + 0.12 * Math.sin((t / 8) * Math.PI - Math.PI / 2);
    // sweep: right to left, back a little, then all the way
    const k = t < 1.4 ? 0 : t < 3 ? ease((t - 1.4) / 1.6) * 0.62 : t < 3.9 ? 0.62 - ease((t - 3) / 0.9) * 0.22 : Math.min(1, 0.4 + ease(Math.min(1, (t - 3.9) / 1.3)) * 0.6);
    const x = w * (1 - k);
    cover(g, a, 0, 0, w, h, z, pan);
    if (k < 1) { g.save(); g.beginPath(); g.rect(0, 0, x, h); g.clip(); cover(g, b, 0, 0, w, h, z, pan); g.restore(); }
    if (k > 0 && k < 1) handleBar(g, x, 0, h, h * 0.46);
    if (k < 0.4) label(g, "Before", 52, 210);
    if (k > 0.55) label(g, "After", w - 52, 210, true);
    const f = Math.min(1, Math.max(0, (t - 5) / 0.6));
    if (f) { g.globalAlpha = f; footer(g, w, h, i); g.globalAlpha = 1; }
  };
  frame(0);
  const rec = new MediaRecorder(c.captureStream(30), { mimeType: type, videoBitsPerSecond: 6_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise<void>((ok, no) => { rec.onstop = () => ok(); rec.onerror = () => no(new Error("recorder")); });
  rec.start(500);
  const t0 = performance.now();
  // A timer, not requestAnimationFrame: this canvas is never on screen.
  await new Promise<void>((ok) => { const tick = () => { const ms = performance.now() - t0; frame(Math.min(ms, DUR)); progress(Math.min(1, ms / DUR)); if (ms < DUR + 100) setTimeout(tick, 1000 / 30); else ok(); }; tick(); });
  rec.stop();
  await done;
  const blob = new Blob(chunks, { type: type.split(";")[0] });
  if (blob.size < 1000) throw new Error("empty video");
  return new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = no; r.readAsDataURL(blob); });
}
