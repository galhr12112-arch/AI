import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { z } from "zod";
import { ROOM_TYPES, STYLE_IDS, type RoomTypeId } from "../../shared/catalog.ts";
import type { Brain } from "./ai/brain.ts";
import type { Redesigner } from "./ai/redesign.ts";
import { Auth, Limiter } from "./auth.ts";
import type { Db, Row } from "./db.ts";
import type { Config } from "./env.ts";
import { MAX_UPLOAD, UserError } from "./images.ts";
import { effectivePlan, PLANS } from "./plans.ts";
import { sharePage } from "./sharePage.ts";
import { Studio } from "./studio.ts";
import type { Vision } from "./vision.ts";

export interface Deps { db: Db; config: Config; redesigner: Redesigner | null; brain: Brain | null; vision: Vision; webRoot?: string; assets?: string }
type Env = { Variables: { user: Row; token: string } };

const Credentials = z.object({ email: z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address.")), password: z.string().min(8, "Use at least 8 characters for your password.").max(200) });
const NewVersion = z.object({ style: z.enum(STYLE_IDS), instructions: z.string().trim().max(500, "Keep your instructions under 500 characters.").default(""), fromVersionId: z.string().max(40).optional(), quality: z.enum(["standard", "high"]).default("standard"), requestId: z.string().min(6).max(60) });

export function createApp(d: Deps) {
  const auth = new Auth(d.db), limit = new Limiter();
  const studio = new Studio(d.db, d, { globalDaily: d.config.globalDailyDesigns, billing: d.config.billingEnabled });
  const app = new Hono<Env>();
  const ip = (c: Context) => (d.config.trustProxy && c.req.header("x-forwarded-for")?.split(",")[0]?.trim()) || (c.env as any)?.incoming?.socket?.remoteAddress || "local";
  const body = async <T>(c: Context, s: z.ZodType<T>): Promise<T> => {
    const p = s.safeParse(await c.req.json().catch(() => null));
    if (!p.success) throw new UserError(400, p.error.issues[0]?.message.startsWith("Invalid") ? "Something in that request wasn't right. Try again." : p.error.issues[0]?.message ?? "Try again.", "invalid");
    return p.data;
  };

  app.onError((e, c) => {
    if (e instanceof UserError) return c.json({ error: e.message, code: e.code }, e.status);
    if ((e as { status?: number }).status === 413) return c.json({ error: "That photo is over 12 MB. Choose a smaller one.", code: "too_large" }, 413);
    console.error(c.req.method, c.req.path, e);
    return c.json({ error: "Something went wrong on our side. Try again in a moment.", code: "server" }, 500);
  });
  app.use("*", async (c, next) => { await next(); c.header("x-content-type-options", "nosniff"); c.header("referrer-policy", "strict-origin-when-cross-origin"); });
  // Bearer tokens only, no cookies, so any origin may call the API without cross-site risk.
  app.use("/api/*", cors({ origin: "*", allowHeaders: ["authorization", "content-type"], allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE"], maxAge: 86400 }));
  app.use("/api/*", async (c, next) => { await next(); c.header("cache-control", "no-store"); });
  app.use("/api/projects", bodyLimit({ maxSize: MAX_UPLOAD + 100_000, onError: () => { throw new UserError(413, "That photo is over 12 MB. Choose a smaller one.", "too_large"); } }));
  app.use("/api/*", async (c, next) => (c.req.path === "/api/projects" ? next() : bodyLimit({ maxSize: c.req.path.endsWith("/design") ? 900 * 1024 : 64 * 1024, onError: () => { throw new UserError(413, "That request is too large."); } })(c, next)));

  // ---- public ----
  const notices = [d.redesigner?.notice, d.brain?.notice].filter(Boolean) as string[];
  app.get("/api/config", (c) => c.json({
    redesign: { available: !!d.redesigner, community: d.redesigner?.id === "ai-horde" }, assistant: { available: !!d.brain }, depth: { available: d.vision.available }, rebuild: { available: d.vision.full },
    notices, billing: { enabled: d.config.billingEnabled }, plans: Object.values(PLANS).map(({ priority: _, ...p }) => p),
  }));
  app.get("/api/health", async (c) => { await d.db.q("select 1"); return c.json({ ok: true }); });
  app.get("/i/:id", async (c) => {
    const r = await studio.image(c.req.param("id"));
    if (!r) return c.text("Not found", 404);
    // Ids are 144-bit random strings, so the address itself is the permission.
    return c.body(new Uint8Array(r.bytes), 200, { "content-type": r.mime, "cache-control": "private, max-age=31536000, immutable", "access-control-allow-origin": "*", "cross-origin-resource-policy": "cross-origin" });
  });
  app.get("/s/:token", async (c) => {
    const s = await studio.shared(c.req.param("token")), nonce = randomBytes(16).toString("base64");
    c.header("content-security-policy", `default-src 'none'; img-src 'self'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`);
    return c.html(sharePage(s, d.config.publicUrl ?? new URL(c.req.url).origin, nonce), s ? 200 : 404);
  });

  // Furniture, surfaces and catalogue pictures. The 3D engine runs in a sandboxed frame, so these are open to any origin.
  if (d.assets) {
    app.use("/3d/*", async (c, next) => { await next(); c.header("access-control-allow-origin", "*"); c.header("cross-origin-resource-policy", "cross-origin"); if (c.res.ok) { c.header("cache-control", "public, max-age=604800"); if (c.req.path.endsWith(".glb")) c.header("content-type", "model/gltf-binary"); } });
    app.use("/3d/*", serveStatic({ root: d.assets, rewriteRequestPath: (p) => p.slice(3) }));
    app.get("/3d/*", (c) => c.text("Not found", 404));
  }

  // ---- accounts ----
  const bearer = (c: Context) => c.req.header("authorization")?.replace(/^Bearer /i, "");
  const account = async (u: Row) => ({ id: u.id, email: u.email, guest: !u.email, plan: effectivePlan(u), consented: !!u.consent_at, usage: await studio.usage(u) });
  const signedIn = async (c: Context, token: string) => c.json({ token, user: await account((await auth.user(token))!) });
  app.post("/api/auth/guest", async (c) => { limit.check(`guest:${ip(c)}`, 20, 3600_000); return signedIn(c, (await auth.guest()).token); });
  app.post("/api/auth/signup", async (c) => { limit.check(`auth:${ip(c)}`, 20, 900_000); const b = await body(c, Credentials); return signedIn(c, await auth.signup(await auth.user(bearer(c)), b.email, b.password)); });
  app.post("/api/auth/login", async (c) => {
    limit.check(`auth:${ip(c)}`, 20, 900_000);
    const b = await body(c, z.object({ email: z.string().trim().toLowerCase().max(254), password: z.string().max(200) }));
    limit.check(`login:${b.email}`, 10, 900_000);
    return signedIn(c, await auth.login(await auth.user(bearer(c)), b.email, b.password));
  });

  app.post("/api/billing/revenuecat", async (c) => {
    const secret = d.config.revenueCatSecret, got = Buffer.from(bearer(c) ?? c.req.header("authorization") ?? "");
    if (!d.config.billingEnabled || !secret) return c.json({ error: "Billing is off." }, 404);
    if (got.length !== Buffer.byteLength(secret) || !timingSafeEqual(got, Buffer.from(secret))) return c.json({ error: "Not allowed." }, 401);
    const { event: e } = await body(c, z.object({ event: z.object({ id: z.string(), type: z.string(), app_user_id: z.string(), entitlement_ids: z.array(z.string()).nullish(), expiration_at_ms: z.number().nullish() }) }));
    if (["INITIAL_PURCHASE", "RENEWAL", "PRODUCT_CHANGE", "UNCANCELLATION", "EXPIRATION"].includes(e.type))
      await d.db.tx(async (t) => {
        if (!(await t.q("insert into billing_events(id) values($1) on conflict do nothing returning id", [e.id]))[0]) return;
        if (e.type === "EXPIRATION") await t.q("update users set plan='free', plan_until=null where id=$1", [e.app_user_id]);
        else { const plan = e.entitlement_ids?.includes("premium") ? "premium" : e.entitlement_ids?.includes("pro") ? "pro" : null; if (plan) await t.q("update users set plan=$2, plan_until=$3 where id=$1", [e.app_user_id, plan, e.expiration_at_ms ? new Date(e.expiration_at_ms) : null]); }
      });
    return c.json({ ok: true });
  });

  app.use("/api/*", async (c, next) => {
    const token = bearer(c), user = await auth.user(token);
    if (!user) throw new UserError(401, "Your session has ended. Sign in again.", "signed_out");
    c.set("user", user); c.set("token", token!);
    await next();
  });
  app.get("/api/me", async (c) => c.json({ user: await account(c.var.user) }));
  app.post("/api/me/consent", async (c) => { await d.db.q("update users set consent_at=now() where id=$1", [c.var.user.id]); return c.json({ ok: true }); });
  app.post("/api/auth/logout", async (c) => { await auth.logout(c.var.token); return c.json({ ok: true }); });
  app.delete("/api/me", async (c) => { await d.db.q("delete from users where id=$1", [c.var.user.id]); return c.json({ ok: true }); });
  app.post("/api/waitlist", async (c) => { const b = await body(c, z.object({ plan: z.enum(["pro", "premium"]) })); await d.db.q("insert into waitlist(user_id,plan) values($1,$2) on conflict do nothing", [c.var.user.id, b.plan]); return c.json({ ok: true }); });

  // ---- rooms ----
  app.get("/api/projects", async (c) => c.json({ projects: await studio.list(c.var.user.id) }));
  app.post("/api/projects", async (c) => {
    if (notices.length && !c.var.user.consent_at) throw new UserError(403, "Agree to the photo notice first.", "consent");
    limit.check(`upload:${c.var.user.id}`, 30, 3600_000, "That's a lot of photos. Wait a little and try again.");
    const f = await c.req.formData().catch(() => null), photo = f?.get("photo"), room = String(f?.get("room") ?? "");
    if (!(photo instanceof Blob)) throw new UserError(400, "Choose a photo of your room.");
    if (!ROOM_TYPES.some((r) => r.id === room)) throw new UserError(400, "Choose what kind of room this is.");
    // Phones shrink the photo before sending it, so the lens angle comes along separately.
    const focal = Number(f?.get("focal"));
    return c.json({ project: await studio.create(c.var.user, Buffer.from(await photo.arrayBuffer()), room as RoomTypeId, focal >= 9 && focal <= 200 ? focal : undefined) }, 201);
  });
  app.get("/api/projects/:id", async (c) => c.json({ project: await studio.project(c.var.user.id, c.req.param("id")) }));
  app.patch("/api/projects/:id", async (c) => { const b = await body(c, z.object({ name: z.string().trim().min(1, "Give the room a name.").max(60, "Keep the name under 60 characters.") })); return c.json({ project: await studio.rename(c.var.user.id, c.req.param("id"), b.name) }); });
  app.delete("/api/projects/:id", async (c) => { await studio.remove(c.var.user.id, c.req.param("id")); return c.json({ ok: true }); });
  app.put("/api/projects/:id/scene", async (c) => { const b = await body(c, z.object({ patch: z.record(z.string(), z.unknown()), replace: z.boolean().default(false) })); return c.json({ scene: await studio.scene(c.var.user.id, c.req.param("id"), b.patch, b.replace) }); });
  app.put("/api/projects/:id/design", async (c) => {
    const b = await body(c, z.object({ design: z.unknown(), options: z.array(z.object({ name: z.string().max(40), design: z.unknown() })).max(3).default([]), cover: z.string().max(700_000).regex(/^[A-Za-z0-9+/=]+$/).optional() }));
    return c.json({ project: await studio.saveDesign(c.var.user.id, c.req.param("id"), b as never) });
  });
  app.post("/api/projects/:id/versions", async (c) => c.json({ project: await studio.redesign(c.var.user, c.req.param("id"), await body(c, NewVersion)) }, 202));
  app.post("/api/projects/:id/assistant", async (c) => { limit.check(`chat:${c.var.user.id}`, 12, 60_000, "One moment. Try again in a minute."); const b = await body(c, z.object({ text: z.string().trim().min(1, "Type what you'd like to change.").max(800, "Keep it under 800 characters.") })); return c.json({ messages: await studio.chat(c.var.user, c.req.param("id"), b.text) }); });
  app.delete("/api/versions/:id", async (c) => c.json({ project: await studio.project(c.var.user.id, await studio.removeVersion(c.var.user.id, c.req.param("id"))) }));
  app.put("/api/versions/:id/share", async (c) => { const b = await body(c, z.object({ on: z.boolean() })); return c.json({ share: await studio.share(c.var.user.id, c.req.param("id"), b.on) }); });
  app.all("/api/*", (c) => c.json({ error: "Not found.", code: "not_found" }, 404));

  // ---- the web app ----
  if (d.webRoot && existsSync(`${d.webRoot}/index.html`)) {
    const html = readFileSync(`${d.webRoot}/index.html`, "utf8");
    app.use("/_expo/*", async (c, next) => { await next(); if (c.res.ok) c.header("cache-control", "public, max-age=31536000, immutable"); });
    app.use("*", serveStatic({ root: d.webRoot }));
    app.get("*", (c) => (/\.\w{2,5}$/.test(c.req.path) ? c.text("Not found", 404) : c.html(html, 200, { "cache-control": "no-cache" })));
  }
  return { app, studio, auth };
}
