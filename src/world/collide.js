// Queries over the seeded layout (B2): collide (trunks, boulders, logs, sheds), spotsNear, raycastGround.
// All derive from layout.chunk(), so they work for unloaded chunks too.
import { CHUNK_SIZE, chunkOf } from './terrain.js';

export function createQueries(layout, heightAt, waterAt) {
  function chunksAround(x, z, r, fn) {
    const x0 = chunkOf(x - r), x1 = chunkOf(x + r), z0 = chunkOf(z - r), z1 = chunkOf(z + r);
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) fn(layout.chunk(cx, cz));
  }

  // push a circle (pos.x, pos.z, radius) out of a circle obstacle
  function pushCircle(pos, radius, ox, oz, or) {
    const dx = pos.x - ox, dz = pos.z - oz, d = Math.hypot(dx, dz), min = radius + or;
    if (d >= min) return false;
    if (d < 1e-6) { pos.x = ox + min; return true; }
    pos.x = ox + (dx / d) * min; pos.z = oz + (dz / d) * min;
    return true;
  }
  function pushSegment(pos, radius, ax, az, bx, bz, r) {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    let u = ((pos.x - ax) * dx + (pos.z - az) * dz) / l2; u = u < 0 ? 0 : u > 1 ? 1 : u;
    return pushCircle(pos, radius, ax + dx * u, az + dz * u, r);
  }
  // oriented box: half extents hx, hz, rotation rot about y (local x = (cos, -sin), local z = (sin, cos))
  function pushBox(pos, radius, cx, cz, hx, hz, rot) {
    const c = Math.cos(rot), s = Math.sin(rot), dx = pos.x - cx, dz = pos.z - cz;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const qx = Math.max(-hx, Math.min(hx, lx)), qz = Math.max(-hz, Math.min(hz, lz));
    let ex = lx - qx, ez = lz - qz, d = Math.hypot(ex, ez);
    if (d >= radius) return false;
    let nlx, nlz;
    if (d > 1e-6) { nlx = qx + (ex / d) * radius; nlz = qz + (ez / d) * radius; }
    else {   // centre inside: leave by the nearest face
      const px = hx - Math.abs(lx), pz = hz - Math.abs(lz);
      if (px < pz) { nlx = Math.sign(lx || 1) * (hx + radius); nlz = lz; } else { nlx = lx; nlz = Math.sign(lz || 1) * (hz + radius); }
    }
    pos.x = cx + nlx * c + nlz * s; pos.z = cz - nlx * s + nlz * c;
    return true;
  }

  function collide(pos, radius) {
    let moved = false;
    chunksAround(pos.x, pos.z, radius + 4, (L) => {
      for (const t of L.trees) if (Math.abs(t.x - pos.x) < radius + 1 && Math.abs(t.z - pos.z) < radius + 1) moved = pushCircle(pos, radius, t.x, t.z, t.trunkR) || moved;
      for (const b of L.boulders) if (Math.abs(b.x - pos.x) < radius + b.radius && Math.abs(b.z - pos.z) < radius + b.radius) moved = pushCircle(pos, radius, b.x, b.z, b.radius * 0.88) || moved;
      for (const l of L.logs) {
        const hx = Math.cos(l.rot) * l.len / 2, hz = -Math.sin(l.rot) * l.len / 2;
        if (Math.abs(l.x - pos.x) < radius + l.len && Math.abs(l.z - pos.z) < radius + l.len) moved = pushSegment(pos, radius, l.x - hx, l.z - hz, l.x + hx, l.z + hz, l.radius) || moved;
      }
      for (const s of L.sheds) if (Math.abs(s.x - pos.x) < 5 && Math.abs(s.z - pos.z) < 5) moved = pushBox(pos, radius, s.x, s.z, 1.55, 1.25, s.rot) || moved;
    });
    return moved;
  }

  function spotsNear(x, z, r, kind = null) {
    const out = [];
    chunksAround(x, z, r, (L) => {
      for (const s of L.spots) {
        if (kind && s.kind !== kind) continue;
        if ((s.x - x) ** 2 + (s.z - z) ** 2 > r * r) continue;
        let y = heightAt(s.x, s.z);
        if (s.kind === 'boulder' || (s.kind === 'sunny' && s.top)) y += s.top;
        else if (s.kind === 'log') y += s.top;
        out.push({ kind: s.kind, x: s.x, y, z: s.z, radius: s.radius });
      }
    });
    out.sort((a, b) => ((a.x - x) ** 2 + (a.z - z) ** 2) - ((b.x - x) ** 2 + (b.z - z) ** 2));
    return out;
  }

  // march then bisect against the heightfield
  function raycastGround(origin, dir, maxDist) {
    const len = Math.hypot(dir.x, dir.y, dir.z) || 1, dx = dir.x / len, dy = dir.y / len, dz = dir.z / len;
    const above = (t) => origin.y + dy * t - heightAt(origin.x + dx * t, origin.z + dz * t);
    if (above(0) <= 0) return { point: { x: origin.x, y: heightAt(origin.x, origin.z), z: origin.z }, distance: 0 };
    const step = 0.4;
    let prev = 0;
    for (let t = step; t <= maxDist + 1e-9; t += step) {
      if (above(Math.min(t, maxDist)) <= 0) {
        let a = prev, b = Math.min(t, maxDist);
        for (let k = 0; k < 12; k++) { const m = (a + b) / 2; if (above(m) > 0) a = m; else b = m; }
        const point = { x: origin.x + dx * b, y: origin.y + dy * b, z: origin.z + dz * b };
        return { point, distance: b };
      }
      prev = t;
    }
    return null;
  }
  return { collide, spotsNear, raycastGround };
}
