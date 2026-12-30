import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSurfaceLibrary, utilityFinishes } from '../src/materials.js';
import { generateUtilities, mulberry32 } from '../src/utilities.js';
import { buildUtilityMeshes } from '../src/uncertainty.js';
import { prepareLines, estimateRisk } from '../src/risk.js';
import { measurePipeToPipe } from '../src/measurement.js';
import { wireExcavation } from '../src/excavationview.js';
import { createTrenchPlanner } from '../src/trench.js';

test('v3.2: dielectric pipe finishes keep effective roughness matte-satin (no double-squared plastic glare)', () => {
  const lib = createSurfaceLibrary();
  for (const [type, finish] of Object.entries(utilityFinishes)) {
    assert.ok(finish.roughness >= 0.55 && finish.roughness <= 0.80, `${type} scalar roughness out of dielectric range: ${finish.roughness}`);
    assert.ok(finish.metalness <= 0.05, `${type} metalness should be dielectric`);
    const rTex = lib.roughnessTexture(finish.pattern);
    const data = rTex.image.data;
    let minG = 255;
    for (let i = 1; i < data.length; i += 4) if (data[i] < minG) minG = data[i];
    const effMin = finish.roughness * (minG / 255);
    assert.ok(effMin >= 0.48, `${type} effective min roughness too glossy: ${effMin}`);
  }
  lib.dispose();
});

test('v3.2: estimateRisk returns exact raw hit counts matching overall and perLine probabilities', () => {
  const { lines } = generateUtilities(1);
  const prep = prepareLines(lines);
  const res = estimateRisk(prep, { a: { x: -4, z: 1.5 }, b: { x: 4, z: 2.2 }, width: 1.0, depth: 1.5 }, 400, mulberry32(42));
  assert.equal(res.samples, 400);
  assert.ok(Number.isInteger(res.anyHits) && res.anyHits >= 0 && res.anyHits <= 400);
  assert.equal(res.overall, res.anyHits / res.samples);
  for (const l of res.perLine) {
    assert.ok(Number.isInteger(l.hits) && l.hits >= 0 && l.hits <= 400);
    assert.equal(l.p, l.hits / res.samples);
  }
  // Zero-contact trench safely reports 0 raw hits
  const empty = estimateRisk(prep, { a: { x: -2, z: -7.2 }, b: { x: 2, z: -7.2 }, width: 0.6, depth: 0.3 }, 100, mulberry32(42));
  assert.equal(empty.anyHits, 0);
  assert.equal(empty.overall, 0);
});

test('v3.2: missing-depth utility has non-pickable schematic dashed guide, sparse contour rings, and measurement label isolation', () => {
  const { lines } = generateUtilities(1);
  const lib = createSurfaceLibrary();
  const utils = buildUtilityMeshes(lines, lib);
  const cam = new THREE.PerspectiveCamera(52, 16 / 9, 0.05, 220);
  cam.position.set(0, 7.6, 10.2);
  cam.lookAt(0, -0.4, -1.6);
  cam.updateMatrixWorld(true);

  // Dashed guide exists as LineDashedMaterial on group, excluded from cores & pickTargets
  const guides = utils.group.children.filter((o) => o.isLine && o.material?.isLineDashedMaterial);
  assert.equal(guides.length, 1, 'exactly one missing-depth line (fibre-4) gets schematic dashed guide');
  assert.ok(!utils.pickTargets.includes(guides[0]), 'dashed guide must not be pickable');
  assert.ok(!utils.cores.includes(guides[0]), 'dashed guide must not be a core mesh');

  // Every shell carries a sparse contour LineSegments child toggled with the shell
  for (const sh of utils.shells) {
    assert.ok(sh.children.some((c) => c.isLineSegments), 'shell has contour rings child');
  }

  // Measurement filter hides unrelated labels (e.g., fibre-2) while keeping water-0 and fibre-4 visible
  utils.setMeasureFilter(['water-0', 'fibre-4']);
  utils.updateLabels(cam, [], { viewportWidth: 1920, viewportHeight: 1080, sidebarWidth: 0 });
  const visIds = utils.labels.filter((l) => l.visible).map((l) => l.userData.utilityId).sort();
  assert.deepEqual(visIds, ['fibre-4', 'water-0']);
  utils.setMeasureFilter(null);
  utils.dispose();
  lib.dispose();
});

test('v3.2: measurePipeToPipe returns exact integer violations count matching violationProb', () => {
  const { lines } = generateUtilities(1);
  const res = measurePipeToPipe(lines[0], lines[4], { threshold: 0.25, samples: 120, seed: 7 });
  assert.ok(Number.isInteger(res.uncertainty.violations));
  assert.equal(res.uncertainty.violationProb, res.uncertainty.violations / res.uncertainty.samples);
});

test('v3.2: excavation strike markers and halos use depthTest:true so they never draw over unopened asphalt', () => {
  const els = new Map();
  const get = (id) => {
    if (!els.has(id)) els.set(id, { value: '0.25', valueAsNumber: 0.25, defaultValue: '0.25', hidden: false, disabled: false, textContent: '', checked: false });
    return els.get(id);
  };
  globalThis.document = { getElementById: get };
  globalThis.window = new EventTarget();
  const scene = new THREE.Scene();
  const { lines, coverage } = generateUtilities(1);
  const planner = createTrenchPlanner({ scene, dom: new EventTarget(), lines });
  planner.setParams({ a: { x: 0, z: -3.6 }, b: { x: 0, z: 3.6 }, width: 1.0, depth: 2.2 });
  const execution = wireExcavation({ scene, planner, lines, coverage, holes: { reset() {}, observations: [], remaining: 5 }, truths: [], lens: { excavate() {} } });
  execution.review();
  execution.confirm();
  execution.update(0);
  execution.update(3000); // 60% -> triggers power-3, sewer-1, fibre-4
  const markers = scene.children.filter((o) => o.isMesh && o.geometry?.type === 'OctahedronGeometry');
  assert.ok(markers.length >= 2, 'expected strike markers at 60%');
  for (const m of markers) assert.equal(m.material.depthTest, true, 'strike marker must depth-test');
  const halos = scene.children.filter((o) => o.isMesh && (o.geometry?.type === 'RingGeometry' || o.geometry?.type === 'CircleGeometry'));
  for (const h of halos) assert.equal(h.material.depthTest, true, 'consequence halo/puddle must depth-test');
  execution.dispose();
});
