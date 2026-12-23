// Event bus (B1, frozen). Synchronous: emit() calls handlers in subscription order before returning.
export function createBus() {
  const map = new Map();
  const bus = {
    on(type, fn) {
      if (!map.has(type)) map.set(type, []);
      map.get(type).push(fn);
      return () => bus.off(type, fn);
    },
    off(type, fn) {
      const l = map.get(type);
      if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); }
    },
    once(type, fn) {
      const off = bus.on(type, (p) => { off(); fn(p); });
      return off;
    },
    emit(type, payload) {
      const l = map.get(type);
      if (!l) return;
      for (const fn of l.slice()) {
        try { fn(payload); } catch (e) { console.error(`[bus] handler for "${type}" threw`, e); }
      }
    },
  };
  return bus;
}
