import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { isLamp, modelById, mount, moveItem, sameItem, sizeOf, wallOf, facing, type Item, type RoomDesign, type View, type Wall } from "../../shared/design";
import { Baker, VH, VW, type BakeScene, type Emitter, type Hit } from "./bake";
import { flat, Kit, type Part } from "./kit";
import { bindBaker, lit, U } from "./light";
import { buildPhoto } from "./photo";
import { buildShell, WALLS, type Shell } from "./shell";

export type Mode = "inside" | "overview";
type Send = (m: Record<string, unknown>) => void;
interface Piece { item: Item; parts: Part[]; group: THREE.Group; shade: THREE.Group; dots: THREE.Group; slots: [number, number][]; fresh: { value: number }; wall?: Wall; emitter?: Emitter; albedo: THREE.Color; mats: THREE.Material[] }
const EYE = 1.52, FRESH_ROUNDS = 6, clamp = THREE.MathUtils.clamp;

const POST = /* glsl */ `
precision highp float; in vec2 v; out vec4 o; uniform sampler2D tC, tB, tM; uniform vec2 px; uniform float uExp, uBloom, uFlat, uSel, uSeed;
vec3 curve(vec3 x){ // Hable-style shoulder on luminance-preserving mix: bright windows roll off, mid tones keep contrast
  x *= uExp; mat3 A = mat3(0.59719,0.07600,0.02840, 0.35458,0.90834,0.13383, 0.04823,0.01566,0.83777), B = mat3(1.60475,-0.10208,-0.00327, -0.53108,1.10813,-0.07276, -0.07367,-0.00605,1.07602);
  vec3 a = A * x; a = (a * (a + 0.0245786) - 0.000090537) / (a * (0.983729 * a + 0.4329510) + 0.238081); a = clamp(B * a, 0.0, 1.0);
  return a; }
void main(){
  vec3 c = max(texture(tC, v).rgb, 0.0);
  if (uFlat < 0.5) { c = mix(c, max(texture(tB, v).rgb, 0.0), uBloom); c = curve(c); vec2 q = v - 0.5; c *= 1.0 - dot(q, q) * 0.22; }
  c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  if (uSel > 0.5) { float m = texture(tM, v).r, e = 0.0; for (int i = 0; i < 12; i++) { float a = float(i) * 0.5236; e = max(e, texture(tM, v + vec2(cos(a), sin(a)) * px * 2.6).r); } c = mix(c, vec3(0.839, 0.949, 0.294), clamp(e - m, 0.0, 1.0)); }
  float n = fract(sin(dot(gl_FragCoord.xy + uSeed, vec2(12.9898, 78.233))) * 43758.5453); o = vec4(c + (n - 0.5) / 255.0, 1.0);
}`;
const pass = (f: string, u: Record<string, THREE.IUniform>) => new FullScreenQuad(new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: u, depthTest: false, depthWrite: false, vertexShader: "out vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: f }));
const half = (w: number, h: number, o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, ...o });

export class Engine {
  private r: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private casters = new THREE.Scene();
  private sheets = new THREE.Scene();
  private dots = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(66, 1, 0.06, 90);
  private ctl: OrbitControls;
  private baker: Baker;
  private kit: Kit | null = null;
  private base = "";
  private design: RoomDesign | null = null;
  private shell: Shell | null = null;
  private shellKey = "";
  private shellRoot = new THREE.Group();
  private walls = new Map<Wall, THREE.Group>();
  private caps = new THREE.Group();
  private ceiling: THREE.Object3D | null = null;
  private outside = new THREE.Group();
  private pieces = new Map<string, Piece>();
  private slots: { at: number; n: number; free: boolean }[] = [{ at: 0, n: VW * VH, free: true }];
  private shellSlots: [number, number][] = [];
  private sun = new THREE.DirectionalLight("#fff1dc", 0);
  private pm: THREE.PMREMGenerator;
  private env: THREE.WebGLRenderTarget | null = null;
  private main = half(4, 4, { samples: 4 });
  private accum = [half(4, 4, { depthBuffer: false }), half(4, 4, { depthBuffer: false })];
  private bloom = [1, 2, 3, 4].map(() => half(4, 4, { depthBuffer: false }));
  private mirror = half(4, 4, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private mask = new THREE.WebGLRenderTarget(4, 4, { samples: 4 });
  private mcam = new THREE.PerspectiveCamera();
  private uPost = { tC: { value: null as THREE.Texture | null }, tB: { value: null as THREE.Texture | null }, tM: { value: null as THREE.Texture | null }, px: { value: new THREE.Vector2() }, uExp: { value: 1 }, uBloom: { value: 0.035 }, uFlat: { value: 0 }, uSel: { value: 0 }, uSeed: { value: 0 } };
  private post = pass(POST, this.uPost);
  private uAcc = { a: { value: null as THREE.Texture | null }, b: { value: null as THREE.Texture | null }, k: { value: 1 } };
  private acc = pass("precision highp float; in vec2 v; out vec4 o; uniform sampler2D a, b; uniform float k; void main(){ o = mix(texture(a, v), min(texture(b, v), vec4(60.0)), k); }", this.uAcc);
  private uBlur = { t: { value: null as THREE.Texture | null }, p: { value: new THREE.Vector2() } };
  private blur = pass("precision highp float; in vec2 v; out vec4 o; uniform sampler2D t; uniform vec2 p; void main(){ vec3 c = vec3(0.0); for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) c += min(texture(t, v + vec2(float(i), float(j)) * p).rgb, vec3(24.0)) * (i == 0 ? 2.0 : 1.0) * (j == 0 ? 2.0 : 1.0); o = vec4(c / 16.0, 1.0); }", this.uBlur);
  private probe = half(32, 32, { depthBuffer: false });
  private white = new THREE.MeshBasicMaterial({ color: "#ffffff", side: THREE.DoubleSide });
  private mode: Mode = "inside";
  private yaw = 0; private pitch = 0; private zoom = 66;
  private walk: THREE.Vector3 | null = null;
  private tween: { from: THREE.Vector3; to: THREE.Vector3; tf: THREE.Vector3; tt: THREE.Vector3; t: number } | null = null;
  private keys = new Set<string>();
  private selected: string | null = null;
  private knob: HTMLButtonElement;
  private locked = false;
  private auto = false;
  private t0 = 0;
  private last = 0;
  private dirty = true;
  private stillN = 0;
  private goal = 0;
  private exposure = 1; private expGoal = 1; private expNew = true;
  private tick = 0; private rest = 0; private heavy = 0; private slow = 0; private scale: number; private maxScale: number;
  private photo: ReturnType<typeof buildPhoto> | null = null;
  private job = 0;
  private settleAt = 0;
  private drag: { id: string; plane: THREE.Plane; off: THREE.Vector3; moved: boolean } | null = null;
  /** No graphics chip, so everything is drawn by the processor. Settle for rougher light. */
  private cpu = false;
  private small = Math.min(screen.width, screen.height) < 600;
  private reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  private painted = 0;

  constructor(private canvas: HTMLCanvasElement, private send: Send, private opts: { still?: boolean } = {}) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: !!opts.still, powerPreference: "high-performance" });
    const gl = this.r.getContext(), ext = gl.getExtension("WEBGL_debug_renderer_info"); this.cpu = !opts.still && /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
    this.maxScale = this.scale = Math.min(devicePixelRatio || 1, 2);
    this.r.toneMapping = THREE.NoToneMapping; this.r.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap; this.r.shadowMap.autoUpdate = false; this.r.info.autoReset = true;
    this.baker = new Baker(this.r, this.cpu ? 256 : this.small ? 640 : 1024); bindBaker(this.baker);
    this.pm = new THREE.PMREMGenerator(this.r);
    const gray = new THREE.Scene(); gray.background = new THREE.Color(0.3, 0.3, 0.3); this.env = this.pm.fromScene(gray); this.scene.environment = this.env.texture;
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.012; this.sun.shadow.radius = 2.2;
    this.scene.add(this.sun, this.sun.target, this.shellRoot, this.outside); this.shellRoot.add(this.caps);
    for (const s of [this.casters, this.sheets, this.dots]) s.matrixWorldAutoUpdate = true;
    this.knob = document.createElement("button"); this.knob.type = "button"; this.knob.ariaLabel = "Drag to rotate";
    this.knob.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#14211c" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 6.2"/><path d="M20.5 5.5V11H15"/></svg>';
    this.knob.style.cssText = "position:absolute;left:0;top:0;width:46px;height:46px;margin:-23px 0 0 -23px;border:0;border-radius:50%;background:#d6f24b;display:none;place-items:center;touch-action:none;cursor:ew-resize;box-shadow:0 4px 14px rgba(20,33,28,.35)"; canvas.parentElement!.appendChild(this.knob);
    this.input(); this.ctl = new OrbitControls(this.cam, canvas); Object.assign(this.ctl, { enableDamping: true, dampingFactor: 0.08, enablePan: false, enabled: false }); this.ctl.addEventListener("change", () => this.touch()); this.ctl.addEventListener("start", () => { this.auto = false; this.tween = null; });
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.send({ type: "error", message: "The 3D view ran out of memory. Close other apps and reopen it." }); });
    this.resize(); requestAnimationFrame(this.loop);
  }
  /** The picture on screen is out of date. */
  private touch() { this.dirty = true; this.stillN = 0; }

  // ---- content ----
  async setDesign(d: RoomDesign, base: string, home = false) {
    const job = ++this.job, first = !this.design;
    if (this.photo) this.dropPhoto();
    if (!this.kit || base !== this.base) { this.base = base; this.kit = new Kit(base, Math.min(8, this.r.capabilities.getMaxAnisotropy())); }
    const kit = this.kit, key = JSON.stringify([d.width, d.depth, d.height, d.wall, d.accent, d.floor, d.windows, d.curtains, d.time, d.style]), ids = [...new Set(d.items.map((i) => i.model))];
    let n = 0, lost = 0; const models = new Map<string, Part[]>();
    const [shell, sky] = await Promise.all([key === this.shellKey ? null : buildShell(d, kit, ["modern-luxury", "contemporary", "gaming", "industrial", "luxury-hotel"].includes(d.style)), kit.texture(d.time === "day" ? "day" : "night", true), ...ids.map(async (m) => { try { models.set(m, await kit.model(m)); } catch { lost++; } n++; if (job === this.job) this.send({ type: "loading", p: n / ids.length }); })]);
    if (job !== this.job) return; // a newer design arrived while this one loaded
    const prev = this.design; this.design = d;
    if (shell) { this.applyShell(shell, d, sky); this.shellKey = key; }
    let changed = !!shell;
    for (const [id] of this.pieces) if (!d.items.some((i) => i.id === id)) { this.drop(id); changed = true; }
    for (const i of d.items) {
      const p = this.pieces.get(i.id), parts = models.get(i.model); if (!parts) continue;
      if (p && p.item.model === i.model && p.item.img === i.img) { if (!sameItem(p.item, i) || (shell && p.wall)) { p.item = i; this.place(p); this.paint(p); changed = true; } }
      else { if (p) this.drop(i.id); this.add(i, parts); changed = true; }
    }
    if (first || home || !prev) { this.spot = null; this.goHome(true); }
    if (changed) { this.relight(first || !prev || home || prev.time !== d.time || prev.width !== d.width); }
    if (this.selected && !this.pieces.has(this.selected)) this.select(null);
    this.touch(); this.send({ type: "room", missing: lost, items: [...this.pieces.values()].map((p) => p.item.model) });
  }

  private take(n: number) { const s = this.slots.find((x) => x.free && x.n >= n); if (!s) return -1; if (s.n > n) this.slots.splice(this.slots.indexOf(s) + 1, 0, { at: s.at + n, n: s.n - n, free: true }); s.n = n; s.free = false; return s.at; }
  private give(at: number) { const i = this.slots.findIndex((s) => s.at === at); if (i < 0) return; this.slots[i]!.free = true; for (const k of [i, i - 1]) { const a = this.slots[k], b = this.slots[k + 1]; if (a?.free && b?.free) { a.n += b.n; this.slots.splice(k + 1, 1); } } }
  private pointsFor(geo: THREE.BufferGeometry, at: number) { const g = new THREE.BufferGeometry(); g.setAttribute("position", geo.getAttribute("position")); g.setAttribute("normal", geo.getAttribute("normal")); const m = this.baker.pointBase(); m.uniforms.uBase!.value = at; const p = new THREE.Points(g, m); p.frustumCulled = false; return p; }

  private applyShell(s: Shell, d: RoomDesign, view: THREE.Texture) {
    for (const [a] of this.shellSlots) this.give(a); this.shellSlots = [];
    this.shellRoot.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    this.shellRoot.clear(); this.walls.clear(); this.caps = new THREE.Group(); this.shellRoot.add(this.caps); this.ceiling = null;
    for (const sc of [this.casters, this.sheets, this.dots]) { const old = sc.getObjectByName("shell"); if (old) sc.remove(old); const g = new THREE.Group(); g.name = "shell"; sc.add(g); }
    const cast = this.casters.getObjectByName("shell")!, sheet = this.sheets.getObjectByName("shell")!, dots = this.dots.getObjectByName("shell")!;
    for (const w of WALLS) { const g = new THREE.Group(); this.walls.set(w, g); this.shellRoot.add(g); }
    for (const f of s.faces) { const m = new THREE.Mesh(f.geo, lit(f.mat.clone(), { shell: true, floor: f.name === "floor" && s.gloss > 0 })); m.name = `__${f.name}`; m.receiveShadow = true; (f.wall ? this.walls.get(f.wall)! : this.shellRoot).add(m); if (f.name === "ceiling") this.ceiling = m; }
    for (const g of s.sheets) { const m = new THREE.Mesh(g, this.baker.shellMat); m.frustumCulled = false; sheet.add(m); }
    for (const g of s.solids) { cast.add(new THREE.Mesh(g)); }
    for (const b of s.bits) { const n = b.geo.getAttribute("position").count, at = this.take(n); if (at < 0) continue; this.shellSlots.push([at, n]); const m = new THREE.Mesh(b.geo, lit(b.mat.clone(), { base: { value: at } })); m.receiveShadow = true; m.castShadow = !!b.cast; if (b.mat.name === "glass") m.renderOrder = 5; this.walls.get(b.wall!)!.add(m); dots.add(this.pointsFor(b.geo, at)); if (b.cast) cast.add(new THREE.Mesh(b.geo)); }
    for (const c of s.caps) { const m = new THREE.Mesh(c.geo, new THREE.MeshBasicMaterial({ color: "#cfcfca" })); m.userData.wall = c.wall; this.caps.add(m); }
    for (const g of s.solids) { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, shadowSide: THREE.DoubleSide })); m.castShadow = true; this.shellRoot.add(m); }
    this.shell = s; this.sky(d, view);
  }

  /** Sun, sky and the view through the window. */
  private sky(d: RoomDesign, t: THREE.Texture) {
    const day = d.time === "day", w = this.shell!.windows[0], R = Math.hypot(d.width, d.depth);
    this.outside.clear(); U.uBoxMin.value.set(-d.width / 2, 0, -d.depth / 2); U.uBoxMax.value.set(d.width / 2, d.height, d.depth / 2); U.uProbe.value.set(0, Math.min(1.35, d.height / 2), 0);
    const n = w?.normal ?? new THREE.Vector3(1, 0, 0), dir = n.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), n.x > 0.5 ? -0.62 : 0.62); dir.y = -0.62; dir.normalize();
    this.sun.position.copy(dir).multiplyScalar(-R * 1.6).add(new THREE.Vector3(0, d.height / 2, 0)); this.sun.target.position.set(0, d.height / 2, 0);
    this.sun.intensity = day && w ? 21 : 0; this.sun.visible = this.sun.intensity > 0; this.sun.color.set("#ffe9cd");
    const c = this.sun.shadow.camera, q = R * 0.62; Object.assign(c, { left: -q, right: q, top: q, bottom: -q, near: 0.1, far: R * 3.4 }); c.updateProjectionMatrix(); this.sun.updateMatrixWorld(); this.sun.target.updateMatrixWorld(); this.r.shadowMap.needsUpdate = true;
    const tx = t.clone(); tx.repeat.set(-1, 1); tx.needsUpdate = true;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, 11, 48, 1, true), new THREE.MeshBasicMaterial({ map: tx, side: THREE.BackSide, color: new THREE.Color(1, 1, 1).multiplyScalar(day ? 9 : 0.16) })); m.position.y = 2.6; m.name = "view"; this.outside.add(m);
  }

  private add(i: Item, parts: Part[]) {
    const kind = modelById(i.model)!.kind, group = new THREE.Group(), shade = new THREE.Group(), dots = new THREE.Group(), fresh = { value: 1 };
    const p: Piece = { item: i, parts, group, shade, dots, slots: [], fresh, albedo: new THREE.Color(modelById(i.model)!.color), mats: [] };
    const glow = { value: new THREE.Vector4() }, glowColor = { value: new THREE.Color() }, tint = { value: new THREE.Vector4(0, 0, 0, -1) }, avg = { value: 0.5 };
    group.userData = { id: i.id, glow, glowColor, tint, avg };
    for (const a of parts) {
      let at = this.take(a.verts); if (at < 0) { this.send({ type: "full" }); at = 0; } else p.slots.push([at, a.verts]);
      const mat = a.mat.clone(); mat.name = a.mat.name; p.mats.push(mat);
      const m = new THREE.Mesh(a.geo, lit(mat, { base: { value: at }, fresh, glow, glowColor, tint: mat.name === "cloth" || mat.vertexColors ? undefined : tint, avg })); m.castShadow = kind !== "rug" && kind !== "led"; m.receiveShadow = true; group.add(m);
      if (kind !== "rug") shade.add(new THREE.Mesh(a.geo)); if (p.slots.length) dots.add(this.pointsFor(a.geo, at));
      if (mat.name === "picture" && i.img) void this.kit!.texture(new URL(i.img, this.base).href, true).then((t) => { mat.map = t; mat.needsUpdate = true; this.touch(); }).catch(() => {});
    }
    this.pieces.set(i.id, p); this.casters.add(shade); this.dots.add(dots); this.place(p); this.paint(p);
  }
  private drop(id: string) { const p = this.pieces.get(id); if (!p) return; p.slots.forEach(([a]) => this.give(a)); p.group.removeFromParent(); this.casters.remove(p.shade); this.dots.remove(p.dots); p.mats.forEach((m) => m.dispose()); this.pieces.delete(id); }

  private place(p: Piece) {
    const i = p.item, kind = modelById(i.model)!.kind, w = mount(kind) === "wall" ? wallOf(i) : undefined, d = this.design;
    // Pictures hang in front of wood slats, not between them.
    const out = w && (d?.accent?.wall === w ? d.accent.finish : d?.wall.finish) === "slats" ? 0.034 : 0;
    for (const g of [p.group, p.shade, p.dots]) { g.position.set(i.x + out * Math.sin(i.rot), i.y, i.z + out * Math.cos(i.rot)); g.rotation.set(0, i.rot, 0); g.scale.fromArray(i.scale ?? [1, 1, 1]); g.updateMatrixWorld(true); }
    p.wall = w; (p.wall ? this.walls.get(p.wall)! : this.scene).add(p.group);
    if (isLamp(kind)) this.lamp(p, kind);
    this.r.shadowMap.needsUpdate = true;
  }
  /** Finds the shade and puts a warm bulb in it. */
  private lamp(p: Piece, kind: string) {
    const [, h] = sizeOf(p.item), y0 = p.item.y, day = this.design!.time === "day", [lo, hi] = kind === "table-lamp" ? [0.52, 1] : kind === "floor-lamp" ? [0.74, 1.02] : kind === "pendant" ? [-1.02, -0.62] : [-1, 1];
    const c = new THREE.Vector3(), v = new THREE.Vector3(); let n = 0;
    for (const a of p.parts) { const q = a.geo.getAttribute("position"), s = Math.max(1, Math.floor(q.count / 900)); for (let k = 0; k < q.count; k += s) { v.fromBufferAttribute(q, k).applyMatrix4(p.group.matrixWorld); const t = (v.y - y0) / h; if (t >= lo! && t <= hi!) { c.add(v); n++; } } }
    if (n) c.divideScalar(n); else c.set(p.item.x, y0 + h * 0.8, p.item.z);
    const color = new THREE.Color(kind === "led" ? (p.item.tint ?? "#8f6bff") : "#ffc489"), power = (kind === "table-lamp" ? 0.55 : kind === "floor-lamp" ? 1.0 : kind === "led" ? 0.35   : 1.1) * (day ? 0.55 : 1.1);
    if (kind === "led") c.addScaledVector(new THREE.Vector3(Math.sin(p.item.rot), 0, Math.cos(p.item.rot)), 0.08);
    p.emitter = { pos: c, color: color.clone().multiplyScalar(power), owner: p.shade };
    p.group.userData.glow.value.set(y0 + h * lo!, y0 + h * hi! + 0.01, kind === "led" ? 7 : day ? 3.4 : 1.7, kind === "led" ? 1 : 0); p.group.userData.glowColor.value.copy(color);
  }
  private paint(p: Piece) {
    const kind = modelById(p.item.model)!.kind, t = p.group.userData.tint.value as THREE.Vector4;
    if (kind === "led") return;
    if (p.item.tint) { const c = new THREE.Color(p.item.tint), a = new THREE.Color(modelById(p.item.model)!.color); t.set(c.r, c.g, c.b, ["sofa", "armchair", "bed", "ottoman"].includes(kind) ? 0.1 : ["chair", "office-chair", "stool"].includes(kind) ? 0.36 : 0); p.group.userData.avg.value = Math.max(0.03, a.r * 0.2126 + a.g * 0.7152 + a.b * 0.0722); p.albedo.copy(c); } else { t.w = -1; p.albedo.set(modelById(p.item.model)!.color); }
  }

  // ---- light ----
  private relight(cut = false) {
    if (cut) { this.baker.clear(); this.expNew = true; for (const p of this.pieces.values()) p.fresh.value = 1; } else this.baker.reset();
    this.goal = this.cpu ? 16 : this.small ? 160 : 224; this.settleAt = 0; this.r.shadowMap.needsUpdate = true; this.touch();
  }
  private bakeScene(): BakeScene {
    const d = this.design!, day = d.time === "day", s = this.shell!;
    return {
      casters: this.casters, shell: this.sheets, points: this.dots, windows: s.windows, emitters: [...this.pieces.values()].flatMap((p) => (p.emitter ? [p.emitter] : [])),
      sun: this.sun.visible ? { dir: this.sun.target.position.clone().sub(this.sun.position).normalize(), color: this.sun.color.clone().multiplyScalar(this.sun.intensity) } : null,
      sky: day ? { up: new THREE.Color(11.5, 12.4, 13.4), down: new THREE.Color(5.2, 5.0, 4.0) } : { up: new THREE.Color(0.05, 0.07, 0.13), down: new THREE.Color(0.03, 0.03, 0.04) },
      radius: Math.hypot(d.width, d.depth, d.height), trace: (o, v) => this.trace(o, v),
    };
  }
  private inv = new THREE.Matrix4(); private lray = new THREE.Ray();
  /** Nearest thing a ray meets: walls and floor by arithmetic, furniture by its search tree. */
  private trace(o: THREE.Vector3, v: THREE.Vector3): (Hit & { id?: string; dist: number; face: string }) | null {
    const d = this.design!, W = d.width / 2, D = d.depth / 2; let best = Infinity, face = "";
    const t = (a: number, b: number, n: string) => { if (Math.abs(b) > 1e-6) { const k = a / b; if (k > 1e-4 && k < best) { best = k; face = n; } } };
    if (v.x > 0) t(W - o.x, v.x, "right"); else t(-W - o.x, v.x, "left"); if (v.z > 0) t(D - o.z, v.z, "front"); else t(-D - o.z, v.z, "back"); if (v.y > 0) t(d.height - o.y, v.y, "ceiling"); else t(-o.y, v.y, "floor");
    if (!face) return null;
    const N: Record<string, [number, number, number]> = { right: [-1, 0, 0], left: [1, 0, 0], front: [0, 0, -1], back: [0, 0, 1], ceiling: [0, -1, 0], floor: [0, 1, 0] };
    let hit = { dist: best, point: o.clone().addScaledVector(v, best), normal: new THREE.Vector3(...N[face]!), albedo: this.shell!.albedo[face]!, face, id: undefined as string | undefined };
    for (const p of this.pieces.values()) {
      if (!p.shade.visible) continue;
      this.inv.copy(p.group.matrixWorld).invert(); this.lray.origin.copy(o).applyMatrix4(this.inv); this.lray.direction.copy(v).transformDirection(this.inv);
      const k = new THREE.Vector3().copy(v).applyMatrix3(new THREE.Matrix3().setFromMatrix4(this.inv)).length();
      for (const a of p.parts) { const h = a.bvh.raycastFirst(this.lray, THREE.DoubleSide); if (h && h.distance / k < hit.dist) { const n = h.face!.normal.clone().transformDirection(p.group.matrixWorld); if (n.dot(v) > 0) n.negate(); hit = { dist: h.distance / k, point: o.clone().addScaledVector(v, h.distance / k), normal: n, albedo: p.albedo.clone().lerp(new THREE.Color(0.35, 0.35, 0.35), a.mat.metalness > 0.8 ? 0.5 : 0), face: "item", id: p.item.id }; } }
    }
    // Light that reaches a window leaves the room.
    if (hit.face !== "item") for (const w of this.shell!.windows) { const q = hit.point.clone().sub(w.center); if (Math.abs(q.dot(w.normal)) < 0.25 && Math.abs(q.y) < w.h / 2 && Math.abs(q.x * w.normal.z - q.z * w.normal.x) < w.w / 2) return hit.dist < best - 1e-6 ? hit : { ...hit, albedo: new THREE.Color(0, 0, 0) }; }
    return hit;
  }
  private meter() {
    this.uAcc.a.value = this.uAcc.b.value = this.baker.shell[0]!.textures[0]!; this.uAcc.k.value = 1; this.r.setRenderTarget(this.probe); this.acc.render(this.r);
    const b = new Uint16Array(32 * 32 * 4); this.r.readRenderTargetPixels(this.probe, 0, 0, 32, 32, b); this.r.setRenderTarget(null);
    const v: number[] = []; for (let i = 0; i < b.length; i += 4) v.push(THREE.DataUtils.fromHalfFloat(b[i]!) * 0.2126 + THREE.DataUtils.fromHalfFloat(b[i + 1]!) * 0.7152 + THREE.DataUtils.fromHalfFloat(b[i + 2]!) * 0.0722); v.sort((x, y) => x - y);
    const mean = v.reduce((x, y) => x + y, 0) / v.length, mid = v[Math.floor(v.length * 0.55)]!, a = this.shell!.albedo, tone = (a.back!.g + a.left!.g + a.right!.g + a.floor!.g) / 4;
    U.uAvg.value = mean; const key = this.design!.time === "day" ? 0.56 : 0.3;
    // Dark rooms stay moody: only part of the difference is made up.
    this.expGoal = key / Math.max(1e-4, ((mid * 0.6 + mean * 0.4) / Math.PI) * Math.pow(Math.max(tone, 0.08), 0.55)); if (this.expNew) { this.exposure = this.expGoal; if (this.baker.rounds >= 8) this.expNew = false; }
  }
  private reflections() {
    const hide = [this.caps, this.knob]; void hide; this.caps.visible = false; for (const g of this.walls.values()) g.visible = true; if (this.ceiling) this.ceiling.visible = true;
    const old = this.env, on = U.uMirrorOn.value; U.uMirrorOn.value = 0; this.env = this.pm.fromScene(this.scene, 0, 0.05, 60, { size: 256, position: U.uProbe.value }); this.scene.environment = this.env.texture; U.uMirrorOn.value = on; old?.dispose(); this.r.setRenderTarget(null);
  }
  private bakeSome(ms: number, max = 99) {
    const s = this.bakeScene(), t = performance.now(); let k = 0;
    do {
      this.baker.round(s, 2); k++; const n = this.baker.rounds; // After a change, the first rounds are too rough to judge brightness by.
      if ((this.baker.mix === 1 && (n === 2 || n === 8)) || n === 26 || n === 60 || n === this.goal) this.meter(); if (n === 4 || n === 24 || n === 90 || n === this.goal) this.reflections();
      if (n === 26) for (const p of this.pieces.values()) p.fresh.value = 0;
    } while (this.baker.rounds < this.goal && k < max && performance.now() - t < ms);
    U.uMix.value = this.baker.mix; this.touch(); if (this.baker.rounds >= this.goal) this.send({ type: "lit" });
  }

  // ---- cameras ----
  setMode(m: Mode, now = false) { if (this.mode === "inside" && m === "overview" && this.design && !this.photo) this.spot = this.view(); this.mode = m; this.walk = null; this.goHome(now, this.spot); }
  setAuto(on: boolean) { this.auto = on && !this.reduced; this.t0 = performance.now(); this.touch(); }
  private paused = false;
  /** Something covers the room, so there is nothing to draw. */
  setPaused(on: boolean) { this.paused = on; if (!on) this.touch(); }
  setLocked(on: boolean) { this.locked = on; if (on) this.select(null); }
  /** Where the person last stood in the room, also while looking at it from above. */
  private spot: View | null = null;
  view(): View { if (this.mode === "overview" && this.spot) return this.spot; return { x: this.cam.position.x, y: this.cam.position.y, z: this.cam.position.z, yaw: this.yaw, pitch: this.pitch, fov: this.zoom }; }
  setView(v: View) { this.mode = "inside"; this.ctl.enabled = false; this.cam.position.set(v.x, v.y, v.z); this.yaw = v.yaw; this.pitch = v.pitch; this.zoom = v.fov; this.cam.rotation.set(v.pitch, v.yaw, 0, "YXZ"); this.fov(); this.touch(); }
  private goHome(now: boolean, at?: View | null) {
    const d = this.design; if (!d) return;
    if (this.mode === "inside") { this.ctl.enabled = false; this.tween = null; this.setView(at ?? d.view ?? { x: d.width * 0.2, y: EYE, z: d.depth / 2 - 0.35, yaw: 0.24, pitch: -0.1, fov: 66 }); return; }
    this.ctl.enabled = true; Object.assign(this.ctl, { minPolarAngle: 0.12, maxPolarAngle: 1.5, minDistance: 1.5, maxDistance: Math.max(d.width, d.depth) * 3.4, rotateSpeed: 0.7 }); this.fov();
    const a = this.cam.aspect, ang = d.windows[0]?.wall === "left" ? 0.45 : -0.45, dir = new THREE.Vector3(Math.sin(ang), 0.95, Math.cos(ang)).normalize(), target = new THREE.Vector3(0, d.height * 0.28, 0), v = Math.tan((this.cam.fov * Math.PI) / 360), r = Math.hypot(d.width, d.depth) / 2;
    const to = target.clone().addScaledVector(dir, Math.max(r / (v * a), (r * 0.95) / v) * (a < 1 ? 0.98 : 1.08));
    if (now || this.reduced) { this.cam.position.copy(to); this.ctl.target.copy(target); this.ctl.update(); } else { const f = new THREE.Vector3(0, 0, -2).applyQuaternion(this.cam.quaternion).add(this.cam.position); this.tween = { from: this.cam.position.clone(), to, tf: f, tt: target, t: 0 }; this.ctl.target.copy(f); }
    this.touch();
  }
  private fov() {
    const a = this.cam.aspect;
    if (this.photo) return;
    // `zoom` is the angle across the longer side, so a tall phone sees as much of the room as a photo would.
    if (this.mode === "inside") { const t = Math.tan((this.zoom * Math.PI) / 360); this.cam.fov = (Math.atan(a > 1 ? t / a : Math.min(t * 1.12, 1.02)) * 360) / Math.PI; } else this.cam.fov = a < 1 ? 42 : 32;
    this.cam.updateProjectionMatrix();
  }
  private step(fwd: number, side: number) { const d = this.design!, p = this.cam.position; p.x = clamp(p.x - Math.sin(this.yaw) * fwd + Math.cos(this.yaw) * side, -d.width / 2 + 0.22, d.width / 2 - 0.22); p.z = clamp(p.z - Math.cos(this.yaw) * fwd - Math.sin(this.yaw) * side, -d.depth / 2 + 0.22, d.depth / 2 - 0.22); this.touch(); }

  // ---- touch ----
  private ray(e: { clientX: number; clientY: number }) { const b = this.canvas.getBoundingClientRect(), r = new THREE.Raycaster(); this.cam.updateMatrixWorld(); r.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1), this.cam); return r.ray; }
  /** What is under a finger. From outside, the ray first has to enter the room. */
  private pick(e: { clientX: number; clientY: number }) {
    const d = this.design; if (!d) return null; const r = this.ray(e), box = new THREE.Box3(new THREE.Vector3(-d.width / 2 + 0.001, 0.0, -d.depth / 2 + 0.001), new THREE.Vector3(d.width / 2 - 0.001, d.height, d.depth / 2 - 0.001));
    if (!box.containsPoint(r.origin)) { const p = r.intersectBox(box, new THREE.Vector3()); if (!p) return null; r.origin.copy(p).addScaledVector(r.direction, 0.001); }
    return this.trace(r.origin, r.direction);
  }
  private input() {
    const el = this.canvas, pts = new Map<number, PointerEvent>(); let sx = 0, sy = 0, lx = 0, ly = 0, moved = 0, gap0 = 0, z0 = 0, down = 0;
    const two = () => { const [a, b] = [...pts.values()]; return { g: Math.hypot(a!.clientX - b!.clientX, a!.clientY - b!.clientY), x: (a!.clientX + b!.clientX) / 2, y: (a!.clientY + b!.clientY) / 2 }; };
    el.addEventListener("pointerdown", (e) => {
      pts.set(e.pointerId, e); this.auto = false; down = performance.now(); this.send({ type: "touch" });
      if (pts.size === 2) { const t = two(); gap0 = t.g; z0 = this.zoom; lx = t.x; ly = t.y; moved = 99; this.endDrag(); return; }
      sx = lx = e.clientX; sy = ly = e.clientY; moved = 0;
      if (this.design && !this.photo && !this.locked && this.selected) { const h = this.pick(e), p = this.pieces.get(this.selected); if (p && h?.id === this.selected) { const wall = p.wall, n = wall ? new THREE.Vector3(Math.sin(facing[wall]), 0, Math.cos(facing[wall])) : new THREE.Vector3(0, 1, 0); this.drag = { id: this.selected, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, h.point), off: h.point.clone().sub(p.group.position), moved: false }; this.ctl.enabled = false; try { el.setPointerCapture(e.pointerId); } catch { /* synthetic */ } } }
    });
    addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e); moved = Math.max(moved, Math.hypot(e.clientX - sx, e.clientY - sy));
      if (!this.design || this.photo) return;
      if (this.drag) { if (moved > 5) this.dragTo(e); return; }
      if (this.mode !== "inside") return;
      if (pts.size === 2) { const t = two(); this.zoom = clamp(z0 * (gap0 / Math.max(t.g, 1)), 24, 92); this.fov(); this.step((t.y - ly) * 0.007, -(t.x - lx) * 0.007); lx = t.x; ly = t.y; return; }
      if (moved < 5) return;
      const k = this.cam.fov / el.clientHeight * (Math.PI / 180) * 1.15; this.yaw += (e.clientX - lx) * k; this.pitch = clamp(this.pitch + (e.clientY - ly) * k, -1.35, 1.35); lx = e.clientX; ly = e.clientY; this.touch();
    });
    const up = (e: PointerEvent) => { if (!pts.delete(e.pointerId)) return; const was = this.endDrag(); if (pts.size === 1) { const q = [...pts.values()][0]!; lx = sx = q.clientX; ly = sy = q.clientY; } if (!was && moved < 7 && performance.now() - down < 600 && e.type === "pointerup") this.tap(e); };
    addEventListener("pointerup", up); addEventListener("pointercancel", up);
    el.addEventListener("wheel", (e) => { if (this.mode === "inside" && this.design && !this.photo) { e.preventDefault(); this.zoom = clamp(this.zoom * Math.exp(e.deltaY * 0.0012), 24, 92); this.fov(); this.touch(); } }, { passive: false });
    const go = ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"];
    addEventListener("keydown", (e) => { const k = e.key.toLowerCase(); if (go.includes(k)) { this.keys.add(k); this.auto = false; this.touch(); e.preventDefault(); } if (k === "escape") this.select(null); if ((k === "z" && (e.metaKey || e.ctrlKey))) this.send({ type: e.shiftKey ? "redo" : "undo" }); });
    addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase())); addEventListener("blur", () => this.keys.clear());
    // rotate knob
    let k0 = 0, r0 = 0, on = false;
    this.knob.addEventListener("pointerdown", (e) => { const p = this.selected && this.pieces.get(this.selected); if (!p) return; on = true; k0 = e.clientX; r0 = p.item.rot; this.knob.setPointerCapture(e.pointerId); e.stopPropagation(); });
    this.knob.addEventListener("pointermove", (e) => { const p = this.selected && this.pieces.get(this.selected); if (!on || !p) return; let r = r0 + (e.clientX - k0) * 0.014; const s = Math.round(r / (Math.PI / 12)) * (Math.PI / 12); if (Math.abs(r - s) < 0.05) r = s; this.move(p, { rot: r }); });
    const end = () => { if (!on) return; on = false; const p = this.selected && this.pieces.get(this.selected); if (p) this.commit(p); }; this.knob.addEventListener("pointerup", end); this.knob.addEventListener("pointercancel", end);
  }
  /** Shows a move without keeping it. The stored design stays as it was until the finger lifts. */
  private move(p: Piece, c: Partial<Item>) { for (const i of moveItem(this.design!, p.item.id, c).items) { const q = this.pieces.get(i.id); if (q && !sameItem(q.item, i)) { q.item = i; this.place(q); } } this.settleAt = performance.now() + 260; this.touch(); }
  private commit(p: Piece) { const { id, x, y, z, rot } = p.item; this.design = moveItem(this.design!, id, { x, y, z, rot }); this.relight(); this.send({ type: "change", id, x, y, z, rot }); }
  private dragTo(e: PointerEvent) {
    const g = this.drag!, p = this.pieces.get(g.id); if (!p) return; g.moved = true; const kind = modelById(p.item.model)!.kind, d = this.design!;
    if (p.wall) { const h = this.ray(e).intersectPlane(g.plane, new THREE.Vector3()); if (!h) return; const t = h.sub(g.off); return this.move(p, { x: t.x, y: t.y, z: t.z }); }
    if (mount(kind) === "top") { p.shade.visible = false; const h = this.pick(e); p.shade.visible = true; if (h && h.normal.y > 0.7) this.move(p, { x: h.point.x, y: h.point.y, z: h.point.z }); return; }
    const h = this.ray(e).intersectPlane(g.plane, new THREE.Vector3()); if (!h || h.distanceTo(this.cam.position) > 30) return; let x = h.x - g.off.x, z = h.z - g.off.z, rot = p.item.rot;
    // Large pieces pull towards the wall behind them and square up to it.
    const s = sizeOf(p.item); if (mount(kind) === "floor" && !["rug", "plant", "floor-lamp"].includes(kind)) { const bx = -Math.sin(rot), bz = -Math.cos(rot), W = d.width / 2, D = d.depth / 2, gx = W - Math.abs(x + (bx * s[2]) / 2), gz = D - Math.abs(z + (bz * s[2]) / 2); if (Math.abs(bz) > 0.94 && gz < 0.14 && z * bz > 0) { rot = bz < 0 ? 0 : Math.PI; z = Math.sign(z) * (D - s[2] / 2 - 0.015); } else if (Math.abs(bx) > 0.94 && gx < 0.14 && x * bx > 0) { rot = bx < 0 ? Math.PI / 2 : -Math.PI / 2; x = Math.sign(x) * (W - s[2] / 2 - 0.015); } }
    this.move(p, { x, z, rot });
  }
  private endDrag() { const g = this.drag; if (!g) return false; this.drag = null; if (this.mode === "overview") this.ctl.enabled = true; const p = this.pieces.get(g.id); if (g.moved && p) this.commit(p); return g.moved; }
  private tap(e: PointerEvent) {
    if (!this.design || this.photo) return; const h = this.pick(e); if (!h) return this.select(null);
    const rug = h.id && modelById(this.pieces.get(h.id)!.item.model)!.kind === "rug";
    if (h.id && !this.locked && !(rug && this.mode === "inside" && this.selected === h.id)) return this.select(h.id);
    const had = this.selected; this.select(null); if (!h.id && ["back", "front", "left", "right", "floor"].includes(h.face) && !this.locked) this.send({ type: "surface", face: h.face });
    if (this.mode === "inside" && (h.face === "floor" || rug || (this.locked && h.id)) && !(had && !rug)) this.walk = h.point.clone();
    this.touch();
  }
  select(id: string | null) { if (id && !this.pieces.has(id)) id = null; this.selected = id; this.touch(); this.send({ type: "select", id }); }

  // ---- photo view ----
  async setPhoto(color: string, depth: string) {
    this.job++; const load = (u: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = () => no(new Error("image")); i.src = u; });
    const [c, d] = await Promise.all([load(color), load(depth)]); this.dropPhoto(); this.photo = buildPhoto(c, d); this.select(null); this.framePhoto(); this.send({ type: "photo" });
  }
  private dropPhoto() { if (!this.photo) return; this.photo.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); this.photo.dispose(); this.photo = null; this.ctl.enabled = false; Object.assign(this.ctl, { minAzimuthAngle: -Infinity, maxAzimuthAngle: Infinity }); if (this.design) this.setMode(this.mode, true); }
  private framePhoto() {
    const p = this.photo!, a = this.cam.aspect, whole = a * p.halfV > p.halfH * 1.5, h = whole ? p.halfV * 1.03 : Math.min(p.halfV, p.halfH / a) * 0.86;
    this.cam.fov = (Math.atan(h) * 360) / Math.PI; this.cam.updateProjectionMatrix(); this.ctl.enabled = true; this.cam.position.set(0, 0, 0.0001); this.ctl.target.set(0, 0, -p.pivot);
    Object.assign(this.ctl, { minAzimuthAngle: -0.3, maxAzimuthAngle: 0.3, minPolarAngle: Math.PI / 2 - 0.14, maxPolarAngle: Math.PI / 2 + 0.08, minDistance: p.pivot * 0.55, maxDistance: p.pivot * 1.03, rotateSpeed: 0.35 }); this.ctl.update(); this.touch();
  }

  // ---- drawing ----
  private resize() {
    const p = this.canvas.parentElement!, w = p.clientWidth, h = p.clientHeight; if (!w || !h) return; this.size(w, h, this.scale); this.cam.aspect = w / h; if (this.photo) this.framePhoto(); else { this.fov(); this.cam.updateProjectionMatrix(); } this.touch();
    if (this.painted) this.paintFrame(null, false); // resizing wipes the canvas: refill it before anyone sees it empty
  }
  private size(w: number, h: number, s: number) {
    this.r.setPixelRatio(s); this.r.setSize(w, h, false); const W = Math.max(4, Math.round(w * s)), H = Math.max(4, Math.round(h * s));
    this.main.setSize(W, H); this.accum.forEach((t) => t.setSize(W, H)); this.mask.setSize(W, H); this.bloom.forEach((t, i) => t.setSize(Math.max(2, W >> (i + 1)), Math.max(2, H >> (i + 1)))); this.mirror.setSize(Math.max(4, W >> 1), Math.max(4, H >> 1)); this.uPost.px.value.set(1 / w, 1 / h); U.uLod.value = Math.log2(Math.max(W, H)) - 2;
  }
  private reflect() {
    const c = this.cam, m = this.mcam; m.position.set(c.position.x, -c.position.y, c.position.z); const f = new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion), u = new THREE.Vector3(0, 1, 0).applyQuaternion(c.quaternion); f.y *= -1; u.y *= -1; m.up.copy(u); m.lookAt(m.position.clone().add(f)); m.projectionMatrix.copy(c.projectionMatrix); m.updateMatrixWorld();
    U.uMirrorMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    // clip everything under the floor
    const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.002).applyMatrix4(m.matrixWorldInverse), cp = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), P = m.projectionMatrix, q = new THREE.Vector4((Math.sign(cp.x) + P.elements[8]!) / P.elements[0]!, (Math.sign(cp.y) + P.elements[9]!) / P.elements[5]!, -1, (1 + P.elements[10]!) / P.elements[14]!); cp.multiplyScalar(2 / cp.dot(q)); P.elements[2] = cp.x; P.elements[6] = cp.y; P.elements[10] = cp.z + 1; P.elements[14] = cp.w; m.projectionMatrixInverse.copy(P).invert();
    const fl = this.shellRoot.getObjectByName("__floor")!, rugs = [...this.pieces.values()].filter((p) => modelById(p.item.model)!.kind === "rug"); fl.visible = false; rugs.forEach((p) => (p.group.visible = false)); this.r.setRenderTarget(this.mirror); this.r.clear(); this.r.render(this.scene, m); fl.visible = true; rugs.forEach((p) => (p.group.visible = true));
  }
  private paintFrame(to: THREE.WebGLRenderTarget | null, jitter: boolean) {
    const r = this.r, W = this.main.width, H = this.main.height;
    if (this.photo) { const s = new THREE.Scene(); s.add(this.photo.group); s.background = new THREE.Color("#14211c"); r.setRenderTarget(this.main); r.clear(); r.render(s, this.cam); this.uPost.uFlat.value = 1; this.uPost.uSel.value = 0; this.uPost.tC.value = this.main.texture; r.setRenderTarget(to); this.post.render(r); return; }
    if (!this.design) return;
    const over = this.mode === "overview", c = this.cam.position, d = this.design;
    for (const w of WALLS) { const n = new THREE.Vector3(Math.sin(facing[w]), 0, Math.cos(facing[w])), hide = over && n.x * (c.x - (w === "left" ? -d.width / 2 : w === "right" ? d.width / 2 : 0)) + n.z * (c.z - (w === "back" ? -d.depth / 2 : w === "front" ? d.depth / 2 : 0)) < 0; this.walls.get(w)!.visible = !hide; for (const m of this.caps.children) if (m.userData.wall === w) m.visible = !hide; }
    this.caps.visible = over; if (this.ceiling) this.ceiling.visible = !(over && c.y > d.height); for (const p of this.pieces.values()) if (modelById(p.item.model)!.kind === "pendant") p.group.visible = !(over && c.y > d.height && this.selected !== p.item.id);
    const v = this.outside.getObjectByName("view"); if (v) v.visible = !over; this.scene.background = over ? this.bg() : null; r.setClearColor(0, 1);
    if (jitter && this.stillN) { const h = (i: number, b: number) => { let f = 1, q = 0; while (i > 0) { f /= b; q += f * (i % b); i = Math.floor(i / b); } return q - 0.5; }; this.cam.setViewOffset(W, H, h(this.stillN, 2), h(this.stillN, 3), W, H); U.uJit.value.set(h(this.stillN, 5), h(this.stillN, 7)); } else { this.cam.clearViewOffset(); U.uJit.value.set(0, 0); }
    this.cam.updateMatrixWorld();
    const mir = this.shell!.gloss > 0 && !(over); U.uMirrorOn.value = 0; if (mir) { this.reflect(); U.uMirror.value = this.mirror.texture; U.uMirrorOn.value = 1; }
    r.setRenderTarget(this.main); r.clear(); r.render(this.scene, this.cam);
    // average jittered frames while nothing moves
    const [a, b] = this.accum as [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]; this.uAcc.a.value = a.texture; this.uAcc.b.value = this.main.texture; this.uAcc.k.value = 1 / (this.stillN + 1); r.setRenderTarget(b); this.acc.render(r); this.accum.reverse();
    let src = b.texture, sw = W, sh = H; for (const t of this.bloom) { this.uBlur.t.value = src; this.uBlur.p.value.set(1 / sw, 1 / sh); r.setRenderTarget(t); this.blur.render(r); src = t.texture; sw = t.width; sh = t.height; }
    const sel = this.selected && this.pieces.get(this.selected);
    if (sel) { const vis = sel.group.visible, par = sel.group.parent!, s = new THREE.Scene(); s.add(sel.group); s.overrideMaterial = this.white; r.setRenderTarget(this.mask); r.setClearColor(0, 0); r.clear(); r.render(s, this.cam); par.add(sel.group); sel.group.visible = vis; }
    Object.assign(this.uPost, {}); this.uPost.uFlat.value = 0; this.uPost.uSel.value = sel ? 1 : 0; this.uPost.tM.value = this.mask.texture; this.uPost.tC.value = b.texture; this.uPost.tB.value = src; this.uPost.uExp.value = this.exposure; this.uPost.uSeed.value = this.stillN; r.setRenderTarget(to); this.post.render(r); this.cam.clearViewOffset();
    this.stillN++;
    if (sel && !this.locked && !sel.wall && !to) { const s = sizeOf(sel.item), f = new THREE.Vector3(sel.item.x, sel.item.y + (mount(modelById(sel.item.model)!.kind) === "ceiling" ? -s[1] : 0), sel.item.z), toCam = new THREE.Vector3().subVectors(c, f).setY(0).normalize(); f.addScaledVector(toCam, Math.max(s[0], s[2]) / 2 + 0.05).project(this.cam); const e = this.canvas; this.knob.style.display = f.z < 1 ? "grid" : "none"; this.knob.style.transform = `translate(${clamp(((f.x + 1) / 2) * e.clientWidth, 34, e.clientWidth - 34)}px,${clamp(((1 - f.y) / 2) * e.clientHeight + 26, 34, e.clientHeight - 34)}px)`; } else if (!to) this.knob.style.display = "none";
  }
  private bgc = new THREE.Color("#e2e5dd");
  private bg() { return new THREE.Color().copy(this.bgc).multiplyScalar(0.85 / this.exposure); }
  setBackground(c: string) { this.bgc.set(c); this.touch(); }

  /** Finishes the light and returns a clean picture without the selection outline. */
  capture(w: number, h: number, o: { rounds?: number | undefined; samples?: number | undefined; q?: number; view?: View | undefined } = {}) {
    if (this.cpu) { const k = Math.min(1, 560 / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k); o = { ...o, samples: 2, rounds: 4 }; }
    if (!this.photo && this.design) { const n = Math.min(this.goal, o.rounds ?? 60); while (this.baker.rounds < n) this.bakeSome(0, 1); }
    const p = this.canvas.parentElement!, was = { sel: this.selected, mode: this.mode, pos: this.cam.position.clone(), rot: this.cam.quaternion.clone(), yaw: this.yaw, pitch: this.pitch, zoom: this.zoom, on: this.ctl.enabled, asp: this.cam.aspect };
    this.selected = null; this.size(w, h, 1); this.cam.aspect = w / h; if (o.view) this.setView(o.view); if (this.photo) this.framePhoto(); else { this.fov(); this.cam.updateProjectionMatrix(); } this.stillN = 0;
    for (let i = 0; i < (this.photo ? 1 : (o.samples ?? 8)); i++) this.paintFrame(null, true);
    const url = this.canvas.toDataURL("image/jpeg", o.q ?? 0.92);
    this.selected = was.sel; this.mode = was.mode; this.yaw = was.yaw; this.pitch = was.pitch; this.zoom = was.zoom; this.size(p.clientWidth || 4, p.clientHeight || 4, this.scale); this.cam.aspect = was.asp;
    if (this.photo) this.framePhoto(); else { this.cam.position.copy(was.pos); this.cam.quaternion.copy(was.rot); this.ctl.enabled = was.on; this.fov(); this.cam.updateProjectionMatrix(); } this.touch(); return url;
  }

  private loop = (now: number) => {
    requestAnimationFrame(this.loop); const lag = now - this.tick; this.tick = now;
    // After a heavy frame, leave time for taps and buttons.
    if (lag > 110 && lag < 5000 && !document.hidden) { this.rest = now + Math.min(lag, 1200); if (++this.heavy > 2 && this.scale > 0.6) { this.heavy = 0; this.scale = Math.max(0.6, this.scale - 0.25); this.resize(); } }
    if (now < this.rest || this.paused) return; const gap = now - this.last, dt = Math.min(0.05, gap / 1000); this.last = now; if (this.opts.still || document.hidden) return;
    if (this.mode === "inside" && this.design && !this.photo) {
      const k = this.keys, v = dt * 2, f = (k.has("w") || k.has("arrowup") ? v : 0) - (k.has("s") || k.has("arrowdown") ? v : 0), s = (k.has("d") ? v : 0) - (k.has("a") ? v : 0); if (k.has("arrowleft")) { this.yaw += dt * 1.5; this.touch(); } if (k.has("arrowright")) { this.yaw -= dt * 1.5; this.touch(); } if (f || s) { this.walk = null; this.step(f, s); }
      if (this.walk) { const g = this.walk.clone().sub(this.cam.position).setY(0), c = this.cam.position.clone(); if (g.length() < 0.05) this.walk = null; else { this.cam.position.add(g.multiplyScalar(this.reduced ? 1 : Math.min(1, dt * 3))); this.step(0, 0); if (c.distanceTo(this.cam.position) < 0.0015) this.walk = null; } }
      let y = this.yaw; if (this.auto) { y += Math.sin((now - this.t0) / 4200) * 0.22; this.touch(); } this.cam.rotation.set(this.pitch, y, 0, "YXZ");
    } else {
      if (this.tween) { const t = this.tween; t.t = Math.min(1, t.t + dt / 0.9); const e = 1 - (1 - t.t) ** 3; this.cam.position.lerpVectors(t.from, t.to, e); this.ctl.target.lerpVectors(t.tf, t.tt, e); if (t.t === 1) this.tween = null; this.touch(); }
      if (this.auto) { const o = this.photo ? 0.0006 : 0.0015; this.ctl.autoRotate = false; const q = this.cam.position.clone().sub(this.ctl.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.cos((now - this.t0) / 3800) * o); this.cam.position.copy(this.ctl.target).add(q); this.touch(); }
      this.ctl.update();
    }
    if (Math.abs(this.exposure / this.expGoal - 1) > 0.004) { this.exposure += (this.expGoal - this.exposure) * Math.min(1, dt * 4); this.touch(); }
    if (this.settleAt && now > this.settleAt && this.design && !this.photo) { this.settleAt = 0; this.relight(); }
    const baking = !!this.design && !this.photo && this.baker.rounds < this.goal && !this.drag?.moved;
    if (baking) this.bakeSome(this.baker.rounds < FRESH_ROUNDS ? 60 : 7, this.baker.rounds < FRESH_ROUNDS ? FRESH_ROUNDS : 6);
    if (!baking && this.stillN >= 24 && !this.dirty) return;
    // Lower the resolution while a slow device is moving, restore it at rest.
    if (this.dirty && gap > 42 && gap < 400) { if (++this.slow > 14 && this.scale > 1 && this.painted > 40) { this.scale = Math.max(1, this.scale - 0.25); this.slow = 0; this.resize(); } } else this.slow = Math.max(0, this.slow - 1);
    this.dirty = false; this.painted++; this.paintFrame(null, !baking);
  };
  /** A catalogue picture of one product in soft studio light. */
  async studio(id: string, base: string, w: number, h: number) {
    if (!this.kit) { this.base = base; this.kit = new Kit(base, 8); }
    const parts = await this.kit.model(id), s = new THREE.Scene(), g = new THREE.Group(), m = modelById(id)!, wall = mount(m.kind) === "wall", [sx, sy, sz] = m.size; for (const a of parts) { const mat = a.mat.clone(); if (mat.name === "led") mat.emissive.set("#cfc0ff"); const q = new THREE.Mesh(a.geo, mat); q.castShadow = q.receiveShadow = true; g.add(q); } s.add(g);
    const env = new THREE.Scene(); env.background = new THREE.Color(0.85, 0.86, 0.88); for (const [x, y, z, a, b, k] of [[0, 4, 0, 5, 5, 3.2], [-4, 1.5, 1, 3, 4, 4], [4, 1, 3, 2, 3, 1.2]] as const) { const q = new THREE.Mesh(new THREE.PlaneGeometry(a, b), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide })); q.position.set(x, y, z); q.lookAt(0, 0, 0); env.add(q); }
    const e = this.pm.fromScene(env, 0.02); s.environment = e.texture; s.environmentIntensity = 0.5; const L = new THREE.DirectionalLight("#fff6ea", 1.35), R = Math.hypot(sx, sy, sz); L.position.set(-R, R * 1.7, R * 1.2); L.castShadow = true; L.shadow.mapSize.set(2048, 2048); L.shadow.radius = 5; L.shadow.normalBias = 0.01; Object.assign(L.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 0.01, far: R * 5 }); s.add(L);
    const mid = new THREE.Vector3(0, wall ? 0 : m.kind === "pendant" ? -sy / 2 : sy / 2, wall ? 0 : 0); L.target.position.copy(mid); s.add(L.target);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.ShadowMaterial({ opacity: 0.2 })); if (wall) back.position.z = -0.002; else back.rotation.x = -Math.PI / 2; back.receiveShadow = true; if (m.kind !== "pendant") s.add(back); s.background = new THREE.Color("#e8eae4");
    const c = new THREE.PerspectiveCamera(22, w / h, 0.05, 100), dir = m.kind === "rug" ? new THREE.Vector3(0, 1, 0.55) : wall ? new THREE.Vector3(0.22, 0.08, 1) : new THREE.Vector3(-0.62, 0.36, 1); dir.normalize(); let dist = R * 2; const box = new THREE.Box3().setFromObject(g);
    for (let k = 0; k < 8; k++) { c.position.copy(mid).addScaledVector(dir, dist); c.lookAt(mid); c.updateMatrixWorld(); let f = 0; for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) { const p = new THREE.Vector3(x, y, z).project(c); f = Math.max(f, Math.abs(p.x), Math.abs(p.y)); } dist *= f / 0.86; }
    const r = this.r; r.shadowMap.needsUpdate = true; this.size(w, h, 1); const t = half(w, h, { samples: 4 }); r.setRenderTarget(t); r.setClearColor(0, 1); r.render(s, c); Object.assign(this.uPost.tC, { value: t.texture }); this.uPost.tB.value = t.texture; this.uPost.uExp.value = 1.0; this.uPost.uFlat.value = 1; this.uPost.uSel.value = 0; r.setRenderTarget(null); this.post.render(r); t.dispose(); e.dispose(); L.dispose(); return this.canvas.toDataURL("image/webp", 0.86);
  }
  /** For tests: finish lighting right away. */
  finish(rounds = 60) { this.goal = rounds; while (this.baker.rounds < rounds) this.bakeSome(0, 1); }
  setCamera(p: number[], yaw: number, pitch: number, fov: number) { this.setView({ x: p[0]!, y: p[1]!, z: p[2]!, yaw, pitch, fov }); this.cam.rotation.set(pitch, yaw, 0, "YXZ"); }
  get maxPixelRatio() { return this.maxScale; }
}
void flat;
