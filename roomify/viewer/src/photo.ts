import * as THREE from "three";

/**
 * Turns one photo plus its estimated depth map into geometry you can move around.
 * Pixels are pushed out along their camera rays. Where the depth jumps, the surface is cut,
 * and a softened background layer sits behind so the gaps do not show as holes.
 */
const FOV = 58;

function pixels(img: HTMLImageElement, w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, w, h);
  return { c, g, d: g.getImageData(0, 0, w, h) };
}

export function buildPhoto(color: HTMLImageElement, depth: HTMLImageElement) {
  const aspect = color.naturalWidth / color.naturalHeight;
  const long = 300;
  const gw = Math.round(aspect >= 1 ? long : long * aspect), gh = Math.round(aspect >= 1 ? long / aspect : long);
  const disp = pixels(depth, gw, gh).d.data;
  const N = gw * gh;
  // The model returns relative inverse depth: 255 is nearest. Map to a plausible 1.5 m .. 5.2 m room.
  const near = 1.5, far = 5.2;
  let q = new Float32Array(N);
  for (let i = 0; i < N; i++) q[i] = disp[i * 4] / 255;
  // Edge-preserving smoothing removes the 8-bit steps without rounding off furniture.
  for (let pass = 0; pass < 3; pass++) {
    const o = new Float32Array(N);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const i = y * gw + x;
      let sum = 0, n = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= gw || Y >= gh) continue;
        const j = Y * gw + X;
        if (Math.abs(q[j] - q[i]) < 0.022) { sum += q[j]; n++; }
      }
      o[i] = sum / n;
    }
    q = o;
  }
  // Flat surfaces are linear in inverse depth, so a real edge is a jump that its surroundings do not continue.
  const edge = new Uint8Array(N);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const i = y * gw + x;
    const test = (d: number, back: boolean, fwd: boolean) => {
      if (!fwd) return;
      const j = Math.abs(q[i + d] - q[i]);
      const around = Math.min(back ? Math.abs(q[i] - q[i - d]) : j, i + 2 * d < N ? Math.abs(q[i + 2 * d] - q[i + d]) : j);
      if (j > 0.085 && j > around * 2.2) edge[i] = edge[i + d] = 1;
    };
    test(1, x > 0, x < gw - 2);
    test(gw, y > 0, y < gh - 2);
  }
  const z = new Float32Array(N);
  for (let i = 0; i < N; i++) z[i] = 1 / (q[i] * (1 / near - 1 / far) + 1 / far);

  const th = Math.tan(((FOV / 2) * Math.PI) / 180);
  const [ty, tx] = aspect >= 1 ? [th / aspect, th] : [th, th * aspect];
  const mesh = (zz: Float32Array, tex: THREE.Texture, cut: boolean) => {
    const pos = new Float32Array(N * 3), uv = new Float32Array(N * 2), idx: number[] = [];
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const i = y * gw + x, u = x / (gw - 1), v = y / (gh - 1), d = zz[i];
      pos[i * 3] = (u * 2 - 1) * tx * d; pos[i * 3 + 1] = (1 - v * 2) * ty * d; pos[i * 3 + 2] = -d;
      uv[i * 2] = u; uv[i * 2 + 1] = 1 - v;
    }
    const ok = (a: number, b: number, c: number) => !cut || !(edge[a] || edge[b] || edge[c]) || Math.max(q[a], q[b], q[c]) - Math.min(q[a], q[b], q[c]) < 0.085;
    for (let y = 0; y < gh - 1; y++) for (let x = 0; x < gw - 1; x++) {
      const a = y * gw + x, b = a + 1, c = a + gw, d = c + 1;
      if (ok(a, c, b)) idx.push(a, c, b);
      if (ok(b, c, d)) idx.push(b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false }));
  };

  // Background: spread the farther side of every edge outwards, in both depth and colour.
  const rad = Math.round(long / 24);
  let bz = z.slice();
  const src = pixels(color, gw, gh);
  let bc = new Uint8ClampedArray(src.d.data);
  for (const horizontal of [true, false]) {
    const nz = bz.slice(), nc = new Uint8ClampedArray(bc);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const i = y * gw + x;
      let best = i;
      for (let k = -rad; k <= rad; k++) {
        const j = horizontal ? (x + k >= 0 && x + k < gw ? i + k : i) : y + k >= 0 && y + k < gh ? i + k * gw : i;
        if (bz[j] > bz[best]) best = j;
      }
      if (bz[best] > bz[i] * 1.06) { nz[i] = bz[best]; for (let c = 0; c < 3; c++) nc[i * 4 + c] = bc[best * 4 + c]; }
    }
    bz = nz; bc = nc;
  }
  for (let i = 0; i < N; i++) bz[i] += 0.03;
  src.d.data.set(bc);
  src.g.putImageData(src.d, 0, 0);
  const soft = document.createElement("canvas");
  soft.width = gw; soft.height = gh;
  const sg = soft.getContext("2d")!;
  sg.filter = "blur(1.2px)";
  sg.drawImage(src.c, 0, 0);

  const t = new THREE.Texture(color);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true;
  const bt = new THREE.CanvasTexture(soft);
  bt.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Group();
  g.add(mesh(bz, bt, false), mesh(z, t, true));
  const sorted = z.slice().sort();
  return { group: g, pivot: sorted[N >> 1], halfV: ty, halfH: tx, dispose: () => { t.dispose(); bt.dispose(); } };
}
