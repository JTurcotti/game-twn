// Social simulation facade (B4): roster, NPC brains, mood, body language, the action puzzle, trust and journal.
import { ACTIONS, ACTION_DURATIONS, GAIT, TRUST_FRIEND } from '../core/schema.js';
import { createRoster, NPC_COUNT } from './npcs.js';
import { moodClass, updateMood, nudge, baseline, MOOD_WORDS } from './mood.js';
import { targetPose, applyPose, playerPose } from './bodylang.js';
import { RANGE, TOUCHING, resolve, factFor } from './rules.js';
import { createRelations } from './relations.js';
import { chooseState, enterState, steer } from './brain.js';

export { NPC_COUNT };
const DIMINISH_WINDOW = 20;   // s: repeating the same action on a cat within this window halves its gain each time
const GREET_WINDOW = 30;      // s: a sniff hello unlocks head-bumps for this long

export function createSocial(ctx) {
  const { bus, clock } = ctx;
  const { player, npcs } = createRoster(ctx);
  const rel = createRelations(ctx, npcs);
  const brainRng = ctx.rng.fork('social:brain');
  const rnd = () => brainRng.next();
  const V = ctx.THREE.Vector3;
  const look = new V(), tmpPose = {};

  for (const n of npcs) {
    n.brain = { state: 'wander', until: 0, target: null, fleeUntil: -1, followUntil: -1, wokenUntil: -1, approachCool: 0,
      asleep: false, greetedUntil: -1, recent: {}, purrUntil: -1, hissUntil: -1, sprintCool: -1, prevDist: null, passive: 0 };
    Object.assign(n.mood, baseline(n, rel.trust(n.id), clock.phase));   // start settled, so body language reads true at once
  }
  const byId = (id) => (id === 'player' ? player : npcs.find((n) => n.id === id) || null);
  const distTo = (n) => Math.hypot(n.pos.x - player.pos.x, n.pos.z - player.pos.z);

  function nearest(pos, maxDist = Infinity) {
    let best = null, bd = maxDist;
    for (const n of npcs) { const d = Math.hypot(n.pos.x - pos.x, n.pos.z - pos.z); if (d < bd) { bd = d; best = n; } }
    return best ? { entity: best, dist: bd } : null;
  }

  function vocal(n, kind, intensity) { bus.emit('cat:vocal', { id: n.id, kind, intensity, pos: n.pos.clone() }); }
  function npcAction(n, name) { n.action = { name, start: clock.t, duration: ACTION_DURATIONS[name] || 1, targetId: 'player' }; }
  function startFollow(n, secs) { n.brain.followUntil = clock.t + secs; n.brain.until = 0; }
  function env(n) {
    return { dist: distTo(n), trust: rel.trust(n.id), friend: rel.isFriend(n.id), hours: clock.hours, phase: clock.phase, t: clock.t, rng: rnd };
  }

  // The NPC's visible reaction to an action outcome.
  function react(n, name, reaction) {
    const b = n.brain, t = clock.t;
    if (b.asleep && (TOUCHING.has(name) || reaction === 'hiss')) { b.asleep = false; b.wokenUntil = t + 90; b.until = 0; }
    switch (reaction) {
      case 'accept':
        if (name === 'slowBlink' || name === 'sniff' || name === 'headBump') npcAction(n, name);
        if (name === 'meow' && n.traits.sociability >= 0.5) { npcAction(n, 'meow'); vocal(n, n.traits.sociability > 0.75 ? 'trill' : 'meow', 0.6); }
        if (n.state !== 'follow' && n.state !== 'nap' && n.state !== 'approach') enterState(n, 'watch', env(n), player);
        break;
      case 'approach': npcAction(n, name); b.approachCool = 0; enterState(n, 'approach', env(n), player); break;
      case 'purr': b.purrUntil = t + 9; if (name === 'headBump') npcAction(n, 'headBump'); break;
      case 'play': npcAction(n, 'pounce'); vocal(n, 'chirp', 0.7); break;
      case 'flee': b.fleeUntil = t + 3.5; enterState(n, 'flee', env(n), player); break;
      case 'hiss': case 'swat':
        b.hissUntil = t + 1.5; vocal(n, 'hiss', reaction === 'swat' ? 1 : 0.7);
        if (reaction === 'swat') npcAction(n, 'pounce');
        b.approachCool = t + 30; break;
      case 'avoid': b.approachCool = t + 20; if (n.state !== 'nap') enterState(n, 'wander', env(n), player); break;
      default: break;
    }
  }

  function result(name, target, success, delta, reaction) {
    const r = { actorId: 'player', targetId: target ? target.id : null, name, success, trustDelta: Math.round(delta * 10) / 10,
      trust: target ? Math.round(rel.trust(target.id) * 10) / 10 : null, reaction };
    bus.emit('action:result', r);
    return r;
  }

  function onFriend(n) { startFollow(n, 60); n.brain.purrUntil = clock.t + 12; vocal(n, 'trill', 0.9); }

  // Resolve a player action synchronously (SPEC: social.act). Also listens to 'action:request'.
  function act(name, targetId = null) {
    if (!ACTIONS.includes(name)) return null;
    const range = RANGE[name];
    let target = null, dist = Infinity;
    if (targetId) { target = byId(targetId); if (target && target.isPlayer) target = null; if (target) dist = distTo(target); }
    else { const nr = nearest(player.pos, range); if (nr) { target = nr.entity; dist = nr.dist; } }
    const inRange = !!target && dist <= range + 0.05;
    player.action = { name, start: clock.t, duration: ACTION_DURATIONS[name], targetId: inRange ? target.id : null };
    if (!inRange) return result(name, null, false, 0, 'none');   // self-groom, lone meow, out of range
    const b = target.brain, cls = moodClass(target), trust = rel.trust(target.id);
    const out = resolve(name, cls, target, { dist, trust, greeted: b.greetedUntil > clock.t });
    let delta = out.delta;
    const recent = (b.recent[name] || []).filter((tt) => clock.t - tt < DIMINISH_WINDOW);
    if (delta > 0) delta *= Math.pow(0.5, recent.length);
    recent.push(clock.t); b.recent[name] = recent;
    if (out.nudge) nudge(target, out.nudge);
    if (name === 'sniff' && out.delta > 0) b.greetedUntil = clock.t + GREET_WINDOW;
    const wasFriend = rel.isFriend(target.id);
    const applied = rel.change(target, delta);
    rel.meet(target);
    const success = out.delta > 0;
    rel.learn(target, factFor(name, cls, out.delta, out.qualifier));
    react(target, name, out.reaction);
    if (!wasFriend && rel.isFriend(target.id)) onFriend(target);
    else if (wasFriend && name === 'meow' && success) startFollow(target, 45);    // a friend comes when called
    rel.flush();
    return result(name, target, success, applied, out.reaction);
  }
  bus.on('action:request', (r) => { if (r && r.actorId === 'player') act(r.name, r.targetId || null); });
  bus.on('time:phase', () => { for (const n of npcs) n.brain.until = 0; });

  function updateNpc(n, dt) {
    const b = n.brain, t = clock.t, d = distTo(n);
    const approachSpeed = b.prevDist == null || dt <= 0 || Math.abs(b.prevDist - d) > 3 ? 0 : (b.prevDist - d) / dt;   // B6: a teleport is not a charge
    b.prevDist = d;
    const sitting = !!(player.action && player.action.name === 'sit');
    const trust = rel.trust(n.id);
    const ev = updateMood(n, dt, { dist: d, approachSpeed, playerSpeed: player.speed, sitting, trust, phase: clock.phase });
    if (ev === 'sprintScare' && b.sprintCool < t) {
      b.sprintCool = t + 4; b.fleeUntil = t + 3.5; b.until = 0;
      if (b.asleep) { b.asleep = false; b.wokenUntil = t + 90; }
      rel.change(n, -4);
      rel.learn(n, factFor('sprint', 'any', -4, null));
      if (n.traits.boldness > 0.6) vocal(n, 'hiss', 0.6);
    }
    // A slow, calm approach builds a little trust (at most +12 per cat, only below 45; past that it takes actions).
    if (d < 5 && approachSpeed > 0.05 && player.speed <= GAIT.walk + 0.25 && trust < 45 && moodClass(n) !== 'fearful' && b.passive < 12) {
      const g = 0.6 * (0.5 + n.traits.sociability) * dt;
      b.passive += g; rel.change(n, g);
    }
    if (d < 4) rel.meet(n);
    // Friends sometimes tag along when you pass by.
    if (rel.isFriend(n.id) && d < 3 && b.followUntil < t && rnd() < 0.02 * dt) startFollow(n, 30);
    if (t >= b.until) enterState(n, chooseState(n, env(n)), env(n), player);
    steer(n, dt, ctx, player);
    b.asleep = n.state === 'nap' && !b.target && n.speed < 0.05;
    if (n.state === 'groom' && !n.action) npcAction(n, 'groom');
    if (n.action && n.action.duration && t - n.action.start > n.action.duration) n.action = null;
    // Pose.
    look.set(player.pos.x, player.pos.y + 0.22, player.pos.z);
    targetPose(n, d < 10 && n.state !== 'flee' ? look : null, tmpPose);
    applyPose(n.pose, tmpPose, dt);
    // Continuous vocal: purring when happy and close, a held hiss right after a hiss.
    const m = n.mood;
    if (b.hissUntil > t) n.vocal = { kind: 'hiss', level: 0.8 };
    else if (b.purrUntil > t || (rel.isFriend(n.id) && d < 2.5 && m.contentment > 0.5 && m.fear < 0.3)) n.vocal = { kind: 'purr', level: Math.min(1, 0.4 + m.contentment * 0.6) };
    else n.vocal = null;
  }

  function update(dt) {
    const pa = player.action;
    if (pa) {
      if (pa.name === 'sit') { if (player.speed > 0.2) player.action = null; }
      else if (clock.t - pa.start > pa.duration) player.action = null;
    }
    playerPose(player, dt);
    if (player.action && player.action.targetId) {
      const tg = byId(player.action.targetId);
      if (tg) player.pose.lookAt = (player.pose.lookAt || new V()).set(tg.pos.x, tg.pos.y + 0.2, tg.pos.z);
    }
    for (const n of npcs) updateNpc(n, dt);
    rel.update(dt);
  }

  if (typeof window !== 'undefined') window.addEventListener('pagehide', () => rel.flush());

  return {
    player, npcs,
    entities() { return [player, ...npcs]; },
    byId, nearest, act, update,
    getTrust(id) { return rel.trust(id); },
    isFriend(id) { return rel.isFriend(id); },
    moodOf(id) { const n = byId(id); return n && !n.isPlayer ? moodClass(n) : null; },   // extra: mood class name
    journal() {
      return npcs.map((n) => {
        const r = rel.get(n.id);
        return { id: n.id, name: n.name, coat: n.coat, trust: Math.round(r.trust), met: r.met, friend: r.friend,
          learned: r.learned.slice(), home: n.social.home.biome, mood: MOOD_WORDS[moodClass(n)] };
      });
    },
    resetRelationships() { rel.reset(); for (const n of npcs) { n.brain.followUntil = -1; n.brain.passive = 0; } },
    friendThreshold: TRUST_FRIEND,
  };
}
