// Cat motion (B3): gait blending, two-bone foot IK on the terrain, body pitch, head stabilisation, tail modes,
// ears, and the pose/action layer. Works in the cat's local frame (+z forward) at size 1, sagittal-plane IK.
import * as THREE from 'three';
import { BONES, ROOT, PELVIS, SPINE1, SPINE2, CHEST, NECK, HEAD, JAW, EAR_L, EAR_R, TAIL, LEGS, restAngle, segLen } from './rigdef.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const off = (i) => { const b = BONES[i], p = BONES[b.parent]; return [b.pos.y - p.pos.y, b.pos.z - p.pos.z]; };
const rot = (o, a) => [o[0] * Math.cos(a) - o[1] * Math.sin(a), o[0] * Math.sin(a) + o[1] * Math.cos(a)];
const add = (p, o, a) => { const r = rot(o, a); return [p[0] + r[0], p[1] + r[1]]; };
const LEGD = LEGS.map((L) => ({ ...L, len: L.bones.map(segLen), a0: L.bones.map(restAngle), off: off(L.bones[0]),
  toe: [BONES[L.bones[2]].end.y, BONES[L.bones[2]].end.z], a3: restAngle(L.bones[2]) }));
const OFF = { pelvis: off(PELVIS), s1: off(SPINE1), s2: off(SPINE2), chest: off(CHEST), neck: off(NECK), head: off(HEAD) };

// Gait keys (normalized speed = speed / size). Leg order LF, RF, LH, RH.
const GK = [
  { s: 0.7, off: [0.25, 0.75, 0.0, 0.5], duty: 0.64, stride: 0.42, lift: 0.032, flex: 0.03, bob: 0.005 },
  { s: 1.6, off: [0.5, 1.0, 0.0, 0.5], duty: 0.5, stride: 0.62, lift: 0.045, flex: 0.07, bob: 0.010 },
  { s: 4.5, off: [0.62, 0.52, 0.0, 0.1], duty: 0.36, stride: 1.25, lift: 0.07, flex: 0.30, bob: 0.028 },
];
function gaitAt(s) {
  if (s <= GK[0].s) { const g = GK[0]; return { ...g, stride: lerp(0.14, g.stride, s / g.s), run: 0 }; }
  const k = s < GK[1].s ? 0 : 1, a = GK[k], b = GK[k + 1], t = clamp((s - a.s) / (b.s - a.s), 0, 1);
  const L = (x, y) => lerp(x, y, t);
  return { off: a.off.map((o, i) => L(o, b.off[i])), duty: L(a.duty, b.duty), stride: L(a.stride, b.stride), lift: L(a.lift, b.lift),
    flex: L(a.flex, b.flex), bob: L(a.bob, b.bob), run: k === 1 ? t : 0 };
}

// Tail mode poses: pitch per bone (+ raises), yaw curl per bone.
const TAILP = {
  relaxed: { p: [-0.45, -0.15, 0.05, 0.12, 0.15], y: [0, 0, 0, 0, 0] },
  up: { p: [1.3, 0.12, 0.0, -0.05, 0.2], y: [0, 0, 0, 0, 0] },
  question: { p: [1.25, 0.15, 0.4, 0.75, 0.8], y: [0, 0, 0.05, 0.1, 0.1] },
  low: { p: [-0.8, -0.2, 0.05, 0.2, 0.3], y: [0, 0, 0, 0, 0] },
  puffed: { p: [1.15, 0.2, -0.15, -0.2, -0.15], y: [0, 0, 0, 0, 0] },
  lashing: { p: [-0.05, 0.05, 0.05, 0.05, 0.08], y: [0, 0, 0, 0, 0] },
  tucked: { p: [-1.35, -0.45, -0.3, -0.2, -0.15], y: [0.25, 0.3, 0.3, 0.3, 0.3] },
};
const MODES = Object.keys(TAILP).filter((k) => k !== 'relaxed');

export function createMotionState() {
  const tw = {}; for (const m of MODES) tw[m] = m === 'up' ? 1 : 0;
  return { phase: Math.random(), speed: 0, tw, sit: 0, lying: 0, curl: 0, pitch: 0, rootY: 0, look: [0, 0], stance: [1, 1, 1, 1],
    blinkT: 2 + Math.random() * 4, blink: 0, twitch: [0, 0], twitchT: 3 + Math.random() * 5, out: { eyeOpen: 1, pupil: 0.4, tailPuff: 0, steps: [] } };
}

const bump = (t, a, b) => smoothstep(t, a, a + (b - a) * 0.3) * (1 - smoothstep(t, b - (b - a) * 0.3, b));

// bones: THREE.Bone[] for this rig; e: entity; env: { t, dt, ground(xLocal, zLocal) -> yLocal, look: [x,y,z]|null local }
export function animate(st, bones, e, env) {
  const { dt, t } = env, P = e.pose, size = e.size || 1;
  const s = (e.speed || 0) / size;
  st.speed = lerp(st.speed, s, 1 - Math.exp(-dt * 8));
  const g = gaitAt(st.speed), mov = smoothstep(st.speed, 0.03, 0.2);
  st.phase = (st.phase + dt * st.speed / g.stride) % 1;

  // ---- pose layer (+ actions) ----
  const A = e.action, at = A && A.duration > 0 ? clamp((t - A.start) / A.duration, 0, 1) : 0, aw = A ? (A.duration > 0 ? bump(at, 0, 1) : 1) : 0;
  const an = A ? A.name : '';
  const X = { crouch: P.crouch || 0, arch: P.arch || 0, headPitch: 0, headYaw: 0, headRoll: 0, neckPitch: 0, jaw: 0, rootZ: 0, rootY: 0,
    eyeMul: 1, ears: P.ears || 0, earsSide: P.earsSide || 0, pelvisYaw: 0, legs: [null, null, null, null], sitWant: P.sit || 0 };
  if (an === 'slowBlink') { X.eyeMul = 1 - 0.93 * smoothstep(at, 0.1, 0.35) * (1 - smoothstep(at, 0.6, 0.9)); X.headPitch += 0.12 * aw; X.ears += 0.2 * aw; }
  if (an === 'sniff') { X.neckPitch += 0.45 * aw; X.headPitch += 0.15 * aw + 0.04 * Math.sin(t * 38) * aw; X.ears += 0.6 * aw; X.rootZ += 0.02 * aw; }
  if (an === 'headBump') { const k = Math.sin(at * Math.PI); X.neckPitch += -0.25 * k; X.headPitch += -0.2 * k; X.headRoll += 0.45 * Math.sin(at * Math.PI * 2) * k;
    X.headYaw += 0.3 * Math.sin(at * Math.PI * 2) * k; X.rootZ += 0.05 * k; X.eyeMul = 1 - 0.7 * k; X.ears -= 0.3 * k; }
  if (an === 'meow') { X.jaw = 0.5 * bump(at, 0.1, 0.8); X.headPitch -= 0.25 * aw; X.ears += 0.2 * aw; }
  if (an === 'sit') X.sitWant = 1;
  if (an === 'pounce') {
    const wig = 1 - smoothstep(at, 0.4, 0.45), leap = bump(at, 0.42, 0.72), land = bump(at, 0.68, 1);
    X.crouch = Math.max(X.crouch, 0.85 * wig * smoothstep(at, 0, 0.15) + 0.4 * land);
    X.pelvisYaw = 0.18 * Math.sin(t * 34) * wig * smoothstep(at, 0.12, 0.2);
    X.rootZ += 0.2 * leap + 0.1 * smoothstep(at, 0.6, 0.75); X.rootY += 0.09 * Math.sin(clamp((at - 0.42) / 0.3, 0, 1) * Math.PI);
    X.ears += 0.8 * aw; X.headPitch += 0.2 * wig;
    if (leap > 0.01) { X.legs[0] = { w: leap, dz: 0.12, dy: 0.06, a3: 0.6 }; X.legs[1] = { w: leap, dz: 0.12, dy: 0.06, a3: 0.6 }; }
  }
  if (an === 'groom') {
    X.sitWant = Math.max(X.sitWant, 0.9 * (1 - mov));
    const lick = 0.04 * Math.sin(t * 24);
    if (A.targetId && env.look) { X.headPitch += 0.25 * aw + lick * aw; X.neckPitch += 0.2 * aw; }
    else if (at < 0.5) { const k = bump(at, 0, 0.5); X.legs[1] = { w: k, abs: [-0.03, 0.235, 0.215], a3: 1.9 }; X.headPitch += (0.55 + lick) * k; X.headYaw -= 0.2 * k; }
    else { const k = bump(at, 0.5, 1); X.headYaw += 1.2 * k; X.headPitch += (0.65 + lick) * k; X.neckPitch += 0.15 * k; X.headRoll += 0.2 * k; }
  }
  if (e.vocal && (e.vocal.kind === 'meow' || e.vocal.kind === 'hiss')) X.jaw = Math.max(X.jaw, (e.vocal.kind === 'hiss' ? 0.4 : 0.5) * e.vocal.level);

  const k4 = 1 - Math.exp(-dt * 4);
  st.sit = lerp(st.sit, X.sitWant * (1 - mov), 1 - Math.exp(-dt * 3));
  st.lying = lerp(st.lying, (P.lying || 0) * (1 - mov), k4);
  st.curl = lerp(st.curl, st.lying * clamp(1.4 - (P.eyeOpen ?? 1) * 1.6, 0, 1), 1 - Math.exp(-dt * 1.5));
  const sit = st.sit * (1 - st.lying), lying = st.lying, curl = st.curl;
  const crouch = X.crouch * (1 - lying);

  // ---- body: ground, pitch, height ----
  const R = (i) => bones[i].rotation;
  for (const b of bones) b.rotation.set(0, 0, 0);
  const gF = 0.5 * (env.ground(0.04, 0.16) + env.ground(-0.04, 0.16)), gH = 0.5 * (env.ground(0.043, -0.18) + env.ground(-0.043, -0.18));
  st.pitch = lerp(st.pitch, Math.atan2(gF - gH, 0.34) * (1 - lying * 0.5), k4 * 2);
  const bobV = g.bob * mov * (g.run > 0.5 ? Math.cos(st.phase * Math.PI * 2) : Math.cos(st.phase * Math.PI * 4));
  const rootY = 0.5 * (gF + gH) + bobV - 0.075 * crouch - 0.142 * lying - 0.14 * sit + 0.025 * X.arch * (1 - sit) + X.rootY;
  bones[ROOT].position.set(0, rootY, X.rootZ - 0.02 * sit);
  R(ROOT).x = -st.pitch - 0.06 * crouch;
  R(ROOT).z = clamp((e.turnRate || 0) * st.speed * 0.03, -0.18, 0.18);

  // spine: flex with gait, arch, sit, curl, turn
  const flex = g.flex * mov * Math.sin(st.phase * Math.PI * 2);
  const arch = X.arch * (1 - sit) * (1 - lying) + flex;
  R(PELVIS).x = -0.5 * sit + 0.08 * crouch; R(PELVIS).y = X.pelvisYaw;
  R(SPINE1).x = -0.35 * arch; R(SPINE2).x = 0.15 * arch; R(CHEST).x = 0.25 * arch - 0.04 * crouch;
  const turn = clamp((e.turnRate || 0) * 0.06, -0.2, 0.2);
  R(SPINE1).y = turn + 0.42 * curl; R(SPINE2).y = turn + 0.42 * curl; R(CHEST).y = turn + 0.35 * curl;
  // breathing
  R(SPINE2).x += 0.012 * Math.sin(t * (lying > 0.5 ? 1.6 : 2.4));

  // ---- 2D forward kinematics for joint positions ----
  const c0 = R(ROOT).x, root = [rootY, X.rootZ - 0.02 * sit];
  const pel = add(root, OFF.pelvis, c0), cP = c0 + R(PELVIS).x;
  const s1 = add(pel, OFF.s1, cP), cS1 = cP + R(SPINE1).x, s2 = add(s1, OFF.s2, cS1), cS2 = cS1 + R(SPINE2).x;
  const ch = add(s2, OFF.chest, cS2), cC = cS2 + R(CHEST).x;

  // ---- head and neck ----
  let lookYaw = 0, lookPitch = 0;
  if (env.look) {
    const [lx, ly, lz] = env.look, hz = ch[1] + 0.12, hy = ch[0] + 0.08;
    lookYaw = clamp(Math.atan2(lx, lz - hz), -1.4, 1.4); lookPitch = clamp(Math.atan2(hy - ly, Math.hypot(lx, lz - hz)), -0.5, 0.7);
    if (lz - hz < -0.1 && Math.abs(lookYaw) > 1.3) lookYaw = 0;
  }
  st.look[0] = lerp(st.look[0], lookYaw * (1 - curl), k4 * 1.5); st.look[1] = lerp(st.look[1], lookPitch, k4 * 1.5);
  const headAbs = st.look[1] + X.headPitch + 0.55 * curl + 0.15 * crouch - 0.12 * sit + 0.08 * g.run * mov;
  R(NECK).x = 0.4 * (headAbs - cC) + X.neckPitch + 0.25 * curl; R(HEAD).x = headAbs - cC - R(NECK).x;
  R(NECK).x -= 0.15 * crouch;
  const yaw = st.look[0] + X.headYaw;
  R(NECK).y = 0.45 * yaw + 0.5 * curl; R(HEAD).y = 0.55 * yaw + 0.35 * curl; R(HEAD).z = X.headRoll + 0.25 * curl;
  R(JAW).x = X.jaw;

  // ears: forward/flat/airplane, plus idle twitches
  st.twitchT -= env.dt;
  if (st.twitchT < 0) { st.twitchT = 2 + Math.random() * 6; st.twitch[Math.random() < 0.5 ? 0 : 1] = 1; }
  for (let i = 0; i < 2; i++) {
    st.twitch[i] = Math.max(0, st.twitch[i] - env.dt * 6);
    const sgn = i === 0 ? 1 : -1, ears = clamp(X.ears, -1, 1), flat = Math.max(0, -ears), fwd = Math.max(0, ears), side = clamp(X.earsSide, 0, 1);
    const b = bones[i === 0 ? EAR_L : EAR_R];
    b.rotation.x = 0.3 * fwd - 0.55 * flat - 0.2 * side + 0.25 * Math.sin(st.twitch[i] * Math.PI);
    b.rotation.z = -sgn * (0.15 * fwd + 0.95 * flat + 0.8 * side) + sgn * 0.1;
    b.rotation.y = sgn * (0.9 * side + 0.4 * flat - 0.1 * fwd);
  }

  // ---- legs: gait targets -> IK ----
  const hip = (L) => add(L.front ? ch : pel, L.off, L.front ? cC : cP);
  const steps = st.out.steps; steps.length = 0;
  LEGD.forEach((L, i) => {
    const J = hip(L), cum = L.front ? cC : cP;
    const ph = (st.phase + g.off[i]) % 1;
    let dz, lift = 0, sw = 0;
    if (ph < g.duty) { dz = g.stride * (0.5 - ph / g.duty); }
    else { const u = (ph - g.duty) / (1 - g.duty); dz = g.stride * (-0.5 + smoothstep(u, 0, 1)); sw = Math.sin(Math.PI * u); lift = g.lift * Math.pow(sw, 0.8); }
    const inStance = ph < g.duty ? 1 : 0;
    if (inStance && !st.stance[i] && mov > 0.5) steps.push(i);
    st.stance[i] = inStance;
    const nz = J[1] + (L.front ? 0.016 : -0.015);
    let tz = nz + dz * mov * (L.front ? 0.9 : 1), a3 = L.a3 + sw * mov * (L.front ? 1.5 : 0.9);
    // sit / lying / curl targets
    if (L.front) { tz = lerp(tz, J[1] + 0.03, sit); tz = lerp(tz, J[1] + 0.05 - 0.07 * (1 - curl), lying); a3 = lerp(a3, -0.2, sit); a3 = lerp(a3, lerp(1.7, -1.2, curl), lying); }
    else { tz = lerp(tz, J[1] + 0.085, sit); tz = lerp(tz, J[1] + 0.07, lying); a3 = lerp(lerp(a3, -1.5, sit), -1.45, lying); }
    const x = L.side * (L.front ? 0.04 : 0.043) * (1 + 0.25 * sit * (L.front ? 0 : 1));
    let ty = env.ground(x, tz) + L.toe[0] + lift * mov + (L.front ? 0.004 : 0) * lying;
    const o = X.legs[i];
    if (o) {
      if (o.abs) { ty = lerp(ty, o.abs[1], o.w); tz = lerp(tz, o.abs[2], o.w); }
      else { ty += o.dy * o.w; tz += o.dz * o.w; }
      a3 = lerp(a3, o.a3, o.w);
    }
    solveLeg(bones, L, J, cum, ty, tz, a3);
  });
  st.out.groundToe = 0;

  // ---- tail ----
  const kt = 1 - Math.exp(-dt / 0.3 * 3);
  for (const m of MODES) st.tw[m] = lerp(st.tw[m], P.tail === m ? 1 : 0, kt);
  let tws = 0; for (const m of MODES) tws += st.tw[m];
  const amt = clamp(P.tailAmount ?? 1, 0, 1);
  const lash = st.tw.lashing * amt;
  for (let j = 0; j < 5; j++) {
    let p = 0, y = 0;
    for (const m of MODES) { p += TAILP[m].p[j] * st.tw[m]; y += TAILP[m].y[j] * st.tw[m]; }
    if (tws > 0) { p /= tws; y /= tws; }
    p = lerp(TAILP.relaxed.p[j], p, amt); y *= amt;
    // running: tail streams back as a counterweight; sit/lying: rests on the ground and wraps
    p = lerp(p, [0.3, 0.0, 0.0, 0.02, 0.05][j], 0.7 * g.run * mov);
    p = lerp(p, [-1.1, 0.4, 0.35, 0.1, 0.05][j], Math.max(sit, lying) * (1 - st.tw.up * 0.3));
    y += (0.3 * sit + 0.5 * lying + 0.15 * curl) * (j > 0 ? 1 : 0.6);
    y += 0.12 * (1 - lash) * Math.sin(t * 1.3 - j * 0.55) * (1 - mov * 0.5) * (1 - lying * 0.7);
    y += 0.55 * lash * Math.sin(t * 6.5 - j * 0.6) * (0.5 + j * 0.15);
    y -= 0.18 * mov * Math.sin(st.phase * Math.PI * 2 - j * 0.5) * (1 - g.run * 0.5);
    p += 0.06 * mov * Math.cos(st.phase * Math.PI * 4 - j * 0.6);
    bones[TAIL[j]].rotation.set(p, y, 0, 'YXZ');
  }
  if (TAIL.length) bones[TAIL[0]].rotation.x -= R(PELVIS).x * 0.5 + c0 * 0.5;

  // ---- eyes and fur outputs ----
  st.blinkT -= dt;
  if (st.blinkT < 0) { st.blinkT = 2.5 + Math.random() * 5; st.blink = 1; }
  st.blink = Math.max(0, st.blink - dt * 7);
  st.out.eyeOpen = clamp((P.eyeOpen ?? 1) * X.eyeMul * (1 - Math.sin(st.blink * Math.PI) * 0.95), 0, 1);
  st.out.pupil = clamp(P.pupil ?? 0.4, 0, 1);
  st.out.tailPuff = 2.2 * st.tw.puffed * amt;
  return st.out;
}

const _rot = (bones, i) => bones[i].rotation;
function solveLeg(bones, L, J, cum, ty, tz, a3) {
  const [l1, l2, l3] = L.len, [b1, b2, b3] = L.bones;
  const wy = ty + l3 * Math.cos(a3), wz = tz + l3 * Math.sin(a3);
  const dy = wy - J[0], dz = wz - J[1];
  const d = clamp(Math.hypot(dy, dz), Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4);
  const base = Math.atan2(-dz, -dy);
  const a1d = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const a1 = L.front ? base + a1d : base - a1d;
  const ky = J[0] - l1 * Math.cos(a1), kz = J[1] - l1 * Math.sin(a1);
  const a2 = Math.atan2(-(wz - kz), -(wy - ky));
  const R1 = a1 - L.a0[0], R2 = a2 - L.a0[1], R3 = a3 - L.a0[2];
  _rot(bones, b1).x = R1 - cum; _rot(bones, b2).x = R2 - R1; _rot(bones, b3).x = R3 - R2;
}
