import * as THREE from "three";
import type { FloorId } from "../../shared/catalog";
import type { Look } from "./look";

// Every surface texture is painted on a canvas at runtime, so the engine ships no image files.

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

type Paint = (g: CanvasRenderingContext2D, w: number, h: number, r: () => number) => void;

export class Materials {
  private cache = new Map<string, THREE.Material>();
  private tex = new Map<string, THREE.CanvasTexture>();
  constructor(private maxAniso: number) {}

  dispose() {
    this.cache.forEach((m) => m.dispose());
    this.tex.forEach((t) => t.dispose());
    this.cache.clear();
    this.tex.clear();
  }

  private mat<T extends THREE.Material>(key: string, make: () => T): T {
    let m = this.cache.get(key) as T | undefined;
    if (!m) this.cache.set(key, (m = make()));
    return m;
  }

  canvas(key: string, w: number, h: number, paint: Paint, srgb = true): THREE.CanvasTexture {
    let t = this.tex.get(key);
    if (!t) {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      let s = 7;
      for (const ch of key) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
      paint(c.getContext("2d")!, w, h, rng(s));
      t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = this.maxAniso;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      this.tex.set(key, t);
    }
    return t;
  }

  private tiled(t: THREE.CanvasTexture, key: string, rx: number, ry: number) {
    const k = `${key}@${rx.toFixed(2)}x${ry.toFixed(2)}`;
    let c = this.tex.get(k);
    if (!c) {
      c = t.clone();
      c.repeat.set(rx, ry);
      c.needsUpdate = true;
      this.tex.set(k, c);
    }
    return c;
  }

  paint(color: string, rough = 0.9) {
    return this.mat(`paint${color}${rough}`, () => new THREE.MeshStandardMaterial({ color, roughness: rough }));
  }

  metal(l: Look) {
    return this.mat(`metal${l.metal}${l.metalRough}`, () => new THREE.MeshStandardMaterial({ color: l.metal, roughness: l.metalRough, metalness: 0.92 }));
  }

  glass() {
    return this.mat("glass", () => new THREE.MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.05, transparent: true, opacity: 0.18, metalness: 0, depthWrite: false }));
  }

  glow(color: string, strength = 1) {
    return this.mat(`glow${color}${strength}`, () => {
      const c = new THREE.Color(color).multiplyScalar(strength);
      return new THREE.MeshBasicMaterial({ color: c, toneMapped: strength <= 1 });
    });
  }

  fabric(color: string, knit = false) {
    return this.mat(`fab${color}${knit}`, () => {
      const bump = this.canvas(
        knit ? "knit" : "weave", 256, 256,
        (g, w, h, r) => {
          g.fillStyle = "#808080";
          g.fillRect(0, 0, w, h);
          if (knit) {
            for (let y = 0; y < h; y += 16)
              for (let x = 0; x < w; x += 16) {
                const s = 150 + r() * 80;
                g.strokeStyle = `rgb(${s},${s},${s})`;
                g.lineWidth = 6;
                g.beginPath();
                g.moveTo(x, y);
                g.quadraticCurveTo(x + 2, y + 10, x + 8, y + 14);
                g.quadraticCurveTo(x + 14, y + 10, x + 16, y);
                g.stroke();
              }
          } else
            for (let i = 0; i < 26000; i++) {
              const s = 80 + r() * 120;
              g.fillStyle = `rgba(${s},${s},${s},.6)`;
              const o = r() > 0.5;
              g.fillRect(r() * w, r() * h, o ? 4 : 1.2, o ? 1.2 : 4);
            }
        }, false);
      const b = this.tiled(bump, knit ? "knit" : "weave", knit ? 2 : 3, knit ? 2 : 3);
      return new THREE.MeshPhysicalMaterial({ color, roughness: 1, bumpMap: b, bumpScale: knit ? 3 : 0.8, sheen: new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }).l < 0.25 ? 0.08 : 0.4, sheenRoughness: 0.7, sheenColor: new THREE.Color(color).lerp(new THREE.Color("#fff"), 0.4) });
    });
  }

  wood(color: string, rx = 1, ry = 1) {
    return this.mat(`wood${color}${rx}${ry}`, () => {
      const t = this.canvas(`wood${color}`, 512, 512, (g, w, h, r) => this.grain(g, 0, 0, w, h, color, r));
      return new THREE.MeshStandardMaterial({ map: this.tiled(t, `wood${color}`, rx, ry), roughness: 0.55 });
    });
  }

  private grain(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, r: () => number, vertical = false) {
    const c = new THREE.Color(color);
    const shade = (k: number, a: number) => {
      const d = c.clone().multiplyScalar(k).convertLinearToSRGB();
      d.setRGB(Math.min(1, d.r), Math.min(1, d.g), Math.min(1, d.b));
      return `rgba(${(d.r * 255) | 0},${(d.g * 255) | 0},${(d.b * 255) | 0},${a})`;
    };
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.fillStyle = shade(0.86 + r() * 0.3, 1);
    g.fillRect(x, y, w, h);
    const across = vertical ? w : h;
    const along = vertical ? h : w;
    const n = Math.max(10, across / 3);
    for (let i = 0; i < n; i++) {
      const p = r() * across;
      const amp = 1 + r() * 4;
      const ph = r() * 6;
      g.strokeStyle = shade(r() > 0.45 ? 0.62 : 1.25, 0.1 + r() * 0.2);
      g.lineWidth = 0.5 + r() * 1.8;
      g.beginPath();
      for (let s = 0; s <= along; s += 24) {
        const q = p + Math.sin(s / 90 + ph) * amp;
        const px = vertical ? x + q : x + s;
        const py = vertical ? y + s : y + q;
        if (s) g.lineTo(px, py);
        else g.moveTo(px, py);
      }
      g.stroke();
    }
    g.restore();
  }

  stone(l: Look, tile = 1) {
    return this.mat(`stone${l.stone}${l.stoneKind}${tile}`, () => {
      if (l.stoneKind === "plain") return new THREE.MeshStandardMaterial({ color: l.stone, roughness: 0.5 });
      const key = `${l.stoneKind}${l.stone}`;
      const t = l.stoneKind === "marble" ? this.canvas(key, 1024, 1024, (g, w, h, r) => marble(g, w, h, r, l.stone)) : this.canvas(key, 512, 512, (g, w, h, r) => concrete(g, w, h, r, l.stone));
      return new THREE.MeshStandardMaterial({ map: this.tiled(t, key, tile, tile), roughness: l.stoneKind === "marble" ? 0.18 : 0.75 });
    });
  }

  brick(color: string, w: number, h: number) {
    const paint = (bump: boolean): Paint => (g, W, H, r) => {
      g.fillStyle = bump ? "#303030" : "#b3aba0";
      g.fillRect(0, 0, W, H);
      const rows = 16, cols = 6, bh = H / rows, bw = W / cols;
      const c = new THREE.Color(color).convertLinearToSRGB();
      for (let y = 0; y < rows; y++)
        for (let x = -1; x < cols; x++) {
          const k = 0.75 + r() * 0.5;
          const ox = y % 2 ? bw / 2 : 0;
          g.fillStyle = bump ? `rgb(${170 + r() * 60},0,0)` : `rgb(${c.r * 255 * k},${c.g * 255 * k},${c.b * 255 * k})`;
          if (bump) { const s = 170 + r() * 60; g.fillStyle = `rgb(${s},${s},${s})`; }
          g.fillRect(x * bw + ox + 4, y * bh + 4, bw - 8, bh - 8);
          if (y % 2 && x === -1) g.fillRect((cols - 1) * bw + ox + 4, y * bh + 4, bw - 8, bh - 8);
        }
      for (let i = 0; i < 9000; i++) {
        g.fillStyle = r() > 0.5 ? "rgba(0,0,0,.09)" : "rgba(255,255,255,.08)";
        g.fillRect(r() * W, r() * H, 1 + r() * 4, 1 + r() * 4);
      }
    };
    const m = this.canvas(`brick${color}`, 1024, 1024, paint(false));
    const b = this.canvas("brickbump", 1024, 1024, paint(true), false);
    const rx = w / 1.5, ry = h / 1.2;
    return this.mat(`brick${color}${rx}${ry}`, () => new THREE.MeshStandardMaterial({ map: this.tiled(m, `brick${color}`, rx, ry), bumpMap: this.tiled(b, "brickbump", rx, ry), bumpScale: 4, roughness: 0.92 }));
  }

  floor(id: FloorId, w: number, d: number) {
    return this.mat(`floor${id}${w}${d}`, () => {
      const S = 1024;
      const planks = (color: string, rough: number) => {
        // One tile covers 2 m x 2 m of boards.
        const t = this.canvas(`f-${id}`, S, S, (g, W, H, r) => {
          const n = 11, ph = H / n;
          for (let y = 0; y < n; y++) {
            const off = r() * W;
            for (const x of [off - W, off]) this.grain(g, x, y * ph, W, ph, color, r);
            this.grain(g, off - W / 2.2, y * ph, W / 2.2, ph, color, r);
            g.fillStyle = "rgba(20,10,0,.4)";
            g.fillRect(0, y * ph, W, 1.6);
            for (const x of [off, off - W / 2.2]) g.fillRect((x + W) % W, y * ph, 1.6, ph);
          }
        });
        return new THREE.MeshStandardMaterial({ map: this.tiled(t, `f-${id}`, w / 2, d / 2), roughness: rough });
      };
      switch (id) {
        case "oak": return planks("#b98a5a", 0.55);
        case "pale-oak": return planks("#dcc39d", 0.6);
        case "walnut": return planks("#5e4230", 0.45);
        case "herringbone": {
          const t = this.canvas("f-herr", S, S, (g, W, H, r) => {
            const u = W / 8;
            for (let i = -10; i < 20; i++)
              for (let j = -10; j < 20; j++) {
                const draw = (x: number, y: number, bw: number, bh: number, v: boolean) => {
                  if (x > W || y > H || x + bw < 0 || y + bh < 0) return;
                  const q = rng(((((x % W) + W) % W) * 73 + (((y % H) + H) % H) * 179 + (v ? 7 : 3)) | 0);
                  q(); q();
                  this.grain(g, x, y, bw, bh, "#9c6f48", q, v);
                  g.strokeStyle = "rgba(25,12,0,.5)";
                  g.lineWidth = 1.5;
                  g.strokeRect(x, y, bw, bh);
                };
                const x = i * u + j * u, y = i * u - j * u;
                draw(x, y, u * 2, u, false);
                draw(x, y + u, u, u * 2, true);
                void r;
              }
          });
          const c = this.tiled(t, "f-herr", w / 1.1, d / 1.1);
          return new THREE.MeshStandardMaterial({ map: c, roughness: 0.42 });
        }
        case "marble": {
          const t = this.canvas("f-marble", S, S, (g, W, H, r) => { marble(g, W, H, r, "#eceae6"); g.strokeStyle = "rgba(0,0,0,.15)"; g.lineWidth = 3; g.strokeRect(0, 0, W, H); });
          return new THREE.MeshStandardMaterial({ map: this.tiled(t, "f-marble", w / 1.2, d / 1.2), roughness: 0.15 });
        }
        case "concrete": {
          const t = this.canvas("f-conc", S, S, (g, W, H, r) => concrete(g, W, H, r, "#a3a19d"));
          return new THREE.MeshStandardMaterial({ map: this.tiled(t, "f-conc", w / 4, d / 4), roughness: 0.5 });
        }
        case "gloss": return new THREE.MeshStandardMaterial({ color: "#e7ecf0", roughness: 0.12, metalness: 0.05 });
        case "tatami": {
          const t = this.canvas("f-tat", S, S, (g, W, H, r) => {
            g.fillStyle = "#cdbf8e";
            g.fillRect(0, 0, W, H);
            for (let y = 0; y < H; y += 3) { g.fillStyle = `rgba(${90 + r() * 60},${80 + r() * 50},30,${0.1 + r() * 0.16})`; g.fillRect(0, y, W, 1.5); }
            g.fillStyle = "#4b5340";
            g.fillRect(0, 0, W, 22);
            g.fillRect(0, H / 2 - 11, W, 22);
            g.fillStyle = "rgba(0,0,0,.35)";
            g.fillRect(0, 0, 2, H);
          });
          return new THREE.MeshStandardMaterial({ map: this.tiled(t, "f-tat", w / 1.8, d / 1.8), roughness: 0.85 });
        }
        case "carpet": {
          const t = this.canvas("f-carp", 512, 512, (g, W, H, r) => {
            g.fillStyle = "#a89d8c";
            g.fillRect(0, 0, W, H);
            for (let i = 0; i < 40000; i++) { g.fillStyle = r() > 0.5 ? "rgba(255,245,225,.16)" : "rgba(40,30,15,.14)"; g.fillRect(r() * W, r() * H, 2, 2); }
          });
          return new THREE.MeshStandardMaterial({ map: this.tiled(t, "f-carp", w, d), roughness: 1, bumpMap: this.tiled(t, "f-carp", w, d), bumpScale: 1.5 });
        }
      }
    });
  }

  rug(l: Look, w: number, d: number) {
    const { color, color2, kind } = l.rug;
    return this.mat(`rug${color}${color2}${kind}${w}${d}`, () => {
      const t = this.canvas(`rug${color}${color2}${kind}`, 1024, 700, (g, W, H, r) => {
        g.fillStyle = color;
        g.fillRect(0, 0, W, H);
        g.strokeStyle = g.fillStyle = color2;
        if (kind === "border") { g.lineWidth = 14; g.strokeRect(46, 46, W - 92, H - 92); g.lineWidth = 4; g.strokeRect(72, 72, W - 144, H - 144); }
        if (kind === "lines") { g.lineWidth = 5; for (let i = -10; i < 24; i++) { g.beginPath(); g.moveTo(i * 80, 0); g.lineTo(i * 80 + H, H); g.moveTo(i * 80 + H, 0); g.lineTo(i * 80, H); g.stroke(); } }
        if (kind === "abstract") {
          g.globalAlpha = 0.9; g.beginPath(); g.ellipse(W * 0.3, H * 0.42, W * 0.2, H * 0.3, 0.5, 0, 7); g.fill();
          g.globalAlpha = 0.45; g.beginPath(); g.ellipse(W * 0.68, H * 0.62, W * 0.24, H * 0.25, -0.4, 0, 7); g.fill();
          g.globalAlpha = 1; g.lineWidth = 6; g.beginPath(); g.moveTo(0, H * 0.8); g.bezierCurveTo(W * 0.3, H * 0.5, W * 0.6, H, W, H * 0.25); g.stroke();
        }
        if (kind === "knit") for (let y = 40; y < H; y += 110) { g.lineWidth = 9; g.beginPath(); for (let x = 0; x <= W; x += 32) g.lineTo(x, y + ((x / 32) % 2 ? 26 : 0)); g.stroke(); }
        g.globalAlpha = 1;
        for (let i = 0; i < 60000; i++) { g.fillStyle = r() > 0.5 ? "rgba(255,255,255,.1)" : "rgba(0,0,0,.09)"; g.fillRect(r() * W, r() * H, 2, 3); }
      });
      return new THREE.MeshStandardMaterial({ map: t, roughness: 1 });
    });
  }

  art(l: Look, i: number) {
    const kind = l.art === "none" ? "abstract" : l.art;
    return this.mat(`art${kind}${l.accent}${l.fabric2}${i}`, () => {
      const t = this.canvas(`art${kind}${l.accent}${l.fabric2}${i}`, 512, 680, (g, W, H, r) => {
        const cs = [l.accent, l.fabric2, l.fabric, l.wood];
        g.fillStyle = kind === "neon" ? "#101117" : "#f3eee4";
        g.fillRect(0, 0, W, H);
        if (kind === "abstract") {
          for (let k = 0; k < 6; k++) {
            g.fillStyle = cs[(k + i) % 4];
            g.globalAlpha = 0.82;
            const cx = W * (0.2 + r() * 0.6), cy = H * (0.15 + r() * 0.7), R = 60 + r() * 130;
            g.beginPath();
            for (let a = 0; a < 6.3; a += 0.7) g.lineTo(cx + Math.cos(a) * R * (0.6 + r() * 0.7), cy + Math.sin(a) * R * (0.6 + r() * 0.7));
            g.fill();
          }
        } else if (kind === "line") {
          g.strokeStyle = "#2c2a28"; g.lineWidth = 5; g.lineCap = "round";
          g.beginPath(); g.moveTo(W * 0.5, H * 0.86); g.bezierCurveTo(W * 0.44, H * 0.6, W * 0.66, H * 0.46, W * 0.5, H * 0.15); g.stroke();
          for (let k = 0; k < 7; k++) { const y = H * (0.25 + k * 0.08), s = k % 2 ? 1 : -1; g.beginPath(); g.moveTo(W * 0.53, y); g.quadraticCurveTo(W * (0.53 + s * 0.16), y - 60, W * (0.53 + s * 0.24), y - 18); g.quadraticCurveTo(W * (0.53 + s * 0.14), y + 10, W * 0.53, y); g.stroke(); }
        } else if (kind === "arch") {
          [0.4, 0.29, 0.18].forEach((R, k) => { g.fillStyle = cs[(k + i) % 4]; g.beginPath(); g.arc(W / 2, H * 0.52, W * R, Math.PI, 0); g.lineTo(W / 2 + W * R, H * 0.84); g.lineTo(W / 2 - W * R, H * 0.84); g.fill(); });
          g.fillStyle = l.accent; g.beginPath(); g.arc(W * 0.72, H * 0.17, 44, 0, 7); g.fill();
        } else if (kind === "photo") {
          const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "#cfcac3"); gr.addColorStop(1, "#8d877f"); g.fillStyle = gr; g.fillRect(0, 0, W, H);
          for (let k = 0; k < 12; k++) { const bh = H * (0.2 + r() * 0.5); g.fillStyle = `rgba(28,28,30,${0.45 + r() * 0.5})`; g.fillRect(k * 44, H - bh, 30 + r() * 24, bh); }
        } else {
          g.lineWidth = 9; g.shadowBlur = 40;
          [l.led ?? l.accent, l.led2 ?? "#22d3ff"].forEach((c, k) => { g.strokeStyle = g.shadowColor = c; g.beginPath(); g.moveTo(W * 0.5, H * (0.2 + k * 0.12)); g.lineTo(W * 0.82, H * (0.68 + k * 0.08)); g.lineTo(W * 0.18, H * (0.68 + k * 0.08)); g.closePath(); g.stroke(); });
        }
      });
      return kind === "neon" ? new THREE.MeshBasicMaterial({ map: t }) : new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 });
    });
  }

  screen(l: Look, wide: boolean) {
    return this.mat(`screen${l.accent}${wide}`, () => {
      const t = this.canvas(`screen${l.accent}${wide}`, 1024, wide ? 430 : 576, (g, W, H) => {
        const gr = g.createLinearGradient(0, 0, W, H);
        gr.addColorStop(0, "#0d1530"); gr.addColorStop(0.5, l.led ?? "#2d4a6b"); gr.addColorStop(1, l.led2 ?? "#e0a36a");
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
        g.fillStyle = "rgba(255,240,220,.9)"; g.beginPath(); g.arc(W * 0.66, H * 0.42, H * 0.13, 0, 7); g.fill();
        for (let k = 0; k < 4; k++) { g.fillStyle = `rgba(8,10,24,${0.35 + k * 0.17})`; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 16) g.lineTo(x, H * (0.52 + k * 0.1) + Math.sin(x / (70 + k * 30) + k * 2) * 24 + Math.sin(x / 27 + k) * 9); g.lineTo(W, H); g.fill(); }
      });
      return new THREE.MeshBasicMaterial({ map: t });
    });
  }

  /** Soft dark gradient used for contact shadows. */
  shade(kind: "edge" | "blob") {
    return this.mat(`shade${kind}`, () => {
      const t = this.canvas(`shade${kind}`, 128, 128, (g, W, H) => {
        const gr = kind === "edge" ? g.createLinearGradient(0, H, 0, 0) : g.createRadialGradient(W / 2, H / 2, 4, W / 2, H / 2, W / 2);
        const a = kind === "edge" ? 0.3 : 0.4;
        gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(0.35, `rgba(0,0,0,${a * 0.42})`); gr.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
      });
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, color: "#000", polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    });
  }

  /** Additive light spill, for LED strips and lamps. */
  halo(color: string, opacity: number, kind: "radial" | "wash" = "radial") {
    return this.mat(`halo${color}${opacity}${kind}`, () => {
      const t = this.canvas(`halo${kind}`, 128, 128, (g, W, H) => {
        const gr = kind === "radial" ? g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W / 2) : g.createLinearGradient(0, H, 0, 0);
        gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(255,255,255,.42)"); gr.addColorStop(0.6, "rgba(255,255,255,.1)"); gr.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
      });
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      return new THREE.MeshBasicMaterial({ map: t, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    });
  }

  sky(evening: boolean) {
    return this.mat(`sky${evening}`, () => {
      const t = this.canvas(`sky${evening}`, 256, 512, (g, W, H, r) => {
        const gr = g.createLinearGradient(0, 0, 0, H);
        if (evening) { gr.addColorStop(0, "#131c38"); gr.addColorStop(0.6, "#4a4a72"); gr.addColorStop(1, "#d98a5e"); }
        else { gr.addColorStop(0, "#bfdcf2"); gr.addColorStop(0.65, "#f3f7f8"); gr.addColorStop(1, "#dfe8dc"); }
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
        for (let k = 0; k < 40; k++) { g.fillStyle = evening ? "rgba(14,18,28,.55)" : "rgba(120,146,112,.22)"; g.beginPath(); g.arc(r() * W, H * (0.88 + r() * 0.16), 14 + r() * 34, 0, 7); g.fill(); }
        if (evening) for (let k = 0; k < 50; k++) { g.fillStyle = "rgba(255,210,140,.8)"; g.fillRect(r() * W, H * (0.84 + r() * 0.15), 2, 3); }
      });
      return new THREE.MeshBasicMaterial({ map: t });
    });
  }
}

function marble(g: CanvasRenderingContext2D, W: number, H: number, r: () => number, color: string) {
  g.fillStyle = color;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 26; i++) {
    let x = r() * W, y = r() * H;
    const a = 0.6 + r() * 0.5;
    g.strokeStyle = `rgba(${90 + r() * 50},${86 + r() * 40},${82 + r() * 30},${0.06 + r() * 0.24})`;
    g.lineWidth = 0.6 + r() * 3.5;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 26; k++) { x += Math.cos(a + (r() - 0.5) * 1.7) * 26; y += Math.sin(a + (r() - 0.5) * 1.7) * 26; g.lineTo(x, y); }
    g.stroke();
  }
}

function concrete(g: CanvasRenderingContext2D, W: number, H: number, r: () => number, color: string) {
  g.fillStyle = color;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 260; i++) {
    const x = r() * W, y = r() * H, R = 30 + r() * 130;
    const gr = g.createRadialGradient(x, y, 0, x, y, R);
    const c = r() > 0.5 ? "255,255,255" : "0,0,0";
    gr.addColorStop(0, `rgba(${c},.05)`); gr.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = gr;
    g.fillRect(x - R, y - R, R * 2, R * 2);
  }
  for (let i = 0; i < 5000; i++) { g.fillStyle = r() > 0.5 ? "rgba(255,255,255,.06)" : "rgba(0,0,0,.07)"; g.fillRect(r() * W, r() * H, 2, 2); }
}
