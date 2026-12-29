import * as THREE from 'three';
import { fractionAtPoint, sectionData } from './crosssection.js';
import { trenchFrame } from './geometry.js';
import { strata, surfaces } from './materials.js';

const W=960,H=480,scale=72,cx=480,grade=64;
const X=u=>cx+u*scale, Y=y=>grade-y*scale;
const color=n=>'#'+n.toString(16).padStart(6,'0');
const fmt=n=>n.toFixed(2);

function interval(origin,normal,limit) {
  if(Math.abs(normal)<1e-12) return Math.abs(origin)<=limit?[-Infinity,Infinity]:[Infinity,-Infinity];
  const a=(-limit-origin)/normal,b=(limit-origin)/normal;
  return [Math.min(a,b),Math.max(a,b)];
}
function span(data,halfWidth) {
  const x=interval(data.origin.x,data.frame.nx,30),z=interval(data.origin.z,data.frame.nz,halfWidth);
  return [Math.max(-6,x[0],z[0]),Math.min(6,x[1],z[1])];
}
function draw(canvas,d,selected) {
  const c=canvas.getContext('2d'), f=d.frame, util=d.utilities[selected];
  const rect=(x,y,w,h,fill)=>{c.fillStyle=fill;c.fillRect(x,y,w,h);};
  const text=(s,x,y,size=21,fill='#e9f0f1')=>{
    c.font=`${size}px system-ui, sans-serif`;c.fillStyle=fill;c.fillText(s,x,y);
  };
  function line(points,stroke,width=1,fill=null,closed=false) {
    c.beginPath();points.forEach(([u,y],i)=>i?c.lineTo(X(u),Y(y)):c.moveTo(X(u),Y(y)));
    if(closed)c.closePath();
    if(fill){c.fillStyle=fill;c.fill();}
    c.strokeStyle=stroke;c.lineWidth=width;c.stroke();
  }
  rect(0,0,W,H,'#13242d');
  text(`SECTION   ${fmt(d.station)} / ${fmt(f.L)} m`,18,29,23);
  text(`Trench   ${fmt(f.half*2)} m wide × ${fmt(f.depth)} m deep`,500,29,22);
  c.save();c.beginPath();c.rect(X(-6),42,12*scale,Y(-3.25)-42);c.clip();
  const [lo,hi]=span(d,8),[roadLo,roadHi]=span(d,4);
  if(hi>lo){
    strata.forEach(({top,bottom,color:tint,pattern},index)=>{
      const yTop=Y(top), h=(top-bottom)*scale, yMid=Y((top+bottom)/2);
      rect(X(lo),yTop,(hi-lo)*scale,h,color(tint));
      // Lightweight layer-specific marks echo 3D soil textures without extra scene geometry.
      for(let x=X(lo)+12;x<X(hi)-12;x+=26+index*5){
        if(pattern==='sand') rect(x,yMid-4,2,2,'#ffffff44'), rect(x+9,yMid+5,2,2,'#13242d33');
        else if(pattern==='gravel') rect(x,yMid-3,4,3,'#ffffff3a'), rect(x+11,yMid+3,3,2,'#13242d40');
        else rect(x,yMid,9+index*2,1.2,pattern==='compacted'?'#13242d38':'#ffffff38');
      }
      if(bottom>-3) rect(X(lo),Y(bottom)-.5,(hi-lo)*scale,1.2,'#13242d66');
    });
    if(hi-lo>3) {
      c.font='14px system-ui, sans-serif';
      for(const {top,bottom,name} of strata) {
        const yMid=Y((top+bottom)/2);
        const labelW=(c.measureText?c.measureText(name).width:name.length*7.5)+10;
        rect(X(lo)+4,yMid-9,labelW,18,'rgba(19, 36, 45, 0.56)');
        text(name,X(lo)+9,yMid+5,14,'#fff5e4');
      }
    }
    rect(X(lo),grade-4,(hi-lo)*scale,5,color(surfaces.concrete));
    if(roadHi>roadLo)rect(X(roadLo),grade-5,(roadHi-roadLo)*scale,6,color(surfaces.asphalt));
  }
  for(let u=-6;u<=6;u++)line([[u,0],[u,-3.2]],'#ddffff28');
  for(let depth=0;depth<=3;depth++)line([[-6,-depth],[6,-depth]],'#ddffff38');
  line([[-f.half,0],[-f.half,-f.depth],[f.half,-f.depth],[f.half,0]],'#aef6ee',3,'#102d39a0');
  for(const l of d.utilities){
    const tint=color(l.color);
    c.save();c.globalAlpha=0.68;
    c.setLineDash([5,4]);c.beginPath();
    for(const points of l.shell){c.moveTo(X(points[0][0]),Y(points[0][1]));c.lineTo(X(points[1][0]),Y(points[1][1]));}
    c.strokeStyle=tint;c.lineWidth=1.3;c.stroke();c.setLineDash([]);
    c.restore();
    for(const cut of l.estimated.cuts)line(cut.polygon,l===util?'#f7f7eb':'#13242db0',l===util?2.4:1.2,tint,true);
    for(const cut of l.recorded){
      const y=l.knownDepth?cut.y:0;
      line([[cut.lateral-.055,y],[cut.lateral+.055,y]],'#fff',2);
      line([[cut.lateral,y-.055],[cut.lateral,y+.055]],'#fff',2);
    }
    if(l.actual)for(const cut of l.actual.cuts) line(cut.polygon,'#0b1114',3,null,true);
  }
  c.restore();
  for(let u=-6;u<=6;u+=2)text(String(u),X(u)-6,331,18,'#cddbe0');
  for(let y=0;y<=3;y++)text(y+' m',8,Y(-y)+6,17,'#eff7f7');
  text('Lateral offset (m)  ·  depth (m)',330,355,17,'#bcced4');
  const cut=util?.witness;
  const status=p=>p.contact?'contact':p.clearance<=d.threshold?'near miss':'clear';
  if (!util) {
    text('No utilities modeled in this scenario',18,386,22);
    return 'No utilities modeled in this scenario';
  }
  text(`${util.id}   Ø ${fmt(util.diameter)} m   ·   ${cut?'est. depth '+fmt(-cut.y)+' m, offset '+fmt(cut.lateral)+' m':'estimate outside slice'}`,18,386,22);
  const estimate=util.estimated;
  text(`3D gap to slice   estimate ${fmt(estimate.clearance)} m (${status(estimate)})`+
    (util.actual?.clearance!=null?`   ·   actual ${fmt(util.actual.clearance)} m (${status(util.actual)})`:'')+
    `   ·   near ≤ ${fmt(d.threshold)} m`,18,415,20);
  text(util.knownDepth?'Record +':'Depth assumed · record + at grade',18,446,19);
  text('Solid: estimate   ·   dashed: uncertainty'+(d.revealed?'   ·   black: actual':''),345,446,19);
  const stats=util.belief;
  const basis=!util.recorded.length?'No local record crossing':!util.knownDepth?'Nominal depth used':'Record cross marks source position';
  const actual=util.actual?.cuts.reduce((a,b)=>!a||Math.abs(b.lateral)<Math.abs(a.lateral)?b:a,null);
  const actualText=actual?`Actual offset / depth: ${fmt(actual.lateral)} / ${fmt(-actual.y)} m`:
    d.revealed?'Actual pipe outside slice':basis;
  text(actualText+(stats?`   ·   model SD (world z / y): ${fmt(stats.z.sd)} / ${fmt(stats.y.sd)} m`:''),18,472,18,'#bcced4');
  return `${util.id} · ${util.knownDepth?'':'depth assumed · '}predicted clearance ${fmt(estimate.clearance)} m`+
    (d.revealed?' · actual positions revealed':'');
}

export function createSectionView({scene,planner,lines,shells,coverage,execution,measurement=null,onSelect=()=>{}}) {
  const $=id=>document.getElementById(id), canvas=$('sectionplot');
  canvas.width=W;canvas.height=H;
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  // Only the measured plot area is mapped into the street, at true metre scale.
  texture.repeat.set(12*scale/W,3.25*scale/H);
  texture.offset.set(X(-6)/W,1-Y(-3.25)/H);
  const sheet=new THREE.Mesh(new THREE.PlaneGeometry(12,3.25),new THREE.MeshBasicMaterial({
    map:texture,side:THREE.DoubleSide,toneMapped:false,transparent:true,opacity:0.78,depthTest:false}));
  sheet.visible=false;sheet.renderOrder=7;
  const frameLine=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-6,-1.625,0),new THREE.Vector3(6,-1.625,0),
    new THREE.Vector3(6,1.625,0),new THREE.Vector3(-6,1.625,0),
  ]),new THREE.LineBasicMaterial({color:0xaef6ee,transparent:true,opacity:0.65,depthTest:false}));
  frameLine.renderOrder=7;
  sheet.add(frameLine);
  scene.add(sheet);
  let previousEnabled,previousVisible,highlighted=null;
  let fraction=.5,selected=0,visible=false,showPlane=true,revision,key='',version=0;
  function syncHighlight(id) {
    if(id!==highlighted){highlighted=id;onSelect(id);}
  }
  const select=$('sectionutility');
  let syncedIds='';
  function syncUtilities() {
    const ids=lines.map(l=>l.id).join('|');
    if(ids===syncedIds) return;
    syncedIds=ids;
    select.options.length=0;
    for(const l of lines)select.add(new Option(l.id,l.id));
    selected=lines.length?Math.min(selected,lines.length-1):0;
    select.selectedIndex=selected;
  }
  syncUtilities();
  const model={
    canvas,get version(){return version;},get visible(){return visible;},
    open(value){
      visible=value;
      if(visible && measurement?.selection?.selA) {
        const idx = lines.findIndex(l => l.id === measurement.selection.selA);
        if (idx >= 0) selected = idx;
      }
      update();
    },
    setPlaneVisible(value){showPlane=!!value;sheet.visible=visible&&showPlane;},
    move(value){fraction=Math.min(1,Math.max(0,value));update();},
    step(direction){const L=execution.run.snapshot?.length??planner.risk?.length;if(L)model.move(fraction+direction*Math.min(.25,L/20)/L);},
    pickStation(point){
      const frame=trenchFrame(execution.run.snapshot?.trench??planner.state);
      if(frame)model.move(fractionAtPoint(frame,point));
    },
    next(){if(lines.length){selected=(selected+1)%lines.length;update();}},
    syncUtilities,
    update,dispose(){frameLine.geometry.dispose();frameLine.material.dispose();sheet.removeFromParent();sheet.geometry.dispose();sheet.material.dispose();texture.dispose();}
  };
  $('sectiontoggle').onclick=()=>model.open(!visible);
  $('sectionclose').onclick=()=>model.open(false);
  $('sectionstation').oninput=e=>model.move(+e.target.value);
  const planeToggle=$('sectionplane');
  if(planeToggle)planeToggle.onchange=e=>model.setPlaneVisible(e.target.checked);
  select.onchange=()=>{selected=select.selectedIndex;update();};
  function update(){
    syncUtilities();
    const run=execution.run, enabled=!!planner.risk;
    if(!enabled)visible=false;
    if(enabled!==previousEnabled || visible!==previousVisible){
      previousEnabled=enabled;
      previousVisible=visible;
      $('sectiontoggle').disabled=!enabled;
      $('sectionpane').hidden=!visible;
      $('sectiontoggle').setAttribute('aria-expanded',String(visible));
      sheet.visible=visible&&showPlane;
    }
    if(!visible){key='';syncHighlight(null);return;}
    syncHighlight(lines[selected]?.id??null);
    const reveal=run.phase==='EXCAVATING' && run.progress>0 && fraction<=run.progress;
    const threshold=run.snapshot?.threshold??Number($('near').value);
    const nextKey=[fraction,selected,run.phase,reveal,threshold,syncedIds].join('|');
    if(key===nextKey && revision===planner.revision)return;
    key=nextKey;revision=planner.revision;
    const data=sectionData({trench:run.snapshot?.trench??planner.state,fraction,lines,shells,coverage,
      phase:run.phase,progress:run.progress,threshold});
    $('sectionplot').setAttribute('aria-label',draw(canvas,data,selected));
    texture.needsUpdate=true;version++;
    sheet.position.set(data.origin.x,-3.25/2,data.origin.z);
    sheet.rotation.y=Math.atan2(-data.frame.nz,data.frame.nx);
    select.selectedIndex=selected;
    $('sectionstation').value=fraction;
    $('sectiondistance').textContent=fmt(data.station)+' m';
  }
  return model;
}
