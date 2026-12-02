// Placement centres and trench endpoints must lie on the modelled street slab.
export function onStreet(p) {
  return Number.isFinite(p?.x) && Number.isFinite(p?.z) && Math.abs(p.x) <= 30 && Math.abs(p.z) <= 8;
}

export function shiftedEndpoints(t, shift) {
  const dx = t.b.x - t.a.x, dz = t.b.z - t.a.z;
  const length = Math.hypot(dx, dz);
  const move = p => ({ x: p.x - shift * dz / length, z: p.z + shift * dx / length });
  return { a: move(t.a), b: move(t.b) };
}
