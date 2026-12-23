// Journal panel (J; owns all DOM under #journal): one page per cat you've met, with a painted coat portrait,
// home, trust, friendship and the likes/dislikes learned so far. Arrow keys or the list flip pages.
import { TRUST_FRIEND } from '../core/schema.js';

function portrait(coat, size = 168) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const g = cv.getContext('2d'), s = size / 100;
  g.scale(s, s);
  const base = coat.base || '#888', sec = coat.secondary || base, ter = coat.tertiary || sec, white = coat.white || 0;
  const pt = coat.pattern === 'colourpoint';
  const body = new Path2D();   // a sitting cat silhouette
  body.moveTo(74, 70); body.ellipse(50, 70, 24, 22, 0, 0, Math.PI * 2);
  body.moveTo(67, 38); body.ellipse(50, 38, 17, 15, 0, 0, Math.PI * 2);
  body.moveTo(35, 32); body.lineTo(37, 14); body.lineTo(46, 26); body.closePath();
  body.moveTo(65, 32); body.lineTo(63, 14); body.lineTo(54, 26); body.closePath();
  g.save(); g.clip(body);
  g.fillStyle = base; g.fillRect(0, 0, 100, 100);
  let r = (coat.seed || 7) >>> 0; const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
  if (coat.pattern === 'tabby' || coat.pattern === 'ginger') {
    g.strokeStyle = sec; g.globalAlpha = 0.35 + 0.6 * (coat.stripeContrast ?? 0.6); g.lineWidth = 2.6 * (coat.stripeScale || 1);
    for (let y = 22; y < 96; y += 7 * (coat.stripeScale || 1)) { g.beginPath(); g.moveTo(20, y + rnd() * 3); g.quadraticCurveTo(50, y + 6, 80, y + rnd() * 3); g.stroke(); }
    g.globalAlpha = 1;
  } else if (coat.pattern === 'calico') {
    for (let i = 0; i < 7; i++) { g.fillStyle = i % 2 ? sec : ter; g.beginPath(); g.ellipse(25 + rnd() * 50, 25 + rnd() * 65, 7 + rnd() * 9, 6 + rnd() * 8, rnd() * 3, 0, 7); g.fill(); }
  } else if (pt) {
    g.fillStyle = sec; g.beginPath(); g.ellipse(50, 44, 9, 8, 0, 0, 7); g.fill();
    g.fillRect(30, 10, 40, 18);
  }
  if (white > 0.05) {
    g.fillStyle = '#f4f1ea';
    g.beginPath(); g.ellipse(50, 66 + (1 - white) * 18, 10 + white * 22, 8 + white * 26, 0, 0, 7); g.fill();
    if (white > 0.3) { g.beginPath(); g.ellipse(50, 46, 6 + white * 8, 5 + white * 5, 0, 0, 7); g.fill(); }
  }
  g.restore();
  g.fillStyle = coat.eye || '#c9b13a';
  for (const x of [43, 57]) { g.beginPath(); g.ellipse(x, 37, 3.2, 2.6, 0, 0, 7); g.fill(); }
  g.fillStyle = '#111'; for (const x of [43, 57]) { g.beginPath(); g.ellipse(x, 37, 0.9, 2.3, 0, 0, 7); g.fill(); }
  g.fillStyle = coat.nose || '#d88'; g.beginPath(); g.moveTo(48, 43); g.lineTo(52, 43); g.lineTo(50, 45.5); g.fill();
  return cv;
}

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

export function createJournal(ctx) {
  const { bus, social, input } = ctx;
  const root = document.getElementById('journal');
  const extra = new Map();   // id -> Set of facts heard via journal:learned (merged with social's data)
  let page = 0, open = false;
  bus.on('journal:learned', ({ id, fact }) => { if (!extra.has(id)) extra.set(id, new Set()); extra.get(id).add(fact); if (open) render(); });
  bus.on('friend:made', () => { if (open) render(); });

  function entries() {
    const all = social.journal();
    const met = all.filter((j) => j.met || j.friend || (j.learned && j.learned.length) || extra.has(j.id));
    return { all, met };
  }
  function render() {
    const { all, met } = entries();
    root.textContent = '';
    const book = document.createElement('div'); book.className = 'jr-book';
    const list = document.createElement('div'); list.className = 'jr-list';
    list.innerHTML = `<div class="jr-head">Journal</div><div class="jr-count">${met.length} of ${all.length} cats met</div>`;
    met.forEach((j, i) => {
      const b = document.createElement('button'); b.className = `jr-item${i === page ? ' on' : ''}`;
      b.innerHTML = `${esc(j.name)}${j.friend ? ' <span class="heart">&#10084;</span>' : ''}`;
      b.onclick = () => { page = i; render(); };
      list.appendChild(b);
    });
    const pg = document.createElement('div'); pg.className = 'jr-page';
    if (!met.length) {
      pg.innerHTML = '<div class="jr-empty">No cats met yet.<br>Walk up slowly to a cat and say hello.</div>';
    } else {
      page = Math.min(page, met.length - 1);
      const j = met[page];
      const facts = [...new Set([...(j.learned || []), ...(extra.get(j.id) || [])])];
      const likes = facts.filter((f) => /^(likes|loves|enjoys|trusts)/i.test(f));
      const dislikes = facts.filter((f) => /^(hates|dislikes|fears|avoids)/i.test(f));
      const other = facts.filter((f) => !likes.includes(f) && !dislikes.includes(f));
      const li = (a) => a.map((f) => `<li>${esc(f)}</li>`).join('');
      const pat = j.coat?.pattern ? j.coat.pattern : 'cat';
      pg.innerHTML = `<div class="jr-name">${esc(j.name)}</div>
        <div class="jr-meta">${esc(pat)}${j.home ? ` &middot; lives in the ${esc(j.home)}` : ''}${j.mood ? ` &middot; ${esc(typeof j.mood === 'string' ? j.mood : '')}` : ''}</div>
        <div class="jr-portrait"></div>
        <div class="jr-trust"><span>Trust</span><div class="hud-bar"><div class="hud-bar-fill${j.friend ? ' friend' : ''}" style="width:${Math.round(j.trust ?? 0)}%"></div>
        <div class="hud-bar-mark" style="left:${TRUST_FRIEND}%"></div></div><span>${j.friend ? 'Friend' : Math.round(j.trust ?? 0)}</span></div>
        ${likes.length ? `<h4>Likes</h4><ul>${li(likes)}</ul>` : ''}
        ${dislikes.length ? `<h4>Dislikes</h4><ul>${li(dislikes)}</ul>` : ''}
        ${other.length ? `<h4>Noticed</h4><ul>${li(other)}</ul>` : ''}
        ${facts.length ? '' : '<p class="jr-empty">Nothing learned yet. Try a slow blink, or sit nearby.</p>'}`;
      pg.querySelector('.jr-portrait').appendChild(portrait(j.coat || {}));
    }
    book.append(list, pg);
    const foot = document.createElement('div'); foot.className = 'jr-foot'; foot.textContent = 'J close  \u00b7  \u2190 \u2192 turn pages';
    root.append(book, foot);
  }
  bus.on('journal:toggle', () => {
    open = !open; root.hidden = !open;
    if (open) { if (document.exitPointerLock && document.pointerLockElement) document.exitPointerLock(); render(); }
  });
  return {
    get open() { return open; },
    update() {
      if (!open) return;
      const n = entries().met.length;
      if (input.pressed('ArrowRight') && n) { page = (page + 1) % n; render(); }
      if (input.pressed('ArrowLeft') && n) { page = (page - 1 + n) % n; render(); }
      if (input.pressed('Escape')) { open = false; root.hidden = true; }
    },
  };
}
