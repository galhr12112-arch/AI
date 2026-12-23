import * as THREE from "three";
import { VH, VW, type Baker } from "./bake";

/** Values every material in the room reads. */
export const U = {
  uMix: { value: 1 }, uSA: { value: null as THREE.Texture | null }, uSB: { value: null as THREE.Texture | null }, uSD: { value: null as THREE.Texture | null }, uVA: { value: null as THREE.Texture | null }, uVB: { value: null as THREE.Texture | null }, uVD: { value: null as THREE.Texture | null },
  uBoxMin: { value: new THREE.Vector3() }, uBoxMax: { value: new THREE.Vector3() }, uProbe: { value: new THREE.Vector3() }, uAvg: { value: 1 },
  uMirror: { value: null as THREE.Texture | null }, uMirrorMat: { value: new THREE.Matrix4() }, uJit: { value: new THREE.Vector2() }, uLod: { value: 1 }, uMirrorOn: { value: 0 },
};
export const bindBaker = (b: Baker) => { U.uSA.value = b.shell[0]!.textures[0]!; U.uSB.value = b.shell[1]!.textures[0]!; U.uSD.value = b.shell[0]!.textures[1]!; U.uVA.value = b.verts[0]!.textures[0]!; U.uVB.value = b.verts[1]!.textures[0]!; U.uVD.value = b.verts[0]!.textures[1]!; };

const BOX = /* glsl */ `
uniform vec3 uBoxMin, uBoxMax, uProbe; uniform float uAvg, uMix; varying vec3 vWPos;
vec3 roomReflection(vec3 viewDir, vec3 n, float rough) {
  #ifdef ENVMAP_TYPE_PMREM
    vec3 r = normalize(mix(reflect(-viewDir, n), n, pow4(rough)));
    r = transformDirectionByInverseViewMatrix(r, viewMatrix);
    vec3 s = max(abs(r), vec3(1e-4)) * sign(r + 1e-6);
    vec3 a = (uBoxMax - vWPos) / s, b = (uBoxMin - vWPos) / s, m = max(a, b);
    float t = max(min(min(m.x, m.y), m.z), 0.0);
    return textureLod(envMap, envMapRotation * (vWPos + r * t - uProbe), roughnessToMip(rough)).rgb * envMapIntensity;
  #else
    return vec3(0.0);
  #endif
}
// Shapes the stored light with the fine surface normal, so weave and grain stay visible.
vec3 shapeLight(vec3 E, vec3 L, vec3 n, vec3 g) {
  float k = dot(E, vec3(0.2126, 0.7152, 0.0722)), len = length(L);
  if (len < 1e-5) return E;
  float focus = clamp(len / max(k, 1e-5), 0.0, 1.0);
  vec3 l = normalize((viewMatrix * vec4(L / len, 0.0)).xyz);
  float r = (0.5 + 0.5 * dot(n, l)) / max(0.5 + 0.5 * dot(g, l), 0.15);
  return E * mix(1.0, clamp(r * r, 0.2, 2.2), focus);
}`;

export interface LitOptions { shell?: boolean; base?: { value: number }; fresh?: { value: number }; glow?: { value: THREE.Vector4 }; glowColor?: { value: THREE.Color }; floor?: boolean; tint?: { value: THREE.Vector4 }; avg?: { value: number } }

/** Teaches a standard three.js material to use the baked light and room reflections. */
export function lit<T extends THREE.MeshStandardMaterial>(m: T, o: LitOptions): T {
  m.envMapIntensity = 1;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, { uBase: o.base ?? { value: 0 }, uFresh: o.fresh ?? { value: 0 }, uGlow: o.glow ?? { value: new THREE.Vector4() }, uGlowColor: o.glowColor ?? { value: new THREE.Color(0) }, uTint: o.tint ?? { value: new THREE.Vector4(0, 0, 0, -1) }, uTone: o.avg ?? { value: 1 } });
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\nvarying vec3 vWPos; varying vec3 vOPos;${o.shell ? "attribute vec2 uv1; centroid varying vec2 vAt;" : `uniform highp sampler2D uVA, uVB, uVD; uniform int uBase; uniform float uMix, uFresh; centroid varying vec3 vE, vL;`}${o.floor ? "uniform mat4 uMirrorMat; varying vec4 vMir;" : ""}`.replace("attribute vec2 uv1;", "\n#ifndef USE_UV1\nattribute vec2 uv1;\n#endif\n"))
      .replace("#include <project_vertex>", `#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vOPos = transformed;${o.shell ? "vAt = uv1;" : `int vi = uBase + gl_VertexID; ivec2 px = ivec2(vi % ${VW}, vi / ${VW}); vE = mix(texelFetch(uVB, px, 0).rgb, texelFetch(uVA, px, 0).rgb, max(uMix, uFresh)); vL = texelFetch(uVD, px, 0).rgb;`}${o.floor ? "vMir = uMirrorMat * vec4(vWPos, 1.0);" : ""}`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vOPos; uniform vec4 uGlow, uTint; uniform float uTone; uniform vec3 uGlowColor;${o.shell ? "uniform sampler2D uSA, uSB, uSD; centroid varying vec2 vAt;" : "centroid varying vec3 vE, vL;"}${o.floor ? "uniform sampler2D uMirror; uniform vec2 uJit; uniform float uLod, uMirrorOn; varying vec4 vMir;" : ""}`)
      .replace("#include <envmap_physical_pars_fragment>", `#include <envmap_physical_pars_fragment>\n${BOX}`)
      .replace("#include <map_fragment>", `#include <map_fragment>\nif (uTint.w >= 0.0) { float tl = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) / uTone; diffuseColor.rgb = mix(diffuseColor.rgb, min(uTint.rgb * mix(1.0, tl, 0.85), vec3(0.95)), smoothstep(uTint.w, uTint.w + 0.015, vOPos.y)); }`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\nif (uGlow.z > 0.0 && vWPos.y > uGlow.x && vWPos.y < uGlow.y) { vec3 dc = diffuseColor.rgb; float hi = max(dc.r, max(dc.g, dc.b)), lo = min(dc.r, min(dc.g, dc.b)); totalEmissiveRadiance += uGlowColor * uGlow.z * max(smoothstep(0.2, 0.55, hi) * smoothstep(0.62, 0.35, (hi - lo) / max(hi, 0.01)) * (1.0 - metalnessFactor), uGlow.w); }`)
      .replace("#include <lights_fragment_maps>", `
        ${o.shell ? "vec3 bE = mix(texture2D(uSB, vAt).rgb, texture2D(uSA, vAt).rgb, uMix), bL = texture2D(uSD, vAt).rgb;" : "vec3 bE = max(vE, 0.0), bL = vL;"}
        vec3 lightHere = shapeLight(bE, bL, geometryNormal, normalize(vNormal)${m.side === THREE.DoubleSide ? " * (gl_FrontFacing ? 1.0 : -1.0)" : ""});
        irradiance += lightHere;
        // A spot that receives little light should not mirror the bright middle of the room either.
        float open = clamp(dot(bE, vec3(0.333)) / max(uAvg, 1e-4) * 1.5, 0.12, 1.0); open = mix(open, 1.0, material.metalness * 0.6);
        ${o.floor ? `vec3 refl = roomReflection(geometryViewDir, geometryNormal, material.roughness) * open;
        if (uMirrorOn > 0.5) { vec2 q = vMir.xy / vMir.w; vec3 wn = transformDirectionByInverseViewMatrix(geometryNormal, viewMatrix); float spread = material.roughness * material.roughness; q += wn.xz * 0.35 + uJit * spread * 0.22; vec3 mr = textureLod(uMirror, clamp(q, 0.002, 0.998), spread * uLod).rgb; refl = mix(mr, refl, smoothstep(0.45, 0.85, material.roughness)); }
        radiance += refl;` : "radiance += roomReflection(geometryViewDir, geometryNormal, material.roughness) * open;"}
      `);
  };
  m.customProgramCacheKey = () => `lit${o.shell ? 1 : 0}${o.floor ? 1 : 0}${m.side}`;
  return m;
}
