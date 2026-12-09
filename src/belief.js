export const SIGMA_M = 0.03; // measurement noise of a test hole (m)
const ELL = 10, VERT = 0.5;  // correlation length along a line (m); vertical error is half the lateral one
export const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

export function cholesky(A) {
  const n = A.length, L = A.map(() => new Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = A[i][j];
    for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    if (i === j) {
      if (s < -1e-9) throw new RangeError('Covariance matrix is not positive semidefinite');
      L[i][j] = Math.sqrt(Math.max(1e-15, s));
    } else {
      L[i][j] = s / L[j][j];
    }
  }
  return L;
}
// linear-interpolation weights of position x between the control points xs
export function weights(xs, x) {
  if (!Number.isFinite(x) || x < xs[0] || x > xs.at(-1)) return null;
  const h = xs.map(() => 0), t = x;
  let i = 0;
  while (i < xs.length - 2 && t > xs[i + 1]) i++;
  const f = (t - xs[i]) / (xs[i + 1] - xs[i]);
  h[i] = 1 - f; h[i + 1] = f;
  return h;
}
const cov = (xs, s) => xs.map((a) => xs.map((b) => s * s * Math.exp(-Math.abs(a - b) / ELL)));
export function makeBelief(xs, sigma) {
  if (!Array.isArray(xs) || xs.length < 2 || xs.some((v, i) => !Number.isFinite(v) || (i > 0 && v <= xs[i - 1])))
    throw new RangeError('Belief stations xs must be strictly increasing finite numbers');
  if (!Number.isFinite(sigma) || sigma <= 0) throw new RangeError('Belief sigma must be a positive finite number');
  return { xs, z: { m: xs.map(() => 0), P: cov(xs, sigma) }, y: { m: xs.map(() => 0), P: cov(xs, sigma * VERT) } };
}
// observeAxis replaces P on every update. Old factors expire with their matrix.
const factors = new WeakMap();
export function sampleAxis(ax, rand) {
  let L = factors.get(ax.P);
  if (!L) {
    L = cholesky(ax.P);
    factors.set(ax.P, L);
  }
  const g = ax.m.map(() => gauss(rand));
  return ax.m.map((m, i) => m + L[i].reduce((s, v, j) => s + v * g[j], 0));
}
// Bayesian update from one noisy reading of the offset at weights h
export function observeAxis(ax, h, obs) {
  const Ph = ax.P.map((row) => row.reduce((s, v, j) => s + v * h[j], 0));
  const S = h.reduce((s, v, i) => s + v * Ph[i], 0) + SIGMA_M ** 2;
  const innov = obs - h.reduce((s, v, i) => s + v * ax.m[i], 0);
  ax.m = ax.m.map((m, i) => m + (Ph[i] * innov) / S);
  const nextP = ax.P.map((row, i) => row.map((v, j) => v - (Ph[i] * Ph[j]) / S));
  for (let i = 0; i < nextP.length; i++) {
    for (let j = 0; j < i; j++) {
      const sym = 0.5 * (nextP[i][j] + nextP[j][i]);
      nextP[i][j] = nextP[j][i] = sym;
    }
    if (nextP[i][i] < 0) nextP[i][i] = 0;
  }
  ax.P = nextP;
}
export function queryBelief(line, x) {
  const h = weights(line.belief.xs, x);
  if (!h) return null;
  function marginal(axis) {
    const { m, P } = line.belief[axis];
    let recorded = 0, offset = 0, variance = 0;
    for (let i = 0; i < h.length; i++) {
      if (!h[i]) continue;
      recorded += h[i] * line.recorded[i][axis];
      offset += h[i] * m[i];
      for (let j = 0; j < h.length; j++) variance += h[i] * P[i][j] * h[j];
    }
    const clamped = Math.max(0, variance);
    return { recorded, estimated: recorded + offset, variance: clamped, sd: Math.sqrt(clamped) };
  }
  return { x, weights: h, z: marginal('z'), y: marginal('y'), covarianceYZ: 0 };
}
