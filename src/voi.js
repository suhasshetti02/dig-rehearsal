import { cholesky, gauss, weights, observeAxis, SIGMA_M } from './belief.js';
import { mulberry32 } from './utilities.js';

export const CONSEQUENCE = { water: 6, sewer: 4, fibre: 3, power: 9 }; // illustrative "people affected" weights
const SHIFTS = [-2, -1, 0, 1, 2];                                      // candidate plans: move the trench sideways (m)
const SHIFT_COST = 0.05, STEP = 0.5, OUTER = 100, INNER = 20;

const draw = (L, m, rand) => { const g = m.map(() => gauss(rand)); return m.map((mi, i) => mi + L[i].reduce((s, v, j) => s + v * g[j], 0)); };
const cl = (ax) => ({ m: ax.m.slice(), P: ax.P.map((r) => r.slice()) });
const dot = (h, v) => h.reduce((s, w, i) => s + w * v[i], 0);

function prep(lines) {
  return lines.map((l) => {
    const xs = l.belief.xs, step = xs[1] - xs[0], n = Math.round((xs[xs.length - 1] - xs[0]) / STEP) + 1;
    const dense = Array.from({ length: n }, (_, k) => {
      const x = xs[0] + k * STEP, i = Math.min(xs.length - 2, Math.floor((x - xs[0]) / step));
      return { x, i, f: (x - xs[i]) / step };
    });
    return { l, w: CONSEQUENCE[l.type] ?? 1, radius: l.radius, rec: l.recorded, xs, dense };
  });
}
const modelOf = (pls) => pls.map((pl) => { const b = pl.l.belief;
  return { mz: b.z.m, my: b.y.m, Lz: cholesky(b.z.P), Ly: cholesky(b.y.P) }; });
const drawAll = (model, rand) => model.map((m) => ({ dz: draw(m.Lz, m.mz, rand), dy: draw(m.Ly, m.my, rand) }));

function frames(t) {
  const L = Math.hypot(t.b.x - t.a.x, t.b.z - t.a.z), ux = (t.b.x - t.a.x) / L, uz = (t.b.z - t.a.z) / L, nx = -uz, nz = ux;
  return SHIFTS.map((s) => {
    const ax = t.a.x + s * nx, az = t.a.z + s * nz, bx = t.b.x + s * nx;
    return { s, ax, az, ux, uz, nx, nz, L, half: t.width / 2, depth: t.depth,
      minx: Math.min(ax, bx) - t.width, maxx: Math.max(ax, bx) + t.width };
  });
}
function hits(pl, d, f) {
  const k0 = Math.max(0, Math.ceil((f.minx - pl.radius - pl.xs[0]) / STEP));
  const k1 = Math.min(pl.dense.length - 1, Math.floor((f.maxx + pl.radius - pl.xs[0]) / STEP));
  for (let k = k0; k <= k1; k++) {
    const p = pl.dense[k], A = pl.rec[p.i], B = pl.rec[p.i + 1];
    const z = A.z + d.dz[p.i] + p.f * (B.z + d.dz[p.i + 1] - A.z - d.dz[p.i]);
    const y = A.y + d.dy[p.i] + p.f * (B.y + d.dy[p.i + 1] - A.y - d.dy[p.i]);
    const px = p.x - f.ax, pz = z - f.az, t = px * f.ux + pz * f.uz;
    if (t < -pl.radius || t > f.L + pl.radius) continue;
    if (Math.abs(px * f.nx + pz * f.nz) > f.half + pl.radius) continue;
    if (y + pl.radius < -f.depth) continue;
    return true;
  }
  return false;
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
  const pls = prep(lines), fr = frames(trench), model = modelOf(pls), rand = mulberry32(5);
  const acc = new Float64Array(fr.length);
  for (let q = 0; q < n; q++) addLosses(pls, drawAll(model, rand), fr, acc);
  const mean = Array.from(acc, (v) => v / n), p = mean.indexOf(Math.min(...mean));
  return { shift: fr[p].s, loss: mean[p], currentLoss: mean[SHIFTS.indexOf(0)] };
}

// Value of a test hole = average reduction in REAL loss when you dig it, update your belief and replan,
// compared with sticking to the best plan you have now. Scenarios are drawn from the current belief.
export async function computeVoI({ lines, trench, holeCost = 0.1, radius = 1.5, seed = 11, onProgress }) {
  const pls = prep(lines), fr = frames(trench), prior = modelOf(pls), best = bestPlan({ lines, trench });
  const p0 = SHIFTS.indexOf(best.shift);
  const g = fr[0], nT = Math.min(7, Math.max(3, Math.round(g.L / 3) + 1)), cands = [];
  for (let i = 0; i < nT; i++) for (const off of [-3, -1.5, 0, 1.5, 3]) {
    const t = (g.L * i) / (nT - 1);
    cands.push({ x: trench.a.x + g.ux * t + g.nx * off, z: trench.a.z + g.uz * t + g.nz * off });
  }
  const plausible = (c) => pls.some((pl) => { // skip spots no line could possibly be under
    const hh = weights(pl.xs, c.x), b = pl.l.belief;
    const mu = dot(hh, pl.rec.map((p, j) => p.z + b.z.m[j]));
    const v = dot(hh, b.z.P.map((row) => dot(hh, row)));
    return Math.abs(mu - c.z) <= radius + 3 * Math.sqrt(Math.max(v, 0));
  });
  const list = cands.filter(plausible), results = [];
  for (let k = 0; k < list.length; k++) {
    const c = list[k], ro = mulberry32(seed); // same scenarios for every candidate hole
    let sum = 0;
    for (let o = 0; o < OUTER; o++) {
      const truth = drawAll(prior, ro);
      let found = false;
      const post = prior.map((m, i) => {
        const pl = pls[i], b = pl.l.belief, hh = weights(pl.xs, c.x);
        const nz = gauss(ro) * SIGMA_M, ny = gauss(ro) * SIGMA_M; // always drawn, keeps streams aligned
        const tz = dot(hh, pl.rec.map((p, j) => p.z + truth[i].dz[j]));
        if (Math.abs(tz - c.z) > radius) return m;                // pipe not inside the hole
        found = true;
        const az = cl(b.z), ay = cl(b.y);
        observeAxis(az, hh, dot(hh, truth[i].dz) + nz);
        observeAxis(ay, hh, dot(hh, truth[i].dy) + ny);
        return { mz: az.m, my: ay.m, Lz: cholesky(az.P), Ly: cholesky(ay.P) };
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