import * as THREE from 'three';
import { footprintCoverage, coverageAt, coverageLabels } from './coverage.js';

const fixed=n=>Number(n).toFixed(2);
const percent=n=>Math.round(n*100)+'%';

export function createVRMenu({planner,holes,guidance,execution,coverage, settings, section, inspect, onSelectUtility}) {
  let tab='plan', page=0;
  const go=name=>{tab=name;page=0;};
  function view() {
    const actions=[];
    const button=(id,label,run)=>actions.push({id,label,run});
    const nav=(id,label)=>button(id,label,()=>go(id));
    const {run}=execution, s=run.snapshot, r=run.report, t=planner.state;
    let title, rows=[];
    if(section?.visible && planner.risk && !execution.reviewing) {
      title='Trench cross-section';
      button('stationBack','Previous station',()=>section.step(-1));
      button('stationNext','Next station',()=>section.step(1));
      button('utility','Highlight next utility',()=>section.next());
      button('closeSection','Back',()=>section.open(false));
      return {title,rows,actions,section};
    }
    if (run.phase==='COMPLETED') {
      title='Excavation debrief';
      if (page===0) rows=[
        `${r.strikes} struck · ${r.near} near misses · ${r.avoided} avoided`,
        `${fixed(s.length)} m × ${s.trench.width} m × ${s.trench.depth} m · ${s.observations.length} holes used`,
        'Mapped risk at commit '+percent(s.risk.overall),
        `Decision loss ${fixed(s.decisionLoss)} · realized loss ${fixed(r.realizedLoss)}`,
        'Synthetic losses · lower is better',
        s.coverage.map(c=>coverageLabels[c]).join(' / '),
        'Unmapped exposure is unquantified.',
      ];
      else {
        const e=r.outcomes[page-1], p=e.position, area=coverageAt(coverage,p);
        title=e.id+' · '+e.kind;
        rows=[`At x ${fixed(p.x)} m · clearance ${fixed(e.clearance)} m`,
          'Lateral z / depth, metres',
          area==='none'||area==='outside'?'No local record':
            `Record: ${fixed(e.recordedZ)} / ${e.recordedY===null?'unknown':fixed(-e.recordedY)}`,
          `Estimate: ${fixed(e.estimatedZ)} / ${fixed(-e.estimatedY)}`,
          `Actual: ${fixed(p.z)} / ${fixed(-p.y)}`,coverageLabels[area]];
      }
      button('prev','Previous',()=>{page=(page+r.outcomes.length)%(r.outcomes.length+1);});
      button('next','Next',()=>{page=(page+1)%(r.outcomes.length+1);});
      button('replay','Replay this seed',()=>{execution.replay();go('plan');});
    } else if (run.phase!=='PLANNING') {
      title='Excavating · '+percent(run.progress);
      rows=[execution.lastEvent || 'Advancing from trench start','Black lines reveal actual positions.'];
    } else {
      const risk=planner.risk;
      const mode=t.mode==='trench'?'Place trench point':t.mode==='hole'?'Place test hole':'Inspect';
      const plan=risk?`${fixed(risk.length)} × ${t.width} × ${t.depth} m · mapped risk ${percent(risk.overall)}`:
        t.a?'First point set · place the end':'No trench · choose Plan trench';
      const areas=risk?footprintCoverage(coverage,t).map(c=>coverageLabels[c]).join(' / '):'';
      if (execution.reviewing) {
        title='Confirm excavation';
        rows=[plan,areas,'Unmapped exposure is unquantified.', 'Confirm locks edits and starts excavation.'];
        button('cancel','Cancel',execution.cancel);
        button('confirm','Confirm and dig',execution.confirm);
      } else if (tab==='guide') {
        title='Investigation guidance';
        const g=guidance.result, best=g?.results[0];
        const lossRow=g&&g.bestLoss!=null?`Loss ${fixed(g.currentLoss)} → ${fixed(g.bestLoss)} · shift ${g.bestShift} m`:
          g?`Recommended shift: ${g.bestShift} m`:'Request guidance for the current trench.';
        rows=[plan,`Holes left: ${holes.remaining}`,guidance.busy?'Calculating guidance…':lossRow];
        if(g) rows.push(best?.net>0?`Top hole x ${fixed(best.x)}, z ${fixed(best.z)} · net ${fixed(best.net)}`:'No hole exceeds its cost.');
        if(risk&&!guidance.busy) button('suggest','Calculate',guidance.suggest);
        if(g) button('apply','Apply plan',guidance.apply);
        if(best?.net>0 && holes.canDig(best)) button('dig','Dig top hole',guidance.dig);
        nav('plan','Back');
      } else if(tab==='settings' || tab==='view') {
        const planning=tab==='settings';
        title=planning?'Plan settings':'Inspection settings';
        for(const [id,label,step] of planning?
          [['twidth','Width m',.1],['tdepth','Depth m',.1],['near','Near miss m',.05],['hcost','Hole cost',.05]]:
          [['clip','Cutaway',1],['opacity','Opacity',.05],['lensr','Lens m',.1]]) {
          for(const sign of [-1,1]) button(id+sign,`${label} ${fixed(settings.value(id))} ${sign<0?'−':'+'}`,
            ()=>settings.adjust(id,sign*step));
        }
        if(!planning) for(const id of ['coverage','shells','xray']) button(id,(id==='xray'?'X-ray':id)+' '+(settings.value(id)?'on':'off'),()=>settings.toggle(id));
        nav('plan','Back');
      } else {
        const picked=!t.mode ? inspect?.() : null;
        if(picked){
          title=picked.title;
          rows=picked.rows;
          button('clearSelect','Clear selection',()=>onSelectUtility?.(null));
        }else{
          title=mode+' · '+holes.remaining+' holes left';
          rows=[plan,areas || 'Aim at a pipe or street and press trigger.', 'Grip: X-ray · stick press: teleport'];
        }
        const modeAction=(id,label,m)=>button(id,label,()=>{
          planner.setMode(t.mode===m?null:m);window.dispatchEvent(new Event('modechange'));
        });
        modeAction('draw','Plan trench','trench');
        if(holes.remaining) modeAction('hole','Test hole','hole');
        nav('settings','Plan settings');nav('view','View settings');
        if(risk) { nav('guide','Guidance');button('review','Review commit',execution.review); }
        if(t.a) button('clear','Clear trench',()=>planner.clear());
      }
    }
    if(section && planner.risk && !execution.reviewing &&
        (run.phase!=='PLANNING' || tab==='plan')) button('section','Cross-section',()=>section.open(true));
    return {title,rows,actions};
  }
  return {view, activate(id) {
    const action=view().actions.find(a=>a.id===id);
    if(action) {action.run();return true;} return false;
  }};
}

// One texture and one ray target. UV coordinates select the same rectangles that are drawn.
export function createVRPanel(menu) {
  const canvas=document.createElement('canvas');
  canvas.width=960;canvas.height=720;
  const ctx=canvas.getContext('2d'), texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry(1.2,.9),
    new THREE.MeshBasicMaterial({map:texture,depthTest:false,depthWrite:false,toneMapped:false}));
  mesh.renderOrder=20;mesh.visible=false;
  let regions=[],previous='';
  function render(hover) {
    const {title,rows,actions,section}=menu.view();
    const key=JSON.stringify([title,rows,actions.map(a=>[a.id,a.label]),hover,section?.version]);
    if(key===previous)return;
    previous=key;
    ctx.fillStyle='#11202b';ctx.fillRect(0,0,960,720);
    ctx.fillStyle='#fff';ctx.font='bold 42px sans-serif';ctx.fillText(title,28,62,900);
    if(section)ctx.drawImage(section.canvas,12,76,936,468);
    ctx.font='32px sans-serif';
    rows.forEach((s,i)=>ctx.fillText(s,28,124+48*i,904));
    const top=Math.max(146+rows.length*48,706-Math.ceil(actions.length/2)*78);
    regions=actions.map((a,i)=>{
      const x=24+460*(i%2),y=top+78*Math.floor(i/2);
      ctx.fillStyle=hover===a.id?'#007c77':'#34526b';ctx.fillRect(x,y,444,64);
      ctx.fillStyle='white';ctx.fillText(a.label,x+15,y+44,414);
      return {id:a.id,x,y};
    });
    texture.needsUpdate=true;
  }
  return {mesh,render, pick(uv){
    const x=uv.x*960,y=(1-uv.y)*720;
    return regions.find(r=>x>=r.x&&x<=r.x+444&&y>=r.y&&y<=r.y+64)?.id;
  }, select:id=>menu.activate(id),
  dispose(){mesh.removeFromParent();texture.dispose();mesh.geometry.dispose();mesh.material.dispose();}};
}
