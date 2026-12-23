// Raw input state (B1, frozen). Mapping keys to meaning lives in src/social/player.js (B4).
// Mouse: movement accumulates while pointer-locked (or while the left button is held); wheel accumulates.
export function createInput(dom) {
  const down = new Set(), pressed = new Set();
  const mouse = { dx: 0, dy: 0, wheel: 0, buttons: 0, locked: false };
  const onKey = (e, isDown) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (isDown) { if (!down.has(e.code)) pressed.add(e.code); down.add(e.code); }
    else down.delete(e.code);
    if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault();
  };
  window.addEventListener('keydown', (e) => onKey(e, true));
  window.addEventListener('keyup', (e) => onKey(e, false));
  window.addEventListener('blur', () => down.clear());
  dom.addEventListener('mousedown', (e) => { mouse.buttons = e.buttons; });
  window.addEventListener('mouseup', (e) => { mouse.buttons = e.buttons; });
  document.addEventListener('pointerlockchange', () => { mouse.locked = document.pointerLockElement === dom; });
  window.addEventListener('mousemove', (e) => {
    if (mouse.locked || (mouse.buttons & 1)) { mouse.dx += e.movementX; mouse.dy += e.movementY; }
  });
  dom.addEventListener('wheel', (e) => { mouse.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
  dom.addEventListener('contextmenu', (e) => e.preventDefault());
  return {
    down: (code) => down.has(code),          // held now (KeyboardEvent.code, e.g. 'KeyW', 'ShiftLeft')
    pressed: (code) => pressed.has(code),    // went down since last endFrame()
    mouse,                                    // dx, dy, wheel for this frame; reset by endFrame()
    requestLock() { if (dom.requestPointerLock) { try { const p = dom.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (_) {} } },
    // Synthetic input for tests (__cat.key): hold code for ms milliseconds.
    press(code, ms = 100) { pressed.add(code); down.add(code); setTimeout(() => down.delete(code), ms); },
    endFrame() { pressed.clear(); mouse.dx = 0; mouse.dy = 0; mouse.wheel = 0; },
  };
}
