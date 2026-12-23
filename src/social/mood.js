// Mood dynamics (B4). Mood = { fear, interest, contentment, irritation }, each 0..1.
// Each cat drifts toward a baseline set by its traits and its trust in the player; proximity, player speed,
// time of day and actions push it away from the baseline.
import { clamp01, GAIT } from '../core/schema.js';

// The dominant mood. Social rules (rules.js) and body language (bodylang.js) both read this one function, so
// what the player sees is exactly what decides which action works.
export function moodClass(cat) {
  const m = cat.mood, t = cat.traits;
  if (cat.state === 'nap' && cat.brain && cat.brain.asleep) return 'sleepy';
  if (m.fear >= 0.5) return 'fearful';
  if (m.irritation >= 0.45) return 'irritated';
  if (m.interest >= 0.5 && t.playfulness >= 0.55) return 'playful';
  if (m.interest >= 0.45) return 'interested';
  if (m.contentment >= 0.55) return 'content';
  return 'aloof';
}

export const MOOD_WORDS = {
  sleepy: 'napping', fearful: 'scared', irritated: 'irritated', playful: 'playful',
  interested: 'curious', content: 'content', aloof: 'aloof',
};

export function baseline(cat, trust, phase) {
  const t = cat.traits, k = trust / 100;
  const dusk = phase === 'dusk' ? 1 : phase === 'night' ? 0.5 : 0;
  return {
    fear: clamp01(0.75 * (1 - t.boldness) * (1 - 0.85 * k) + 0.04),
    interest: clamp01(0.12 + 0.28 * t.sociability + 0.2 * k + 0.12 * dusk * t.playfulness),
    contentment: clamp01(0.4 + 0.2 * t.sociability + 0.35 * k - 0.15 * t.irritability),
    irritation: clamp01(0.04 + 0.12 * t.irritability - 0.06 * k),
  };
}

// Per-frame mood update. `env` = { dist, approachSpeed, playerSpeed, sitting, trust, phase }.
// approachSpeed > 0 means the player is closing in. Returns 'sprintScare' when a sprint frightened the cat.
export function updateMood(cat, dt, env) {
  const m = cat.mood, t = cat.traits, b = baseline(cat, env.trust, env.phase);
  const rate = 1 - Math.exp(-0.07 * dt);              // ~14 s time constant toward the baseline
  for (const key of ['fear', 'interest', 'contentment', 'irritation']) m[key] += (b[key] - m[key]) * rate;
  let event = null;
  const d = env.dist, k = env.trust / 100;
  if (d < 9) {
    const near = 1 - d / 9;
    if (env.playerSpeed > GAIT.trot + 0.9 && env.approachSpeed > 1.2) {
      // Sprinting at a cat: fear jumps, scaled by shyness, softened by trust.
      m.fear += (1.3 - 0.8 * t.boldness) * (1 - 0.6 * k) * near * 2.2 * dt;
      m.irritation += 0.15 * t.irritability * dt;
      if (m.fear > 0.55) event = 'sprintScare';
    } else if (env.sitting) {
      m.fear -= 0.05 * dt;
      m.interest += 0.03 * (0.5 + t.sociability) * near * dt;
    } else if (env.playerSpeed <= GAIT.walk + 0.25 && env.approachSpeed > 0.05) {
      // A slow approach builds curiosity; shy cats still get a little nervous when very close.
      m.interest += 0.05 * (0.4 + t.sociability) * near * dt;
      if (d < 2.2 && k < 0.45) m.fear += 0.04 * (1 - t.boldness) * dt;
    } else if (env.approachSpeed > 0.4 && d < 4) {
      // Trotting straight up to a cat is rude for the timid ones.
      m.fear += 0.08 * (1 - t.boldness) * (1 - k) * dt;
    }
    if (d < 1.5 && k < 0.3) m.irritation += 0.09 * t.irritability * t.irritability * dt;   // crowding a grumpy cat
  }
  for (const key of ['fear', 'interest', 'contentment', 'irritation']) m[key] = clamp01(m[key]);
  return event;
}

// Add a delta vector to the mood (used by action outcomes).
export function nudge(cat, d) {
  const m = cat.mood;
  for (const key in d) m[key] = clamp01(m[key] + d[key]);
}
