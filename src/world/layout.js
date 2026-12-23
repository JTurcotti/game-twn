// Deterministic per-chunk layout of solid and notable things (B2): trees, boulders, logs, sheds and spots.
// Derived from the seed only (never from meshes), so collide/spotsNear work for unloaded chunks.
// Pure math (no three import).
import { hash2, hashSeed, mulberry32 } from '../core/rng.js';
import { CHUNK_SIZE } from './terrain.js';

export const SPECIES = ['oak', 'pine', 'birch'];

export function createLayout(seed, terrain) {
  const sNum = hashSeed(seed + ':layout') | 0;
  const cache = new Map();
  const wbuf = [0, 0, 0, 0];

  function inWaterZone(x, z, pad) {
    const f = terrain.feature(Math.floor(x / CHUNK_SIZE + 0.5), Math.floor(z / CHUNK_SIZE + 0.5));
    if (!f) return false;
    if (Math.hypot(x - f.pond.x, z - f.pond.z) < f.pond.R + pad) return true;
    const s = f.stream;
    if (!s) return false;
    for (let i = 0; i < s.pts.length; i += 2) if (Math.hypot(x - s.pts[i], z - s.pts[i + 1]) < s.w + pad + 1.5) return true;
    return false;
  }

  function build(cx, cz) {
    const r = mulberry32((hash2(cx, cz, sNum) * 4294967296) >>> 0);
    const ox = cx * CHUNK_SIZE - CHUNK_SIZE / 2, oz = cz * CHUNK_SIZE - CHUNK_SIZE / 2;
    const L = { cx, cz, trees: [], boulders: [], logs: [], sheds: [], spots: [] };
    const nearSpawn = (x, z, d) => Math.hypot(x, z) < d;

    // trees on a 4 m jittered grid
    for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
      const x = ox + (i + 0.15 + r() * 0.7) * 4, z = oz + (j + 0.15 + r() * 0.7) * 4, roll = r(), sp = r(), sc = r();
      const w = terrain.weights(x, z, wbuf), patch = terrain.patch(x, z, 40);
      const dens = w[1] * (0.25 + 0.55 * patch) + w[0] * 0.012 + w[2] * 0.035 + w[3] * 0.05;
      if (roll > dens || nearSpawn(x, z, 7) || inWaterZone(x, z, 2.5)) continue;
      let species;
      if (w[2] > 0.5) species = 1; else if (w[3] > 0.5) species = sp < 0.7 ? 2 : 0;
      else species = sp < 0.45 ? 0 : sp < 0.72 ? 1 : 2;
      const s = species === 1 ? 7 + sc * 6 : species === 0 ? 6 + sc * 4 : 7 + sc * 5;   // height in m
      const trunkR = species === 0 ? s * 0.055 : species === 1 ? s * 0.035 : s * 0.03;
      L.trees.push({ x, z, species, height: s, trunkR, rot: r() * Math.PI * 2, seed: (r() * 1e9) | 0 });
    }

    // boulders: formations in rocky ground, a few elsewhere
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const x = ox + (i + 0.2 + r() * 0.6) * 8, z = oz + (j + 0.2 + r() * 0.6) * 8, roll = r();
      const w = terrain.weights(x, z, wbuf);
      const dens = w[2] * 0.6 + w[0] * 0.025 + w[1] * 0.05 + w[3] * 0.02;
      if (roll > dens || nearSpawn(x, z, 9) || inWaterZone(x, z, 2)) continue;
      const n = w[2] > 0.5 ? 2 + Math.floor(r() * 4) : 1;
      let rad0 = 1;
      for (let k = 0; k < n; k++) {
        const big = k === 0 ? 1 : 0.55;
        const rad = (0.7 + r() * (w[2] > 0.5 ? 3.2 : 0.9)) * big;
        if (k === 0) rad0 = rad;
        const bx = x + (k ? (r() - 0.5) * rad0 * 2.2 : 0), bz = z + (k ? (r() - 0.5) * rad0 * 2.2 : 0);
        L.boulders.push({ x: bx, z: bz, radius: rad, height: rad * (0.55 + r() * 0.4), variant: (r() * 3) | 0, rot: r() * 6.283 });
      }
    }

    // fallen logs, mostly in woodland
    const wc = terrain.weights(ox + 32, oz + 32, wbuf);
    const nLogs = Math.floor(wc[1] * 4 + wc[0] * 0.8 + r());
    for (let k = 0; k < nLogs; k++) {
      const x = ox + 6 + r() * 52, z = oz + 6 + r() * 52;
      if (inWaterZone(x, z, 3) || nearSpawn(x, z, 6)) continue;
      L.logs.push({ x, z, len: 3 + r() * 3, radius: 0.22 + r() * 0.12, rot: r() * Math.PI });
    }
    if (cx === 0 && cz === 0) L.logs.push({ x: 9, z: -11, len: 4.2, radius: 0.3, rot: 0.6 });

    // sheds: one forced near spawn, rare elsewhere in meadow or woodland edge
    if (cx === 0 && cz === 0) L.sheds.push({ x: -16, z: 14, rot: 0.4 });
    else if (r() < 0.05 * (wc[0] + wc[1])) {
      const x = ox + 12 + r() * 40, z = oz + 12 + r() * 40;
      if (!inWaterZone(x, z, 5)) L.sheds.push({ x, z, rot: r() * 6.283 });
    }
    // keep trees and boulders clear of sheds and logs
    const clear = (o) => !L.sheds.some((s) => Math.hypot(o.x - s.x, o.z - s.z) < 4.5)
      && !L.logs.some((l) => Math.hypot(o.x - l.x, o.z - l.z) < l.len / 2 + 1.5);
    L.trees = L.trees.filter(clear); L.boulders = L.boulders.filter(clear);

    // spots
    for (const t of L.trees) if (t.species !== 1 || r() < 0.4) {
      const a = r() * 6.283, d = t.trunkR + 0.7;
      L.spots.push({ kind: 'tree', x: t.x + Math.cos(a) * d, z: t.z + Math.sin(a) * d, radius: 0.6 });
    }
    for (const b of L.boulders) {
      L.spots.push({ kind: 'boulder', x: b.x, z: b.z, radius: b.radius, top: b.height });
      if (b.radius > 0.9 && terrain.weights(b.x, b.z, wbuf)[1] < 0.5) L.spots.push({ kind: 'sunny', x: b.x, z: b.z, radius: b.radius * 0.6, top: b.height });
    }
    for (const l of L.logs) L.spots.push({ kind: 'log', x: l.x, z: l.z, radius: l.len / 2, top: l.radius * 2 });
    for (const s of L.sheds) {
      L.spots.push({ kind: 'shed', x: s.x + Math.sin(s.rot) * 1.9, z: s.z + Math.cos(s.rot) * 1.9, radius: 1.0 });
      L.spots.push({ kind: 'shed', x: s.x - Math.cos(s.rot) * 2.1, z: s.z + Math.sin(s.rot) * 2.1, radius: 0.8 });
    }
    const f = terrain.feature(cx, cz);
    if (f) for (let k = 0; k < 5; k++) {
      const a = (k / 5) * 6.283 + r(), d = f.pond.R + 1.6;
      L.spots.push({ kind: 'water', x: f.pond.x + Math.cos(a) * d, z: f.pond.z + Math.sin(a) * d, radius: 0.8 });
    }
    // open sunny meadow patches
    for (let k = 0; k < 6; k++) {
      const x = ox + 4 + r() * 56, z = oz + 4 + r() * 56;
      if (terrain.weights(x, z, wbuf)[0] < 0.55 || inWaterZone(x, z, 2)) continue;
      if (L.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 5)) continue;
      L.spots.push({ kind: 'sunny', x, z, radius: 1.2 });
    }
    return L;
  }

  function chunk(cx, cz) {
    const k = cx + ',' + cz;
    let L = cache.get(k);
    if (!L) { if (cache.size > 300) cache.clear(); L = build(cx, cz); cache.set(k, L); }
    return L;
  }
  return { chunk, inWaterZone };
}
