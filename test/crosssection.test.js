import test from 'node:test';
import assert from 'node:assert/strict';
import {createVRMenu} from '../src/vrpanel.js';
import {sectionData,slicePath,fractionAtPoint} from '../src/crosssection.js';
import {generateUtilities} from '../src/utilities.js';
import {buildUtilityMeshes} from '../src/uncertainty.js';
import {observeAxis,weights} from '../src/belief.js';
import {trenchFrame} from '../src/geometry.js';

const trench={a:{x:-4,z:0},b:{x:4,z:0},depth:1.5,width:1};
function fixture(){
  const {lines,coverage}=generateUtilities(1), meshes=buildUtilityMeshes(lines);
  const read=(extra={})=>sectionData({lines,coverage,shells:meshes.shells,trench,fraction:.5,
    phase:'PLANNING',progress:0,threshold:.25,...extra});
  return {lines,meshes,read};
}
function near(a,b,tol=1e-6){assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`);}
test('station follows a rotated trench and the section is perpendicular',()=>{
  const {read}=fixture(), d=read({fraction:.25,trench:{...trench,a:{x:2,z:1},b:{x:5,z:5}}});
  near(fractionAtPoint(d.frame,{x:2.75-8*.8,z:2+8*.6}),.25);
  near(fractionAtPoint(d.frame,{x:20,z:20}),1);
  near(d.station,1.25);near(d.origin.x,2.75);near(d.origin.z,2);
  near(d.frame.nx*d.frame.ux+d.frame.nz*d.frame.uz,0);
  near(d.frame.half,.5);near(d.frame.depth,1.5);
});
test('physical slice includes finite capsule caps and coplanar lengths, excludes distant pipes',()=>{
  const f=trenchFrame(trench), path=[{x:0,y:-1,z:0},{x:2,y:-1,z:0}];
  const [cap]=slicePath(path,f,3.94,.1);
  near(Math.max(...cap.polygon.map(p=>p[0])),.08);
  near(cap.y,-1);
  assert.equal(slicePath(path,f,3.8,.1).length,0);
  const [side]=slicePath([{x:0,y:-1,z:-2},{x:0,y:-1,z:2}],f,4,.1);
  near(Math.max(...side.polygon.map(p=>p[0])),2.1);
  near(Math.min(...side.polygon.map(p=>p[1])),-1.1);
});
test('oblique cuts have an elongated major axis and an unchanged minor axis',()=>{
  const path=[{x:-2,y:-1,z:-2},{x:2,y:-1,z:2}];
  const [cut]=slicePath(path,trenchFrame(trench),4,.2);
  near(Math.max(...cut.polygon.map(p=>p[0])),.2*Math.sqrt(2));
  near(Math.max(...cut.polygon.map(p=>p[1])),-.8);
});
test('shell section and inferred position follow posterior; source and assumed depth stay distinct',()=>{
  const {read,lines,meshes}=fixture(), l=lines[0];
  const measure=u=>u.shell.flat();
  const before=read().utilities[0];
  near(before.witness.y,-1.2);near(before.diameter,2*l.radius);
  near(Math.max(...measure(before).map(p=>p[0]))-before.witness.lateral,l.radius+1.5*.5);
  near(Math.max(...measure(before).map(p=>p[1]))-before.witness.y,l.radius+1.5*.25);
  observeAxis(l.belief.z,weights(l.belief.xs,0),.4);meshes.refresh();
  const after=read().utilities[0];
  assert.ok(after.witness.lateral-before.witness.lateral>.39);
  near(after.recorded[0].lateral,before.recorded[0].lateral);
  assert.ok(after.belief.z.sd<.031);
  near(Math.max(...measure(after).map(p=>p[0]))-after.witness.lateral,l.radius+1.5*after.belief.z.sd);
  assert.equal(read().utilities[4].knownDepth,false);
});
test('clearance measures the 3D distance to the station rectangle, not the global nearest strike',()=>{
  const {lines,read}=fixture();
  const l=lines[0];
  l.recorded.forEach(p=>{p.y=-1;p.z=p.x+2;});
  // At x=0 the closest box edge is z=.5; distance to the slanted centreline = 1.5/sqrt(2).
  near(read().utilities[0].estimated.clearance,1.5/Math.sqrt(2)-l.radius);
  const crossing=read({fraction:.25}).utilities[0];
  assert.ok(crossing.estimated.contact);near(crossing.estimated.clearance,0);
});
test('planning and unreached stations never read truth; passed stations reveal and completed stations measure',()=>{
  const {lines,read}=fixture(), truth=lines[0].truth;
  Object.defineProperty(lines[0],'truth',{configurable:true,get(){throw Error('premature truth read');}});
  for(const [phase,progress] of [['PLANNING',0],['COMMITTED',0],['EXCAVATING',.49]])
    assert.equal(read({phase,progress}).utilities[0].actual,null);
  Object.defineProperty(lines[0],'truth',{value:truth});
  const passed=read({phase:'EXCAVATING',progress:.5}).utilities[0];
  assert.ok(passed.actual.cuts.length);assert.equal(passed.actual.clearance,null);
  const final=read({phase:'COMPLETED',progress:1});
  assert.ok(final.utilities[0].actual.clearance>=0);
  assert.deepEqual(final,fixture().read({phase:'COMPLETED',progress:1}));
});
test('VR section control moves without changing the trench and remains available after completion',()=>{
  let step=0;
  const section={visible:false,open(v){this.visible=v;},step(v){step+=v;},next(){}};
  const run={phase:'EXCAVATING'};
  const menu=createVRMenu({section,execution:{run},planner:{state:trench,risk:{}},holes:{}});
  assert.ok(menu.activate('section'));assert.ok(menu.activate('stationNext'));assert.equal(step,1);
  assert.ok(menu.activate('stationBack'));assert.equal(step,0);
  run.phase='COMPLETED';assert.equal(menu.view().section,section);assert.ok(menu.activate('closeSection'));
});
