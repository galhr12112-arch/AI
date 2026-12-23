import * as THREE from "three";
import type { ExtraId, RoomSpec } from "../../shared/catalog";
import { Furniture } from "./furniture";
import { LOOKS, type Look } from "./look";
import type { Materials } from "./materials";

export interface BuiltRoom {
  root: THREE.Group;
  /** Wall-mounted groups with the inward normal of their wall, hidden when seen from behind. */
  sided: { group: THREE.Group; normal: THREE.Vector3; point: THREE.Vector3 }[];
  items: THREE.Object3D[];
}

type Wall = "back" | "left" | "right" | "front";

export function resolveLook(spec: RoomSpec & { plain?: boolean }): Look {
  const l: Look = { ...LOOKS[spec.plain ? "plain" : spec.style] };
  if (spec.wallColor) {
    l.wall = spec.wallColor;
    if (l.treatment === "plain") l.accentWall = `#${new THREE.Color(spec.wallColor).multiplyScalar(0.82).getHexString()}`;
  }
  if (spec.accentColor) {
    l.accent = spec.accentColor;
    l.fabric2 = spec.accentColor;
    l.rug = { ...l.rug, color2: spec.accentColor };
  }
  if (spec.floor) l.floor = spec.floor;
  return l;
}

export function buildRoom(spec: RoomSpec & { plain?: boolean }, m: Materials): BuiltRoom {
  const l = resolveLook(spec);
  const { width: W, depth: D, height: H } = spec;
  const evening = spec.time === "evening";
  const f = new Furniture(m, l, evening);
  const root = new THREE.Group();
  const items: THREE.Object3D[] = [];
  const sided: BuiltRoom["sided"] = [];
  const has = (e: ExtraId, byDefault: boolean) => !spec.remove?.includes(e) && (byDefault || !!spec.add?.includes(e));

  // ---- walls: each is a group whose local +z points into the room, x runs along it, y up ----
  const wallGroup = (w: Wall) => {
    const g = new THREE.Group();
    const n = new THREE.Vector3();
    if (w === "back") { g.position.set(0, 0, -D / 2); n.set(0, 0, 1); }
    if (w === "front") { g.position.set(0, 0, D / 2); g.rotation.y = Math.PI; n.set(0, 0, -1); }
    if (w === "left") { g.position.set(-W / 2, 0, 0); g.rotation.y = Math.PI / 2; n.set(1, 0, 0); }
    if (w === "right") { g.position.set(W / 2, 0, 0); g.rotation.y = -Math.PI / 2; n.set(-1, 0, 0); }
    root.add(g);
    const deco = new THREE.Group();
    g.add(deco);
    sided.push({ group: deco, normal: n, point: g.position.clone() });
    return { shell: g, deco, len: w === "back" || w === "front" ? W : D };
  };
  const walls = { back: wallGroup("back"), left: wallGroup("left"), right: wallGroup("right"), front: wallGroup("front") };
  const surface = (w: Wall, x: number, y: number, sw: number, sh: number, mat: THREE.Material) => {
    if (sw <= 0.001 || sh <= 0.001) return;
    const o = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), mat);
    o.position.set(x, y, 0);
    o.receiveShadow = true;
    o.castShadow = true;
    walls[w].shell.add(o);
  };
  const paint = m.paint(l.wall, l.treatment === "seam" ? 0.35 : 0.93);
  paint.shadowSide = THREE.DoubleSide;

  // ---- window ----
  const winWall = spec.windowWall;
  const wl = walls[winWall].len;
  const winW = Math.min(winWall === "back" ? 1.5 : 2.2, wl * 0.55), sill = l.treatment === "brick" ? 0.7 : 0.45, winH = Math.min(H - sill - 0.3, 2.0);
  const winX = winWall === "back" ? W / 2 - winW / 2 - 0.35 : (winWall === "left" ? 1 : -1) * D * 0.02;
  for (const w of ["back", "left", "right", "front"] as const) {
    const L = walls[w].len;
    const mat = w === "back" && l.treatment === "brick" ? m.brick(l.accentWall, L, H) : w === "back" && l.treatment === "plain" ? m.paint(l.accentWall, 0.93) : paint;
    mat.shadowSide = THREE.DoubleSide;
    if (w !== winWall) surface(w, 0, H / 2, L, H, mat);
    else {
      const a = winX - winW / 2, b = winX + winW / 2;
      surface(w, (-L / 2 + a) / 2, H / 2, a + L / 2, H, mat);
      surface(w, (b + L / 2) / 2, H / 2, L / 2 - b, H, mat);
      surface(w, winX, sill / 2, winW, sill, mat);
      surface(w, winX, (sill + winH + H) / 2, winW, H - sill - winH, mat);
    }
    // skirting, contact shading in the corners
    const skirt = f.box(L, 0.09, 0.012, l.treatment === "brick" ? m.paint("#26262a") : m.paint(l.treatment === "plain" || w !== "back" ? l.wall : l.accentWall, 0.7), 0, 0, 0.006, 0.002);
    walls[w].deco.add(skirt);
    const edge = (len: number, h: number, x: number, y: number, r: number) => {
      const e = f.flat(f.mesh(new THREE.PlaneGeometry(len, h), m.shade("edge"), [x, y, 0.003], [0, 0, r]));
      e.renderOrder = 1;
      walls[w].deco.add(e);
    };
    edge(L, 0.4, 0, 0.2, 0);
    edge(L, 0.35, 0, H - 0.175, Math.PI);
    if (!(w === "back" && l.treatment !== "plain")) { edge(H, 0.4, -L / 2 + 0.2, H / 2, -Math.PI / 2); edge(H, 0.4, L / 2 - 0.2, H / 2, Math.PI / 2); }
  }
  {
    const d = walls[winWall].deco, fr = l.legs === "metal" ? m.metal(l) : m.paint(l.treatment === "shoji" ? l.wood : "#f5f4f0", 0.5), t = l.treatment === "brick" ? 0.03 : 0.05;
    const sky = f.flat(f.mesh(new THREE.PlaneGeometry(winW, winH), m.sky(evening), [winX, sill + winH / 2, -0.09]));
    walls[winWall].shell.add(sky);
    const bar = (w: number, h: number, x: number, y: number) => { const b = f.box(w, h, 0.07, fr, winX + x, sill + y, -0.02, 0.004); d.add(b); };
    bar(winW + t, t, 0, -t / 2); bar(winW + t, t, 0, winH - t / 2); bar(t, winH, -winW / 2, 0); bar(t, winH, winW / 2, 0);
    if (l.treatment === "shoji" || l.treatment === "brick") {
      const nx = l.treatment === "brick" ? 4 : 6, ny = l.treatment === "brick" ? 4 : 5;
      for (let i = 1; i < nx; i++) bar(i === nx / 2 ? 0.045 : 0.018, winH, -winW / 2 + (winW * i) / nx, 0);
      for (let i = 1; i < ny; i++) bar(winW, 0.018, 0, (winH * i) / ny);
      if (l.treatment === "shoji") d.add(f.flat(f.mesh(new THREE.PlaneGeometry(winW, winH), new THREE.MeshBasicMaterial({ color: evening ? "#c9a77a" : "#fffaf0", transparent: true, opacity: 0.86 }), [winX, sill + winH / 2, -0.03])));
    } else bar(0.03, winH, 0, 0);
    if (spec.plain) for (let i = 0; i < 16; i++) d.add(f.box(winW, 0.012, 0.045, m.paint("#dddad2"), winX, sill + winH * 0.45 + i * winH * 0.034, 0.02, 0.002));
    const cc = l.curtain ?? (has("curtains", false) ? "#e9e2d5" : null);
    if (cc && has("curtains", true)) {
      const ch = H - 0.12, g = f.g("Curtains");
      const cw = Math.min(0.6, winW * 0.3);
      for (const s of [-1, 1]) g.add(f.put(f.curtain(cw, ch, cc), winX + s * (winW / 2 + cw * 0.3), ch / 2 + 0.02, 0.1));
      g.add(f.box(winW + cw * 2, 0.02, 0.02, m.metal(l), winX, ch + 0.01, 0.1));
      d.add(g); items.push(g);
      if (!l.led2 && l.wall !== "#2a2c35") { const sh = f.flat(f.curtain(winW, ch, "#ffffff", 14)); sh.material = new THREE.MeshBasicMaterial({ color: "#fff", transparent: true, opacity: evening ? 0.08 : 0.28, depthWrite: false, side: THREE.DoubleSide }); d.add(f.put(sh as THREE.Mesh, winX, ch / 2 + 0.02, 0.05)); }
    }
  }
  {
    // door on the front wall, seen when walking around
    const d = walls.front.deco, x = -W / 2 + 0.75;
    d.add(f.box(0.9, 2.08, 0.04, m.paint(l.legs === "none" ? l.wood : "#efece6", 0.5), x, 0, 0.01), f.box(0.12, 0.02, 0.05, m.metal(l), x + 0.32, 1.02, 0.05), f.box(0.06, 2.14, 0.05, m.paint("#e5e1d9"), x - 0.48), f.box(0.06, 2.14, 0.05, m.paint("#e5e1d9"), x + 0.48), f.box(1.02, 0.06, 0.05, m.paint("#e5e1d9"), x, 2.1));
  }

  // ---- feature wall ----
  const back = walls.back.deco;
  const free = winWall === "back" ? { x0: -W / 2, x1: winX - winW / 2 - 0.4 } : { x0: -W / 2, x1: W / 2 };
  const fw = free.x1 - free.x0, fx = (free.x0 + free.x1) / 2;
  if (l.treatment === "flute" || l.treatment === "slat") {
    const p = 0.062, n = Math.floor(fw / p), geo = new THREE.CylinderGeometry(p / 2, p / 2, H, 10, 1, true, -Math.PI / 2, Math.PI), inst = new THREE.InstancedMesh(geo, m.wood(l.accentWall, 0.2, 2), n), o = new THREE.Object3D();
    for (let i = 0; i < n; i++) { o.position.set(free.x0 + p * (i + 0.5), H / 2, 0.004); o.updateMatrix(); inst.setMatrixAt(i, o.matrix); const k = 0.86 + ((i * 37) % 11) * 0.025; inst.setColorAt(i, new THREE.Color(k, k, k)); }
    inst.receiveShadow = true;
    back.add(inst);
  } else if (l.treatment === "padded") {
    const n = Math.max(3, Math.round(fw / 0.6)), rows = 3, pw = fw / n, ph = H / rows;
    for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) back.add(f.box(pw - 0.008, ph - 0.008, 0.05, m.fabric(l.accentWall), free.x0 + pw * (i + 0.5), ph * j, 0.02, 0.024));
  } else if (l.treatment === "panel") {
    const n = Math.max(3, Math.round(fw / 0.9)), pw = fw / n;
    for (let i = 0; i < n; i++) for (const [y, h] of [[0.12, H * 0.55], [H * 0.55 + 0.16, H * 0.45 - 0.24]]) back.add(f.box(pw - 0.03, h, 0.03, m.paint(l.accentWall, 0.75), free.x0 + pw * (i + 0.5), y, 0.015, 0.008));
  } else if (l.treatment === "seam") {
    for (const y of [0.55, 1.1, 1.65, 2.2]) if (y < H - 0.2) back.add(f.box(fw, 0.008, 0.004, m.paint("#a9b6c1"), fx, y, 0.002, 0.001));
    back.add(f.box(fw * 0.74, H * 0.62, 0.05, m.paint("#f7f9fb", 0.15), fx, H * 0.17, 0.02, 0.024));
  } else if (l.treatment === "shoji") {
    const n = Math.max(3, Math.round(fw / 0.95)), pw = fw / n;
    for (let i = 0; i < n; i++) {
      const x = free.x0 + pw * (i + 0.5);
      back.add(f.flat(f.mesh(new THREE.PlaneGeometry(pw, H), new THREE.MeshStandardMaterial({ color: "#f6efdf", emissive: "#f3dcb0", emissiveIntensity: evening ? 0.42 : 0.1, roughness: 1 }), [x, H / 2, 0.006])));
      for (let k = 0; k <= 4; k++) back.add(f.box(k % 4 ? 0.012 : 0.04, H, 0.02, m.wood(l.wood), x - pw / 2 + (pw * k) / 4, 0, 0.015, 0.002));
      for (let k = 0; k <= 7; k++) back.add(f.box(pw, k === 0 || k === 7 ? 0.05 : 0.012, 0.018, m.wood(l.wood), x, ((H - 0.05) * k) / 7, 0.015, 0.002));
    }
  }

  // ---- floor and ceiling ----
  {
    const fl = f.mesh(new THREE.PlaneGeometry(W, D), m.floor(l.floor, W, D), [0, 0, 0], [-Math.PI / 2, 0, 0]);
    fl.name = "__floor";
    root.add(fl, f.box(W + 0.12, 0.14, D + 0.12, m.paint("#d6d4ce"), 0, -0.143, 0, 0.01));
    const cl = f.mesh(new THREE.PlaneGeometry(W, D), m.paint(l.wall === "#2a2c35" ? "#1f2028" : "#f4f2ed", 0.95), [0, H, 0], [Math.PI / 2, 0, 0]);
    (cl.material as THREE.Material).shadowSide = THREE.DoubleSide;
    root.add(cl);
    for (const [L, x, z, r] of [[W, 0, -D / 2 + 0.25, Math.PI], [W, 0, D / 2 - 0.25, 0], [D, -W / 2 + 0.25, 0, -Math.PI / 2], [D, W / 2 - 0.25, 0, Math.PI / 2]] as number[][]) {
      const e = f.flat(f.mesh(new THREE.PlaneGeometry(L, 0.5), m.shade("edge"), [x, 0.002, z]));
      e.rotation.set(-Math.PI / 2, 0, r); e.renderOrder = 1; root.add(e);
    }
  }
  // LED lines: cove at the top of the feature wall and light washing down it
  const led = has("led", !!l.led && (l.cove || evening)) ? l.led ?? "#ffd49a" : null;
  if (led) {
    const c2 = l.led2 ?? led;
    back.add(f.flat(f.box(fw, 0.018, 0.018, m.glow(led, 1.5), fx, H - 0.06, 0.07)));
    const wash = (len: number, h: number, x: number, y: number, c: string, op: number, up = false, g = back, z = 0.075) => { const o = f.flat(f.mesh(new THREE.PlaneGeometry(len, h), m.halo(c, op, "wash"), [x, y, z], [0, 0, up ? 0 : Math.PI])); o.renderOrder = 5; g.add(o); };
    wash(fw, 1.0, fx, H - 0.53, led, evening ? 0.75 : 0.34);
    if (l.led2) for (const w of ["left", "right"] as const) if (w !== winWall) { walls[w].deco.add(f.flat(f.box(D, 0.018, 0.018, m.glow(c2, 1.5), 0, H - 0.06, 0.02))); wash(D, 1.1, 0, H - 0.6, c2, evening ? 0.6 : 0.3, false, walls[w].deco, 0.03); }
    if (l.treatment === "seam") back.add(f.flat(f.box(fw * 0.74 + 0.04, 0.014, 0.012, m.glow(led, 1.6), fx, H * 0.17 - 0.03, 0.03)), f.flat(f.box(fw * 0.74 + 0.04, 0.014, 0.012, m.glow(led, 1.6), fx, H * 0.79 + 0.02, 0.03)));
  }

  // ---- furnishing ----
  const add = <T extends THREE.Object3D>(o: T, x: number, z: number, ry = 0, y = 0) => { o.position.set(x, y, z); o.rotation.y = ry; root.add(o); items.push(o); return o; };
  const hang = (w: Wall, o: THREE.Object3D, x: number, y: number, z = 0) => { o.position.set(x, y, z); walls[w].deco.add(o); items.push(o); return o; };
  const thick = l.treatment === "plain" || l.treatment === "brick" ? 0.002 : l.treatment === "padded" || l.treatment === "seam" ? 0.072 : 0.035;
  const lights: { p: [number, number, number]; i: number; c?: string; shadow?: boolean }[] = [];
  const warm = l.led2 ? "#d9dcff" : "#ffd9b3";
  const pend = (x: number, z: number, span = 1) => { if (has("pendant", true)) { add(f.pendant(span), x, z, 0, H); lights.push({ p: [x, H - 0.85, z], i: 7, shadow: true }); } };
  const rug = (w: number, d: number, x: number, z: number) => { if (has("rug", !spec.plain)) add(f.rug(Math.min(w, W - 0.4), Math.min(d, D - 0.3), l.rug.shape === "round"), x, z); };
  const plant = (h: number, x: number, z: number, k: number) => add(f.plant(Math.min(h, H - 0.4), k), x, z);
  const plants = has("plants", true) ? Math.max(l.plants, spec.add?.includes("plants") ? 3 : 0) : 0;
  const sun = winWall === "right" ? 1 : -1; // side the window is on; tall storage goes opposite
  const opp: Wall = sun < 0 ? "right" : "left";
  const oppRy = sun < 0 ? -Math.PI / 2 : Math.PI / 2;
  const art = has("art", l.art !== "none");
  const led3 = !!l.led2;

  switch (spec.room) {
    case "bedroom": {
      const bw = W > 3.6 ? 1.7 : 1.4, bx = winWall === "back" ? Math.max(-W / 2 + bw / 2 + 0.75, fx) : 0, bz = -D / 2 + 1.16 + thick;
      rug(bw + 1.35, 2.1, bx, bz + 0.55);
      add(f.bed(bw), bx, bz);
      for (const s of [-1, 1]) {
        const nx = bx + s * (bw / 2 + 0.42);
        if (Math.abs(nx) > W / 2 - 0.24) continue;
        add(f.nightstand(), nx, -D / 2 + 0.3 + thick);
        const low = l.bed === "platform" && !(l.legs === "metal" || l.round > 0.9);
        if (!spec.plain || s < 0) add(f.tableLamp(), nx, -D / 2 + 0.28 + thick, 0, low ? 0.31 : 0.525);
        if (!spec.plain || s < 0) lights.push({ p: [nx, 1.0, -D / 2 + 0.42], i: 2.2 });
      }
      if (art && l.treatment !== "flute" && l.treatment !== "shoji" && l.treatment !== "seam") { if (l.art === "arch") for (const s of [-1, 1]) hang("back", f.picture(0.5, 0.68, s + 1), bx + s * 0.33, 1.72, thick); else hang("back", f.picture(1.0, 0.72), bx, 1.78, thick); }
      if (D > 3.6 && !spec.plain && l.legs !== "none") add(f.bench(bw * 0.75), bx, bz + 1.38);
      const ww = Math.min(1.9, D - 2.2);
      if (ww > 0.9 && W > 3.3) add(f.wardrobe(ww, Math.min(2.35, H - 0.2)), -sun * (W / 2 - 0.3), D / 2 - ww / 2 - 0.35, oppRy);
      if (has("armchair", W > 4 && !spec.plain && winWall !== "back")) add(f.armchair(), sun * (W / 2 - 0.72), D / 2 - 1.05, sun < 0 ? 0.9 : -0.9);
      if (plants) plant(1.7, sun * (W / 2 - 0.4), D / 2 - 0.42, 0);
      if (plants > 2) plant(0.95, sun * (W / 2 - 0.38), D / 2 - 1.75, 1);
      if (has("floor-lamp", false)) { add(f.floorLamp(), sun * (W / 2 - 0.4), D / 2 - 1.7); lights.push({ p: [sun * (W / 2 - 0.5), 1.6, D / 2 - 1.7], i: 4 }); }
      if (has("mirror", false)) add(f.mirror(), -sun * (W / 2 - 0.03), 0.02 - D / 2 + 1.45, oppRy);
      if (has("bookshelf", false)) add(f.shelving(0.8, 1.7), sun * (W / 2 - 0.18), D / 2 - 0.6, -oppRy);
      pend(bx, bz + 0.6);
      if (spec.plain) add(f.clutter(), sun * (W / 2 - 0.6), D / 2 - 0.8, 0.4);
      break;
    }
    case "living": {
      const sw = Math.min(2.5, W - 1.7), sx = winWall === "back" ? Math.max(-W / 2 + sw / 2 + 0.4, fx) : -sun * -0.15, sz = -D / 2 + 0.62 + thick;
      rug(3.1, 2.1, sx, sz + 1.35);
      add(f.sofa(sw), sx, sz);
      add(f.coffeeTable(), sx, sz + 1.3);
      if (!spec.plain && has("armchair", W > 4)) add(f.armchair(), sx + sun * (sw / 2 + 0.2), sz + 1.75, sun < 0 ? 1.25 : -1.25);
      if (art && l.treatment !== "shoji" && l.treatment !== "seam") { if (l.art === "arch" || l.art === "photo") for (const s of [-1, 0, 1]) hang("back", f.picture(0.52, 0.7, s + 1), sx + s * 0.66, 1.78, thick); else hang("back", f.picture(1.5, 0.95), sx, 1.78, thick); }
      const mw = Math.min(1.9, D - 1.6);
      add(f.mediaUnit(mw), -sun * (W / 2 - 0.23), 0.35, oppRy);
      hang(opp, f.tv(Math.min(1.45, mw * 0.8)), sun < 0 ? 0.35 : -0.35, 0.85, 0.02);
      if (has("floor-lamp", !spec.plain)) { const lx = sx - sun * (sw / 2 + 0.28); add(f.floorLamp(), lx, sz - 0.1, l.round > 0.6 && l.pendant !== "paper" ? (sun < 0 ? Math.PI - 0.5 : -0.5) : 0); lights.push({ p: [lx + sun * 0.3, 1.5, sz + 0.2], i: 5 }); }
      if (plants) plant(1.85, sun * (W / 2 - 0.45), -D / 2 + 0.5, 0);
      if (plants > 1) plant(1.0, -sun * (W / 2 - 0.4), D / 2 - 0.45, 1);
      if (has("bookshelf", l.plants > 1)) add(f.shelving(1.0, 1.9), sun * (W / 2 - 0.18), D / 2 - 0.65, -oppRy);
      if (has("mirror", false)) add(f.mirror(), -sun * (W / 2 - 0.03), -D / 2 + 0.75, oppRy);
      pend(sx, sz + 1.35, 1.2);
      if (spec.plain) add(f.clutter(), sun * (W / 2 - 0.7), D / 2 - 0.9, 0.4);
      break;
    }
    case "office":
    case "gaming": {
      const gaming = spec.room === "gaming" || spec.style === "gaming";
      const dw = Math.min(gaming ? 2.0 : 1.7, fw - 0.4), dx = fx, dz = -D / 2 + 0.42 + thick;
      rug(2.3, 1.7, dx, dz + 1.05);
      add(f.desk(dw), dx, dz);
      if (gaming) { add(f.monitor(true), dx, dz - 0.12, 0, 0.756); if (dw > 1.8) add(f.monitor(false), dx + 0.76, dz - 0.04, -0.4, 0.756); }
      else for (const s of dw > 1.5 ? [-0.31, 0.31] : [0]) add(f.monitor(false), dx + s, dz - 0.12, -s * 0.45, 0.756);
      const things = add(f.deskThings(gaming), dx, dz, 0, 0.756); things.name = "Desk setup";
      add(f.deskChair(gaming), dx + 0.12, dz + 0.78, Math.PI - 0.35);
      if (gaming && has("led", true)) { hang("back", f.hexLights(), dx, 1.72, thick); const u = f.halo(dw * 1.5, l.led ?? "#7a5cff", 0.5, [dx, 0.9, thick + 0.012]); back.add(u); lights.push({ p: [dx, 1.75, -D / 2 + 0.5], i: 5, c: l.led ?? "#8a5cff" }, { p: [-sun * (W / 2 - 0.5), H - 0.3, 0.6], i: 4, c: l.led2 ?? l.led ?? "#22d3ff" }); }
      else if (art && l.treatment !== "shoji" && l.treatment !== "seam") for (const s of [-1, 1]) hang("back", f.picture(0.5, 0.66, s + 1), dx + s * 0.32, 1.82, thick);
      if (has("bookshelf", true)) add(f.shelving(1.3, Math.min(2.1, H - 0.4)), -sun * (W / 2 - 0.18), -0.35, oppRy);
      if (gaming) { const so = f.sofa(1.6); add(so, sun * (W / 2 - 0.55), D / 2 - 1.05, -oppRy); hang(opp, f.picture(0.6, 0.8, 1), (sun < 0 ? 1 : -1) * (D / 2 - 0.65), 1.55, 0.002); }
      else if (has("armchair", !spec.plain)) add(f.armchair(), sun * (W / 2 - 0.75), D / 2 - 0.9, sun < 0 ? 0.9 : -0.9);
      if (has("floor-lamp", !gaming && !spec.plain)) { add(f.floorLamp(), sun * (W / 2 - 0.35), D / 2 - 1.75, sun < 0 ? 0.4 : 2.7); lights.push({ p: [sun * (W / 2 - 0.6), 1.55, D / 2 - 1.6], i: 5 }); }
      if (plants) plant(1.7, sun * (W / 2 - 0.42), -D / 2 + 0.45, 0);
      if (plants > 1) plant(0.9, -sun * (W / 2 - 0.4), D / 2 - 0.5, 1);
      if (has("mirror", false)) add(f.mirror(), -sun * (W / 2 - 0.03), D / 2 - 0.6, oppRy);
      pend(0, 0.35);
      if (!gaming) lights.push({ p: [dx + 0.58, 1.05, dz + 0.1], i: 1.6 });
      break;
    }
    case "dining": {
      const tw = Math.min(2.2, W - 2), td = l.round > 0.7 ? 1.1 : 0.95, tz = 0.35;
      rug(tw + 1.1, td + 1.4, 0, tz);
      add(f.diningTable(tw, td), 0, tz);
      const n = tw > 1.9 ? 3 : 2;
      for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
        const x = (i - (n - 1) / 2) * (tw / (n + 0.25));
        add(f.diningChair(), x, tz + s * (td / 2 + 0.2), s > 0 ? Math.PI : 0);
        if (!spec.plain) add(f.placeSetting(), x, tz + s * (td / 2 - 0.2), s > 0 ? 0 : Math.PI, 0.762).name = "Place setting";
      }
      const sbw = Math.min(2, fw - 0.8);
      add(f.sideboard(sbw), fx, -D / 2 + 0.24 + thick);
      if (art && l.treatment !== "shoji" && l.treatment !== "seam") hang("back", f.picture(1.25, 0.9), fx, 1.85, thick);
      if (!spec.plain) { add(f.tableLamp(0.5), fx - sbw * 0.25, -D / 2 + 0.24 + thick, 0, l.legs === "plinth" || l.legs === "none" ? 0.6 : 0.73); lights.push({ p: [fx - sbw * 0.25, 1.2, -D / 2 + 0.45], i: 2.5 }); }
      if (plants) plant(1.85, sun * (W / 2 - 0.45), -D / 2 + 0.5, 0);
      if (plants > 1) plant(1.1, -sun * (W / 2 - 0.45), D / 2 - 0.5, 1);
      if (has("bookshelf", false)) add(f.shelving(1.1, 1.9), -sun * (W / 2 - 0.18), 0.3, oppRy);
      if (has("mirror", true)) add(f.mirror(0.9, 1.7), -sun * (W / 2 - 0.03), 0.35, oppRy, 0.2);
      if (has("armchair", false)) add(f.armchair(), sun * (W / 2 - 0.65), D / 2 - 0.7, sun < 0 ? 0.9 : -0.9);
      if (has("floor-lamp", false)) add(f.floorLamp(), -sun * (W / 2 - 0.4), -D / 2 + 0.5);
      pend(0, tz, 1.4);
      break;
    }
    case "kitchen": {
      const fr = 0.72, rw = Math.floor((fw - fr - 0.12) / 0.3) * 0.3, side = winWall === "back" ? -1 : -sun, rx = winWall === "back" ? free.x0 + fr + 0.06 + rw / 2 : -side * ((fw - rw) / 2 - 0.04), kz = -D / 2 + 0.33 + thick;
      add(f.kitchenRun(rw, H, true), rx, kz);
      add(f.fridge(Math.min(2.2, H - 0.2)), rx + side * (rw / 2 + fr / 2 + 0.01), kz);
      const iw = Math.min(2.2, W - 1.6);
      if (D > 3.2) {
        add(f.island(iw), 0, kz + 1.75);
        const n = iw > 1.9 ? 3 : 2;
        for (let i = 0; i < n; i++) add(f.stool(), (i - (n - 1) / 2) * 0.62, kz + 2.4);
        for (const s of l.pendant === "globe" || l.pendant === "cone" || l.pendant === "paper" ? [-0.6, 0.6] : [0]) add(f.pendant(1.2), s, kz + 1.75, 0, H);
        lights.push({ p: [0, H - 0.9, kz + 1.75], i: 7, shadow: true });
      }
      lights.push({ p: [rx, 1.35, kz + 0.25], i: 2.5 });
      if (has("rug", false)) rug(2, 0.8, 0, kz + 0.85);
      if (plants) plant(1.6, sun * (W / 2 - 0.42), D / 2 - 0.45, 0);
      if (plants > 1) plant(1, -sun * (W / 2 - 0.4), D / 2 - 0.45, 1);
      if (has("bookshelf", false)) add(f.shelving(1, 1.8), -sun * (W / 2 - 0.18), 0.8, oppRy);
      if (has("armchair", false)) add(f.armchair(), -sun * (W / 2 - 0.65), D / 2 - 0.7, sun < 0 ? -0.9 : 0.9);
      break;
    }
  }

  // ---- lighting ----
  const dark = led3 || l.wall === "#2a2c35";
  root.add(new THREE.HemisphereLight(evening ? "#8a90b5" : "#ffffff", evening ? "#4a3a2c" : "#d9c9b0", evening ? (dark ? 0.95 : 0.4) : dark ? 0.8 : 0.42));
  const dir = winWall === "back" ? new THREE.Vector3(0.35, 0.62, -1) : new THREE.Vector3(sun, 0.72, -0.3);
  if (!evening) {
    const s = new THREE.DirectionalLight("#fff0d9", spec.plain ? 2 : 6.5);
    s.position.copy(dir).normalize().multiplyScalar(9);
    s.castShadow = true;
    s.shadow.mapSize.set(2048, 2048);
    const R = Math.hypot(W, D, H) / 2 + 0.6;
    Object.assign(s.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 0.5, far: 20 });
    s.shadow.bias = -0.0004; s.shadow.normalBias = 0.03; s.shadow.radius = 5;
    root.add(s, s.target);
    // sky light entering through the opening
    const q = new THREE.SpotLight("#e4efff", 15, 0, 1.25, 1, 1.6);
    const wp = walls[winWall].shell.localToWorld(new THREE.Vector3(winX, sill + winH * 0.62, 0.05));
    walls[winWall].shell.updateWorldMatrix(true, false);
    q.position.copy(walls[winWall].shell.localToWorld(new THREE.Vector3(winX, sill + winH * 0.62, 0.05)));
    void wp;
    q.target.position.set(0, 0.5, 0);
    q.castShadow = true; q.shadow.mapSize.set(1024, 1024); q.shadow.bias = -0.002; q.shadow.normalBias = 0.04; q.shadow.radius = 9;
    q.shadow.camera.near = 0.15;
    root.add(q, q.target);
  } else {
    const moon = new THREE.DirectionalLight("#7f8fd0", 0.5);
    moon.position.copy(dir).normalize().multiplyScalar(9);
    root.add(moon);
  }
  for (const p of lights) {
    const pl = new THREE.PointLight(p.c ?? warm, p.i * (evening ? 1 : p.c ? 0.45 : 0.16), 0, 1.7);
    pl.position.set(...p.p);
    if (evening && p.shadow) { pl.castShadow = true; pl.shadow.mapSize.set(1024, 1024); pl.shadow.bias = -0.003; pl.shadow.normalBias = 0.04; pl.shadow.radius = 6; }
    root.add(pl);
  }
  return { root, sided, items: items.filter((i) => i.name) };
}
