import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Mesh, MeshBasicMaterial, Scene, Vector3 } from 'three';
import { generateUtilities } from '../src/utilities.js';
import { buildUtilityMeshes } from '../src/uncertainty.js';
import { observeAxis, queryBelief, weights } from '../src/belief.js';
import { describeUtilityDepth } from '../src/labels.js';
import { wireUI, formatUtilityCard } from '../src/ui.js';
import { createVRMenu } from '../src/vrpanel.js';
import { createTrenchPlanner } from '../src/trench.js';
import { createTestHoles } from '../src/testholes.js';
import { wireVoI } from '../src/voiview.js';

test('all five utilities have separated non-overlapping floating labels, leader lines and depth states without reading truth', () => {
  const { lines } = generateUtilities(1);
  const meshes = buildUtilityMeshes(lines);
  // Guard truth getters after mesh construction to ensure label refresh and depth formatting never read truth.
  const truths = lines.map(l => {
    const t = l.truth;
    Object.defineProperty(l, 'truth', { configurable: true, get() { throw new Error('truth read during labeling'); } });
    return t;
  });
  assert.equal(meshes.labels.length, 5);
  assert.equal(meshes.cores.length, 5);
  assert.equal(meshes.pickTargets.length, 10);

  lines.forEach((l, i) => {
    const sprite = meshes.labels[i];
    const [head, detail] = sprite.userData.labelLines;
    assert.equal(head, `${l.type.toUpperCase()} · ${l.id}`);
    assert.match(detail, new RegExp(`Grade ${l.quality}`));
    if (l.id === 'fibre-4') assert.match(detail, /Depth not recorded/);
    else assert.match(detail, /Recorded depth \d+\.\d{2} m/);

    // Label sits above its pipe estimate (not overlapping the pipe core).
    const q = queryBelief(l, sprite.position.x);
    assert.ok(sprite.position.y > q.y.estimated + l.radius + 0.25);
    assert.equal(sprite.userData.utilityId, l.id);
    assert.equal(meshes.cores[i].userData.utilityId, l.id);
  });

  // Verify pairwise 3D label separation to prevent overlap.
  for (let i = 0; i < meshes.labels.length; i++) {
    for (let j = i + 1; j < meshes.labels.length; j++) {
      const d = meshes.labels[i].position.distanceTo(meshes.labels[j].position);
      assert.ok(d > 2.5, `labels ${i} and ${j} too close: ${d}`);
    }
  }

  // Posterior vertical update shifts label depth from Recorded/Unknown to Estimated.
  observeAxis(lines[0].belief.y, weights(lines[0].belief.xs, -4.5), 0.25);
  observeAxis(lines[4].belief.y, weights(lines[4].belief.xs, 1.5), -0.15);
  meshes.refresh();
  assert.match(meshes.labels[0].userData.labelLines[1], /Estimated depth \d+\.\d{2} m/);
  assert.match(meshes.labels[4].userData.labelLines[1], /Estimated depth \d+\.\d{2} m/);

  // Selection highlight emphasizes both solid core and its label.
  meshes.highlight('water-0');
  assert.ok(meshes.labels[0].scale.x > meshes.labels[1].scale.x);
  assert.equal(meshes.labels[0].material.opacity, 1);
  assert.ok(meshes.labels[1].material.opacity < 1);
  meshes.highlight(null);
  assert.equal(meshes.labels[0].scale.x, meshes.labels[1].scale.x);
  assert.equal(meshes.labels[1].material.opacity, 1);

  lines.forEach((l, i) => Object.defineProperty(l, 'truth', { value: truths[i] }));
  meshes.dispose();
});

test('describeUtilityDepth distinguishes recorded, estimated and unrecorded states', () => {
  const { lines } = generateUtilities(1);
  const water = lines[0], fibreMissing = lines[4];
  assert.equal(describeUtilityDepth(water, queryBelief(water, 0)).state, 'recorded');
  assert.equal(describeUtilityDepth(fibreMissing, queryBelief(fibreMissing, 0)).detail, 'Depth not recorded');
  observeAxis(water.belief.y, weights(water.belief.xs, 0), 0.18);
  const est = describeUtilityDepth(water, queryBelief(water, 0));
  assert.equal(est.state, 'estimated');
  assert.match(est.detail, /Estimated depth .*recorded/);
});

test('legend renders matching colors, grades and depth status, and VR panel displays selected utility card', (t) => {
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, { innerHTML: '', parentElement: {}, value: '1', checked: false });
    return elements.get(id);
  };
  globalThis.document = { getElementById: get };
  globalThis.window = new EventTarget();
  t.after(() => { delete globalThis.document; delete globalThis.window; });

  const { lines, coverage } = generateUtilities(1);
  const ui = wireUI({ overlay: { visible: true }, clip: { constant: 8 }, setOpacity() {}, shells: [], truths: [], lines });
  const legendHtml = get('legend').innerHTML;
  for (const l of lines) {
    assert.ok(legendHtml.includes(l.id));
    assert.ok(legendHtml.includes(`#${l.color.toString(16).padStart(6, '0')}`));
    assert.ok(legendHtml.includes(`Grade ${l.quality}`));
  }
  assert.ok(legendHtml.includes('Depth not recorded'));
  ui.renderLegend('sewer-1');
  assert.ok(get('legend').innerHTML.includes('legend-item active'));

  let cleared = false;
  let current = formatUtilityCard(lines[4]);
  const menu = createVRMenu({
    planner: { state: { a: null, b: null, mode: null, width: 1, depth: 1.5 }, risk: null, locked: false },
    holes: { remaining: 5 },
    guidance: {},
    execution: { run: { phase: 'PLANNING' } },
    coverage,
    settings: {},
    inspect: () => current,
    onSelectUtility: v => { if (v === null) { cleared = true; current = null; } },
  });
  const view = menu.view();
  assert.equal(view.title, 'FIBRE · fibre-4');
  assert.ok(view.rows.includes('Depth not recorded'));
  assert.ok(menu.activate('clearSelect'));
  assert.equal(cleared, true);
  assert.match(menu.view().title, /Inspect/);
});

test('distance-aware label decluttering scales moderately, hides behind buildings and fades far labels', () => {
  const { lines } = generateUtilities(1);
  const meshes = buildUtilityMeshes(lines);
  meshes.updateLabels(new Vector3(0, 8, 8));
  const nearScale = meshes.labels[0].scale.x;
  assert.ok(nearScale > 0 && meshes.labels[0].visible);

  // Building wall between camera (z=18, y=2) and road hides occluded labels.
  const wall = new Mesh(new BoxGeometry(30, 8, 4), new MeshBasicMaterial());
  wall.position.set(0, 4, 12);
  wall.updateMatrixWorld(true);
  meshes.updateLabels(new Vector3(0, 2, 18), [wall]);
  assert.equal(meshes.labels[0].visible, false);
  wall.geometry.dispose();
  wall.material.dispose();

  meshes.updateLabels(new Vector3(0, 20, 45));
  assert.equal(meshes.labels[0].visible, false);
  meshes.dispose();
});

test('test-hole inspection card, panel collapse, and Apply Best Plan comparison/cancel work cleanly', async (t) => {
  const elements = new Map();
  const classes = new Set();
  const get = id => {
    if (!elements.has(id)) {
      elements.set(id, {
        id, innerHTML: '', textContent: '', value: '0.1', checked: false, hidden: false, disabled: false,
        parentElement: {},
        classList: { toggle(name) { if (classes.has(name)) { classes.delete(name); return false; } classes.add(name); return true; } },
        setAttribute() {},
      });
    }
    return elements.get(id);
  };
  globalThis.document = { getElementById: get };
  globalThis.window = new EventTarget();
  t.after(() => { delete globalThis.document; delete globalThis.window; });

  const { lines } = generateUtilities(1);
  const scene = new Scene();
  const planner = createTrenchPlanner({ scene, dom: new EventTarget(), lines });
  const holes = createTestHoles({ scene, lines, planner, utils: { refresh() {} } });
  wireUI({ overlay: { visible: true }, clip: { constant: 8 }, setOpacity() {}, shells: [], truths: [], lines });

  // Panel collapse toggle
  get('paneltoggle').onclick();
  assert.equal(classes.has('collapsed'), true);
  assert.equal(get('paneltoggle').textContent, 'Controls');
  get('paneltoggle').onclick();
  assert.equal(classes.has('collapsed'), false);

  // Test holes: one hit and one miss
  planner.dig(lines[0].truth[4]);
  planner.dig({ x: 20, z: 7.5 });
  assert.equal(holes.pickTargets.length, 6);
  const hitCard = holes.describeHole(0);
  const missCard = holes.describeHole(1);
  assert.match(hitCard.title, /TEST HOLE #1/);
  assert.match(hitCard.rows.join(' '), /observation\(s\) recorded/);
  assert.match(missCard.rows.join(' '), /No modeled utility detected/);
  holes.highlight(0);

  // VoI before-and-after comparison & cancel
  const voi = wireVoI({
    scene, planner, lines, holes,
    calculate: async () => ({ bestShift: 1, currentLoss: 4.5, bestLoss: 1.2, results: [{ x: 0, z: 2, net: 0.8, voi: 0.9 }] }),
  });
  planner.setParams({ a: { x: -2, z: 0 }, b: { x: 2, z: 0 } });
  await get('suggest').onclick();
  assert.equal(get('plancompare').hidden, false);
  assert.match(get('plancompare').innerHTML, /Current plan.*Recommended.*Model-based decision aid/);
  assert.equal(get('cancelplan').disabled, false);

  const before = structuredClone(planner.state);
  get('cancelplan').onclick();
  assert.deepEqual(planner.state, before);
  assert.equal(get('plancompare').hidden, true);
  assert.equal(get('applyplan').disabled, true);
  assert.equal(voi.result, undefined);

  holes.dispose();
});
