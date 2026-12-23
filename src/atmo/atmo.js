// Atmosphere and presentation facade (B5 owns src/atmo/* and style.css).
// Sky, day/night lights and fog, water, third-person camera, procedural audio, HUD and journal.
import { createSky } from './sky.js';
import { createDayNight } from './daynight.js';
import { createWater } from './water.js';
import { createCameraRig } from './camera.js';
import { createAudio } from './audio.js';
import { createHud } from './hud.js';
import { createJournal } from './journal.js';

export function createAtmo(ctx) {
  const { scene, camera, renderer, social } = ctx;
  const dn = createDayNight(ctx);
  const sky = createSky(scene, renderer);
  const water = createWater(ctx, sky.uniforms);
  const cam = createCameraRig(ctx);
  const audio = createAudio(ctx);
  const hud = createHud(ctx);
  const journal = createJournal(ctx);

  const atmo = {
    sun: dn.sun, hemi: dn.hemi, lightLevel: 1,
    update(dt) {
      const p = social.player;
      const near = social.nearest(p.pos, 12);
      cam.update(dt, p, near);
      camera.updateMatrixWorld();
      const st = dn.update(dt, p.pos);
      atmo.lightLevel = st.lightLevel;
      sky.update(camera, st);
      water.update(dt, dn.sun, st.lightLevel);
      audio.update(dt, st);
      hud.update(dt, near);
      journal.update(dt);
    },
    resize(w, h) {},
    debug: {
      get state() { const s = dn.state; return { hours: s.hours, sunElev: s.elev, night: s.night, lightLevel: s.lightLevel,
        exposure: renderer.toneMappingExposure, light: dn.sun.intensity }; },
      get water() { return water.meshes.size; },
      get audioStarted() { return audio.started; },
      get closeUp() { return cam.closeUp; },
      get journalOpen() { return journal.open; },
    },
  };
  return atmo;
}
