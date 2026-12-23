import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import sharp from "sharp";
import type { Brain, Reply } from "../src/ai/brain.ts";
import type { RedesignInput } from "../src/ai/redesign.ts";
import { createApp } from "../src/app.ts";
import { openDb, type Db } from "../src/db.ts";
import { readConfig } from "../src/env.ts";
import { focal35, UserError } from "../src/images.ts";
import { vision as openVision, type Vision } from "../src/vision.ts";

// Stand-ins for the AI services, used only by these tests.
const seen: RedesignInput[] = [];
let failNext: Error | null = null;
const redesigner = { id: "test", notice: "Test notice.", async run(i: RedesignInput) { seen.push(i); if (failNext) { const e = failNext; failNext = null; throw e; } return sharp(i.photo).negate().png().toBuffer(); } };
let reply: Reply = { reply: "Darker walls.", redesign: { wanted: true, instructions: "charcoal walls", style: "gaming" }, scene: { wallColor: "#222222", add: ["led", "nonsense"], width: 900 } };
const brain: Brain = { id: "test", notice: "Brain notice.", analyze: async () => ({ is_room: true, room: "bedroom", width_m: 3.1, depth_m: 99, height_m: 2.5, window_wall: "right", keep: ["window on the right wall"], summary: "Bright.", ideas: ["Add a desk"] }), chat: async () => reply };
const flat = { w: 20, h: 15, z: new Float32Array(300).fill(2) };
const vision: Vision = { available: true, full: true, depth: async () => flat, look: async () => ({ depth: flat, boxes: [], classes: { w: 256, h: 256, c: new Uint8Array(65536).fill(12) } }) };

let db: Db, h: ReturnType<typeof createApp>, photo: Buffer;
const make = (env: Record<string, string> = {}, over = {}) => createApp({ db, config: readConfig(env), redesigner, brain, vision, ...over });
before(async () => {
  db = await openDb(undefined, null);
  h = make();
  photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#a08060" } }).jpeg().withExif({ IFD3: { GPSLatitude: "51/1 30/1 0/1" } }).toBuffer();
});
after(() => db.close());

const api = async (path: string, o: { method?: string; token?: string; json?: unknown; form?: FormData; app?: typeof h; headers?: Record<string, string> } = {}) => {
  const r = await (o.app ?? h).app.request(path, { method: o.method ?? (o.json || o.form ? "POST" : "GET"), headers: { ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.json ? { "content-type": "application/json" } : {}), ...o.headers }, body: o.form ?? (o.json ? JSON.stringify(o.json) : undefined) });
  return { status: r.status, res: r, body: (r.headers.get("content-type") ?? "").includes("json") ? ((await r.json()) as any) : null };
};
const guest = async (consent = true) => { const t = (await api("/api/auth/guest", { method: "POST" })).body.token as string; if (consent) await api("/api/me/consent", { method: "POST", token: t }); return t; };
const upload = (token: string, bytes: Buffer = photo, room = "bedroom") => { const form = new FormData(); form.set("photo", new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }), "x.jpg"); form.set("room", room); return api("/api/projects", { form, token }); };
let n = 0;
const ask = (token: string, id: string, extra = {}) => api(`/api/projects/${id}/versions`, { token, json: { style: "cozy", requestId: `request-${n++}`, ...extra } });

test("a photo becomes a room, then a redesign, with depth for both", async () => {
  const t = await guest();
  const up = await upload(t);
  assert.equal(up.status, 201);
  const id = up.body.project.id;
  await h.studio.settled();
  let p = (await api(`/api/projects/${id}`, { token: t })).body.project;
  assert.equal(p.status, "ready");
  assert.ok(p.depth);
  assert.equal(p.analysis.palette.length, 1);
  // AI measurements are used, but clamped to sane values.
  assert.deepEqual([p.scene.width, p.scene.depth, p.scene.height, p.scene.windowWall], [3.1, 9, 2.5, "right"]);
  assert.equal((await ask(t, id, { instructions: "Gold taps" })).status, 202);
  await h.studio.settled();
  p = (await api(`/api/projects/${id}`, { token: t })).body.project;
  const v = p.versions[0];
  assert.equal(v.status, "done");
  assert.ok(v.depth && v.thumb);
  assert.match(seen.at(-1)!.prompt, /Gold taps/);
  assert.match(seen.at(-1)!.prompt, /window on the right wall/);
  const img = await h.app.request(v.image), m = await sharp(Buffer.from(await img.arrayBuffer())).metadata();
  assert.deepEqual([m.width, m.height], [p.width, p.height], "the after lines up with the before");
  // Editing a version starts from that version.
  await ask(t, id, { fromVersionId: v.id, instructions: "Blue chair" });
  await h.studio.settled();
  assert.match(seen.at(-1)!.prompt, /Edit this photo.*Blue chair/);
  assert.equal((await api("/api/projects", { token: t })).body.projects[0].versionCount, 2);
});

test("uploads are checked by content and lose their location data", async () => {
  const t = await guest();
  assert.equal((await upload(t, Buffer.from("<svg onload=alert(1)>"))).status, 415);
  assert.equal((await upload(t, Buffer.from("not a photo"))).status, 415);
  assert.equal((await upload(t, await sharp({ create: { width: 100, height: 100, channels: 3, background: "#fff" } }).png().toBuffer())).status, 422);
  assert.equal((await upload(t, photo, "castle")).status, 400);
  assert.ok((await sharp(photo).metadata()).exif, "the test photo has EXIF");
  const p = (await upload(t)).body.project;
  const stored = Buffer.from(await (await h.app.request(p.image)).arrayBuffer());
  assert.equal((await sharp(stored).metadata()).exif, undefined);
  await h.studio.settled();
});

test("nothing is sent to an AI service before the person agrees", async () => {
  const t = await guest(false), r = await upload(t);
  assert.equal(r.status, 403);
  assert.equal(r.body.code, "consent");
});

test("people can only reach their own rooms", async () => {
  const a = await guest(), b = await guest(), id = (await upload(a)).body.project.id;
  await ask(a, id); await h.studio.settled();
  const v = (await api(`/api/projects/${id}`, { token: a })).body.project.versions[0].id;
  for (const [path, o] of [[`/api/projects/${id}`, {}], [`/api/projects/${id}`, { method: "DELETE" }], [`/api/projects/${id}`, { method: "PATCH", json: { name: "x" } }], [`/api/projects/${id}/scene`, { method: "PUT", json: { patch: {} } }], [`/api/projects/${id}/assistant`, { json: { text: "hi" } }], [`/api/versions/${v}`, { method: "DELETE" }], [`/api/versions/${v}/share`, { method: "PUT", json: { on: true } }]] as [string, object][])
    assert.equal((await api(path, { ...o, token: b })).status, 404, path);
  assert.equal((await ask(b, id)).status, 404);
  assert.equal((await api(`/api/projects/${id}`)).status, 401);
});

test("the daily limit holds, failures are free and repeats are ignored", async () => {
  const t = await guest(), id = (await upload(t)).body.project.id;
  failNext = new UserError(503, "Busy.");
  await ask(t, id); await h.studio.settled();
  assert.equal((await api(`/api/projects/${id}`, { token: t })).body.project.versions[0].error, "Busy.");
  assert.equal((await api("/api/me", { token: t })).body.user.usage.designsUsed, 0);
  await Promise.all([1, 2, 3].map(() => ask(t, id, { requestId: "same-request" })));
  await h.studio.settled();
  assert.equal((await api("/api/me", { token: t })).body.user.usage.designsUsed, 1);
  for (let i = 0; i < 4; i++) { assert.equal((await ask(t, id)).status, 202); await h.studio.settled(); }
  const last = (await api(`/api/projects/${id}`, { token: t })).body.project.versions.at(-1).id;
  assert.equal((await api(`/api/versions/${last}`, { method: "DELETE", token: t })).status, 200);
  const over = await ask(t, id);
  assert.equal(over.status, 402, "deleting a version does not refund it");
  assert.equal(over.body.code, "daily_limit");
});

test("the whole service stops at its own daily cap", async () => {
  const capped = make({ GLOBAL_DAILY_DESIGNS: "0" }), t = await guest(), id = (await upload(t)).body.project.id;
  await h.studio.settled();
  const r = await api(`/api/projects/${id}/versions`, { app: capped, token: t, json: { style: "cozy", requestId: "cap-request" } });
  assert.deepEqual([r.status, r.body.code], [503, "provider_quota"]);
});

test("the assistant offers only valid changes", async () => {
  const t = await guest(), id = (await upload(t)).body.project.id;
  await h.studio.settled();
  const m = (await api(`/api/projects/${id}/assistant`, { token: t, json: { text: "Make it a gaming room" } })).body.messages;
  assert.deepEqual(m.map((x: any) => x.role), ["user", "assistant"]);
  assert.equal(m[1].proposal.style, "gaming");
  const s = (await api(`/api/projects/${id}/scene`, { method: "PUT", token: t, json: { patch: m[1].proposal.scene } })).body.scene;
  assert.deepEqual([s.wallColor, s.add, s.width], ["#222222", ["led"], 9]);
  reply = { reply: "I help with rooms.", redesign: { wanted: false, instructions: "", style: "" }, scene: null };
  assert.equal((await api(`/api/projects/${id}/assistant`, { token: t, json: { text: "Tell me a joke" } })).body.messages.at(-1).proposal, null);
});

test("a guest keeps their rooms when they sign up, and merges when they sign in", async () => {
  const g = await guest(); await upload(g);
  const up = await api("/api/auth/signup", { token: g, json: { email: "A@Example.com", password: "longenough1" } });
  assert.equal(up.body.user.email, "a@example.com");
  assert.equal((await api("/api/projects", { token: up.body.token })).body.projects.length, 1);
  assert.equal((await api("/api/me", { token: g })).status, 401, "the old guest session is closed");
  const g2 = await guest(); await upload(g2);
  assert.equal((await api("/api/auth/login", { token: g2, json: { email: "a@example.com", password: "wrong-pass" } })).status, 401);
  assert.equal((await api("/api/projects", { token: g2 })).body.projects.length, 1, "a failed sign-in changes nothing");
  const inn = await api("/api/auth/login", { token: g2, json: { email: "a@example.com", password: "longenough1" } });
  assert.equal((await api("/api/projects", { token: inn.body.token })).body.projects.length, 2);
  assert.equal((await api("/api/auth/signup", { json: { email: "a@example.com", password: "longenough1" } })).status, 409);
  assert.equal((await api("/api/auth/signup", { json: { email: "b@example.com", password: "short" } })).status, 400);
  await h.studio.settled();
  await api("/api/me", { method: "DELETE", token: inn.body.token });
  assert.equal((await db.q("select count(*)::int n from users where email='a@example.com'"))[0]!.n, 0);
});

test("deleting a room deletes its photos", async () => {
  const t = await guest(), p = (await upload(t)).body.project;
  await ask(t, p.id); await h.studio.settled();
  const v = (await api(`/api/projects/${p.id}`, { token: t })).body.project.versions[0];
  await api(`/api/projects/${p.id}`, { method: "DELETE", token: t });
  for (const u of [p.image, p.thumb, v.image, v.depth]) assert.equal((await h.app.request(u)).status, 404);
});

test("changes to the 3D room are kept only by SAVE, exactly as they were", async () => {
  const t = await guest(), id = (await upload(t)).body.project.id; await h.studio.settled();
  const get = async () => (await api(`/api/projects/${id}`, { token: t })).body.project, first = await get();
  assert.equal(first.saved, false); assert.ok(first.design.items.length > 3); assert.deepEqual(first.design, first.built);
  const bed = first.design.items.find((i: any) => /bed/.test(i.model)), mine = { ...first.design, time: "evening", view: { x: 0, y: 1.5, z: 1, yaw: 0.2, pitch: 0, fov: 60 }, items: first.design.items.map((i: any) => (i.id === bed.id ? { ...i, model: "iron-bed", tint: "#223344" } : i)) };
  const put = (json: unknown, token = t) => api(`/api/projects/${id}/design`, { method: "PUT", token, json }), cover = (await sharp({ create: { width: 96, height: 72, channels: 3, background: "#456" } }).jpeg().toBuffer()).toString("base64");
  assert.equal((await put({ design: { ...mine, items: [{ id: "a", model: "throne", x: 0, y: 0, z: 0, rot: 0 }] } })).status, 400);
  assert.equal((await put({ design: mine, cover: "<script>" })).status, 400);
  assert.equal((await put({ design: mine, options: Array(4).fill({ name: "x", design: mine }) })).status, 400);
  assert.equal((await get()).saved, false, "a refused save changes nothing");
  assert.equal((await put({ design: mine, options: [{ name: "Option A", design: first.design }], cover })).status, 200);
  const p = await get(), b = p.design.items.find((i: any) => i.id === bed.id);
  assert.deepEqual([p.saved, b.model, b.tint, p.design.time, p.design.view.yaw, p.options[0].name], [true, "iron-bed", "#223344", "evening", 0.2, "Option A"]);
  assert.deepEqual(p.built, first.built, "the room from the photo is still there to go back to");
  assert.equal((await h.app.request(p.cover)).status, 200); assert.equal((await api("/api/projects", { token: t })).body.projects[0].cover, p.cover);
  await put({ design: mine, cover }); assert.equal((await h.app.request(p.cover)).status, 404, "the old cover is gone");
  // Someone else can't save here, and nobody can hang a stranger's photo on their wall.
  const other = await guest(), theirs = (await upload(other)).body.project;
  assert.equal((await put({ design: mine }, other)).status, 404);
  assert.equal((await put({ design: { ...mine, items: [{ id: "p", model: "photo-frame", x: 0, y: 1.4, z: -9, rot: 0, img: theirs.image }] } })).status, 400);
  assert.equal((await put({ design: { ...mine, items: [{ id: "p", model: "photo-frame", x: 0, y: 1.4, z: -9, rot: 0, img: p.image }] } })).status, 200);
});

test("the lens angle is read from the photo or sent along, within reason", async () => {
  assert.equal(focal35(undefined), null);
  const t = await guest(), send = async (focal: string) => { const f = new FormData(); f.set("photo", new Blob([new Uint8Array(photo)]), "x.jpg"); f.set("room", "bedroom"); f.set("focal", focal); const r = await api("/api/projects", { form: f, token: t }); return (await db.q("select focal from projects where id=$1", [r.body.project.id]))[0]!.focal; };
  assert.equal(await send("26"), 26); assert.equal(await send("9999"), null); assert.equal(await send("abc"), null); await h.studio.settled();
});

test("furniture files are served to the 3D view and nothing else is", async () => {
  const a = make({}, { assets: new URL("../assets", import.meta.url).pathname }), g = await a.app.request("/3d/models/iron-bed.glb");
  assert.deepEqual([g.status, g.headers.get("content-type"), g.headers.get("access-control-allow-origin")], [200, "model/gltf-binary", "*"]);
  assert.equal((await a.app.request("/3d/models/nope.glb")).status, 404); assert.equal((await a.app.request("/3d/..%2f..%2fpackage.json")).status, 404);
});

test("share links work until they are switched off", async () => {
  const t = await guest(), id = (await upload(t)).body.project.id;
  await ask(t, id); await h.studio.settled();
  const v = (await api(`/api/projects/${id}`, { token: t })).body.project.versions[0].id;
  const { share } = (await api(`/api/versions/${v}/share`, { method: "PUT", token: t, json: { on: true } })).body;
  const page = await h.app.request(share);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Cozy bedroom, before and after/);
  await api(`/api/versions/${v}/share`, { method: "PUT", token: t, json: { on: false } });
  assert.equal((await h.app.request(share)).status, 404);
});

test("with billing on, paid styles need a paid plan and the webhook grants it", async () => {
  const paid = make({ BILLING_ENABLED: "true", REVENUECAT_WEBHOOK_SECRET: "hook-secret" }), t = await guest(), id = (await upload(t)).body.project.id;
  await h.studio.settled();
  const go = (requestId: string) => api(`/api/projects/${id}/versions`, { app: paid, token: t, json: { style: "gaming", requestId } });
  assert.equal((await go("locked-1")).body.code, "style_locked");
  const uid = (await api("/api/me", { token: t })).body.user.id;
  const hook = (secret: string, type = "INITIAL_PURCHASE", eid = "e1") => api("/api/billing/revenuecat", { app: paid, headers: { authorization: `Bearer ${secret}` }, json: { event: { id: eid, type, app_user_id: uid, entitlement_ids: ["pro"], expiration_at_ms: Date.now() + 1e6 } } });
  assert.equal((await hook("wrong")).status, 401);
  assert.equal((await hook("hook-secret")).status, 200);
  assert.equal((await go("unlocked-1")).status, 202);
  await paid.studio.settled();
  await hook("hook-secret", "EXPIRATION", "e2");
  assert.equal((await go("locked-2")).status, 402);
  assert.equal((await api("/api/billing/revenuecat", { json: { event: {} } })).status, 404, "off by default");
});

test("without AI keys the app says so instead of pretending", async () => {
  const off = make({}, { redesigner: null, brain: null }), t = await guest(false);
  const c = (await api("/api/config", { app: off })).body;
  assert.deepEqual([c.redesign.available, c.assistant.available, c.notices], [false, false, []]);
  const form = new FormData(); form.set("photo", new Blob([new Uint8Array(photo)])); form.set("room", "living");
  const up = await api("/api/projects", { app: off, form, token: t });
  assert.equal(up.status, 201, "rooms can still be saved and seen in 3D");
  await off.studio.settled();
  assert.equal((await api(`/api/projects/${up.body.project.id}/versions`, { app: off, token: t, json: { style: "cozy", requestId: "no-ai-1" } })).body.code, "ai_off");
});

test("unfinished work resumes after a restart", async () => {
  const t = await guest(), id = (await upload(t)).body.project.id;
  await h.studio.settled();
  await db.q("insert into versions(id,project_id,user_id,request_id,style,status) select 'stuck',$1,user_id,'stuck','cozy','working' from projects where id=$1", [id]);
  const again = make(); await again.studio.resume(); await again.studio.settled();
  assert.equal((await db.q("select status from versions where id='stuck'"))[0]!.status, "done");
});
