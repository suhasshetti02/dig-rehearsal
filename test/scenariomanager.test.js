import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import {
  SCHEMA_VERSION,
  MAX_IMPORT_BYTES,
  buildDefaultScenario,
  buildUtilityLine,
  clearScenarioStorage,
  exportScenarioJSON,
  importScenarioJSON,
  loadScenarioFromStorage,
  parseWaypointsText,
  saveScenarioToStorage,
  validateUtilityInput,
} from '../src/scenarioschema.js';
import { wireScenarioManager } from '../src/scenariomanager.js';
import { buildUtilityMeshes } from '../src/uncertainty.js';
import { buildStreet } from '../src/street.js';
import { createTrenchPlanner } from '../src/trench.js';
import { createTestHoles } from '../src/testholes.js';
import { createSectionView } from '../src/sectionview.js';
import { wireExcavation } from '../src/excavationview.js';
import { estimateRisk, prepareLines } from '../src/risk.js';
import { computeVoI } from '../src/voi.js';
import { mulberry32 } from '../src/utilities.js';
import { cholesky, makeBelief, observeAxis, queryBelief, weights } from '../src/belief.js';
import { escapeHtml } from '../src/ui.js';

function makeDom(t) {
  const elements = new Map();
  const makeCtx = () => ({
    font: '', fillStyle: '', strokeStyle: '', lineWidth: 1,
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
    moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, setLineDash() {},
    measureText(s) { return { width: s.length * 7 }; },
    clearRect() {}, fillRect() {}, fillText() {}, fill() {}, strokeRect() {},
  });
  const get = id => {
    if (!elements.has(id)) {
      elements.set(id, {
        id, value: '', valueAsNumber: 0.25, defaultValue: '0.25',
        checked: false, hidden: false, disabled: false, textContent: '',
        innerHTML: '', selectedIndex: 0, options: [],
        classList: { toggle() {} },
        getContext: makeCtx,
        add(opt) { this.options.push(opt); },
        setAttribute() {},
      });
    }
    return elements.get(id);
  };
  globalThis.document = {
    getElementById: get,
    createElement: () => ({ width: 0, height: 0, href: '', download: '', click() {}, remove() {}, getContext: makeCtx }),
    body: { appendChild() {} },
  };
  globalThis.Option = class { constructor(text, value) { this.text = text; this.value = value; } };
  globalThis.window = new EventTarget();
  const store = new Map();
  globalThis.localStorage = {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  };
  t.after(() => {
    delete globalThis.document;
    delete globalThis.Option;
    delete globalThis.window;
    delete globalThis.localStorage;
  });
  return { get, store };
}

test('utility validation rejects malformed inputs, HTML IDs, duplicates, and out-of-bounds coordinates', () => {
  const seen = new Set(['water-0']);
  assert.equal(validateUtilityInput({
    id: '<script>alert(1)</script>', type: 'water', quality: 'C', diameter: 0.24,
    depthAvailable: true, depth: 1.2, waypoints: [{ x: -10, z: 0 }, { x: 10, z: 0 }],
  }, seen).ok, false);

  assert.equal(validateUtilityInput({
    id: 'water-0', type: 'water', quality: 'C', diameter: 0.24,
    depthAvailable: true, depth: 1.2, waypoints: [{ x: -10, z: 0 }, { x: 10, z: 0 }],
  }, seen).ok, false);

  assert.equal(validateUtilityInput({
    id: 'gas-1', type: 'gas', quality: 'C', diameter: 0.24,
    depthAvailable: true, depth: 1.2, waypoints: [{ x: -10, z: 0 }, { x: 10, z: 0 }],
  }).ok, false);

  assert.equal(validateUtilityInput({
    id: 'u1', type: 'water', quality: 'C', diameter: 0,
    depthAvailable: true, depth: 1.2, waypoints: [{ x: -10, z: 0 }, { x: 10, z: 0 }],
  }).ok, false);

  assert.equal(validateUtilityInput({
    id: 'u1', type: 'water', quality: 'C', diameter: 0.24,
    depthAvailable: true, depth: 1.2, waypoints: [{ x: 2, z: -3 }, { x: 2, z: 3 }],
  }).ok, false);

  assert.equal(validateUtilityInput({
    id: 'u1', type: 'water', quality: 'C', diameter: 0.24,
    depthAvailable: true, depth: 1.2, waypoints: [{ x: -35, z: 0 }, { x: 10, z: 0 }],
  }).ok, false);

  const valid = validateUtilityInput({
    id: 'custom-water', type: 'water', quality: 'B', diameter: 0.3,
    depthAvailable: false, sigma: 0.25,
    waypoints: [{ x: 12, z: 1.5 }, { x: -12, z: 1.0 }],
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.spec.radius, 0.15);
  assert.equal(valid.spec.waypoints[0].x, -12);
  assert.deepEqual(parseWaypointsText('-4, 1.2; 6, -0.5'), [{ x: -4, z: 1.2 }, { x: 6, z: -0.5 }]);
});

test('JSON export hides hidden truth and transactional import rejects malformed/oversized payloads', () => {
  const def = buildDefaultScenario(1);
  const exported = exportScenarioJSON({ name: def.name, seed: def.seed, lines: def.lines, coverage: def.coverage });
  assert.equal(exported.schemaVersion, SCHEMA_VERSION);
  assert.equal(exported.utilities.length, 5);
  assert.equal(exported.utilities.some(u => 'truth' in u || 'belief' in u), false);
  assert.equal(exported.utilities[4].depthAvailable, false);
  assert.equal('depth' in exported.utilities[4], false);

  const jsonText = JSON.stringify(exported);
  const reimportedA = importScenarioJSON(jsonText);
  const reimportedB = importScenarioJSON(jsonText);
  assert.equal(reimportedA.ok, true);
  assert.deepEqual(reimportedA.scenario.lines.map(l => l.truth), reimportedB.scenario.lines.map(l => l.truth));

  // Malformed imports are cleanly rejected
  assert.equal(importScenarioJSON('{bad json').ok, false);
  assert.equal(importScenarioJSON({ ...exported, schemaVersion: 99 }).ok, false);
  assert.equal(importScenarioJSON({ ...exported, utilities: [] }).ok, false);
  assert.equal(importScenarioJSON('x'.repeat(MAX_IMPORT_BYTES + 10)).ok, false);
});

test('custom scenario integrates end-to-end with meshes, risk, test holes, VoI, section, and excavation', async (t) => {
  const { get, store } = makeDom(t);
  const def = buildDefaultScenario(1);
  const state = { ...def, defaultSeed: 1, lines: [...def.lines], coverage: [...def.coverage] };
  const scene = new Scene();
  const utils = buildUtilityMeshes(state.lines);
  scene.add(utils.group);
  const planner = createTrenchPlanner({ scene, dom: new EventTarget(), lines: state.lines, seed: state.seed });
  const holes = createTestHoles({ scene, lines: state.lines, planner, utils });
  const execution = wireExcavation({ scene, planner, lines: state.lines, coverage: state.coverage, holes, truths: utils.truths, lens: { excavate() {} } });
  const section = createSectionView({ scene, planner, lines: state.lines, shells: utils.shells, coverage: state.coverage, execution });

  let appliedCount = 0;
  const mgr = wireScenarioManager({
    state,
    isLocked: () => execution.run.phase !== 'PLANNING',
    onApplyScenario: (next) => {
      appliedCount++;
      state.lines.splice(0, state.lines.length, ...next.lines);
      state.coverage.splice(0, state.coverage.length, ...next.coverage);
      state.name = next.name;
      state.seed = next.seed;
      state.isCustom = !!next.isCustom;
      utils.setLines(state.lines);
      holes.reset();
      planner.reset(next.seed);
      section.syncUtilities();
    },
  });

  // Add a custom utility via the form
  get('utilAddOpen').onclick();
  assert.equal(get('utilityForm').hidden, false);
  get('utilId').value = 'custom-pipe';
  get('utilType').value = 'power';
  get('utilDiameter').value = '0.2';
  get('utilUnknownDepth').checked = false;
  get('utilDepth').value = '1.1';
  get('utilGrade').value = 'B';
  get('utilSigma').value = '0.25';
  get('utilStartX').value = '-20';
  get('utilStartZ').value = '0';
  get('utilEndX').value = '20';
  get('utilEndZ').value = '0';
  get('utilMidpoints').value = '0, 0.2';
  get('utilityForm').onsubmit({ preventDefault() {} });

  assert.equal(appliedCount, 1);
  assert.equal(state.lines.length, 6);
  assert.equal(utils.cores.length, 6);
  assert.equal(scene.children.includes(utils.group), true);
  assert.equal(get('sectionutility').options.length, 6);
  assert.ok(store.size > 0);

  // Verify localStorage persistence restores custom scenario without exposing truth in storage
  const persisted = loadScenarioFromStorage(globalThis.localStorage);
  assert.ok(persisted);
  assert.equal(persisted.lines.length, 6);
  assert.equal(store.get('dig-rehearsal:scenario:v1').includes('"truth"'), false);

  // Risk, test holes, VoI, section, and excavation include the new utility
  planner.setParams({ a: { x: 0, z: -2 }, b: { x: 0, z: 2 }, width: 1, depth: 1.5 });
  assert.equal(planner.risk.perLine.length, 6);
  assert.ok(planner.risk.perLine.some(p => p.id === 'custom-pipe' && p.p > 0.5));

  const voiRes = await computeVoI({ lines: state.lines, trench: planner.state });
  assert.ok(voiRes.results.length > 0);

  section.open(true);
  assert.equal(section.visible, true);

  planner.dig(state.lines[5].truth[2]);
  assert.equal(holes.remaining, 4);

  // Lock during excavation prevents editing/importing
  execution.review();
  execution.confirm();
  assert.equal(mgr.importText(JSON.stringify(exportScenarioJSON({ name: 'x', seed: 1, lines: def.lines, coverage: def.coverage }))), false);
  execution.update(100);
  execution.update(5200);
  assert.equal(execution.run.phase, 'COMPLETED');
  assert.equal(execution.run.report.outcomes.length, 6);

  // Replay unlocks editing, and deleting all utilities leaves section safe
  execution.replay();
  mgr.render();
  const zeroLines = [];
  const street0 = buildStreet(state.coverage, zeroLines);
  assert.ok(street0.group);
  street0.dispose();

  const emptySection = createSectionView({ scene, planner, lines: [], shells: [], coverage: state.coverage, execution });
  planner.setParams({ a: { x: -2, z: 0 }, b: { x: 2, z: 0 }, width: 1, depth: 1.5 });
  assert.doesNotThrow(() => emptySection.open(true));
  emptySection.dispose();

  // Save/clear storage helpers
  assert.equal(saveScenarioToStorage(globalThis.localStorage, exportScenarioJSON({ name: 't', seed: 1, lines: def.lines, coverage: def.coverage })), true);
  assert.equal(clearScenarioStorage(globalThis.localStorage), true);
  assert.equal(loadScenarioFromStorage(globalThis.localStorage), null);

  section.dispose();
  execution.dispose();
  holes.dispose();
  utils.dispose();
});

test('belief numerical safeguards, street short-path covers, and HTML escaping hold', () => {
  const b = makeBelief([-10, 0, 10], 0.5);
  const h = weights(b.xs, 0);
  for (let i = 0; i < 25; i++) observeAxis(b.z, h, 0.2);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      assert.ok(Math.abs(b.z.P[i][j] - b.z.P[j][i]) < 1e-15);
    }
  }
  assert.doesNotThrow(() => cholesky(b.z.P));
  assert.throws(() => cholesky([[1, 2], [2, 1]]), /positive semidefinite/);
  assert.throws(() => makeBelief([0, 0], 0.5), /strictly increasing/);

  const line = buildUtilityLine({
    id: 'short-sewer', type: 'sewer', quality: 'C', diameter: 0.4, radius: 0.2,
    depthAvailable: true, depth: 2.0, sigma: 0.5, waypoints: [{ x: -2, z: 0 }, { x: 2, z: 0 }],
  }, 3, 0);
  assert.equal(line.recorded.length, 2);
  const q = queryBelief(line, 0);
  assert.ok(q && q.z.sd > 0);
  const street = buildStreet([], [line]);
  street.dispose();

  assert.equal(escapeHtml('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
});

test('Monte Carlo overall probability uses union rather than additive sum', () => {
  const lineA = buildUtilityLine({
    id: 'a', type: 'water', quality: 'B', diameter: 0.3, radius: 0.15,
    depthAvailable: true, depth: 1.0, sigma: 0.4, waypoints: [{ x: -10, z: 0 }, { x: 10, z: 0 }],
  }, 1, 0);
  const lineB = buildUtilityLine({
    id: 'b', type: 'power', quality: 'B', diameter: 0.3, radius: 0.15,
    depthAvailable: true, depth: 1.0, sigma: 0.4, waypoints: [{ x: -10, z: 0 }, { x: 10, z: 0 }],
  }, 1, 1);
  const trench = { a: { x: 0, z: -2 }, b: { x: 0, z: 2 }, width: 2, depth: 2 };
  const risk = estimateRisk(prepareLines([lineA, lineB]), trench, 400, mulberry32(42));
  assert.ok(risk.overall <= 1 && risk.overall >= Math.max(risk.perLine[0].p, risk.perLine[1].p));
});
