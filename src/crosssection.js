import { localPath, trenchFrame, trenchClearance, trenchContact, offsetPath } from './geometry.js';
import { queryBelief } from './belief.js';
import { coverageAt } from './coverage.js';

const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));

export function fractionAtPoint(frame,point) {
  return clamp(((point.x-frame.ax)*frame.ux+(point.z-frame.az)*frame.uz)/frame.L,0,1);
}

// A capsule is the union of balls along a finite segment. At each support
// direction in the slice, maximize the projected disk edge over that segment.
export function slicePath(world,frame,station,radius) {
  const path=localPath(world,frame), cuts=[];
  for(let i=1;i<path.length;i++) {
    const a=path[i-1], b=path[i];
    const d=a.x-station, dx=b.x-a.x, dz=b.z-a.z, dy=b.y-a.y;
    if(Math.min(d,d+dx)>radius || Math.max(d,d+dx)<-radius) continue;
    const t=dx===0 ? .5 : clamp(-d/dx,0,1);
    const polygon=[];
    for(let j=0;j<64;j++) {
      const angle=j*Math.PI/32, u=Math.cos(angle), v=Math.sin(angle);
      const slope=u*dz+v*dy;
      // Optimal signed distance from the plane for this support direction.
      const q=dx===0 ? (slope>0?1:0) :
        clamp((Math.sign(dx)*radius*slope/Math.hypot(slope,dx)-d)/dx,0,1);
      const r=Math.sqrt(Math.max(0,radius**2-(d+dx*q)**2));
      polygon.push([a.z+q*dz+r*u,a.y+q*dy+r*v]);
    }
    cuts.push({polygon, lateral:a.z+t*dz, y:a.y+t*dy,
      x:world[i-1].x+t*(world[i].x-world[i-1].x), z:world[i-1].z+t*(world[i].z-world[i-1].z)});
  }
  return cuts;
}

// Intersect the actual posterior shell triangles already rendered in the street.
// This retains the correlated, separate y/z radii even at oblique section angles.
export function shellSegments(geometry,frame,station) {
  const pos=geometry.attributes.position, idx=geometry.index.array;
  const local=Array.from({length:pos.count},(_,i)=>{
    const x=pos.getX(i)-frame.ax,z=pos.getZ(i)-frame.az;
    return [x*frame.ux+z*frame.uz-station,x*frame.nx+z*frame.nz,pos.getY(i)];
  });
  const segments=[];
  for(let i=0;i<idx.length;i+=3){
    const d0=local[idx[i]][0], d1=local[idx[i+1]][0], d2=local[idx[i+2]][0];
    if(Math.min(d0,d1,d2)>0 || Math.max(d0,d1,d2)<0) continue;
    const hits=[];
    for(let j=0;j<3;j++){
      const a=local[idx[i+j]], b=local[idx[i+(j+1)%3]];
      if(a[0]===0) hits.push(a.slice(1));
      else if(a[0]*b[0]<0){
        const t=a[0]/(a[0]-b[0]);
        hits.push([a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])]);
      }
    }
    if(hits.length>=2) segments.push(hits);
  }
  return segments;
}

export function sectionData({trench,fraction,lines,shells,coverage,phase,progress,threshold}) {
  const f=trenchFrame(trench);
  if(!f) return null;
  const station=clamp(fraction,0,1)*f.L;
  const revealed=phase==='COMPLETED'||(phase==='EXCAVATING' && progress>0 && fraction<=progress);
  function profile(path,radius,measure=true){
    const cuts=slicePath(path,f,station,radius);
    const local=localPath(path,f);
    const clearance=measure?trenchClearance(local,radius,f,station,station).clearance:null;
    const contact=measure && trenchContact(local,radius,f,station,station);
    return {cuts,clearance,contact};
  }
  const utilities=lines.map((line,i)=>{
    const estimated=profile(offsetPath(line.recorded,line.belief.z.m,line.belief.y.m),line.radius);
    const recorded=slicePath(line.recorded,f,station,line.radius)
      .filter(c=>!['none','outside'].includes(coverageAt(coverage,c)));
    const actual=revealed?profile(line.truth,line.radius,phase==='COMPLETED'):null;
    const witness=estimated.cuts.reduce((best,c)=>!best || Math.abs(c.lateral)<Math.abs(best.lateral)?c:best,null);
    return {id:line.id,color:line.color,radius:line.radius,diameter:2*line.radius,
      knownDepth:line.record.depthAvailable,estimated,recorded,actual,witness,
      belief:witness?queryBelief(line,witness.x):null,
      shell:shellSegments(shells[i].geometry,f,station)};
  });
  return {frame:f,station,origin:{x:f.ax+station*f.ux,z:f.az+station*f.uz},revealed,utilities,threshold};
}
