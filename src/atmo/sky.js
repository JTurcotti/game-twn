// Sky dome (analytic scattering-look gradient + sun and moon glow), star field (one Points draw) and a lit moon disc.
// SKY_GLSL is shared with the water shader so reflections match the sky exactly (sky-env reflection, SPEC Q3).
import * as THREE from 'three';

export const SKY_UNIFORMS = () => ({
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
  uZenith: { value: new THREE.Color() },
  uHorizon: { value: new THREE.Color() },
  uGround: { value: new THREE.Color() },
  uSunColor: { value: new THREE.Color() },
  uSunVis: { value: 1 },
  uNight: { value: 0 },
});

export const SKY_GLSL = /* glsl */ `
uniform vec3 uSunDir, uMoonDir, uZenith, uHorizon, uGround, uSunColor;
uniform float uSunVis, uNight;
vec3 skyColor(vec3 d, float withDisc) {
  float y = d.y;
  float up = max(y, 0.0);
  // optical depth grows towards the horizon: gradient from zenith to a brighter, warmer horizon band
  float h = pow(1.0 - up, 4.0);
  vec3 c = mix(uZenith, uHorizon, h);
  float sd = max(dot(d, uSunDir), 0.0);
  // Mie-like forward glow and a wide warm Rayleigh tint around the sun near the horizon
  float sunUp = smoothstep(-0.25, 0.05, uSunDir.y);
  c += uSunColor * (pow(sd, 6.0) * h * 0.55 + pow(sd, 48.0) * 0.45) * sunUp;
  c += uSunColor * smoothstep(0.99955, 0.99975, sd) * 30.0 * uSunVis * withDisc;
  float md = max(dot(d, uMoonDir), 0.0);
  c += vec3(0.35, 0.42, 0.6) * (pow(md, 24.0) * 0.06 + pow(md, 400.0) * 0.25) * uNight;
  // below the horizon: fade to a hazy ground colour
  c = mix(c, uGround, smoothstep(0.0, -0.2, y));
  return c;
}
`;

const DOME_VS = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  gl_Position.z = gl_Position.w * 0.99999;   // always at the far plane
}`;
const DOME_FS = /* glsl */ `
${SKY_GLSL}
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  vec3 c = skyColor(d, 1.0);
  // subtle dithering against banding in the dark gradients
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const STAR_VS = /* glsl */ `
attribute float aSize; attribute float aPhase; attribute vec3 aTint;
uniform float uTime, uNight, uPixelRatio;
varying float vA; varying vec3 vTint;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec3 dir = normalize(wp.xyz - cameraPosition);
  float tw = 0.75 + 0.25 * sin(uTime * (1.5 + aPhase) + aPhase * 17.0);
  vA = uNight * tw * smoothstep(-0.02, 0.18, dir.y);
  vTint = aTint;
  gl_PointSize = aSize * uPixelRatio;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const STAR_FS = /* glsl */ `
varying float vA; varying vec3 vTint;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  float a = exp(-r * 4.0) * vA;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vTint * a * 2.2, a);
}`;

const MOON_VS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const MOON_FS = /* glsl */ `
uniform vec3 uLight; uniform float uNight;
varying vec2 vUv;
float h21(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  vec3 n = vec3(p, sqrt(1.0 - r2));
  float lit = smoothstep(-0.05, 0.25, dot(n, normalize(uLight)));
  float maria = vn(p * 3.0 + 2.0) * 0.6 + vn(p * 7.0) * 0.3 + vn(p * 17.0) * 0.1;
  vec3 albedo = mix(vec3(0.62, 0.62, 0.66), vec3(0.95, 0.94, 0.9), smoothstep(0.35, 0.7, maria));
  vec3 c = albedo * (lit * 2.4 + 0.035);
  float edge = smoothstep(1.0, 0.92, r2);
  gl_FragColor = vec4(c, edge * uNight);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createSky(scene, renderer) {
  const uniforms = SKY_UNIFORMS();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(450, 48, 24),
    new THREE.ShaderMaterial({ uniforms, vertexShader: DOME_VS, fragmentShader: DOME_FS, side: THREE.BackSide,
      depthWrite: false, fog: false }),
  );
  dome.frustumCulled = false; dome.renderOrder = -10; dome.name = 'atmo:sky';

  // Stars: one Points draw. Deterministic layout (cosmetic, fixed internal seed).
  const N = 1800, pos = new Float32Array(N * 3), size = new Float32Array(N), phase = new Float32Array(N), tint = new Float32Array(N * 3);
  let s = 1234567;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < N; i++) {
    const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, rr = Math.sqrt(1 - u * u);
    pos.set([Math.cos(t) * rr * 420, u * 420, Math.sin(t) * rr * 420], i * 3);
    const m = Math.pow(rnd(), 6);
    size[i] = 1.2 + m * 3.6; phase[i] = rnd() * 3;
    const k = rnd();
    tint.set(k < 0.2 ? [1, 0.82, 0.65] : k < 0.45 ? [0.75, 0.85, 1] : [1, 1, 1], i * 3);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  sg.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  sg.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  sg.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
  const starU = { uTime: { value: 0 }, uNight: { value: 0 }, uPixelRatio: { value: renderer.getPixelRatio() } };
  const stars = new THREE.Points(sg, new THREE.ShaderMaterial({ uniforms: starU, vertexShader: STAR_VS, fragmentShader: STAR_FS,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  stars.frustumCulled = false; stars.renderOrder = -9; stars.name = 'atmo:stars';

  const moonU = { uLight: { value: new THREE.Vector3(0, 0, 1) }, uNight: { value: 0 } };
  const moon = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ uniforms: moonU,
    vertexShader: MOON_VS, fragmentShader: MOON_FS, transparent: true, depthWrite: false, fog: false }));
  moon.frustumCulled = false; moon.renderOrder = -8; moon.name = 'atmo:moon';
  scene.add(dome, stars, moon);

  const right = new THREE.Vector3(), up = new THREE.Vector3(), fwd = new THREE.Vector3();
  return {
    uniforms, dome, stars, moon,
    // state: { sunDir, moonDir, zenith, horizon, ground, sunColor, sunVis, night, hours, t }
    update(camera, st) {
      uniforms.uSunDir.value.copy(st.sunDir); uniforms.uMoonDir.value.copy(st.moonDir);
      uniforms.uZenith.value.copy(st.zenith); uniforms.uHorizon.value.copy(st.horizon);
      uniforms.uGround.value.copy(st.ground); uniforms.uSunColor.value.copy(st.sunColor);
      uniforms.uSunVis.value = st.sunVis; uniforms.uNight.value = st.night;
      dome.position.copy(camera.position);
      stars.position.copy(camera.position);
      stars.rotation.set(0.45, (st.hours / 24) * Math.PI * 2, 0);   // slow sky rotation through the night
      starU.uTime.value = st.t; starU.uNight.value = st.night; starU.uPixelRatio.value = renderer.getPixelRatio();
      // moon billboard at 380 m along moonDir, facing the camera; lit from the sun direction (phase)
      moon.position.copy(camera.position).addScaledVector(st.moonDir, 380);
      moon.scale.setScalar(13);
      moon.lookAt(camera.position);
      moon.updateMatrixWorld();
      right.setFromMatrixColumn(moon.matrixWorld, 0).normalize();
      up.setFromMatrixColumn(moon.matrixWorld, 1).normalize();
      fwd.setFromMatrixColumn(moon.matrixWorld, 2).normalize();
      const L = st.sunDir;
      moonU.uLight.value.set(L.dot(right), L.dot(up), L.dot(fwd) + 0.35);   // bias keeps a gibbous, readable moon
      moonU.uNight.value = Math.min(1, st.night * 1.2) * THREE.MathUtils.smoothstep(st.moonDir.y, -0.03, 0.05);
      moon.visible = moonU.uNight.value > 0.01;
      stars.visible = st.night > 0.01;
    },
  };
}
