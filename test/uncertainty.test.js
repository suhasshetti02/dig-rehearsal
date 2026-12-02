import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { queryBelief, weights, observeAxis, sampleAxis } from '../src/belief.js';
import { generateUtilities, mulberry32 } from '../src/utilities.js';
import { buildUtilityMeshes } from '../src/uncertainty.js';
import { createLens } from '../src/lens.js';

const water = () => generateUtilities(1).lines[0];
function near(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`);
}
test('station and midpoint marginals include exponential covariance and independent axes', () => {
  const line = water();
  const end = queryBelief(line, -28), mid = queryBelief(line, -24.5);
  near(end.z.variance, 0.25);
  near(end.y.variance, 0.0625);
  near(end.z.estimated, line.recorded[0].z);
  near(mid.z.variance, 0.125 * (1 + Math.exp(-0.7)));
  near(mid.y.variance, mid.z.variance / 4);
  near(mid.covarianceYZ, 0);
  assert.deepEqual(mid.weights.slice(0, 3), [0.5, 0.5, 0]);
  for (const x of [-29, 29, NaN]) assert.equal(queryBelief(line, x), null);
});
test('positive reading contracts covariance and moves the mean with distance', () => {
  const l = water();
  const h = weights(l.belief.xs, -28);
  const before = queryBelief(l, -28);
  // Populate the factor cache before observing and reuse identical Gaussian draws afterwards.
  const priorDraw = sampleAxis(l.belief.z, mulberry32(8))[0];
  observeAxis(l.belief.z, h, 0.4);
  for (const x of [-28,-21,28]) {
    const q = queryBelief(l,x), cov = 0.25 * Math.exp(-Math.abs(x+28)/10);
    near(q.z.estimated-q.z.recorded, 0.4*cov/0.2509);
    near(q.z.variance, 0.25-cov*cov/0.2509);
    near(q.y.variance, before.y.variance);
  }
  const post = queryBelief(l,-28);
  near(sampleAxis(l.belief.z,mulberry32(8))[0],post.z.estimated-post.z.recorded+priorDraw*post.z.sd/0.5);
  near(post.z.recorded,before.z.recorded);
  assert.equal(l.quality,'C');
});
test('seeded hidden truth reproduces and retains Gaussian depth tails and correlation', () => {
  assert.deepEqual(generateUtilities(44), generateUtilities(44));
  let tail = false, variance = 0, covariance = 0;
  for (let seed = 0; seed < 2000; seed++) {
    const l = generateUtilities(seed).lines[3];
    const a = l.truth[0].y-l.recorded[0].y, b = l.truth[1].y-l.recorded[1].y;
    variance += a*a;
    covariance += a*b;
    tail ||= l.truth[0].y > 0;
  }
  assert.ok(tail);
  near(variance/2000,0.16,0.015);
  near(covariance/2000,0.16*Math.exp(-0.7),0.012);
});
test('shell vertices and lens readout follow both posterior marginals', (t) => {
  const l = water(), meshes = buildUtilityMeshes([l]);
  const original = meshes.shells[0].geometry;
  meshes.refresh();
  assert.equal(meshes.shells[0].geometry, original);
  const h = weights(l.belief.xs,-24.5);
  observeAxis(l.belief.z,h,0.35);
  observeAxis(l.belief.y,h,-0.12);
  meshes.refresh();
  const q = queryBelief(l,-24.5), vertices = meshes.shells[0].geometry.attributes.position;
  const first = 5 * 12; // first midpoint is ring 5 of 80
  near(vertices.getY(first), q.y.estimated+l.radius+1.5*q.y.sd, 1e-6);
  near(vertices.getZ(first+3), q.z.estimated+l.radius+1.5*q.z.sd, 1e-6);
  const text = [];
  const ctx = { clearRect() {}, fillRect() {}, fillText(value) { text.push(value); } };
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  t.after(() => { delete globalThis.document; });
  const lens = createLens([],new Scene());
  lens.setLines([l]);
  lens.show({ x:q.x,z:q.z.estimated });
  assert.ok(text.includes(`SD lateral ${q.z.sd.toFixed(2)} m`));
  assert.ok(text.includes(`SD vertical ${q.y.sd.toFixed(2)} m`));
});
test('simulation sampler reproduces the hidden path when replaying the scenario random stream', () => {
  const seed = 42, random = mulberry32(seed);
  for (const line of generateUtilities(seed).lines) {
    for (let i = 0; i < line.recorded.length; i++) random(); // one random draw per recorded station
    const dz = sampleAxis(line.belief.z, random), dy = sampleAxis(line.belief.y, random);
    line.truth.forEach((point,i) => {
      near(point.z,line.recorded[i].z+dz[i]);
      near(point.y,line.recorded[i].y+dy[i]);
    });
  }
});
