// Procedural WebAudio: no sound files. The AudioContext is created on the first user gesture only (headless
// tests stay silent). Ambience (wind always, birds by day, crickets at night), meow/hiss/chirp/trill from
// cat:vocal, a purr loop from entity.vocal, footsteps, and soft action/friend feedback.
import * as THREE from 'three';

export function createAudio(ctx) {
  const { bus, camera, clock } = ctx;
  let ac = null, master, ambBus, sfx, windGain, windFilter, purrGain, purrLfoGain, cricketGain, noiseBuf;
  let nextBird = 0, nextCricket = 0;
  const tmp = new THREE.Vector3(), camRight = new THREE.Vector3();

  function start() {
    if (ac) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    master = ac.createGain(); master.gain.value = 0.7;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -18;
    master.connect(comp).connect(ac.destination);
    ambBus = ac.createGain(); ambBus.connect(master);
    sfx = ac.createGain(); sfx.connect(master);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.5 + b * 4; }
    // wind: looping noise through a slowly wandering band-pass
    const wn = loopNoise(); windFilter = ac.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.Q.value = 0.7;
    windFilter.frequency.value = 400; windGain = ac.createGain(); windGain.gain.value = 0.05;
    wn.connect(windFilter).connect(windGain).connect(ambBus);
    // purr: low noise, amplitude-modulated at ~26 Hz
    const pn = loopNoise(); const plp = ac.createBiquadFilter(); plp.type = 'lowpass'; plp.frequency.value = 180;
    const am = ac.createGain(); am.gain.value = 0.5;
    const lfo = ac.createOscillator(); lfo.frequency.value = 26; purrLfoGain = ac.createGain(); purrLfoGain.gain.value = 0.5;
    lfo.connect(purrLfoGain).connect(am.gain); lfo.start();
    purrGain = ac.createGain(); purrGain.gain.value = 0;
    pn.connect(plp).connect(am).connect(purrGain).connect(sfx);
    cricketGain = ac.createGain(); cricketGain.gain.value = 0; cricketGain.connect(ambBus);
  }
  for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, start, { capture: true });

  function loopNoise() { const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.start(); return s; }
  function out(pos, vol) {   // gain + stereo pan for a world position (or centre if none)
    const g = ac.createGain();
    let v = vol, pan = 0;
    if (pos) {
      tmp.copy(pos).sub(camera.position);
      const dist = tmp.length();
      v *= 1 / (1 + dist * dist * 0.04);
      camRight.setFromMatrixColumn(camera.matrixWorld, 0);
      pan = dist > 0.01 ? THREE.MathUtils.clamp(tmp.dot(camRight) / dist, -1, 1) * 0.8 : 0;
    }
    g.gain.value = v;
    if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan; g.connect(p).connect(sfx); }
    else g.connect(sfx);
    return g;
  }
  function env(g, t0, a, hold, rel, peak = 1) {
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(peak, t0 + a);
    g.gain.setValueAtTime(peak, t0 + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + hold + rel);
  }

  function meow(pos, intensity, size = 1) {
    const t = ac.currentTime, len = 0.45 + intensity * 0.35, f0 = (520 + Math.random() * 160) / size;
    const o = ac.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0 * 0.8, t); o.frequency.linearRampToValueAtTime(f0 * 1.25, t + len * 0.35);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.7, t + len);
    const f1 = ac.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 6;     // "m-ee-ow" formant sweep
    f1.frequency.setValueAtTime(700, t); f1.frequency.linearRampToValueAtTime(1900, t + len * 0.3);
    f1.frequency.linearRampToValueAtTime(800, t + len);
    const f2 = ac.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 4; f2.frequency.value = 3000;
    const g = ac.createGain(), o2 = out(pos, 0.5 + intensity * 0.5);
    env(g, t, 0.05, len * 0.6, len * 0.4, 1);
    o.connect(f1).connect(g); o.connect(f2).connect(g); g.connect(o2);
    o.start(t); o.stop(t + len + 0.1);
  }
  function hiss(pos, intensity) {
    const t = ac.currentTime, s = ac.createBufferSource(); s.buffer = noiseBuf;
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2800;
    const g = ac.createGain(); env(g, t, 0.03, 0.4 + intensity * 0.4, 0.25, 0.5);
    s.connect(hp).connect(g).connect(out(pos, 0.6 + intensity * 0.4)); s.start(t, Math.random()); s.stop(t + 1.2);
  }
  function chirp(pos, trill) {
    const t = ac.currentTime, o = ac.createOscillator(); o.type = 'triangle';
    const f = 900 + Math.random() * 300;
    o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.12);
    if (trill) { const v = ac.createOscillator(), vg = ac.createGain(); v.frequency.value = 28; vg.gain.value = 120; v.connect(vg).connect(o.frequency); v.start(t); v.stop(t + 0.5); }
    const g = ac.createGain(); env(g, t, 0.01, trill ? 0.3 : 0.08, 0.12, 0.6);
    o.connect(g).connect(out(pos, 0.5)); o.start(t); o.stop(t + 0.6);
  }
  function tone(freqs, gap, vol, type = 'sine') {
    const t0 = ac.currentTime;
    freqs.forEach((f, i) => {
      const t = t0 + i * gap, o = ac.createOscillator(); o.type = type; o.frequency.value = f;
      const g = ac.createGain(); env(g, t, 0.01, 0.05, 0.5, vol);
      o.connect(g).connect(sfx); o.start(t); o.stop(t + 0.7);
    });
  }
  function footstep(pos, surface, speed) {
    const t = ac.currentTime, s = ac.createBufferSource(); s.buffer = noiseBuf;
    const f = ac.createBiquadFilter(); f.type = 'bandpass';
    f.frequency.value = surface === 'rocky' ? 2200 : surface === 'wetland' ? 700 : 1300; f.Q.value = 1.2;
    const g = ac.createGain(); env(g, t, 0.005, 0.01, 0.07, 0.25 + Math.min(1, speed / 4.5) * 0.3);
    s.connect(f).connect(g).connect(out(pos, 0.35)); s.start(t, Math.random() * 1.5); s.stop(t + 0.15);
  }
  function bird() {
    const t = ac.currentTime, n = 2 + Math.floor(Math.random() * 4), base = 2200 + Math.random() * 1800;
    const pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
    const g = ac.createGain(); g.gain.value = 0.05 + Math.random() * 0.05;
    if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; g.connect(pan).connect(ambBus); } else g.connect(ambBus);
    for (let i = 0; i < n; i++) {
      const s = t + i * (0.09 + Math.random() * 0.06), o = ac.createOscillator(), e = ac.createGain();
      o.frequency.setValueAtTime(base * (0.9 + Math.random() * 0.3), s);
      o.frequency.exponentialRampToValueAtTime(base * (1.2 + Math.random() * 0.4), s + 0.07);
      env(e, s, 0.008, 0.03, 0.05, 1); o.connect(e).connect(g); o.start(s); o.stop(s + 0.12);
    }
  }
  function cricket() {
    const t = ac.currentTime, o = ac.createOscillator(); o.type = 'square'; o.frequency.value = 4300 + Math.random() * 500;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 4500; bp.Q.value = 8;
    const e = ac.createGain(); e.gain.value = 0;
    for (let i = 0; i < 3; i++) { const s = t + i * 0.06; e.gain.setValueAtTime(0.6, s); e.gain.setValueAtTime(0, s + 0.03); }
    o.connect(bp).connect(e).connect(cricketGain); o.start(t); o.stop(t + 0.25);
  }

  let lastPlayerVocal = -1;
  bus.on('cat:vocal', ({ id, kind, intensity = 0.5, pos }) => {
    if (!ac) return;
    if (id === 'player') lastPlayerVocal = ac.currentTime;
    const e = ctx.social.byId ? ctx.social.byId(id) : null;
    if (kind === 'meow') meow(pos, intensity, e?.size || 1);
    else if (kind === 'hiss') hiss(pos, intensity);
    else chirp(pos, kind === 'trill');
  });
  bus.on('cat:footstep', ({ pos, surface, speed }) => {
    if (!ac || !pos || pos.distanceToSquared(camera.position) > 64) return;
    footstep(pos, surface, speed || 1);
  });
  bus.on('action:result', ({ actorId, name, success }) => {
    if (!ac || actorId !== 'player') return;
    // the player's meow is voiced from cat:vocal if social emits one; otherwise synthesize it here
    if (name === 'meow') setTimeout(() => { if (ac.currentTime - lastPlayerVocal > 0.3) meow(ctx.social.player.pos, 0.5, 1); }, 30);
    if (success) tone([660, 880], 0.08, 0.05); else tone([220, 180], 0.1, 0.05, 'triangle');
  });
  bus.on('friend:made', () => { if (ac) tone([523, 659, 784, 1047], 0.11, 0.06); });
  bus.on('journal:learned', () => { if (ac) tone([988, 1319], 0.07, 0.03); });

  return {
    get started() { return !!ac; },
    update(dt, st) {
      if (!ac) return;
      const now = ac.currentTime, day = 1 - st.night, w = clock.wind;
      windGain.gain.setTargetAtTime(0.03 + w.strength * 0.08, now, 0.5);
      windFilter.frequency.setTargetAtTime(250 + w.gust * 700, now, 0.8);
      cricketGain.gain.setTargetAtTime(0.05 * st.night, now, 1.5);
      if (now > nextBird) { if (day > 0.3 && Math.random() < day) bird(); nextBird = now + 1.5 + Math.random() * 5; }
      if (now > nextCricket) { if (st.night > 0.2) cricket(); nextCricket = now + 0.35 + Math.random() * 0.6; }
      // purr loop: loudest purring cat, by distance to the camera
      let level = 0;
      for (const e of ctx.social.entities()) {
        if (!e.vocal || e.vocal.kind !== 'purr') continue;
        const d2 = e.pos.distanceToSquared(camera.position);
        level = Math.max(level, e.vocal.level / (1 + d2 * 0.25));
      }
      purrGain.gain.setTargetAtTime(level * 0.5, now, 0.2);
    },
  };
}
