import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import {
  MIN_UNDERGROUND_Y,
  CORRIDOR_MAX_X,
  CORRIDOR_MAX_Z,
  constrainCameraAndTarget,
  describeViewState,
  keepCameraOutsideBuildings,
} from '../src/camera.js';
import { buildStreet } from '../src/street.js';
import { buildUtilityMeshes } from '../src/uncertainty.js';
import { generateUtilities } from '../src/utilities.js';
import { buildUtilityLine } from '../src/scenarioschema.js';

test('constrainCameraAndTarget bounds underground camera inside pit corridor and above -3 m floor', () => {
  const { lines, coverage } = generateUtilities(1);
  const street = buildStreet(coverage, lines);

  // Extreme below-world position is clamped back to coherent underground inspection zone.
  const cam = new Vector3(45, -18, 25);
  const target = new Vector3(40, -10, 15);
  const res = constrainCameraAndTarget(cam, target, street.buildings, false);

  assert.equal(res.belowGround, true);
  assert.ok(cam.y >= MIN_UNDERGROUND_Y);
  assert.ok(Math.abs(cam.x) <= CORRIDOR_MAX_X);
  assert.ok(Math.abs(cam.z) <= CORRIDOR_MAX_Z);
  assert.ok(target.x >= -28 && target.x <= 28);
  assert.ok(target.y >= -2.4 && target.y <= 4.0);
  assert.ok(target.z >= -7.5 && target.z <= 7.5);

  // Above-ground camera outside pit cannot drop below grade or enter buildings.
  const b = street.buildings[0];
  const insideBuilding = b.position.clone();
  keepCameraOutsideBuildings(insideBuilding, street.buildings);
  assert.notDeepEqual(insideBuilding, b.position);

  const outsideField = new Vector3(0, 0.1, 14);
  const resField = constrainCameraAndTarget(outsideField, new Vector3(0, 0, 0), street.buildings, false);
  assert.equal(resField.belowGround, false);
  assert.ok(outsideField.y >= 0.45);

  street.dispose();
});

test('XR presenting mode bypasses desktop camera constraints', () => {
  const cam = new Vector3(0, -10, 20);
  const target = new Vector3(0, -8, 12);
  const origCam = cam.clone();
  const origTarget = target.clone();
  const res = constrainCameraAndTarget(cam, target, [], true);
  assert.equal(res.belowGround, false);
  assert.deepEqual(cam, origCam);
  assert.deepEqual(target, origTarget);
});

test('describeViewState keeps active indicator synchronized with underground, cutaway, xray, and section states', () => {
  assert.equal(describeViewState({ belowGround: true, preset: 'street', clip: 8, opacity: 1, sectionOpen: false }).mode, 'underground');
  assert.equal(describeViewState({ belowGround: false, preset: 'street', clip: 8, opacity: 1, sectionOpen: true }).mode, 'section');
  assert.equal(describeViewState({ belowGround: false, preset: 'street', clip: -4.2, opacity: 1, sectionOpen: false }).mode, 'side');
  assert.equal(describeViewState({ belowGround: false, preset: 'xray', clip: 8, opacity: 0.25, sectionOpen: false }).mode, 'xray');
  assert.equal(describeViewState({ belowGround: false, preset: 'street', clip: 8, opacity: 1, sectionOpen: false }).mode, 'street');
});

test('street terrain keeps subbase floor and retaining skirt continuous during underground inspection', () => {
  const { lines, coverage } = generateUtilities(1);
  const street = buildStreet(coverage, lines);
  const meshes = street.group.children.filter(o => o.isMesh);
  const subbase = meshes.find(m => Math.abs(m.position.y - (-3.02)) < 1e-6);
  assert.ok(subbase, 'subbase pit floor exists at -3.02 m');

  street.setBelowGround(true);
  assert.equal(subbase.visible, true);
  // Retaining skirt remains visible to anchor far buildings while ground/soil strata fade cleanly.
  const skirt = meshes.find(m => m.geometry.attributes.position.count === 16);
  assert.ok(skirt && skirt.visible === true);

  street.dispose();
});

test('dense custom scenario label decluttering hides overlapping/sidebar-obscured labels while keeping selected utility visible', () => {
  const denseLines = Array.from({ length: 12 }, (_, i) => buildUtilityLine({
    id: `dense-${i}`,
    type: ['water', 'sewer', 'power', 'fibre'][i % 4],
    quality: 'C',
    diameter: 0.2,
    radius: 0.1,
    depthAvailable: true,
    depth: 0.6 + (i % 4) * 0.4,
    sigma: 0.4,
    waypoints: [{ x: -20, z: -3 + (i % 6) * 0.3 }, { x: 20, z: -3 + (i % 6) * 0.3 }],
  }, 1, i));

  const utils = buildUtilityMeshes(denseLines);
  const cam = new PerspectiveCamera(58, 1280 / 800, 0.05, 200);
  cam.position.set(0, 8, 10);
  cam.lookAt(0, -1, 0);
  cam.updateMatrixWorld(true);

  utils.highlight('dense-11');
  utils.updateLabels(cam, [], { sidebarWidth: 300, viewportWidth: 1280, viewportHeight: 800 });

  const visibleCount = utils.labels.filter(l => l.visible).length;
  assert.ok(visibleCount <= 11 && visibleCount >= 1);
  assert.equal(utils.labels[11].visible, true, 'highlighted utility label stays prioritized');

  utils.dispose();
});
