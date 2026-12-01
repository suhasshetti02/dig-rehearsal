import { cholesky, gauss } from './belief.js';
const STEP = 0.25;
const draw = (L, m, rand) => { const g = m.map(() => gauss(rand)); return m.map((mi, i) => mi + L[i].reduce((s, v, j) => s + v * g[j], 0)); };

export function prepareLines(lines) {
  return lines.map((l) => {
    const xs = l.belief.xs, step = xs[1] - xs[0], n = Math.round((xs[xs.length - 1] - xs[0]) / STEP) + 1;
    const dense = Array.from({ length: n }, (_, k) => {
      const x = xs[0] + k * STEP, i = Math.min(xs.length - 2, Math.floor((x - xs[0]) / step));
      return { x, i, f: (x - xs[i]) / step };
    });
    return { id: l.id, radius: l.radius, rec: l.recorded, dense, bz: l.belief.z, by: l.belief.y,
      Lz: cholesky(l.belief.z.P), Ly: cholesky(l.belief.y.P) };
  });
}

export function estimateRisk(prepared, trench, samples, rand, segments = 20) {
  const { a, b, width, depth } = trench;
  const L = Math.hypot(b.x - a.x, b.z - a.z);
  if (L < 0.1) return null;
  const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L, nx = -uz, nz = ux, half = width / 2;
  const segHits = new Float32Array(segments), lineHits = new Float32Array(prepared.length), flags = new Uint8Array(segments);
  let anyHits = 0;
  for (let s = 0; s < samples; s++) {
    flags.fill(0);
    let hit = false;
    prepared.forEach((l, li) => {
      const dz = draw(l.Lz, l.bz.m, rand), dy = draw(l.Ly, l.by.m, rand); // one possible truth for this line
      let lineHit = false;
      for (const d of l.dense) {
        const A = l.rec[d.i], B = l.rec[d.i + 1];
        const z = A.z + dz[d.i] + d.f * (B.z + dz[d.i + 1] - A.z - dz[d.i]);
        const y = A.y + dy[d.i] + d.f * (B.y + dy[d.i + 1] - A.y - dy[d.i]);
        const px = d.x - a.x, pz = z - a.z, t = px * ux + pz * uz;
        if (t < -l.radius || t > L + l.radius) continue;
        if (Math.abs(px * nx + pz * nz) > half + l.radius) continue;
        if (y + l.radius < -depth) continue;
        lineHit = true;
        flags[Math.min(segments - 1, Math.max(0, Math.floor((t / L) * segments)))] = 1;
      }
      if (lineHit) { lineHits[li]++; hit = true; }
    });
    if (hit) anyHits++;
    for (let k = 0; k < segments; k++) segHits[k] += flags[k];
  }
  return {
    overall: anyHits / samples,
    segments: Array.from(segHits, (v) => v / samples),
    perLine: prepared.map((l, i) => ({ id: l.id, p: lineHits[i] / samples })),
    length: L,
  };
}