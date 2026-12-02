import { onStreet } from './scenario.js';

export const coverageLabels = {
  documented: 'Documented coverage', partial: 'Partial records',
  none: 'No local records', outside: 'Outside record coverage',
};

// Full-width bands on the street slab. Boundaries belong to the limited-coverage band.
export function createCoverage(seed) {
  const offset = (seed >>> 0) % 5;
  return [
    { status: 'partial', minX: -18 + offset, maxX: -12 + offset, color: 0xffbf45 },
    { status: 'none', minX: 5 + offset, maxX: 13 + offset, color: 0x9663ba },
  ];
}

export function coverageAt(bands, point) {
  if (!onStreet(point)) return 'outside';
  return bands.find(b => b.minX <= point.x && point.x <= b.maxX)?.status ?? 'documented';
}

export function footprintCoverage(bands, { a, b, width }) {
  const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
  const halfX = Math.abs(dz) * width / (2 * length);
  const halfZ = Math.abs(dx) * width / (2 * length);
  const lo = Math.min(a.x, b.x) - halfX, hi = Math.max(a.x, b.x) + halfX;
  const touched = bands.filter(r => lo <= r.maxX && hi >= r.minX).map(r => r.status);
  if (lo < -30 || hi > 30 || Math.max(Math.abs(a.z), Math.abs(b.z)) + halfZ > 8)
    touched.push('outside');
  return touched.length ? touched : ['documented'];
}
