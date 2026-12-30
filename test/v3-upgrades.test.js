import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSurfaceLibrary } from '../src/materials.js';
import { buildStreet } from '../src/street.js';
import { generateUtilities } from '../src/utilities.js';
import { wireExcavation } from '../src/excavationview.js';
import { createTrenchPlanner } from '../src/trench.js';

test('v3: materials library emits cached sRGB albedo, linear normalMap, and linear roughnessMap triplets', () => {
  const lib = createSurfaceLibrary();
  for (const kind of ['asphalt', 'concrete', 'earth', 'gravel', 'barrel', 'sewer', 'jacket', 'conduit', 'facade']) {
    const map = lib.texture(kind);
    const nor = lib.normalTexture(kind);
    const rgh = lib.roughnessTexture(kind);
    assert.equal(map.colorSpace, THREE.SRGBColorSpace, `${kind} albedo must be sRGB`);
    assert.equal(nor.colorSpace, THREE.NoColorSpace, `${kind} normalMap must be linear`);
    assert.equal(rgh.colorSpace, THREE.NoColorSpace, `${kind} roughnessMap must be linear`);
    assert.equal(lib.normalTexture(kind), nor, 'cached');
  }
  const m = lib.material('asphalt');
  assert.ok(m.normalMap && m.roughnessMap);
  lib.setQuality('low');
  assert.equal(m.normalMap, null);
  lib.setQuality('high');
  assert.ok(m.normalMap);
  lib.dispose();
});

test('v3: Bengaluru street includes vegetation, parked vehicles, excavator v3, and toggleable depth ruler', () => {
  const lib = createSurfaceLibrary();
  const { lines, coverage } = generateUtilities(1);
  const street = buildStreet(coverage, lines, lib);
  assert.ok(street.depthRuler);
  assert.equal(street.depthRuler.visible, false, 'depth ruler hidden in normal street mode');
  street.setOpacity(0.25);
  assert.equal(street.depthRuler.visible, true, 'depth ruler auto-visible in X-ray');
  street.setOpacity(1);
  street.setBelowGround(true);
  assert.equal(street.depthRuler.visible, true, 'depth ruler auto-visible underground');
  street.setBelowGround(false);
  assert.equal(street.depthRuler.visible, false);
  assert.ok(street.propsGroup.getObjectByName('urbanVegetation'));
  assert.ok(street.propsGroup.getObjectByName('parkedVehicles'));
  assert.ok(street.excavatorRig.group.getObjectByName('excavatorBucket'));
  street.dispose();
  lib.dispose();
});

test('v3: excavation pause/resume and speed controls advance monotonically without altering outcome', () => {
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
  planner.setParams({ a: { x: 0, z: -3.5 }, b: { x: 0, z: 3.5 }, width: 1, depth: 2.2 });
  const execution = wireExcavation({ scene, planner, lines, coverage, holes: { reset() {}, observations: [], remaining: 5 }, truths: [], lens: { excavate() {} } });
  execution.review();
  execution.confirm();
  execution.update(0);
  execution.setPaused(true);
  execution.update(2500);
  assert.equal(execution.run.progress, 0, 'paused excavation must not advance');
  execution.setPaused(false);
  execution.setSpeed(2);
  execution.update(3750); // +1250ms * 2x = 2500ms -> 50%
  assert.ok(Math.abs(execution.run.progress - 0.5) < 1e-6, `expected 0.5, got ${execution.run.progress}`);
  execution.update(5000); // +1250ms * 2x = 2500ms -> 100%
  assert.equal(execution.run.phase, 'COMPLETED');
  execution.dispose();
});
