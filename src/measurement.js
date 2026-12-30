import { sampleAxis, queryBelief } from './belief.js';
import { trenchFrame, localPath, trenchClearance, offsetPath } from './geometry.js';
import { coverageAt } from './coverage.js';
import { mulberry32 } from './utilities.js';
import { describeUtilityDepth } from './labels.js';

const EPS = 1e-10;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function lerpPt(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

// Exact analytical closest points between two finite 3D line segments [a1, a2] and [b1, b2].
// Handles skew crossings, parallel lines, overlapping projections, and degenerate endpoints.
export function closestPointsBetweenSegments(a1, a2, b1, b2) {
  const d1 = sub(a2, a1);
  const d2 = sub(b2, b1);
  const r = sub(a1, b1);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  let s = 0;
  let t = 0;

  if (a <= EPS && e <= EPS) {
    return { pA: { ...a1 }, pB: { ...b1 }, s: 0, t: 0, distance: Math.hypot(r.x, r.y, r.z) };
  }
  if (a <= EPS) {
    t = clamp01(f / e);
  } else {
    const c = dot(d1, r);
    if (e <= EPS) {
      s = clamp01(-c / a);
    } else {
      const b = dot(d1, d2);
      const denom = a * e - b * b;
      if (Math.abs(denom) > EPS) {
        s = clamp01((b * f - c * e) / denom);
      } else {
        s = 0;
      }
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }
  const pA = lerpPt(a1, a2, s);
  const pB = lerpPt(b1, b2, t);
  const diff = sub(pB, pA);
  return { pA, pB, s, t, distance: Math.hypot(diff.x, diff.y, diff.z) };
}

export function closestPointsBetweenPolylines(pathA, pathB) {
  if (!pathA?.length || !pathB?.length) return null;
  if (pathA.length === 1 && pathB.length === 1) {
    const diff = sub(pathB[0], pathA[0]);
    return { pA: { ...pathA[0] }, pB: { ...pathB[0] }, segA: 0, segB: 0, s: 0, t: 0, distance: Math.hypot(diff.x, diff.y, diff.z) };
  }
  const segCountA = Math.max(1, pathA.length - 1);
  const segCountB = Math.max(1, pathB.length - 1);
  let best = null;
  for (let i = 0; i < segCountA; i++) {
    const a1 = pathA[i];
    const a2 = pathA[Math.min(i + 1, pathA.length - 1)];
    for (let j = 0; j < segCountB; j++) {
      const b1 = pathB[j];
      const b2 = pathB[Math.min(j + 1, pathB.length - 1)];
      const hit = closestPointsBetweenSegments(a1, a2, b1, b2);
      if (!best || hit.distance < best.distance) {
        best = { ...hit, segA: i, segB: j };
      }
    }
  }
  return best;
}

export function pointOnPolylineAtX(path, targetX) {
  if (!path?.length) return null;
  if (path.length === 1) return { ...path[0] };
  const clamped = Math.max(path[0].x, Math.min(path.at(-1).x, targetX));
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    if ((clamped >= a.x && clamped <= b.x) || i === path.length - 1) {
      const dx = b.x - a.x;
      const t = Math.abs(dx) < EPS ? 0.5 : clamp01((clamped - a.x) / dx);
      return lerpPt(a, b, t);
    }
  }
  return { ...path[0] };
}

export function estimatedPath(line) {
  return offsetPath(line.recorded, line.belief.z.m, line.belief.y.m);
}

function summarizePair(pA, pB, rA = 0, rB = 0) {
  const dx = pB.x - pA.x;
  const dy = pB.y - pA.y;
  const dz = pB.z - pA.z;
  const centerDistance = Math.hypot(dx, dy, dz);
  const signedSurfaceClearance = centerDistance - rA - rB;
  return {
    pA,
    pB,
    centerDistance,
    surfaceClearance: Math.max(0, signedSurfaceClearance),
    signedSurfaceClearance,
    overlap: signedSurfaceClearance < 0,
    horizontalSeparation: Math.hypot(dx, dz),
    dx: Math.abs(dx),
    dz: Math.abs(dz),
    verticalSeparation: Math.abs(dy),
    depthA: { center: -pA.y, crown: Math.max(0, -pA.y - rA), invert: -pA.y + rA },
    depthB: { center: -pB.y, crown: Math.max(0, -pB.y - rB), invert: -pB.y + rB },
  };
}

function summarizeSamples(values, threshold) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = sorted.reduce((s, v) => s + v, 0) / n;
  const variance = sorted.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
  const qIdx = (q) => sorted[Math.min(n - 1, Math.max(0, Math.floor(q * (n - 1))))];
  const violations = sorted.filter(v => v <= threshold).length;
  return {
    samples: n,
    mean,
    sd: Math.sqrt(variance),
    p5: qIdx(0.05),
    median: qIdx(0.5),
    p95: qIdx(0.95),
    min: sorted[0],
    max: sorted[n - 1],
    threshold,
    violations,
    violationProb: violations / n,
  };
}

function coverageStatusForPoints(coverage, points) {
  if (!coverage?.length) return [];
  return points.map(p => coverageAt(coverage, p));
}

export function measurePointToPoint(pA, pB) {
  if (!pA || !pB) return null;
  const pair = summarizePair(pA, pB, 0, 0);
  return {
    kind: 'point-to-point',
    pA: { ...pA },
    pB: { ...pB },
    distance3D: pair.centerDistance,
    horizontalSeparation: pair.horizontalSeparation,
    dx: pair.dx,
    dz: pair.dz,
    verticalSeparation: pair.verticalSeparation,
    depthA: -pA.y,
    depthB: -pB.y,
  };
}

export function measurePipeDepth(line, x = 0, coverage = [], revealed = false) {
  if (!line) return null;
  const est = estimatedPath(line);
  const p = pointOnPolylineAtX(est, x);
  const q = queryBelief(line, p.x);
  const depthInfo = describeUtilityDepth(line, q);
  const cov = coverageAt(coverage, p);
  const hasLocalRecord = cov !== 'none' && cov !== 'outside' && line.record.depthAvailable;
  const actPt = revealed ? pointOnPolylineAtX(line.truth, p.x) : null;
  return {
    kind: 'pipe-depth',
    id: line.id,
    type: line.type,
    quality: line.quality,
    radius: line.radius,
    point: p,
    estimatedDepth: { center: -p.y, crown: Math.max(0, -p.y - line.radius), invert: -p.y + line.radius },
    recordedDepth: hasLocalRecord ? -q.y.recorded : null,
    actualDepth: actPt ? -actPt.y : null,
    sdVertical: q.y.sd,
    sdLateral: q.z.sd,
    depthState: depthInfo.state,
    coverageStatus: cov,
    caution: !hasLocalRecord ? (line.record.depthAvailable ? 'Outside local records' : 'Depth not recorded in utility plan') : 'Estimated belief — not verified field measurement',
  };
}

export function measurePipeToPipe(lineA, lineB, {
  pointA = null,
  pointB = null,
  coverage = [],
  threshold = 0.25,
  samples = 200,
  seed = 101,
  revealed = false,
} = {}) {
  if (!lineA || !lineB || lineA.id === lineB.id) return null;
  const estA = estimatedPath(lineA);
  const estB = estimatedPath(lineB);
  const minHit = closestPointsBetweenPolylines(estA, estB);
  const minimum = summarizePair(minHit.pA, minHit.pB, lineA.radius, lineB.radius);

  let atPoints = null;
  if (pointA && pointB) {
    const selA = pointOnPolylineAtX(estA, pointA.x);
    const selB = pointOnPolylineAtX(estB, pointB.x);
    atPoints = summarizePair(selA, selB, lineA.radius, lineB.radius);
  }

  // Recorded nominal clearance ONLY when both utilities have recorded depths and local records at closest stations
  const covStatuses = coverageStatusForPoints(coverage, [minHit.pA, minHit.pB]);
  const missingDepthIds = [lineA, lineB].filter(l => !l.record.depthAvailable).map(l => l.id);
  const noRecord = covStatuses.some(s => s === 'none' || s === 'outside');
  let recorded = null;
  if (!missingDepthIds.length && !noRecord) {
    const recHit = closestPointsBetweenPolylines(lineA.recorded, lineB.recorded);
    recorded = summarizePair(recHit.pA, recHit.pB, lineA.radius, lineB.radius);
  }

  // Correlated Gaussian uncertainty propagation across full finite polylines
  const rand = mulberry32(seed);
  const sampledClearances = [];
  for (let s = 0; s < samples; s++) {
    const pA = offsetPath(lineA.recorded, sampleAxis(lineA.belief.z, rand), sampleAxis(lineA.belief.y, rand));
    const pB = offsetPath(lineB.recorded, sampleAxis(lineB.belief.z, rand), sampleAxis(lineB.belief.y, rand));
    const hit = closestPointsBetweenPolylines(pA, pB);
    sampledClearances.push(Math.max(0, hit.distance - lineA.radius - lineB.radius));
  }
  const uncertainty = summarizeSamples(sampledClearances, threshold);

  let actual = null;
  if (revealed && lineA.truth?.length && lineB.truth?.length) {
    const actHit = closestPointsBetweenPolylines(lineA.truth, lineB.truth);
    actual = summarizePair(actHit.pA, actHit.pB, lineA.radius, lineB.radius);
  }

  const cautions = ['Belief-based estimate (not verified field measurement)'];
  if (missingDepthIds.length) cautions.push(`Missing recorded depth: ${missingDepthIds.join(', ')}`);
  if (noRecord) cautions.push('Partial/missing local record coverage at crossing');

  return {
    kind: 'pipe-to-pipe',
    lineA: { id: lineA.id, type: lineA.type, quality: lineA.quality, radius: lineA.radius, depthAvailable: lineA.record.depthAvailable },
    lineB: { id: lineB.id, type: lineB.type, quality: lineB.quality, radius: lineB.radius, depthAvailable: lineB.record.depthAvailable },
    minimum,
    atPoints,
    recorded,
    uncertainty,
    actual,
    caution: cautions.join(' · '),
  };
}

function pipeToTrenchSingle(path, radius, frame) {
  const local = localPath(path, frame);
  const hit = trenchClearance(local, radius, frame);
  const a = local[hit.segment], b = local[hit.segment + 1];
  const lx = a.x + hit.t * (b.x - a.x);
  const ly = a.y + hit.t * (b.y - a.y);
  const lz = a.z + hit.t * (b.z - a.z);
  // Nearest point clamped inside the 3D trench box in local frame
  const bx = Math.max(0, Math.min(frame.L, lx));
  const by = Math.max(-frame.depth, Math.min(0, ly));
  const bz = Math.max(-frame.half, Math.min(frame.half, lz));
  const toWorld = (u, y, v) => ({
    x: frame.ax + u * frame.ux + v * frame.nx,
    y,
    z: frame.az + u * frame.uz + v * frame.nz,
  });
  const wPipe = toWorld(lx, ly, lz);
  const wTrench = toWorld(bx, by, bz);
  return summarizePair(wPipe, wTrench, radius, 0);
}

export function measurePipeToTrench(line, trench, {
  coverage = [],
  threshold = 0.25,
  samples = 200,
  seed = 101,
  revealed = false,
} = {}) {
  const frame = trenchFrame(trench);
  if (!line || !frame) return null;
  const est = estimatedPath(line);
  const minimum = pipeToTrenchSingle(est, line.radius, frame);

  const cov = coverageAt(coverage, minimum.pA);
  const noRecord = cov === 'none' || cov === 'outside';
  let recorded = null;
  if (line.record.depthAvailable && !noRecord) {
    recorded = pipeToTrenchSingle(line.recorded, line.radius, frame);
  }

  const rand = mulberry32(seed);
  const sampledClearances = [];
  for (let s = 0; s < samples; s++) {
    const p = offsetPath(line.recorded, sampleAxis(line.belief.z, rand), sampleAxis(line.belief.y, rand));
    const local = localPath(p, frame);
    sampledClearances.push(trenchClearance(local, line.radius, frame).clearance);
  }
  const uncertainty = summarizeSamples(sampledClearances, threshold);

  let actual = null;
  if (revealed && line.truth?.length) {
    actual = pipeToTrenchSingle(line.truth, line.radius, frame);
  }

  const cautions = ['Belief-based estimate (not verified field measurement)'];
  if (!line.record.depthAvailable) cautions.push(`Missing recorded depth: ${line.id}`);
  if (noRecord) cautions.push('No local record at trench witness');

  return {
    kind: 'pipe-to-trench',
    line: { id: line.id, type: line.type, quality: line.quality, radius: line.radius, depthAvailable: line.record.depthAvailable },
    minimum,
    recorded,
    uncertainty,
    actual,
    caution: cautions.join(' · '),
  };
}
