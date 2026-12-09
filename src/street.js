import * as THREE from 'three';
import { coverageLabels } from './coverage.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { strata, surfaces, createSurfaceLibrary, tiled, disposeMeshes } from './materials.js';
import { makeLabel } from './labels.js';
import { mulberry32 } from './utilities.js';

// Street with layered soil, surface features, buildings and a "records silent" area.
// mats = ground and soil (slider, cut-away); extras = flat surface details that the X-ray lens must also cut.
export function buildStreet(coverage, lines, library, sharedClip = null) {
  const ownsLibrary=!library;
  library ??=createSurfaceLibrary();
  const group=new THREE.Group(), mats=[], soilMats=[], extras=[];
  const MUTED_SOIL=new THREE.Color(0x283038);
  const clip=sharedClip ?? new THREE.Plane(new THREE.Vector3(0,0,-1),8);
  const clipped={clippingPlanes:[clip],side:THREE.DoubleSide};
  function substrate(pattern,color,roughness=1) {
    const m=library.material(pattern,{...clipped,color,roughness});
    mats.push(m);return m;
  }
  function place(geometry,material,x,y,z,flat=false) {
    const m=new THREE.Mesh(geometry,material);
    if(flat)m.rotation.x=-Math.PI/2;
    m.position.set(x,y,z);group.add(m);return m;
  }
  function mergeFlat(pieces,material,y,tilePeriod=0) {
    if(!pieces.length) return;
    const g=mergeGeometries(pieces);
    pieces.forEach(p=>p.dispose());
    if(tilePeriod) tiled(g,tilePeriod);
    place(g,material,0,y,0,true);
  }
  const capGroup=new THREE.Group();
  for(const layer of strata) {
    // Tiny vertical inset prevents coplanar Z-fighting between adjacent translucent strata.
    const thickness=Math.max(0.01,(layer.top-layer.bottom)-0.002);
    const g=tiled(new THREE.BoxGeometry(60,thickness,16),1.8,.8);
    const m=substrate(layer.pattern,layer.color,layer.roughness??.95);
    soilMats.push({m,base:new THREE.Color(layer.color)});
    place(g,m,0,(layer.top+layer.bottom)/2,0);
    // Solid vertical soil cap moves with the cutaway slider so sliced strata stay closed.
    const capFace=new THREE.Mesh(tiled(new THREE.PlaneGeometry(60,thickness),1.8,.8),m);
    capFace.position.y=(layer.top+layer.bottom)/2;
    capGroup.add(capFace);
  }
  capGroup.visible=false;
  group.add(capGroup);
  place(tiled(new THREE.PlaneGeometry(60,8),2),substrate('asphalt',surfaces.asphalt,.96),0,.01,0,true);
  const sidewalk=tiled(new THREE.PlaneGeometry(60,4),2,1.33);
  const curb=tiled(new THREE.BoxGeometry(60,.15,.2),1,.4);
  const paving=substrate('concrete',surfaces.concrete,.94), edging=substrate('curb',surfaces.curb,.87);
  for(const side of [-1,1]){
    place(sidewalk,paving,0,.01,side*6,true);place(curb,edging,0,.075,side*4.1);
  }
  // Roadside concrete gutter strips frame the asphalt-to-curb transition.
  const gutters=[];
  for(const z of [-3.92,3.92]) gutters.push(new THREE.PlaneGeometry(60,.16).translate(0,-z,0));
  mergeFlat(gutters,paving,.02,2);
  // Merge flat surface details per material while keeping world coordinates for the lens shader.
  const paint=library.material('asphalt',{...clipped,color:surfaces.marking,roughness:.88});
  const markings=[];
  for(let x=-28;x<=28;x+=4) markings.push(new THREE.PlaneGeometry(1.8,.15).translate(x,0,0));
  for(const z of [-3.55,3.55]) markings.push(new THREE.PlaneGeometry(59,.1).translate(0,z,0));
  for(const x of [-25,25]) for(let z=-3.0;z<=3.0;z+=1.0) markings.push(new THREE.PlaneGeometry(1.4,.42).translate(x,-z,0));
  mergeFlat(markings,paint,.03,2);
  extras.push(paint);

  const iron=library.material('iron',{...clipped,color:0x727774,metalness:.52,roughness:.68});
  const rim=new THREE.MeshStandardMaterial({...clipped,color:0x767e7d,metalness:.55,roughness:.57});
  const covers=[], rings=[], aprons=[], serviceMaterials=new Map(), serviceHatches=new Map();
  for(const l of lines) {
    if (!l.recorded?.length) continue;
    const indices = l.recorded.length >= 7 ? [2, 6] : [...new Set([
      Math.floor((l.recorded.length - 1) * 0.25),
      Math.ceil((l.recorded.length - 1) * 0.75),
    ])];
    for(const i of indices){
      const p=l.recorded[i];
      if (!p) continue;
      if(l.type==='sewer'){
        aprons.push(new THREE.RingGeometry(.55,.68,32).translate(p.x,-p.z,0));
        covers.push(new THREE.CircleGeometry(.45,32).translate(p.x,-p.z,0));
        rings.push(new THREE.RingGeometry(.45,.55,32).translate(p.x,-p.z,0));
      }else{
        if(!serviceMaterials.has(l.type)){
          serviceMaterials.set(l.type,library.material('iron',{...clipped,color:l.color,roughness:.72,metalness:.24}));
          serviceHatches.set(l.type,[]);
        }
        aprons.push(new THREE.PlaneGeometry(.64,.64).translate(p.x,-p.z,0));
        serviceHatches.get(l.type).push(new THREE.PlaneGeometry(.5,.5).translate(p.x,-p.z,0));
      }
    }
  }
  mergeFlat(aprons,edging,.04,1);
  mergeFlat(covers,iron,.05);
  mergeFlat(rings,rim,.05);
  for(const [type,pieces] of serviceHatches) mergeFlat(pieces,serviceMaterials.get(type),.05);

  const drain=library.material('drain',{...clipped,color:0x626863,metalness:.37,roughness:.78});
  const drainAprons=[], grates=[];
  for(const [x,z] of [[-16,-3.78],[16,-3.78],[-12,3.78],[12,3.78]]){
    drainAprons.push(new THREE.PlaneGeometry(.96,.48).translate(x,-z,0));
    grates.push(new THREE.PlaneGeometry(.75,.3).translate(x,-z,0));
  }
  mergeFlat(drainAprons,paving,.035,1);
  mergeFlat(grates,drain,.045);
  extras.push(iron,rim,drain,...serviceMaterials.values());

  // buildings along both sides (later: they depend on the utilities that serve them)
  const rng = mulberry32(3), buildings = [], parapets = [], plinths = [];
  for (const side of [-1, 1]) for (let x = -26; x <= 26; x += 7) {
    const d = 5 + rng() * 3, h = 3 + rng() * 6, bz = side * (10.5 + d / 2);
    const geometry=tiled(new THREE.BoxGeometry(5.5,h,d),2.75,3);
    const {uv,normal}=geometry.attributes;
    for(let i=0;i<uv.count;i++) if(Math.abs(normal.getY(i))>.9) uv.setXY(i,0.04,0.15);
    const b=new THREE.Mesh(geometry,library.material('facade',{roughness:.94,
      color:new THREE.Color().setHSL(.08+rng()*.06,.12,.62+rng()*.12)}));
    b.position.set(x, h / 2, bz);
    group.add(b); buildings.push(b);
    parapets.push(new THREE.BoxGeometry(5.7, 0.24, d + 0.2).translate(x, h + 0.12, bz));
    plinths.push(new THREE.BoxGeometry(5.65, 1.15, d + 0.15).translate(x, -0.075, bz));
  }
  const trimMat=new THREE.MeshStandardMaterial({color:0x62676d,roughness:.88});
  const plinthMat=library.material('curb',{color:0x8c887e,roughness:.92});
  const parapetMesh=new THREE.Mesh(mergeGeometries(parapets),trimMat);
  const plinthMesh=new THREE.Mesh(tiled(mergeGeometries(plinths),2,1),plinthMat);
  parapets.forEach(g=>g.dispose());plinths.forEach(g=>g.dispose());
  group.add(parapetMesh,plinthMesh);
  // open ground around the street (a big square with a street-shaped hole) + retaining skirt + solid subbase floor at -3 m
  const outer = new THREE.Shape([new THREE.Vector2(-100, -100), new THREE.Vector2(100, -100), new THREE.Vector2(100, 100), new THREE.Vector2(-100, 100)]);
  outer.holes.push(new THREE.Path([new THREE.Vector2(-30, -8), new THREE.Vector2(-30, 8), new THREE.Vector2(30, 8), new THREE.Vector2(30, -8)]));
  const fieldGeom = new THREE.ShapeGeometry(outer);
  const fieldUv = fieldGeom.attributes.uv;
  for (let i = 0; i < fieldUv.count; i++) fieldUv.setXY(i, fieldUv.getX(i) / 4, fieldUv.getY(i) / 4);
  const field = new THREE.Mesh(fieldGeom, library.material('grass', { color: 0x778961, roughness: 0.96 }));
  field.rotation.x = -Math.PI / 2; field.position.y = -0.02;
  const skirtGeoms = [
    new THREE.PlaneGeometry(80, 3.04).translate(0, -1.52, -8.02),
    new THREE.PlaneGeometry(80, 3.04).rotateY(Math.PI).translate(0, -1.52, 8.02),
    new THREE.PlaneGeometry(16.04, 3.04).rotateY(Math.PI / 2).translate(-30.02, -1.52, 0),
    new THREE.PlaneGeometry(16.04, 3.04).rotateY(-Math.PI / 2).translate(30.02, -1.52, 0),
  ];
  const skirt = new THREE.Mesh(
    tiled(mergeGeometries(skirtGeoms), 2.4, 1.2),
    library.material('earth', { ...clipped, color: 0x564c41, roughness: 0.96, side: THREE.FrontSide }),
  );
  skirtGeoms.forEach(g => g.dispose());
  const subbase = new THREE.Mesh(
    tiled(new THREE.PlaneGeometry(60, 16), 2.4, 2.4),
    library.material('gravel', { color: 0x4b453e, roughness: 0.97, side: THREE.FrontSide }),
  );
  subbase.rotation.x = -Math.PI / 2;
  subbase.position.y = -3.02;
  group.add(field, skirt, subbase);

  const overlay = new THREE.Group(), patches = [];
  const tile = new THREE.PlaneGeometry(1, 1);
  for (const band of coverage) {
    const patch = new THREE.Mesh(tile, new THREE.MeshBasicMaterial({
      color: band.color, transparent: true, opacity: 0.18, depthWrite: false }));
    patch.rotation.x = -Math.PI / 2;
    patch.renderOrder = 1;
    patch.scale.set(band.maxX - band.minX, 16, 1);
    patch.position.set((band.minX + band.maxX) / 2, 0.06, 0);
    const note = makeLabel(2.6, 0.44);
    note.set(coverageLabels[band.status]);
    note.sprite.material.depthTest = true;
    note.sprite.position.set(patch.position.x, 0.38, -7.35);
    overlay.add(patch, note.sprite);
    patches.push(patch);
  }
  group.add(overlay);

  let userOpacity=1, belowGround=false;
  function syncCutaway() {
    const sliced=clip.constant<7.99 && clip.constant>-7.99;
    capGroup.visible=sliced && !belowGround;
    if(sliced) capGroup.position.z=clip.constant-0.002;
    const muted=userOpacity<1 || belowGround || clip.constant<7.99;
    for(const p of patches) p.material.opacity=muted?0.06:0.18;
  }
  function applyVisibility() {
    const value=belowGround?Math.min(userOpacity,0.14):userOpacity;
    const transparent=value<1;
    for(const m of mats) {
      const nextSide=transparent?THREE.FrontSide:THREE.DoubleSide;
      if(m.transparent!==transparent || m.side!==nextSide){
        m.transparent=transparent;m.side=nextSide;m.needsUpdate=true;
      }
      m.depthWrite=!transparent;m.opacity=value;
    }
    for(const m of extras) {
      const nextSide=belowGround?THREE.FrontSide:THREE.DoubleSide;
      if(m.side!==nextSide){m.side=nextSide;m.needsUpdate=true;}
    }
    for(const {m,base} of soilMats) {
      if(transparent) m.color.copy(base).lerp(MUTED_SOIL,0.55);
      else m.color.copy(base);
    }
    syncCutaway();
  }
  function setOpacity(value) {
    userOpacity=value;
    applyVisibility();
  }
  function setBelowGround(below) {
    if(below===belowGround) return;
    belowGround=below;
    applyVisibility();
  }
  return {group,overlay,clip,mats,extras,buildings,setOpacity,setBelowGround,syncCutaway,setSee:on=>setOpacity(on ? 0.25 : 1),
    dispose(){disposeMeshes(group);if(ownsLibrary)library.dispose();}};
}
