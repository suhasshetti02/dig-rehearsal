export const SIGMA_M = 0.03; // measurement noise of a test hole (m)
const ELL = 10, VERT = 0.5;  // correlation length along a line (m); vertical error is half the lateral one
export const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

export function cholesky(A) {
  const n = A.length, L = A.map(() => new Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = A[i][j] + (i === j ? 1e-9 : 0);
    for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
    L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
  }
  return L;
}
// linear-interpolation weights of position x between the control points xs
export function weights(xs, x) {
  const h = xs.map(() => 0), t = Math.min(Math.max(x, xs[0]), xs[xs.length - 1]);
  let i = 0;
  while (i < xs.length - 2 && t > xs[i + 1]) i++;
  const f = (t - xs[i]) / (xs[i + 1] - xs[i]);
  h[i] = 1 - f; h[i + 1] = f;
  return h;
}
const cov = (xs, s) => xs.map((a) => xs.map((b) => s * s * Math.exp(-Math.abs(a - b) / ELL)));
export function makeBelief(xs, sigma) {
  return { xs, z: { m: xs.map(() => 0), P: cov(xs, sigma) }, y: { m: xs.map(() => 0), P: cov(xs, sigma * VERT) } };
}
export function sampleAxis(ax, rand) {
  const L = cholesky(ax.P), g = ax.m.map(() => gauss(rand));
  return ax.m.map((m, i) => m + L[i].reduce((s, v, j) => s + v * g[j], 0));
}
// Bayesian update from one noisy reading of the offset at weights h
export function observeAxis(ax, h, obs) {
  const Ph = ax.P.map((row) => row.reduce((s, v, j) => s + v * h[j], 0));
  const S = h.reduce((s, v, i) => s + v * Ph[i], 0) + SIGMA_M ** 2;
  const innov = obs - h.reduce((s, v, i) => s + v * ax.m[i], 0);
  ax.m = ax.m.map((m, i) => m + (Ph[i] * innov) / S);
  ax.P = ax.P.map((row, i) => row.map((v, j) => v - (Ph[i] * Ph[j]) / S));
}