import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { plural } from '../src/format.js';
import { generateUtilities } from '../src/utilities.js';
import { queryBelief } from '../src/belief.js';
import { createTrenchPlanner } from '../src/trench.js';
import { createTestHoles } from '../src/testholes.js';
import { wireVoI } from '../src/voiview.js';
import { wireExcavation } from '../src/excavationview.js';
import { createSurfaceLibrary } from '../src/materials.js';
import { buildStreet } from '../src/street.js';
import { buildUtilityMeshes } from '../src/uncertainty.js';

function makeMockDOM() {
  const els = new Map();
  const makeEl = (id) => ({
    id, value: id === 'hcost' ? '0.1' : '0.25', valueAsNumber: id === 'hcost' ? 0.1 : 0.25,
    defaultValue: id === 'hcost' ? '0.1' : '0.25',
    hidden: id === 'cancelcommit' || id === 'progress',
    disabled: false, textContent: '', innerHTML: '', checked: false,
    className: '', title: '', children: [],
    append(...nodes) { this.children.push(...nodes); },
  });
  const get = (id) => {
    if (!els.has(id)) els.set(id, makeEl(id));
    return els.get(id);
  };
  return { get, doc: { getElementById: get } };
}

test('v3.2.2: plural helper formats singular and plural outcomes cleanly', () => {
  assert.equal(plural(0, 'strike'), '0 strikes');
  assert.equal(plural(1, 'strike'), '1 strike');
  assert.equal(plural(5, 'strike'), '5 strikes');
  assert.equal(plural(0, 'near miss', 'near misses'), '0 near misses');
  assert.equal(plural(1, 'near miss', 'near misses'), '1 near miss');
  assert.equal(plural(2, 'near miss', 'near misses'), '2 near misses');
  assert.equal(plural(1, 'hole'), '1 hole');
  assert.equal(plural(3, 'hole'), '3 holes');
});

test('v3.2.2: opaque excavation hides occluded buried strata while cutaway, lens, and underground restore all 5', () => {
  const lib = createSurfaceLibrary();
  const { lines, coverage } = generateUtilities(1);
  const street = buildStreet(coverage, lines, lib);

  street.setExcavating(true);
  assert.equal(street.strataMeshes.filter((b) => b.visible).length, 0, 'opaque street excavation skips occluded 5x strata');

  // A/B toggle restores strata if requested
  street.setHideStrataInOpaqueExcav(false);
  assert.equal(street.strataMeshes.filter((b) => b.visible).length, 5);
  street.setHideStrataInOpaqueExcav(true);
  assert.equal(street.strataMeshes.filter((b) => b.visible).length, 0);

  // Side cutaway, localized lens, and below-grade ALWAYS restore all 5 strata
  street.clip.constant = -4.2;
  street.syncCutaway();
  assert.equal(street.strataMeshes.filter((b) => b.visible).length, 5, 'cutaway keeps strata');
  street.clip.constant = 8;
  street.setLensActive(true);
  assert.equal(street.strataMeshes.filter((b) => b.visible).length, 5, 'lens keeps strata');
  street.setLensActive(false);
  street.setBelowGround(true);
  assert.equal(street.strataMeshes.filter((b) => b.visible).length, 5, 'below-ground keeps strata');
  street.setBelowGround(false);
  street.setExcavating(false);
  assert.equal(street.strataMeshes.filter((b) => b.visible).length, 0, 'returning to street stays clean');

  street.dispose();
  lib.dispose();
});

test('v3.2.2: rotated plan preview buffer endpoints match applied trench and committed snapshot, and stale guidance is rejected', async () => {
  const { get, doc } = makeMockDOM();
  globalThis.document = doc;
  globalThis.window = new EventTarget();
  const scene = new THREE.Scene();
  const { lines, coverage } = generateUtilities(1);
  const lib = createSurfaceLibrary();
  const utils = buildUtilityMeshes(lines, lib);
  const planner = createTrenchPlanner({ scene, dom: new EventTarget(), lines });
  const holes = createTestHoles({ scene, lines, planner, utils });
  const guidance = wireVoI({ scene, planner, lines, holes });
  const execution = wireExcavation({ scene, planner, lines, coverage, holes, truths: [], lens: { excavate() {} } });

  // Rotated diagonal plan across corridor
  planner.setParams({ a: { x: -4.2, z: -1.8 }, b: { x: 3.4, z: 2.3 }, width: 1.0, depth: 1.5 });
  planner.dig({ x: 4.1, z: 0.7 });
  const obs = holes.observations[0];
  assert.ok(obs.readings.length >= 1, 'authorized reading exists');

  // Verify production queryBelief interpolation at true observation station vs distant reference
  for (const rd of obs.readings) {
    const line = lines.find((l) => l.id === rd.id);
    const qObs = queryBelief(line, rd.station);
    const qDist = queryBelief(line, -14.0);
    assert.ok(qObs.z.sd < qDist.z.sd, `${rd.id} SD must contract near observation station ${rd.station}`);
    assert.ok(qObs.y.sd < qDist.y.sd, `${rd.id} vertical SD must contract near observation station ${rd.station}`);
  }

  await guidance.suggest();
  const preview = guidance.getPreviewEndpoints();
  assert.ok(preview && preview.a && preview.b, 'preview renderer geometry exposes actual ordered endpoints');

  // Verify stale guidance rejection after plan mutation
  planner.setParams({ width: 1.2 });
  assert.equal(guidance.getPreviewEndpoints(), null, 'editing width invalidates preview endpoints');
  planner.setParams({ width: 1.0 });
  await guidance.suggest();
  const preview2 = guidance.getPreviewEndpoints();
  assert.ok(preview2);

  // Cancel guidance keeps current trench unchanged
  const preCancel = structuredClone({ a: planner.state.a, b: planner.state.b });
  guidance.cancel();
  assert.equal(guidance.getPreviewEndpoints(), null);
  assert.deepEqual(planner.state.a, preCancel.a);
  assert.deepEqual(planner.state.b, preCancel.b);

  // Re-run, apply, compare preview buffer -> applied -> committed snapshot (Float32 geometry tolerance 1e-5)
  await guidance.suggest();
  const preview3 = guidance.getPreviewEndpoints();
  guidance.apply();
  const appliedA = { ...planner.state.a }, appliedB = { ...planner.state.b };
  assert.ok(Math.hypot(preview3.a.x - appliedA.x, preview3.a.z - appliedA.z) < 1e-5, 'preview A === applied A');
  assert.ok(Math.hypot(preview3.b.x - appliedB.x, preview3.b.z - appliedB.z) < 1e-5, 'preview B === applied B');

  execution.review();
  execution.confirm();
  const snap = execution.run.snapshot.trench;
  assert.ok(Math.hypot(preview3.a.x - snap.a.x, preview3.a.z - snap.a.z) < 1e-5, 'preview A === snapshot A');
  assert.ok(Math.hypot(preview3.b.x - snap.b.x, preview3.b.z - snap.b.z) < 1e-5, 'preview B === snapshot B');

  execution.update(0);
  execution.update(6000);
  assert.doesNotMatch(get('debrief').textContent, /legacy/i, 'user debrief contains no developer jargon');

  execution.dispose();
  utils.dispose();
  lib.dispose();
});
