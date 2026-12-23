// Cat rig definition (B3): bone table in rest pose, cat-local metres at size 1 (+z forward, +y up).
// The rest pose is a natural standing stance; the geometry is built and skinned around it.
import * as THREE from 'three';

const TAIL_DIR = new THREE.Vector3(0, -0.12, -1).normalize();
const B = [];   // { name, parent, pos: Vector3 (absolute rest), end: Vector3 (segment end, for weights/IK) }
function bone(name, parent, x, y, z) { B.push({ name, parent, pos: new THREE.Vector3(x, y, z), end: null }); return B.length - 1; }

export const ROOT = bone('root', -1, 0, 0, 0);
export const PELVIS = bone('pelvis', ROOT, 0, 0.225, -0.17);
export const SPINE1 = bone('spine1', PELVIS, 0, 0.221, -0.08);
export const SPINE2 = bone('spine2', SPINE1, 0, 0.220, 0.02);
export const CHEST = bone('chest', SPINE2, 0, 0.226, 0.12);
export const NECK = bone('neck', CHEST, 0, 0.254, 0.205);
export const HEAD = bone('head', NECK, 0, 0.300, 0.252);
export const JAW = bone('jaw', HEAD, 0, 0.301, 0.288);
export const EAR_L = bone('earL', HEAD, 0.025, 0.344, 0.266);
export const EAR_R = bone('earR', HEAD, -0.025, 0.344, 0.266);
export const TAIL = [];
{
  let p = new THREE.Vector3(0, 0.232, -0.232), parent = PELVIS;
  for (let i = 0; i < 5; i++) { parent = bone('tail' + i, parent, p.x, p.y, p.z); TAIL.push(parent); p = p.clone().addScaledVector(TAIL_DIR, 0.062); }
  B[TAIL[4]].end = p;
}
// Legs: [upper, lower, paw/foot] per leg, plus a toe end point. L = +x side.
export const LEGS = [];
function leg(key, front, s) {
  const par = front ? CHEST : PELVIS;
  const pts = front
    ? [[0.040, 0.200, 0.150], [0.040, 0.115, 0.128], [0.040, 0.030, 0.146], [0.040, 0.007, 0.166]]
    : [[0.043, 0.196, -0.165], [0.043, 0.118, -0.126], [0.043, 0.058, -0.198], [0.043, 0.007, -0.180]];
  const a = bone(key + '1', par, s * pts[0][0], pts[0][1], pts[0][2]);
  const b = bone(key + '2', a, s * pts[1][0], pts[1][1], pts[1][2]);
  const c = bone(key + '3', b, s * pts[2][0], pts[2][1], pts[2][2]);
  B[c].end = new THREE.Vector3(s * pts[3][0], pts[3][1], pts[3][2]);
  LEGS.push({ key, front, side: s, bones: [a, b, c], parentBone: par });
}
leg('LF', true, 1); leg('RF', true, -1); leg('LH', false, 1); leg('RH', false, -1);

// Segment ends for leaves and the head.
B[HEAD].end = new THREE.Vector3(0, 0.318, 0.322);
B[JAW].end = new THREE.Vector3(0, 0.292, 0.314);
B[EAR_L].end = new THREE.Vector3(0.036, 0.380, 0.262);
B[EAR_R].end = new THREE.Vector3(-0.036, 0.380, 0.262);
for (let i = 0; i < B.length; i++) {
  if (B[i].end) continue;
  const kid = B.findIndex((b, j) => j > i && b.parent === i && !b.name.startsWith('ear') && b.name !== 'jaw'
    && !/^(LF|RF|LH|RH)1$/.test(b.name) && !(b.name === 'tail0'));
  B[i].end = kid >= 0 ? B[kid].pos.clone() : B[i].pos.clone();
}
export const BONES = B;
export const HEAD_SCALE = 1.14;

// Rest angle of a segment in the sagittal plane: rotation about x from straight down (+ = end goes back, -z).
export function restAngle(i) { const b = B[i]; return Math.atan2(-(b.end.z - b.pos.z), -(b.end.y - b.pos.y)); }
export function segLen(i) { return B[i].pos.distanceTo(B[i].end); }

// Eye centres and their outward look directions (shader uses the same numbers).
export const EYE_R = 0.0118;
export const EYES = [new THREE.Vector3(0.0195, 0.326, 0.302), new THREE.Vector3(-0.0195, 0.326, 0.302)];
export const EYE_DIRS = [new THREE.Vector3(0.36, 0.06, 1).normalize(), new THREE.Vector3(-0.36, 0.06, 1).normalize()];

// Regions (vertex attribute `region`): coat and fur logic in the shader keys off these.
export const REGION = { torso: 0, head: 1, leg: 2, tail: 3, ear: 4, innerEar: 5, eye: 6, nose: 7, whisker: 8 };

export function makeBones() {
  const bones = B.map((d) => { const b = new THREE.Bone(); b.name = d.name; return b; });
  B.forEach((d, i) => {
    if (d.parent < 0) { bones[i].position.copy(d.pos); return; }
    bones[i].position.copy(d.pos).sub(B[d.parent].pos);
    bones[d.parent].add(bones[i]);
  });
  return bones;
}
