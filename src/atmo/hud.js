// HUD (owns all DOM under #hud): clock, a floating tag over the nearest cat (name, mood, trust bar), action hints,
// toasts from action:result / trust:change / journal:learned, and a friend:made celebration.
import * as THREE from 'three';
import { TRUST_FRIEND } from '../core/schema.js';

const REACT = {
  purr: 'purrs', approach: 'comes closer', accept: 'accepts', ignore: 'ignores you', avoid: 'backs away',
  flee: 'runs off!', hiss: 'hisses!', swat: 'swats at you!', play: 'wants to play', none: 'does not notice',
};
const ACT = { slowBlink: 'slow blink', sniff: 'sniff', headBump: 'head bump', pounce: 'pounce', groom: 'groom', meow: 'meow', sit: 'sit' };
const HINTS = [['1', 'blink'], ['2', 'sniff'], ['3', 'head bump'], ['4', 'pounce'], ['5', 'groom'], ['M', 'meow'], ['C', 'sit'], ['J', 'journal']];
const SUN_SVG = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.2"/><g stroke-width="1.6" stroke-linecap="round">' +
  [0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<line x1="12" y1="2.6" x2="12" y2="5" transform="rotate(${a} 12 12)"/>`).join('') + '</g></svg>';
const MOON_SVG = '<svg viewBox="0 0 24 24"><path d="M15.5 3.5a8.5 8.5 0 1 0 5 15.2A7 7 0 0 1 15.5 3.5z"/></svg>';

function el(tag, cls, parent, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; if (parent) parent.appendChild(e); return e; }

export function moodHint(e) {
  if (!e) return '';
  if (e.state === 'nap') return 'napping';
  if (e.state === 'flee') return 'frightened';
  const m = e.mood || {};
  if ((m.fear || 0) > 0.5) return 'wary';
  if ((m.irritation || 0) > 0.5) return 'irritated';
  if (e.state === 'follow') return 'following you';
  if ((m.interest || 0) > 0.55) return 'curious';
  if ((m.contentment || 0) > 0.6) return 'content';
  if (e.state === 'groom') return 'grooming';
  return 'calm';
}

export function createHud(ctx) {
  const { bus, camera, social, clock, input } = ctx;
  const root = document.getElementById('hud');
  root.textContent = '';
  const clockEl = el('div', 'hud-clock', root);
  const icon = el('span', 'hud-clock-icon', clockEl);
  const clockTxt = el('span', 'hud-clock-text', clockEl);
  const tag = el('div', 'hud-tag', root);
  const tagName = el('div', 'hud-tag-name', tag);
  const tagMood = el('div', 'hud-tag-mood', tag);
  const bar = el('div', 'hud-bar', tag);
  const fill = el('div', 'hud-bar-fill', bar);
  el('div', 'hud-bar-mark', bar).style.left = `${TRUST_FRIEND}%`;
  const hints = el('div', 'hud-hints', root, HINTS.map(([k, t]) => `<span><kbd>${k}</kbd>${t}</span>`).join(''));
  const toasts = el('div', 'hud-toasts', root);
  const party = el('div', 'hud-party', root);
  const intro = el('div', 'hud-intro', root,
    '<div class="hud-title">Whiskerwild</div><div class="hud-sub">Click to look around &middot; WASD to roam &middot; Shift to run</div>' +
    '<div class="hud-sub2">Approach slowly. Every cat is different.</div>');
  let introGone = false, shownTrust = null, lastId = null, iconPhase = '';
  const head = new THREE.Vector3(), ndc = new THREE.Vector3();

  function toast(text, kind = '') {
    const t = el('div', `hud-toast ${kind}`, toasts, text);
    while (toasts.children.length > 4) toasts.firstChild.remove();
    setTimeout(() => t.classList.add('out'), 3200);
    setTimeout(() => t.remove(), 4000);
  }
  const nameOf = (id) => (id && social.byId(id)?.name) || 'The cat';
  bus.on('action:result', (r) => {
    if (r.actorId !== 'player') return;
    const who = nameOf(r.targetId);
    const d = r.trustDelta ? ` <b class="${r.trustDelta > 0 ? 'up' : 'down'}">${r.trustDelta > 0 ? '+' : ''}${Math.round(r.trustDelta)}</b>` : '';
    const txt = r.targetId ? `${ACT[r.name] || r.name}: ${who} ${REACT[r.reaction] || ''}${d}` : `${ACT[r.name] || r.name}`;
    toast(txt, r.success ? 'good' : 'bad');
  });
  bus.on('trust:change', ({ id }) => { if (id === lastId) tag.classList.add('pulse'); setTimeout(() => tag.classList.remove('pulse'), 600); });
  bus.on('journal:learned', ({ id, fact }) => toast(`<i>Journal</i> ${nameOf(id)} ${fact}`, 'learn'));
  bus.on('friend:made', ({ name }) => {
    party.innerHTML = `<div class="hud-party-heart">&#10084;</div><div>${name} is your friend</div>`;
    party.classList.remove('show'); void party.offsetWidth; party.classList.add('show');
  });

  return {
    update(dt, near) {
      const h = clock.hours, hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
      const night = h < 5.6 || h >= 19.4;
      if (iconPhase !== String(night)) { icon.innerHTML = night ? MOON_SVG : SUN_SVG; iconPhase = String(night); clockEl.classList.toggle('night', night); }
      clockTxt.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}  ${clock.phase}`;
      if (!introGone && (input.mouse.locked || social.player.speed > 0.3)) { introGone = true; intro.classList.add('gone'); }

      const e = near && near.dist < 8 ? near.entity : null;
      hints.classList.toggle('show', !!(near && near.dist < 6));
      if (!e) { tag.classList.remove('show'); lastId = null; return; }
      const rig = ctx.rigs && ctx.rigs.get(e.id);
      if (rig && rig.headPosition) rig.headPosition(head); else head.copy(e.pos).setY(e.pos.y + 0.35);
      head.y += 0.22;
      ndc.copy(head).project(camera);
      if (ndc.z > 1 || ndc.z < -1) { tag.classList.remove('show'); return; }
      const x = (ndc.x * 0.5 + 0.5) * window.innerWidth, y = (-ndc.y * 0.5 + 0.5) * window.innerHeight;
      tag.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      const trust = social.getTrust(e.id) ?? 0;
      if (e.id !== lastId) { shownTrust = trust; lastId = e.id; }
      shownTrust += (trust - shownTrust) * Math.min(1, dt * 5);
      const friend = social.isFriend ? social.isFriend(e.id) : trust >= TRUST_FRIEND;
      tagName.innerHTML = `${e.name}${friend ? ' <span class="heart">&#10084;</span>' : ''}`;
      tagMood.textContent = moodHint(e);
      fill.style.width = `${shownTrust.toFixed(1)}%`;
      fill.classList.toggle('friend', friend);
      tag.style.opacity = String(THREE.MathUtils.clamp((8 - near.dist) / 2, 0, 1));
      tag.classList.add('show');
    },
  };
}
