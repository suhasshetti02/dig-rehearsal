import { shiftedEndpoints, onStreet } from './scenario.js';
import { trenchFrame, localPath, trenchContact, offsetPath, holeStation, HOLE_RADIUS } from './geometry.js';
import { sampleAxis, gauss, weights, observeAxis, SIGMA_M } from './belief.js';
import { mulberry32 } from './utilities.js';

export const CONSEQUENCE = { water: 6, sewer: 4, fibre: 3, power: 9 }; // illustrative "people affected" weights
const SHIFTS = [-2, -1, 0, 1, 2];                                      // candidate plans: move the trench sideways (m)
const SHIFT_COST = 0.05, OUTER = 100, INNER = 20;

const dot = (h, v) => h.reduce((s, w, i) => s + w * v[i], 0);

function prep(lines) {
  return lines.map(l => ({ l, w: CONSEQUENCE[l.type] ?? 1, radius: l.radius, rec: l.recorded, xs: l.belief.xs }));

}
const modelOf = (pls) => pls.map((pl) => { const b = pl.l.belief;
  return { rec: pl.rec, z: { ...b.z }, y: { ...b.y } }; });
const drawAll = (model, rand) => model.map(m => {
  const dz = sampleAxis(m.z, rand), dy = sampleAxis(m.y, rand);
  return { dz, dy, path: offsetPath(m.rec, dz, dy) };
});

function frames(t) {
  return SHIFTS.filter(shift => {
    const { a, b } = shiftedEndpoints(t, shift);
    return onStreet(a) && onStreet(b);
  }).map(shift => trenchFrame(t, shift));
}
function hits(pl, d, f) {
  return trenchContact(localPath(d.path, f), pl.radius, f);
}
function addLosses(pls, draws, fr, acc) {
  fr.forEach((f, p) => {
    let loss = SHIFT_COST * Math.abs(f.s);
    pls.forEach((pl, i) => { if (hits(pl, draws[i], f)) loss += pl.w; });
    acc[p] += loss;
  });
}
// Index of the plan with the lowest expected loss under a belief model.
function pickPlan(pls, model, fr, seed) {
  const r = mulberry32(seed), acc = new Float64Array(fr.length);
  for (let q = 0; q < INNER; q++) addLosses(pls, drawAll(model, r), fr, acc);
  return acc.indexOf(Math.min(...acc));
}
// Loss of a plan if the layout were exactly `truth`.
function realised(pls, truth, f) {
  let loss = SHIFT_COST * Math.abs(f.s);
  pls.forEach((pl, i) => { if (hits(pl, truth[i], f)) loss += pl.w; });
  return loss;
}

// Best sideways shift of the trench under the CURRENT belief.
export function bestPlan({ lines, trench, n = 300 }) {
  if (!trenchFrame(trench) || !onStreet(trench.a) || !onStreet(trench.b)) throw new RangeError("Invalid trench geometry");
  const pls = prep(lines), fr = frames(trench), model = modelOf(pls), rand = mulberry32(5);
  const acc = new Float64Array(fr.length);
  for (let q = 0; q < n; q++) addLosses(pls, drawAll(model, rand), fr, acc);
  const mean = Array.from(acc, (v) => v / n), p = mean.indexOf(Math.min(...mean));
  return { shift: fr[p].s, loss: mean[p], currentLoss: mean[fr.findIndex(f => f.s === 0)] };
}

// Value of a test hole = average reduction in REAL loss when you dig it, update your belief and replan,
// compared with sticking to the best plan you have now. Scenarios are drawn from the current belief.
export async function computeVoI({ lines, trench, holeCost = 0.1, radius = HOLE_RADIUS, seed = 11, onProgress, signal, canDig = onStreet }) {
  if (!trenchFrame(trench) || !onStreet(trench.a) || !onStreet(trench.b)) throw new RangeError("Invalid trench geometry");
  const pls = prep(lines), fr = frames(trench), prior = modelOf(pls), best = bestPlan({ lines, trench });
  const p0 = fr.findIndex(f => f.s === best.shift);
  const g = fr[0], nT = Math.min(7, Math.max(3, Math.round(g.L / 3) + 1)), cands = [];
  for (let i = 0; i < nT; i++) for (const off of [-3, -1.5, 0, 1.5, 3]) {
    const t = (g.L * i) / (nT - 1);
    cands.push({ x: trench.a.x + g.ux * t + g.nx * off, z: trench.a.z + g.uz * t + g.nz * off });
  }
  const list = cands.filter(canDig), results = [];
  for (let k = 0; k < list.length; k++) {
    signal?.throwIfAborted();
    const c = list[k], ro = mulberry32(seed); // same scenarios for every candidate hole
    let sum = 0;
    for (let o = 0; o < OUTER; o++) {
      const truth = drawAll(prior, ro);
      let found = false;
      const post = prior.map((m, i) => {
        const pl = pls[i];
        const nz = gauss(ro) * SIGMA_M, ny = gauss(ro) * SIGMA_M; // always drawn, keeps streams aligned
        const station = holeStation(truth[i].path, pl.radius, c, radius);
        if (station === null) return m;
        const hh = weights(pl.xs, station);
        found = true;
        const az = { ...m.z }, ay = { ...m.y };
        observeAxis(az, hh, dot(hh, truth[i].dz) + nz);
        observeAxis(ay, hh, dot(hh, truth[i].dy) + ny);
        return { rec: pl.rec, z: az, y: ay };
      });
      if (!found) continue;                                       // nothing learned, plan unchanged
      const p1 = pickPlan(pls, post, fr, 100 + o);
      if (p1 !== p0) sum += realised(pls, truth, fr[p0]) - realised(pls, truth, fr[p1]);
    }
    const voi = sum / OUTER;
    results.push({ x: c.x, z: c.z, voi, net: voi - holeCost });
    onProgress?.(k + 1, list.length);
    await new Promise((r) => setTimeout(r)); // let the page redraw between candidates
  }
  results.sort((a, b) => b.net - a.net);
  return { results, bestShift: best.shift, bestLoss: best.loss, currentLoss: best.currentLoss };
}