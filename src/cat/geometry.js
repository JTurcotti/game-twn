// Shared procedural cat geometry (B3): lofted torso, legs and tail, sculpted head, ears, eyes, nose, whiskers.
// Built once in the rest pose and skinned with smooth inverse-distance weights over each part's bone chain.
import * as THREE from 'three';
import { BONES, ROOT, PELVIS, SPINE1, SPINE2, CHEST, NECK, HEAD, JAW, EAR_L, EAR_R, TAIL, LEGS, EYES, EYE_R, EYE_DIRS, REGION } from './rigdef.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3();
function segDist(p, a, b) {
  _v.subVectors(b, a); const l2 = _v.lengthSq();
  const t = l2 > 0 ? Math.max(0, Math.min(1, _w.subVectors(p, a).dot(_v) / l2)) : 0;
  return _w.copy(a).addScaledVector(_v, t).distanceTo(p);
}

// One part = arrays of positions, indices, plus a weighting rule.
class Part {
  constructor(region) { this.pos = []; this.idx = []; this.region = region; this.fur = []; this.reg = []; }
  vert(x, y, z, fur = 1, region = this.region) { this.pos.push(x, y, z); this.fur.push(fur); this.reg.push(region); return this.pos.length / 3 - 1; }
  tri(a, b, c) { this.idx.push(a, b, c); }
}

// Loft a tube along points[] with ring radius function rad(i, theta) -> [rx, ry]. Caps both ends.
function loft(part, pts, rad, seg, furFn = () => 1) {
  const ref = new THREE.Vector3(1, 0, 0), t = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
  const rings = [];
  for (let i = 0; i < pts.length; i++) {
    t.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize();
    u.copy(ref).addScaledVector(t, -t.dot(ref)).normalize(); v.crossVectors(t, u);
    const ring = [];
    for (let k = 0; k < seg; k++) {
      const th = (k / seg) * Math.PI * 2, [rx, ry] = rad(i, th);
      const p = pts[i].clone().addScaledVector(u, Math.cos(th) * rx).addScaledVector(v, Math.sin(th) * ry);
      ring.push(part.vert(p.x, p.y, p.z, furFn(i, th, p)));
    }
    rings.push(ring);
  }
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < seg; k++) {
    const a = rings[i][k], b = rings[i][(k + 1) % seg], c = rings[i + 1][k], d = rings[i + 1][(k + 1) % seg];
    part.tri(a, b, c); part.tri(b, d, c);
  }
  const c0 = pts[0].clone().addScaledVector(t.subVectors(pts[0], pts[1]).normalize(), 0.004);
  const c1 = pts[pts.length - 1].clone().addScaledVector(t.subVectors(pts[pts.length - 1], pts[pts.length - 2]).normalize(), 0.006);
  const s0 = part.vert(c0.x, c0.y, c0.z, furFn(0, 0, c0)), s1 = part.vert(c1.x, c1.y, c1.z, furFn(pts.length - 1, 0, c1));
  const r0 = rings[0], r1 = rings[rings.length - 1];
  for (let k = 0; k < seg; k++) { part.tri(s0, r0[(k + 1) % seg], r0[k]); part.tri(s1, r1[k], r1[(k + 1) % seg]); }
}

// Ellipsoid with an optional sculpt(p, n) -> p function.
function blob(part, c, r, ws = 20, hs = 14, furFn = () => 1, sculpt = null, regionFn = null) {
  const g = new THREE.SphereGeometry(1, ws, hs), P = g.attributes.position, base = part.pos.length / 3;
  for (let i = 0; i < P.count; i++) {
    const p = new THREE.Vector3(P.getX(i) * r.x, P.getY(i) * r.y, P.getZ(i) * r.z).add(c);
    if (sculpt) sculpt(p, P.getX(i), P.getY(i), P.getZ(i));
    part.vert(p.x, p.y, p.z, furFn(p), regionFn ? regionFn(p, P.getX(i), P.getY(i), P.getZ(i)) : part.region);
  }
  const I = g.index.array;
  for (let i = 0; i < I.length; i += 3) part.tri(base + I[i], base + I[i + 1], base + I[i + 2]);
  g.dispose();
}

function torso() {
  // z, centre y, rx, ry top, ry bottom
  const rows = [[-0.250, 0.229, 0.022, 0.022, 0.022], [-0.230, 0.229, 0.050, 0.047, 0.056], [-0.195, 0.226, 0.066, 0.060, 0.074],
    [-0.135, 0.223, 0.064, 0.057, 0.070], [-0.065, 0.221, 0.057, 0.053, 0.062], [0.015, 0.220, 0.062, 0.055, 0.080],
    [0.085, 0.222, 0.066, 0.058, 0.094], [0.145, 0.232, 0.060, 0.057, 0.086], [0.190, 0.252, 0.047, 0.050, 0.062],
    [0.226, 0.280, 0.039, 0.039, 0.045], [0.256, 0.304, 0.032, 0.032, 0.032]];
  const N = 26, pts = [], rr = [];
  const cr = (a, b, c, d, t) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  for (let i = 0; i < N; i++) {
    const f = (i / (N - 1)) * (rows.length - 1), k = Math.min(rows.length - 2, Math.floor(f)), t = f - k;
    const R = (j) => rows[Math.max(0, Math.min(rows.length - 1, j))];
    const row = [0, 1, 2, 3, 4].map((c) => cr(R(k - 1)[c], R(k)[c], R(k + 1)[c], R(k + 2)[c], t));
    pts.push(new THREE.Vector3(0, row[1], row[0])); rr.push(row);
  }
  const part = new Part(REGION.torso);
  loft(part, pts, (i, th) => [rr[i][2], Math.sin(th) > 0 ? rr[i][3] : rr[i][4]], 24);
  part.bones = [PELVIS, SPINE1, SPINE2, CHEST, NECK];
  return part;
}

function head() {
  const part = new Part(REGION.head);
  const fur = (p) => { let m = 1; for (const e of EYES) m = Math.min(m, THREE.MathUtils.smoothstep(p.distanceTo(e), 0.014, 0.03));
    return 0.15 + 0.4 * m + 0.25 * THREE.MathUtils.smoothstep(-p.z, -0.29, -0.25); };
  // Cranium: wider cheeks low at the back, flatter forehead, slight stop above the eyes.
  blob(part, new THREE.Vector3(0, 0.318, 0.274), new THREE.Vector3(0.045, 0.039, 0.045), 28, 20, fur, (p, x, y, z) => {
    p.x *= 1 + 0.16 * Math.max(0, -y) * (1 - Math.abs(z) * 0.4);           // cheeks
    p.z -= 0.006 * Math.max(0, y) * Math.max(0, z);                           // flatter brow
    p.y -= 0.004 * Math.max(0, z) * Math.max(0, -y);
  });
  // Whisker pads, chin (jaw), nose leather.
  for (const s of [1, -1]) blob(part, new THREE.Vector3(0.0105 * s, 0.3045, 0.3045), new THREE.Vector3(0.0125, 0.0098, 0.0105), 12, 9, () => 0.35);
  blob(part, new THREE.Vector3(0, 0.3135, 0.312), new THREE.Vector3(0.0095, 0.008, 0.013), 10, 8, () => 0.3);           // bridge
  blob(part, new THREE.Vector3(0, 0.2915, 0.298), new THREE.Vector3(0.0105, 0.0072, 0.0115), 10, 8, () => 0.35, null, () => REGION.head);
  blob(part, new THREE.Vector3(0, 0.3115, 0.3235), new THREE.Vector3(0.0056, 0.004, 0.0038), 10, 6, () => 0, (p, x, y) => { p.x *= 1 - 0.35 * Math.max(0, -y); }, () => REGION.nose);
  // Eyes (region eye, no fur), slightly flattened along the look direction.
  EYES.forEach((e) => blob(part, e, new THREE.Vector3(EYE_R, EYE_R * 0.95, EYE_R), 16, 12, () => 0, null, () => REGION.eye));
  // Whiskers: thin ribbons fanning out from the pads.
  for (const s of [1, -1]) for (let k = 0; k < 5; k++) {
    const o = new THREE.Vector3(0.015 * s, 0.3025 + k * 0.0022, 0.312), a = (k - 2) * 0.12;
    const d = new THREE.Vector3(s * Math.cos(a) * 0.9, Math.sin(a) * 0.5 - 0.05, 0.25).normalize().multiplyScalar(0.062);
    const w = 0.00045, i0 = part.vert(o.x, o.y - w, o.z, 0, REGION.whisker), i1 = part.vert(o.x, o.y + w, o.z, 0, REGION.whisker);
    const m = o.clone().addScaledVector(d, 0.5); m.y -= 0.004;
    const i2 = part.vert(m.x, m.y - w * 0.7, m.z, 0, REGION.whisker), i3 = part.vert(m.x, m.y + w * 0.7, m.z, 0, REGION.whisker);
    const t = o.clone().add(d); t.y -= 0.012; const i4 = part.vert(t.x, t.y, t.z, 0, REGION.whisker);
    part.tri(i0, i2, i1); part.tri(i1, i2, i3); part.tri(i2, i4, i3);
    part.tri(i0, i1, i2); part.tri(i1, i3, i2); part.tri(i2, i3, i4);
  }
  part.bones = [HEAD, NECK, JAW];
  part.weight = (p) => {
    const jaw = p.y < 0.297 && p.z > 0.288 ? THREE.MathUtils.smoothstep(0.297 - p.y, 0, 0.004) : 0;
    const neck = THREE.MathUtils.smoothstep(0.262 - p.z, 0, 0.03) * 0.5;
    return [[HEAD, 1 - jaw - neck], [NECK, neck], [JAW, jaw]];
  };
  return part;
}

function ear(bi) {
  const part = new Part(REGION.ear), b = BONES[bi], s = Math.sign(b.pos.x);
  const tip = BONES[bi].end, base = b.pos;
  const across = new THREE.Vector3(1, 0, -0.25 * s).normalize(), up = tip.clone().sub(base);
  const rows = 6, cols = 7;
  const grid = [];
  for (let r = 0; r <= rows; r++) {
    const t = r / rows, w = 0.0175 * (1 - t) ** 0.8 + 0.0012, row = [];
    for (let c = 0; c <= cols; c++) {
      const a = (c / cols) * 2 - 1;  // -1..1 across
      const cup = 0.006 * (1 - a * a) * (1 - t);   // concave front
      const p = base.clone().addScaledVector(up, t).addScaledVector(across, a * w);
      p.z -= cup + 0.002; row.push(p);
    }
    grid.push(row);
  }
  // front (inner, concave) and back (outer) sheets, joined at the rim.
  const front = grid.map((row, r) => row.map((p) => part.vert(p.x, p.y, p.z + 0.0005, 0.15, REGION.innerEar)));
  const back = grid.map((row, r) => row.map((p) => part.vert(p.x, p.y, p.z - 0.0015 - 0.0025 * (1 - r / rows), 0.55)));
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    part.tri(front[r][c], front[r][c + 1], front[r + 1][c]); part.tri(front[r][c + 1], front[r + 1][c + 1], front[r + 1][c]);
    part.tri(back[r][c], back[r + 1][c], back[r][c + 1]); part.tri(back[r][c + 1], back[r + 1][c], back[r + 1][c + 1]);
  }
  for (let r = 0; r < rows; r++) for (const c of [0, cols]) {
    const fl = c === 0;
    if (fl) { part.tri(front[r][c], front[r + 1][c], back[r][c]); part.tri(back[r][c], front[r + 1][c], back[r + 1][c]); }
    else { part.tri(front[r][c], back[r][c], front[r + 1][c]); part.tri(back[r][c], back[r + 1][c], front[r + 1][c]); }
  }
  part.bones = [bi, HEAD];
  part.weight = (p) => { const t = THREE.MathUtils.clamp((p.y - base.y) / 0.01, 0, 1); return [[bi, 0.3 + 0.7 * t], [HEAD, 0.7 - 0.7 * t]]; };
  return part;
}

function legPart(L) {
  const part = new Part(REGION.leg), [a, b, c] = L.bones, B = BONES;
  const P = [B[a].pos, B[b].pos, B[c].pos, B[c].end];
  // top extends up into the body so the joint is buried in the torso
  const top = P[0].clone().add(new THREE.Vector3(-L.side * 0.016, 0.022, L.front ? -0.012 : 0.01));
  const pts = [top], rads = [];
  const prof = L.front ? [0.030, 0.033, 0.0225, 0.0165, 0.0138, 0.0122, 0.0112] : [0.040, 0.045, 0.026, 0.0155, 0.0125, 0.0115, 0.011];
  const ctrl = [top, P[0], P[1], P[2], P[3]];
  const all = [];
  for (let s = 0; s < 4; s++) for (let k = 0; k < 4; k++) all.push(ctrl[s].clone().lerp(ctrl[s + 1], k / 4));
  all.push(P[3].clone());
  const rf = (t) => { const f = t * (prof.length - 1), i = Math.min(prof.length - 2, Math.floor(f)); return THREE.MathUtils.lerp(prof[i], prof[i + 1], f - i); };
  loft(part, all, (i) => { const r = rf(i / (all.length - 1)); return [r * (L.front ? 0.92 : 0.75), r]; }, 12, (i) => (i < 5 ? 1 : 0.6));
  // Paw: rounded, flat underneath, toes forward.
  const pc = new THREE.Vector3(P[3].x, 0.0105, P[3].z - 0.003);
  blob(part, pc, new THREE.Vector3(0.0145, 0.0105, 0.0195), 14, 10, () => 0.45, (p, x, y, z) => {
    if (y < -0.3) p.y = pc.y - 0.0105 * 0.3 - (p.y - (pc.y - 0.0105 * 0.3)) * -0.15;
  });
  part.bones = [L.parentBone, a, b, c];
  return part;
}

function tailPart() {
  const part = new Part(REGION.tail), pts = [BONES[PELVIS].pos.clone().lerp(BONES[TAIL[0]].pos, 0.6)];
  for (const i of TAIL) for (let k = 0; k < 3; k++) pts.push(BONES[i].pos.clone().lerp(BONES[i].end, k / 3));
  pts.push(BONES[TAIL[4]].end.clone());
  loft(part, pts, (i) => { const t = i / (pts.length - 1), r = 0.0165 * (1 - 0.45 * t) + (t > 0.95 ? -0.006 : 0); return [r, r]; }, 12);
  part.bones = [PELVIS, ...TAIL];
  return part;
}

function weightsFor(part, p) {
  if (part.weight) return part.weight(p);
  return part.bones.map((bi) => [bi, 1 / (segDist(p, BONES[bi].pos, BONES[bi].end) + 0.006) ** 4]);
}

export function buildCatGeometry() {
  const parts = [torso(), head(), ear(EAR_L), ear(EAR_R), tailPart(), ...LEGS.map(legPart)];
  const pos = [], idx = [], si = [], sw = [], reg = [], fur = [];
  for (const part of parts) {
    const base = pos.length / 3;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(part.pos, 3)); g.setIndex(part.idx);
    for (let i = 0; i < part.pos.length / 3; i++) {
      const p = new THREE.Vector3(part.pos[i * 3], part.pos[i * 3 + 1], part.pos[i * 3 + 2]);
      const w = weightsFor(part, p).filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const tot = w.reduce((s, x) => s + x[1], 0) || 1;
      for (let k = 0; k < 4; k++) { si.push(w[k] ? w[k][0] : 0); sw.push(w[k] ? w[k][1] / tot : 0); }
      pos.push(p.x, p.y, p.z); reg.push(part.reg[i]); fur.push(part.fur[i]);
    }
    for (const j of part.idx) idx.push(base + j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setAttribute('region', new THREE.Float32BufferAttribute(reg, 1));
  g.setAttribute('furScale', new THREE.Float32BufferAttribute(fur, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.2, 0), 0.75);
  g.boundingBox = new THREE.Box3(new THREE.Vector3(-0.5, -0.2, -0.7), new THREE.Vector3(0.5, 0.8, 0.7));
  return g;
}

// Fur shells share every attribute of the body; instance i is shell i (gl_InstanceID in the shader).
export function makeShellGeometry(body, count) {
  const g = new THREE.InstancedBufferGeometry();
  for (const k of Object.keys(body.attributes)) g.setAttribute(k, body.attributes[k]);
  g.setIndex(body.index); g.instanceCount = count;
  g.boundingSphere = body.boundingSphere; g.boundingBox = body.boundingBox;
  return g;
}
export { ROOT };
