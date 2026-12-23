// Body language (B4): mood class + mood vector + state -> target pose, then smoothing into entity.pose.
// One mood class gives one recognisable silhouette (see docs/social.md "Reading a cat").
import { clamp01 } from '../core/schema.js';
import { moodClass } from './mood.js';

const TAIL_BY_CLASS = {
  sleepy: 'low', fearful: 'tucked', irritated: 'lashing', playful: 'question',
  interested: 'question', content: 'up', aloof: 'low',
};

// Compute the target pose for an NPC. `look` is a Vector3 (player head) or null.
export function targetPose(cat, look, out) {
  const m = cat.mood, t = cat.traits, cls = moodClass(cat);
  out.cls = cls;
  out.ears = Math.max(-1, Math.min(1, 0.9 * m.interest - 1.3 * m.fear - 0.5 * m.irritation + 0.1));
  out.earsSide = clamp01((m.irritation - 0.2) * 1.6 + (cls === 'fearful' ? 0.2 : 0));
  let tail = TAIL_BY_CLASS[cls];
  if (cls === 'fearful' && m.fear > 0.75) tail = 'puffed';
  if (cls === 'aloof' && m.contentment > 0.5) tail = 'up';
  out.tail = tail;
  out.tailAmount = tail === 'puffed' ? clamp01(m.fear) : tail === 'lashing' ? clamp01(0.4 + m.irritation)
    : tail === 'up' ? clamp01(0.5 + m.contentment * 0.5) : tail === 'question' ? clamp01(0.5 + m.interest * 0.5) : 0.6;
  out.furPuff = clamp01((m.fear - 0.6) * 2.5) + clamp01((m.irritation - 0.75) * 2);
  out.furPuff = clamp01(out.furPuff);
  // Pupils: dilate with fear and play arousal, narrow when irritated or contented.
  out.pupil = clamp01(0.35 + 0.6 * m.fear + (cls === 'playful' ? 0.4 : 0) - 0.25 * m.irritation - 0.15 * (cls === 'content' ? 1 : 0));
  out.eyeOpen = cls === 'sleepy' ? 0.03 : cls === 'content' ? 0.55 : 1;
  out.crouch = clamp01(0.85 * m.fear + (cls === 'playful' ? 0.35 : 0));
  out.arch = clamp01(m.fear > 0.7 && t.boldness > 0.35 ? (m.fear - 0.6) * 2.5 : 0);
  out.lying = cls === 'sleepy' ? 1 : 0;
  out.sit = cat.state === 'watch' || cat.state === 'groom' ? 1 : 0;
  out.lookAt = cls === 'sleepy' ? null : look;
  return out;
}

const NUM_KEYS = ['ears', 'earsSide', 'tailAmount', 'furPuff', 'pupil', 'eyeOpen', 'crouch', 'arch', 'lying', 'sit'];

// Smooth entity.pose toward target. Tail mode switches at once (B3 cross-fades it); numbers ease.
export function applyPose(pose, target, dt, rate = 5) {
  const k = 1 - Math.exp(-rate * dt);
  for (const key of NUM_KEYS) pose[key] += (target[key] - pose[key]) * k;
  pose.tail = target.tail;
  if (target.lookAt) {
    if (!pose.lookAt) pose.lookAt = target.lookAt.clone();
    else pose.lookAt.lerp(target.lookAt, k);
  } else pose.lookAt = null;
}

// Player pose: calm default (SPEC Q1) with a sit while the sit action is held.
export function playerPose(p, dt) {
  const sitting = p.action && p.action.name === 'sit';
  const run = p.speed > 3;
  const t = {
    ears: run ? -0.2 : 0.3, earsSide: 0, tail: 'up', tailAmount: run ? 0.6 : 0.9, furPuff: 0, pupil: 0.45,
    eyeOpen: 1, crouch: p.action && p.action.name === 'pounce' ? 0.6 : 0, arch: 0, lying: 0, sit: sitting ? 1 : 0, lookAt: null,
  };
  applyPose(p.pose, t, dt, 6);
}
