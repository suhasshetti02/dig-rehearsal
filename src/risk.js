import { sampleAxis } from './belief.js';
import { trenchFrame, localPath, trenchContact, offsetPath } from './geometry.js';
export function prepareLines(lines) {
  return lines.map((l) => {
    return { id: l.id, radius: l.radius, rec: l.recorded, bz: l.belief.z, by: l.belief.y };
  });
}

export function estimateRisk(prepared, trench, samples, rand, segments = 20) {
  const frame = trenchFrame(trench);
  if (!frame) return null;
  const L = frame.L;
  const segHits = new Float32Array(segments), lineHits = new Float32Array(prepared.length), flags = new Uint8Array(segments);
  let anyHits = 0;
  for (let s = 0; s < samples; s++) {
    flags.fill(0);
    let hit = false;
    prepared.forEach((l, li) => {
      const dz = sampleAxis(l.bz, rand), dy = sampleAxis(l.by, rand); // one possible truth for this line
      const path = localPath(offsetPath(l.rec, dz, dy), frame);
      if (!trenchContact(path, l.radius, frame)) return;
      lineHits[li]++;
      hit = true;
      for (let k = 0; k < segments; k++) {
        if (!flags[k] && trenchContact(path, l.radius, frame, L*k/segments, L*(k+1)/segments)) flags[k] = 1;
      }
    });
    if (hit) anyHits++;
    for (let k = 0; k < segments; k++) segHits[k] += flags[k];
  }
  return {
    overall: anyHits / samples,
    segments: Array.from(segHits, (v) => v / samples),
    perLine: prepared.map((l, i) => ({ id: l.id, p: lineHits[i] / samples, hits: lineHits[i] })),
    anyHits,
    samples,
    length: L,
  };
}