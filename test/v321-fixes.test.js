import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  formatRiskPct,
  formatRiskDelta,
  riskDeltaPP,
  formatClearance,
  formatClearanceDetail,
  breakdownOutcomes,
} from '../src/format.js';
import { generateUtilities, mulberry32 } from '../src/utilities.js';
import { prepareLines, estimateRisk } from '../src/risk.js';
import { computeVoI } from '../src/voi.js';
import { shiftedEndpoints } from '../src/scenario.js';
import { createTrenchPlanner } from '../src/trench.js';
import { createTestHoles } from '../src/testholes.js';
import { wireExcavation } from '../src/excavationview.js';
import { createVRMenu } from '../src/vrpanel.js';
import { createSurfaceLibrary } from '../src/materials.js';
import { buildStreet } from '../src/street.js';
import { buildUtilityMeshes } from '../src/uncertainty.js';

function makeMockDOM() {
  const els = new Map();
  const makeEl = (id) => ({
    id, value: '0.25', valueAsNumber: 0.25, defaultValue: '0.25',
    hidden: id === 'cancelcommit' || id === 'progress',
    disabled: false, textContent: '', innerHTML: '', checked: false,
    className: '', title: '', children: [],
    append(...nodes) { this.children.push(...nodes); },
  });
  const get = (id) => {
    if (!els.has(id)) els.set(id, makeEl(id));
    return els.get(id);
  };
  return { els, get, doc: { getElementById: get } };
}

test('v3.2.1: shared formatRiskPct distinguishes 399/400 from 400/400 and 1/400 from 0%', () => {
  assert.equal(formatRiskPct(0, 0, 400), '0%');
  assert.equal(formatRiskPct(1 / 400, 1, 400), '0.25%');
  assert.notEqual(formatRiskPct(1 / 400, 1, 400), '0%');
  assert.equal(formatRiskPct(66 / 400, 66, 400), '16.5%');
  assert.equal(formatRiskPct(399 / 400, 399, 400), '99.75%');
  assert.notEqual(formatRiskPct(399 / 400, 399, 400), '100%');
  assert.equal(formatRiskPct(1, 400, 400), '100%');
  assert.equal(formatRiskPct(388 / 400, 388, 400), '97%');
  assert.equal(formatRiskPct(329 / 400, 329, 400), '82.25%');
  assert.equal(formatRiskPct(0.00005), '<0.01%');
  assert.equal(formatRiskPct(0.99995), '>99.99%');

  // Unrounded delta check for Run A (100% -> 16.5% = -83.5 pp)
  assert.ok(Math.abs(riskDeltaPP(1, 66 / 400) - (-83.5)) < 1e-9);
  assert.equal(formatRiskDelta(1, 66 / 400), '\u221283.5 pp');
  assert.equal(formatRiskDelta(1, 1 / 400), '\u221299.75 pp');
  assert.equal(formatRiskDelta(0.5, 0.5), '0 pp');
});

test('v3.2.1: formatClearance shows Contact on strikes and <0.01 m for tiny positive near misses', () => {
  assert.equal(formatClearance(0, true), 'Contact');
  assert.equal(formatClearance(0.0008331496, false), '<0.01 m');
  assert.match(formatClearanceDetail(0.0008331496, false), /<0\.01 m \(0\.8 mm\)/);
  assert.equal(formatClearance(0.281, false), '0.28 m');
  assert.equal(formatClearance(0, false), 'Contact');
});

test('v3.2.1: Run A debrief produces disjoint Strikes + Near misses + Clear summing to utility count, positive fibre-4 gap, and parked excavator', async () => {
  const { get, doc } = makeMockDOM();
  globalThis.document = doc;
  globalThis.window = new EventTarget();
  const scene = new THREE.Scene();
  const { lines, coverage } = generateUtilities(1);
  const lib = createSurfaceLibrary();
  const street = buildStreet(coverage, lines, lib);
  const utils = buildUtilityMeshes(lines, lib);
  const planner = createTrenchPlanner({ scene, dom: new EventTarget(), lines });
  const holes = createTestHoles({ scene, lines, planner, utils });
  const execution = wireExcavation({ scene, planner, lines, coverage, holes, truths: [], lens: { excavate() {} }, street });

  const t0 = { a: { x: -4, z: 1.5 }, b: { x: 4, z: 2.2 }, width: 1.0, depth: 1.5 };
  planner.setParams(t0);
  planner.dig({ x: 4.1, z: 0.7 });
  const obs = holes.observations.at(-1);
  assert.ok(obs && obs.readings.length >= 1, 'hole (4.1, 0.7) yields positive reading(s)');

  const voi = await computeVoI({ lines, trench: t0, holeCost: 0.1, canDig: holes.canDig });
  assert.equal(voi.bestShift, -1);
  const shifted = shiftedEndpoints(t0, voi.bestShift);
  planner.setParams(shifted);
  assert.equal(planner.risk.anyHits, 66);
  assert.equal(planner.risk.samples, 400);
  assert.equal(formatRiskPct(planner.risk.overall, planner.risk.anyHits, planner.risk.samples), '16.5%');

  // Explicit review -> Cancel review -> advance clock -> verify zero excavation, zero score, unchanged trench & budget
  const preTrench = structuredClone(planner.state);
  const preHoles = holes.remaining;
  execution.review();
  assert.equal(execution.reviewing, true);
  assert.equal(get('cancelcommit').hidden, false);
  assert.equal(get('commit').textContent, 'Confirm and excavate');

  get('cancelcommit').onclick();
  assert.equal(execution.reviewing, false);
  assert.equal(get('cancelcommit').hidden, true);
  assert.equal(get('commit').textContent, 'Commit excavation');
  execution.update(0);
  execution.update(6000);
  assert.equal(execution.run.phase, 'PLANNING');
  assert.equal(execution.run.snapshot, undefined);
  assert.equal(execution.run.report, undefined);
  assert.equal(holes.remaining, preHoles);
  assert.deepEqual(planner.state.a, preTrench.a);
  assert.deepEqual(planner.state.b, preTrench.b);

  // Confirming without fresh review must be a no-op
  execution.confirm();
  assert.equal(execution.run.phase, 'PLANNING');

  // Fresh review -> confirm -> advance to completion
  execution.review();
  assert.equal(execution.reviewing, true);
  execution.confirm();
  assert.equal(execution.excavatorInReach, false, 'Run A trench is out of excavator reach');
  execution.update(100);
  execution.update(2500);
  const boom = street.excavatorRig.group.getObjectByName('excavatorBoom');
  const idleBoomZ = 0.62;
  assert.ok(Math.abs(boom.rotation.z - idleBoomZ) < 1e-6, 'unreachable excavator stays parked in idle pose');
  execution.update(6000);
  assert.equal(execution.run.phase, 'COMPLETED');

  const r = execution.run.report;
  const b = breakdownOutcomes(r.outcomes);
  assert.equal(b.strikes + b.near + b.clear, lines.length);
  assert.equal(b.strikes, 0);
  assert.equal(b.near, 1);
  assert.equal(b.clear, 4);
  assert.equal(r.avoided, 5, 'legacy inclusive avoided field preserved in data contract');

  const fibre4 = r.outcomes.find((e) => e.id === 'fibre-4');
  assert.equal(fibre4.kind, 'near miss');
  assert.ok(fibre4.clearance > 0 && fibre4.clearance < 0.005, `expected tiny positive gap, got ${fibre4.clearance}`);
  assert.equal(formatClearance(fibre4.clearance, false), '<0.01 m');

  // Verify VR debrief matches desktop disjoint counts & exact risk %
  const vrMenu = createVRMenu({
    planner, holes, guidance: {}, execution, coverage,
    settings: { value: () => 0, adjust() {}, toggle() {} },
  });
  const vrView = vrMenu.view();
  assert.equal(vrView.rows[0], '0 strikes · 1 near miss · 4 clear');
  assert.match(vrView.rows[2], /16\.5%/);

  // Replay restores 5 holes, clears obs & risk
  execution.replay();
  assert.equal(holes.remaining, 5);
  assert.equal(holes.observations.length, 0);
  assert.equal(planner.risk, null);
  assert.equal(get('cancelcommit').hidden, true);

  execution.dispose();
  utils.dispose();
  street.dispose();
  lib.dispose();
});

test('v3.2.1: Run B raw count precision distinguishes fibre-4 (399/400) from fibre-2 (400/400)', () => {
  const { lines } = generateUtilities(1);
  const res = estimateRisk(prepareLines(lines), { a: { x: 0, z: -3.6 }, b: { x: 0, z: 3.6 }, width: 1.0, depth: 2.2 }, 400, mulberry32(42));
  const f4 = res.perLine.find((l) => l.id === 'fibre-4');
  const f2 = res.perLine.find((l) => l.id === 'fibre-2');
  assert.equal(f4.hits, 399);
  assert.equal(f2.hits, 400);
  assert.equal(formatRiskPct(f4.p, f4.hits, res.samples), '99.75%');
  assert.equal(formatRiskPct(f2.p, f2.hits, res.samples), '100%');
});

test('v3.2.1: pure full-road X-ray hides buried strata boxes while side cutaway and lens restore them', () => {
  const lib = createSurfaceLibrary();
  const { lines, coverage } = generateUtilities(1);
  const street = buildStreet(coverage, lines, lib);
  assert.equal(street.strataMeshes.filter((b) => b.visible).length, 0, 'solid street hides buried strata');
  street.setOpacity(0.25);
  assert.equal(street.strataMeshes.filter((b) => b.visible).length, 0, 'pure full-road X-ray hides buried strata');
  street.setXrayHideStrata(false);
  assert.equal(street.strataMeshes.filter((b) => b.visible).length, 5, 'A/B toggle restores strata in X-ray');
  street.setXrayHideStrata(true);
  assert.equal(street.strataMeshes.filter((b) => b.visible).length, 0);
  street.setLensActive(true);
  assert.equal(street.strataMeshes.filter((b) => b.visible).length, 5, 'localized lens restores strata');
  street.setLensActive(false);
  street.clip.constant = -4.2;
  street.syncCutaway();
  assert.equal(street.strataMeshes.filter((b) => b.visible).length, 5, 'cutaway side view keeps strata');
  street.clip.constant = 8;
  street.setOpacity(1);
  assert.equal(street.strataMeshes.filter((b) => b.visible).length, 0, 'returning to street restores clean state');
  street.dispose();
  lib.dispose();
});

test('v3.2.1: compact context label mode uses short ID pins on unselected lines and keeps active line detailed', () => {
  const { lines } = generateUtilities(1);
  const lib = createSurfaceLibrary();
  const utils = buildUtilityMeshes(lines, lib);
  utils.setContextCompact(true);
  utils.highlight('water-0');
  const w0 = utils.labels.find((l) => l.userData.utilityId === 'water-0');
  const s1 = utils.labels.find((l) => l.userData.utilityId === 'sewer-1');
  assert.equal(w0.userData.labelLines.length, 2, 'selected line stays detailed');
  assert.deepEqual(s1.userData.labelLines, ['sewer-1'], 'unselected line becomes compact ID pin');
  utils.setContextCompact(false);
  utils.highlight(null);
  assert.equal(s1.userData.labelLines.length, 2, 'leaving context restores detailed mode');
  utils.dispose();
  lib.dispose();
});
