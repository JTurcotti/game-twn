// Player controller (B4): keys -> movement and action requests. Uses ctx.input only (no DOM listeners).
// WASD moves relative to the camera yaw; default gait is a trot, Shift runs, Alt walks.
// Actions: 1 slow blink, 2 sniff, 3 head-bump, 4 play-pounce, 5 groom, M meow, C sit (held until you move), J journal.
import { ACTION_KEYS, GAIT } from '../core/schema.js';

const ACCEL = 5.5, DECEL = 8, TURN = 9;   // m/s^2, m/s^2, rad/s
const RADIUS = 0.18;

export function createPlayerController(ctx) {
  const { input, world, view, bus } = ctx;
  const p = ctx.social.player;
  let prevX = p.pos.x, prevZ = p.pos.z;

  function blockedByWater(x, z) {
    const w = world.waterAt(x, z);
    return w != null && w - world.heightAt(x, z) > 0.08;
  }

  return {
    update(dt) {
      let f = 0, s = 0;
      if (input.down('KeyW') || input.down('ArrowUp')) f += 1;
      if (input.down('KeyS') || input.down('ArrowDown')) f -= 1;
      if (input.down('KeyD') || input.down('ArrowRight')) s += 1;
      if (input.down('KeyA') || input.down('ArrowLeft')) s -= 1;
      const run = input.down('ShiftLeft') || input.down('ShiftRight');
      const walk = input.down('AltLeft') || input.down('AltRight');
      const moving = f !== 0 || s !== 0;
      const target = moving ? (run ? GAIT.run : walk ? GAIT.walk : GAIT.trot) : 0;
      let turn = 0;
      if (moving) {
        const yaw = view.yaw;   // camera yaw: forward = (sin(yaw), cos(yaw)); right = (-cos(yaw), sin(yaw))
        const dx = Math.sin(yaw) * f - Math.cos(yaw) * s, dz = Math.cos(yaw) * f + Math.sin(yaw) * s;
        const want = Math.atan2(dx, dz);
        let dh = want - p.heading;
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        const max = TURN * dt;
        turn = Math.max(-max, Math.min(max, dh));
        p.heading = Math.atan2(Math.sin(p.heading + turn), Math.cos(p.heading + turn));
        // Turning hard on the spot bleeds speed, like a real cat pivoting.
        if (Math.abs(dh) > 1.6) p.speed *= Math.max(0, 1 - dt * 6);
      }
      p.turnRate = dt > 0 ? turn / dt : 0;
      const diff = target - p.speed;
      p.speed += Math.sign(diff) * Math.min(Math.abs(diff), (diff > 0 ? ACCEL : DECEL) * dt);
      if (p.speed < 0.01) p.speed = 0;
      const nx = p.pos.x + Math.sin(p.heading) * p.speed * dt, nz = p.pos.z + Math.cos(p.heading) * p.speed * dt;
      // Water clamp: slide along the bank (try each axis) instead of entering deep water.
      if (!blockedByWater(nx, nz)) { p.pos.x = nx; p.pos.z = nz; }
      else if (!blockedByWater(nx, p.pos.z)) p.pos.x = nx;
      else if (!blockedByWater(p.pos.x, nz)) p.pos.z = nz;
      else p.speed *= 0.5;
      world.collide(p.pos, RADIUS * (p.size || 1));
      p.pos.y = world.heightAt(p.pos.x, p.pos.z);
      if (dt > 0) p.vel.set((p.pos.x - prevX) / dt, 0, (p.pos.z - prevZ) / dt);
      prevX = p.pos.x; prevZ = p.pos.z;
      // __cat.teleport moves pos and zeroes speed; don't turn that jump into a huge velocity.
      if (p.vel.lengthSq() > 100) p.vel.set(0, 0, 0);
      for (const [name, code] of Object.entries(ACTION_KEYS)) {
        if (input.pressed(code)) bus.emit('action:request', { actorId: 'player', name, targetId: null });
      }
      if (input.pressed('KeyJ')) bus.emit('journal:toggle', {});
    },
  };
}
