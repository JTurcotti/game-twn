// Game clock and global wind (B1, frozen). hours in [0,24). One game day = dayLength real seconds (6 min).
export function phaseOf(h) {
  if (h >= 5 && h < 7.5) return 'dawn';
  if (h >= 7.5 && h < 17.5) return 'day';
  if (h >= 17.5 && h < 20.5) return 'dusk';
  return 'night';
}

export function createClock(bus, { hours = 9, dayLength = 360 } = {}) {
  const clock = {
    hours, day: 0, dayLength, t: 0, phase: phaseOf(hours), paused: false,
    // wind: unit direction (x,z), strength 0..1, gust 0..1 (smooth). Read by grass/trees (B2) and fur (B3).
    wind: { x: 0.8, z: 0.6, strength: 0.4, gust: 0 },
    update(dt) {
      clock.t += dt;
      if (!clock.paused) {
        clock.hours += (dt / clock.dayLength) * 24;
        if (clock.hours >= 24) { clock.hours -= 24; clock.day++; }
      }
      const a = 0.6 + 0.25 * Math.sin(clock.t * 0.05);
      clock.wind.x = Math.cos(a); clock.wind.z = Math.sin(a);
      clock.wind.gust = 0.5 + 0.5 * Math.sin(clock.t * 0.9) * Math.sin(clock.t * 0.37);
      clock.wind.strength = 0.3 + 0.4 * clock.wind.gust;
      clock._phase();
    },
    set(h) { clock.hours = ((h % 24) + 24) % 24; clock._phase(); },
    _phase() {
      const p = phaseOf(clock.hours);
      if (p !== clock.phase) { const from = clock.phase; clock.phase = p; bus.emit('time:phase', { phase: p, from, hours: clock.hours }); }
    },
  };
  return clock;
}
