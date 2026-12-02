// World metres, y up. Utilities are finite polylines swept by a closed ball.
const EPS = 1e-9;
export const HOLE_DEPTH = 3;
export const HOLE_RADIUS = 1.5;
export function trenchFrame({ a, b, width, depth }, shift = 0) {
  if (![a?.x, a?.z, b?.x, b?.z, width, depth].every(Number.isFinite)) return null;
  const L = Math.hypot(b.x - a.x, b.z - a.z);
  if (L < 0.1 || width <= 0 || depth <= 0) return null;
  const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L;
  return { ax: a.x - shift * uz, az: a.z + shift * ux, ux, uz, nx: -uz, nz: ux,
    L, half: width / 2, depth, s: shift };
}
export const offsetPath = (record, dz, dy) => record.map((p, i) =>
  ({ x: p.x, y: p.y + dy[i], z: p.z + dz[i] }));

const outside = (v, lo, hi) => v - Math.max(lo, Math.min(hi, v));

// Squared distance to a closed convex solid is convex along a segment.
// Its derivative is twice the dot product of direction and projection residual.
function closest(a, b, residual) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  let lo = 0, hi = 1, t = 0;
  for (let i = 0; i < 52; i++) {
    const r = residual(a.x + t * dx, a.y + t * dy, a.z + t * dz);
    const slope = r.x * dx + r.y * dy + r.z * dz;
    if (!slope || (t === 0 && slope > 0) || (t === 1 && slope < 0) || i === 51)
      return { t, distance: Math.hypot(r.x, r.y, r.z) };
    if (slope > 0) hi = t; else lo = t;
    t = i === 0 ? 1 : (lo + hi) / 2;
  }
}
export function localPath(path, f) {
  return path.map(p => {
    const x = p.x - f.ax, z = p.z - f.az;
    return { x: x * f.ux + z * f.uz, y: p.y, z: x * f.nx + z * f.nz };
  });
}
function separated(a, b, lo, hi, r) {
  return Math.max(a,b) < lo-r || Math.min(a,b) > hi+r;
}
function closestToTrench(a,b,f,start,end) {
  return closest(a,b,(x,y,z) => ({ x: outside(x,start,end), y: outside(y,-f.depth,0),
      z: outside(z,-f.half,f.half) }));
}

// Minimum surface clearance and its witness on the finite utility centreline.
export function trenchClearance(path, radius, f, start = 0, end = f.L) {
  let best = null;
  for (let i = 1; i < path.length; i++) {
    const hit = closestToTrench(path[i-1], path[i], f, start, end);
    if (!best || hit.distance < best.distance) best = { ...hit, segment: i-1 };
  }
  return { ...best, clearance: Math.max(0, best.distance-radius) };
}
// Accepts a path in trench coordinates. Subintervals use the same contact rule.
export function trenchContact(path, radius, f, start = 0, end = f.L) {
  const r = radius + EPS;
  for (let i = 1; i < path.length; i++) {
    const a = path[i-1], b = path[i];
    if (separated(a.x,b.x,start,end,r) || separated(a.y,b.y,-f.depth,0,r) ||
        separated(a.z,b.z,-f.half,f.half,r)) continue;
    if (closestToTrench(a,b,f,start,end).distance <= r) return true;
  }
  return false;
}
export function holeStation(path, pipeRadius, center, radius = HOLE_RADIUS, depth = HOLE_DEPTH) {
  if (!(radius > 0 && depth > 0)) return null;
  for (let i = 1; i < path.length; i++) {
    const a = path[i-1], b = path[i];
    const r = pipeRadius + EPS;
    if (separated(a.x,b.x,center.x-radius,center.x+radius,r) ||
        separated(a.z,b.z,center.z-radius,center.z+radius,r) || separated(a.y,b.y,-depth,0,r)) continue;
    const hit = closest(a,b,(x,y,z) => {
      const dx = x-center.x, dz = z-center.z, d = Math.hypot(dx,dz);
      const scale = d > radius ? 1-radius/d : 0;
      return { x: dx*scale, y: outside(y,-depth,0), z: dz*scale };
    });
    if (hit.distance <= r) return a.x + hit.t*(b.x-a.x);
  }
  return null;
}
