// Third-person camera: pointer-lock mouse look and wheel zoom into ctx.view, smooth follow, terrain-safe,
// and a close-up framing when the player stands still near a cat (both cats in shot).
import * as THREE from 'three';

export function createCameraRig(ctx) {
  const { camera, input, view, world, renderer } = ctx;
  renderer.domElement.addEventListener('click', () => input.requestLock());
  let zoom = view.distance;              // wheel target; view.distance is the smoothed, collision-free value
  let close = 0;                         // 0..1 close-up blend
  const pivot = new THREE.Vector3(), want = new THREE.Vector3(), look = new THREE.Vector3(), lookS = new THREE.Vector3();
  const dir = new THREE.Vector3(), mid = new THREE.Vector3();
  let first = true;

  function clearance(x, z) { return world.heightAt(x, z) + 0.22; }
  // B6: boulders, trunks, logs and sheds block the boom too (world.collide is 2D; count it below 3 m over ground)
  const probe = new THREE.Vector3();
  function blocked(x, y, z) {
    if (!world.collide || y > world.heightAt(x, z) + 3) return false;
    probe.set(x, y, z); return world.collide(probe, 0.35);
  }

  return {
    get closeUp() { return close; },
    update(dt, player, near) {
      const m = input.mouse;
      view.yaw -= m.dx * 0.0026;
      view.pitch = THREE.MathUtils.clamp(view.pitch + m.dy * 0.0022, -0.25, 1.25);
      zoom = THREE.MathUtils.clamp(zoom + m.wheel * 0.35, 1.0, 9);

      // close-up when the player is nearly still within 2.5 m of a cat
      const wantClose = near && near.dist < 2.5 && player.speed < 0.25 ? 1 : 0;
      close += (wantClose - close) * (1 - Math.exp(-dt * 2.2));

      pivot.set(player.pos.x, player.pos.y + 0.32, player.pos.z);
      if (near && close > 0.001) {
        mid.copy(near.entity.pos).add(player.pos).multiplyScalar(0.5); mid.y += 0.22;
        pivot.lerp(mid, close * 0.8);
      }
      let dist = THREE.MathUtils.lerp(zoom, Math.min(zoom, 1.9), close);
      const pitch = THREE.MathUtils.lerp(view.pitch, Math.min(view.pitch, 0.22), close);

      const cp = Math.cos(pitch);
      dir.set(-Math.sin(view.yaw) * cp, Math.sin(pitch), -Math.cos(view.yaw) * cp);   // pivot -> camera
      // never pass through terrain: march along the boom and pull in to the first blocked sample
      const hit = world.raycastGround ? world.raycastGround(pivot, dir, dist) : null;
      if (hit && hit.distance < dist) dist = Math.max(0.6, hit.distance - 0.15);
      const STEPS = 8;
      for (let i = 1; i <= STEPS; i++) {
        const d = (dist * i) / STEPS;
        const x = pivot.x + dir.x * d, y = pivot.y + dir.y * d, z = pivot.z + dir.z * d;
        if (y < clearance(x, z) - 0.15 || blocked(x, y, z)) { dist = Math.max(0.6, (dist * (i - 1)) / STEPS); break; }
      }
      // smooth the distance: pull in fast (avoid clipping), ease out slowly
      const k = dist < view.distance ? 18 : 3;
      view.distance += (dist - view.distance) * (1 - Math.exp(-dt * k));
      want.copy(pivot).addScaledVector(dir, view.distance);
      want.y = Math.max(want.y, clearance(want.x, want.z));

      if (camera.position.distanceToSquared(want) > 64) first = true;   // teleport: snap instead of flying through hills
      const f = first ? 1 : 1 - Math.exp(-dt * 12);
      camera.position.lerp(want, f);
      camera.position.y = Math.max(camera.position.y, clearance(camera.position.x, camera.position.z));
      look.copy(pivot);
      lookS.lerp(look, first ? 1 : 1 - Math.exp(-dt * 16));
      camera.lookAt(lookS);
      first = false;
    },
  };
}
