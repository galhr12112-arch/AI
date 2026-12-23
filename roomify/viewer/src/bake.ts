import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

/**
 * Physically based light for the whole room, worked out on the device.
 * Each round follows a few random rays of light (sky through the windows, sun, lamps, and their bounces),
 * draws a shadow map for each, and averages what every surface receives. Walls and floor keep the result
 * in a texture, furniture keeps it per vertex. It does not depend on the camera, so looking around is free.
 */
export const VW = 1024, VH = 768, SH = 1024;

export interface Emitter { pos: THREE.Vector3; color: THREE.Color; owner: THREE.Object3D }
export interface WindowLight { center: THREE.Vector3; normal: THREE.Vector3; w: number; h: number }
export interface Hit { point: THREE.Vector3; normal: THREE.Vector3; albedo: THREE.Color }
export interface BakeScene {
  /** Everything that blocks light. */ casters: THREE.Object3D;
  /** Surfaces with atlas coordinates in uv1. */ shell: THREE.Object3D;
  /** Points that store light per vertex. */ points: THREE.Object3D;
  windows: WindowLight[]; emitters: Emitter[]; sun: { dir: THREE.Vector3; color: THREE.Color } | null; sky: { up: THREE.Color; down: THREE.Color };
  radius: number; trace(origin: THREE.Vector3, dir: THREE.Vector3): Hit | null;
}

const FRAG = /* glsl */ `
precision highp float; precision highp sampler2D;
in vec3 vP; in vec3 vN;
layout(location=0) out vec4 oE; layout(location=1) out vec4 oD;
uniform int uType; uniform vec3 uPos, uDir, uColor; uniform sampler2D uShadow; uniform mat4 uMat; uniform float uNear, uFar, uSoft, uTurn, uSpan;
void main(){
  vec3 n = normalize(vN), l, e; vec3 p = vP + n * 0.012;
  if (uType == 0) { l = -uDir; e = uColor; }
  else {
    vec3 d = uPos - p; float r2 = dot(d, d); l = d / sqrt(r2);
    float c = dot(-l, uDir), a;
    if (uType == 1) a = max(c, 0.0) / max(r2, 0.12);            // light leaving a surface
    else { a = max((c - 0.5) * 2.0, 0.0); a = a * a / max(r2, 0.02); } // one lobe of a lamp that shines all around
    e = uColor * a;
  }
  float nl = max(dot(n, l), 0.0);
  if (nl <= 0.0) discard;
  vec4 q = uMat * vec4(p, 1.0); vec3 s = q.xyz / q.w * 0.5 + 0.5;
  if (q.w <= 0.0 || s.x < 0.0 || s.y < 0.0 || s.x > 1.0 || s.y > 1.0) discard;
  if (uType == 1) { vec2 m = smoothstep(0.0, 0.14, min(s.xy, 1.0 - s.xy)); e *= m.x * m.y; } // no hard edge where the view of a bounce ends
  // Each sample stands for light from a patch, so its shadow edge is soft.
  float open = 0.0, lean = min(sqrt(1.0 - min(nl * nl, 1.0)) / nl, 8.0), t = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 6.2832 + uTurn; // turned every round, or the grain would never average out
  for (int i = 0; i < 4; i++) {
    float g = t + float(i) * 2.4, rr = uSoft * sqrt((float(i) + 0.5) * 0.25); float z = texture(uShadow, s.xy + vec2(cos(g), sin(g)) * rr).r;
    if (uType == 0) open += s.z > z + 0.0012 + rr * uSpan * lean ? 0.0 : 0.25;
    else { float a = 2.0 * uNear * uFar / (uFar + uNear - (z * 2.0 - 1.0) * (uFar - uNear)), b = q.w; open += b > a + 0.014 + b * (0.006 + rr * 1.6) ? 0.0 : 0.25; }
  }
  if (open <= 0.0) discard;
  vec3 E = e * nl * open; float k = dot(E, vec3(0.2126, 0.7152, 0.0722));
  oE = vec4(E, 1.0); oD = vec4(l * k, 1.0);
}`;
const VERT = (head: string, at: string) => `${head} out vec3 vP; out vec3 vN; void main(){ vP = (modelMatrix * vec4(position, 1.0)).xyz; vN = normalize(transpose(inverse(mat3(modelMatrix))) * normal); ${at} }`;

const halton = (i: number, b: number) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const target = (w: number, h: number) => {
  const t = new THREE.WebGLRenderTarget(w, h, { count: 2, type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  return t;
};

export class Baker {
  readonly shell = [target(SH, SH), target(SH, SH)]; // now, before the last change
  readonly verts = [target(VW, VH), target(VW, VH)];
  private roundS = target(SH, SH);
  private roundV = target(VW, VH);
  private depth: THREE.WebGLRenderTarget;
  private uniforms = { uType: { value: 0 }, uPos: { value: new THREE.Vector3() }, uDir: { value: new THREE.Vector3() }, uColor: { value: new THREE.Color() }, uShadow: { value: null as THREE.Texture | null }, uMat: { value: new THREE.Matrix4() }, uNear: { value: 0.03 }, uFar: { value: 20 }, uSoft: { value: 0.01 }, uTurn: { value: 0 }, uSpan: { value: 0 } };
  readonly shellMat: THREE.ShaderMaterial;
  /** A material that writes one object's vertices into its own slots. */
  readonly pointBase: () => THREE.ShaderMaterial;
  private depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  private copy: FullScreenQuad;
  private ortho = new THREE.OrthographicCamera();
  private persp = new THREE.PerspectiveCamera(150, 1, 0.03, 20);
  private seed = 1;
  private turn = 0;
  private tmp = new THREE.Vector3();
  rounds = 0;
  /** How far the picture has moved from the light before the change to the new light. */
  mix = 1;

  constructor(private r: THREE.WebGLRenderer, size: number) {
    this.depth = new THREE.WebGLRenderTarget(size, size, { depthTexture: new THREE.DepthTexture(size, size, THREE.UnsignedIntType), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.uniforms.uShadow.value = this.depth.depthTexture;
    const base = { uniforms: this.uniforms, fragmentShader: FRAG, glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide } as const;
    this.shellMat = new THREE.ShaderMaterial({ ...base, vertexShader: VERT("in vec2 uv1;", "gl_Position = vec4(uv1 * 2.0 - 1.0, 0.0, 1.0);") });
    this.pointBase = () => new THREE.ShaderMaterial({ ...base, vertexShader: VERT("uniform int uBase;", `int i = uBase + gl_VertexID; gl_PointSize = 1.0; gl_Position = vec4((vec2(float(i % ${VW}), float(i / ${VW})) + 0.5) / vec2(${VW}.0, ${VH}.0) * 2.0 - 1.0, 0.0, 1.0);`), uniforms: { ...this.uniforms, uBase: { value: 0 } } });
    this.copy = new FullScreenQuad(new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.ZeroFactor,
      uniforms: { a: { value: null }, b: { value: null }, k: { value: 1 } }, vertexShader: "out vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: "precision highp float; in vec2 v; uniform sampler2D a, b; uniform float k; layout(location=0) out vec4 x; layout(location=1) out vec4 y; void main(){ x = vec4(texture(a, v).rgb, k); y = vec4(texture(b, v).rgb, k); }" }));
  }

  private blit(from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, k: number) {
    const u = (this.copy.material as THREE.ShaderMaterial).uniforms;
    u.a!.value = from.textures[0]; u.b!.value = from.textures[1]; u.k!.value = k;
    this.r.setRenderTarget(to); this.copy.render(this.r);
  }

  /** Something changed: keep showing the old light and work towards the new one. */
  reset() {
    if (this.rounds > 0) { this.blit(this.shell[0]!, this.shell[1]!, this.mix); this.blit(this.verts[0]!, this.verts[1]!, this.mix); this.r.setRenderTarget(null); }
    this.rounds = 0; this.mix = 0;
  }
  clear() { this.rounds = 0; this.mix = 1; }

  /** One light, one shadow map, added to this round. */
  private light(s: BakeScene, type: 0 | 1 | 2, pos: THREE.Vector3, dir: THREE.Vector3, color: THREE.Color, cam: THREE.Camera, hide?: THREE.Object3D) {
    if (color.r + color.g + color.b < 1e-6) return;
    const u = this.uniforms, r = this.r;
    cam.updateMatrixWorld(); 
    const was = hide?.visible; if (hide) hide.visible = false;
    s.casters.visible = true;
    this.over(s.casters, this.depthMat, cam, this.depth, true);
    if (hide) hide.visible = was!;
    u.uType.value = type; u.uTurn.value = (this.turn = (this.turn + 2.39996) % 6.28318); u.uSpan.value = type === 0 ? Math.max(this.ortho.right - this.ortho.left, this.ortho.top - this.ortho.bottom) / (this.ortho.far - this.ortho.near) : 0; u.uSoft.value = type === 0 ? 0.09 : type === 1 ? 0.018 : 0.006; u.uPos.value.copy(pos); u.uDir.value.copy(dir); u.uColor.value.copy(color);
    u.uMat.value.multiplyMatrices((cam as THREE.PerspectiveCamera).projectionMatrix, cam.matrixWorldInverse);
    r.setRenderTarget(this.roundS); r.render(s.shell, cam);
    r.setRenderTarget(this.roundV); r.render(s.points, cam);
  }
  private over(o: THREE.Object3D, m: THREE.Material, cam: THREE.Camera, to: THREE.WebGLRenderTarget, clear: boolean) {
    const sc = o as THREE.Scene; sc.overrideMaterial = m;
    this.r.setRenderTarget(to); if (clear) this.r.clear(true, true, false);
    this.r.render(sc, cam); sc.overrideMaterial = null;
  }

  private rnd(k: number) { return halton(this.seed, [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37][k]!); }
  private basis(n: THREE.Vector3) { const t = Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), x = t.cross(n).normalize(); return [x, new THREE.Vector3().crossVectors(n, x)] as const; }
  private around(n: THREE.Vector3, z: number, phi: number) { const [x, y] = this.basis(n), s = Math.sqrt(Math.max(0, 1 - z * z)); return new THREE.Vector3().addScaledVector(x, s * Math.cos(phi)).addScaledVector(y, s * Math.sin(phi)).addScaledVector(n, z); }

  /** Follows one packet of light and makes the spots it lands on into small lights. */
  private bounce(s: BakeScene, from: THREE.Vector3, dir: THREE.Vector3, flux: THREE.Color, bounces: number, k: number) {
    const o = from.clone(), d = dir.clone(), f = flux.clone();
    for (let b = 0; b < bounces; b++) {
      const h = s.trace(o, d);
      if (!h) return;
      f.multiply(h.albedo);
      const last = b === bounces - 1, tail = last ? 1 / (1 - Math.min(0.75, 0.9 * (h.albedo.r + h.albedo.g + h.albedo.b) / 3)) : 1;
      const at = h.point.clone().addScaledVector(h.normal, 0.02), up = Math.abs(h.normal.y) > 0.9 ? this.tmp.set(1, 0, 0) : this.tmp.set(0, 1, 0);
      this.persp.fov = 150; this.persp.aspect = 1; this.persp.near = 0.03; this.persp.far = s.radius * 2.5; this.persp.updateProjectionMatrix(); this.persp.up.copy(up); this.persp.position.copy(at); this.persp.lookAt(at.clone().add(h.normal));
      this.uniforms.uNear.value = this.persp.near; this.uniforms.uFar.value = this.persp.far;
      // Intensity of a matt surface is flux / pi times the cosine. The view cone holds about 92% of it.
      this.light(s, 1, at, h.normal, f.clone().multiplyScalar(tail / Math.PI / 0.92), this.persp);
      o.copy(at); d.copy(this.around(h.normal, Math.sqrt(1 - this.rnd((k + b * 2) % 12)), this.rnd((k + 1 + b * 2) % 12) * 6.2832));
    }
  }

  round(s: BakeScene, bounces = 2) {
    const r = this.r, auto = r.autoClear, tm = r.toneMapping, sh = r.shadowMap.autoUpdate, need = r.shadowMap.needsUpdate, bg = new THREE.Color(), al = r.getClearAlpha(); r.getClearColor(bg);
    r.autoClear = false; r.toneMapping = THREE.NoToneMapping; r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = false; r.setClearColor(0, 0);
    for (const t of [this.roundS, this.roundV]) { r.setRenderTarget(t); r.clear(true, false, false); }
    this.seed++;
    const area = s.windows.reduce((a, w) => a + w.w * w.h, 0);
    if (area > 0) {
      let pick = this.rnd(0) * area, w = s.windows[0]!; for (const x of s.windows) { w = x; pick -= x.w * x.h; if (pick <= 0) break; }
      const share = area / (w.w * w.h), [ax] = this.basis(w.normal), side = Math.abs(w.normal.y) < 0.5 ? new THREE.Vector3(w.normal.z, 0, -w.normal.x) : ax, up = new THREE.Vector3(0, 1, 0);
      const spot = (a: number, b: number) => w.center.clone().addScaledVector(side, (a - 0.5) * w.w).addScaledVector(up, (b - 0.5) * w.h);
      const inward = this.around(w.normal, 0.04 + 0.96 * this.rnd(1), this.rnd(2) * 6.2832), glow = (d: THREE.Vector3) => { const t = THREE.MathUtils.smoothstep(-d.y, -0.12, 0.12); return s.sky.down.clone().lerp(s.sky.up, t); };
      // Sky light from one direction. The shadow map only has to cover the window.
      this.aim(s, w, inward, side, up);
      this.light(s, 0, w.center, inward, glow(inward).multiplyScalar(2 * Math.PI * 0.96 * share), this.ortho);
      const d2 = this.around(w.normal, Math.sqrt(1 - this.rnd(3)), this.rnd(4) * 6.2832);
      this.bounce(s, spot(this.rnd(5), this.rnd(6)).addScaledVector(w.normal, 0.05), d2, glow(d2).multiplyScalar(Math.PI * area), bounces, 7);
      if (s.sun) {
        const sunny = s.windows.filter((x) => x.normal.dot(s.sun!.dir) > 0.05), A = sunny.reduce((a, x) => a + x.w * x.h * x.normal.dot(s.sun!.dir), 0);
        if (A > 0) { let q = this.rnd(7) * A, v = sunny[0]!; for (const x of sunny) { v = x; q -= x.w * x.h * x.normal.dot(s.sun.dir); if (q <= 0) break; } const sd = new THREE.Vector3(v.normal.z, 0, -v.normal.x); this.bounce(s, v.center.clone().addScaledVector(sd, (this.rnd(8) - 0.5) * v.w).addScaledVector(up, (this.rnd(9) - 0.5) * v.h).addScaledVector(v.normal, 0.05), s.sun.dir, s.sun.color.clone().multiplyScalar(A), bounces, 2); }
      }
    }
    const n = s.emitters.length;
    if (n) for (let j = 0; j < Math.min(2, n); j++) {
      const e = s.emitters[(this.seed * Math.min(2, n) + j) % n]!, scale = n / Math.min(2, n), z = this.rnd(1 + j) * 2 - 1, axis = this.around(new THREE.Vector3(0, 1, 0), z, this.rnd(3 + j) * 6.2832);
      this.persp.fov = 121; this.persp.aspect = 1; this.persp.near = 0.03; this.persp.far = s.radius * 2.5; this.persp.updateProjectionMatrix(); this.persp.up.set(Math.abs(axis.y) > 0.9 ? 1 : 0, Math.abs(axis.y) > 0.9 ? 0 : 1, 0); this.persp.position.copy(e.pos); this.persp.lookAt(e.pos.clone().add(axis));
      this.uniforms.uNear.value = 0.03; this.uniforms.uFar.value = this.persp.far;
      // The lobe averages to 1/12 over all directions, so 12 restores the full brightness.
      this.light(s, 2, e.pos, axis, e.color.clone().multiplyScalar(12 * scale), this.persp, e.owner);
      const out = this.around(new THREE.Vector3(0, 1, 0), this.rnd(5 + j) * 2 - 1, this.rnd(7 + j) * 6.2832), was = e.owner.visible; e.owner.visible = false;
      this.bounce(s, e.pos, out, e.color.clone().multiplyScalar(4 * Math.PI * scale), Math.max(1, bounces - 1), 9 - j); e.owner.visible = was;
    }
    this.rounds++;
    const k = 1 / this.rounds;
    this.blit(this.roundS, this.shell[0]!, k); this.blit(this.roundV, this.verts[0]!, k);
    if (this.mix < 1) this.mix = THREE.MathUtils.smoothstep(this.rounds, 0, 26);
    r.setRenderTarget(null); r.autoClear = auto; r.toneMapping = tm; r.shadowMap.autoUpdate = sh; r.shadowMap.needsUpdate = need; r.setClearColor(bg, al);
  }

  private aim(s: BakeScene, w: WindowLight, d: THREE.Vector3, side: THREE.Vector3, up: THREE.Vector3) {
    const c = this.ortho; c.up.copy(Math.abs(d.y) > 0.95 ? side : up); c.position.copy(w.center).addScaledVector(d, -s.radius * 0.5); c.lookAt(w.center); c.updateMatrixWorld();
    let x = 0, y = 0; for (const i of [-1, 1]) for (const j of [-1, 1]) { const p = w.center.clone().addScaledVector(side, (i * w.w) / 2).addScaledVector(up, (j * w.h) / 2).applyMatrix4(c.matrixWorldInverse); x = Math.max(x, Math.abs(p.x)); y = Math.max(y, Math.abs(p.y)); }
    c.left = -x - 0.02; c.right = x + 0.02; c.top = y + 0.02; c.bottom = -y - 0.02; c.near = 0.01; c.far = s.radius * 3; c.updateProjectionMatrix();
  }
}
