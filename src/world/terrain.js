// Terrain fields (B2): biome weights from temperature/moisture noise, analytic height with pond and stream
// carving, and the grid-interpolated height that matches the rendered chunk mesh exactly.
// Pure math (no three import) so tools can run it under node.
import { createNoise2D, fbm, hash2, hashSeed } from '../core/rng.js';

export const CHUNK_SIZE = 64;    // m
export const CELL = 1;           // m, terrain grid spacing (mesh and heightAt share it)
export const BIOME_NAMES = ['meadow', 'woodland', 'rocky', 'wetland'];

// Biome centres in (temperature, moisture) space; weights are a softmax of squared distance.
const CENTRES = [[0.32, -0.08], [-0.12, 0.26], [-0.42, -0.34], [0.28, 0.5]];
const SHARP = 34;

const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

export function chunkOf(v) { return Math.floor(v / CHUNK_SIZE + 0.5); }

export function createTerrain(seed) {
  const nT = createNoise2D(seed + ':temp'), nM = createNoise2D(seed + ':moist');
  const nH = createNoise2D(seed + ':hills'), nD = createNoise2D(seed + ':detail');
  const nR = createNoise2D(seed + ':ridge'), nP = createNoise2D(seed + ':patch');
  const sNum = hashSeed(seed + ':water') | 0;
  const wbuf = [0, 0, 0, 0];

  // weights into out[4] (meadow, woodland, rocky, wetland), summing to 1
  function weights(x, z, out = wbuf) {
    let T = fbm(nT, x / 470 + 11.3, z / 470 - 4.1, 3), M = fbm(nM, x / 390 - 7.7, z / 390 + 2.9, 3);
    T *= 1.5; M *= 1.5;
    // spawn rule: meadow (with a woodland edge) around the origin
    const r = Math.hypot(x, z), s = 1 - smooth(35, 95, r);
    T = lerp(T, 0.22, s * 0.9); M = lerp(M, 0.06, s * 0.9);
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      const dt = T - CENTRES[i][0], dm = M - CENTRES[i][1];
      out[i] = Math.exp(-SHARP * (dt * dt + dm * dm)); sum += out[i];
    }
    for (let i = 0; i < 4; i++) out[i] /= sum;
    return out;
  }

  function biome(x, z) {
    const w = weights(x, z); let b = 0;
    for (let i = 1; i < 4; i++) if (w[i] > w[b]) b = i;
    return BIOME_NAMES[b];
  }

  // height before water carving
  function preHeight(x, z) {
    const w = weights(x, z);
    const hills = fbm(nH, x / 230, z / 230, 4) * 7.5;
    const det = fbm(nD, x / 26, z / 26, 3);
    let ridge = 0;
    if (w[2] > 0.02) {
      const a = 1 - Math.abs(nR(x / 70, z / 70)), b = 1 - Math.abs(nR(x / 27 + 5, z / 27 - 3));
      const c = 1 - Math.abs(nR(x / 11 - 9, z / 11 + 4));
      ridge = (a * a * 7 + b * b * 2.4 + c * c * c * 0.9 + 1.2) * w[2];
    }
    const flat = 1 - 0.75 * w[3];
    return hills * flat - 0.8 * w[3] + det * (0.35 * w[0] + 0.7 * w[1] + 0.9 * w[2] + 0.18 * w[3]) + ridge;
  }

  // ---- water features: at most one pond per chunk, optionally with a stream leaving it (flat, same level)
  const features = new Map();
  function feature(cx, cz) {
    const key = cx + ',' + cz;
    let f = features.get(key);
    if (f !== undefined) return f;
    if (features.size > 600) features.clear();
    f = null;
    const ox = cx * CHUNK_SIZE, oz = cz * CHUNK_SIZE;
    const forced = cx === 1 && cz === 0;
    const wet = weights(ox, oz)[3];
    const p = 0.07 + 0.75 * wet;
    if (forced || (!(cx === 0 && cz === 0) && hash2(cx, cz, sNum) < p)) {
      const h = (k) => hash2(cx * 7 + k, cz * 13 - k, sNum + 101);
      const R = 5 + h(1) * (wet > 0.4 ? 7 : 4.5);
      const lim = CHUNK_SIZE / 2 - R - 7;
      const px = forced ? ox - lim : ox + (h(2) * 2 - 1) * lim;
      const pz = forced ? oz + (h(3) * 2 - 1) * 8 : oz + (h(3) * 2 - 1) * lim;
      let lo = Infinity, mean = 0;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2, v = preHeight(px + Math.cos(a) * R * 1.1, pz + Math.sin(a) * R * 1.1);
        lo = Math.min(lo, v); mean += v / 12;
      }
      const level = (lo + mean) / 2 - 0.1;
      f = { cx, cz, pond: { x: px, z: pz, R, depth: 0.8 + h(4) * 0.8, level }, stream: null, level };
      if (forced || h(5) < 0.55 + wet * 0.3) {
        // meandering polyline from inside the pond outward, kept 4 m inside the chunk
        // head where the ground stays closest to the water level, so the channel is not a deep trench
        let a = 0, best = Infinity;
        for (let k = 0; k < 10; k++) {
          const b = (k / 10) * Math.PI * 2 + h(6), d = Math.abs(preHeight(px + Math.cos(b) * (R + 14), pz + Math.sin(b) * (R + 14)) - level);
          if (d < best) { best = d; a = b; }
        }
        const pts = [];
        let x = px + Math.cos(a) * R * 0.6, z = pz + Math.sin(a) * R * 0.6;
        const len = 18 + h(7) * 16, n = 12, step = len / n, half = CHUNK_SIZE / 2 - 4;
        pts.push(x, z);
        for (let i = 1; i <= n; i++) {
          a += (nP(cx * 3.1 + i * 0.37, cz * 2.3) * 0.9);
          const nx = x + Math.cos(a) * step, nz = z + Math.sin(a) * step;
          if (Math.abs(nx - ox) > half || Math.abs(nz - oz) > half) break;
          const dh = preHeight(nx, nz) - level;
          if (dh > 1.6 || dh < -0.6) break;
          x = nx; z = nz; pts.push(x, z);
        }
        if (pts.length >= 8) {
          let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
          for (let i = 0; i < pts.length; i += 2) {
            minX = Math.min(minX, pts[i]); maxX = Math.max(maxX, pts[i]);
            minZ = Math.min(minZ, pts[i + 1]); maxZ = Math.max(maxZ, pts[i + 1]);
          }
          f.stream = { pts, w: 1.1 + h(8) * 0.5, level, minX: minX - 8, maxX: maxX + 8, minZ: minZ - 8, maxZ: maxZ + 8 };
        }
      }
    }
    features.set(key, f);
    return f;
  }

  // distance from (x,z) to the stream polyline; also t in 0..1 along it (for taper)
  const segOut = { d: 0, t: 0 };
  function streamDist(s, x, z) {
    const p = s.pts; let best = Infinity, bt = 0; const nseg = p.length / 2 - 1;
    for (let i = 0; i < nseg; i++) {
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[i * 2 + 2], bz = p[i * 2 + 3];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      let u = ((x - ax) * dx + (z - az) * dz) / l2; u = u < 0 ? 0 : u > 1 ? 1 : u;
      const ex = ax + dx * u - x, ez = az + dz * u - z, d2 = ex * ex + ez * ez;
      if (d2 < best) { best = d2; bt = (i + u) / nseg; }
    }
    segOut.d = Math.sqrt(best); segOut.t = bt; return segOut;
  }
  const streamHalfWidth = (s, t) => s.w * (1 - 0.55 * smooth(0.6, 1, t));

  // ease-out bank from the waterline up to the surrounding ground (raised to form a rim)
  // u = metres beyond the waterline; rises over `rw` m to the rim, then blends back to the ground over 4 m
  const BANK = 4;
  const bank = (level, pre, u, rim, rw) => {
    const top = Math.max(pre, level + rim);
    if (u < rw) { const t = u / rw; return level + (top - level) * (t * (2 - t)); }
    return top + (pre - top) * smooth(0, BANK, u - rw);
  };

  function height(x, z) {
    const pre = preHeight(x, z);
    const f = feature(chunkOf(x), chunkOf(z));
    if (!f) return pre;
    let h = pre;
    const p = f.pond, dp = Math.hypot(x - p.x, z - p.z);
    if (dp < p.R) { const q = dp / p.R; h = p.level - p.depth * (1 - q * q); }
    else if (dp < p.R + 3 + BANK) h = bank(p.level, pre, dp - p.R, 0.45, 3);
    const s = f.stream;
    if (s && x > s.minX && x < s.maxX && z > s.minZ && z < s.maxZ) {
      const { d, t } = streamDist(s, x, z), w = streamHalfWidth(s, t);
      let hs = pre;
      if (d < w) { const q = d / w; hs = s.level - 0.35 * (1 - q * q); }
      else if (d < w + 2 + BANK) hs = bank(s.level, pre, d - w, 0.3, 2);
      h = Math.min(h, hs);
    }
    return h;
  }

  // water surface at (x,z) or null; `ground` is the interpolated height there
  function water(x, z, ground) {
    const f = feature(chunkOf(x), chunkOf(z));
    if (!f || ground >= f.level) return null;
    const p = f.pond;
    if (Math.hypot(x - p.x, z - p.z) < p.R + 0.6) return f.level;
    const s = f.stream;
    if (s && x > s.minX && x < s.maxX && z > s.minZ && z < s.maxZ) {
      const { d, t } = streamDist(s, x, z);
      if (d < streamHalfWidth(s, t) + 0.5) return f.level;
    }
    return null;
  }

  // metres beyond the nearest waterline (negative inside water); Infinity when the chunk has no water
  function shoreDist(x, z) {
    const f = feature(chunkOf(x), chunkOf(z));
    if (!f) return Infinity;
    let d = Math.hypot(x - f.pond.x, z - f.pond.z) - f.pond.R;
    const s = f.stream;
    if (s && x > s.minX && x < s.maxX && z > s.minZ && z < s.maxZ) {
      const q = streamDist(s, x, z); d = Math.min(d, q.d - streamHalfWidth(s, q.t));
    }
    return d;
  }

  // soft patch noise for colouring and scatter density, about [0,1]
  const patch = (x, z, sc = 18) => 0.5 + 0.5 * fbm(nP, x / sc, z / sc, 2);

  return { weights, biome, preHeight, height, feature, water, patch, streamHalfWidth, shoreDist };
}

// Interpolate a grid height exactly as the mesh triangulates it (diagonal from (i+1,j) to (i,j+1)).
export function triInterp(h00, h10, h01, h11, fx, fz) {
  return fx + fz < 1 ? h00 + (h10 - h00) * fx + (h01 - h00) * fz
    : h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
}
