import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSurfaceLibrary, disposeMeshes } from '../src/materials.js';
import { buildStreet } from '../src/street.js';
import { buildUtilityMeshes } from '../src/uncertainty.js';
import { generateUtilities } from '../src/utilities.js';
import { createVRAudio } from '../src/vraudio.js';

test('v2: WebXR applyReferenceTransform math maps standing user onto exact teleported world coordinate after snap turns', () => {
  const navPos = { x: 4.5, z: -2.2 };
  const elevY = -2.9;
  const eyeY = 1.6;
  for (const deg of [0, 30, -30, 60, -90, 120, 180]) {
    const yaw = (deg * Math.PI) / 180;
    const rx = -navPos.x * Math.cos(yaw) - navPos.z * Math.sin(yaw);
    const rz = navPos.x * Math.sin(yaw) - navPos.z * Math.cos(yaw);
    const ey = -elevY;
    const t = new THREE.Vector3(rx, ey, rz);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const originOffset = new THREE.Matrix4().compose(t, q, new THREE.Vector3(1, 1, 1));
    const inv = originOffset.clone().invert();
    // WebXR getViewerPose(base.getOffsetReferenceSpace(originOffset)) applies originOffset^-1
    const worldEye = new THREE.Vector3(0, eyeY, 0).applyMatrix4(inv);
    assert.ok(Math.abs(worldEye.x - navPos.x) < 1e-9, `x mismatch at ${deg} deg: ${worldEye.x}`);
    assert.ok(Math.abs(worldEye.y - (elevY + eyeY)) < 1e-9, `y mismatch at ${deg} deg: ${worldEye.y}`);
    assert.ok(Math.abs(worldEye.z - navPos.z) < 1e-9, `z mismatch at ${deg} deg: ${worldEye.z}`);
  }
});

test('v2: disposeMeshes disposes InstancedMesh instances while preserving sharedGeom', () => {
  const g = new THREE.Group();
  const shared = new THREE.BoxGeometry(1, 1, 1);
  let sharedDisposed = 0;
  shared.dispose = () => { sharedDisposed++; };
  const mat = new THREE.MeshBasicMaterial();
  const inst = new THREE.InstancedMesh(shared, mat, 4);
  inst.userData.sharedGeom = true;
  let instDisposed = 0;
  inst.dispose = () => { instDisposed++; };
  g.add(inst);
  disposeMeshes(g);
  assert.equal(instDisposed, 1);
  assert.equal(sharedDisposed, 0);
  THREE.BoxGeometry.prototype.dispose.call(shared);
});

test('v2: articulated excavator keeps hierarchical boom -> stick -> bucket chain across all poses', () => {
  const lib = createSurfaceLibrary();
  const { lines, coverage } = generateUtilities(1);
  const street = buildStreet(coverage, lines, lib);
  const rig = street.excavatorRig;
  assert.ok(rig && typeof rig.setPose === 'function');
  const boom = rig.group.getObjectByName('excavatorBoom');
  const stick = rig.group.getObjectByName('excavatorStick');
  const bucket = rig.group.getObjectByName('excavatorBucket');
  assert.ok(boom && stick && bucket);
  assert.equal(stick.parent, boom);
  assert.equal(bucket.parent, stick);
  for (const pose of ['idle', 'lower', 'dig', 'curl', 'lift', 'return']) {
    rig.setPose(pose, 1);
    rig.group.updateMatrixWorld(true);
    const pStick = new THREE.Vector3().setFromMatrixPosition(stick.matrixWorld);
    const pBucket = new THREE.Vector3().setFromMatrixPosition(bucket.matrixWorld);
    const pBoom = new THREE.Vector3().setFromMatrixPosition(boom.matrixWorld);
    assert.ok(pStick.distanceTo(pBoom) > 1.5 && pStick.distanceTo(pBoom) < 2.3, `boom-stick distance valid in ${pose}`);
    assert.ok(pBucket.distanceTo(pStick) > 1.3 && pBucket.distanceTo(pStick) < 1.65, `stick-bucket distance valid in ${pose}`);
  }
  street.dispose();
  lib.dispose();
});

test('v2: labelMode switches between detailed, minimal, and hidden and respects avoidRects', () => {
  const { lines } = generateUtilities(1);
  const lib = createSurfaceLibrary();
  const utils = buildUtilityMeshes(lines, lib);
  const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.05, 200);
  cam.position.set(0, 9.5, 10.2);
  cam.lookAt(0, -1, 0);
  cam.updateMatrixWorld(true);

  utils.setLabelMode('minimal');
  assert.equal(utils.getLabelMode(), 'minimal');
  assert.ok(utils.labels[0].userData.labelLines.length === 1);

  utils.setLabelMode('hidden');
  utils.highlight('water-0');
  utils.updateLabels(cam, [], { viewportWidth: 1920, viewportHeight: 1080, sidebarWidth: 0 });
  const visCount = utils.labels.filter(s => s.visible).length;
  assert.equal(visCount, 1);

  utils.setLabelMode('detailed');
  utils.highlight(null);
  assert.ok(utils.labels[0].userData.labelLines.length === 2);
  // Covering the entire viewport with an avoidRect hides non-selected labels
  utils.updateLabels(cam, [], {
    viewportWidth: 1920, viewportHeight: 1080, sidebarWidth: 0,
    avoidRects: [{ left: 0, right: 1920, top: 0, bottom: 1080 }],
  });
  assert.equal(utils.labels.filter(s => s.visible).length, 0);

  utils.dispose();
  lib.dispose();
});

test('v2: procedural audio supports volume, mute, and all consequence cues safely in Node', () => {
  const audio = createVRAudio();
  audio.setVolume(0.75);
  assert.equal(audio.volume, 0.75);
  audio.setMuted(true);
  assert.equal(audio.muted, true);
  for (const fn of ['click', 'place', 'scan', 'dig', 'hydraulic', 'waterLeak', 'powerWarn', 'fibreWarn', 'nearMiss', 'turn', 'alert', 'complete']) {
    assert.doesNotThrow(() => audio[fn]());
  }
  audio.dispose();
});
