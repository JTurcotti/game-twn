// Wiring and frame loop (B1, frozen: only the integrator B6 edits this). Every module is created and updated here.
import * as THREE from 'three';
import { createBus } from './core/bus.js';
import { makeRng } from './core/rng.js';
import { createClock } from './core/clock.js';
import { createInput } from './core/input.js';
import { createWorld } from './world/world.js';
import { createCatFactory } from './cat/cat.js';
import { createSocial } from './social/social.js';
import { createPlayerController } from './social/player.js';
import { createAtmo } from './atmo/atmo.js';

const params = new URLSearchParams(location.search);
const seed = params.get('seed') || 'whiskerwild';

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.05, 600);
const bus = createBus();
const ctx = {
  THREE, params, seed, scene, renderer, camera, bus,
  rng: makeRng(seed),
  clock: createClock(bus, { hours: params.has('hour') ? Number(params.get('hour')) : 16.6 }),   // B6: late afternoon, every cat awake (naps end by 16.5),
  input: createInput(renderer.domElement),
  view: { yaw: 0, pitch: 0.35, distance: 2.6 },   // camera orbit state: B5 writes, B4 reads yaw
};
ctx.world = createWorld(ctx);
ctx.cats = createCatFactory(ctx);
ctx.social = createSocial(ctx);
ctx.controller = createPlayerController(ctx);
ctx.atmo = createAtmo(ctx);

const rigs = new Map();
for (const e of ctx.social.entities()) { const r = ctx.cats.create(e); rigs.set(e.id, r); scene.add(r.object3d); }
ctx.rigs = rigs;

let frameCount = 0, paused = false;
function step(dt) {
  ctx.clock.update(dt);                       // 1. time, wind, 'time:phase'
  ctx.controller.update(dt);                  // 2. player input -> player entity, 'action:request'
  ctx.world.update(dt, ctx.social.player.pos); // 3. chunk streaming, scatter wind
  ctx.social.update(dt);                      // 4. NPC brains, mood, pose, trust, vocals
  for (const e of ctx.social.entities()) rigs.get(e.id).update(dt, e); // 5. skinned cats
  ctx.atmo.update(dt);                        // 6. camera, sky, lights, water, audio, HUD
  ctx.input.endFrame();
  frameCount++;
}
function render() { renderer.render(scene, camera); }

let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!paused) step(dt);
  render();
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  ctx.atmo.resize(window.innerWidth, window.innerHeight);
});

// Debug / test hook. Shape fixed in docs/SPEC.md section 7.
window.__cat = {
  seed, ctx, THREE,
  get player() { return ctx.social.player; },
  get npcs() { return ctx.social.npcs; },
  get frame() { return frameCount; },
  teleport(x, z) { const p = ctx.social.player; p.pos.set(x, ctx.world.heightAt(x, z), z); p.speed = 0; },
  setTime(hours) { ctx.clock.set(hours); },
  getTime() { return ctx.clock.hours; },
  act(name, npcId = null) { return ctx.social.act(name, npcId); },
  getTrust(id) { return ctx.social.getTrust(id); },
  journal() { return ctx.social.journal(); },
  biomeAt(x, z) { return ctx.world.biomeAt(x, z); },
  heightAt(x, z) { return ctx.world.heightAt(x, z); },
  key(code, ms = 100) { ctx.input.press(code, ms); },
  pause(on = true) { paused = on; },
  step(n = 1, dt = 1 / 60) { for (let i = 0; i < n; i++) step(dt); render(); return frameCount; },
  renderer() { const r = renderer.info.render, m = renderer.info.memory;
    return { calls: r.calls, triangles: r.triangles, geometries: m.geometries, textures: m.textures, programs: renderer.info.programs?.length ?? 0 }; },
  stats() { return { world: ctx.world.stats(), frame: frameCount }; },
};
