// NPC brains (B4): state choice (schedule + mood + relationship), steering, collision and ground following.
// States: wander, nap, groom, watch, approach, flee, follow (NPC_STATES).
import { GAIT } from '../core/schema.js';

const SPEED = { wander: GAIT.walk * 0.85, approach: GAIT.walk, follow: GAIT.trot, flee: GAIT.run * 0.95, nap: GAIT.walk, watch: 0, groom: 0 };

// Schedule: what the time of day asks this cat to do (before mood overrides).
export function scheduled(cat, hours, phase) {
  const s = cat.social;
  if (phase === 'day' && hours >= s.napStart && hours < s.napEnd) return 'nap';
  if (phase === 'dusk') return 'roam';
  if (phase === 'dawn') return 'groom';
  if (phase === 'night') return 'settle';
  return 'wander';
}

// Pick a new state. `env` = { dist, trust, friend, hours, phase, t, rng }.
export function chooseState(cat, env) {
  const b = cat.brain, m = cat.mood, tr = cat.traits;
  if (b.fleeUntil > env.t) return 'flee';
  if (m.fear > 0.7 && env.dist < 5) return 'flee';
  if (b.followUntil > env.t && env.dist < 40) return 'follow';
  const plan = scheduled(cat, env.hours, env.phase);
  const disturbed = b.wokenUntil > env.t;
  if (plan === 'nap' && !disturbed) return 'nap';
  if (env.dist < 12 && m.fear < 0.3 && m.interest > 0.55 && (env.trust >= 30 || tr.boldness > 0.65) && b.approachCool < env.t) return 'approach';
  if (env.dist < 9 && (m.interest > 0.35 || m.fear > 0.4)) return 'watch';
  const r = env.rng();
  if (plan === 'groom') return r < 0.55 ? 'groom' : 'wander';
  if (plan === 'settle') return r < 0.35 ? 'groom' : r < 0.6 ? 'watch' : 'wander';
  if (plan === 'roam') return r < 0.85 ? 'wander' : 'watch';
  return r < 0.65 ? 'wander' : r < 0.85 ? 'groom' : 'watch';
}

function pickWanderTarget(cat, env) {
  const h = cat.social.home, roam = env.phase === 'dusk' ? 2.2 : 1;
  const a = env.rng() * Math.PI * 2, r = (0.3 + 0.7 * env.rng()) * h.radius * roam;
  return { x: h.x + Math.sin(a) * r, z: h.z + Math.cos(a) * r };
}

export function enterState(cat, state, env, player) {
  const b = cat.brain;
  b.state = cat.state = state;
  b.until = env.t + (state === 'flee' ? 3.5 : state === 'nap' ? 40 : state === 'approach' ? 12 : 4 + env.rng() * 6);
  b.target = null;
  if (state === 'wander') b.target = pickWanderTarget(cat, env);
  else if (state === 'nap') b.target = { x: cat.social.nap.x, z: cat.social.nap.z };
  else if (state === 'flee') {
    const dx = cat.pos.x - player.pos.x, dz = cat.pos.z - player.pos.z, l = Math.hypot(dx, dz) || 1;
    // Flee away from the player, bent back toward home so cats don't scatter across the world.
    const h = cat.social.home, hx = h.x - cat.pos.x, hz = h.z - cat.pos.z, hl = Math.hypot(hx, hz) || 1;
    const w = Math.min(1, hl / (h.radius * 2));
    b.target = { x: cat.pos.x + (dx / l) * 10 + (hx / hl) * 6 * w, z: cat.pos.z + (dz / l) * 10 + (hz / hl) * 6 * w };
  }
}

// Steering toward b.target (or the player for approach/follow). Writes pos, vel, heading, speed, turnRate.
export function steer(cat, dt, ctx, player) {
  const { world } = ctx, b = cat.brain;
  let tx = null, tz = null, stopAt = 0.25;
  if (cat.state === 'approach' || cat.state === 'follow') {
    tx = player.pos.x; tz = player.pos.z; stopAt = cat.state === 'approach' ? 0.95 : 1.4;
  } else if (b.target && (cat.state === 'wander' || cat.state === 'flee' || cat.state === 'nap')) {
    tx = b.target.x; tz = b.target.z;
  }
  let want = 0, desired = cat.heading;
  if (tx != null) {
    const dx = tx - cat.pos.x, dz = tz - cat.pos.z, d = Math.hypot(dx, dz);
    if (d > stopAt) {
      desired = Math.atan2(dx, dz);
      want = SPEED[cat.state];
      if (cat.state === 'follow') want = Math.min(GAIT.run, Math.max(GAIT.walk, player.speed * 1.05, (d - stopAt) * 1.2));
      want *= Math.min(1, (d - stopAt) / 0.8 + 0.25);
    } else if (cat.state === 'wander' || cat.state === 'nap') {
      b.target = null;   // arrived
      if (cat.state === 'wander') b.until = Math.min(b.until, ctx.clock.t + 1.5);
    }
  }
  // Turn smoothly.
  let dh = desired - cat.heading;
  dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  const maxTurn = (cat.state === 'flee' ? 7 : 3.5) * dt;
  const turn = Math.max(-maxTurn, Math.min(maxTurn, dh));
  cat.heading += turn;
  cat.turnRate = dt > 0 ? turn / dt : 0;
  if (Math.abs(dh) > 1.2) want *= 0.3;                       // slow down to turn around
  const acc = cat.state === 'flee' ? 9 : 2.5;
  cat.speed += Math.max(-acc * dt * 1.5, Math.min(acc * dt, want - cat.speed));
  if (cat.speed < 0.01) cat.speed = 0;
  const nx = cat.pos.x + Math.sin(cat.heading) * cat.speed * dt, nz = cat.pos.z + Math.cos(cat.heading) * cat.speed * dt;
  const water = world.waterAt(nx, nz);
  if (water != null && water - world.heightAt(nx, nz) > 0.02) {
    cat.speed = 0; b.target = null; b.until = Math.min(b.until, ctx.clock.t + 0.5);   // cats avoid water
  } else {
    const ox = cat.pos.x, oz = cat.pos.z;
    cat.pos.x = nx; cat.pos.z = nz;
    world.collide(cat.pos, 0.16 * cat.size);
    if (dt > 0) cat.vel.set((cat.pos.x - ox) / dt, 0, (cat.pos.z - oz) / dt);
  }
  if (cat.speed === 0) cat.vel.set(0, 0, 0);
  cat.pos.y = world.heightAt(cat.pos.x, cat.pos.z);
}
