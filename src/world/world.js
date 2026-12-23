// World facade (B2 owns src/world/*): endless chunked terrain with four blended biomes, instanced scatter,
// landmarks and water regions. See docs/world.md.
import * as THREE from 'three';
import { createTerrain, BIOME_NAMES, CHUNK_SIZE as CS } from './terrain.js';
import { createLayout } from './layout.js';
import { createScatter } from './scatter.js';
import { createChunks, LOAD_RADIUS as LR } from './chunks.js';
import { createWater } from './water.js';
import { createQueries } from './collide.js';

export const CHUNK_SIZE = CS;   // m
export const LOAD_RADIUS = LR;  // chunks (Chebyshev) around the focus; unload beyond

export function createWorld(ctx) {
  const terrain = createTerrain(ctx.seed);
  const layout = createLayout(ctx.seed, terrain);
  const wb = [0, 0, 0, 0];
  const world = {};
  const water = createWater(ctx, terrain);
  const scatter = createScatter(ctx, terrain, layout, world);
  const chunks = createChunks(ctx, terrain, scatter, water);
  const heightAt = chunks.heightAt;
  const waterAt = (x, z) => terrain.water(x, z, heightAt(x, z));
  const Q = createQueries(layout, heightAt, waterAt);

  Object.assign(world, {
    heightAt,
    normalAt(x, z, out = new THREE.Vector3()) {
      const e = 0.5, dx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e), dz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
      return out.set(-dx, 1, -dz).normalize();
    },
    biomeAt: (x, z) => terrain.biome(x, z),
    biomeWeightsAt(x, z) {
      const w = terrain.weights(x, z, wb);
      return { meadow: w[0], woodland: w[1], rocky: w[2], wetland: w[3] };
    },
    waterAt,
    collide: Q.collide,
    spotsNear: Q.spotsNear,
    raycastGround(origin, dir, maxDist) {
      const r = Q.raycastGround(origin, dir, maxDist);
      return r && { point: new THREE.Vector3(r.point.x, r.point.y, r.point.z), distance: r.distance };
    },
    update(dt, focus) { chunks.update(focus); scatter.update(dt); },
    stats() {
      const s = scatter.stats();
      return { chunks: chunks.count(), instances: s.instances, perPool: s.per, water: water.regions().length, biomes: BIOME_NAMES };
    },
    // extras (B2 only): live water region ids, for late subscribers and tests
    waterRegions: () => water.regions(),
  });
  return world;
}
