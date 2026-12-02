import test from 'node:test';
import assert from 'node:assert/strict';
import { FrontSide, DoubleSide, Scene } from 'three';
import { generateUtilities } from '../src/utilities.js';
import { buildStreet } from '../src/street.js';
import { buildUtilityMeshes } from '../src/uncertainty.js';
import { createLens } from '../src/lens.js';
import { wireUI } from '../src/ui.js';
import { createVRMenu } from '../src/vrpanel.js';
import { createTrenchPlanner } from '../src/trench.js';
import { createSectionView } from '../src/sectionview.js';
import { wireExcavation } from '../src/excavationview.js';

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
        value: '1', valueAsNumber: 0.25, defaultValue: '0.25',
        checked: false, hidden: false, disabled: false, textContent: '',
        innerHTML: '', selectedIndex: 0, options: [],
        getContext: makeCtx,
        add(opt) { this.options.push(opt); },
        setAttribute() {},
      });
    }
    return elements.get(id);
  };
  globalThis.document = {
    getElementById: get,
    createElement: () => ({ width: 0, height: 0, getContext: makeCtx }),
  };
  globalThis.Option = class { constructor(text, value) { this.text = text; this.value = value; } };
  globalThis.window = new EventTarget();
  t.after(() => {
    delete globalThis.document;
    delete globalThis.Option;
    delete globalThis.window;
  });
  return get;
}

test('underground render order layers coverage, utility cores, shells and truth deterministically', (t) => {
  makeDom(t);
  const { lines, coverage } = generateUtilities(1);
  const street = buildStreet(coverage, lines);
  const utils = buildUtilityMeshes(lines);
  const patches = street.overlay.children.filter(o => o.isMesh);
  const cores = utils.group.children.filter(o => o.isMesh && !utils.shells.includes(o));

  assert.ok(patches.every(p => p.renderOrder === 1 && p.material.opacity === 0.18));
  assert.ok(cores.every(c => !c.material.transparent && c.material.opacity === 1 && c.material.depthWrite && c.material.emissiveIntensity > 0));
  assert.ok(utils.shells.every(s => s.renderOrder === 4 && s.material.transparent && !s.material.depthWrite && s.material.opacity === 0.09));
  assert.ok(utils.truths.every(tr => tr.renderOrder === 5));

  // Translucent X-ray mode culls interior backfaces and tones down coverage patches.
  street.setSee(true);
  assert.ok(street.mats.every(m => m.side === FrontSide));
  assert.ok(patches.every(p => p.material.opacity === 0.06));
  street.setSee(false);
  assert.ok(street.mats.every(m => m.side === DoubleSide));
  assert.ok(patches.every(p => p.material.opacity === 0.18));

  // Orbiting below ground automatically fades soil/field without erasing user opacity preference.
  street.setBelowGround(true);
  assert.ok(street.mats.every(m => m.transparent && m.opacity <= 0.14 && m.side === FrontSide));
  assert.ok(patches.every(p => p.material.opacity === 0.06));
  street.setBelowGround(false);
  assert.ok(street.mats.every(m => !m.transparent && m.opacity === 1 && m.side === DoubleSide));
  assert.ok(patches.every(p => p.material.opacity === 0.18));

  // Cutaway cap tracks clip.constant inside (-8, 8) and hides at outer street bounds.
  const capGroup = street.group.children.find(c => c.isGroup && c.children.length === 5);
  assert.ok(capGroup);
  assert.equal(capGroup.visible, false);
  street.clip.constant = -4.2;
  street.syncCutaway();
  assert.equal(capGroup.visible, true);
  assert.ok(Math.abs(capGroup.position.z - (-4.202)) < 1e-6);
  assert.ok(patches.every(p => p.material.opacity === 0.06));
  street.clip.constant = 8;
  street.syncCutaway();
  assert.equal(capGroup.visible, false);

  // Utility highlight emphasizes selected core and subordinates others.
  utils.highlight(lines[0].id);
  assert.ok(cores[0].material.emissiveIntensity > cores[1].material.emissiveIntensity);
  assert.ok(utils.shells[0].material.opacity > utils.shells[1].material.opacity);
  utils.highlight(null);
  assert.equal(cores[0].material.emissiveIntensity, cores[1].material.emissiveIntensity);

  utils.dispose();
  street.dispose();
});

test('X-ray lens surface ring scales smoothly down to minimum radius, tracks depth beacon and disposes cleanly', (t) => {
  makeDom(t);
  const scene = new Scene();
  const { lines, coverage } = generateUtilities(1);
  let selectedId = 'init';
  const lens = createLens([], scene, coverage, () => {}, id => { selectedId = id; });
  lens.setLines([lines[0]]);

  const ring = scene.children.find(o => o.isMesh && o.geometry.type === 'RingGeometry');
  const gauge = scene.children.find(o => o.isGroup);
  const beacon = gauge.children.find(o => o.isMesh && o.geometry.type === 'SphereGeometry');
  const sprite = scene.children.find(o => o.isSprite);
  assert.ok(ring && gauge && beacon && sprite);
  assert.equal(gauge.children.filter(o => o.isSprite).length, 6); // 0.5 .. 3.0 m ticks

  // Minimum lens radius (0.8 m) still produces a visible surface aperture ring.
  lens.radius = 0.8;
  lens.show({ x: lines[0].recorded[4].x, z: lines[0].recorded[4].z });
  assert.equal(ring.visible, true);
  assert.ok(ring.scale.x > 0.5);
  assert.equal(beacon.visible, true);
  assert.equal(selectedId, lines[0].id);
  assert.ok(sprite.position.z < lines[0].recorded[4].z); // label offset clear of aperture center
  assert.equal(beacon.material.color.getHex(), lines[0].color);
  assert.ok(Math.abs(beacon.position.y - lines[0].recorded[4].y) < 1e-6);

  // Away from any modeled utility, depth beacon hides cleanly.
  lens.show({ x: 0, z: 7.5 });
  assert.equal(beacon.visible, false);
  assert.equal(selectedId, null);

  lens.hide();
  assert.equal(ring.visible, false);
  assert.equal(gauge.visible, false);
  assert.doesNotThrow(() => lens.dispose());
});

test('opacity slider syncs X-ray checkbox and VR inspection settings expose X-ray toggle', (t) => {
  const get = makeDom(t);
  const { lines, coverage } = generateUtilities(1);
  let lastOpacity = 1;
  wireUI({
    overlay: { visible: true },
    clip: { constant: 8 },
    setOpacity: v => { lastOpacity = v; },
    shells: [], truths: [], lines,
  });

  get('opacity').oninput({ target: { value: '0.3' } });
  assert.equal(lastOpacity, 0.3);
  assert.equal(get('xray').checked, true);

  get('opacity').oninput({ target: { value: '1' } });
  assert.equal(lastOpacity, 1);
  assert.equal(get('xray').checked, false);

  let toggled = '';
  const menu = createVRMenu({
    planner: { state: { a: null, b: null, mode: null, width: 1, depth: 1.5 }, risk: null, locked: false },
    holes: { remaining: 5 },
    guidance: {},
    execution: { run: { phase: 'PLANNING' } },
    coverage,
    settings: {
      value: id => id === 'coverage' || id === 'shells',
      adjust() {},
      toggle: id => { toggled = id; },
    },
  });
  assert.ok(menu.activate('view'));
  assert.ok(menu.view().actions.some(a => a.id === 'xray'));
  assert.ok(menu.activate('xray'));
  assert.equal(toggled, 'xray');
});

test('3D cross-section sheet includes world-space border frame and disposes cleanly', (t) => {
  makeDom(t);
  const scene = new Scene();
  const { lines, coverage } = generateUtilities(1);
  const utils = buildUtilityMeshes(lines);
  const planner = createTrenchPlanner({ scene, dom: new EventTarget(), lines });
  planner.setParams({ a: { x: -4, z: 0 }, b: { x: 4, z: 0 }, width: 1, depth: 1.5 });
  const execution = wireExcavation({ scene, planner, lines, coverage, holes: { reset() {}, observations: [], remaining: 5 }, truths: utils.truths, lens: { excavate() {} } });
  let sectionSelected = null;
  const section = createSectionView({ scene, planner, lines, shells: utils.shells, coverage, execution, onSelect: id => { sectionSelected = id; } });

  const sheet = scene.children.find(o => o.isMesh && o.geometry.type === 'PlaneGeometry');
  assert.ok(sheet);
  assert.equal(sheet.children.length, 1);
  assert.equal(sheet.children[0].isLineLoop, true);

  section.open(true);
  assert.equal(sheet.visible, true);
  assert.equal(sectionSelected, lines[0].id);
  section.next();
  assert.equal(sectionSelected, lines[1].id);
  section.open(false);
  assert.equal(sectionSelected, null);

  section.dispose();
  execution.dispose();
  utils.dispose();
});
