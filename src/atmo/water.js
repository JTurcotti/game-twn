// Water shader for world water regions (water:add / water:remove). One draw call per region.
// Reflection: analytic sky-env reflection (the same SKY_GLSL as the dome) with a Schlick Fresnel term and sun/moon
// glints, instead of a planar reflection pass (which would re-render the world, ~300 calls; see docs/atmo.md, Q3).
import * as THREE from 'three';
import { SKY_GLSL } from './sky.js';

const VS = /* glsl */ `
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FS = /* glsl */ `
${SKY_GLSL}
uniform float uTime, uFlow, uLight;
uniform vec3 uDeep, uShallow, uLightCol, uLightDir;
uniform vec2 uWind;
varying vec3 vWorld;
#include <fog_pars_fragment>
// gradient of a sum of travelling waves (cheap analytic normals)
vec2 waves(vec2 p, float t) {
  vec2 g = vec2(0.0);
  const int N = 6;
  float amp = 0.045, freq = 1.7;
  vec2 dir = normalize(uWind + vec2(0.001));
  for (int i = 0; i < N; i++) {
    float a = float(i) * 2.399;
    vec2 d = mat2(cos(a), -sin(a), sin(a), cos(a)) * dir;
    float ph = dot(d, p) * freq + t * (1.0 + float(i) * 0.37) * sqrt(freq) * 1.6;
    g += d * cos(ph) * amp * freq;
    amp *= 0.7; freq *= 1.61;
  }
  return g;
}
void main() {
  vec2 p = vWorld.xz + uWind * uTime * uFlow;
  vec2 g = waves(p, uTime) * 0.3 + waves(p * 2.7 + 13.0, uTime * 1.3) * 0.1;
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 v = normalize(cameraPosition - vWorld);
  float dist = length(cameraPosition - vWorld);
  // flatten normals with distance to avoid sparkling aliasing
  n = normalize(mix(n, vec3(0.0, 1.0, 0.0), smoothstep(4.0, 45.0, dist) * 0.85));
  vec3 r = reflect(-v, n);
  r.y = abs(r.y);
  vec3 refl = skyColor(r, 0.0);
  float ndv = max(dot(n, v), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  // body colour: lit by the scene's main light level, deeper when viewed straight down
  vec3 body = mix(uShallow, uDeep, smoothstep(0.2, 0.9, ndv)) * (0.15 + uLight);
  vec3 col = mix(body, refl, fres);
  // sun / moon glint (Blinn-Phong on the wave normal)
  vec3 hv = normalize(uLightDir + v);
  float spec = pow(max(dot(n, hv), 0.0), 380.0) * 6.0 + pow(max(dot(n, hv), 0.0), 60.0) * 0.25;
  col += uLightCol * spec * step(0.0, uLightDir.y);
  float alpha = mix(0.78, 0.97, fres);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export function createWater(ctx, skyUniforms) {
  const { scene, bus } = ctx;
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uTime: { value: 0 }, uFlow: { value: 0.0 }, uLight: { value: 1 },
    uDeep: { value: new THREE.Color().setRGB(0.012, 0.045, 0.05) },
    uShallow: { value: new THREE.Color().setRGB(0.05, 0.11, 0.09) },
    uLightCol: { value: new THREE.Color() }, uLightDir: { value: new THREE.Vector3(0, 1, 0) },
    uWind: { value: new THREE.Vector2(0.8, 0.6) },
  }]);
  // share the sky's uniform objects so reflections track the sky without copying
  for (const k of Object.keys(skyUniforms)) uniforms[k] = skyUniforms[k];
  const pondMat = new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: FS, transparent: true,
    depthWrite: false, fog: true });
  const streamMat = pondMat.clone();
  streamMat.uniforms = { ...uniforms, uFlow: { value: 0.9 } };   // shared uniform objects, own flow speed
  const meshes = new Map();

  bus.on('water:add', ({ id, kind, geometry }) => {
    if (!geometry) return;
    if (meshes.has(id)) remove(id);
    const m = new THREE.Mesh(geometry, kind === 'stream' ? streamMat : pondMat);
    m.name = `atmo:water:${id}`; m.renderOrder = 1; m.receiveShadow = false;
    scene.add(m); meshes.set(id, m);
  });
  function remove(id) { const m = meshes.get(id); if (m) { scene.remove(m); meshes.delete(id); } }   // geometry belongs to world
  bus.on('water:remove', ({ id }) => remove(id));

  return {
    meshes,
    update(dt, light, lightLevel) {
      uniforms.uTime.value = ctx.clock.t;
      uniforms.uLight.value = lightLevel;
      uniforms.uLightCol.value.copy(light.color).multiplyScalar(light.intensity / 3.4 + 0.15);
      uniforms.uLightDir.value.subVectors(light.position, light.target.position).normalize();
      uniforms.uWind.value.set(ctx.clock.wind.x, ctx.clock.wind.z);
    },
  };
}
