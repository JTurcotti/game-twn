// Water regions (B2): pond discs and stream ribbons as flat world-space geometry at the water level, emitted
// as water:add / water:remove when their chunk loads or unloads. B5 shades them. With ?worldwater a plain
// preview material is drawn here too (debug only, for world screenshots without atmo).
import * as THREE from 'three';

export function createWater(ctx, terrain) {
  const live = new Map();   // id -> { geometry, preview }
  const preview = ctx.params && ctx.params.has && ctx.params.has('worldwater')
    ? new THREE.MeshStandardMaterial({ color: 0x3a6a78, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.85 }) : null;

  function pondGeometry(p, level) {
    const seg = 48, R = p.R + 0.6, pos = [p.x, level, p.z], uv = [0.5, 0.5], idx = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      pos.push(p.x + Math.cos(a) * R, level, p.z + Math.sin(a) * R); uv.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
      if (i > 0) idx.push(0, i + 1, i);
    }
    return finish(pos, uv, idx);
  }

  // ribbon along the polyline; uv.x = metres along the stream (flow direction), uv.y = 0..1 across
  function streamGeometry(s, level) {
    const p = s.pts, n = p.length / 2, pos = [], uv = [], idx = [];
    let along = 0;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let tx = p[b * 2] - p[a * 2], tz = p[b * 2 + 1] - p[a * 2 + 1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      if (i > 0) along += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]);
      const w = terrain.streamHalfWidth(s, i / (n - 1)) + 0.5;
      pos.push(p[i * 2] - tz * w, level, p[i * 2 + 1] + tx * w, p[i * 2] + tz * w, level, p[i * 2 + 1] - tx * w);
      uv.push(along, 0, along, 1);
      if (i > 0) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    return finish(pos, uv, idx);
  }

  function finish(pos, uv, idx) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const nor = new Float32Array(pos.length); for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(idx);
    // make every triangle face up (+y) regardless of how it was wound (ny below is minus the normal's y)
    const ix = g.index.array, P = g.attributes.position.array;
    for (let t = 0; t < ix.length; t += 3) {
      const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
      const ny = (P[c + 2] - P[a + 2]) * (P[b] - P[a]) - (P[c] - P[a]) * (P[b + 2] - P[a + 2]);
      if (ny > 0) { const tmp = ix[t + 1]; ix[t + 1] = ix[t + 2]; ix[t + 2] = tmp; }
    }
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }

  function add(id, kind, level, geometry) {
    const bounds = geometry.boundingBox.clone();
    bounds.min.y = level - 2; bounds.max.y = level + 0.01;
    let mesh = null;
    if (preview) { mesh = new THREE.Mesh(geometry, preview); mesh.renderOrder = 1; ctx.scene.add(mesh); }
    live.set(id, { geometry, mesh });
    ctx.bus.emit('water:add', { id, kind, level, geometry, bounds });
  }

  function chunkLoaded(cx, cz) {
    const f = terrain.feature(cx, cz);
    if (!f) return;
    add(`pond:${cx},${cz}`, 'pond', f.level, pondGeometry(f.pond, f.level));
    if (f.stream) add(`stream:${cx},${cz}`, 'stream', f.level, streamGeometry(f.stream, f.level));
  }
  function chunkUnloaded(cx, cz) {
    for (const id of [`pond:${cx},${cz}`, `stream:${cx},${cz}`]) {
      const w = live.get(id);
      if (!w) continue;
      ctx.bus.emit('water:remove', { id });
      if (w.mesh) ctx.scene.remove(w.mesh);
      w.geometry.dispose();
      live.delete(id);
    }
  }
  // regions currently live (for late subscribers, e.g. B5 created after the first world.update)
  function regions() { return [...live.keys()]; }
  return { chunkLoaded, chunkUnloaded, regions, live };
}
