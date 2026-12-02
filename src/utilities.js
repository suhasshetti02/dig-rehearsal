import { createCoverage } from './coverage.js';
import { offsetPath } from './geometry.js';
import { makeBelief, sampleAxis } from './belief.js';

export function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const QUALITY = {
  D: { sigma: 0.8, label: 'D: records only' },
  C: { sigma: 0.5, label: 'C: surface features' },
  B: { sigma: 0.25, label: 'B: geophysics' },
  A: { sigma: 0.03, label: 'A: exposed by test hole' },
};
export const TYPES = {
  water: { name: 'Water', color: 0x2b7de9, depth: 1.2, radius: 0.12 },
  sewer: { name: 'Sewer', color: 0x3aa55d, depth: 2.0, radius: 0.2 },
  fibre: { name: 'Fibre', color: 0xf08c2b, depth: 0.6, radius: 0.05 },
  power: { name: 'Power', color: 0xd64545, depth: 0.9, radius: 0.08 },
};

export function generateUtilities(seed = 1) {
  const r = mulberry32(seed);
  const specs = [['water', 2.5, 'C'], ['sewer', -2.5, 'D'], ['fibre', 3.2, 'B'], ['power', -3.2, 'D'], ['fibre', -1.0, 'C']];
  const xs = Array.from({ length: 9 }, (_, i) => -28 + i * 7);
  const lines = specs.map(([type, z0, q], n) => {
    const t = TYPES[type], sigma = QUALITY[q].sigma;
    const recorded = xs.map((x, i) => ({ x, y: -t.depth, z: z0 + Math.sin(i * 0.7 + r() * 6) * 0.4 }));
    const belief = makeBelief(xs, sigma);
    const dz = sampleAxis(belief.z, r), dy = sampleAxis(belief.y, r); // hidden truth from the same prior
    const truth = offsetPath(recorded, dz, dy);
    // The numeric path also supplies nominal model depths where the source record is incomplete.
    const record = { synthetic: true, depthAvailable: n !== 4 };
    return { record, id: `${type}-${n}`, type, name: t.name, quality: q, sigma, radius: t.radius, color: t.color, recorded, truth, belief };
  });
  return { lines, coverage: createCoverage(seed) };
}