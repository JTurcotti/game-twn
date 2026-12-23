// Instanced scatter (B2): one shared InstancedMesh per kind across all loaded chunks (repacked on change),
// wind-swayed materials, and per-chunk seeded placement of grass, flowers, undergrowth, rocks and trees.
import * as THREE from 'three';
import { hash2, hashSeed, mulberry32 } from '../core/rng.js';
import { CHUNK_SIZE } from './terrain.js';
import * as G from './geometry.js';

// ---- wind-aware material (sway grows with local height squared; applied after instancing)
export function windMaterial(uniforms, bend, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, ...opts });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime; sh.uniforms.uWind = uniforms.uWind;
    // two-sided foliage keeps its (upward) normal on back faces instead of flipping dark
    if (m.side === THREE.DoubleSide) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace(/normal \*= faceDirection;/g, ''));
    sh.vertexShader = 'uniform float uTime;\nuniform vec3 uWind;\n' + sh.vertexShader.replace('#include <project_vertex>', `
      vec4 mvPosition = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        mvPosition = instanceMatrix * mvPosition;
      #endif
      float wh = max(transformed.y, 0.0) * ${bend.toFixed(3)};
      float ph = dot(mvPosition.xz, vec2(0.23, 0.19));
      float g = uWind.z * (0.6 + 0.4 * sin(uTime * 1.6 + ph)) + 0.1 * sin(uTime * 4.1 + ph * 2.7);
      mvPosition.xz += uWind.xy * g * wh * wh;
      mvPosition.y -= 0.25 * abs(g) * wh * wh * wh;
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`);
  };
  m.customProgramCacheKey = () => 'wind' + bend + (opts.side === THREE.DoubleSide ? 'n' : '');
  return m;
}

// ---- pools
// Triangle budget (B6): `near` pools keep every instance within `near.full` m of the player and thin the rest
// linearly to none at `near.max` (a stable per-instance hash, so nothing pops while standing still).
// Shadow casters never draw the whole pool: a depth-only proxy on layer 1 (seen only by the sun's shadow camera)
// holds the instances within `shadowR` m of the player. Near sets are refreshed every few metres of movement.
export const SHADOW_LAYER = 1;
class Pool {
  constructor(scene, geo, mat, { shadow = false, receive = true, colors = true, ring = 9, minRing = 0, src = null, near = null, shadowR = 34 } = {}) {
    Object.assign(this, { scene, geo, mat, shadow, receive, colors, ring, minRing, src, near, shadowR, cap: 0, mesh: null, count: 0, scap: 0, smesh: null });
  }
  static keep(m, o, c, near) {
    const dx = m[o + 12] - c.x, dz = m[o + 14] - c.z, d = Math.sqrt(dx * dx + dz * dz);
    if (d <= near.full) return true;
    if (d >= near.max) return false;
    const h = Math.abs(Math.sin(m[o + 12] * 12.9898 + m[o + 14] * 78.233) * 43758.5453) % 1;
    return h > (d - near.full) / (near.max - near.full);
  }
  ensure(which, n) {
    const capK = which ? 'scap' : 'cap', meshK = which ? 'smesh' : 'mesh';
    if (n > this[capK] || !this[meshK]) {
      if (this[meshK]) { this.scene.remove(this[meshK]); this[meshK].dispose(); }
      this[capK] = Math.max(64, Math.ceil(n * 1.3));
      const mesh = new THREE.InstancedMesh(this.geo, this.mat, this[capK]);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (which) { mesh.layers.set(SHADOW_LAYER); mesh.castShadow = true; mesh.receiveShadow = false; }
      else {
        if (this.colors) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this[capK] * 3), 3);
        mesh.castShadow = false; mesh.receiveShadow = this.receive;
      }
      mesh.frustumCulled = false;
      this.scene.add(mesh); this[meshK] = mesh;
    }
    return this[meshK];
  }
  rebuild(datas, center) {
    // main pass
    let n = 0;
    if (this.near) { for (const d of datas) for (let i = 0; i < d.n; i++) if (Pool.keep(d.m, i * 16, center, this.near)) n++; }
    else for (const d of datas) n += d.n;
    const mesh = this.ensure(0, n);
    const M = mesh.instanceMatrix.array, Cc = this.colors ? mesh.instanceColor.array : null;
    let o = 0;
    for (const d of datas) {
      if (this.near) {
        for (let i = 0; i < d.n; i++) if (Pool.keep(d.m, i * 16, center, this.near)) {
          M.set(d.m.subarray(i * 16, i * 16 + 16), o * 16);
          if (Cc) Cc.set(d.c.subarray(i * 3, i * 3 + 3), o * 3);
          o++;
        }
      } else {
        M.set(d.m.subarray(0, d.n * 16), o * 16);
        if (Cc) Cc.set(d.c.subarray(0, d.n * 3), o * 3);
        o += d.n;
      }
    }
    mesh.count = n; this.count = n; this.mesh = mesh;
    mesh.visible = n > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (Cc) mesh.instanceColor.needsUpdate = true;
    // shadow proxy
    if (!this.shadow) return;
    const R2 = this.shadowR * this.shadowR, sel = [];
    for (const d of datas) for (let i = 0; i < d.n; i++) {
      const dx = d.m[i * 16 + 12] - center.x, dz = d.m[i * 16 + 14] - center.z;
      if (dx * dx + dz * dz < R2) sel.push(d.m.subarray(i * 16, i * 16 + 16));
    }
    const sm = this.ensure(1, sel.length), SM = sm.instanceMatrix.array;
    for (let i = 0; i < sel.length; i++) SM.set(sel[i], i * 16);
    sm.count = sel.length; sm.visible = sel.length > 0; this.shadowCount = sel.length;
    sm.instanceMatrix.needsUpdate = true;
  }
}

class Bucket {
  constructor() { this.m = []; this.c = []; }
  add(mat, col) { this.m.push(...mat.elements); if (col) this.c.push(col.r, col.g, col.b); }
  pack() { return { m: new Float32Array(this.m), c: new Float32Array(this.c), n: this.m.length / 16 }; }
}

export function createScatter(ctx, terrain, layout, world) {
  const uniforms = { uTime: { value: 0 }, uWind: { value: new THREE.Vector3(0.8, 0.6, 0.4) } };
  const std = (o = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, ...o });
  const scene = ctx.scene;
  const GRASS_NEAR = { full: 26, max: 60 }, FLOWER_NEAR = { full: 30, max: 70 };
  const FOGGED = { full: 172, max: 192 };   // atmo fog ends at 190 m: instances past it are invisible
  const clumpMat = windMaterial(uniforms, 0.03, { roughness: 0.8 });
  const P = {
    grass: new Pool(scene, G.grassTuft(), windMaterial(uniforms, 2.2, { side: THREE.DoubleSide }), { ring: 1, near: GRASS_NEAR }),
    flowerStem: new Pool(scene, G.flowerStem(), windMaterial(uniforms, 2.0, { side: THREE.DoubleSide }), { ring: 1, colors: false, near: FLOWER_NEAR }),
    flowerHead: new Pool(scene, G.flowerHead(), windMaterial(uniforms, 2.0, { side: THREE.DoubleSide, roughness: 0.6 }), { ring: 1, near: FLOWER_NEAR }),
    fern: new Pool(scene, G.fern(), windMaterial(uniforms, 1.2, { side: THREE.DoubleSide }), { ring: 2, near: { full: 40, max: 90 } }),
    reed: new Pool(scene, G.reed(), windMaterial(uniforms, 0.9, { side: THREE.DoubleSide }), { ring: 2, near: { full: 35, max: 80 } }),
    bush: new Pool(scene, G.bush(), windMaterial(uniforms, 0.35), { ring: 3, shadow: true, shadowR: 24, near: { full: 60, max: 110 } }),
    pebble: new Pool(scene, G.rock(2), std({ roughness: 0.95 }), { ring: 1, near: { full: 25, max: 45 } }),
    rockA: new Pool(scene, G.rock(0), std({ roughness: 0.92 }), { shadow: true, near: FOGGED }),
    rockB: new Pool(scene, G.rock(1), std({ roughness: 0.92 }), { shadow: true, near: FOGGED }),
    bark: new Pool(scene, G.barkTrunk(), std({ roughness: 0.95 }), { shadow: true, near: FOGGED }),
    birch: new Pool(scene, G.birchTrunk(), std({ roughness: 0.8 }), { shadow: true, colors: false, near: FOGGED }),
    clump: new Pool(scene, G.leafClump(), clumpMat, { shadow: true, ring: 1 }),
    clumpFar: new Pool(scene, G.leafClump(1), clumpMat, { ring: 9, minRing: 2, src: 'clump', near: FOGGED }),   // far LOD, no shadow (shadow box is 16 m)
    pine: new Pool(scene, G.pineCanopy(), windMaterial(uniforms, 0.025, { roughness: 0.85 }), { shadow: true, near: FOGGED }),
    log: new Pool(scene, G.logGeo(), std({ roughness: 0.95 }), { shadow: true, colors: false, near: FOGGED }),
    shed: new Pool(scene, G.shedGeo(), std({ roughness: 0.85, side: THREE.DoubleSide }), { shadow: true, colors: false }),
  };
  const sNum = hashSeed(ctx.seed + ':scatter') | 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const col = new THREE.Color(), col2 = new THREE.Color();
  const wb = [0, 0, 0, 0];
  const mat = (x, y, z, ry, sx, sy = sx, sz = sx, rx = 0, rz = 0) => {
    e.set(rx, ry, rz, 'YXZ'); q.setFromEuler(e); return m4.compose(v.set(x, y, z), q, s.set(sx, sy, sz));
  };
  const GRASS_TINT = ['#d8f0a0', '#a8c890', '#e8e0a0', '#a0d890'].map((h) => new THREE.Color(h));
  const FLOWER = ['#f4f0ff', '#ffd23f', '#e85d75', '#9b7ede', '#ff9f43', '#7ec8ff', '#ffffff'].map((h) => new THREE.Color(h));
  const CLUMP = { oak: ['#7fa856', '#6b9446', '#8db45e'], birch: ['#a8c86a', '#b8d27a', '#98bc5e'] };

  function tintFromWeights(w, out) {
    out.setRGB(0, 0, 0);
    for (let i = 0; i < 4; i++) out.r += GRASS_TINT[i].r * w[i], out.g += GRASS_TINT[i].g * w[i], out.b += GRASS_TINT[i].b * w[i];
    return out;
  }

  // per-chunk instance data, keyed by pool name
  function generate(cx, cz) {
    const r = mulberry32((hash2(cx, cz, sNum) * 4294967296) >>> 0);
    const ox = cx * CHUNK_SIZE - CHUNK_SIZE / 2, oz = cz * CHUNK_SIZE - CHUNK_SIZE / 2;
    const B = {}; for (const k in P) if (!P[k].src) B[k] = new Bucket();
    const L = layout.chunk(cx, cz);
    const dry = (x, z, pad = 0.3) => world.waterAt(x, z) === null && world.waterAt(x + pad, z) === null && world.waterAt(x, z + pad) === null;

    // grass, flowers
    for (let k = 0; k < 11000; k++) {
      const x = ox + r() * CHUNK_SIZE, z = oz + r() * CHUNK_SIZE, roll = r();
      const w = terrain.weights(x, z, wb), p = terrain.patch(x, z);
      const dens = w[0] * (0.55 + 0.45 * p) + w[1] * 0.25 * p + w[2] * 0.35 * (p > 0.5 ? 1 : 0.2) + w[3] * 0.85;
      if (roll > dens || !dry(x, z)) continue;
      const y = world.heightAt(x, z), sc = 0.7 + r() * 0.7 * (0.6 + w[3] * 0.6);
      tintFromWeights(w, col).multiplyScalar(0.85 + r() * 0.3);
      B.grass.add(mat(x, y - 0.02, z, r() * 6.283, sc, sc * (0.8 + r() * 0.5), sc), col);
      if (w[0] > 0.4 && r() < 0.06 * w[0] * (p > 0.55 ? 2.5 : 0.6)) {
        const fx = x + (r() - 0.5) * 0.6, fz = z + (r() - 0.5) * 0.6, fy = world.heightAt(fx, fz), fs = 0.8 + r() * 0.6;
        const fm = mat(fx, fy, fz, r() * 6.283, fs, fs, fs, (r() - 0.5) * 0.2, (r() - 0.5) * 0.2);
        B.flowerStem.add(fm); B.flowerHead.add(fm, FLOWER[Math.floor(terrain.patch(fx, fz, 9) * 7.99) % 7]);
      }
    }
    // undergrowth: ferns and bushes in woodland, reeds at water edges, pebbles
    for (let k = 0; k < 700; k++) {
      const x = ox + r() * CHUNK_SIZE, z = oz + r() * CHUNK_SIZE, roll = r(), kind = r();
      const w = terrain.weights(x, z, wb), y = world.heightAt(x, z);
      if (!dry(x, z, 0.6)) continue;
      if (kind < 0.55) {
        if (roll < w[1] * 0.6 + w[3] * 0.15) {
          const sc = 0.8 + r() * 1.0; col.setHSL(0.24 + r() * 0.05, 0.4, 0.5 + r() * 0.2).multiplyScalar(1.6);
          B.fern.add(mat(x, y, z, r() * 6.283, sc), col);
        }
      } else if (kind < 0.8) {
        if (roll < w[1] * 0.25 + w[0] * 0.04 + w[3] * 0.06) {
          const sc = 0.6 + r() * 1.1; col.setHSL(0.22 + r() * 0.07, 0.35, 0.55 + r() * 0.2).multiplyScalar(1.5);
          B.bush.add(mat(x, y - 0.1, z, r() * 6.283, sc * 1.2, sc, sc * 1.1), col);
        }
      } else if (roll < 0.4 + w[2] * 0.5) {
        const sc = 0.05 + r() * 0.18; col.setScalar(0.85 + r() * 0.3);
        B.pebble.add(mat(x, y, z, r() * 6.283, sc * 1.3, sc, sc), col);
      }
    }
    const f = terrain.feature(cx, cz);
    if (f) {
      const edge = (x, z) => {
        const y = world.heightAt(x, z);
        if (y < f.level - 0.25 || y > f.level + 0.35) return;
        const sc = 0.7 + r() * 0.6; col.setScalar(0.85 + r() * 0.3);
        B.reed.add(mat(x, y - 0.05, z, r() * 6.283, sc), col);
      };
      for (let k = 0; k < 260; k++) {
        const a = r() * 6.283, d = f.pond.R * (0.85 + r() * 0.45);
        edge(f.pond.x + Math.cos(a) * d, f.pond.z + Math.sin(a) * d);
      }
      if (f.stream) {
        const p = f.stream.pts;
        for (let k = 0; k < 160; k++) {
          const i = Math.floor(r() * (p.length / 2 - 1)) * 2, u = r();
          const x = p[i] + (p[i + 2] - p[i]) * u, z = p[i + 1] + (p[i + 3] - p[i + 1]) * u;
          const a = r() * 6.283, d = f.stream.w * (0.8 + r() * 0.8);
          edge(x + Math.cos(a) * d, z + Math.sin(a) * d);
        }
      }
    }

    // trees
    for (const t of L.trees) {
      const y = world.heightAt(t.x, t.z), tr = mulberry32(t.seed);
      const sp = G_SPECIES[t.species];
      if (t.species === 1) {
        col.setHSL(0.07, 0.25, 0.32 + tr() * 0.06);
        B.bark.add(mat(t.x, y - 0.2, t.z, t.rot, t.trunkR / 0.07, t.height, t.trunkR / 0.07), col);
        const cs = t.height / 6.5; col2.setHSL(0.3 + tr() * 0.05, 0.3 + tr() * 0.15, 0.4 + tr() * 0.15).multiplyScalar(1.4);
        B.pine.add(mat(t.x, y + t.height * 0.2, t.z, t.rot, cs * (0.85 + tr() * 0.3), cs, cs * (0.85 + tr() * 0.3)), col2);
        continue;
      }
      if (t.species === 0) {
        col.setHSL(0.08, 0.22, 0.34 + tr() * 0.08);
        B.bark.add(mat(t.x, y - 0.2, t.z, t.rot, t.trunkR / 0.07, t.height * 0.8, t.trunkR / 0.07), col);
      } else B.birch.add(mat(t.x, y - 0.1, t.z, t.rot, t.trunkR / 0.05, t.height, t.trunkR / 0.05));
      const n = t.species === 0 ? 5 + Math.floor(tr() * 3) : 4 + Math.floor(tr() * 2);
      const crownY = y + t.height * (t.species === 0 ? 0.72 : 0.8), crownR = t.height * (t.species === 0 ? 0.28 : 0.17);
      const pal = CLUMP[sp];
      for (let k = 0; k < n; k++) {
        const a = (k / n) * 6.283 + tr(), d = k === 0 ? 0 : crownR * (0.55 + tr() * 0.5);
        const cs = crownR * (k === 0 ? 0.95 : 0.6 + tr() * 0.3);
        col.set(pal[Math.floor(tr() * 3)]).multiplyScalar(0.8 + tr() * 0.35);
        B.clump.add(mat(t.x + Math.cos(a) * d, crownY + (k === 0 ? crownR * 0.35 : (tr() - 0.4) * crownR * 0.8), t.z + Math.sin(a) * d,
          tr() * 6.283, cs * 1.1, cs * (t.species === 2 ? 1.25 : 0.85), cs), col);
      }
    }
    for (const b of L.boulders) {
      const y = world.heightAt(b.x, b.z); col.setHSL(0.09, 0.06 + r() * 0.06, 0.55 + r() * 0.2).multiplyScalar(1.5);
      (b.variant === 1 ? B.rockB : B.rockA).add(mat(b.x, y + b.height * 0.1, b.z, b.rot, b.radius, b.height, b.radius * (0.8 + r() * 0.4), (r() - 0.5) * 0.25), col);
    }
    for (const l of L.logs) {
      const y = Math.min(world.heightAt(l.x, l.z), world.heightAt(l.x + Math.cos(l.rot) * l.len * 0.4, l.z - Math.sin(l.rot) * l.len * 0.4));
      B.log.add(mat(l.x, y + l.radius * 0.8, l.z, l.rot, l.len, l.radius / 0.235, l.radius / 0.235));
    }
    for (const sh of L.sheds) {
      let y = Infinity; for (const [dx, dz] of [[-1.6, -1.3], [1.6, -1.3], [-1.6, 1.3], [1.6, 1.3]]) y = Math.min(y, world.heightAt(sh.x + dx, sh.z + dz));
      B.shed.add(mat(sh.x, y - 0.05, sh.z, sh.rot, 1));
    }
    const out = {}; for (const k in B) out[k] = B[k].pack();
    return out;
  }

  // repack every pool from the chunks its ring includes; nearOnly: only the distance-dependent sets
  // (thinned pools and shadow proxies) changed because the player moved
  function rebuild(chunks, center, nearOnly = false) {
    for (const k in P) {
      if (nearOnly && !P[k].near && !P[k].shadow) continue;
      const list = [];
      for (const c of chunks.values()) if (c.ring <= P[k].ring && c.ring >= P[k].minRing) list.push(c.scatter[P[k].src || k]);
      P[k].rebuild(list, center);
    }
  }
  function update(dt) {
    const w = ctx.clock.wind;
    uniforms.uTime.value = ctx.clock.t;
    uniforms.uWind.value.set(w.x, w.z, w.strength * 0.5);
  }
  function stats() {
    let instances = 0; const per = {};
    for (const k in P) { instances += P[k].count; per[k] = P[k].count; if (P[k].shadow) per[k + 'Shadow'] = P[k].shadowCount || 0; }
    return { instances, per };
  }
  return { generate, rebuild, update, stats, uniforms };
}
const G_SPECIES = ['oak', 'pine', 'birch'];
