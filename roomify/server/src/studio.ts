import sharp from "sharp";
import { defaultSpec, FLOORS, patchSpec, ROOM_TYPES, roomById, STYLE_IDS, styleById, type RoomSpec, type RoomTypeId, type StyleId } from "../../shared/catalog.ts";
import { furnish, readDesign, type RoomDesign } from "../../shared/design.ts";
import type { Brain } from "./ai/brain.ts";
import { buildPrompt, type Redesigner } from "./ai/redesign.ts";
import { newId, type Db, type Row } from "./db.ts";
import { matchShape, palette, readUpload, thumb, UserError, type Pic } from "./images.ts";
import { allows, effectivePlan, PLANS } from "./plans.ts";
import { rebuild, type Rebuilt } from "./reconstruct.ts";
import { depthPicture, type Vision } from "./vision.ts";

const TODAY = "date_trunc('day', now() at time zone 'utc') at time zone 'utc'";
type Job = { priority: number; at: number; run: () => Promise<void> };

/** Rooms, versions and the background work behind them. */
export class Studio {
  private jobs: Job[] = [];
  private active = 0;
  private idle: (() => void)[] = [];
  constructor(private db: Db, private ai: { redesigner: Redesigner | null; brain: Brain | null; vision: Vision }, private opts: { globalDaily: number; billing: boolean }) {}

  // ---- job queue ----
  private push(run: () => Promise<void>, priority = 0) { this.jobs.push({ run, priority, at: Date.now() }); this.pump(); }
  private pump() {
    while (this.active < 2 && this.jobs.length) {
      this.jobs.sort((a, b) => b.priority - a.priority || a.at - b.at);
      const j = this.jobs.shift()!;
      this.active++;
      void j.run().catch((e) => console.error("job failed:", e)).finally(() => { this.active--; this.pump(); if (!this.active && !this.jobs.length) this.idle.splice(0).forEach((f) => f()); });
    }
  }
  /** Resolves when nothing is queued or running. */
  settled() { return !this.active && !this.jobs.length ? Promise.resolve() : new Promise<void>((r) => this.idle.push(r)); }
  /** Picks unfinished work back up after a restart (free hosts sleep and restart often). */
  async resume() {
    await this.db.q("update versions set status='failed', error='This one took too long. Try again.' where status in ('queued','working') and created_at < now() - interval '1 hour'");
    for (const v of await this.db.q("select id from versions where status in ('queued','working') order by created_at")) this.push(() => this.generate(v.id));
    for (const p of await this.db.q("select id from projects where status='preparing'")) this.push(() => this.prepare(p.id), 5);
  }

  // ---- images ----
  private async save(db: Db, userId: string, p: Pic) { const id = newId(18); await db.q("insert into images(id,user_id,mime,bytes,width,height) values($1,$2,$3,$4,$5,$6)", [id, userId, p.mime, p.bytes, p.width, p.height]); return id; }
  async image(id: string) { return (await this.db.q("select mime,bytes from images where id=$1", [id]))[0] ?? null; }
  private async bytes(id: string) { const r = await this.image(id); if (!r) throw new Error("image missing"); return Buffer.from(r.bytes); }
  private async depthOf(userId: string, jpeg: Buffer) {
    if (!this.ai.vision.available) return null;
    try { return await this.save(this.db, userId, await depthPicture(await this.ai.vision.depth(jpeg))); } catch (e) { console.error("depth:", (e as Error).message); return null; }
  }

  // ---- projects ----
  async create(user: Row, file: Buffer, room: RoomTypeId, focal?: number) {
    const plan = PLANS[effectivePlan(user)];
    const n = (await this.db.q("select count(*)::int n from projects where user_id=$1", [user.id]))[0]!.n;
    if (n >= plan.projects) throw new UserError(402, `Your plan keeps up to ${plan.projects} rooms. Delete one to add another.`, "project_limit");
    const pic = await readUpload(file);
    const small = await thumb(pic.bytes);
    const id = newId();
    const base = roomById(room)!.name;
    await this.db.tx(async (t) => {
      const same = (await t.q("select count(*)::int n from projects where user_id=$1 and room=$2", [user.id, room]))[0]!.n;
      await t.q("insert into projects(id,user_id,name,room,image_id,thumb_id,scene,focal) values($1,$2,$3,$4,$5,$6,$7,$8)", [id, user.id, same ? `${base} ${same + 1}` : base, room, await this.save(t, user.id, pic), await this.save(t, user.id, small), JSON.stringify(defaultSpec(room, "contemporary")), pic.focal ?? focal ?? null]);
    });
    this.push(() => this.prepare(id), 5);
    return this.project(user.id, id);
  }

  private async prepare(id: string) {
    const p = (await this.db.q("select * from projects where id=$1", [id]))[0];
    if (!p) return;
    const photo = await this.bytes(p.image_id);
    const [seen, colours, ai] = await Promise.all([
      this.read(photo, p), palette(photo),
      this.ai.brain ? this.ai.brain.analyze(photo).catch((e) => { console.error("analysis:", (e as Error).message); return null; }) : null,
    ]);
    const depth = seen.depth ? await this.save(this.db, p.user_id, seen.depth) : null;
    await this.db.tx(async (t) => {
      // Read again: a redesign may have changed the style while the photo was being measured.
      const now = (await t.q("select scene from projects where id=$1 for update", [id]))[0];
      if (!now) { await this.dropImages(t, [depth]); return; }
      let built: RoomDesign;
      if (seen.room) {
        built = seen.room.design;
        for (const c of seen.crops) { const it = built.items.find((i) => i.id === c.item); if (it) it.img = `/i/${await this.save(t, p.user_id, c.pic)}`; }
      } else {
        const s: RoomSpec = ai?.is_room ? patchSpec(now.scene, { width: ai.width_m, depth: ai.depth_m, height: ai.height_m, windowWall: ai.window_wall }) : now.scene;
        const L = s.windowWall === "back" ? s.width : s.depth;
        built = furnish(p.room, s.style, [s.width, s.depth, s.height], [{ wall: s.windowWall, x: 0, y: 0.35, w: Math.min(2.4, L * 0.52), h: s.height - 0.7 }]);
      }
      const scene = patchSpec(now.scene, { width: built.width, depth: built.depth, height: built.height, windowWall: built.windows[0]?.wall === "front" ? undefined : built.windows[0]?.wall });
      await t.q("update projects set status='ready', depth_id=$2, analysis=$3, scene=$4, built=$5 where id=$1", [id, depth, JSON.stringify({ palette: colours, ai, rebuilt: !!seen.room, found: seen.room?.found ?? 0 }), JSON.stringify(scene), JSON.stringify(built)]);
    });
  }
  /** Measures the photo and rebuilds the room from it. Anything that fails here only costs realism, never the room. */
  private async read(photo: Buffer, p: Row): Promise<{ depth: Pic | null; room: Rebuilt | null; crops: { item: string; pic: Pic }[] }> {
    const none = { depth: null, room: null, crops: [] };
    if (!this.ai.vision.available) return none;
    try {
      if (!this.ai.vision.full) return { ...none, depth: await depthPicture(await this.ai.vision.depth(photo)) };
      const sight = await this.ai.vision.look(photo), depth = await depthPicture(sight.depth);
      const small = await sharp(photo).removeAlpha().toColourspace("srgb").resize(640, 640, { fit: "inside", withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
      const room = rebuild({ w: small.info.width, h: small.info.height, rgb: new Uint8Array(small.data) }, sight, p.room, p.scene.style, p.focal ?? undefined), m = await sharp(photo).metadata(), crops: { item: string; pic: Pic }[] = [];
      for (const c of (room?.crops ?? []).slice(0, 6)) {
        const [x0, y0, x1, y1] = [c.x0 * m.width!, c.y0 * m.height!, c.x1 * m.width!, c.y1 * m.height!].map(Math.round) as [number, number, number, number], left = Math.max(0, x0), top = Math.max(0, y0), width = Math.min(m.width!, x1) - left, height = Math.min(m.height!, y1) - top;
        if (width > 23 && height > 23) crops.push({ item: c.item, pic: await thumb(await sharp(photo).extract({ left, top, width, height }).toBuffer()) });
      }
      return { depth, room, crops };
    } catch (e) { console.error("reading the photo:", (e as Error).message); return none; }
  }

  private view(p: Row) {
    return { id: p.id, name: p.name, room: p.room, status: p.status, image: `/i/${p.image_id}`, thumb: `/i/${p.thumb_id}`, depth: p.depth_id ? `/i/${p.depth_id}` : null, width: p.width, height: p.height, analysis: p.analysis, scene: p.scene, cover: p.cover_id ? `/i/${p.cover_id}` : null, saved: !!p.design, createdAt: p.created_at, updatedAt: p.updated_at };
  }
  private versionView(v: Row) {
    return { id: v.id, parentId: v.parent_id, style: v.style, instructions: v.instructions, quality: v.quality, status: v.status, error: v.error, eta: v.eta, image: v.image_id ? `/i/${v.image_id}` : null, thumb: v.thumb_id ? `/i/${v.thumb_id}` : null, depth: v.depth_id ? `/i/${v.depth_id}` : null, share: v.share_token ? `/s/${v.share_token}` : null, createdAt: v.created_at };
  }
  async list(userId: string) {
    const ps = await this.db.q(`select p.*, i.width, i.height, l.thumb_id as latest, (select count(*)::int from versions v where v.project_id=p.id and v.status='done') as done,
      exists(select 1 from versions v where v.project_id=p.id and v.status in ('queued','working')) as busy
      from projects p join images i on i.id=p.image_id left join lateral (select thumb_id from versions v where v.project_id=p.id and v.status='done' order by v.created_at desc limit 1) l on true
      where p.user_id=$1 order by p.updated_at desc`, [userId]);
    return ps.map((p) => ({ ...this.view(p), latest: p.latest ? `/i/${p.latest}` : null, versionCount: p.done, busy: p.busy }));
  }
  private async own(userId: string, id: string) {
    const p = (await this.db.q("select p.*, i.width, i.height from projects p join images i on i.id=p.image_id where p.id=$1 and p.user_id=$2", [id, userId]))[0];
    if (!p) throw new UserError(404, "We can't find that room. It may have been deleted.", "not_found");
    return p;
  }
  private async ownVersion(userId: string, id: string) {
    const v = (await this.db.q("select * from versions where id=$1 and user_id=$2", [id, userId]))[0];
    if (!v) throw new UserError(404, "We can't find that version. It may have been deleted.", "not_found");
    return v;
  }
  async project(userId: string, id: string) {
    const p = await this.own(userId, id);
    const [vs, ms] = await Promise.all([this.db.q("select * from versions where project_id=$1 order by created_at", [id]), this.db.q("select * from (select * from messages where project_id=$1 order by created_at desc limit 60) m order by created_at", [id])]);
    return { ...this.view(p), design: p.design ?? p.built ?? null, built: p.built, options: p.options ?? [], versions: vs.map((v) => this.versionView(v)), messages: ms.map((m) => ({ id: m.id, role: m.role, body: m.body, proposal: m.proposal })) };
  }
  async rename(userId: string, id: string, name: string) { await this.own(userId, id); await this.db.q("update projects set name=$2, updated_at=now() where id=$1", [id, name]); return this.project(userId, id); }
  async scene(userId: string, id: string, patch: Record<string, unknown>, replace: boolean) {
    await this.own(userId, id);
    return this.db.tx(async (t) => {
      const p = (await t.q("select room,scene from projects where id=$1 for update", [id]))[0]!;
      const from: RoomSpec = replace ? { ...defaultSpec(p.room, p.scene.style), width: p.scene.width, depth: p.scene.depth, height: p.scene.height, windowWall: p.scene.windowWall, time: p.scene.time } : p.scene;
      const next = patchSpec(from, patch);
      await t.q("update projects set scene=$2, updated_at=now() where id=$1", [id, JSON.stringify(next)]);
      return next;
    });
  }
  /** SAVE: the only place where changes to the 3D room are kept. */
  async saveDesign(userId: string, id: string, i: { design: unknown; options: { name: string; design: unknown }[]; cover?: string }) {
    const p = await this.own(userId, id), read = (d: unknown) => { const r = readDesign(d, ROOM_TYPES.map((x) => x.id), STYLE_IDS, FLOORS); if (!r) throw new UserError(400, "That room couldn't be read, so it wasn't saved. Undo the last change and try again.", "invalid"); return r; };
    const design = read(i.design), options = i.options.map((o) => ({ name: o.name, design: read(o.design) })), imgs = [...new Set([design, ...options.map((o) => o.design)].flatMap((d) => d.items.flatMap((x) => (x.img ? [x.img.slice(3)] : []))))];
    if (imgs.length && (await this.db.q("select id from images where user_id=$1 and id = any($2::text[])", [userId, imgs])).length !== imgs.length) throw new UserError(400, "A picture in this room isn't yours to use.", "invalid");
    let cover: Pic | null = null; if (i.cover) { try { cover = await thumb(Buffer.from(i.cover, "base64")); } catch { /* the room matters, its picture doesn't */ } }
    await this.db.tx(async (t) => {
      const c = cover && (await this.save(t, userId, cover));
      await t.q("update projects set design=$2, options=$3, cover_id=coalesce($4,cover_id), scene=$5, updated_at=now() where id=$1", [id, JSON.stringify(design), JSON.stringify(options), c, JSON.stringify(patchSpec(p.scene, { style: design.style, width: design.width, depth: design.depth, height: design.height, time: design.time }))]);
      if (c) await this.dropImages(t, [p.cover_id]);
    });
    return this.project(userId, id);
  }
  private async dropImages(t: Db, ids: (string | null)[]) { const real = ids.filter(Boolean); if (real.length) await t.q("delete from images where id = any($1::text[])", [real]); }
  async remove(userId: string, id: string) {
    const p = await this.own(userId, id);
    await this.db.tx(async (t) => {
      const vs = await t.q("select image_id,thumb_id,depth_id from versions where project_id=$1", [id]);
      await t.q("delete from projects where id=$1", [id]);
      const pictures = ((p.built?.items ?? []) as { img?: string }[]).flatMap((i) => (i.img ? [i.img.slice(3)] : []));
      await this.dropImages(t, [p.image_id, p.thumb_id, p.depth_id, p.cover_id, ...pictures, ...vs.flatMap((v) => [v.image_id, v.thumb_id, v.depth_id])]);
    });
  }
  async removeVersion(userId: string, id: string) {
    const v = await this.ownVersion(userId, id);
    if (v.status === "working" || v.status === "queued") throw new UserError(409, "This version is still being made. Wait for it to finish, then delete it.");
    // A deleted version still counts towards today's limit, because the redesign was used.
    await this.db.tx(async (t) => { await t.q("update versions set status='deleted', image_id=null, thumb_id=null, depth_id=null, share_token=null where id=$1", [id]); await this.dropImages(t, [v.image_id, v.thumb_id, v.depth_id]); });
    return v.project_id as string;
  }

  // ---- redesigns ----
  async usage(user: Row) {
    const plan = PLANS[effectivePlan(user)];
    const r = (await this.db.q(`select (select count(*)::int from versions where user_id=$1 and status<>'failed' and created_at >= ${TODAY}) d, (select count(*)::int from messages m join projects p on p.id=m.project_id where p.user_id=$1 and m.role='user' and m.created_at >= ${TODAY}) m`, [user.id]))[0]!;
    return { designsUsed: r.d as number, designsLimit: plan.dailyDesigns, messagesUsed: r.m as number, messagesLimit: plan.dailyMessages };
  }
  async redesign(user: Row, projectId: string, i: { style: StyleId; instructions: string; fromVersionId?: string; quality: "standard" | "high"; requestId: string }) {
    if (!this.ai.redesigner) throw new UserError(503, "AI redesign isn't switched on yet. The 3D rooms work without it.", "ai_off");
    const tier = effectivePlan(user), plan = PLANS[tier];
    if (this.opts.billing && !allows(tier, styleById(i.style)!.tier)) throw new UserError(402, `${styleById(i.style)!.name} is a Pro style.`, "style_locked");
    if (i.quality === "high" && this.opts.billing && !plan.highQuality) throw new UserError(402, "Higher resolution is part of Pro.", "quality_locked");
    const p = await this.own(user.id, projectId);
    if (i.fromVersionId) { const v = await this.ownVersion(user.id, i.fromVersionId); if (v.project_id !== projectId || v.status !== "done") throw new UserError(409, "That version isn't ready to edit yet."); }
    const id = newId();
    const created = await this.db.tx(async (t) => {
      await t.q("select id from users where id=$1 for update", [user.id]); // one at a time, so the limit can't be raced
      const dup = (await t.q("select id from versions where project_id=$1 and request_id=$2", [projectId, i.requestId]))[0];
      if (dup) return false;
      const c = (await t.q(`select count(*) filter (where user_id=$1 and status<>'failed')::int mine, count(*) filter (where user_id=$1 and status in ('queued','working'))::int open, count(*) filter (where status<>'failed')::int total from versions where created_at >= ${TODAY}`, [user.id]))[0]!;
      if (c.open >= 3) throw new UserError(429, "Three redesigns are already on the way. Wait for one to finish.", "too_many_open");
      if (c.mine >= plan.dailyDesigns) throw new UserError(402, `You've used today's ${plan.dailyDesigns} redesigns. They reset at midnight UTC.`, "daily_limit");
      if (c.total >= this.opts.globalDaily) throw new UserError(503, "Today's free redesigns have all been used. They reset at midnight UTC.", "provider_quota");
      await t.q("insert into versions(id,project_id,user_id,parent_id,request_id,style,instructions,quality) values($1,$2,$3,$4,$5,$6,$7,$8)", [id, projectId, user.id, i.fromVersionId ?? null, i.requestId, i.style, i.instructions, i.quality]);
      const now = (await t.q("select scene from projects where id=$1 for update", [projectId]))[0]!;
      await t.q("update projects set updated_at=now(), scene=$2 where id=$1", [projectId, JSON.stringify(patchSpec(now.scene, { style: i.style }))]);
      return true;
    });
    if (created) this.push(() => this.generate(id), plan.priority);
    return this.project(user.id, projectId);
  }

  private async generate(id: string) {
    const v = (await this.db.q("update versions set status='working' where id=$1 and status in ('queued','working') returning *", [id]))[0];
    if (!v) return;
    try {
      const p = (await this.db.q("select p.*, i.width, i.height from projects p join images i on i.id=p.image_id where p.id=$1", [v.project_id]))[0]!;
      const parent = v.parent_id ? (await this.db.q("select image_id from versions where id=$1", [v.parent_id]))[0] : null;
      const photo = await this.bytes(parent?.image_id ?? p.image_id);
      const { prompt, negative } = buildPrompt({ room: p.room, style: v.style, instructions: v.instructions, keep: p.analysis?.ai?.keep, refining: !!parent?.image_id });
      const raw = await this.ai.redesigner!.run({ photo, width: p.width, height: p.height, prompt, negative, highQuality: v.quality === "high", onEta: (s) => void this.db.q("update versions set eta=$2 where id=$1", [id, Math.round(s)]).catch(() => {}) });
      const long = Math.min(1600, v.quality === "high" ? 1440 : 1200), k = Math.min(1, long / Math.max(p.width, p.height));
      const pic = await matchShape(raw, Math.round(p.width * k), Math.round(p.height * k));
      const small = await thumb(pic.bytes);
      const depth = await this.depthOf(v.user_id, pic.bytes);
      await this.db.tx(async (t) => {
        if (!(await t.q("select 1 from versions where id=$1 for update", [id]))[0]) { await this.dropImages(t, [depth]); return; } // room deleted meanwhile
        const a = await this.save(t, v.user_id, pic), b = await this.save(t, v.user_id, small);
        await t.q("update versions set status='done', image_id=$2, thumb_id=$3, depth_id=$4, provider=$5, eta=null, finished_at=now() where id=$1", [id, a, b, depth, this.ai.redesigner!.id]);
        await t.q("update projects set updated_at=now() where id=$1", [v.project_id]);
      });
    } catch (e) {
      const msg = e instanceof UserError ? e.message : "Something went wrong while making this version. Try again.";
      if (!(e instanceof UserError)) console.error("redesign:", e);
      await this.db.q("update versions set status='failed', error=$2, eta=null, finished_at=now() where id=$1", [id, msg]);
    }
  }

  // ---- assistant ----
  async chat(user: Row, projectId: string, text: string) {
    if (!this.ai.brain) throw new UserError(503, "The design assistant isn't switched on yet.", "ai_off");
    const u = await this.usage(user);
    if (u.messagesUsed >= u.messagesLimit) throw new UserError(402, `You've used today's ${u.messagesLimit} assistant messages. They reset at midnight UTC.`, "daily_limit");
    const p = await this.own(user.id, projectId);
    const history = (await this.db.q("select role, body from (select * from messages where project_id=$1 order by created_at desc limit 10) m order by created_at", [projectId])) as { role: string; body: string }[];
    const last = (await this.db.q("select style,image_id from versions where project_id=$1 and status='done' order by created_at desc limit 1", [projectId]))[0];
    const r = await this.ai.brain.chat({ room: roomById(p.room)!.name, style: styleById(last?.style ?? p.scene.style)!.name, summary: p.analysis?.ai?.summary ?? "", spec: p.scene, history, text, photo: await this.bytes(last?.image_id ?? p.image_id) });
    const style = styleById(r.redesign.style)?.id ?? last?.style ?? p.scene.style;
    // Only a validated, changed scene is offered.
    const next = r.scene ? patchSpec(p.scene, r.scene) : p.scene;
    const scene = JSON.stringify(next) !== JSON.stringify(p.scene) ? r.scene : null;
    const proposal = r.redesign.wanted ? { style, instructions: r.redesign.instructions || text.slice(0, 500), scene } : null;
    await this.db.tx(async (t) => {
      await t.q("insert into messages(id,project_id,role,body,created_at) values($1,$2,'user',$3, clock_timestamp())", [newId(), projectId, text]);
      await t.q("insert into messages(id,project_id,role,body,proposal,created_at) values($1,$2,'assistant',$3,$4, clock_timestamp() + interval '1 millisecond')", [newId(), projectId, r.reply, proposal ? JSON.stringify(proposal) : null]);
    });
    return (await this.project(user.id, projectId)).messages;
  }

  // ---- sharing ----
  async share(userId: string, versionId: string, on: boolean) {
    const v = await this.ownVersion(userId, versionId);
    if (v.status !== "done") throw new UserError(409, "This version isn't ready to share yet.");
    if (!on) { await this.db.q("update versions set share_token=null where id=$1", [versionId]); return null; }
    const r = (await this.db.q("update versions set share_token=coalesce(share_token,$2) where id=$1 returning share_token", [versionId, newId(12)]))[0]!;
    return `/s/${r.share_token}`;
  }
  async shared(token: string) {
    return (await this.db.q("select v.image_id after, p.image_id before, v.style, p.room, i.width, i.height from versions v join projects p on p.id=v.project_id join images i on i.id=p.image_id where v.share_token=$1 and v.status='done'", [token]))[0] ?? null;
  }
}
