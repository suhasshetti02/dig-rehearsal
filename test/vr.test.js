import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene, Vector2 } from 'three';
import { createVRMenu,createVRPanel } from '../src/vrpanel.js';
import { setupVR } from '../src/vr.js';
import { buildUtilityMeshes } from '../src/uncertainty.js';
import { generateUtilities } from '../src/utilities.js';
import { createTrenchPlanner } from '../src/trench.js';
import { createTestHoles } from '../src/testholes.js';
import { wireExcavation } from '../src/excavationview.js';
import { wireTrenchUI } from '../src/trenchui.js';

function setup(t) {
  const elements=new Map(), get=id=>{
    if(!elements.has(id))elements.set(id,{value:.1,valueAsNumber:.25,defaultValue:.1});
    return elements.get(id);
  };
  globalThis.document={getElementById:get,createElement:()=>({getContext:()=>({fillRect(){},fillText(){}})})};
  globalThis.window=new EventTarget();
  t.after(()=>{delete globalThis.document;delete globalThis.window;});
  const {lines,coverage}=generateUtilities(1),scene=new Scene();
  const planner=createTrenchPlanner({scene,dom:new EventTarget(),lines});
  wireTrenchUI(planner,coverage);
  const holes=createTestHoles({planner,lines,scene,utils:{refresh(){}}});
  const execution=wireExcavation({planner,lines,coverage,scene,holes,truths:[],lens:{excavate(){}}});
  const menu=createVRMenu({planner,holes,execution,coverage,guidance:{},settings:{}});
  const plan=()=>planner.setParams({a:{x:7,z:-4},b:{x:7,z:4},depth:3});
  return {get,planner,holes,execution,menu,plan};
}

test('review, cancel and stale confirmation use desktop risk and revision guards',t=>{
  const {get,planner,execution,menu,plan}=setup(t);
  assert.equal(menu.activate('review'),false);
  plan();menu.activate('review');
  assert.ok(menu.view().rows.includes('No local records'));
  assert.match(menu.view().rows.join(' '),/Unmapped exposure is unquantified/);
  assert.equal(get('commit').textContent,'Confirm and excavate');
  menu.activate('cancel');assert.equal(planner.locked,false);
  get('commit').onclick();assert.equal(menu.view().title,'Confirm excavation');
  planner.setParams({width:1.4});
  assert.equal(menu.activate('confirm'),false);assert.equal(execution.run.phase,'PLANNING');
  menu.activate('review');menu.activate('confirm');assert.equal(planner.locked,true);
});

test('progress, consequences, debrief navigation and in-session replay share one execution',t=>{
  const {get,planner,execution,menu,holes,plan}=setup(t);
  plan();planner.dig({x:7,z:-3});
  menu.activate('review');menu.activate('confirm');
  execution.update(100);execution.update(3500);
  assert.equal(menu.view().title,'Excavating · 68%');
  assert.ok(execution.lastEvent && menu.view().rows.includes(execution.lastEvent));
  execution.update(5100);
  const {report,snapshot}=execution.run;
  assert.match(menu.view().rows.join(' '),new RegExp(report.strikes+' strikes'));
  assert.ok(menu.view().rows.some(v=>v.includes(snapshot.decisionLoss.toFixed(2))&&v.includes(report.realizedLoss.toFixed(2))));
  menu.activate('next');assert.ok(menu.view().title.includes(report.outcomes[0].id));
  assert.match(menu.view().rows.join(' '),/Actual:/);
  const previous=planner.revision.scenario;
  menu.activate('replay');
  assert.equal(execution.run.phase,'PLANNING');assert.equal(holes.remaining,5);
  assert.equal(planner.locked,false);assert.equal(planner.risk,null);
  assert.notEqual(planner.revision.scenario,previous);assert.equal(get('debrief').textContent,'');
  plan();assert.ok(menu.activate('review'));
});

test('controller UV selects only displayed button rectangles',t=>{
  const {menu,planner}=setup(t);
  const panel=createVRPanel(menu);panel.render();
  const y=706-2*78+32;
  const id=panel.pick(new Vector2(0.2,1-y/720));
  assert.equal(id,'draw');panel.select(id);assert.equal(planner.state.mode,'trench');
  assert.equal(panel.pick(new Vector2(.5,.95)),undefined);
  panel.dispose();
});

test('VR controller raycast against utility pickTargets including sprites sets xr camera and anchors panel',t=>{
  const {planner,holes,execution}=setup(t);
  const scene=new Scene();
  const {lines,coverage}=generateUtilities(1);
  const utils=buildUtilityMeshes(lines);
  scene.add(utils.group);

  const xrCamera=new PerspectiveCamera(90,1,0.1,100);
  xrCamera.position.set(0,1.6,0);
  xrCamera.updateMatrixWorld(true);
  xrCamera.matrixWorldInverse.copy(xrCamera.matrixWorld).invert();

  const listeners=new Map();
  const c0=new PerspectiveCamera(), c1=new PerspectiveCamera();
  const xr={
    isPresenting:true,
    getCamera:()=>xrCamera,
    getController:i=>(i===0?c0:c1),
    getReferenceSpace:()=>({getOffsetReferenceSpace:s=>s}),
    addEventListener(type,fn){listeners.set(type,fn);},
    removeEventListener(type){listeners.delete(type);},
  };
  let selected=null;
  const vr=setupVR({
    renderer:{xr}, scene, planner, lens:{hide(){},show(){}}, execution, guidance:{}, holes, coverage,
    utils, onSelectUtility:id=>{selected=id;},
  });
  listeners.get('sessionstart')?.();
  c0.dispatchEvent({type:'connected',data:{gamepad:{buttons:[]}}});
  scene.updateMatrixWorld(true);
  // Aim controller directly at the first utility's floating label sprite.
  c0.position.set(0,1.6,0);
  c0.lookAt(utils.labels[0].position);
  c0.updateMatrixWorld(true);

  assert.doesNotThrow(()=>{vr.update();vr.update();});
  c0.dispatchEvent({type:'selectstart'});
  assert.equal(selected,lines[0].id);

  vr.dispose();
  utils.dispose();
});
