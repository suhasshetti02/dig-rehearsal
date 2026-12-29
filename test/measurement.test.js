import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import {
  closestPointsBetweenSegments,
  closestPointsBetweenPolylines,
  measurePointToPoint,
  measurePipeDepth,
  measurePipeToPipe,
  measurePipeToTrench,
} from '../src/measurement.js';
import { createMeasurementView } from '../src/measurementview.js';
import { createTrenchPlanner } from '../src/trench.js';
import { buildUtilityMeshes } from '../src/uncertainty.js';
import { generateUtilities } from '../src/utilities.js';
import { buildUtilityLine } from '../src/scenarioschema.js';
import { makeBelief, observeAxis, weights } from '../src/belief.js';
import { setupVR } from '../src/vr.js';
import { createTestHoles } from '../src/testholes.js';
import { wireExcavation } from '../src/excavationview.js';

function makeSimpleLine(id, type, z, depth, radius = 0.1, sigma = 0.25, depthAvailable = true) {
  return buildUtilityLine({
    id,
    type,
    quality: 'B',
    diameter: radius * 2,
    radius,
    depthAvailable,
    depth,
    sigma,
    waypoints: [{ x: -20, z }, { x: 20, z }],
  }, 1, 0);
}

test('closestPointsBetweenSegments solves crossing, parallel, skew, endpoint, and degenerate cases', () => {
  // Perpendicular skew lines separated vertically by 0.8 m
  const skew = closestPointsBetweenSegments(
    { x: -5, y: -1.0, z: 0 }, { x: 5, y: -1.0, z: 0 },
    { x: 0, y: -1.8, z: -5 }, { x: 0, y: -1.8, z: 5 }
  );
  assert.ok(Math.abs(skew.distance - 0.8) < 1e-9);
  assert.ok(Math.hypot(skew.pA.x, skew.pA.z) < 1e-9);
  assert.ok(Math.hypot(skew.pB.x, skew.pB.z) < 1e-9);

  // Parallel segments separated laterally by 2.0 m and vertically by 1.5 m -> hypot(2, 1.5) = 2.5 m
  const par = closestPointsBetweenSegments(
    { x: -10, y: -1, z: -1 }, { x: 10, y: -1, z: -1 },
    { x: -4, y: -2.5, z: 1 }, { x: 4, y: -2.5, z: 1 }
  );
  assert.ok(Math.abs(par.distance - 2.5) < 1e-9);

  // Disjoint endpoint-to-endpoint clamping
  const end = closestPointsBetweenSegments(
    { x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 },
    { x: 5, y: 4, z: 0 }, { x: 8, y: 4, z: 0 }
  );
  assert.ok(Math.abs(end.distance - 5.0) < 1e-9);
  assert.equal(end.pA.x, 2);
  assert.equal(end.pB.x, 5);

  // Degenerate zero-length segment to line
  const deg = closestPointsBetweenSegments(
    { x: 3, y: -2, z: 0 }, { x: 3, y: -2, z: 0 },
    { x: 0, y: -2, z: 4 }, { x: 10, y: -2, z: 4 }
  );
  assert.ok(Math.abs(deg.distance - 4.0) < 1e-9);
  assert.ok(Math.abs(deg.pB.x - 3.0) < 1e-9);
});

test('measurePointToPoint and measurePipeDepth report exact 3D, horizontal, vertical, and cover metrics', () => {
  const ptRes = measurePointToPoint({ x: 1, y: -0.5, z: 2 }, { x: 4, y: -4.5, z: 6 });
  // dx=3, dz=4 -> horizontal=5; dy=4 -> 3D=sqrt(25+16)=sqrt(41)
  assert.ok(Math.abs(ptRes.horizontalSeparation - 5) < 1e-9);
  assert.ok(Math.abs(ptRes.verticalSeparation - 4) < 1e-9);
  assert.ok(Math.abs(ptRes.distance3D - Math.sqrt(41)) < 1e-9);
  assert.equal(ptRes.depthA, 0.5);
  assert.equal(ptRes.depthB, 4.5);

  const water = makeSimpleLine('w1', 'water', 1.0, 1.4, 0.15, 0.25, true);
  const depthInfo = measurePipeDepth(water, 0, [{ minX: -10, maxX: 10, status: 'ok' }], false);
  assert.ok(Math.abs(depthInfo.estimatedDepth.center - 1.4) < 1e-9);
  assert.ok(Math.abs(depthInfo.estimatedDepth.crown - 1.25) < 1e-9);
  assert.ok(Math.abs(depthInfo.estimatedDepth.invert - 1.55) < 1e-9);
  assert.ok(Math.abs(depthInfo.recordedDepth - 1.4) < 1e-9);

  const unknownLine = makeSimpleLine('f-unk', 'fibre', 1.2, 0.8, 0.05, 0.4, false);
  const unkInfo = measurePipeDepth(unknownLine, 0, [{ minX: -10, maxX: 10, status: 'ok' }], false);
  assert.equal(unkInfo.recordedDepth, null);
  assert.match(unkInfo.caution, /Depth not recorded/);
});

test('measurePipeToPipe separates minimum path clearance from selected points, handles overlaps, hides truth until revealed, and reflects Bayesian updates', () => {
  const pipeA = makeSimpleLine('a', 'water', 0.0, 1.0, 0.15, 0.4, true);
  const pipeB = makeSimpleLine('b', 'sewer', 0.8, 1.6, 0.20, 0.4, true);

  // Tamper hidden truth dramatically — planning measurement MUST NOT read truth when revealed=false!
  pipeA.truth = pipeA.recorded.map(p => ({ ...p, z: 0.0, y: -1.0 }));
  pipeB.truth = pipeB.recorded.map(p => ({ ...p, z: 0.0, y: -1.05 }));

  const res = measurePipeToPipe(pipeA, pipeB, {
    pointA: { x: -6, y: -1.0, z: 0.0 },
    pointB: { x: 6, y: -1.6, z: 0.8 },
    coverage: [{ minX: -30, maxX: 30, status: 'ok' }],
    threshold: 0.8,
    samples: 120,
    revealed: false,
  });

  // Global minimum: dz=0.8, dy=0.6 -> centerDist = 1.0 m; radii sum = 0.35 -> surfaceClearance = 0.65 m
  assert.ok(Math.abs(res.minimum.centerDistance - 1.0) < 1e-9);
  assert.ok(Math.abs(res.minimum.surfaceClearance - 0.65) < 1e-9);
  assert.ok(Math.abs(res.minimum.horizontalSeparation - 0.8) < 1e-9);
  assert.ok(Math.abs(res.minimum.verticalSeparation - 0.6) < 1e-9);
  assert.equal(res.minimum.overlap, false);

  // Selected points at x=-6 and x=+6 have dx=12 -> much larger than global min!
  assert.ok(res.atPoints.centerDistance > 12);
  assert.equal(res.actual, null, 'hidden truth must never appear while planning');

  // Overlapping pipes test
  const pipeClose = makeSimpleLine('c', 'power', 0.1, 1.05, 0.15, 0.2, true);
  const overlapRes = measurePipeToPipe(pipeA, pipeClose, { revealed: false, samples: 40 });
  assert.equal(overlapRes.minimum.overlap, true);
  assert.equal(overlapRes.minimum.surfaceClearance, 0);
  assert.ok(overlapRes.minimum.signedSurfaceClearance < 0);

  // Post-excavation reveal exposes actual truth measurement
  const revealedRes = measurePipeToPipe(pipeA, pipeB, { revealed: true, samples: 40 });
  assert.ok(revealedRes.actual);
  assert.equal(revealedRes.actual.overlap, true);

  // Bayesian observation updates mean and shrinks uncertainty SD
  const beforeSD = res.uncertainty.sd;
  const w = weights(pipeA.belief.xs, 0);
  observeAxis(pipeA.belief.z, w, 0.3);
  observeAxis(pipeA.belief.y, w, 0.0);
  const afterRes = measurePipeToPipe(pipeA, pipeB, { threshold: 0.8, samples: 120, revealed: false });
  assert.notEqual(afterRes.minimum.horizontalSeparation, res.minimum.horizontalSeparation);
  assert.ok(afterRes.uncertainty.sd < beforeSD, `uncertainty SD narrowed (${afterRes.uncertainty.sd.toFixed(4)} < ${beforeSD.toFixed(4)})`);
});

test('measurePipeToTrench matches 3D geometry and propagates threshold probability', () => {
  const pipe = makeSimpleLine('w-trench', 'water', 0.0, 1.4, 0.1, 0.3, true);
  const trench = { a: { x: -4, z: -2 }, b: { x: -4, z: 2 }, width: 1.0, depth: 1.0 };
  // Pipe at y=-1.4 (r=0.1 -> top=-1.3), trench floor at y=-1.0 -> surface gap = 0.30 m
  const res = measurePipeToTrench(pipe, trench, { threshold: 0.4, samples: 100 });
  assert.ok(Math.abs(res.minimum.surfaceClearance - 0.3) < 1e-6);
  assert.ok(res.uncertainty.violationProb > 0.4);
});

test('measurementView integrates with VR controller picking, snap turning, and elevation without errors', (t) => {
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, { value: '0.25', valueAsNumber: 0.25, defaultValue: '0.25', checked: false });
    return elements.get(id);
  };
  globalThis.document = { getElementById: get, createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {}, fillText() {}, strokeRect() {} }) }) };
  globalThis.window = new EventTarget();
  t.after(() => { delete globalThis.document; delete globalThis.window; });

  const scene = new Scene();
  const { lines, coverage } = generateUtilities(1);
  const utils = buildUtilityMeshes(lines);
  scene.add(utils.group);
  const planner = createTrenchPlanner({ scene, dom: new EventTarget(), lines });
  const holes = createTestHoles({ planner, lines, scene, utils });
  const execution = wireExcavation({ planner, lines, coverage, scene, holes, truths: utils.truths, lens: { excavate() {} } });
  const meas = createMeasurementView({ scene, lines, coverage, planner, execution });

  // Measure two pipes directly
  meas.setTool('pipe-pipe');
  meas.pickUtility(lines[0].id, { x: 0, y: -1.2, z: 2.0 });
  meas.pickUtility(lines[1].id, { x: 0, y: -2.0, z: -2.0 });
  assert.equal(meas.result.kind, 'pipe-to-pipe');
  assert.ok(meas.result.minimum.surfaceClearance >= 0);

  // VR controller aiming and selecting pipes in measure mode + snap turning
  const xrCamera = new PerspectiveCamera(90, 1, 0.1, 100);
  xrCamera.position.set(0, 1.6, 0);
  xrCamera.updateMatrixWorld(true);
  xrCamera.matrixWorldInverse.copy(xrCamera.matrixWorld).invert();
  const listeners = new Map();
  const c0 = new PerspectiveCamera(), c1 = new PerspectiveCamera();
  let refUpdates = 0;
  const xr = {
    isPresenting: true,
    getCamera: () => xrCamera,
    getController: i => (i === 0 ? c0 : c1),
    getReferenceSpace: () => ({ getOffsetReferenceSpace: s => { refUpdates++; return s; } }),
    setReferenceSpace() {},
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type) { listeners.delete(type); },
  };
  globalThis.XRRigidTransform = class { constructor(pos, ori) { this.position = pos; this.orientation = ori; } };
  t.after(() => { delete globalThis.XRRigidTransform; });

  const vr = setupVR({
    renderer: { xr }, scene, planner, lens: { hide() {}, show() {} }, execution, guidance: {},
    holes, coverage, utils, measurement: meas, street: { setBelowGround() {} },
    scenarios: { list: () => [], currentName: () => 'Test', load() {} },
    setQuality() {}, getQuality: () => 'high',
  });
  listeners.get('sessionstart')?.();
  c0.dispatchEvent({ type: 'connected', data: { gamepad: { buttons: [{}, {}, {}, {}, {}, {}], axes: [0, 0, 0.85, 0] } } });
  scene.updateMatrixWorld(true);
  c0.position.set(0, 1.6, 0);
  c0.lookAt(utils.labels[0].position);
  c0.updateMatrixWorld(true);

  vr.update();
  assert.ok(refUpdates >= 1, 'snap turn updated reference space');
  c0.dispatchEvent({ type: 'selectstart' });
  assert.equal(meas.selection.selA, lines[0].id);

  vr.dispose();
  meas.dispose();
  utils.dispose();
});
