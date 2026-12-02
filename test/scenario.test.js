import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { generateUtilities } from '../src/utilities.js';
import { createTrenchPlanner } from '../src/trench.js';
import { wireTrenchUI } from '../src/trenchui.js';
import { createTestHoles } from '../src/testholes.js';
import { wireVoI } from '../src/voiview.js';

const result = { bestShift: 1, currentLoss: 3, results: [{ x: 0, z: 2, net: 1, voi: 1.1 }] };
function boot(seed = 1, calculate = async () => result) {
  const elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, { value: 0.1, innerHTML: '', textContent: '' });
    return elements.get(id);
  };
  globalThis.document = { getElementById: get };
  globalThis.window = new EventTarget();
  const scene = new Scene(), { lines } = generateUtilities(seed);
  const planner = createTrenchPlanner({ dom: new EventTarget(), scene, lines, seed });
  wireTrenchUI(planner);
  const holes = createTestHoles({ scene, planner, lines, utils: { refresh() {} } });
  wireVoI({ scene, planner, lines, holes, calculate });
  const plan = () => planner.setParams({ a: { x:-2,z:0 }, b:{ x:2,z:0 } });
  return { get, scene, lines, planner, holes, plan };
}

for (const edit of [{ width:1.2 },{ depth:1.7 },{ b:{x:3,z:1} }]) {
  test('editing '+Object.keys(edit)[0]+' invalidates visible and actionable guidance', async () => {
    const { get, planner, scene, plan } = boot();
    plan();
    await get('suggest').onclick();
    const overlay = scene.children.at(-1);
    assert.ok(overlay.children.length);
    const before = planner.revision;
    planner.setParams(edit);
    assert.ok(planner.revision.trench > before.trench);
    assert.equal(overlay.children.length,0);
    assert.equal(get('applyplan').disabled,true);
    const state = structuredClone(planner.state);
    get('applyplan').onclick();
    assert.deepEqual(planner.state,state);
    assert.match(get('voi').innerHTML,/fresh guidance/);
  });
}
test('successful hole updates belief once, invalidates guidance, and enforces budget', async () => {
  const { get, holes, planner, lines, plan } = boot();
  plan();
  await get('suggest').onclick();
  const p = lines[0].truth[4], axis = lines[0].belief.z, prior = axis.P;
  planner.dig({x:100,z:p.z});
  assert.equal(holes.remaining,5);
  assert.equal(axis.P,prior);
  planner.dig(p);
  assert.notEqual(axis.P,prior);
  assert.equal(planner.revision.belief,1);
  assert.equal(get('digtop').disabled,true);
  assert.equal(get('applyplan').disabled,true);
  const after = axis.P;
  planner.dig(p);
  assert.equal(axis.P,after);
  assert.equal(holes.remaining,4);
  for (let i=0;i<6;i++) planner.dig({x:i,z:7});
  assert.equal(holes.remaining,0);
  assert.equal(planner.revision.holes,5);
  assert.equal(planner.revision.belief,1);
});
test('invalid placement preserves valid plan, incomplete plans clear risk', () => {
  const { planner, get, plan } = boot();
  const results = [];
  planner.onResult(r => results.push(r));
  planner.setMode('trench');
  planner.place({x:0,z:0});
  planner.place({x:0,z:0});
  assert.deepEqual(results,[null]);
  plan();
  assert.equal(results.at(-1).revision,planner.revision);
  const revision = planner.revision;
  planner.place({x:31,z:0});
  assert.equal(planner.revision,revision);
  planner.clear();
  assert.equal(results.at(-1),null);
  assert.equal(get('suggest').disabled,true);
});
test('apply uses the two endpoints drawn in the preview', async () => {
  const { planner, get, scene, plan } = boot();
  plan();
  await get('suggest').onclick();
  const vertices = scene.children.at(-1).children.at(-1).geometry.attributes.position;
  get('applyplan').onclick();
  for (const [i,p] of [planner.state.a,planner.state.b].entries())
    assert.deepEqual(p,{x:vertices.getX(i),z:vertices.getZ(i)});
  assert.equal(get('applyplan').disabled,true);
});
test('late progress and completion cannot restore cleared results', async () => {
  let finish, report;
  const { get, planner, plan } = boot(1, ({onProgress}) => {
    report = onProgress;
    return new Promise(resolve => { finish = resolve; });
  });
  plan();
  const pending = get('suggest').onclick();
  planner.clear();
  report(1,5);
  finish(result);
  await pending;
  assert.equal(get('voi').innerHTML,'');
  assert.equal(get('digtop').disabled,true);
});
test('fresh page scenarios reset observations, recommendations and seeded truth', async () => {
  const first = boot();
  first.plan();
  first.planner.dig(first.lines[0].truth[2]);
  first.planner.dig(first.lines[0].truth[4]);
  await first.get('suggest').onclick();
  for (const seed of [1,2]) {
    const next = boot(seed);
    assert.notEqual(next.planner.revision.scenario,first.planner.revision.scenario);
    assert.equal(next.planner.revision.belief,0);
    assert.equal(next.holes.remaining,5);
    assert.equal(next.planner.state.a,null);
    assert.equal(next.get('applyplan').disabled,true);
    assert.equal(next.get('voi').innerHTML,'');
    assert.equal(JSON.stringify(next.lines[0].truth) === JSON.stringify(first.lines[0].truth),seed===1);
  }
});
