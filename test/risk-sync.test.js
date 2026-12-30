import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { generateUtilities } from '../src/utilities.js';
import { createTrenchPlanner } from '../src/trench.js';
import { wireTrenchUI } from '../src/trenchui.js';
import { createTestHoles } from '../src/testholes.js';
import { wireVoI } from '../src/voiview.js';
import { wireExcavation } from '../src/excavationview.js';
import { estimateRisk, prepareLines } from '../src/risk.js';
import { mulberry32 } from '../src/utilities.js';
import { shiftedEndpoints } from '../src/scenario.js';

function createDomHarness() {
  const elements = new Map();
  const get = (id) => {
    if (!elements.has(id)) {
      elements.set(id, {
        value: id === 'hcost' ? '0.1' : id === 'near' ? '0.25' : '1.5',
        valueAsNumber: id === 'near' ? 0.25 : 1.5,
        defaultValue: id === 'twidth' ? '1' : id === 'tdepth' ? '1.5' : id === 'hcost' ? '0.1' : '0.25',
        innerHTML: '',
        textContent: '',
        disabled: false,
        hidden: false,
        checked: false,
      });
    }
    return elements.get(id);
  };
  globalThis.document = { getElementById: get };
  globalThis.window = new EventTarget();
  return { get };
}

function setupFullSystem(seed = 1, customCalc = null) {
  const { get } = createDomHarness();
  const scene = new Scene();
  const { lines, coverage } = generateUtilities(seed);
  const planner = createTrenchPlanner({ dom: new EventTarget(), scene, lines, seed });
  wireTrenchUI(planner, coverage);

  const stripEvents = [];
  const changeSnapshots = [];
  planner.onChange(() => {
    changeSnapshots.push({
      revision: planner.revision,
      riskDuringChange: planner.risk,
      calculatingDuringChange: planner.calculating,
    });
  });
  planner.subscribeResult((r) => {
    stripEvents.push({
      revision: planner.revision,
      matches: Boolean(r && r.revision === planner.revision),
      overall: r ? r.overall : null,
      calculating: planner.calculating,
    });
  });

  const holes = createTestHoles({ scene, planner, lines, utils: { refresh() {} } });
  const calculate = customCalc ?? (async ({ trench }) => {
    const plan = shiftedEndpoints(trench, -1);
    const prepared = prepareLines(lines);
    const curr = estimateRisk(prepared, trench, 400, mulberry32(42));
    const rec = estimateRisk(prepared, { ...trench, ...plan }, 400, mulberry32(42));
    return {
      bestShift: -1,
      currentLoss: 7.04,
      bestLoss: 0.58,
      results: [{ x: -4.1, z: 3.0, voi: 0.19, net: 0.09 }],
      _expectedCurr: curr.overall,
      _expectedRec: rec.overall,
    };
  });
  const voi = wireVoI({ scene, planner, lines, holes, calculate });
  const execution = wireExcavation({
    scene, planner, lines, coverage, holes, truths: [],
    lens: { excavate() {} },
  });
  return { get, scene, lines, coverage, planner, holes, voi, execution, stripEvents, changeSnapshots };
}

test('v2.1: risk is invalidated BEFORE onChange listeners run, preventing stale strip reads', () => {
  const sys = setupFullSystem(1);
  assert.equal(sys.planner.setParams({ a: { x: -4, z: 1.5 }, b: { x: 4, z: 2.2 }, width: 1, depth: 1.5 }), true);
  const firstRisk = sys.planner.risk;
  assert.ok(firstRisk);
  assert.equal(sys.changeSnapshots.at(-1).riskDuringChange, null);
  assert.equal(sys.changeSnapshots.at(-1).calculatingDuringChange, true);
  assert.equal(sys.stripEvents.at(-1).matches, true);
  assert.equal(sys.stripEvents.at(-1).overall, firstRisk.overall);

  // Positive test-hole observation advances belief revision and invalidates prior risk before onChange.
  sys.planner.dig({ x: 4.1, z: 0.7 });
  assert.ok(sys.planner.revision.belief > 0);
  assert.equal(sys.changeSnapshots.at(-1).riskDuringChange, null);
  assert.equal(sys.changeSnapshots.at(-1).calculatingDuringChange, true);
  assert.equal(sys.stripEvents.at(-1).matches, true);
  assert.equal(sys.stripEvents.at(-1).overall, sys.planner.risk.overall);
  assert.notEqual(sys.planner.risk.revision, firstRisk.revision);
  assert.equal(sys.planner.lock(firstRisk), false, 'stale risk must be rejected by lock()');

  sys.execution.dispose();
  sys.holes.dispose();
});

test('v2.1: trenchui shows Calculating... and Risk unavailable safely for stale/missing revisions', () => {
  const { get } = createDomHarness();
  let cb = null;
  let state = { a: { x: -2, z: 0 }, b: { x: 2, z: 0 }, width: 1, depth: 1.5, mode: null };
  let calculating = true;
  const rev = Object.freeze({ scenario: Symbol(), seed: 1, trench: 2, belief: 0, holes: 0 });
  wireTrenchUI({
    state,
    get calculating() { return calculating; },
    get revision() { return rev; },
    onResult: (fn) => { cb = fn; },
  }, []);

  cb(null);
  assert.equal(get('risk').textContent, 'Calculating...');

  calculating = false;
  cb({ overall: 0.9, perLine: [], revision: Object.freeze({ ...rev, trench: 1 }) });
  assert.equal(get('risk').textContent, 'Risk unavailable');

  cb({ overall: 0.17, perLine: [{ id: 'fibre-4', p: 0.17 }], revision: rev });
  assert.match(get('risk').innerHTML, /Mapped strike risk: 17%/);
});

test('v2.1: continuous end-to-end workflow preserves scenario, exact applied endpoints, snapshot, debrief and replay', async () => {
  const sys = setupFullSystem(1);
  const scenarioSym = sys.planner.revision.scenario;

  // 1-2. Plan original trench
  assert.equal(sys.planner.setParams({ a: { x: -4, z: 1.5 }, b: { x: 4, z: 2.2 }, width: 1, depth: 1.5 }), true);
  const origRisk = sys.planner.risk;
  assert.equal(Math.round(origRisk.overall * 100), 90);

  // 3. Place positive test hole at (4.1, 0.7) -> posterior risk recalculates to 100%
  sys.planner.dig({ x: 4.1, z: 0.7 });
  const postHoleRisk = sys.planner.risk;
  assert.equal(Math.round(postHoleRisk.overall * 100), 100);
  assert.equal(sys.stripEvents.at(-1).overall, postHoleRisk.overall);

  // 4. Generate VoI guidance & verify comparison matches authoritative risk
  await sys.get('suggest').onclick();
  assert.match(sys.get('plancompare').innerHTML, /Mapped risk 100%/);
  assert.match(sys.get('plancompare').innerHTML, /Mapped risk 16\.5%/);
  const expectedApplied = shiftedEndpoints(sys.planner.state, -1);

  // 5. Apply best plan -> old risk invalidated, new risk matches preview (17%) & endpoints match exactly
  sys.get('applyplan').onclick();
  assert.equal(sys.changeSnapshots.at(-1).riskDuringChange, null);
  assert.deepEqual(sys.planner.state.a, expectedApplied.a);
  assert.deepEqual(sys.planner.state.b, expectedApplied.b);
  assert.equal(Math.round(sys.planner.risk.overall * 100), 17);
  assert.equal(sys.stripEvents.at(-1).overall, sys.planner.risk.overall);
  assert.match(sys.get('risk').innerHTML, /Mapped strike risk: 16\.5%/);

  // 6. Commit exact applied trench & verify immutable snapshot agreement
  const appliedRisk = sys.planner.risk;
  sys.execution.review();
  sys.execution.confirm();
  const snap = sys.execution.run.snapshot;
  assert.deepEqual(snap.trench.a, expectedApplied.a);
  assert.deepEqual(snap.trench.b, expectedApplied.b);
  assert.equal(snap.risk.overall, appliedRisk.overall);

  // 7. Complete excavation & confirm debrief corresponds to the applied trench
  sys.execution.update(0);
  sys.execution.update(5500);
  assert.equal(sys.execution.run.phase, 'COMPLETED');
  assert.match(sys.get('debrief').textContent, /Mapped strike risk at commit: 16\.5%/);
  assert.match(sys.get('debrief').textContent, /Test holes: 1 used, 4 left/);

  // 8. Replay resets revision, holes, risk & UI cleanly
  sys.execution.replay();
  assert.equal(sys.execution.run.phase, 'PLANNING');
  assert.equal(sys.holes.remaining, 5);
  assert.equal(sys.planner.risk, null);
  assert.equal(sys.get('risk').textContent, '');
  assert.notEqual(sys.planner.revision.scenario, scenarioSym);

  sys.execution.dispose();
  sys.holes.dispose();
});
