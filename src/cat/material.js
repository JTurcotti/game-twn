// Cat materials (B3): coat pattern, eyes and fur shells, all procedural in the shader from the coat descriptor.
// One program for bodies and one for fur, shared by every cat; each cat has its own uniform values.
import * as THREE from 'three';
import { EYES, EYE_DIRS, EYE_R } from './rigdef.js';

const PATTERN_ID = { tabby: 0, tuxedo: 1, calico: 2, ginger: 3, grey: 4, black: 5, colourpoint: 6 };
const v3 = (v) => `vec3(${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)})`;

const COMMON = /* glsl */`
varying vec3 vRest; varying float vRegion; varying float vH; varying float vFurScale;
uniform vec3 uBase, uSecondary, uTertiary, uEye, uNose, uSeedOff;
uniform float uWhite, uStripeScale, uStripeContrast, uPupil, uEyeOpen, uEyeShine;
uniform int uPattern;
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { return 0.5 * vnoise(p) + 0.3 * vnoise(p * 2.07) + 0.2 * vnoise(p * 4.13); }
float isR(float r, float k) { return step(abs(r - k), 0.5); }
float gLid = 0.0, gEye = 0.0;
// white extent: paws and chest first, then belly and muzzle
float whiteField(vec3 p, float r) {
  float paws = isR(r, 2.0) * (1.0 - smoothstep(0.035, 0.10, p.y));
  float torsoish = isR(r, 0.0);
  float chest = torsoish * smoothstep(0.09, 0.2, p.z) * (1.0 - smoothstep(0.0, 0.05, p.y - 0.205 + (p.z - 0.1) * 0.25));
  float belly = torsoish * smoothstep(0.0, 0.05, 0.205 - p.y);
  float leg = isR(r, 2.0) * smoothstep(0.0, 0.09, 0.2 - p.y) * 0.42;
  float muzzle = isR(r, 1.0) * (1.0 - smoothstep(0.012, 0.03, distance(p.xy, vec2(0.0, 0.297)))) * smoothstep(0.29, 0.31, p.z);
  float chin = isR(r, 1.0) * (1.0 - smoothstep(0.29, 0.302, p.y)) * smoothstep(0.27, 0.3, p.z);
  return max(max(paws, chest * 0.85), max(max(belly * 0.55, leg), max(muzzle * 0.5, chin * 0.7)));
}
float stripes(vec3 p, float r, float n) {
  float sc = 1.0 / uStripeScale, u;
  if (r < 0.5) {   // torso: mackerel bands down the sides, a dark dorsal line
    u = (p.z + (0.25 - p.y) * 0.35 + abs(p.x) * 0.15) * 115.0 * sc + n * 5.0;
    float dors = smoothstep(0.012, 0.0, abs(p.x)) * smoothstep(0.255, 0.27, p.y);
    return max(smoothstep(0.25, 0.75, 0.5 + 0.5 * sin(u)) * smoothstep(0.17, 0.22, p.y), dors);
  }
  if (r < 1.5) {   // head: forehead "M" lines and cheek streaks
    float fore = smoothstep(0.33, 0.345, p.y) * smoothstep(0.27, 0.30, p.z);
    float cheek = smoothstep(0.03, 0.042, abs(p.x)) * (1.0 - smoothstep(0.33, 0.34, p.y));
    float a = 0.5 + 0.5 * sin(abs(p.x) * 300.0 * sc + n * 3.0), b = 0.5 + 0.5 * sin(p.y * 260.0 * sc + p.z * 40.0 + n * 3.0);
    float top = smoothstep(0.34, 0.355, p.y) * 0.5;
    return max(smoothstep(0.5, 0.85, a) * fore, max(smoothstep(0.5, 0.85, b) * cheek, top));
  }
  if (r < 2.5) return smoothstep(0.45, 0.8, 0.5 + 0.5 * sin(p.y * 95.0 * sc + n * 3.0)) * smoothstep(0.02, 0.05, p.y);
  if (r < 3.5) return max(smoothstep(0.4, 0.75, 0.5 + 0.5 * sin(p.z * 80.0 * sc + n * 2.0)), (1.0 - smoothstep(-0.53, -0.50, p.z)));
  return 0.6; // ears: darker backs
}
vec3 eyeColor(vec3 p) {
  vec3 c = p.x > 0.0 ? ${v3(EYES[0])} : ${v3(EYES[1])};
  vec3 d = p.x > 0.0 ? ${v3(EYE_DIRS[0])} : ${v3(EYE_DIRS[1])};
  vec3 q = normalize(p - c);
  vec3 rt = normalize(cross(vec3(0.0, 1.0, 0.0), d)), up = cross(d, rt);
  float u = dot(q, rt), v = dot(q, up), fw = dot(q, d);
  float lid = 1.0 - smoothstep(-0.02, 0.02, uEyeOpen * 0.62 - abs(v + 0.05 * (1.0 - uEyeOpen)) );
  gLid = max(lid, step(fw, 0.25)); gEye = 1.0 - gLid;
  float rad = length(vec2(u, v));
  float pw = mix(0.035, 0.36, uPupil);
  float pupil = 1.0 - smoothstep(0.85, 1.05, length(vec2(u / pw, v / 0.4)));
  vec3 iris = uEye * (0.55 + 0.7 * smoothstep(0.42, 0.05, rad)) * (0.85 + 0.3 * vnoise(vec3(atan(v, u) * 9.0, rad * 30.0, 1.0)));
  iris = mix(iris, uEye * 0.25, smoothstep(0.5, 0.62, rad));
  vec3 col = mix(iris, vec3(0.01), pupil);
  return col;
}
vec3 coatColor(vec3 p, float r) {
  gLid = 0.0; gEye = 0.0;
  if (r > 7.5) return vec3(0.92, 0.9, 0.86);   // whiskers
  if (r > 6.5) return uNose * (0.85 + 0.15 * vnoise(p * 900.0));
  vec3 eye = vec3(0.0);
  if (r > 5.5) { eye = eyeColor(p); if (gLid < 0.5) return eye; }
  float n = fbm(p * 22.0 + uSeedOff);
  vec3 col = uBase * (0.9 + 0.2 * n);
  if (uPattern == 0 || uPattern == 3 || uPattern == 4) {
    col = mix(col, uSecondary, stripes(p, r, n) * uStripeContrast);
    col *= 1.0 - 0.15 * smoothstep(0.2, 0.27, p.y) * float(r < 0.5);
  } else if (uPattern == 2) {
    float n1 = fbm(p * 11.0 + uSeedOff * 1.7), n2 = fbm(p * 13.0 - uSeedOff);
    float o = smoothstep(0.5, 0.56, n1), d = smoothstep(0.54, 0.6, n2) * (1.0 - o * 0.7);
    col = mix(col, uSecondary * (0.9 + 0.2 * n), o); col = mix(col, uTertiary, d);
  } else if (uPattern == 6) {
    float face = (1.0 - smoothstep(0.03, 0.06, distance(p * vec3(0.8, 1.0, 1.0), vec3(0.0, 0.312, 0.318)))) * isR(r, 1.0);
    float pts = max(max(face, isR(r, 4.0) + isR(r, 5.0) * 0.6), max(isR(r, 3.0) * (1.0 - smoothstep(-0.42, -0.25, p.z)), isR(r, 2.0) * (1.0 - smoothstep(0.03, 0.15, p.y))));
    col = mix(col, uSecondary, clamp(pts, 0.0, 1.0));
    col = mix(col, uSecondary, 0.18 * smoothstep(0.22, 0.28, p.y) * float(r < 0.5));
  }
  float wf = whiteField(p, r) + (n - 0.5) * 0.3;
  float thr = 1.0 - uWhite * 1.25;
  col = mix(col, vec3(0.93, 0.91, 0.87) * (0.94 + 0.1 * n), smoothstep(thr - 0.04, thr + 0.04, wf) * smoothstep(0.06, 0.12, uWhite));
  if (r > 4.5 && r < 5.5) col = mix(col, uNose * 1.25 + vec3(0.12, 0.06, 0.06), 0.65);
  if (r > 5.5) col *= 0.75;  // eyelid
  return col;
}
`;

export function applyCoat(U, coat) {
  const s = coat.seed % 100000;
  U.uBase.value.set(coat.base); U.uSecondary.value.set(coat.secondary); U.uTertiary.value.set(coat.tertiary);
  U.uEye.value.set(coat.eye); U.uNose.value.set(coat.nose); U.uSeedOff.value.set(s % 97, (s / 97) % 89, s % 53);
  U.uWhite.value = coat.white; U.uStripeScale.value = coat.stripeScale; U.uStripeContrast.value = coat.stripeContrast;
  U.uPattern.value = PATTERN_ID[coat.pattern] ?? 0; U.uFurLen.value = 0.006 + 0.012 * coat.furLength;
}

export function createCatMaterials() {
  const programs = { body: null, fur: null };
  function make(fur, U) {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, side: fur ? THREE.DoubleSide : THREE.FrontSide });
    if (fur) m.defines = { FUR: '' };
    m.customProgramCacheKey = () => (fur ? 'catfur1' : 'catbody1');
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
attribute float region; attribute float furScale;
varying vec3 vRest; varying float vRegion; varying float vH; varying float vFurScale;
uniform float uFurLen, uTailPuff, uShellCount, uComb; uniform vec3 uSway;`)
        .replace('#include <skinning_vertex>', `#include <skinning_vertex>
vRest = position; vRegion = region; vH = 0.0; vFurScale = furScale;
#ifdef FUR
  float h = (float(gl_InstanceID) + 1.0) / uShellCount; vH = h;
  float L = uFurLen * furScale * (abs(region - 3.0) < 0.5 ? 1.0 + uTailPuff : 1.0);
  vec3 comb = vec3(0.0, -0.4, -0.7) * uComb;
  transformed += normalize(objectNormal) * L * h + (comb + uSway) * L * h * h;
#endif`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + COMMON + '\nuniform float uDensity;')
        .replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb = coatColor(vRest, vRegion);
#ifdef FUR
  if (vFurScale < 0.04 || vRegion > 5.5) discard;
  vec3 q = vRest * uDensity;
  vec3 cell = floor(q), f = fract(q) - 0.5;
  float rnd = hash13(cell + uSeedOff), len = 0.45 + 0.55 * rnd;
  if (vH > len) discard;
  float rad = 0.75 * (1.0 - vH / len);
  if (dot(f, f) > rad * rad) discard;
  diffuseColor.rgb *= mix(0.62, 1.1, vH) * (0.9 + 0.2 * rnd);
#endif`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = mix(roughnessFactor, 0.06, gEye);
  roughnessFactor = mix(roughnessFactor, 0.45, step(6.5, vRegion) * step(vRegion, 7.5));`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  if (gEye > 0.5) {
    vec3 rv = reflect(normalize(vViewPosition), normal);
    float catchL = smoothstep(0.93, 0.975, dot(normalize(rv), normalize(vec3(-0.35, 0.55, 0.75))));
    totalEmissiveRadiance += vec3(0.9) * catchL + uEye * 0.35 * uEyeShine * (1.0 - step(0.9, length(diffuseColor.rgb - vec3(0.01))));
  }`);
    };
    return m;
  }
  return {
    create(coat) {
      const c = (h) => new THREE.Color(h);
      const s = coat.seed % 100000;
      const U = {
        uBase: { value: c(coat.base) }, uSecondary: { value: c(coat.secondary) }, uTertiary: { value: c(coat.tertiary) },
        uEye: { value: c(coat.eye) }, uNose: { value: c(coat.nose) }, uSeedOff: { value: new THREE.Vector3(s % 97, (s / 97) % 89, s % 53) },
        uWhite: { value: coat.white }, uStripeScale: { value: coat.stripeScale }, uStripeContrast: { value: coat.stripeContrast },
        uPupil: { value: 0.4 }, uEyeOpen: { value: 1 }, uEyeShine: { value: 0 }, uPattern: { value: PATTERN_ID[coat.pattern] ?? 0 },
        uFurLen: { value: 0.006 + 0.012 * coat.furLength }, uTailPuff: { value: 0 }, uShellCount: { value: 16 }, uComb: { value: 1 },
        uSway: { value: new THREE.Vector3() }, uDensity: { value: 900 },
      };
      return { body: make(false, U), fur: make(true, U), uniforms: U };
    },
  };
}
