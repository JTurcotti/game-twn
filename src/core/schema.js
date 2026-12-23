// Shared entity schema and constants (B1, frozen). Units: metres, seconds, radians. Heading 0 faces +z;
// heading increases counter-clockwise seen from above, so forward = (sin(heading), 0, cos(heading)).
import * as THREE from 'three';

export const PATTERNS = ['tabby', 'tuxedo', 'calico', 'ginger', 'grey', 'black', 'colourpoint'];
export const BIOMES = ['meadow', 'woodland', 'rocky', 'wetland'];

// Player actions. Keys are mapped in src/social/player.js. Durations (s) are the animation length B3 plays.
export const ACTIONS = ['slowBlink', 'sniff', 'headBump', 'pounce', 'groom', 'meow', 'sit'];
export const ACTION_KEYS = { slowBlink: 'Digit1', sniff: 'Digit2', headBump: 'Digit3', pounce: 'Digit4', groom: 'Digit5', meow: 'KeyM', sit: 'KeyC' };
export const ACTION_DURATIONS = { slowBlink: 1.6, sniff: 2.0, headBump: 1.4, pounce: 1.2, groom: 3.0, meow: 0.9, sit: 0 /* held until moving */ };
export const ACTION_RANGE = 1.2;   // m, max player-to-target distance for targeted actions (meow/sit: 6 m)
export const NPC_STATES = ['wander', 'nap', 'groom', 'watch', 'approach', 'flee', 'follow'];

// Gait speeds (m/s). B3 blends idle/walk/trot/run from entity.speed against these.
export const GAIT = { walk: 0.7, trot: 1.6, run: 4.5 };
export const TRUST_FRIEND = 60;    // trust 0..100; at >= 60 a cat is befriended (follows a while, purrs)

export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function makeMood(m = {}) {
  return { fear: 0.1, interest: 0.3, contentment: 0.5, irritation: 0.05, ...m };
}
export function makeTraits(t = {}) {
  return { boldness: 0.5, sociability: 0.5, playfulness: 0.5, irritability: 0.3, ...t };
}

// Body-language pose: the ONLY channel from social (B4, writer) to the cat rig (B3, reader). All continuous.
export function defaultPose() {
  return {
    ears: 0,          // -1 flat back (fear/anger) .. 0 neutral .. 1 pricked forward (interest)
    earsSide: 0,      // 0..1 "airplane" ears (irritation/uncertainty)
    tail: 'up',       // 'up' | 'question' | 'low' | 'puffed' | 'lashing' | 'tucked'
    tailAmount: 1,    // 0..1 strength of the tail mode (blend from relaxed)
    furPuff: 0,       // 0..1 piloerection (fur shell length / bristle)
    pupil: 0.4,       // 0 slit .. 1 fully round (fear/play dilate; B3 also adds ambient light response)
    eyeOpen: 1,       // 0 closed .. 1 open (slow blink and nap drive this)
    crouch: 0,        // 0 standing .. 1 low crouch (fear, stalking)
    arch: 0,          // 0..1 arched back (defensive)
    lookAt: null,     // THREE.Vector3 | null: world point the head turns toward
    lying: 0,         // 0..1 lying down (nap, loaf)
    sit: 0,           // 0..1 sitting
  };
}

// Coat descriptor: plain JSON, deterministic. B3 turns it into textures; B4 picks it per NPC.
// { pattern, base, secondary, tertiary, white, stripeScale, stripeContrast, eye, nose, furLength, seed }
//   pattern: one of PATTERNS. Colours are '#rrggbb'. base = main fur; secondary = stripes/patches/points;
//   tertiary = calico third patch colour (else = secondary); white 0..1 = amount of white (chest/paws/belly;
//   tuxedo ~0.4, calico ~0.5); stripeScale 0.5..2 (tabby/ginger stripe frequency); stripeContrast 0..1;
//   eye = iris colour; nose = nose leather colour; furLength 0..1 (0 short .. 1 long-haired); seed = integer.
const PALETTES = {
  tabby:       { base: ['#8a7356', '#7a6a58', '#9b8466'], secondary: ['#2f261d', '#3a3026'], white: [0, 0.15] },
  tuxedo:      { base: ['#151313', '#1c1a1a'], secondary: ['#151313'], white: [0.35, 0.5] },
  calico:      { base: ['#f2ede4'], secondary: ['#c8742e', '#d0833c'], tertiary: ['#231d1a'], white: [0.45, 0.6] },
  ginger:      { base: ['#d07a35', '#c96f2c', '#dd9050'], secondary: ['#9c4f1c', '#a85a24'], white: [0, 0.2] },
  grey:        { base: ['#7d7f84', '#8f9196', '#6b6e74'], secondary: ['#5d6066'], white: [0, 0.1] },
  black:       { base: ['#0f0d0d', '#141212'], secondary: ['#0f0d0d'], white: [0, 0.03] },
  colourpoint: { base: ['#efe4d2', '#e8dccb'], secondary: ['#4a3324', '#5a4637', '#6e6a72'], white: [0, 0.05] },
};
const EYES = ['#c9a53a', '#9fae3a', '#d58b2a', '#6f9a4a', '#b8862f'];

export function randomCoat(rng, pattern = null) {
  const p = pattern || rng.pick(PATTERNS);
  const pal = PALETTES[p];
  const secondary = rng.pick(pal.secondary);
  return {
    pattern: p,
    base: rng.pick(pal.base),
    secondary,
    tertiary: pal.tertiary ? rng.pick(pal.tertiary) : secondary,
    white: rng.range(pal.white[0], pal.white[1]),
    stripeScale: rng.range(0.7, 1.4),
    stripeContrast: p === 'tabby' || p === 'ginger' ? rng.range(0.5, 0.9) : rng.range(0, 0.2),
    eye: p === 'colourpoint' ? '#5b8fd6' : rng.pick(EYES),
    nose: p === 'black' || p === 'tuxedo' ? '#1a1414' : p === 'grey' ? '#6b5a5e' : '#c98a82',
    furLength: rng.chance(0.2) ? rng.range(0.6, 1) : rng.range(0, 0.35),
    seed: rng.int(1, 1e9),
  };
}

// Cat entity: the player and every NPC share this shape. Writers per field are listed in docs/SPEC.md.
export function makeCat({ id, name, isPlayer = false, pos = [0, 0, 0], heading = 0, coat, traits, size = 1 }) {
  return {
    id, name, isPlayer,
    pos: new THREE.Vector3(...pos),   // feet/ground point under the body centre; y = world.heightAt(x, z)
    vel: new THREE.Vector3(),         // m/s, world space
    heading,                          // radians, see top of file
    speed: 0,                         // horizontal ground speed m/s (drives gait)
    turnRate: 0,                      // rad/s, for lean/tail
    grounded: true,
    size,                             // uniform scale ~0.85..1.15 (1 = 0.25 m shoulder height, 0.46 m body)
    coat,
    traits: makeTraits(traits),
    mood: makeMood(),
    pose: defaultPose(),
    state: isPlayer ? 'player' : 'wander', // NPC_STATES (B4)
    action: null,                     // { name, start: clock.t, duration, targetId } while an action plays
    vocal: null,                      // { kind: 'purr'|'meow'|'hiss'|'chirp', level 0..1 } continuous (purr), set by B4
  };
}
