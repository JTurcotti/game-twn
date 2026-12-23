// Cat rig factory (B3). One shared skinned geometry (27 bones); per cat: its own skeleton, coat uniforms,
// a body SkinnedMesh (casts shadows) and a fur SkinnedMesh drawing all shells in one instanced call.
import * as THREE from 'three';
import { makeBones, HEAD, BONES, HEAD_SCALE } from './rigdef.js';
import { buildCatGeometry, makeShellGeometry } from './geometry.js';
import { createCatMaterials, applyCoat } from './material.js';
import { createMotionState, animate } from './motion.js';

export const SHELLS = 16;
const LOD = [{ d: 25, n: SHELLS }, { d: 60, n: 6 }, { d: Infinity, n: 0 }];

export function createCatFactory(ctx) {
  const body = buildCatGeometry();
  const shellGeos = LOD.map((l) => (l.n > 0 ? makeShellGeometry(body, l.n) : null));
  const mats = createCatMaterials();
  const tmp2 = new THREE.Vector3();
  const rigsById = new Map();

  function create(entity) {
    const object3d = new THREE.Group(); object3d.name = `cat:${entity.id}`;
    const bones = makeBones();
    const m = mats.create(entity.coat);
    const mesh = new THREE.SkinnedMesh(body, m.body);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.add(bones[0]);
    object3d.add(mesh);
    object3d.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    mesh.bind(skeleton);
    const fur = new THREE.SkinnedMesh(shellGeos[0], m.fur);
    fur.castShadow = false; fur.receiveShadow = true;
    fur.bind(skeleton, mesh.bindMatrix);
    object3d.add(fur);
    bones[HEAD].scale.setScalar(HEAD_SCALE); // after bind, so the bind inverses don't cancel it
    let base = m.uniforms.uFurLen.value;
    const st = createMotionState();
    let lod = 0;
    const headPos = new THREE.Vector3();
    const look = [0, 0, 0];

    const rig = {
      object3d, bones, skeleton, uniforms: m.uniforms, state: st, entity,
      recoat(coat) { applyCoat(m.uniforms, coat); base = m.uniforms.uFurLen.value; },
      update(dt, e) {
        const size = e.size || 1, h = e.heading || 0, ch = Math.cos(h), sh = Math.sin(h), p = e.pos;
        object3d.position.copy(p); object3d.rotation.y = h; object3d.scale.setScalar(size);
        const world = ctx.world;
        const ground = (x, z) => {
          if (!world || !world.heightAt) return 0;
          const wx = p.x + size * (x * ch + z * sh), wz = p.z + size * (-x * sh + z * ch);
          return (world.heightAt(wx, wz) - p.y) / size;
        };
        let lk = null;
        let target = e.pose && e.pose.lookAt;
        const tr = e.action && e.action.targetId && ctx.rigs && ctx.rigs.get(e.action.targetId);
        if (tr && tr !== rig) target = tr.headPosition(tmp2);
        if (target) {
          const dx = target.x - p.x, dz = target.z - p.z;
          look[0] = (dx * ch - dz * sh) / size; look[1] = (target.y - p.y) / size; look[2] = (dx * sh + dz * ch) / size; lk = look;
        }
        const out = animate(st, bones, e, { dt, t: ctx.clock ? ctx.clock.t : 0, ground, look: lk });

        // eyes: pose pupil plus a light response
        const light = ctx.atmo && ctx.atmo.lightLevel !== undefined ? ctx.atmo.lightLevel : 1;
        const U = m.uniforms;
        U.uPupil.value = THREE.MathUtils.clamp(out.pupil * 0.8 + (1 - light) * 0.6 - light * 0.05, 0.02, 1);
        U.uEyeOpen.value = out.eyeOpen; U.uEyeShine.value = 1 - light;
        // fur: puff, comb, wind and motion sway (object space)
        const puff = THREE.MathUtils.clamp(e.pose ? e.pose.furPuff || 0 : 0, 0, 1);
        U.uFurLen.value = base * (1 + 0.9 * puff); U.uTailPuff.value = out.tailPuff + 1.2 * puff; U.uComb.value = 1 - 0.75 * puff;
        const w = ctx.clock && ctx.clock.wind, ws = w ? w.strength * (0.6 + 0.8 * Math.sin((ctx.clock.t || 0) * 3.1 + p.x) * w.gust) : 0;
        const sp = Math.min(st.speed, 5);
        U.uSway.value.set(w ? (w.x * ch - w.z * sh) * ws * 0.8 : 0, 0, (w ? (w.x * sh + w.z * ch) * ws * 0.8 : 0) - sp * 0.22);
        // shell LOD by camera distance
        const cam = ctx.camera, dist = cam ? cam.position.distanceTo(p) : 0;
        let l = 0; while (dist > LOD[l].d) l++;
        if (l !== lod) { lod = l; fur.visible = LOD[l].n > 0; if (fur.visible) { fur.geometry = shellGeos[l]; U.uShellCount.value = LOD[l].n; } }
        object3d.updateMatrixWorld(true);
        bones[HEAD].getWorldPosition(headPos);
        // footsteps (optional event), only near the camera
        if (out.steps.length && ctx.bus && dist < 20) {
          const surface = world && world.biomeAt ? world.biomeAt(p.x, p.z) : 'meadow';
          for (let i = 0; i < out.steps.length; i++) ctx.bus.emit('cat:footstep', { id: e.id, pos: p.clone(), surface, speed: e.speed });
        }
      },
      headPosition(out = new THREE.Vector3()) { return out.copy(headPos); },
      dispose() { m.body.dispose(); m.fur.dispose(); skeleton.dispose(); rigsById.delete(entity.id); },
    };
    rigsById.set(entity.id, rig);
    return rig;
  }
  return { create, debugRecoat: (rig, coat) => rig.recoat(coat), rigs: rigsById, geometry: body, boneNames: BONES.map((b) => b.name) };
}
