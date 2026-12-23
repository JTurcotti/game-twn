// Chunk streaming and ground meshes (B2). Each chunk caches its height grid (heightAt reads it, so the
// mesh and heightAt agree exactly), builds a vertex-coloured PBR ground mesh blended by biome, and holds its
// scatter instance data. Chunks within LOAD_RADIUS of the focus load (nearest first, time-budgeted) and the
// rest unload.
import * as THREE from 'three';
import { CHUNK_SIZE, CELL, chunkOf } from './terrain.js';
import { createNoise2D, fbm } from '../core/rng.js';

const N = CHUNK_SIZE / CELL;
const smooth01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));           // cells per side
export const LOAD_RADIUS = 3;

// tiling detail textures (albedo modulation and normal map), world-space UVs
function detailTextures(seed) {
  const S = 256, n1 = createNoise2D(seed + ':tex'), alb = new Uint8Array(S * S * 4), nor = new Uint8Array(S * S * 4);
  const hgt = new Float32Array(S * S);
  const tile = (x, y, f) => {   // periodic fbm by blending four shifted samples
    const u = x / S, v = y / S;
    const a = fbm(n1, x * f, y * f, 3), b = fbm(n1, (x - S) * f, y * f, 3), c = fbm(n1, x * f, (y - S) * f, 3), d = fbm(n1, (x - S) * f, (y - S) * f, 3);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) hgt[y * S + x] = tile(x, y, 0.06) * 0.6 + tile(x, y, 0.21) * 0.4;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, h = hgt[i], k = Math.round(228 + h * 30);
    alb[i * 4] = alb[i * 4 + 1] = alb[i * 4 + 2] = Math.max(0, Math.min(255, k)); alb[i * 4 + 3] = 255;
    const dx = hgt[y * S + ((x + 1) % S)] - hgt[y * S + ((x + S - 1) % S)], dy = hgt[((y + 1) % S) * S + x] - hgt[((y + S - 1) % S) * S + x];
    const nx = -dx * 3, ny = -dy * 3, nz = 1, l = Math.hypot(nx, ny, nz);
    nor[i * 4] = (nx / l * 0.5 + 0.5) * 255; nor[i * 4 + 1] = (ny / l * 0.5 + 0.5) * 255; nor[i * 4 + 2] = (nz / l * 0.5 + 0.5) * 255; nor[i * 4 + 3] = 255;
  }
  const mk = (data, srgb) => {
    const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  };
  return { map: mk(alb, true), normalMap: mk(nor, false) };
}

export function createChunks(ctx, terrain, scatter, waterSys) {
  const loaded = new Map();     // key -> chunk
  const grids = new Map();      // key -> Float32Array (N+1)^2 heights (kept while loaded)
  const tex = detailTextures(ctx.seed);
  const groundMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.95, metalness: 0, map: tex.map, normalMap: tex.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
  });
  const PAL = {
    meadow: ['#5f8a32', '#7d9c3a', '#8aa04a'], woodland: ['#4a6230', '#6a5838', '#56692f'],
    rocky: ['#8e8a62', '#a39c8c', '#7f7c54'], wetland: ['#3f6030', '#4a5a2c', '#56703a'],
  };
  const pal = Object.values(PAL).map((a) => a.map((h) => new THREE.Color(h)));
  const mud = new THREE.Color('#5a4a34'), stone = new THREE.Color('#9a948a'), sand = new THREE.Color('#8f7d5a');
  const tmp = new THREE.Color(), acc = new THREE.Color(), wb = [0, 0, 0, 0];

  function grid(cx, cz) {
    const key = cx + ',' + cz;
    let g = grids.get(key);
    if (g) return g;
    g = new Float32Array((N + 1) * (N + 1));
    const ox = cx * CHUNK_SIZE - CHUNK_SIZE / 2, oz = cz * CHUNK_SIZE - CHUNK_SIZE / 2;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) g[j * (N + 1) + i] = terrain.height(ox + i * CELL, oz + j * CELL);
    return g;
  }

  function buildGround(cx, cz, g) {
    const V = (N + 1) * (N + 1), pos = new Float32Array(V * 3), nor = new Float32Array(V * 3), col = new Float32Array(V * 3), uv = new Float32Array(V * 2);
    const ox = cx * CHUNK_SIZE - CHUNK_SIZE / 2, oz = cz * CHUNK_SIZE - CHUNK_SIZE / 2;
    const f = terrain.feature(cx, cz);
    const H = (i, j) => (i >= 0 && i <= N && j >= 0 && j <= N) ? g[j * (N + 1) + i] : terrain.height(ox + i * CELL, oz + j * CELL);
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const k = j * (N + 1) + i, x = ox + i * CELL, z = oz + j * CELL, y = g[k];
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      const dx = (H(i + 1, j) - H(i - 1, j)) / (2 * CELL), dz = (H(i, j + 1) - H(i, j - 1)) / (2 * CELL);
      const l = Math.hypot(dx, 1, dz), ny = 1 / l;
      nor[k * 3] = -dx / l; nor[k * 3 + 1] = ny; nor[k * 3 + 2] = -dz / l;
      uv[k * 2] = x / 3.2; uv[k * 2 + 1] = z / 3.2;
      // colour: biome palette blend + patch noise, slope rock, wet banks
      const w = terrain.weights(x, z, wb), p = terrain.patch(x, z), p2 = terrain.patch(x + 300, z - 120, 6);
      acc.setRGB(0, 0, 0);
      for (let b = 0; b < 4; b++) {
        const P = pal[b];
        tmp.copy(P[0]).lerp(P[1], p).lerp(P[2], p2 * 0.6);
        acc.r += tmp.r * w[b]; acc.g += tmp.g * w[b]; acc.b += tmp.b * w[b];
      }
      if (w[2] > 0.05) acc.lerp(stone, w[2] * smooth01((p2 - 0.4) * 3.5) * 0.85);
      const slope = 1 - ny;
      if (slope > 0.18) acc.lerp(stone, Math.min(1, (slope - 0.18) * 3.5));
      if (f) {
        const sd = terrain.shoreDist(x, z);
        if (sd < 3.5) acc.lerp(sd < 0.3 ? mud : sand, sd < 0.3 ? 1 : 0.65 * (1 - smooth01((sd - 0.3) / 3.2)));
      }
      col[k * 3] = acc.r; col[k * 3 + 1] = acc.g; col[k * 3 + 2] = acc.b;
    }
    const idx = new Uint16Array(N * N * 6); let o = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
      idx[o++] = a; idx[o++] = c; idx[o++] = b; idx[o++] = b; idx[o++] = c; idx[o++] = d;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere(); geo.computeBoundingBox();
    const mesh = new THREE.Mesh(geo, groundMat);
    mesh.receiveShadow = true; mesh.castShadow = false; mesh.matrixAutoUpdate = false;
    return mesh;
  }

  function load(cx, cz, ring) {
    const key = cx + ',' + cz, g = grid(cx, cz);
    grids.set(key, g);
    const mesh = buildGround(cx, cz, g);
    ctx.scene.add(mesh);
    const c = { cx, cz, key, ring, mesh, scatter: scatter.generate(cx, cz) };
    loaded.set(key, c);
    waterSys.chunkLoaded(cx, cz);
  }
  function unload(c) {
    ctx.scene.remove(c.mesh); c.mesh.geometry.dispose();
    loaded.delete(c.key); grids.delete(c.key);
    waterSys.chunkUnloaded(c.cx, c.cz);
  }

  let fcx = null, fcz = null, lastC = null;
  const NEAR_STEP = 6;
  function update(focus) {
    const ncx = chunkOf(focus.x), ncz = chunkOf(focus.z);
    let changed = false;
    if (ncx !== fcx || ncz !== fcz) {
      fcx = ncx; fcz = ncz;
      for (const c of [...loaded.values()]) {
        const ring = Math.max(Math.abs(c.cx - fcx), Math.abs(c.cz - fcz));
        if (ring > LOAD_RADIUS) { unload(c); changed = true; } else if (ring !== c.ring) { c.ring = ring; changed = true; }
      }
    }
    // load missing chunks, nearest first: the inner ring at once, the rest within a time budget
    const want = [];
    for (let dz = -LOAD_RADIUS; dz <= LOAD_RADIUS; dz++) for (let dx = -LOAD_RADIUS; dx <= LOAD_RADIUS; dx++) {
      const cx = fcx + dx, cz = fcz + dz;
      if (!loaded.has(cx + ',' + cz)) want.push([cx, cz, Math.max(Math.abs(dx), Math.abs(dz)), dx * dx + dz * dz]);
    }
    want.sort((a, b) => a[3] - b[3]);
    const t0 = performance.now();
    for (const [cx, cz, ring] of want) {
      if (ring > 1 && performance.now() - t0 > 14) break;
      load(cx, cz, ring); changed = true;
    }
    // near sets (thinned grass, shadow proxies) follow the player every few metres
    const moved = !lastC || Math.hypot(focus.x - lastC.x, focus.z - lastC.z) > NEAR_STEP;
    if (changed || moved) { lastC = { x: focus.x, z: focus.z }; scatter.rebuild(loaded, lastC, !changed); }
  }

  // grid-exact height; falls back to the analytic corners for unloaded chunks
  function heightAt(x, z) {
    const cx = chunkOf(x), cz = chunkOf(z), g = grids.get(cx + ',' + cz);
    const lx = (x - (cx * CHUNK_SIZE - CHUNK_SIZE / 2)) / CELL, lz = (z - (cz * CHUNK_SIZE - CHUNK_SIZE / 2)) / CELL;
    let i = Math.floor(lx), j = Math.floor(lz);
    if (i >= N) i = N - 1; if (j >= N) j = N - 1; if (i < 0) i = 0; if (j < 0) j = 0;
    const fx = lx - i, fz = lz - j;
    let h00, h10, h01, h11;
    if (g) { const k = j * (N + 1) + i; h00 = g[k]; h10 = g[k + 1]; h01 = g[k + N + 1]; h11 = g[k + N + 2]; }
    else {
      const bx = cx * CHUNK_SIZE - CHUNK_SIZE / 2 + i * CELL, bz = cz * CHUNK_SIZE - CHUNK_SIZE / 2 + j * CELL;
      h00 = terrain.height(bx, bz); h10 = terrain.height(bx + CELL, bz); h01 = terrain.height(bx, bz + CELL); h11 = terrain.height(bx + CELL, bz + CELL);
    }
    return fx + fz < 1 ? h00 + (h10 - h00) * fx + (h01 - h00) * fz : h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  }

  return { update, heightAt, loaded, count: () => loaded.size };
}
