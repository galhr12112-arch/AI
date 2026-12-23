import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { RoomSpec } from "../../shared/catalog";
import { Materials } from "./materials";
import { buildPhoto } from "./photo";
import { buildRoom, type BuiltRoom } from "./room";

export type Mode = "orbit" | "walk";
type Spec = RoomSpec & { plain?: boolean };
type Send = (msg: Record<string, unknown>) => void;

const EYE = 1.55;

export class Viewer {
  private r: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(34, 1, 0.05, 80);
  private ctl: OrbitControls;
  private mats: Materials;
  private room: BuiltRoom | null = null;
  private spec: Spec | null = null;
  private photo: ReturnType<typeof buildPhoto> | null = null;
  private mode: Mode = "orbit";
  private dirty = true;
  private auto = false;
  private tween: { from: THREE.Vector3; to: THREE.Vector3; tf: THREE.Vector3; tt: THREE.Vector3; t: number } | null = null;
  private yaw = 0;
  private pitch = 0;
  private walkTo: THREE.Vector3 | null = null;
  private keys = new Set<string>();
  private last = 0;
  private hl: THREE.BoxHelper | null = null;
  private pinch = 0;
  private reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(private canvas: HTMLCanvasElement, private send: Send, opts: { still?: boolean } = {}) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: !!opts.still, powerPreference: "high-performance" });
    this.r.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.r.toneMapping = THREE.NeutralToneMapping;
    this.r.toneMappingExposure = 1.0;
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.r.shadowMap.autoUpdate = false;
    this.mats = new Materials(Math.min(8, this.r.capabilities.getMaxAnisotropy()));
    const pm = new THREE.PMREMGenerator(this.r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.ctl = new OrbitControls(this.cam, canvas);
    this.ctl.enableDamping = true;
    this.ctl.dampingFactor = 0.07;
    this.ctl.enablePan = false;
    this.ctl.addEventListener("change", () => (this.dirty = true));
    this.ctl.addEventListener("start", () => { this.auto = false; this.tween = null; });
    this.input();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.send({ type: "error", message: "The 3D view ran out of memory. Close other apps and reopen it." }); });
    this.resize();
    requestAnimationFrame(this.loop);
  }

  // ---- content ----
  setRoom(spec: Spec, keepCamera = false) {
    this.clear();
    this.spec = spec;
    this.room = buildRoom(spec, this.mats);
    this.scene.add(this.room.root);
    const ev = spec.time === "evening";
    this.scene.environmentIntensity = ev ? 0.12 : 0.36;
    this.r.toneMapping = THREE.NeutralToneMapping;
    this.r.shadowMap.needsUpdate = true;
    if (!keepCamera) this.setMode(this.mode, true);
    this.dirty = true;
    this.send({ type: "room", items: [...new Set(this.room.items.map((i) => i.name))] });
  }

  async setPhoto(colorUrl: string, depthUrl: string) {
    const load = (u: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = () => no(new Error("image")); i.src = u; });
    const [c, d] = await Promise.all([load(colorUrl), load(depthUrl)]);
    this.clear();
    this.photo = buildPhoto(c, d);
    this.scene.add(this.photo.group);
    this.mode = "orbit";
    this.framePhoto();
    this.send({ type: "photo" });
  }

  private framePhoto() {
    const p = this.photo!;
    const a = this.cam.aspect;
    // Fill the frame like a cover image, then allow a natural amount of movement around the subject.
    // A tall photo in a wide window would lose most of itself, so that case shows the whole picture instead.
    const whole = a * p.halfV > p.halfH * 1.5;
    const half = whole ? p.halfV * 1.03 : Math.min(p.halfV, p.halfH / a) * 0.86;
    this.cam.fov = (Math.atan(half) * 360) / Math.PI;
    this.cam.updateProjectionMatrix();
    this.ctl.enabled = true;
    this.cam.position.set(0, 0, 0.0001);
    this.ctl.target.set(0, 0, -p.pivot);
    Object.assign(this.ctl, { minAzimuthAngle: -0.3, maxAzimuthAngle: 0.3, minPolarAngle: Math.PI / 2 - 0.14, maxPolarAngle: Math.PI / 2 + 0.08, minDistance: p.pivot * 0.55, maxDistance: p.pivot * 1.03, rotateSpeed: 0.35 });
    this.ctl.update();
    this.dirty = true;
  }

  private clear() {
    this.select(null);
    if (this.room) {
      this.scene.remove(this.room.root);
      this.room.root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); if (o instanceof THREE.Light) o.dispose(); });
      this.mats.dispose();
      this.room = null;
    }
    if (this.photo) {
      this.scene.remove(this.photo.group);
      this.photo.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
      this.photo.dispose();
      this.photo = null;
    }
  }

  setMode(mode: Mode, instant = false) {
    this.mode = mode;
    if (!this.spec || !this.room) return;
    const { width: W, depth: D, height: H } = this.spec;
    this.walkTo = null;
    this.tween = null;
    if (mode === "walk") {
      this.ctl.enabled = false;
      this.cam.position.set(this.spec.windowWall === "right" ? -W * 0.18 : W * 0.18, EYE, D / 2 - 0.45);
      this.yaw = this.spec.windowWall === "right" ? -0.2 : 0.2;
      this.pitch = -0.1;
      this.dirty = true;
      this.fov();
      return;
    }
    this.ctl.enabled = true;
    Object.assign(this.ctl, { minAzimuthAngle: -Infinity, maxAzimuthAngle: Infinity, minPolarAngle: 0.25, maxPolarAngle: 1.62, minDistance: 1.2, maxDistance: Math.max(W, D) * 3.2, rotateSpeed: 0.7 });
    this.fov();
    const { pos, target } = this.home();
    if (instant || this.reduced) { this.cam.position.copy(pos); this.ctl.target.copy(target); this.ctl.update(); }
    else this.tween = { from: this.cam.position.clone(), to: pos, tf: this.ctl.target.clone(), tt: target, t: 0 };
    void H;
    this.dirty = true;
  }

  /** Finds the camera that frames the whole room, whatever the shape of the view. */
  private home() {
    const { width: W, depth: D, height: H, windowWall } = this.spec!;
    const a = this.cam.aspect;
    const ang = (windowWall === "right" ? -1 : 1) * (a < 1 ? 0.16 : 0.28);
    const dir = new THREE.Vector3(Math.sin(ang), 0.27, Math.cos(ang)).normalize();
    // Tall screens would show a tiny room, so let its near edges run off the sides a little.
    const limit = a < 1 ? 1.22 : 0.93;
    const probe = this.cam.clone();
    const target = new THREE.Vector3(0, H * 0.45, 0);
    const pos = new THREE.Vector3();
    let dist = Math.max(W, D) * 2;
    for (let k = 0; k < 14; k++) {
      pos.copy(target).addScaledVector(dir, dist);
      probe.position.copy(pos); probe.lookAt(target); probe.updateMatrixWorld();
      const b = new THREE.Box2();
      for (const x of [-1, 1]) for (const y of [0, 1]) for (const z of [-1, 1]) { const q = new THREE.Vector3((x * W) / 2, y * H, (z * D) / 2).project(probe); b.expandByPoint(new THREE.Vector2(q.x, q.y)); }
      const c = b.getCenter(new THREE.Vector2()), s = b.getSize(new THREE.Vector2());
      const v = Math.tan((probe.fov * Math.PI) / 360) * dist;
      target.addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(probe.quaternion), c.x * v * a * 0.8);
      target.y += c.y * v * 0.8;
      dist *= 1 + (Math.max(s.x / 2, s.y / 2) / limit - 1) * 0.7;
    }
    return { target, pos: target.clone().addScaledVector(dir, dist) };
  }

  private fov() {
    const a = this.cam.aspect;
    this.cam.fov = this.mode === "walk" ? (a < 1 ? 78 : 62) : a < 1 ? 40 : 32;
    this.cam.updateProjectionMatrix();
  }

  setAuto(on: boolean) { this.auto = on && !this.reduced; this.dirty = true; }
  setCamera(p: number[], t: number[], fov?: number) {
    this.cam.position.fromArray(p); this.ctl.target.fromArray(t);
    if (fov) { this.cam.fov = fov; this.cam.updateProjectionMatrix(); }
    this.ctl.minDistance = 0; this.ctl.maxDistance = 100; this.ctl.maxPolarAngle = Math.PI;
    this.ctl.update(); this.dirty = true;
  }
  setBackground(c: string) { this.scene.background = new THREE.Color(c); this.dirty = true; }

  capture(w: number, h: number, q = 0.9) {
    const s = this.r.getSize(new THREE.Vector2()), pr = this.r.getPixelRatio(), asp = this.cam.aspect;
    this.select(null);
    this.r.setPixelRatio(1);
    this.r.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    this.draw();
    const url = this.canvas.toDataURL("image/jpeg", q);
    this.r.setPixelRatio(pr); this.r.setSize(s.x, s.y, false);
    this.cam.aspect = asp; this.cam.updateProjectionMatrix();
    this.dirty = true;
    return url;
  }

  // ---- input ----
  private input() {
    const el = this.canvas;
    let sx = 0, sy = 0, lx = 0, ly = 0, moved = 0;
    const pts = new Map<number, PointerEvent>();
    const gap = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); };
    el.addEventListener("pointerdown", (e) => { pts.set(e.pointerId, e); sx = lx = e.clientX; sy = ly = e.clientY; moved = 0; if (pts.size === 2) { this.pinch = gap(); moved = 99; } this.send({ type: "touch" }); });
    addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, e);
      moved = Math.max(moved, Math.hypot(e.clientX - sx, e.clientY - sy));
      if (this.mode !== "walk" || !this.room) return;
      if (pts.size === 2) { const g = gap(); this.step((g - this.pinch) * 0.012, 0); this.pinch = g; return; }
      if (moved < 5) return;
      this.yaw += (e.clientX - lx) * 0.0045; this.pitch = Math.max(-1.1, Math.min(1.1, this.pitch + (e.clientY - ly) * 0.004));
      lx = e.clientX; ly = e.clientY; this.dirty = true;
    });
    const up = (e: PointerEvent) => { if (!pts.delete(e.pointerId)) return; if (moved < 6 && e.type === "pointerup") this.tap(e); };
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    el.addEventListener("wheel", (e) => { if (this.mode === "walk") { e.preventDefault(); this.step(-e.deltaY * 0.003, 0); } }, { passive: false });
    const wasd = ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"];
    addEventListener("keydown", (e) => { const k = e.key.toLowerCase(); if (wasd.includes(k)) { this.keys.add(k); this.dirty = true; e.preventDefault(); } });
    addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));
    addEventListener("blur", () => this.keys.clear());
  }

  private step(fwd: number, side: number) {
    const s = this.spec!, p = this.cam.position;
    p.x += -Math.sin(this.yaw) * fwd + Math.cos(this.yaw) * side;
    p.z += -Math.cos(this.yaw) * fwd - Math.sin(this.yaw) * side;
    p.x = Math.max(-s.width / 2 + 0.3, Math.min(s.width / 2 - 0.3, p.x));
    p.z = Math.max(-s.depth / 2 + 0.3, Math.min(s.depth / 2 - 0.3, p.z));
    this.dirty = true;
  }

  private tap(e: PointerEvent) {
    if (!this.room) return;
    const b = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1), this.cam);
    const visible = (o: THREE.Object3D | null): boolean => !o || (o.visible && visible(o.parent));
    const hit = ray.intersectObject(this.room.root, true).find((h) => visible(h.object) && !((h.object as THREE.Mesh).material as THREE.Material)?.transparent);
    if (!hit) return this.select(null);
    let o: THREE.Object3D | null = hit.object;
    if (o.name === "__floor" || (this.mode === "walk" && o.parent?.name === "Rug")) {
      this.select(null);
      if (this.mode === "walk") this.walkTo = hit.point.clone();
      this.dirty = true;
      return;
    }
    while (o && !this.room.items.includes(o)) o = o.parent;
    this.select(o);
  }

  private select(o: THREE.Object3D | null) {
    if (this.hl) { this.scene.remove(this.hl); this.hl.dispose(); this.hl = null; }
    if (o) {
      this.hl = new THREE.BoxHelper(o, "#d6f24b");
      (this.hl.material as THREE.LineBasicMaterial).toneMapped = false;
      this.scene.add(this.hl);
      const s = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
      this.send({ type: "select", name: o.name, size: [s.x, s.z, s.y].map((v) => Math.round(v * 100)) });
    } else this.send({ type: "select", name: null });
    this.dirty = true;
  }

  // ---- frame ----
  private resize() {
    const p = this.canvas.parentElement!, w = p.clientWidth, h = p.clientHeight;
    if (!w || !h) return;
    this.r.setSize(w, h, false);
    const was = this.cam.aspect;
    this.cam.aspect = w / h;
    if (this.photo) this.framePhoto();
    else { this.fov(); if (this.room && this.mode === "orbit" && Math.abs(was - this.cam.aspect) > 0.02) this.setMode("orbit", true); }
    this.dirty = true;
  }

  private draw() {
    if (this.room) for (const s of this.room.sided) s.group.visible = s.normal.dot(new THREE.Vector3().subVectors(this.cam.position, s.point)) > 0;
    this.r.render(this.scene, this.cam);
  }

  private loop = (now: number) => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.mode === "walk" && this.room) {
      const k = this.keys, v = dt * 2.2;
      const f = (k.has("w") || k.has("arrowup") ? v : 0) - (k.has("s") || k.has("arrowdown") ? v : 0);
      if (k.has("arrowleft")) { this.yaw += dt * 1.6; this.dirty = true; }
      if (k.has("arrowright")) { this.yaw -= dt * 1.6; this.dirty = true; }
      const sd = (k.has("d") ? v : 0) - (k.has("a") ? v : 0);
      if (f || sd) { this.walkTo = null; this.step(f, sd); }
      if (this.walkTo) {
        const d = this.walkTo.clone().sub(this.cam.position).setY(0);
        if (d.length() < 0.06) this.walkTo = null;
        else { const p = this.cam.position.clone(); this.cam.position.add(d.multiplyScalar(this.reduced ? 1 : Math.min(1, dt * 3.2))); this.step(0, 0); if (p.distanceTo(this.cam.position) < 0.002) this.walkTo = null; }
        this.dirty = true;
      }
      this.cam.rotation.set(this.pitch, this.yaw, 0, "YXZ");
    } else {
      if (this.tween) {
        const t = this.tween; t.t = Math.min(1, t.t + dt / 0.9);
        const e = 1 - Math.pow(1 - t.t, 3);
        this.cam.position.lerpVectors(t.from, t.to, e); this.ctl.target.lerpVectors(t.tf, t.tt, e);
        if (t.t === 1) this.tween = null;
        this.dirty = true;
      }
      if (this.auto && (this.photo || this.room)) {
        // Gentle sway rather than a full spin, so the room always faces the viewer.
        const a = Math.sin(now / 3800) * (this.photo ? 0.16 : 0.42), h = this.ctl.target, o = this.photo ? new THREE.Vector3(0, 0, 0) : this.home().pos;
        const v = o.clone().sub(h); v.applyAxisAngle(new THREE.Vector3(0, 1, 0), a); this.cam.position.copy(h).add(v); this.dirty = true;
      }
      this.ctl.update();
    }
    if (!this.dirty) return;
    this.dirty = false;
    this.draw();
  };
}
