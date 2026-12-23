import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { chooseBrain, CloudflareBrain, GeminiBrain } from "../src/ai/brain.ts";
import { buildPrompt, chooseRedesigner, CloudflareRedesigner, HordeRedesigner } from "../src/ai/redesign.ts";
import { readConfig } from "../src/env.ts";
import { gridSize } from "../src/images.ts";

const photo = await sharp({ create: { width: 1200, height: 900, channels: 3, background: "#987" } }).jpeg().toBuffer();
const input = { photo, width: 1200, height: 900, prompt: "p", negative: "n", highQuality: false };
type Call = { url: string; init: RequestInit };
const fake = (...replies: Response[]) => { const calls: Call[] = []; const f = (async (url: any, init: any) => { calls.push({ url: String(url), init }); return replies.shift()!; }) as typeof fetch; return { f, calls }; };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
const cf = { account: "acc", token: "tok", imageModel: "@cf/m", chatModel: "@cf/c" };

test("Cloudflare gets a multipart edit with a reference inside 512 px", async () => {
  const { f, calls } = fake(json({ result: { image: Buffer.from("img").toString("base64") } }));
  assert.equal((await new CloudflareRedesigner(cf, f).run(input)).toString(), "img");
  assert.equal(calls[0]!.url, "https://api.cloudflare.com/client/v4/accounts/acc/ai/run/@cf/m");
  const form = calls[0]!.init.body as FormData;
  assert.deepEqual([form.get("width"), form.get("height"), form.get("prompt")], ["1024", "768", "p"]);
  const m = await sharp(Buffer.from(await (form.get("input_image_0") as File).arrayBuffer())).metadata();
  assert.ok(m.width! <= 512 && m.height! <= 512);
});
test("Cloudflare's daily free limit is explained, not hidden", async () => {
  const { f } = fake(json({ errors: [{ code: 4006, message: "you have used up your daily free allocation of 10,000 neurons" }] }, 429));
  await assert.rejects(new CloudflareRedesigner(cf, f).run(input), { code: "provider_quota" });
});
test("AI Horde is polled until done, then the result is downloaded", async () => {
  const { f, calls } = fake(json({ id: "j" }, 202), json({ done: false, wait_time: 40, is_possible: true }), json({ done: true }), json({ generations: [{ img: "https://r2.example/x.webp" }] }), new Response("picture"));
  const eta: number[] = [];
  assert.equal((await new HordeRedesigner("0000000000", f, 1).run({ ...input, onEta: (s) => eta.push(s) })).toString(), "picture");
  assert.deepEqual(eta, [40]);
  const b = JSON.parse(calls[0]!.init.body as string);
  assert.equal(b.source_processing, "img2img");
  assert.equal(b.params.width % 64, 0);
  assert.equal((await sharp(Buffer.from(b.source_image, "base64")).metadata()).format, "webp");
});
test("Horde results held back by the safety filter are reported", async () => {
  const { f } = fake(json({ id: "j" }, 202), json({ done: true }), json({ generations: [{ img: "https://x", censored: true }] }));
  await assert.rejects(new HordeRedesigner("k", f, 1).run(input), { code: "declined" });
});
test("community AI needs an explicit opt-in", () => {
  assert.equal(chooseRedesigner(readConfig({})), null);
  assert.equal(chooseRedesigner(readConfig({ ALLOW_COMMUNITY_AI: "true" }))!.id, "ai-horde");
  assert.equal(chooseRedesigner(readConfig({ ALLOW_COMMUNITY_AI: "true", CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_API_TOKEN: "b" }))!.id, "cloudflare");
  assert.equal(chooseBrain(readConfig({}))?.id, undefined);
});
const answer = { reply: "Warm it up.", redesign: { wanted: true, instructions: "add lamps", style: "cozy" }, scene: null };
const ctx = { room: "Bedroom", style: "Cozy", summary: "", spec: {} as never, history: [{ role: "user", body: "a" }, { role: "assistant", body: "b" }], text: "more", photo };
test("Gemini falls through missing models and keeps the key out of the address", async () => {
  const { f, calls } = fake(json({ error: { message: "no" } }, 404), json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }));
  assert.deepEqual(await new GeminiBrain("secret", undefined, f).chat(ctx), answer);
  assert.ok(calls.every((c) => !c.url.includes("secret")));
  assert.deepEqual(JSON.parse(calls[1]!.init.body as string).contents.map((c: any) => c.role), ["user", "model", "user"]);
});
test("a malformed AI reply is retried once, then reported", async () => {
  const bad = () => json({ result: { choices: [{ message: { content: "sorry" } }] } });
  const ok = json({ result: { choices: [{ message: { content: "```json\n" + JSON.stringify(answer) + "\n```" } }] } });
  assert.deepEqual(await new CloudflareBrain(cf, fake(bad(), ok).f).chat(ctx), answer);
  await assert.rejects(new CloudflareBrain(cf, fake(bad(), bad()).f).chat(ctx), { code: "busy" });
});
test("prompts and sizes", () => {
  assert.match(buildPrompt({ room: "bedroom", style: "japanese", instructions: "", refining: false }).prompt, /Redesign this bedroom.*tatami/s);
  assert.deepEqual(gridSize(1600, 900, 1024), { width: 1024, height: 576 });
});
