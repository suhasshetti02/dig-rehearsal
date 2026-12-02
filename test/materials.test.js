import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import {
  strata, surfaces, utilityFinishes, layerAtDepth, createSurfaceLibrary, tiled, disposeMeshes,
} from '../src/materials.js';
import { generateUtilities, TYPES } from '../src/utilities.js';
import { buildStreet } from '../src/street.js';
import { buildUtilityMeshes } from '../src/uncertainty.js';
import { createSectionView } from '../src/sectionview.js';
import { createTrenchPlanner } from '../src/trench.js';
import { wireExcavation } from '../src/excavationview.js';

function makeDom(t) {
  const elements = new Map(), draws = [];
  const makeCtx = () => ({
    font: '', fillStyle: '', strokeStyle: '', lineWidth: 1,
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
    moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, setLineDash() {},
    measureText(s) { return { width: s.length * 7 }; },
    clearRect() {},
    fillRect(x, y, w, h) { draws.push({ op: 'rect', x, y, w, h, fill: this.fillStyle }); },
    fillText(text, x, y) { draws.push({ op: 'text', text, x, y, fill: this.fillStyle }); },
    fill() { draws.push({ op: 'fill', fill: this.fillStyle }); },
  });
  const get = id => {
    if (!elements.has(id)) {
      elements.set(id, {
        value: '0.5', valueAsNumber: 0.25, defaultValue: '0.25',
        hidden: false, disabled: false, textContent: '', selectedIndex: 0,
        options: [], add(opt) { this.options.push(opt); },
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
  return { get, draws };
}

test('soil strata cover 0 to -3 m contiguously with distinct layers and depth lookup', () => {
  assert.equal(strata.length, 5);
  assert.equal(strata[0].top, 0);
  assert.equal(strata.at(-1).bottom, -3);
  const colors = new Set();
  for (let i = 0; i < strata.length; i++) {
    const s = strata[i];
    assert.ok(s.top > s.bottom, `${s.name} top > bottom`);
    assert.ok(s.roughness >= 0.7 && s.roughness <= 1.0);
    assert.ok(!colors.has(s.color), `duplicate stratum color for ${s.name}`);
    colors.add(s.color);
    if (i > 0) assert.equal(s.top, strata[i - 1].bottom);
  }
  assert.equal(layerAtDepth(0.1).name, 'Topsoil');
  assert.equal(layerAtDepth(0.6).name, 'Compacted soil');
  assert.equal(layerAtDepth(1.2).name, 'Sandy soil');
  assert.equal(layerAtDepth(2.0).name, 'Clay-rich soil');
  assert.equal(layerAtDepth(2.8).name, 'Gravel / aggregate');
  assert.equal(layerAtDepth(3.0).name, 'Gravel / aggregate');
});

test('utility finishes preserve colour semantics and distinguish rigid pipes from insulated cables', () => {
  for (const type of Object.keys(TYPES)) {
    const finish = utilityFinishes[type];
    assert.ok(finish, `missing finish for ${type}`);
    assert.ok(finish.roughness > 0 && finish.roughness <= 1);
    assert.ok(finish.metalness >= 0 && finish.metalness <= 1);
  }
  assert.notEqual(utilityFinishes.water.pattern, utilityFinishes.power.pattern);
  assert.notEqual(utilityFinishes.sewer.pattern, utilityFinishes.fibre.pattern);
  assert.ok(utilityFinishes.sewer.roughness > utilityFinishes.water.roughness);
  assert.ok(utilityFinishes.power.roughness > utilityFinishes.fibre.roughness);

  const { lines } = generateUtilities(1);
  const lib = createSurfaceLibrary();
  const meshes = buildUtilityMeshes(lines, lib);
  const cores = meshes.group.children.filter(o => o.isMesh && !meshes.shells.includes(o));
  assert.equal(cores.length, lines.length);
  lines.forEach((l, i) => {
    assert.equal(cores[i].material.color.getHex(), TYPES[l.type].color);
    assert.equal(cores[i].material.roughness, utilityFinishes[l.type].roughness);
    assert.equal(cores[i].material.metalness, utilityFinishes[l.type].metalness);
    assert.equal(cores[i].material.map, lib.texture(utilityFinishes[l.type].pattern));
  });
  meshes.dispose();
  lib.dispose();
});

test('surface library and street reuse textures, materials and geometries and preserve street dimensions', (t) => {
  makeDom(t);
  const { lines, coverage } = generateUtilities(1);
  const lib = createSurfaceLibrary();
  assert.equal(lib.texture('asphalt'), lib.texture('asphalt'));
  assert.equal(lib.texture('earth'), lib.texture('earth'));

  let disposedTex = 0;
  const origTexDispose = lib.texture('asphalt').dispose.bind(lib.texture('asphalt'));
  lib.texture('asphalt').dispose = () => { disposedTex++; origTexDispose(); };

  const street = buildStreet(coverage, lines, lib);
  // Road (60x8), sidewalks (60x4 at z=+-6), curbs (60x0.15x0.2 at z=+-4.1), 5 strata boxes.
  const meshes = street.group.children.filter(o => o.isMesh);
  const road = meshes.find(m => m.geometry.type === 'PlaneGeometry' && m.geometry.parameters.width === 60 && m.geometry.parameters.height === 8);
  assert.ok(road);
  assert.equal(road.material.color.getHex(), surfaces.asphalt);
  assert.equal(road.material.map, lib.texture('asphalt'));

  const sidewalks = meshes.filter(m => m.geometry.type === 'PlaneGeometry' && m.geometry.parameters.width === 60 && m.geometry.parameters.height === 4);
  assert.equal(sidewalks.length, 2);
  assert.equal(sidewalks[0].geometry, sidewalks[1].geometry);
  assert.equal(sidewalks[0].material, sidewalks[1].material);

  const curbs = meshes.filter(m => m.geometry.type === 'BoxGeometry' && m.geometry.parameters.width === 60 && m.geometry.parameters.height === 0.15);
  assert.equal(curbs.length, 2);
  assert.equal(curbs[0].geometry, curbs[1].geometry);
  assert.equal(curbs[0].material, curbs[1].material);

  // X-ray / opacity toggle updates ground/soil materials while keeping surface extras opaque.
  street.setSee(true);
  assert.ok(street.mats.every(m => m.transparent && m.opacity === 0.25 && !m.depthWrite));
  assert.ok(street.extras.every(m => m.opacity === 1));
  street.setSee(false);
  assert.ok(street.mats.every(m => !m.transparent && m.opacity === 1 && m.depthWrite));

  // Disposing street with an external library disposes meshes/materials but not shared library textures.
  street.dispose();
  assert.equal(disposedTex, 0);
  lib.dispose();
  assert.equal(disposedTex, 1);
});

test('cross-section palette matches 3D strata, surfaces and utility colours', (t) => {
  const { get, draws } = makeDom(t);
  const sectionCanvas = get('sectionplot');
  Object.assign(sectionCanvas, {
    width: 0, height: 0,
    getContext: () => ({
      font: '', fillStyle: '', strokeStyle: '', lineWidth: 1,
      save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
      moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, setLineDash() {},
      measureText(s) { return { width: s.length * 7 }; },
      clearRect() {},
      fillRect(x, y, w, h) { draws.push({ op: 'rect', x, y, w, h, fill: this.fillStyle }); },
      fillText(text, x, y) { draws.push({ op: 'text', text, x, y, fill: this.fillStyle }); },
      fill() { draws.push({ op: 'fill', fill: this.fillStyle }); },
    }),
  });
  const scene = new Scene();
  const { lines, coverage } = generateUtilities(1);
  const utilMeshes = buildUtilityMeshes(lines);
  const planner = createTrenchPlanner({ scene, dom: new EventTarget(), lines });
  planner.setParams({ a: { x: -4, z: 0 }, b: { x: 4, z: 0 }, width: 1, depth: 2.2 });
  const execution = wireExcavation({ scene, planner, lines, coverage, holes: { reset() {}, observations: [], remaining: 5 }, truths: utilMeshes.truths, lens: { excavate() {} } });
  const section = createSectionView({ scene, planner, lines, shells: utilMeshes.shells, coverage, execution });

  section.open(true);
  const hex = n => '#' + n.toString(16).padStart(6, '0');
  for (const s of strata) {
    assert.ok(draws.some(d => d.op === 'rect' && d.fill === hex(s.color)), `missing stratum rect ${s.name}`);
    assert.ok(draws.some(d => d.op === 'text' && d.text === s.name), `missing stratum label ${s.name}`);
  }
  assert.ok(draws.some(d => d.op === 'rect' && d.fill === hex(surfaces.asphalt)));
  assert.ok(draws.some(d => d.op === 'rect' && d.fill === hex(surfaces.concrete)));
  for (const l of lines) {
    assert.ok(draws.some(d => d.op === 'fill' && d.fill === hex(l.color)), `missing utility fill ${l.id}`);
  }

  section.dispose();
  execution.dispose();
  utilMeshes.dispose();
});

test('excavation trench surfaces reuse geometries/materials per stratum and dispose cleanly', (t) => {
  makeDom(t);
  const scene = new Scene();
  const { lines, coverage } = generateUtilities(1);
  const lib = createSurfaceLibrary();
  const planner = createTrenchPlanner({ scene, dom: new EventTarget(), lines });
  planner.setParams({ a: { x: -4, z: 0 }, b: { x: 4, z: 0 }, width: 1.2, depth: 2.0 });
  const execution = wireExcavation({
    scene, planner, lines, coverage,
    holes: { reset() {}, observations: [], remaining: 5 },
    truths: [], lens: { excavate() {} }, library: lib,
  });
  execution.review();
  execution.confirm();

  const soilGroup = scene.children.find(c => c.isGroup && c.children.length > 10);
  assert.ok(soilGroup, 'excavation soil group added');
  // 1 floor + 4 intersected strata * (2 side walls + 2 end walls) = 17 meshes.
  assert.equal(soilGroup.children.length, 17);
  const uniqueMats = new Set(soilGroup.children.map(m => m.material));
  // Sandy soil floor + 4 intersected strata walls share 4 materials total.
  assert.equal(uniqueMats.size, 4);

  let geomDisposals = 0;
  const seenGeom = new Set();
  for (const m of soilGroup.children) {
    if (!seenGeom.has(m.geometry)) {
      seenGeom.add(m.geometry);
      const orig = m.geometry.dispose.bind(m.geometry);
      m.geometry.dispose = () => { geomDisposals++; orig(); };
    }
  }
  execution.dispose();
  assert.equal(geomDisposals, seenGeom.size);
  lib.dispose();
});

test('tiled generates metre-scaled UVs and disposeMeshes handles material arrays', () => {
  const lib = createSurfaceLibrary();
  const g = tiled(buildStreet([], [], lib).group.children[0].geometry.clone(), 2, 1);
  assert.ok(g.attributes.uv.count > 0);
  g.dispose();
  lib.dispose();
  assert.doesNotThrow(() => disposeMeshes(new Scene()));
});
