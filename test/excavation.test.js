import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { createTrenchPlanner } from '../src/trench.js';
import { generateUtilities } from '../src/utilities.js';
import { createExcavation } from '../src/excavation.js';
import { trenchClearance,trenchFrame,localPath } from '../src/geometry.js';
import { buildUtilityMeshes } from '../src/uncertainty.js';

function setup(z=0, threshold=.25) {
  const {lines,coverage}=generateUtilities(1);
  for(const l of lines) l.truth=l.recorded.map(p=>({...p,y:-1,z}));
  const planner=createTrenchPlanner({scene:new Scene(),dom:new EventTarget(),lines});
  const holes={observations:[{cost:0.2,readings:[]}],remaining:4};
  const run=createExcavation({planner,coverage,lines,holes});
  const plan=()=>planner.setParams({a:{x:5,z:0},b:{x:12,z:0},width:1,depth:1.5});
  function execute() {
    plan();assert.ok(run.commit(planner.risk,threshold));assert.ok(run.start());
    run.advance(1);return run.report;
  }
  return {lines,planner,run,plan,execute};
}
test('valid current risk locks a detached immutable plan, budget, coverage and depth assumptions',()=>{
  const {planner,run,plan}=setup();
  assert.equal(run.commit(null),false);
  plan();const stale=planner.risk;
  planner.setParams({depth:2});assert.equal(run.commit(stale),false);
  assert.ok(run.commit(planner.risk));assert.equal(run.phase,'COMMITTED');
  assert.throws(()=>{run.snapshot.trench.a.x=0;});
  assert.throws(()=>{run.snapshot.observations[0].cost=0;});
  assert.equal(run.snapshot.cost,.2);assert.equal(run.snapshot.remaining,4);
  assert.ok(run.snapshot.coverage.includes('none'));assert.deepEqual(run.snapshot.assumedDepth,['fibre-4']);
  let digs=0;planner.onHole(()=>digs++);planner.dig({x:0,z:0});planner.setMode('hole');planner.place({x:0,z:0});
  planner.clear();assert.equal(planner.setParams({width:2}),false);assert.equal(digs,0);
  assert.equal(planner.state.width,1);assert.equal(run.commit(planner.risk),false);
});
test('excavation advances monotonically and emits each actual strike once',()=>{
  const {planner,run,plan,lines}=setup();
  assert.ok(buildUtilityMeshes(lines).truths.every(t=>!t.visible));
  plan();run.commit(planner.risk);run.start();
  const first=run.advance(.5);assert.equal(first.length,5);
  assert.deepEqual(new Set(first.map(e=>e.type)),new Set(['water','power','sewer','fibre']));
  assert.ok(first.every(e=>e.kind==='strike'&&e.clearance===0));
  assert.deepEqual(run.advance(.4),[]);assert.equal(run.progress,.5);
  run.advance(1);const report=run.report;assert.equal(report.strikes,5);
  assert.equal(run.phase,'COMPLETED');assert.deepEqual(run.advance(1),[]);
  assert.equal(run.report,report);assert.equal(run.start(),false);
});
test('independent clearance fixtures cover floor, end, tangency and near-miss threshold',()=>{
  const f=trenchFrame({a:{x:0,z:0},b:{x:3,z:0},width:2,depth:1});
  for(const [x,y,z,expected] of [[3.2,-.5,0,.1],[1,-1.3,0,.2],[3.3,-.5,1.4,.4]]) {
    const path=localPath([{x,y,z},{x:x+1,y,z}],f);
    assert.ok(Math.abs(trenchClearance(path,.1,f).clearance-expected)<1e-10);
  }
  assert.equal(setup(.62).execute().outcomes.find(e=>e.type==='water').kind,'strike');
  assert.equal(setup(.72).execute().outcomes.find(e=>e.type==='water').kind,'near miss');
  assert.equal(setup(.72,.01).execute().outcomes.find(e=>e.type==='water').kind,'clear');
});
test('identical planning decisions score equally across lucky and unlucky hidden layouts; replay repeats',()=>{
  const hit=setup(),miss=setup(4);
  const a=hit.execute(),b=miss.execute();
  assert.equal(hit.run.snapshot.decisionLoss,miss.run.snapshot.decisionLoss);
  assert.ok(a.realizedLoss>b.realizedLoss);assert.equal(b.strikes,0);assert.equal(b.avoided,5);
  assert.deepEqual(setup().execute(),a);
});

test('confirmed execution clips actual paths progressively, reports once and clears clipping at completion', async t=>{
  const {wireExcavation}=await import('../src/excavationview.js');
  const {planner,lines,plan}=setup();
  const nodes=new Map();
  const get=id=>{
    if(!nodes.has(id)) nodes.set(id,{valueAsNumber:.25});
    return nodes.get(id);
  };
  globalThis.document={getElementById:get};
  t.after(()=>{delete globalThis.document;});
  const scene=new Scene(), {truths}=buildUtilityMeshes(lines);
  let cut=0;
  const view=wireExcavation({scene,planner,lines,coverage:generateUtilities(1).coverage,
    holes:{observations:[],remaining:5},truths,lens:{excavate(f,p){cut=p;}}});
  plan();
  get('commit').onclick();
  assert.equal(planner.locked,false);
  get('commit').onclick();
  assert.equal(planner.locked,true);
  view.update(100);assert.ok(truths.every(t=>!t.visible));
  view.update(2600);assert.equal(cut,.5);
  assert.ok(truths.every(t=>t.visible && t.material.clippingPlanes.length===2));
  const [front]=truths[0].material.clippingPlanes;
  nearPlane(front,8.5);
  view.update(5100);
  assert.ok(truths.every(t=>t.visible && !t.material.clippingPlanes));
  assert.match(get('debrief').textContent,/5 strikes/);
  assert.match(get('debrief').textContent,/Unmapped exposure is unquantified/);
  assert.match(get('debrief').textContent,/Nominal model depth for fibre-4/);
  const count=scene.children.length;
  view.update(6100);assert.equal(scene.children.length,count);

  function nearPlane(plane,x) {
    assert.ok(Math.abs(plane.normal.x*x+plane.constant)<1e-9);
  }
});
