import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Look } from "./look";
import type { Materials } from "./materials";

// Parametric furniture. Each piece stands on y = 0 with its back towards -z.

type M = THREE.Material;
type V3 = [number, number, number];

export class Furniture {
  constructor(private m: Materials, private l: Look, private evening: boolean) {}

  // ---- primitives ----
  g(name: string, ...parts: THREE.Object3D[]) {
    const g = new THREE.Group();
    g.name = name;
    if (parts.length) g.add(...parts);
    return g;
  }
  mesh(geo: THREE.BufferGeometry, mat: M, [x, y, z]: V3 = [0, 0, 0], rot?: V3) {
    const o = new THREE.Mesh(geo, mat);
    o.position.set(x, y, z);
    if (rot) o.rotation.set(...rot);
    o.castShadow = o.receiveShadow = true;
    return o;
  }
  /** Box placed by its bottom centre. */
  box(w: number, h: number, d: number, mat: M, x = 0, y = 0, z = 0, r = 0.006) {
    const rad = Math.min(r, w / 2.02, h / 2.02, d / 2.02);
    return this.mesh(new RoundedBoxGeometry(w, h, d, rad > 0.02 ? 5 : 2, rad), mat, [x, y + h / 2, z]);
  }
  cyl(rt: number, rb: number, h: number, mat: M, x = 0, y = 0, z = 0, seg = 36) {
    return this.mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, [x, y + h / 2, z]);
  }
  sphere(r: number, mat: M, x = 0, y = 0, z = 0) {
    return this.mesh(new THREE.SphereGeometry(r, 28, 20), mat, [x, y, z]);
  }
  rod(a: V3, b: V3, r: number, mat: M) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const o = this.mesh(new THREE.CylinderGeometry(r, r, A.distanceTo(B), 10), mat);
    o.position.copy(A).add(B).multiplyScalar(0.5);
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.sub(A).normalize());
    return o;
  }
  /** Extruded floor-plan shape with soft edges: used for curved seats and tables. */
  slab(shape: THREE.Shape, h: number, mat: M, y = 0, bevel = 0.03) {
    const b = Math.min(bevel, h / 2.05);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: h - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 5, curveSegments: 40 });
    geo.rotateX(-Math.PI / 2);
    return this.mesh(geo, mat, [0, y + b, 0]);
  }
  flat(o: THREE.Mesh) {
    o.castShadow = false;
    o.receiveShadow = false;
    return o;
  }
  blob(w: number, d: number, x = 0, z = 0, y = 0.004) {
    const o = this.mesh(new THREE.PlaneGeometry(w, d), this.m.shade("blob"), [x, y, z], [-Math.PI / 2, 0, 0]);
    o.renderOrder = 2;
    return this.flat(o);
  }
  halo(size: number, color: string, op: number, p: V3, rot?: V3) {
    const o = this.flat(this.mesh(new THREE.PlaneGeometry(size, size), this.m.halo(color, op), p, rot));
    o.renderOrder = 4;
    return o;
  }
  legs(w: number, d: number, h: number, inset = 0.07) {
    const { m, l } = this;
    const out: THREE.Object3D[] = [];
    if (l.legs === "none" || l.legs === "plinth") return [this.box(w - 0.12, h, d - 0.12, l.legs === "none" ? m.paint("#26262a", 0.6) : m.wood(l.wood))];
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const x = sx * (w / 2 - inset), z = sz * (d / 2 - inset);
        out.push(l.legs === "tapered" ? this.rod([x, h, z], [x + sx * 0.025, 0, z + sz * 0.02], 0.016, m.wood(l.wood)) : this.box(0.022, h, 0.022, m.metal(l), x, 0, z, 0.002));
      }
    return out;
  }
  pillow(w: number, h: number, t: number, mat: M) {
    const geo = new THREE.BoxGeometry(w, h, t, 18, 18, 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = (p.getX(i) / w) * 2, v = (p.getY(i) / h) * 2;
      const f = Math.pow(Math.max(0, (1 - u ** 4) * (1 - v ** 4)), 0.42);
      p.setZ(i, Math.sign(p.getZ(i)) * (t / 2) * (0.04 + 0.96 * f));
      const pinch = 1 - 0.07 * (1 - Math.abs(u * v));
      p.setX(i, p.getX(i) * (Math.abs(u) > 0.9 ? pinch : 1));
      p.setY(i, p.getY(i) * (Math.abs(v) > 0.9 ? pinch : 1));
    }
    geo.computeVertexNormals();
    return this.mesh(geo, mat);
  }
  put<T extends THREE.Object3D>(o: T, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): T {
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    return o;
  }

  // ---- bedroom ----
  bed(w = 1.7, len = 2.05) {
    const { m, l } = this;
    const g = this.g("Bed", this.blob(w + 0.8, len + 0.7));
    const fab = m.fabric(l.fabric), linen = m.fabric(l.textile), low = l.bed === "platform";
    const baseH = low ? 0.16 : 0.3, matH = 0.24;
    if (l.bed === "platform") {
      g.add(this.box(w + 0.5, 0.1, len + 0.25, l.legs === "none" ? m.paint(l.wood, 0.25) : m.wood(l.wood), 0, 0.07, 0.05, l.round * 0.05), this.box(w - 0.1, 0.07, len - 0.3, m.paint("#1b1a19"), 0, 0, 0));
    } else if (l.bed === "frame") {
      const mt = m.metal(l);
      for (const x of [-w / 2, w / 2]) for (const z of [-len / 2, len / 2]) g.add(this.box(0.04, z < 0 ? 1.15 : 0.5, 0.04, mt, x, 0, z));
      for (const z of [-len / 2, len / 2]) { g.add(this.box(w, 0.04, 0.03, mt, 0, z < 0 ? 1.11 : 0.46, z)); for (let i = 1; i < 9; i++) g.add(this.box(0.016, z < 0 ? 0.85 : 0.22, 0.016, mt, -w / 2 + (w * i) / 9, 0.27, z)); }
      g.add(this.box(w, 0.07, len, mt, 0, 0.22, 0));
    } else {
      g.add(this.box(w + 0.07, baseH - 0.08, len + 0.05, l.bed === "wood" ? m.wood(l.wood) : fab, 0, 0.08, 0, 0.02 + l.round * 0.03));
      for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(this.cyl(0.025, 0.018, 0.1, m.wood(l.wood), x * (w / 2 - 0.08), 0, z * (len / 2 - 0.1)));
    }
    // headboard
    const hz = -len / 2 - 0.05;
    if (l.bed === "tufted") {
      const n = Math.round((w + 0.3) / 0.17);
      for (let i = 0; i < n; i++) g.add(this.box((w + 0.3) / n - 0.004, 1.0, 0.13, fab, -(w + 0.3) / 2 + ((i + 0.5) * (w + 0.3)) / n, 0.16, hz, 0.055));
    } else if (l.bed === "plain") {
      if (l.round > 0.8) {
        const s = new THREE.Shape(); const W = w / 2 + 0.12;
        s.moveTo(-W, 0); s.lineTo(-W, 0.55); s.bezierCurveTo(-W, 1.05, W, 1.05, W, 0.55); s.lineTo(W, 0);
        const geo = new THREE.ExtrudeGeometry(s, { depth: 0.06, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 5, curveSegments: 30 });
        g.add(this.mesh(geo, fab, [0, 0.14, hz - 0.03]));
      } else g.add(this.box(w + 0.08, 0.85, 0.09, fab, 0, 0.1, hz, 0.03));
    } else if (l.bed === "wood") {
      g.add(this.box(w + 0.07, 0.1, 0.05, m.wood(l.wood), 0, 0.92, hz, 0.02), this.box(w + 0.07, 0.3, 0.035, m.wood(l.wood), 0, 0.5, hz, 0.01));
      for (const x of [-1, 1]) g.add(this.box(0.055, 1.02, 0.055, m.wood(l.wood), x * (w / 2 + 0.01), 0, hz, 0.02));
    } else if (low) g.add(this.box(w + 0.5, 0.52, 0.05, l.legs === "none" ? m.fabric(l.fabric) : m.wood(l.wood), 0, 0.17, hz - 0.02, 0.02));
    // mattress and bedding
    const y0 = baseH;
    g.add(this.box(w - 0.02, matH, len - 0.04, linen, 0, y0, 0, 0.08));
    g.add(this.box(w + 0.07, matH * 0.92, len * 0.66, linen, 0, y0 + 0.055, len * 0.185, 0.085));
    g.add(this.box(w + 0.085, 0.07, 0.34, linen, 0, y0 + matH - 0.005, -len * 0.12, 0.034));
    const th = m.fabric(l.fabric2, l.rug.kind === "knit");
    g.add(this.box(w + 0.12, matH * 0.95, 0.62, th, 0, y0 + 0.062, len * 0.29, 0.088));
    const py = y0 + matH;
    for (const x of [-w / 4, w / 4]) {
      g.add(this.put(this.pillow(w / 2 - 0.08, 0.44, 0.2, linen), x, py + 0.19, -len / 2 + 0.16, 0, -0.32));
      g.add(this.put(this.pillow(w / 2 - 0.16, 0.38, 0.17, m.fabric(l.fabric === "#26324a" ? l.fabric2 : l.fabric)), x * 0.94, py + 0.17, -len / 2 + 0.33, 0, -0.42));
    }
    g.add(this.put(this.pillow(0.46, 0.3, 0.14, m.fabric(l.accent)), 0, py + 0.15, -len / 2 + 0.48, 0, -0.5));
    return g;
  }
  nightstand() {
    const { m, l } = this;
    const g = this.g("Bedside table", this.blob(0.8, 0.7));
    if (l.legs === "metal" || l.round > 0.9) {
      g.add(this.cyl(0.23, 0.23, 0.025, m.stone(l), 0, 0.5, 0), this.cyl(0.018, 0.018, 0.5, m.metal(l)), this.cyl(0.16, 0.17, 0.02, m.metal(l)));
      return g;
    }
    const w = m.wood(l.wood);
    const low = l.bed === "platform";
    g.add(this.box(0.46, low ? 0.26 : 0.34, 0.4, w, 0, low ? 0.05 : 0.18, 0, 0.012), this.box(0.42, 0.004, 0.005, m.paint("#000"), 0, low ? 0.18 : 0.35, 0.2), ...this.legs(0.46, 0.4, low ? 0.05 : 0.18, 0.05));
    return g;
  }
  tableLamp(h = 0.42) {
    const { m, l, evening } = this;
    const shade = new THREE.MeshStandardMaterial({ color: "#fff3df", emissive: "#ffc98a", emissiveIntensity: evening ? 1.5 : 0.25, roughness: 0.9, side: THREE.DoubleSide });
    const g = this.g("Table lamp");
    if (l.round > 0.9) g.add(this.cyl(0.07, 0.1, 0.12, m.metal(l)), this.sphere(0.12, shade, 0, 0.22));
    else {
      g.add(this.cyl(0.06, 0.07, 0.015, m.metal(l)), this.cyl(0.05, 0.035, h * 0.45, m.stone(l), 0, 0.015), this.cyl(0.006, 0.006, h * 0.2, m.metal(l), 0, h * 0.45));
      g.add(this.mesh(new THREE.CylinderGeometry(0.1, 0.15, h * 0.42, 36, 1, true), shade, [0, h * 0.78, 0]));
    }
    if (evening) g.add(this.halo(1.0, "#ffb870", 0.22, [0, h * 0.7, -0.16]));
    return g;
  }
  wardrobe(w: number, h: number) {
    const { m, l } = this;
    const n = Math.max(2, Math.round(w / 0.55));
    const mat = l.legs === "none" ? m.paint(l.wood, 0.2) : l.wall === "#f0efec" ? m.paint("#ebe9e4", 0.6) : m.wood(l.wood);
    const g = this.g("Wardrobe", this.blob(w + 0.3, 1, 0, 0.18), this.box(w, h, 0.58, mat));
    g.add(this.box(w - 0.02, h - 0.08, 0.004, m.paint("#1a1816"), 0, 0.06, 0.288));
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + ((i + 0.5) * w) / n;
      g.add(this.box(w / n - 0.006, h - 0.1, 0.02, mat, x, 0.07, 0.295, 0.002), this.box(0.012, 0.34, 0.018, m.metal(l), x + (i % 2 ? -1 : 1) * (w / n / 2 - 0.05), 0.95, 0.315));
    }
    return g;
  }
  bench(w = 1.2) {
    const { m, l } = this;
    return this.g("Bench", this.blob(w + 0.4, 0.8), this.box(w, 0.15, 0.42, m.fabric(l.fabric2), 0, 0.3, 0, 0.05 + l.round * 0.02), ...this.legs(w, 0.42, 0.3));
  }

  // ---- seating ----
  sofa(w = 2.3) {
    const { m, l } = this;
    const fab = m.fabric(l.fabric), d = 0.95;
    const g = this.g("Sofa", this.blob(w + 0.7, d + 0.7));
    if (l.round > 0.9) {
      // One continuous curved bench with a wrapped back.
      const arc = (ri: number, ro: number) => {
        const s = new THREE.Shape(); const a = Math.asin(Math.min(0.95, w / 2 / ro));
        s.absarc(0, 0, ro, Math.PI / 2 - a, Math.PI / 2 + a, false); s.absarc(0, 0, ri, Math.PI / 2 + a, Math.PI / 2 - a, true); s.closePath(); return s;
      };
      const R = w * 0.95;
      const seat = this.slab(arc(R - 0.92, R), 0.38, fab, 0.05, 0.12), back = this.slab(arc(R - 0.26, R), 0.72, fab, 0.05, 0.11);
      const inner = this.g("", seat, back);
      inner.position.z = R - d / 2 - 0.05;
      g.add(inner);
      for (const [x, c, r] of [[-w * 0.26, l.fabric2, 0.3], [w * 0.22, l.accent, -0.25]] as [number, string, number][]) g.add(this.put(this.pillow(0.46, 0.46, 0.17, m.fabric(c)), x, 0.62, 0.02, r, -0.3));
      return g;
    }
    const lh = l.legs === "plinth" ? 0.06 : 0.14, r = 0.03 + l.round * 0.06, arm = 0.14 + l.round * 0.08, n = w > 2 ? 3 : 2, sw = (w - 2 * arm) / n;
    g.add(...this.legs(w, d, lh), this.box(w, 0.2, d, fab, 0, lh, 0, r));
    for (const s of [-1, 1]) g.add(this.box(arm, 0.44, d, fab, s * (w / 2 - arm / 2), lh, 0, r));
    g.add(this.box(w, 0.62, 0.2, fab, 0, lh, -d / 2 + 0.1, r));
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + arm + sw * (i + 0.5);
      g.add(this.box(sw - 0.008, 0.17, d - 0.22, fab, x, lh + 0.19, 0.1, 0.055));
      const b = this.box(sw - 0.015, 0.42, 0.2, fab, x, 0, 0, 0.08);
      g.add(this.put(b, x, lh + 0.53, -d / 2 + 0.27, 0, -0.16));
    }
    const p = this.pillow(0.45, 0.45, 0.17, m.fabric(l.accent)), q = this.pillow(0.42, 0.42, 0.16, m.fabric(l.fabric2, l.rug.kind === "knit"));
    g.add(this.put(p, -w / 2 + arm + 0.24, lh + 0.56, 0.0, 0.45, -0.28), this.put(q, w / 2 - arm - 0.24, lh + 0.54, 0.0, -0.45, -0.28));
    if (l.plants > 1 || l.rug.kind === "knit") {
      const t = m.fabric(l.fabric2, true);
      g.add(this.box(0.5, 0.02, 0.62, t, w / 2 - arm - 0.55, lh + 0.36, 0.13, 0.01), this.box(0.5, 0.3, 0.02, t, w / 2 - arm - 0.55, lh + 0.08, d / 2 + 0.005, 0.01));
    }
    return g;
  }
  armchair() {
    const { m, l } = this;
    const fab = m.fabric(l.fabric2 === "#6a4be0" ? l.fabric : l.fabric2);
    const g = this.g("Armchair", this.blob(1.2, 1.2));
    if (l.legs === "metal" && l.round < 0.5) {
      const mt = m.metal(l);
      for (const s of [-1, 1]) g.add(this.rod([s * 0.34, 0, 0.32], [s * 0.34, 0.58, 0.32], 0.012, mt), this.rod([s * 0.34, 0, -0.34], [s * 0.34, 0.58, -0.34], 0.012, mt), this.rod([s * 0.34, 0.58, -0.34], [s * 0.34, 0.58, 0.32], 0.014, mt), this.rod([s * 0.34, 0.24, -0.34], [s * 0.34, 0.24, 0.32], 0.012, mt));
      g.add(this.box(0.64, 0.14, 0.66, fab, 0, 0.27, 0, 0.05), this.put(this.box(0.64, 0.55, 0.13, fab, 0, 0, 0, 0.05), 0, 0.64, -0.3, 0, -0.2));
      return g;
    }
    // barrel chair
    const ring = new THREE.Shape();
    ring.absarc(0, 0, 0.42, -0.35, Math.PI + 0.35, false);
    ring.absarc(0, 0, 0.27, Math.PI + 0.35, -0.35, true);
    ring.closePath();
    const lh = 0.12;
    g.add(this.slab(ring, 0.56, fab, lh, 0.065), this.cyl(0.33, 0.33, 0.2, fab, 0, lh, 0.02), this.mesh(new THREE.SphereGeometry(0.33, 32, 16), fab, [0, lh + 0.23, 0.03]));
    (g.children.at(-1) as THREE.Mesh).scale.y = 0.42;
    g.add(...(l.legs === "tapered" || l.legs === "metal" ? this.legs(0.6, 0.6, lh + 0.02) : [this.cyl(0.24, 0.24, lh, m.paint("#26262a"))]));
    return g;
  }
  diningChair() {
    const { m, l } = this;
    const g = this.g("Dining chair", this.blob(0.7, 0.7));
    const fr = l.legs === "metal" ? m.metal(l) : m.wood(l.wood);
    const fab = m.fabric(l.fabric);
    if (l.round > 0.7) {
      const ring = new THREE.Shape(); ring.absarc(0, 0, 0.25, 0.1, Math.PI - 0.1, false); ring.absarc(0, 0, 0.19, Math.PI - 0.1, 0.1, true); ring.closePath();
      g.add(this.cyl(0.24, 0.22, 0.09, fab, 0, 0.4), this.slab(ring, 0.36, fab, 0.45, 0.03));
    } else {
      g.add(this.box(0.44, 0.05, 0.43, fr, 0, 0.43, 0, 0.02), this.box(0.42, 0.03, 0.41, fab, 0, 0.47, 0, 0.014));
      for (const s of [-1, 1]) g.add(this.rod([s * 0.19, 0.44, -0.19], [s * 0.18, 0.86, -0.25], 0.013, fr));
      g.add(this.put(this.box(0.42, 0.17, 0.022, fr, 0, 0, 0, 0.01), 0, 0.79, -0.24, 0, -0.13));
    }
    for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(this.rod([x * 0.17, 0.43, z * 0.17], [x * 0.21, 0, z * 0.21], 0.013, fr));
    return g;
  }
  stool() {
    const { m, l } = this;
    const g = this.g("Bar stool", this.blob(0.6, 0.6), this.cyl(0.18, 0.17, 0.07, m.fabric(l.fabric), 0, 0.62));
    const mt = l.legs === "tapered" || l.legs === "plinth" ? m.wood(l.wood) : m.metal(l);
    for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; g.add(this.rod([Math.cos(a) * 0.12, 0.63, Math.sin(a) * 0.12], [Math.cos(a) * 0.21, 0, Math.sin(a) * 0.21], 0.012, mt)); }
    const t = this.mesh(new THREE.TorusGeometry(0.175, 0.008, 8, 40), mt, [0, 0.22, 0], [Math.PI / 2, 0, 0]);
    g.add(t);
    return g;
  }
  deskChair(gaming: boolean) {
    const { m, l } = this;
    const dark = m.paint("#1d1d20", 0.6), fab = m.fabric(gaming ? "#1f2027" : l.fabric), acc = m.fabric(gaming ? l.fabric2 : l.fabric);
    const g = this.g(gaming ? "Gaming chair" : "Desk chair", this.blob(0.9, 0.9));
    for (let i = 0; i < 5; i++) { const a = (i * Math.PI * 2) / 5; g.add(this.rod([0, 0.1, 0], [Math.cos(a) * 0.29, 0.07, Math.sin(a) * 0.29], 0.018, dark), this.sphere(0.03, dark, Math.cos(a) * 0.3, 0.03, Math.sin(a) * 0.3)); }
    g.add(this.cyl(0.025, 0.025, 0.36, m.metal(l), 0, 0.08), this.box(0.52, 0.11, 0.5, fab, 0, 0.42, 0.02, 0.05));
    if (gaming) {
      const b = this.g("", this.box(0.42, 0.78, 0.1, fab, 0, 0, 0, 0.045), this.box(0.09, 0.66, 0.13, acc, -0.21, 0.02, 0.02, 0.04), this.box(0.09, 0.66, 0.13, acc, 0.21, 0.02, 0.02, 0.04), this.box(0.26, 0.13, 0.08, acc, 0, 0.58, 0.07, 0.035), this.box(0.12, 0.66, 0.02, acc, 0, 0.06, 0.05, 0.01));
      g.add(this.put(b, 0, 0.5, -0.24, 0, -0.16));
    } else g.add(this.put(this.box(0.44, 0.5, 0.06, fab, 0, 0, 0, 0.03), 0, 0.82, -0.25, 0, -0.12));
    for (const s of [-1, 1]) g.add(this.rod([s * 0.29, 0.44, -0.05], [s * 0.29, 0.66, -0.05], 0.014, dark), this.box(0.06, 0.03, 0.26, dark, s * 0.29, 0.65, 0.02, 0.014));
    return g;
  }

  // ---- tables ----
  coffeeTable() {
    const { m, l } = this;
    const g = this.g("Coffee table", this.blob(1.7, 1.3));
    if (l.round > 0.7) {
      g.add(this.cyl(0.42, 0.42, 0.045, m.stone(l), -0.12, 0.34), l.legs === "none" ? this.cyl(0.2, 0.27, 0.34, m.stone(l), -0.12, 0) : this.cyl(0.3, 0.3, 0.34, this.fluted(), -0.12, 0));
      g.add(this.cyl(0.25, 0.25, 0.035, m.wood(l.wood), 0.42, 0.24, 0.2), this.cyl(0.16, 0.18, 0.24, m.wood(l.wood), 0.42, 0, 0.2));
    } else if (l.legs === "metal") g.add(this.box(1.15, 0.045, 0.62, m.wood(l.wood), 0, 0.34), this.box(1.1, 0.02, 0.57, m.metal(l), 0, 0.12), ...this.legs(1.15, 0.62, 0.34, 0.03));
    else g.add(this.box(1.15, 0.05, 0.6, m.wood(l.wood), 0, l.legs === "plinth" ? 0.24 : 0.36, 0, 0.02), ...this.legs(1.15, 0.6, l.legs === "plinth" ? 0.24 : 0.36));
    const top = l.round > 0.7 ? 0.385 : l.legs === "plinth" ? 0.29 : l.legs === "metal" ? 0.385 : 0.41;
    g.add(this.put(this.books(3), -0.2, top, 0.05, 0.3), this.put(this.vase(0.2, true), 0.06, top, -0.12));
    return g;
  }
  private fluted() { return this.m.wood(this.l.wood, 6, 1); }
  diningTable(w = 2, d = 0.95) {
    const { m, l } = this;
    const g = this.g("Dining table", this.blob(w + 0.8, d + 0.9));
    if (l.round > 0.7) {
      const e = new THREE.Shape(); e.absellipse(0, 0, w / 2, d / 2, 0, Math.PI * 2, false, 0);
      g.add(this.slab(e, 0.045, l.stoneKind === "plain" ? m.wood(l.wood) : m.stone(l), 0.71, 0.018));
      for (const s of [-1, 1]) g.add(this.cyl(0.2, 0.24, 0.71, l.legs === "none" ? m.stone(l) : m.wood(l.wood, 6, 1), s * w * 0.22));
    } else g.add(this.box(w, 0.05, d, m.wood(l.wood), 0, 0.71, 0, 0.015), ...(l.legs === "plinth" ? [this.box(0.06, 0.71, d - 0.16, m.wood(l.wood), -w / 2 + 0.25), this.box(0.06, 0.71, d - 0.16, m.wood(l.wood), w / 2 - 0.25)] : this.legs(w, d, 0.71)));
    g.add(this.put(this.vase(0.26, true), 0.05, 0.76, 0));
    return g;
  }
  placeSetting() {
    const { m, l } = this;
    const c = m.paint("#f4f1ea", 0.35);
    return this.g("", this.cyl(0.13, 0.09, 0.014, c), this.cyl(0.095, 0.07, 0.014, m.paint(l.accent, 0.5), 0, 0.012), this.cyl(0.03, 0.022, 0.11, m.glass(), 0.17, 0, -0.1));
  }
  desk(w = 1.5) {
    const { m, l } = this;
    return this.g("Desk", this.blob(w + 0.5, 1.1), this.box(w, 0.035, 0.68, l.legs === "none" ? m.paint(l.wood, 0.15) : m.wood(l.wood), 0, 0.72, 0, 0.012 + l.round * 0.005), ...(l.legs === "plinth" || l.legs === "none" ? [this.box(0.04, 0.72, 0.62, m.wood(l.wood), -w / 2 + 0.04), this.box(0.42, 0.72, 0.6, m.wood(l.wood), w / 2 - 0.23)] : this.legs(w, 0.66, 0.72, 0.05)));
  }
  monitor(wide: boolean) {
    const { m, l } = this;
    const w = wide ? 0.95 : 0.6, h = wide ? 0.4 : 0.35, dark = m.paint("#141416", 0.4);
    const s = this.flat(this.mesh(new THREE.PlaneGeometry(w - 0.02, h - 0.02), m.screen(l, wide), [0, 0.36, 0.016]));
    return this.g("Monitor", this.box(w, h, 0.028, dark, 0, 0.36 - h / 2, 0, 0.008), s, this.cyl(0.016, 0.016, 0.2, dark, 0, 0, -0.04), this.box(0.24, 0.012, 0.17, dark, 0, 0, -0.02));
  }
  deskThings(gaming: boolean) {
    const { m, l } = this;
    const dark = m.paint(gaming ? "#17171b" : "#d9d7d2", 0.5);
    const g = this.g("", this.box(0.42, 0.02, 0.14, dark, 0, 0, 0.18), this.box(0.06, 0.025, 0.1, dark, 0.33, 0, 0.18, 0.012));
    if (gaming) {
      g.add(this.flat(this.box(0.4, 0.002, 0.12, m.glow(l.led ?? l.accent), 0, 0.02, 0.18)), this.box(0.9, 0.004, 0.36, m.paint("#101014"), 0.05, -0.002, 0.16));
      const pc = this.g("PC tower", this.box(0.2, 0.42, 0.42, m.paint("#121215", 0.3)));
      for (const y of [0.1, 0.22, 0.34]) pc.add(this.flat(this.mesh(new THREE.TorusGeometry(0.048, 0.007, 8, 32), m.glow(y === 0.22 ? l.led2 ?? l.accent : l.led ?? l.accent, 1.4), [0, y, 0.214])));
      g.add(this.put(pc, -0.78, 0, 0));
    } else g.add(this.put(this.books(3), -0.55, 0, 0.05, 0.2), this.put(this.tableLamp(0.4), 0.58, 0, -0.1));
    return g;
  }
  mediaUnit(w = 1.9) {
    const { m, l } = this;
    const lh = l.legs === "plinth" || l.legs === "none" ? 0.05 : 0.14;
    const body = l.legs === "none" ? m.paint(l.wood, 0.2) : m.wood(l.wood);
    const g = this.g("Media console", this.blob(w + 0.4, 0.8), this.box(w, 0.36, 0.4, body, 0, lh, 0, 0.012), ...this.legs(w, 0.4, lh, 0.08));
    for (let i = 1; i < 4; i++) g.add(this.box(0.004, 0.34, 0.004, m.paint("#0c0a08"), -w / 2 + (w * i) / 4, lh + 0.01, 0.2));
    g.add(this.put(this.vase(0.24, l.plants > 0), w / 2 - 0.22, lh + 0.36, 0), this.put(this.books(2), -w / 2 + 0.25, lh + 0.36, 0.02, 0.2));
    return g;
  }
  tv(w = 1.45) {
    const h = w * 0.5625;
    return this.g("TV", this.box(w, h, 0.035, this.m.paint("#0e0e10", 0.3), 0, 0, 0, 0.006), this.flat(this.mesh(new THREE.PlaneGeometry(w - 0.025, h - 0.025), this.evening || this.l.led2 ? this.m.screen(this.l, false) : this.m.paint("#15161a", 0.12), [0, h / 2, 0.019])));
  }
  shelving(w: number, h: number) {
    const { m, l } = this;
    const g = this.g("Bookshelf", this.blob(w + 0.3, 0.7));
    const wd = l.legs === "none" ? m.paint(l.wood, 0.2) : m.wood(l.wood), fr = l.legs === "metal" ? m.metal(l) : wd, n = Math.max(3, Math.round(h / 0.38));
    for (const x of [-w / 2, w / 2]) for (const z of l.legs === "metal" ? [-0.13, 0.13] : [0]) g.add(this.box(0.025, h, l.legs === "metal" ? 0.025 : 0.3, fr, x, 0, z, 0.003));
    for (let i = 0; i <= n; i++) {
      const y = 0.06 + ((h - 0.09) * i) / n;
      g.add(this.box(w, 0.024, 0.3, wd, 0, y, 0, 0.003));
      if (i === n) break;
      const k = i % 3;
      if (k !== 2) g.add(this.put(this.bookRow(w * 0.4, i), -w * 0.24, y + 0.024, 0));
      if (k !== 0) g.add(this.put(this.vase(0.2, k === 1 && l.plants > 0), w * 0.24, y + 0.024, 0));
      else g.add(this.put(this.books(3), w * 0.22, y + 0.024, 0, 0.1));
      if (k === 2) g.add(this.box(0.22, 0.17, 0.2, m.fabric(l.fabric2), -w * 0.22, y + 0.024, 0, 0.02));
    }
    return g;
  }
  private bookColor(i: number) { return this.m.paint([this.l.accent, "#e8e1d3", this.l.fabric2, "#3a3d44", "#b9a88c", "#7a3b2e"][i % 6], 0.8); }
  books(n: number) {
    const g = this.g("");
    let y = 0;
    for (let i = 0; i < n; i++) { const h = 0.022 + (i % 2) * 0.012; g.add(this.put(this.box(0.25 - i * 0.025, h, 0.18 - i * 0.012, this.bookColor(i + n), 0, 0, 0, 0.002), 0, y + h / 2, 0, i * 0.13)); y += h; }
    return g;
  }
  bookRow(w: number, seed: number) {
    const g = this.g("");
    let x = -w / 2, i = seed * 3;
    while (x < w / 2 - 0.03) { const t = 0.022 + ((i * 7) % 5) * 0.005, h = 0.19 + ((i * 5) % 7) * 0.011; g.add(this.box(t - 0.001, h, 0.16, this.bookColor(i), x + t / 2, 0, 0, 0.002)); x += t; i++; }
    return g;
  }

  // ---- decor ----
  vase(h: number, stems: boolean) {
    const { m, l } = this;
    const pts = [[0.001, 0], [0.32, 0], [0.5, 0.3], [0.42, 0.65], [0.2, 0.85], [0.24, 1]].map(([x, y]) => new THREE.Vector2(x * h * 0.72, y * h));
    const mat = this.m.paint(l.wall === "#2a2c35" ? "#4a4c58" : l.round > 0.9 ? l.accent : "#d9d0c1", 0.6);
    (mat as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    const g = this.g("Vase", this.mesh(new THREE.LatheGeometry(new THREE.SplineCurve(pts).getPoints(24), 36), mat));
    if (stems) for (let i = 0; i < 6; i++) {
      const a = i * 1.05, r = h * (0.35 + (i % 3) * 0.18), t = h * (1.9 + (i % 2) * 0.5);
      const e: V3 = [Math.cos(a) * r, t, Math.sin(a) * r];
      g.add(this.rod([0, h * 0.8, 0], e, 0.0025, m.paint("#7d6a4c")));
      for (let k = 0; k < 6; k++) { const f = 0.55 + k * 0.09; const p = this.mesh(new THREE.SphereGeometry(h * 0.07, 8, 6), m.paint(i % 2 ? "#8b9a76" : "#a9ae8c"), [e[0] * f + (k % 2 ? 1 : -1) * h * 0.05, h * 0.8 + (t - h * 0.8) * f, e[2] * f], [0.4, a + k, 0.7]); p.scale.set(1, 0.3, 0.6); g.add(p); }
    }
    return g;
  }
  plant(h = 1.5, kind = 0) {
    const { m, l } = this;
    const g = this.g("Plant", this.blob(0.8, 0.8));
    const pr = 0.15 + h * 0.035, ph = 0.2 + h * 0.08;
    g.add(this.cyl(pr, pr * 0.78, ph, m.paint(l.wall === "#2a2c35" ? "#15161a" : l.stone, 0.7)), this.cyl(pr * 0.93, pr * 0.93, 0.01, m.paint("#3a2a1e"), 0, ph - 0.004));
    const leafM = new THREE.MeshStandardMaterial({ color: kind ? "#5c7a4a" : "#3f6440", roughness: 0.55, side: THREE.DoubleSide });
    const s = new THREE.Shape();
    if (kind) { s.moveTo(0, 0); s.quadraticCurveTo(0.05, 0.5, 0, 1); s.quadraticCurveTo(-0.05, 0.5, 0, 0); }
    else { s.moveTo(0, 0); s.bezierCurveTo(0.34, 0.12, 0.3, 0.72, 0, 1); s.bezierCurveTo(-0.3, 0.72, -0.34, 0.12, 0, 0); }
    const geo = new THREE.ShapeGeometry(s, 10);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, -0.38 * p.getY(i) ** 2 + 0.5 * p.getX(i) ** 2 * (kind ? 0 : 1));
    geo.computeVertexNormals();
    const n = kind ? 34 : 20;
    const inst = new THREE.InstancedMesh(geo, leafM, n);
    inst.castShadow = inst.receiveShadow = true;
    const o = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const a = i * 2.4, f = (i + 0.5) / n;
      if (kind) { o.position.set(Math.cos(a) * 0.03, ph, Math.sin(a) * 0.03); o.rotation.set(0.15 + (1 - f) * 0.85, 0, 0); o.scale.setScalar((h - ph) * (0.72 + (i % 3) * 0.14)); }
      else {
        const y = ph + (h - ph) * (0.28 + f * 0.6), r = 0.05 + 0.1 * (1 - f);
        o.position.set(Math.cos(a) * r, y, Math.sin(a) * r); o.rotation.set(0.55 + (1 - f) * 0.7, 0, 0); o.scale.setScalar(h * (0.24 + (i % 3) * 0.03));
      }
      o.rotation.order = "YXZ"; o.rotation.y = Math.PI / 2 - a; o.rotation.x = Math.abs(o.rotation.x);
      o.updateMatrix(); inst.setMatrixAt(i, o.matrix);
    }
    g.add(inst);
    if (!kind) g.add(this.rod([0, ph, 0], [0.01, h * 0.85, 0], 0.012, m.paint("#6d5238")), this.rod([0.02, ph, 0.02], [0.06, h * 0.62, 0.05], 0.009, m.paint("#6d5238")));
    return g;
  }
  picture(w: number, h: number, i = 0) {
    const { m, l } = this;
    const fr = l.art === "arch" || l.art === "line" ? m.wood(l.wood) : m.metal(l);
    const g = this.g("Artwork", this.box(w, h, 0.03, fr, 0, -h / 2, 0.015, 0.004), this.flat(this.mesh(new THREE.PlaneGeometry(w - 0.035, h - 0.035), m.art(l, i), [0, 0, 0.0315])));
    return g;
  }
  mirror(w = 0.8, h = 1.8) {
    const { m, l } = this;
    const s = new THREE.Shape(); const r = l.round > 0.5 ? w / 2 : 0.03;
    s.moveTo(-w / 2, 0); s.lineTo(-w / 2, h - r); s.absarc(-w / 2 + r, h - r, r, Math.PI, Math.PI / 2, true); s.lineTo(w / 2 - r, h); s.absarc(w / 2 - r, h - r, r, Math.PI / 2, 0, true); s.lineTo(w / 2, 0);
    const glass = new THREE.MeshStandardMaterial({ color: "#dfe6e6", roughness: 0.02, metalness: 1, envMapIntensity: 2.2 });
    const f = this.mesh(new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.006 }), m.metal(l));
    return this.g("Mirror", f, this.flat(this.mesh(new THREE.ShapeGeometry(s, 30), glass, [0, 0, 0.0275])));
  }
  floorLamp() {
    const { m, l, evening } = this;
    const mt = m.metal(l), shade = new THREE.MeshStandardMaterial({ color: "#fff3df", emissive: "#ffc98a", emissiveIntensity: evening ? 1.5 : 0.2, side: THREE.DoubleSide });
    const g = this.g("Floor lamp", this.blob(0.6, 0.6));
    if (l.round > 0.6 && l.pendant !== "paper") {
      const c = new THREE.CatmullRomCurve3([[0, 0.03, 0], [0, 1.2, 0], [0.12, 1.75, 0], [0.5, 1.95, 0], [0.85, 1.72, 0]].map((v) => new THREE.Vector3(...(v as V3))));
      g.add(this.cyl(0.17, 0.17, 0.035, m.stone(l)), this.mesh(new THREE.TubeGeometry(c, 50, 0.011, 10), mt), this.sphere(0.13, shade, 0.85, 1.6));
    } else if (l.pendant === "paper") g.add(this.cyl(0.17, 0.17, 1.15, shade, 0, 0.08), this.cyl(0.19, 0.19, 0.03, m.wood(l.wood), 0, 0.05), this.cyl(0.18, 0.18, 0.02, m.wood(l.wood), 0, 1.23));
    else {
      for (let i = 0; i < 3; i++) { const a = i * 2.094; g.add(this.rod([0, 1.4, 0], [Math.cos(a) * 0.27, 0, Math.sin(a) * 0.27], 0.011, l.legs === "metal" ? mt : m.wood(l.wood))); }
      g.add(this.mesh(new THREE.CylinderGeometry(0.17, 0.24, 0.32, 40, 1, true), shade, [0, 1.52, 0]));
    }
    return g;
  }
  /** Hangs from y = 0 downwards. */
  pendant(span = 1) {
    const { m, l, evening } = this;
    const mt = m.metal(l), lit = new THREE.MeshStandardMaterial({ color: "#fff6e8", emissive: "#ffd3a0", emissiveIntensity: evening ? 1.8 : 0.45, roughness: 0.6, side: THREE.DoubleSide });
    const g = this.g("Pendant light");
    const wire = (x: number, y: number, z = 0) => this.rod([x, 0, z], [x, -y, z], 0.0035, m.paint("#1a1a1a"));
    switch (l.pendant) {
      case "globe": g.add(wire(0, 0.5), this.cyl(0.03, 0.03, 0.06, mt, 0, -0.55), this.sphere(0.17, lit, 0, -0.7)); break;
      case "cluster":
        for (const [x, y, z, r] of [[-0.28, 0.5, 0, 0.1], [0, 0.72, 0.12, 0.13], [0.26, 0.42, -0.06, 0.085], [0.12, 0.98, -0.1, 0.07]] as number[][]) g.add(wire(x * span, y, z), this.cyl(0.022, 0.022, 0.05, mt, x * span, -y - 0.05, z), this.sphere(r, lit, x * span, -y - 0.04 - r, z));
        g.add(this.box(0.8 * span, 0.03, 0.12, mt, 0, -0.03));
        break;
      case "paper": {
        const p = this.sphere(0.27, lit, 0, -0.72); p.scale.y = 0.82; g.add(wire(0, 0.5), p);
        for (let i = -3; i <= 3; i++) { const y = i * 0.055, r = Math.sqrt(1 - (y / 0.222) ** 2) * 0.271; g.add(this.mesh(new THREE.TorusGeometry(r, 0.0018, 6, 48), m.paint("#cbb894"), [0, -0.72 + y, 0], [Math.PI / 2, 0, 0])); }
        break;
      }
      case "cone": g.add(wire(0, 0.6), this.mesh(new THREE.CylinderGeometry(0.03, 0.22, 0.2, 40, 1, true), m.paint(l.fabric2, 0.5), [0, -0.68, 0]), this.sphere(0.05, lit, 0, -0.73)); (g.children[1] as THREE.Mesh<any, THREE.MeshStandardMaterial>).material.side = THREE.DoubleSide; break;
      case "bulbs":
        g.add(this.rod([-0.6 * span, -0.35, 0], [0.6 * span, -0.35, 0], 0.014, mt), wire(-0.5 * span, 0.35), wire(0.5 * span, 0.35));
        for (const x of [-0.45, -0.15, 0.15, 0.45]) g.add(this.cyl(0.018, 0.018, 0.09, mt, x * span, -0.46), this.sphere(0.05, lit, x * span, -0.51));
        break;
      case "ring": g.add(wire(-0.3, 0.5), wire(0.3, 0.5), this.mesh(new THREE.TorusGeometry(0.42, 0.018, 12, 80), new THREE.MeshBasicMaterial({ color: new THREE.Color(l.led ?? "#fff0dc").multiplyScalar(evening ? 1.5 : 1) }), [0, -0.52, 0], [Math.PI / 2, 0, 0])); break;
      case "bare": g.add(wire(0, 0.3), this.cyl(0.02, 0.02, 0.05, m.paint("#eee"), 0, -0.33), this.sphere(0.035, lit, 0, -0.36)); break;
    }
    g.traverse((o) => { o.castShadow = false; });
    return g;
  }
  curtain(w: number, h: number, color: string, folds = 6) {
    const geo = new THREE.PlaneGeometry(w, h, folds * 10, 6), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const t = (p.getX(i) / w + 0.5) * folds * Math.PI * 2; p.setZ(i, Math.sin(t) * 0.045 + Math.sin(t * 0.37 + p.getY(i)) * 0.014); }
    geo.computeVertexNormals();
    const mat = this.m.fabric(color) as THREE.MeshPhysicalMaterial;
    mat.side = THREE.DoubleSide;
    return this.mesh(geo, mat, [0, h / 2, 0]);
  }
  rug(w: number, d: number, round: boolean) {
    const { m, l } = this;
    const o = round ? this.cyl(w / 2, w / 2, 0.016, m.rug(l, 1, 1), 0, 0, 0, 72) : this.box(w, 0.016, d, m.rug(l, w, d), 0, 0, 0, 0.006);
    o.castShadow = false;
    const g = this.g("Rug", o);
    if (!round) {
      // RoundedBox UVs stretch the pattern on top; lay the pattern on its own plane.
      const top = this.mesh(new THREE.PlaneGeometry(w - 0.01, d - 0.01), m.rug(l, w, d), [0, 0.0172, 0], [-Math.PI / 2, 0, 0]);
      top.castShadow = false;
      g.add(top);
    }
    return g;
  }
  hexLights() {
    const { m, l } = this;
    const g = this.g("Light panels"), r = 0.13, geo = new THREE.CylinderGeometry(r, r, 0.02, 6);
    const pts = [[0, 0], [1, 0], [0.5, 1], [1.5, 1], [2, 0], [2.5, 1], [-0.5, 1], [3, 0]];
    pts.forEach(([x, y], i) => {
      const c = new THREE.Color(l.led ?? "#fff").lerp(new THREE.Color(l.led2 ?? "#fff"), i / 7);
      g.add(this.flat(this.mesh(geo, m.glow(`#${c.getHexString()}`, 1.2), [(x - 1.25) * r * 1.82, y * r * 1.58, 0.012], [Math.PI / 2, 0, 0])));
    });
    g.add(this.halo(1.7, l.led ?? "#fff", 0.3, [0, 0.1, 0.004]));
    return g;
  }

  // ---- kitchen ----
  kitchenRun(w: number, h: number, tall: boolean) {
    const { m, l } = this;
    const front = l.legs === "none" ? m.paint(l.wood, 0.15) : l.id === "plain" ? m.paint("#cbb999", 0.7) : ["#f0efec", "#f2f1ed"].includes(l.wall) ? m.paint(l.accentWall, 0.55) : m.wood(l.wood);
    const g = this.g("Kitchen units"), n = Math.round(w / 0.6), u = w / n, dark = m.paint("#131312");
    g.add(this.box(w, 0.1, 0.52, dark, 0, 0, -0.02), this.box(w, 0.76, 0.58, dark, 0, 0.1, 0));
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + u * (i + 0.5);
      if (i === Math.floor(n / 2)) { g.add(this.box(u - 0.006, 0.6, 0.02, m.paint("#101113", 0.12), x, 0.15, 0.3), this.box(u - 0.1, 0.014, 0.025, m.metal(l), x, 0.68, 0.33), this.box(u - 0.006, 0.1, 0.02, front, x, 0.76, 0.3)); continue; }
      for (const [y, hh] of i % 2 ? [[0.11, 0.36], [0.48, 0.38]] : [[0.11, 0.75]]) g.add(this.box(u - 0.006, hh, 0.02, front, x, y, 0.3, 0.002), this.box(i % 2 ? 0.2 : 0.012, i % 2 ? 0.012 : 0.2, 0.018, m.metal(l), i % 2 ? x : x + u / 2 - 0.05, y + hh - (i % 2 ? 0.07 : 0.27), 0.318));
    }
    g.add(this.box(w + 0.02, 0.035, 0.63, m.stone(l), 0, 0.86, 0.01, 0.004));
    if (tall) g.add(this.box(w, 0.52, 0.015, m.stone(l), 0, 0.895, -0.29, 0.002));
    const hob = -w / 2 + u * (Math.floor(n / 2) + 0.5);
    g.add(this.box(0.58, 0.006, 0.5, m.paint("#0b0b0c", 0.08), hob, 0.896, 0.01));
    const sx = hob + u * (hob > 0.3 ? -2 : 1.7);
    g.add(this.box(0.5, 0.004, 0.38, m.metal(l), sx, 0.8955, 0.02), this.rod([sx, 0.9, -0.2], [sx, 1.2, -0.2], 0.012, m.metal(l)), this.rod([sx, 1.2, -0.2], [sx, 1.2, 0], 0.012, m.metal(l)), this.rod([sx, 1.2, 0], [sx, 1.13, 0], 0.012, m.metal(l)));
    if (tall) {
      const uh = Math.min(0.8, h - 1.5);
      for (let i = 0; i < n; i++) { const x = -w / 2 + u * (i + 0.5); if (i === Math.floor(n / 2)) { g.add(this.box(u, uh, 0.33, m.metal(l), x, 1.42 + 0.06, -0.13)); continue; }
        if (l.legs === "metal" && l.treatment === "brick") continue;
        g.add(this.box(u, uh, 0.32, dark, x, 1.42, -0.14), this.box(u - 0.006, uh - 0.006, 0.02, front, x, 1.423, 0.03, 0.002)); }
      if (l.treatment === "brick") for (const s of [-1, 1]) { g.add(this.box(w / 2 - u * 0.7, 0.04, 0.26, m.wood(l.wood), s * (w / 4 + u * 0.3), 1.55, -0.16)); for (let i = -1; i < 2; i++) g.add(this.put(this.vase(0.16, false), s * (w / 4 + u * 0.3) + i * 0.25, 1.59, -0.16)); }
      if (l.led || this.evening) g.add(this.flat(this.box(w - 0.05, 0.008, 0.015, m.glow(l.led ?? "#ffd9a8", 1.3), 0, 1.41, 0)), (() => { const o = this.flat(this.mesh(new THREE.PlaneGeometry(w, 0.5), m.halo(l.led ?? "#ffd9a8", 0.4, "wash"), [0, 1.16, -0.278], [0, 0, Math.PI])); return o; })());
    }
    g.add(this.put(this.vase(0.2, true), w / 2 - 0.3, 0.895, -0.05), this.put(this.box(0.3, 0.42, 0.02, m.wood("#a8794c"), 0, 0, 0, 0.02), sx - 0.6, 1.1, -0.24, 0, -0.1));
    return g;
  }
  fridge(h: number) {
    const { m, l } = this;
    const f = l.legs === "none" ? m.paint(l.wood, 0.15) : ["#f0efec", "#f2f1ed"].includes(l.wall) ? m.paint(l.accentWall, 0.55) : l.id === "plain" ? m.paint("#e9e9e6", 0.4) : m.wood(l.wood);
    return this.g("Fridge", this.box(0.7, h, 0.62, m.paint("#131312"), 0, 0, 0), this.box(0.69, h * 0.62, 0.02, f, 0, h * 0.37, 0.32, 0.003), this.box(0.69, h * 0.35, 0.02, f, 0, 0.05, 0.32, 0.003), this.box(0.014, 0.5, 0.02, m.metal(l), -0.29, h * 0.42, 0.34));
  }
  island(w: number) {
    const { m, l } = this;
    const body = l.legs === "none" ? m.paint(l.wood, 0.15) : l.stoneKind === "plain" ? m.paint(l.accentWall, 0.55) : m.wood(l.wood, 5, 1);
    return this.g("Island", this.blob(w + 0.7, 1.6), this.box(w - 0.06, 0.86, 0.6, body, 0, 0, -0.1, 0.01), this.box(w, 0.05, 0.95, m.stone(l), 0, 0.86, 0, 0.012), this.put(this.vase(0.24, true), -w * 0.28, 0.91, 0), this.put(this.bowl(), w * 0.2, 0.91, -0.1));
  }
  bowl() {
    const { m, l } = this;
    const g = this.g("", this.cyl(0.16, 0.07, 0.07, m.paint("#e6dccb", 0.5)));
    for (let i = 0; i < 5; i++) g.add(this.sphere(0.042, m.paint(i % 2 ? "#d98a2b" : l.accent, 0.5), Math.cos(i * 1.3) * 0.07, 0.085, Math.sin(i * 1.3) * 0.07));
    return g;
  }
  sideboard(w: number) {
    const g = this.mediaUnit(w);
    g.name = "Sideboard";
    g.scale.y = 1.45;
    return g;
  }
  clutter() {
    const { m } = this;
    const b = m.paint("#b08d62", 0.9);
    return this.g("Boxes", this.blob(1, 0.9), this.box(0.5, 0.36, 0.4, b), this.put(this.box(0.4, 0.28, 0.34, b), 0.04, 0.5, 0.02, 0.35), this.box(0.36, 0.3, 0.3, b, 0.46, 0, 0.1));
  }
}
