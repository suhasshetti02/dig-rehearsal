import * as THREE from 'three';
import { strata,layerAtDepth,createSurfaceLibrary,tiled,disposeMeshes,utilityFinishes } from './materials.js';
import { createExcavation } from './excavation.js';
import { trenchFrame } from './geometry.js';
import { coverageLabels, coverageAt } from './coverage.js';
import { formatRiskPct, formatClearance, formatClearanceDetail, breakdownOutcomes, plural } from './format.js';

const consequences = { water:'water leak', power:'electrical hazard', sewer:'contamination warning', fibre:'communications disruption' };
const fmt = n => n.toFixed(2);
const EXCAVATOR_BASE = { x: -7.6, z: -6.15 };
const EXCAVATOR_REACH_M = 4.3;

function distPointToSegment2D(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-12) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

function debrief(s,r,bands) {
  const b = breakdownOutcomes(r.outcomes);
  const riskTxt = formatRiskPct(s.risk.overall, s.risk.anyHits, s.risk.samples);
  const rawTxt = s.risk.samples ? ` (${s.risk.anyHits}/${s.risk.samples})` : '';
  return [
    'Excavation completed · seed '+s.seed,
    `${fmt(s.length)} m long × ${s.trench.width} m wide × ${s.trench.depth} m deep`,
    `Test holes: ${s.observations.length} used, ${s.remaining} left. Investigation cost: ${fmt(s.cost)}.`,
    `Mapped strike risk at commit: ${riskTxt}${rawTxt}. Realized outcomes: ${plural(b.strikes, 'strike')}, ${plural(b.near, 'near miss', 'near misses')}, ${b.clear} clear (disjoint; Clear = realized simulation outcome > ${s.threshold} m threshold).`,
    'Coverage: '+s.coverage.map(c=>coverageLabels[c]).join(', ')+'. Unmapped exposure is unquantified.',
    s.assumedDepth.length
      ? 'Nominal model depth for '+s.assumedDepth.join(', ')+'. One outcome cannot establish probability calibration.'
      : 'Recorded depths available for all mapped utilities. One outcome cannot establish probability calibration.',
    `Decision loss (lower is better): ${fmt(s.decisionLoss)}. Realized loss: ${fmt(r.realizedLoss)}.`,
    'Decision loss = hole cost + 0.05×trench length + Σ(p_i × w_i) using 400-sample commit risk (VoI preview Exp. loss uses 300-sample shift comparison without hole cost). Realized adds actual strike weights and 1 per near miss. Weights: water 6, sewer 4, fibre 3, power 9.',
    `Training near-miss threshold: ${s.threshold} m. Black paths show actual positions; coloured cores show estimates.`,
    ...r.outcomes.map(e => {
      const p=e.position, local=coverageAt(bands,p);
      const record=local==='none'||local==='outside' ? 'no local record' :
        `record z ${fmt(e.recordedZ)}, depth ${e.recordedY===null?'unknown':fmt(-e.recordedY)}`;
      const delta=Math.hypot(e.estimatedZ-p.z,e.estimatedY-p.y);
      const gap=formatClearanceDetail(e.clearance, e.kind==='strike');
      return `${e.id} · ${e.kind}${e.kind==='strike'?' · '+consequences[e.type]:''}. Gap ${gap}. At x ${fmt(p.x)} m: ${record}; estimated z/depth ${fmt(e.estimatedZ)}/${fmt(-e.estimatedY)}, actual ${fmt(p.z)}/${fmt(-p.y)} m (est. err ${fmt(delta)} m).`;
    }),
  ].join('\n\n');
}

function renderDebriefDOM(el, s, r, bands, onSelectUtility) {
  if (!el) return;
  const plain = debrief(s, r, bands);
  if (typeof el.append !== 'function' || typeof document?.createElement !== 'function') {
    el.textContent = plain;
    return;
  }
  const b = breakdownOutcomes(r.outcomes);
  const riskTxt = formatRiskPct(s.risk.overall, s.risk.anyHits, s.risk.samples);
  el.textContent = '';
  const kpi = document.createElement('div');
  kpi.className = 'db-kpis';
  const cards = [
    [b.strikes === 1 ? 'Strike' : 'Strikes', String(b.strikes), b.strikes > 0 ? 'bad' : 'ok', 'Realized simulation strikes (physical contact).'],
    [b.near === 1 ? 'Near miss' : 'Near misses', String(b.near), b.near > 0 ? 'warn' : '', `Realized non-contact utilities with clearance ≤ ${s.threshold} m threshold.`],
    ['Clear', String(b.clear), 'ok', `Realized simulation outcome only (clearance > ${s.threshold} m). Disjoint from strikes and near misses. Not a real-world safety guarantee.`],
    ['Commit risk', riskTxt, '', s.risk.samples ? `Mapped union risk: ${s.risk.anyHits}/${s.risk.samples} simulated layouts.` : 'Mapped union strike risk at commit.'],
    ['Decision loss', fmt(s.decisionLoss), '', 'Commit loss = hole cost + 0.05×L + Σ(p_i × w_i) using 400-sample risk. VoI preview Exp. loss uses 300-sample shift comparison without hole cost.'],
    ['Realized loss', fmt(r.realizedLoss), '', 'Actual simulated outcome loss: hole cost + 0.05×L + strike weights + 1 per near miss.'],
  ];
  for (const [k, v, cls, tip] of cards) {
    const c = document.createElement('div');
    c.className = `db-kpi ${cls}`;
    c.title = tip;
    const st = document.createElement('strong'); st.textContent = v;
    const sp = document.createElement('span'); sp.textContent = k;
    c.append(st, sp); kpi.append(c);
  }
  const meta = document.createElement('div');
  meta.className = 'db-meta';
  const rawTxt = s.risk.samples ? ` (${s.risk.anyHits}/${s.risk.samples})` : '';
  meta.textContent = `Commit risk: ${riskTxt}${rawTxt} · ${plural(b.strikes, 'strike')} + ${plural(b.near, 'near miss', 'near misses')} + ${b.clear} clear = ${b.total} utilities (threshold ${s.threshold} m) · ${fmt(s.length)}×${s.trench.width}×${s.trench.depth} m · ${plural(s.observations.length, 'hole')} used, ${s.remaining} left (cost ${fmt(s.cost)}) · Coverage: ${s.coverage.map(c => coverageLabels[c]).join(', ')}. Unmapped exposure is unquantified.`;
  const tbl = document.createElement('table');
  tbl.className = 'db-table';
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  for (const [h, tip] of [
    ['Utility', 'Utility identifier'],
    ['Outcome', 'Realized simulation outcome classification'],
    ['Gap', 'Minimum surface clearance to trench boundary (Contact on strike, <0.01 m when positive below 5 mm)'],
    ['Est. err', '2D center offset |estimated − actual| at closest trench witness station (m)'],
  ]) {
    const th = document.createElement('th'); th.textContent = h; th.title = tip; hr.append(th);
  }
  thead.append(hr);
  const tbody = document.createElement('tbody');
  for (const e of r.outcomes) {
    const p = e.position;
    const delta = Math.hypot(e.estimatedZ - p.z, e.estimatedY - p.y);
    const isStrike = e.kind === 'strike';
    const gapTxt = formatClearance(e.clearance, isStrike);
    const tr = document.createElement('tr');
    tr.className = `db-row ${isStrike ? 'strike' : e.kind === 'near miss' ? 'near' : 'clear'}`;
    tr.title = `Click to highlight utility in 3D · ${formatClearanceDetail(e.clearance, isStrike)} (contact: ${isStrike}, threshold: ${s.threshold} m)`;
    tr.onclick = () => onSelectUtility?.(e.id);
    for (const val of [e.id, e.kind, gapTxt, `${fmt(delta)} m`]) {
      const td = document.createElement('td'); td.textContent = val; tr.append(td);
    }
    tbody.append(tr);
  }
  tbl.append(thead, tbody);
  const note = document.createElement('div');
  note.className = 'db-note';
  note.textContent = `Seed ${s.seed}. Clear = realized simulation outcome only (not a safety guarantee). Decision loss uses 400-sample commit risk + hole cost; VoI preview Exp. loss uses 300-sample shift sweep without hole cost. Weights: water 6, sewer 4, fibre 3, power 9; near miss 1. ${s.assumedDepth.length ? 'Assumed depth: ' + s.assumedDepth.join(', ') + '.' : ''}`;
  el.append(kpi, meta, tbl, note);
}

export function wireExcavation({scene,planner,lines,coverage,holes,truths,lens,library,clip=null,street=null,onSelectUtility=null}) {
  const ownsLibrary=!library;
  library ??=createSurfaceLibrary();
  const newRun=()=>createExcavation({planner,lines,coverage,holes});
  let run=newRun();
  let curStreet=street;
  const $=id=>document.getElementById(id);
  const markers=[], effects=[];
  let expected=null, frame, start, soil, shoring, spoil, actualSolids, leadingPlane, lastEvent='';
  let paused=false, speed=1, virtualElapsed=0, lastFrameTime=null, excavatorInReach=false;
  const setCancelVis=(show)=>{ const cb=$('cancelcommit'); if(cb) cb.hidden=!show; };
  const sync=(msg='')=>{
    expected=null;
    $('commit').disabled=planner.locked || !planner.state.b;
    $('commit').textContent='Commit excavation';
    setCancelVis(false);
    $('execution').textContent=typeof msg==='string' ? msg : '';
  };
  planner.onChange(()=>sync(''));
  $('near').oninput=()=>sync('');
  const cancelBtn=$('cancelcommit');
  if(cancelBtn) cancelBtn.onclick=()=>{
    if(expected) sync('Review cancelled — trench and budget unchanged.');
  };
  function review() {
    if (!planner.risk || planner.locked) return;
    expected=planner.risk;
    $('execution').textContent='Review active — Confirm to lock this trench, or Cancel review to keep editing.';
    $('commit').textContent='Confirm and excavate';
    setCancelVis(true);
  }
  function confirm() {
    if (!expected) return;
    if (!run.commit(expected,$('near').valueAsNumber)) {
      sync('Check the plan and enter a nonnegative clearance.'); return;
    }
    setCancelVis(false);
    for (const id of ['plan','clear','hole','twidth','tdepth','hcost','near','truth']) $(id).disabled=true;
    $('progress').hidden=false;
    $('execution').textContent='Committed';
    frame=trenchFrame(run.snapshot.trench);
    const rigDist = distPointToSegment2D(EXCAVATOR_BASE.x, EXCAVATOR_BASE.z, frame.ax, frame.az, frame.bx, frame.bz);
    excavatorInReach = rigDist <= EXCAVATOR_REACH_M;
    if (!excavatorInReach) curStreet?.excavatorRig?.setPose?.('idle', 1);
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

    // Restrained excavated soil spoil berm flanking trench shoulder (kept separate from 17-mesh soil check).
    spoil=new THREE.Group();
    spoil.position.copy(soil.position); spoil.rotation.copy(soil.rotation);
    const spoilMat=library.material('earth',{color:0x66503f,roughness:0.96,...clipped});
    const bermGeom=new THREE.BoxGeometry(frame.L*0.92,0.16,0.46);
    const berm=new THREE.Mesh(bermGeom,spoilMat);
    berm.position.set(frame.L/2,0.06,-(frame.half+0.42));
    berm.receiveShadow=berm.castShadow=true;
    spoil.add(berm);
    spoil.scale.set(0,0,1);
    scene.add(spoil);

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
    if(spoil){disposeMeshes(spoil);spoil=null;}
    if(actualSolids){disposeMeshes(actualSolids);actualSolids=null;}
    for(const marker of markers){marker.removeFromParent();marker.geometry.dispose();marker.material.dispose();}
    markers.length=0;
    for(const fx of effects){fx.removeFromParent();fx.geometry.dispose();fx.material.dispose();}
    effects.length=0;
    paused=false; virtualElapsed=0; lastFrameTime=null; excavatorInReach=false;
    curStreet?.excavatorRig?.setPose?.('idle', 1);
  }
  $('commit').onclick=()=>expected ? confirm() : review();
  return {
    review, confirm, cancel:(msg='')=>{ if(expected || !msg) sync(msg); },
    setStreet(next){ curStreet = next; },
    setPaused(p){ paused = !!p; },
    get paused(){ return paused; },
    setSpeed(s){ if (Number.isFinite(s) && s > 0) speed = s; },
    get speed(){ return speed; },
    get excavatorInReach(){ return excavatorInReach; },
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
    if(run.phase==='COMMITTED') { run.start(); start=time; lastFrameTime=time; virtualElapsed=0; }
    if(run.phase!=='EXCAVATING') return;
    if(lastFrameTime===null) lastFrameTime=time;
    const dt=Math.max(0, time-lastFrameTime);
    lastFrameTime=time;
    if(!paused) virtualElapsed+=dt*speed;
    const events=run.advance(virtualElapsed/5000), progress=run.progress;
    soil.scale.x=progress; if(shoring)shoring.scale.x=progress;
    if(spoil) spoil.scale.set(progress, Math.min(1, progress*1.3), 1);
    if (excavatorInReach && curStreet?.excavatorRig?.setPose) {
      const pose = progress < 0.14 ? 'lower'
        : progress < 0.42 ? 'dig'
          : progress < 0.64 ? 'curl'
            : progress < 0.86 ? 'lift'
              : progress < 0.99 ? 'return' : 'idle';
      curStreet.excavatorRig.setPose(pose, 0.18);
    } else if (curStreet?.excavatorRig?.setPose) {
      curStreet.excavatorRig.setPose('idle', 1);
    }
    lens.excavate(frame,progress);
    leadingPlane.constant=frame.ax*frame.ux+frame.az*frame.uz+frame.L*progress;
    for(const truth of truths) truth.visible=progress>0;
    if(actualSolids) actualSolids.visible=progress>0;
    for(const e of events) {
      // Respect depth testing so buried strike markers never project over unopened foreground asphalt.
      const marker=new THREE.Mesh(new THREE.OctahedronGeometry(0.14),new THREE.MeshBasicMaterial({
        color:e.kind==='strike'?0xe33525:0xffbf45,depthTest:true}));
      marker.position.set(e.position.x,e.position.y,e.position.z); marker.renderOrder=8; scene.add(marker); markers.push(marker);
      // Thin vertical leader pin from deep/edge witness point up to trench bottom/surface only if offset from floor
      const linePts = [
        new THREE.Vector3(e.position.x, e.position.y, e.position.z),
        new THREE.Vector3(e.position.x, Math.min(-0.08, Math.max(-frame.depth + 0.12, e.position.y + 0.42)), e.position.z),
      ];
      const pin = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(linePts),
        new THREE.LineBasicMaterial({ color: e.kind === 'strike' ? 0xff6b5b : 0xffd166, depthTest: true })
      );
      scene.add(pin); effects.push(pin);
      // Restrained utility-specific consequence indicator (depthTest: true prevents kerb/road bleed-through).
      if (e.kind === 'strike') {
        if (e.type === 'water' || e.type === 'sewer') {
          const puddle = new THREE.Mesh(
            new THREE.CircleGeometry(0.36, 18).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: e.type === 'water' ? 0x2d8fd5 : 0x4b7f48, transparent: true, opacity: 0.48, depthWrite: false, depthTest: true })
          );
          puddle.position.set(e.position.x, Math.max(-frame.depth + 0.03, e.position.y - 0.10), e.position.z);
          puddle.renderOrder = 7;
          scene.add(puddle); effects.push(puddle);
        } else {
          const halo = new THREE.Mesh(
            new THREE.RingGeometry(0.20, 0.28, 20).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: e.type === 'power' ? 0xffae1a : 0x9b6dff, side: THREE.DoubleSide, transparent: true, opacity: 0.78, depthTest: true })
          );
          halo.position.set(e.position.x, Math.min(-0.05, e.position.y + 0.06), e.position.z);
          halo.renderOrder = 7;
          scene.add(halo); effects.push(halo);
        }
      }
      lastEvent=`${e.id} · ${e.kind==='strike'?consequences[e.type]:e.kind}`;
    }
    $('progress').value=progress;
    $('execution').textContent=`${run.phase==='COMPLETED'?'Completed':'Excavating'} ${Math.floor(progress*100)}% · ${lastEvent}`;
    if(run.phase==='COMPLETED') {
      for(const truth of truths) { truth.material.clippingPlanes=null; truth.material.needsUpdate=true; }
      if(actualSolids) for(const m of actualSolids.children) { m.material.clippingPlanes=null; m.material.needsUpdate=true; }
      renderDebriefDOM($('debrief'), run.snapshot, run.report, coverage, onSelectUtility);
      $('reset').textContent='Replay this seed';
    }
  }};
}
