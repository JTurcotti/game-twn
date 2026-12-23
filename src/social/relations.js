// Relationships (B4): trust, met, friend, learned facts; persisted in localStorage per SPEC section 6.
// Key `whiskerwild.rel.<seed>`, value { v: 1, cats: { [id]: { trust, met, learned: [] } } }. Nothing else is saved.
import { TRUST_FRIEND } from '../core/schema.js';

const START = 20;

export function createRelations(ctx, npcs) {
  const { bus } = ctx;
  const key = `whiskerwild.rel.${ctx.seed}`;
  const rel = new Map(npcs.map((n) => [n.id, { trust: START, met: false, learned: [], friend: false }]));
  let dirty = false, saveTimer = 0;

  function storage() { try { return window.localStorage; } catch (_) { return null; } }
  function load() {
    const ls = storage(); if (!ls) return;
    try {
      const data = JSON.parse(ls.getItem(key) || 'null');
      if (!data || data.v !== 1 || !data.cats) return;
      for (const [id, r] of Object.entries(data.cats)) {
        const cur = rel.get(id); if (!cur) continue;
        cur.trust = Math.max(0, Math.min(100, Number(r.trust) || START));
        cur.met = !!r.met;
        cur.learned = Array.isArray(r.learned) ? r.learned.filter((s) => typeof s === 'string').slice(0, 40) : [];
        cur.friend = cur.trust >= TRUST_FRIEND;
      }
    } catch (_) { /* corrupt save: start fresh */ }
  }
  function save() {
    dirty = false; saveTimer = 0;
    const ls = storage(); if (!ls) return;
    const cats = {};
    for (const [id, r] of rel) cats[id] = { trust: Math.round(r.trust * 10) / 10, met: r.met, learned: r.learned };
    try { ls.setItem(key, JSON.stringify({ v: 1, cats })); } catch (_) { /* quota or privacy mode */ }
  }
  load();

  return {
    get: (id) => rel.get(id),
    trust: (id) => (rel.has(id) ? rel.get(id).trust : null),
    isFriend: (id) => !!(rel.get(id) && rel.get(id).friend),
    // Change trust; emits trust:change (and friend:made the first time 60 is reached). Returns the applied delta.
    change(cat, delta) {
      const r = rel.get(cat.id); if (!r || !delta) return 0;
      const before = r.trust;
      r.trust = Math.max(0, Math.min(100, r.trust + delta));
      const applied = r.trust - before;
      if (!applied) return 0;
      dirty = true;
      let made = false;
      if (!r.friend && r.trust >= TRUST_FRIEND) { r.friend = true; made = true; }
      // Integer-crossing filter keeps passive (per-frame) gains from flooding the bus.
      if (Math.abs(applied) >= 1 || Math.floor(before) !== Math.floor(r.trust)) {
        bus.emit('trust:change', { id: cat.id, trust: Math.round(r.trust * 10) / 10, delta: Math.round(applied * 10) / 10, friend: r.friend });
      }
      if (made) bus.emit('friend:made', { id: cat.id, name: cat.name });
      return applied;
    },
    meet(cat) { const r = rel.get(cat.id); if (r && !r.met) { r.met = true; dirty = true; return true; } return false; },
    learn(cat, fact) {
      const r = rel.get(cat.id); if (!r || !fact) return false;
      // A newer fact about the same action and mood replaces an older contradicting one.
      const stem = fact.replace(/^(loves|likes|dislikes|hates) /, '');
      const i = r.learned.findIndex((f) => f.replace(/^(loves|likes|dislikes|hates) /, '') === stem);
      if (i >= 0) { if (r.learned[i] === fact) return false; r.learned.splice(i, 1); }
      r.learned.push(fact);
      if (r.learned.length > 40) r.learned.shift();
      dirty = true;
      bus.emit('journal:learned', { id: cat.id, fact });
      return true;
    },
    update(dt) { if (dirty && (saveTimer += dt) > 1) save(); },
    flush: save,
    reset() {
      for (const r of rel.values()) { r.trust = START; r.met = false; r.learned = []; r.friend = false; }
      const ls = storage(); if (ls) { try { ls.removeItem(key); } catch (_) {} }
      dirty = false;
    },
  };
}
