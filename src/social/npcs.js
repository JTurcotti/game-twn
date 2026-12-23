// NPC roster (B4): names, coats, traits, sizes and home territories, all deterministic from the seed.
import { makeCat, randomCoat, PATTERNS, clamp01 } from '../core/schema.js';

export const NPC_COUNT = 12;
const NAMES = ['Mossy', 'Pepper', 'Juniper', 'Biscuit', 'Wren', 'Soot', 'Marigold', 'Thistle', 'Clover', 'Ember', 'Nettle', 'Pip'];

// Archetypes guarantee that every puzzle branch appears among the 12 cats. Values are trait centres; each cat
// gets seeded jitter around its archetype. Order is shuffled per seed.
const ARCHETYPES = [
  { kind: 'shy',      boldness: 0.15, sociability: 0.45, playfulness: 0.30, irritability: 0.20 },
  { kind: 'shy',      boldness: 0.22, sociability: 0.60, playfulness: 0.45, irritability: 0.15 },
  { kind: 'bold',     boldness: 0.85, sociability: 0.70, playfulness: 0.40, irritability: 0.20 },
  { kind: 'bold',     boldness: 0.75, sociability: 0.55, playfulness: 0.35, irritability: 0.35 },
  { kind: 'playful',  boldness: 0.60, sociability: 0.55, playfulness: 0.90, irritability: 0.20 },
  { kind: 'playful',  boldness: 0.45, sociability: 0.50, playfulness: 0.80, irritability: 0.30 },
  { kind: 'cuddly',   boldness: 0.55, sociability: 0.90, playfulness: 0.30, irritability: 0.10 },
  { kind: 'cuddly',   boldness: 0.40, sociability: 0.80, playfulness: 0.50, irritability: 0.15 },
  { kind: 'grumpy',   boldness: 0.70, sociability: 0.30, playfulness: 0.20, irritability: 0.85 },
  { kind: 'grumpy',   boldness: 0.50, sociability: 0.40, playfulness: 0.35, irritability: 0.70 },
  { kind: 'aloof',    boldness: 0.50, sociability: 0.25, playfulness: 0.30, irritability: 0.40 },
  { kind: 'easy',     boldness: 0.60, sociability: 0.65, playfulness: 0.60, irritability: 0.25 },
];

function shuffle(rng, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Find a dry home point near (x, z): try a few nudges outward if the point is in water.
function dryPoint(world, x, z, rng) {
  for (let k = 0; k < 8; k++) {
    const w = world.waterAt(x, z);
    if (w == null || w - world.heightAt(x, z) < 0.02) return [x, z];
    const a = rng.range(0, Math.PI * 2);
    x += Math.sin(a) * 6; z += Math.cos(a) * 6;
  }
  return [x, z];
}

export function createRoster(ctx) {
  const { world } = ctx;
  const rng = ctx.rng.fork('social:npcs');
  const coatRng = ctx.rng.fork('social:coats');
  const player = makeCat({ id: 'player', name: 'You', isPlayer: true, coat: randomCoat(coatRng, 'ginger') });
  const arche = shuffle(rng, ARCHETYPES);
  const patterns = shuffle(rng, PATTERNS);
  const npcs = [];
  for (let i = 0; i < NPC_COUNT; i++) {
    // Homes: a spiral out from spawn, so the first cats are met within seconds and the rest a short walk away.
    const a = i * 2.39996 + rng.range(-0.3, 0.3);           // golden-angle spiral
    const r = 7 + i * 3.2 + rng.range(-1.5, 1.5);           // 7 m .. ~43 m
    const [hx, hz] = dryPoint(world, Math.sin(a) * r, Math.cos(a) * r, rng);
    const A = arche[i];
    const j = (v) => clamp01(v + rng.range(-0.08, 0.08));
    const traits = { boldness: j(A.boldness), sociability: j(A.sociability), playfulness: j(A.playfulness), irritability: j(A.irritability) };
    const pattern = i < patterns.length ? patterns[i] : null;   // all 7 patterns appear among the first 7
    const coat = randomCoat(coatRng, pattern);
    const px = hx + rng.range(-2, 2), pz = hz + rng.range(-2, 2);
    const cat = makeCat({ id: `npc-${i}`, name: NAMES[i], pos: [px, world.heightAt(px, pz), pz],
      heading: rng.range(-Math.PI, Math.PI), coat, traits, size: rng.range(0.88, 1.12) });
    const spots = (world.spotsNear(hx, hz, 14) || []).filter((s) => s.kind !== 'water');
    const pref = spots.filter((s) => s.kind === 'sunny' || s.kind === 'log' || s.kind === 'shed').concat(spots);
    const nap = pref.length ? pref[Math.floor(rng.next() * Math.min(3, pref.length))] : { kind: 'home', x: hx, z: hz, radius: 1 };
    cat.social = {
      archetype: A.kind,
      home: { x: hx, z: hz, radius: 9 + traits.boldness * 6, biome: world.biomeAt(hx, hz) },
      nap: { x: nap.x, z: nap.z, kind: nap.kind },
      napStart: 10.5 + rng.range(0, 1.4),                    // daytime nap window, always covers noon
      napEnd: 14 + rng.range(0, 2.5),
      phaseOffset: rng.range(0, 100),
    };
    npcs.push(cat);
  }
  return { player, npcs };
}
