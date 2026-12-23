// Procedural geometries for world scatter (B2): grass tuft, flower, fern, bush, reed, rocks, trunks, canopies,
// log and shed. All carry a linear-space `color` attribute; instance colours multiply on top.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';

const C = new THREE.Color();
function lin(hex) { C.set(hex); return [C.r, C.g, C.b]; }

// cheap 3D value noise for rock displacement
function vnoise3(x, y, z) {
  const h = (i, j, k) => { let n = Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const s = (t) => t * t * (3 - 2 * t), u = s(xf), v = s(yf), w = s(zf);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v), w) * 2 - 1;
}
const fbm3 = (x, y, z, o = 4) => { let a = 1, f = 1, s = 0, n = 0; for (let i = 0; i < o; i++) { s += a * vnoise3(x * f, y * f, z * f); n += a; a *= 0.5; f *= 2.03; } return s / n; };

function paint(geo, fn) {
  const p = geo.attributes.position, n = geo.attributes.normal, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const c = fn(p.getX(i), p.getY(i), p.getZ(i), n ? n.getY(i) : 1);
    col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// a tapered, bent blade strip: segs quads + tip triangle, in a plane at angle `ang`
function blades(count, { h = 0.4, w = 0.05, segs = 3, spread = 0.18, lean = 0.35, seed = 1, up = true }) {
  const r = mulberry32(seed), pos = [], nor = [], idx = [], hv = [];
  for (let b = 0; b < count; b++) {
    const ang = r() * Math.PI * 2, ox = (r() - 0.5) * spread, oz = (r() - 0.5) * spread;
    const bh = h * (0.6 + r() * 0.5), bw = w * (0.7 + r() * 0.6), ln = lean * (0.4 + r() * 0.8);
    const dx = Math.cos(ang), dz = Math.sin(ang), px = -dz, pz = dx, base = pos.length / 3;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, y = bh * t, off = ln * bh * t * t, ww = bw * (1 - t * 0.85);
      for (const side of [-1, 1]) {
        pos.push(ox + dx * off + px * ww * side, y, oz + dz * off + pz * ww * side);
        if (up) nor.push(dx * 0.25, 0.95, dz * 0.25); else nor.push(px, 0, pz);
        hv.push(t);
      }
    }
    for (let s = 0; s < segs; s++) {
      const a = base + s * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  g.userData.hv = hv;
  return g;
}

export function grassTuft() {
  const g = blades(16, { h: 0.4, w: 0.028, segs: 2, spread: 0.5, lean: 0.45, seed: 7 });
  const lo = lin('#3a5a1e'), hi = lin('#c8d88a'), hv = g.userData.hv;
  let i = 0; return paint(g, () => mix(lo, hi, Math.pow(hv[i++], 0.8)));
}

export function reed() {
  const g = blades(7, { h: 1.3, w: 0.022, segs: 4, spread: 0.25, lean: 0.12, seed: 11 });
  const lo = lin('#4f5e2a'), hi = lin('#a8b067'), hv = g.userData.hv;
  let i = 0; paint(g, () => mix(lo, hi, hv[i++]));
  const head = new THREE.CylinderGeometry(0.035, 0.035, 0.22, 6).translate(0.02, 1.05, 0.0);
  paint(head, () => lin('#7a5234'));
  head.deleteAttribute('uv');
  return mergeGeometries([g, head], false);
}

export function fern() {
  const r = mulberry32(5), parts = [];
  for (let f = 0; f < 7; f++) {
    const ang = (f / 7) * Math.PI * 2 + r() * 0.4;
    const g = blades(1, { h: 0.55, w: 0.11, segs: 5, spread: 0, lean: 1.1, seed: 20 + f, up: true });
    g.rotateY(ang);
    parts.push(g);
  }
  const g = mergeGeometries(parts, false);
  const lo = lin('#24401a'), hi = lin('#6f9a3a');
  return paint(g, (x, y) => mix(lo, hi, Math.min(1, y / 0.35)));
}

function blob(radius, detail, amp, freq, seed, squash = 1) {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm3(v.x * freq + seed, v.y * freq, v.z * freq - seed, 3);
    v.multiplyScalar(1 + amp * n); v.y *= squash;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  const m = mergeVerts(g);
  m.computeVertexNormals();
  return m;
}
function mergeVerts(g) {
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  return mergeVertices(g);
}
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export function bush() {
  const g = blob(0.5, 2, 0.35, 2.2, 3, 0.7).translate(0, 0.28, 0);
  const lo = lin('#2b4a1c'), hi = lin('#7aa04a');
  return paint(g, (x, y, z, ny) => mix(lo, hi, Math.max(0, Math.min(1, 0.35 + y * 0.8 + ny * 0.2))));
}

export function leafClump(detail = 2) {   // detail 1: far LOD (80 vs 180 triangles)
  const g = blob(1, detail, 0.32, 1.7, 9, 0.85);
  const lo = lin('#3c5a26'), hi = lin('#d8e8a0');
  return paint(g, (x, y, z, ny) => {
    const k = Math.max(0, Math.min(1, 0.45 + ny * 0.35 + y * 0.12 + fbm3(x * 4, y * 4, z * 4, 2) * 0.25));
    return mix(lo, hi, k * k);
  });
}

export function pineCanopy() {
  const parts = [], r = mulberry32(17);
  for (let i = 0; i < 5; i++) {
    const t = i / 5, rad = 1.6 * (1 - t * 0.75), h = 1.7;
    const c = new THREE.ConeGeometry(rad, h, 9, 2, true).translate(0, 1.2 + i * 1.05, 0);
    const p = c.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const y = p.getY(k), x = p.getX(k), z = p.getZ(k), base = y < 1.2 + i * 1.05 - h * 0.3;
      const jag = base ? 1 + (r() - 0.5) * 0.35 : 1;
      p.setXYZ(k, x * jag, y - (base ? r() * 0.25 : 0), z * jag);
    }
    c.deleteAttribute('uv');
    parts.push(c);
  }
  const g = mergeGeometries(parts, false); g.computeVertexNormals();
  const lo = lin('#18301c'), hi = lin('#4e7a44');
  return paint(g, (x, y, z, ny) => mix(lo, hi, Math.max(0, Math.min(1, 0.3 + ny * 0.5 + y * 0.04))));
}

function trunkGeo(height, r0, r1, bend, seed, radial = 8) {
  const g = new THREE.CylinderGeometry(r1, r0, height, radial, 6, false).translate(0, height / 2, 0);
  const p = g.attributes.position, r = mulberry32(seed);
  const bx = (r() - 0.5) * bend, bz = (r() - 0.5) * bend;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), t = y / height, x = p.getX(i), z = p.getZ(i);
    const flare = 1 + Math.max(0, 0.25 - t) * 2.2 * (1 + 0.5 * Math.sin(Math.atan2(z, x) * 5));
    p.setXYZ(i, x * flare + bx * t * t, y, z * flare + bz * t * t);
  }
  g.deleteAttribute('uv'); g.computeVertexNormals();
  return g;
}

// generic bark trunk with two branches (oak, pine; instance colour sets the bark tone). Unit height 1.
export function barkTrunk() {
  const main = trunkGeo(1, 0.07, 0.035, 0.08, 3);
  const b1 = trunkGeo(0.35, 0.03, 0.012, 0.05, 4, 5).rotateZ(0.9).translate(0.02, 0.62, 0);
  const b2 = trunkGeo(0.3, 0.025, 0.01, 0.05, 5, 5).rotateX(-0.8).translate(0, 0.72, 0.02);
  const g = mergeGeometries([main, b1, b2], false);
  return paint(g, (x, y, z) => { const k = 0.75 + 0.35 * fbm3(x * 60, y * 9, z * 60, 3); return [k, k, k]; });
}

export function birchTrunk() {
  const g = mergeGeometries([trunkGeo(1, 0.05, 0.025, 0.1, 8),
    trunkGeo(0.3, 0.02, 0.008, 0.05, 9, 5).rotateZ(-0.8).translate(-0.01, 0.66, 0)], false);
  const w = lin('#e9e4d8'), d = lin('#2a2620');
  return paint(g, (x, y, z) => {
    const m = vnoise3(Math.atan2(z, x) * 1.2, y * 26, 0.5);
    return m > 0.55 || y < 0.04 ? d : mix(w, lin('#bdb6a6'), Math.max(0, vnoise3(x * 50, y * 40, z * 50)));
  });
}

export function rock(variant) {
  const g = blob(1, variant === 2 ? 1 : 2, variant === 2 ? 0.25 : 0.42, variant === 1 ? 1.1 : 1.6, variant * 13 + 2, variant === 1 ? 0.55 : 0.75);
  // facet it a bit: flatten the bottom so it sits on the ground
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < -0.15) p.setY(i, -0.15 + (p.getY(i) + 0.15) * 0.25);
  g.computeVertexNormals();
  const a = lin('#b4aea2'), b = lin('#837d74'), moss = lin('#62743a');
  return paint(g, (x, y, z, ny) => {
    const n = fbm3(x * 3 + 1, y * 3, z * 3, 4);
    let c = mix(b, a, Math.max(0, Math.min(1, 0.55 + n * 0.9)));
    if (ny > 0.55 && n > 0.05) c = mix(c, moss, Math.min(1, (ny - 0.55) * 2.5 * (n + 0.2)));
    return c;
  });
}

export function logGeo() {
  const g = new THREE.CylinderGeometry(0.22, 0.25, 1, 10, 4, false).rotateZ(Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(y, z);
    if (r > 0.1) { const k = 1 + fbm3(x * 6, y * 8, z * 8, 2) * 0.12; p.setY(i, y * k); p.setZ(i, z * k); }
  }
  g.deleteAttribute('uv'); g.computeVertexNormals();
  const bark = lin('#4a3826'), cut = lin('#b08a5c'), moss = lin('#55702e');
  return paint(g, (x, y, z, ny) => {
    if (Math.abs(x) > 0.49 && Math.hypot(y, z) < 0.2) return mix(cut, bark, Math.hypot(y, z) * 2.5);
    const n = fbm3(x * 7, y * 9, z * 9, 3);
    return ny > 0.5 && n > -0.1 ? moss : mix(bark, lin('#6b5440'), 0.5 + n);
  });
}

export function flowerStem() {
  const g = new THREE.CylinderGeometry(0.006, 0.008, 0.3, 4, 1, true).translate(0, 0.15, 0);
  const leaf = blades(2, { h: 0.12, w: 0.025, segs: 2, spread: 0.02, lean: 0.8, seed: 3 });
  g.deleteAttribute('uv');
  const m = mergeGeometries([g, leaf], false);
  return paint(m, () => lin('#4a6e2a'));
}

export function flowerHead() {
  const parts = [];
  for (let i = 0; i < 6; i++) {
    const petal = new THREE.CircleGeometry(0.035, 5).scale(1, 0.55, 1).translate(0, 0.03, 0)
      .rotateX(-Math.PI / 2 + 0.35).rotateY((i / 6) * Math.PI * 2);
    petal.deleteAttribute('uv'); parts.push(petal);
  }
  const eye = new THREE.SphereGeometry(0.014, 6, 4); eye.deleteAttribute('uv');
  paint(eye, () => [2.2, 1.6, 0.2]);   // multiplied by petal colour: a warm centre
  const petals = paint(mergeGeometries(parts, false), (x, y, z) => { const t = Math.hypot(x, z) / 0.065; return mix([0.85, 0.85, 0.85], [1, 1, 1], t); });
  return mergeGeometries([petals, eye], false).translate(0, 0.3, 0);
}

// small wooden shed: plank walls, door, window, pitched roof. Footprint 3 x 2.4 m, origin at floor centre.
export function shedGeo() {
  const parts = [];
  const box = (w, h, d, x, y, z, color, fn) => {
    const b = new THREE.BoxGeometry(w, h, d).translate(x, y, z); b.deleteAttribute('uv');
    paint(b, fn || (() => lin(color))); parts.push(b.toNonIndexed());
  };
  const plank = lin('#7a5a3c'), dark = lin('#4b3524');
  box(3, 2.1, 2.4, 0, 1.05, 0, null, (x, y, z) => {
    const s = Math.abs(Math.sin((Math.abs(x) > 1.49 ? z : x) * 9.5));
    return mix(dark, plank, Math.min(1, 0.4 + s * 0.9 + vnoise3(x * 3, y * 20, z * 3) * 0.2));
  });
  box(0.8, 1.6, 0.06, 0.6, 0.8, 1.22, '#3b2a1c');                 // door
  box(0.6, 0.5, 0.06, -0.8, 1.3, 1.22, '#202a30');                // window
  box(0.08, 2.2, 0.08, 1.52, 1.1, 1.22, '#5a4030'); box(0.08, 2.2, 0.08, -1.52, 1.1, 1.22, '#5a4030');
  box(0.08, 2.2, 0.08, 1.52, 1.1, -1.22, '#5a4030'); box(0.08, 2.2, 0.08, -1.52, 1.1, -1.22, '#5a4030');
  const roof = (sgn) => {
    const r = new THREE.BoxGeometry(3.5, 0.08, 1.6).rotateX(sgn * 0.55).translate(0, 2.5, sgn * 0.68); r.deleteAttribute('uv');
    paint(r, (x) => mix(lin('#6a2e24'), lin('#8a4434'), 0.5 + 0.5 * Math.sin(x * 14)));
    parts.push(r.toNonIndexed());
  };
  roof(1); roof(-1);
  // gable triangles
  const gable = new THREE.BufferGeometry();
  const gv = [];
  for (const z of [1.2, -1.2]) gv.push(-1.5, 2.1, z, 1.5, 2.1, z, 0, 2.9, z);
  gable.setAttribute('position', new THREE.Float32BufferAttribute([...gv.slice(0, 9), ...[gv[9], gv[10], gv[11], gv[15], gv[16], gv[17], gv[12], gv[13], gv[14]]], 3));
  gable.computeVertexNormals(); paint(gable, () => plank); parts.push(gable);
  return mergeGeometries(parts, false);
}
