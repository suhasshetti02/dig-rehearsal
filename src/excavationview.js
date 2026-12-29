import * as THREE from 'three';
import { strata,layerAtDepth,createSurfaceLibrary,tiled,disposeMeshes,utilityFinishes } from './materials.js';
import { createExcavation } from './excavation.js';
import { trenchFrame } from './geometry.js';
import { coverageLabels, coverageAt } from './coverage.js';

const consequences = { water:'water leak', power:'electrical hazard', sewer:'contamination warning', fibre:'communications disruption' };
const fmt = n => n.toFixed(2);

function debrief(s,r,bands) {
  return [
    'Excavation completed · seed '+s.seed,
    `${fmt(s.length)} m long × ${s.trench.width} m wide × ${s.trench.depth} m deep`,
    `Test holes: ${s.observations.length} used, ${s.remaining} left. Investigation cost: ${fmt(s.cost)}.`,
    `Mapped strike risk at commit: ${Math.round(s.risk.overall*100)}%. Realized: ${r.strikes} struck, ${r.near} near misses, ${r.avoided} avoided (includes near misses).`,
    'Coverage: '+s.coverage.map(c=>coverageLabels[c]).join(', ')+'. Unmapped exposure is unquantified.',
    s.assumedDepth.length
      ? 'Nominal model depth for '+s.assumedDepth.join(', ')+'. One outcome cannot establish probability calibration.'
      : 'Recorded depths available for all mapped utilities. One outcome cannot establish probability calibration.',
    `Decision score (lower loss is better): ${fmt(s.decisionLoss)}. Realized score: ${fmt(r.realizedLoss)}.`,
    'Both include investigation cost + 0.05 per trench metre. Decision adds probability × consequence per line. Realized adds actual strike weights and 1 per near miss. Weights: water 6, sewer 4, fibre 3, power 9.',
    `Training near-miss threshold: ${s.threshold} m. Black paths show actual positions; coloured cores show estimates.`,
    ...r.outcomes.map(e => {
      const p=e.position, local=coverageAt(bands,p);
      const record=local==='none'||local==='outside' ? 'no local record' :
        `record z ${fmt(e.recordedZ)}, depth ${e.recordedY===null?'unknown':fmt(-e.recordedY)}`;
      const delta=Math.hypot(e.estimatedZ-p.z,e.estimatedY-p.y);
      return `${e.id} · ${e.kind}${e.kind==='strike'?' · '+consequences[e.type]:''}. Clearance ${fmt(e.clearance)} m. At x ${fmt(p.x)} m: ${record}; estimated z/depth ${fmt(e.estimatedZ)}/${fmt(-e.estimatedY)}, actual ${fmt(p.z)}/${fmt(-p.y)} m (difference ${fmt(delta)} m).`;
    }),
  ].join('\n\n');
}

export function wireExcavation({scene,planner,lines,coverage,holes,truths,lens,library,clip=null}) {
  const ownsLibrary=!library;
  library ??=createSurfaceLibrary();
  const newRun=()=>createExcavation({planner,lines,coverage,holes});
  let run=newRun();
  const $=id=>document.getElementById(id);
  const markers=[];
  let expected=null, frame, start, soil, shoring, actualSolids, leadingPlane, lastEvent='';
  const sync=()=>{
    expected=null;
    $('commit').disabled=planner.locked || !planner.state.b;
    $('commit').textContent='Commit excavation';
    $('execution').textContent='';
  };
  planner.onChange(sync);
  $('near').oninput=sync;
  function review() {
    if (!planner.risk || planner.locked) return;
    expected=planner.risk;
    $('execution').textContent='Confirm to lock this trench and finish investigation.';
    $('commit').textContent='Confirm and excavate';
  }
  function confirm() {
    if (!expected) return;
    if (!run.commit(expected,$('near').valueAsNumber)) {
      sync(); $('execution').textContent='Check the plan and enter a nonnegative clearance.'; return;
    }
    for (const id of ['plan','clear','hole','twidth','tdepth','hcost','near','truth']) $(id).disabled=true;
    $('progress').hidden=false;
    $('execution').textContent='Committed';
    frame=trenchFrame(run.snapshot.trench);
    soil=new THREE.Group();
    soil.position.set(frame.ax,0,frame.az);
    soil.rotation.y=-Math.atan2(frame.uz,frame.ux);
    const finishes=new Map();
    const clipped=clip?{clippingPlanes:[clip]}:{};
    const mat=layer=>{
      if(!finishes.has(layer)) finishes.set(layer,library.material(layer.pattern,{
        color:new THREE.Color(layer.color).multiplyScalar(0.84),
        roughness:Math.max(0.88,layer.roughness??.95),side:THREE.DoubleSide,...clipped}));
      return finishes.get(layer);
    };
    const floorGeom=tiled(new THREE.PlaneGeometry(frame.L,2*frame.half),1.8,.8);
    const floor=new THREE.Mesh(floorGeom,mat(layerAtDepth(frame.depth)));
    floor.rotation.x=-Math.PI/2;
    floor.position.set(frame.L/2,-frame.depth,0);
    soil.add(floor);
    for(const layer of strata){
      const top=-layer.top, bottom=Math.min(frame.depth,-layer.bottom);
      if(bottom<=top) continue;
      const height=bottom-top, midY=-(bottom+top)/2, material=mat(layer);
      const sideGeom=tiled(new THREE.PlaneGeometry(frame.L,height),1.8,.8);
      for(const side of [-1,1]){
        const m=new THREE.Mesh(sideGeom,material);
        m.position.set(frame.L/2,midY,side*frame.half);
        soil.add(m);
      }
      const endGeom=tiled(new THREE.PlaneGeometry(2*frame.half,height),1.8,.8);
      for(const xPos of [0,frame.L]){
        const m=new THREE.Mesh(endGeom,material);
        m.rotation.y=Math.PI/2;
        m.position.set(xPos,midY,0);
        soil.add(m);
      }
    }
    soil.scale.x=0; scene.add(soil);
    // Add compact shoring coping rails around the trench pit perimeter (separate 4-child group preserves 17-mesh soil check).
    shoring=new THREE.Group();
    shoring.position.copy(soil.position); shoring.rotation.copy(soil.rotation);
    const shoringMat=library.material('shoring',{color:0x6b7075,roughness:0.75,metalness:0.35,...clipped});
    const longBeam=new THREE.BoxGeometry(frame.L+0.16,0.12,0.14);
    for(const side of [-1,1]){
      const b=new THREE.Mesh(longBeam,shoringMat);
      b.position.set(frame.L/2,0.03,side*(frame.half+0.07));
      b.castShadow=b.receiveShadow=true;
      shoring.add(b);
    }
    const endBeam=new THREE.BoxGeometry(0.14,0.12,2*frame.half+0.28);
    for(const xPos of [-0.07,frame.L+0.07]){
      const b=new THREE.Mesh(endBeam,shoringMat);
      b.position.set(xPos,0.03,0);
      b.castShadow=b.receiveShadow=true;
      shoring.add(b);
    }
    shoring.scale.x=0;
    scene.add(shoring);

    leadingPlane=new THREE.Plane(new THREE.Vector3(-frame.ux,0,-frame.uz),0);
    const trailing=new THREE.Plane(new THREE.Vector3(frame.ux,0,frame.uz),-(frame.ux*frame.ax+frame.uz*frame.az));
    for(const truth of truths) {
      truth.visible=false;
      truth.material.clippingPlanes=[leadingPlane,trailing]; truth.material.needsUpdate=true;
    }
    if(truths.length) {
      actualSolids=new THREE.Group();
      for(const l of lines) {
        if(!l.truth || l.truth.length<2) continue;
        const curve=new THREE.CatmullRomCurve3(l.truth.map(p=>new THREE.Vector3(p.x,p.y,p.z)));
        const g=new THREE.TubeGeometry(curve,Math.max(12,l.truth.length*2),l.radius,12,false);
        const {roughness,metalness}=utilityFinishes[l.type]??{roughness:0.5,metalness:0.1};
        const m=new THREE.Mesh(g,new THREE.MeshStandardMaterial({
          color:l.color,roughness,metalness,clippingPlanes:[leadingPlane,trailing],
        }));
        actualSolids.add(m);
      }
      actualSolids.visible=false;
      scene.add(actualSolids);
    }
  };
  function clearSurfaces(){
    if(soil){disposeMeshes(soil);soil=null;}
    if(shoring){disposeMeshes(shoring);shoring=null;}
    if(actualSolids){disposeMeshes(actualSolids);actualSolids=null;}
    for(const marker of markers){marker.removeFromParent();marker.geometry.dispose();marker.material.dispose();}
    markers.length=0;
  }
  $('commit').onclick=()=>expected ? confirm() : review();
  return {
    review, confirm, cancel:sync,
    dispose(){clearSurfaces();if(ownsLibrary)library.dispose();},
    get reviewing() { return !!expected; },
    get run() { return run; },
    get lastEvent() { return lastEvent; },
    replay() {
      if (run.phase!=='COMPLETED') return;
      clearSurfaces();
      truths.forEach(t=>{ t.visible=false; t.material.clippingPlanes=null; t.material.needsUpdate=true; });
      lens.excavate(frame,0);
      lastEvent='';
      holes.reset();
      run=newRun();
      planner.reset();
      for (const id of ['plan','clear','hole','twidth','tdepth','hcost','near','truth']) $(id).disabled=false;
      for (const id of ['twidth','tdepth','hcost','near']) $(id).value=$(id).defaultValue;
      for (const [id, outId, suf] of [['twidth','twidthVal',' m'],['tdepth','tdepthVal',' m'],['hcost','hcostVal','']]) {
        const out = $(outId);
        if (out) out.textContent = Number($(id).value).toFixed(id==='hcost'?2:1) + suf;
      }
      $('progress').hidden=true; $('progress').value=0;
      $('truth').checked=false; $('debrief').textContent='';
      $('reset').textContent='Reset scenario';
    },
    update(time) {
    if(run.phase==='COMMITTED') { run.start(); start=time; }
    if(run.phase!=='EXCAVATING') return;
    const events=run.advance((time-start)/5000), progress=run.progress;
    soil.scale.x=progress; if(shoring)shoring.scale.x=progress;
    lens.excavate(frame,progress);
    leadingPlane.constant=frame.ax*frame.ux+frame.az*frame.uz+frame.L*progress;
    for(const truth of truths) truth.visible=progress>0;
    if(actualSolids) actualSolids.visible=progress>0;
    for(const e of events) {
      const marker=new THREE.Mesh(new THREE.OctahedronGeometry(0.16),new THREE.MeshBasicMaterial({
        color:e.kind==='strike'?0xe33525:0xffbf45,depthTest:false}));
      marker.position.set(e.position.x,e.position.y,e.position.z); marker.renderOrder=8; scene.add(marker); markers.push(marker);
      lastEvent=`${e.id} · ${e.kind==='strike'?consequences[e.type]:e.kind}`;
    }
    $('progress').value=progress;
    $('execution').textContent=`${run.phase==='COMPLETED'?'Completed':'Excavating'} ${Math.floor(progress*100)}% · ${lastEvent}`;
    if(run.phase==='COMPLETED') {
      for(const truth of truths) { truth.material.clippingPlanes=null; truth.material.needsUpdate=true; }
      if(actualSolids) for(const m of actualSolids.children) { m.material.clippingPlanes=null; m.material.needsUpdate=true; }
      $('debrief').textContent=debrief(run.snapshot,run.report,coverage);
      $('reset').textContent='Replay this seed';
    }
  }};
}
