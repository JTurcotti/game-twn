// Day/night: sun and moon paths from clock.hours, sky colour keyframes by sun elevation, lights, fog and exposure.
// One directional light: the sun by day, the moon (cool tint) by night; its shadow camera follows the player.
import * as THREE from 'three';

const SUNRISE = 5.6, SUNSET = 19.4;
const c = (r, g, b) => new THREE.Color().setRGB(r, g, b);   // linear working-space colours

// Keyframes by sun elevation e = sunDir.y. Linear colours, tone-mapped by ACES afterwards.
const KEYS = [
  { e: -1.0, z: c(0.002, 0.004, 0.014), h: c(0.012, 0.018, 0.04), sun: c(0.8, 0.3, 0.1), hs: c(0.10, 0.13, 0.26), hg: c(0.03, 0.035, 0.04), hi: 0.55, ex: 1.75 },
  { e: -0.3, z: c(0.002, 0.004, 0.014), h: c(0.012, 0.018, 0.04), sun: c(0.8, 0.3, 0.1), hs: c(0.10, 0.13, 0.26), hg: c(0.03, 0.035, 0.04), hi: 0.55, ex: 1.75 },
  { e: -0.12, z: c(0.008, 0.014, 0.05), h: c(0.05, 0.04, 0.08), sun: c(0.9, 0.3, 0.12), hs: c(0.18, 0.18, 0.32), hg: c(0.04, 0.04, 0.05), hi: 0.6, ex: 1.6 },
  { e: 0.0, z: c(0.05, 0.08, 0.24), h: c(0.95, 0.28, 0.08), sun: c(1.0, 0.36, 0.1), hs: c(0.62, 0.45, 0.5), hg: c(0.16, 0.12, 0.08), hi: 0.95, ex: 1.25 },
  { e: 0.1, z: c(0.09, 0.17, 0.45), h: c(1.0, 0.46, 0.2), sun: c(1.0, 0.6, 0.3), hs: c(0.65, 0.62, 0.7), hg: c(0.22, 0.18, 0.11), hi: 0.9, ex: 1.1 },
  { e: 0.35, z: c(0.08, 0.24, 0.66), h: c(0.5, 0.66, 0.85), sun: c(1.0, 0.92, 0.8), hs: c(0.55, 0.7, 1.0), hg: c(0.25, 0.24, 0.14), hi: 0.8, ex: 1.0 },
  { e: 1.01, z: c(0.05, 0.2, 0.62), h: c(0.44, 0.6, 0.82), sun: c(1.0, 0.96, 0.9), hs: c(0.55, 0.7, 1.0), hg: c(0.25, 0.24, 0.14), hi: 0.8, ex: 0.95 },
];
const MOON_COLOR = c(0.55, 0.66, 1.0);

export function sunAngle(h) {
  // 0..PI across the day (SUNRISE..SUNSET), PI..2PI across the night, continuous at midnight
  if (h >= SUNRISE && h < SUNSET) return ((h - SUNRISE) / (SUNSET - SUNRISE)) * Math.PI;
  const nightLen = 24 - (SUNSET - SUNRISE);
  const into = h >= SUNSET ? h - SUNSET : h + 24 - SUNSET;
  return Math.PI + (into / nightLen) * Math.PI;
}

export function createDayNight(ctx) {
  const { scene, renderer } = ctx;
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.8);
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const HALF = 16;   // shadow box half-extent (m): tight around the player for crisp cat-scale shadows
  Object.assign(sun.shadow.camera, { left: -HALF, right: HALF, top: HALF, bottom: -HALF, near: 20, far: 130 });
  sun.shadow.camera.layers.enable(1);   // world shadow proxies (scatter.js SHADOW_LAYER) cast only for the sun
  sun.shadow.bias = -0.00015; sun.shadow.normalBias = 0.025; sun.shadow.radius = 1.2;
  scene.add(hemi, sun, sun.target);
  scene.fog = new THREE.Fog(0xffffff, 30, 190);
  scene.background = new THREE.Color();

  const st = {
    sunDir: new THREE.Vector3(), moonDir: new THREE.Vector3(), zenith: new THREE.Color(), horizon: new THREE.Color(),
    ground: new THREE.Color(), sunColor: new THREE.Color(), sunVis: 1, night: 0, hours: 0, t: 0, lightLevel: 1, elev: 0,
  };
  const tmpA = new THREE.Color(), right = new THREE.Vector3(), up = new THREE.Vector3(), lp = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const lerpKey = (e, field, out) => {
    let i = 0; while (i < KEYS.length - 2 && e > KEYS[i + 1].e) i++;
    const a = KEYS[i], b = KEYS[i + 1], t = THREE.MathUtils.clamp((e - a.e) / (b.e - a.e), 0, 1);
    if (out) return out.copy(a[field]).lerp(b[field], t);
    return a[field] + (b[field] - a[field]) * t;
  };

  function update(dt, focus) {
    const h = ctx.clock.hours;
    st.hours = h; st.t = ctx.clock.t;
    const a = sunAngle(h);
    st.sunDir.set(-Math.cos(a), Math.sin(a) * 0.92, 0.3).normalize();
    st.moonDir.set(Math.cos(a) * 0.9, -Math.sin(a) * 0.85, 0.42).normalize();
    const e = st.elev = st.sunDir.y;
    lerpKey(e, 'z', st.zenith); lerpKey(e, 'h', st.horizon); lerpKey(e, 'sun', st.sunColor);
    st.ground.copy(st.horizon).multiplyScalar(0.55);
    st.sunVis = THREE.MathUtils.smoothstep(e, -0.04, 0.01);
    st.night = 1 - THREE.MathUtils.smoothstep(e, -0.16, -0.02);

    // directional light: sun while it is up, else the moon
    const sunI = 3.4 * THREE.MathUtils.smoothstep(e, -0.03, 0.22);
    const moonUp = THREE.MathUtils.smoothstep(st.moonDir.y, 0.0, 0.15);
    const moonI = 0.55 * st.night * moonUp;
    const useSun = sunI >= moonI;
    const L = useSun ? st.sunDir : st.moonDir;
    sun.color.copy(useSun ? st.sunColor : MOON_COLOR);
    sun.intensity = useSun ? sunI : moonI;
    sun.castShadow = sun.intensity > 0.02;

    lerpKey(e, 'hs', hemi.color); lerpKey(e, 'hg', hemi.groundColor);
    hemi.intensity = lerpKey(e, 'hi');
    renderer.toneMappingExposure = lerpKey(e, 'ex');

    // fog matches the horizon, warmed towards the sun's colour at low sun
    tmpA.copy(st.horizon);   // equals the sky at y = 0, so distant terrain dissolves into the horizon
    scene.fog.color.copy(tmpA);
    scene.background.copy(tmpA);

    // shadow camera: centred on the player, snapped to shadow-map texels in light space (no shimmering)
    const texel = (2 * HALF) / sun.shadow.mapSize.x;
    right.crossVectors(Y, L); if (right.lengthSq() < 1e-6) right.set(1, 0, 0); right.normalize();
    up.crossVectors(L, right).normalize();
    lp.copy(focus);
    const dr = lp.dot(right), du = lp.dot(up);
    lp.addScaledVector(right, Math.round(dr / texel) * texel - dr).addScaledVector(up, Math.round(du / texel) * texel - du);
    sun.target.position.copy(lp);
    sun.position.copy(lp).addScaledVector(L, 80);
    sun.target.updateMatrixWorld();

    st.lightLevel = THREE.MathUtils.clamp(sun.intensity / 3.4 * 0.85 + hemi.intensity * 0.2 * (1 - st.night * 0.8), 0, 1);
    return st;
  }
  return { sun, hemi, state: st, update };
}
