import type { Config } from "../env.ts";
import { gridSize, shrink, UserError } from "../images.ts";
import { roomById, styleById } from "../../../shared/catalog.ts";

export interface RedesignInput {
  photo: Buffer; width: number; height: number;
  prompt: string; negative: string; highQuality: boolean;
  onEta?(seconds: number): void;
}
export interface Redesigner {
  id: string;
  /** Shown to people before their first photo is sent anywhere. */
  notice: string;
  run(input: RedesignInput): Promise<Buffer>;
}
export type Fetch = typeof fetch;

export function buildPrompt(p: { room: string; style: string; instructions: string; keep?: string[]; refining: boolean }) {
  const room = roomById(p.room)?.name.toLowerCase() ?? "room", style = styleById(p.style)!;
  const wish = p.instructions.trim();
  const keep = `Keep the same camera position, perspective, room proportions, walls, ceiling height, windows and doors as the photo.${p.keep?.length ? ` The room has: ${p.keep.join(", ")}.` : ""}`;
  const text = p.refining
    ? `Edit this photo of a ${room}. ${wish ? `Change: ${wish}.` : ""} Keep everything else the same. The style is ${style.prompt}. ${keep} Photorealistic interior photograph.`
    : `Redesign this ${room}. ${wish ? `Most important: ${wish}. ` : ""}Style: ${style.prompt}. Replace the furniture, materials, colours, lighting and decor. ${keep} Photorealistic professional interior photograph, natural light, sharp detail, realistic scale.`;
  return { prompt: text, negative: "people, text, watermark, logo, distorted furniture, warped walls, extra windows, blurry, low quality, cartoon, fisheye" };
}

const busy = () => new UserError(503, "The design studio is busy. Your photo is saved, so try again in a minute.", "busy");

/** Cloudflare Workers AI. 10,000 free Neurons a day; on the free plan requests stop at the limit instead of costing money. */
export class CloudflareRedesigner implements Redesigner {
  id = "cloudflare";
  notice = "Your photo is sent to Cloudflare Workers AI to create the redesign.";
  constructor(private c: { account: string; token: string; imageModel: string }, private f: Fetch = fetch) {}
  async run(i: RedesignInput) {
    const out = gridSize(i.width, i.height, i.highQuality ? 1440 : 1024);
    // Reference images must stay within 512 x 512.
    const ref = gridSize(i.width, i.height, 512, 8);
    const form = new FormData();
    form.set("prompt", i.prompt);
    form.set("width", String(out.width));
    form.set("height", String(out.height));
    form.set("input_image_0", new Blob([new Uint8Array(await shrink(i.photo, Math.min(512, ref.width), Math.min(512, ref.height)))], { type: "image/jpeg" }), "room.jpg");
    let r: Response;
    try { r = await this.f(`https://api.cloudflare.com/client/v4/accounts/${this.c.account}/ai/run/${this.c.imageModel}`, { method: "POST", headers: { authorization: `Bearer ${this.c.token}` }, body: form, signal: AbortSignal.timeout(120_000) }); }
    catch { throw busy(); }
    if ((r.headers.get("content-type") ?? "").startsWith("image/")) return Buffer.from(await r.arrayBuffer());
    const j = (await r.json().catch(() => ({}))) as { result?: { image?: string }; errors?: { code?: number; message?: string }[] };
    if (r.ok && j.result?.image) return Buffer.from(j.result.image, "base64");
    const msg = j.errors?.map((e) => `${e.code} ${e.message}`).join("; ") ?? "";
    console.error(`cloudflare image: HTTP ${r.status} ${msg.slice(0, 300)}`);
    if (/neuron|allocation|4006|3036/i.test(msg)) throw new UserError(503, "Today's free redesigns have all been used. They reset at midnight UTC.", "provider_quota");
    if (/nsfw|flagged|moderat|safety/i.test(msg)) throw new UserError(422, "The design studio declined this request. Try different instructions or another photo.", "declined");
    if (r.status === 401 || r.status === 403) throw new UserError(503, "AI redesign isn't available right now.", "provider_auth");
    throw busy();
  }
}

/** AI Horde: volunteer-run Stable Diffusion. Free with no account, but slow, and anonymous requests are shared for research. */
export class HordeRedesigner implements Redesigner {
  id = "ai-horde";
  notice = "Your photo is sent to AI Horde, a network of volunteer-run computers. Photos and results may be kept and shared for research, so don't upload anything private.";
  constructor(private key: string, private f: Fetch = fetch, private pollMs = 5000, private maxMs = 15 * 60_000) {}
  private async call(path: string, init: RequestInit = {}) {
    let r: Response;
    try { r = await this.f(`https://aihorde.net/api/v2${path}`, { ...init, headers: { "content-type": "application/json", apikey: this.key, "client-agent": "roomify3d:1:web" }, signal: AbortSignal.timeout(60_000) }); }
    catch { throw busy(); }
    const j = (await r.json().catch(() => ({}))) as Record<string, any>;
    if (!r.ok) { console.error(`ai-horde ${path.slice(0, 20)}: HTTP ${r.status} ${String(j.message ?? "").slice(0, 300)}`); throw Object.assign(busy(), { http: r.status }); }
    return j;
  }
  async run(i: RedesignInput) {
    const s = gridSize(i.width, i.height, i.highQuality ? 1024 : 768, 64);
    const { id } = await this.call("/generate/async", { method: "POST", body: JSON.stringify({
      prompt: `${i.prompt} ### ${i.negative}`,
      params: { sampler_name: "k_dpmpp_2m", scheduler: "karras", cfg_scale: 6, denoising_strength: 0.68, width: s.width, height: s.height, steps: 28, n: 1 },
      source_image: (await shrink(i.photo, s.width, s.height, "webp")).toString("base64"), source_processing: "img2img",
      models: ["AlbedoBase XL (SDXL)", "Juggernaut XL"], nsfw: false, censor_nsfw: true, r2: true, shared: this.key === "0000000000", slow_workers: true,
    }) });
    const end = Date.now() + this.maxMs;
    let misses = 0;
    while (Date.now() < end) {
      await new Promise((r) => setTimeout(r, this.pollMs));
      let c: Record<string, any>;
      try { c = await this.call(`/generate/check/${id}`); misses = 0; } catch (e) { if (++misses > 5) throw e; continue; }
      if (c.faulted || c.is_possible === false) break;
      if (!c.done) { i.onEta?.(Math.max(5, Number(c.wait_time) || 60)); continue; }
      const g = (await this.call(`/generate/status/${id}`)).generations?.[0];
      if (!g?.img || g.censored) throw new UserError(422, "The design studio declined this request. Try different instructions or another photo.", "declined");
      if (!/^https:/.test(g.img)) return Buffer.from(g.img, "base64");
      const r = await this.f(g.img, { signal: AbortSignal.timeout(60_000) }).catch(() => null);
      if (!r?.ok) throw busy();
      return Buffer.from(await r.arrayBuffer());
    }
    await this.call(`/generate/status/${id}`, { method: "DELETE" }).catch(() => {});
    throw busy();
  }
}

export function chooseRedesigner(c: Config): Redesigner | null {
  if (c.cloudflare.account && c.cloudflare.token) return new CloudflareRedesigner({ account: c.cloudflare.account, token: c.cloudflare.token, imageModel: c.cloudflare.imageModel });
  if (c.horde.enabled) return new HordeRedesigner(c.horde.key);
  return null;
}
