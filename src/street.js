import * as THREE from 'three';
import { coverageLabels } from './coverage.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { strata, surfaces, createSurfaceLibrary, tiled, disposeMeshes } from './materials.js';
import { makeLabel } from './labels.js';
import { mulberry32 } from './utilities.js';

function createSkyDome() {
  const g = new THREE.SphereGeometry(118, 24, 14);
  const pos = g.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const zenith = new THREE.Color(0x7ca7d6);
  const mid = new THREE.Color(0xc2d7eb);
  const horizon = new THREE.Color(0xe3ebf2);
  const underground = new THREE.Color(0x1f2b35);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const ny = pos.getY(i) / 118;
    if (ny >= 0) {
      if (ny < 0.28) c.lerpColors(horizon, mid, ny / 0.28);
      else c.lerpColors(mid, zenith, (ny - 0.28) / 0.72);
    } else {
      c.lerpColors(horizon, underground, Math.min(1, -ny * 4));
    }
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, depthWrite: false, fog: false });
  const mesh = new THREE.Mesh(g, m);
  mesh.renderOrder = -20;
  return mesh;
}

function buildConstructionProps(library, clipped) {
  const props = new THREE.Group();
  props.name = 'constructionProps';

  // 1. Orange/white chevron Jersey barriers along road shoulder margin (outside z in [-3.8, 3.8] planning zone)
  const barrierPos = [
    [-9.2, -4.34], [-7.0, -4.34], [-4.8, -4.34], [-2.6, -4.34],
    [5.8, -4.34], [8.0, -4.34], [10.2, -4.34], [12.4, -4.34],
  ];
  const barrierGeom = tiled(new THREE.BoxGeometry(2.05, 0.78, 0.44), 1.0, 0.78);
  const barrierMat = library.material('chevron', { ...clipped, color: 0xeb5a28, roughness: 0.56, metalness: 0.06, side: THREE.FrontSide });
  const barriers = new THREE.InstancedMesh(barrierGeom, barrierMat, barrierPos.length);
  barriers.castShadow = barriers.receiveShadow = true;
  const dummy = new THREE.Object3D();
  barrierPos.forEach(([x, z], i) => {
    dummy.position.set(x, 0.41, z);
    dummy.rotation.set(0, z < 0 ? Math.PI : 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    barriers.setMatrixAt(i, dummy.matrix);
  });
  barriers.instanceMatrix.needsUpdate = true;
  props.add(barriers);

  // 2. High-visibility traffic cones along work staging zone & crosswalk edges
  const coneSpots = [
    [-10.9, -4.35], [-1.0, -4.35], [4.2, -4.35], [13.9, -4.35],
    [-10.9, 4.35], [-4.5, 4.35], [6.5, 4.35], [13.9, 4.35],
  ];
  const coneGeom = new THREE.ConeGeometry(0.18, 0.62, 14);
  const coneBaseGeom = new THREE.BoxGeometry(0.36, 0.05, 0.36);
  const coneMat = new THREE.MeshStandardMaterial({ ...clipped, color: 0xff621a, roughness: 0.42, metalness: 0.05 });
  const baseMat = new THREE.MeshStandardMaterial({ ...clipped, color: 0x22262b, roughness: 0.85 });
  const cones = new THREE.InstancedMesh(coneGeom, coneMat, coneSpots.length);
  const coneBases = new THREE.InstancedMesh(coneBaseGeom, baseMat, coneSpots.length);
  cones.castShadow = true;
  coneSpots.forEach(([x, z], i) => {
    dummy.position.set(x, 0.34, z);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    cones.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, 0.045, z);
    dummy.updateMatrix();
    coneBases.setMatrixAt(i, dummy.matrix);
  });
  cones.instanceMatrix.needsUpdate = true;
  coneBases.instanceMatrix.needsUpdate = true;
  props.add(cones, coneBases);

  // 3. Staged Mini-Excavator parked cleanly on north/south sidewalk apron (never occluding street lane)
  const excavator = new THREE.Group();
  excavator.name = 'siteExcavator';
  const yellowPaint = library.material('iron', { color: 0xe2a81d, roughness: 0.38, metalness: 0.25 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x282d33, roughness: 0.72, metalness: 0.45 });
  const cabGlass = library.material('glass', { color: 0x3b5368, roughness: 0.14, metalness: 0.38 });
  const beaconMat = new THREE.MeshStandardMaterial({ color: 0xff9b1c, emissive: 0xff7b00, emissiveIntensity: 0.65, roughness: 0.25 });

  for (const tz of [-0.62, 0.62]) {
    const track = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.44, 0.42), darkSteel);
    track.position.set(0, 0.24, tz);
    track.castShadow = track.receiveShadow = true;
    excavator.add(track);
  }
  const deck = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.42, 1.5), yellowPaint);
  deck.position.set(-0.15, 0.68, 0);
  deck.castShadow = deck.receiveShadow = true;
  const counterweight = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.56, 1.52), darkSteel);
  counterweight.position.set(-0.85, 0.78, 0);
  counterweight.castShadow = true;
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.05, 1.02), cabGlass);
  cab.position.set(0.05, 1.4, -0.15);
  cab.castShadow = true;
  const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.1, 1.08), yellowPaint);
  cabRoof.position.set(0.05, 1.96, -0.15);
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.14, 12), beaconMat);
  beacon.position.set(0.05, 2.08, -0.15);

  const boom = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.26, 0.24), yellowPaint);
  boom.position.set(1.12, 1.48, 0.32);
  boom.rotation.z = 0.55;
  boom.castShadow = true;
  const stick = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.25, 0.2), yellowPaint);
  stick.position.set(1.92, 1.38, 0.32);
  stick.rotation.z = -0.35;
  stick.castShadow = true;
  const bucket = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.48), darkSteel);
  bucket.position.set(2.24, 0.72, 0.32);
  bucket.rotation.z = 0.45;
  bucket.castShadow = true;

  excavator.add(deck, counterweight, cab, cabRoof, beacon, boom, stick, bucket);
  excavator.position.set(-7.6, 0.02, -5.85);
  excavator.rotation.y = 0.42;
  props.add(excavator);

  // 4. Cast-iron street lamps staggered away from center foreground (x=0) so view stays unobstructed
  const lampSpots = [[-19, -4.75], [-9.5, -4.75], [9.5, -4.75], [19, -4.75], [-19, 4.75], [-10.5, 4.75], [10.5, 4.75], [19, 4.75]];
  const poleGeom = new THREE.CylinderGeometry(0.06, 0.09, 4.2, 10);
  const armGeom = new THREE.BoxGeometry(0.1, 0.08, 1.05);
  const fixtureGeom = new THREE.BoxGeometry(0.26, 0.1, 0.44);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x353c44, metalness: 0.65, roughness: 0.42 });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0xfff3d6, emissive: 0xffe4a8, emissiveIntensity: 0.45, roughness: 0.2 });
  const poles = new THREE.InstancedMesh(poleGeom, poleMat, lampSpots.length);
  const arms = new THREE.InstancedMesh(armGeom, poleMat, lampSpots.length);
  const fixtures = new THREE.InstancedMesh(fixtureGeom, glowMat, lampSpots.length);
  poles.castShadow = arms.castShadow = true;
  lampSpots.forEach(([x, z], i) => {
    const dir = z < 0 ? 1 : -1;
    dummy.rotation.set(0, 0, 0);
    dummy.position.set(x, 2.12, z);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, 4.18, z + dir * 0.45);
    dummy.updateMatrix();
    arms.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, 4.12, z + dir * 0.9);
    dummy.updateMatrix();
    fixtures.setMatrixAt(i, dummy.matrix);
  });
  poles.instanceMatrix.needsUpdate = true;
  arms.instanceMatrix.needsUpdate = true;
  fixtures.instanceMatrix.needsUpdate = true;
  props.add(poles, arms, fixtures);

  // 5. Work-zone safety sign boards on tripod stands framing staging bay
  const signPostGeom = new THREE.BoxGeometry(0.07, 1.35, 0.07);
  const signBoardGeom = new THREE.BoxGeometry(0.95, 0.72, 0.06);
  const signBoardMat = library.material('caution', { color: 0xffb72b, roughness: 0.55 });
  for (const [sx, sz, rot] of [[-1.2, -5.3, -0.22], [13.5, -5.3, 0.28]]) {
    const post = new THREE.Mesh(signPostGeom, poleMat);
    post.position.set(sx, 0.68, sz);
    post.castShadow = true;
    const board = new THREE.Mesh(signBoardGeom, signBoardMat);
    board.position.set(sx, 1.38, sz);
    board.rotation.y = rot;
    board.castShadow = true;
    props.add(post, board);
  }

  return { props, excavator, poles, arms, fixtures, coneBases };
}

// Street with layered soil, surface features, buildings, staged work zone and a "records silent" area.
// mats = ground and soil (slider, cut-away); extras = flat surface details that the X-ray lens must also cut.
export function buildStreet(coverage, lines, library, sharedClip = null) {
  const ownsLibrary=!library;
  library ??=createSurfaceLibrary();
  const group=new THREE.Group(), mats=[], soilMats=[], extras=[];
  const MUTED_SOIL=new THREE.Color(0x283038);
  const clip=sharedClip ?? new THREE.Plane(new THREE.Vector3(0,0,-1),8);
  const clipped={clippingPlanes:[clip],side:THREE.DoubleSide};
  function substrate(pattern,color,roughness=1,bump=true) {
    const m=library.material(pattern,{...clipped,color,roughness,...(bump?{}:{bumpMap:null})});
    if(!bump) m.userData.noBump=true;
    mats.push(m);return m;
  }
  function place(geometry,material,x,y,z,flat=false,shadowFlags={receive:true,cast:false}) {
    const m=new THREE.Mesh(geometry,material);
    if(flat)m.rotation.x=-Math.PI/2;
    m.position.set(x,y,z);
    m.receiveShadow=!!shadowFlags.receive;
    m.castShadow=!!shadowFlags.cast;
    group.add(m);return m;
  }
  function mergeFlat(pieces,material,y,tilePeriod=0) {
    if(!pieces.length) return;
    const g=mergeGeometries(pieces);
    pieces.forEach(p=>p.dispose());
    if(tilePeriod) tiled(g,tilePeriod);
    place(g,material,0,y,0,true,{receive:true,cast:false});
  }
  const capGroup=new THREE.Group();
  for(const layer of strata) {
    // Tiny vertical inset prevents coplanar Z-fighting between adjacent translucent strata.
    const thickness=Math.max(0.01,(layer.top-layer.bottom)-0.002);
    const g=tiled(new THREE.BoxGeometry(60,thickness,16),1.8,.8);
    const m=substrate(layer.pattern,layer.color,layer.roughness??.95,false);
    soilMats.push({m,base:new THREE.Color(layer.color)});
    place(g,m,0,(layer.top+layer.bottom)/2,0,false,{receive:false,cast:false});
    // Solid vertical soil cap moves with the cutaway slider so sliced strata stay closed.
    const capFace=new THREE.Mesh(tiled(new THREE.PlaneGeometry(60,thickness),1.8,.8),m);
    capFace.position.y=(layer.top+layer.bottom)/2;
    capGroup.add(capFace);
  }
  capGroup.visible=false;
  group.add(capGroup);

  place(tiled(new THREE.PlaneGeometry(60,8),2),substrate('asphalt',surfaces.asphalt,.96),0,.01,0,true,{receive:true,cast:false});
  const sidewalk=tiled(new THREE.PlaneGeometry(60,4),2,1.33);
  const curb=tiled(new THREE.BoxGeometry(60,.15,.2),1,.4);
  const paving=substrate('concrete',surfaces.concrete,.94), edging=substrate('curb',surfaces.curb,.87);
  for(const side of [-1,1]){
    place(sidewalk,paving,0,.01,side*6,true,{receive:true,cast:false});
    place(curb,edging,0,.075,side*4.1,false,{receive:true,cast:true});
  }

  // Roadside concrete gutter strips + red fire-zone curb trim highlights along corner aprons.
  const gutters=[];
  for(const z of [-3.92,3.92]) gutters.push(new THREE.PlaneGeometry(60,.16).translate(0,-z,0));
  mergeFlat(gutters,paving,.02,2);

  const fireZoneMat=library.material('curb',{...clipped,color:0xb8372b,roughness:.76});
  const redCurbs=[];
  for(const x of [-25.5,25.5]) redCurbs.push(new THREE.PlaneGeometry(4.5,.22).translate(x,-4.1,0),new THREE.PlaneGeometry(4.5,.22).translate(x,4.1,0));
  mergeFlat(redCurbs,fireZoneMat,.155,1);
  extras.push(fireZoneMat);

  // Road markings: white outer edge lines, dashed lane dividers, crosswalks + double-yellow center divider at approach ends.
  const paint=library.material('asphalt',{...clipped,color:surfaces.marking,roughness:.85});
  const yellowPaint=library.material('asphalt',{...clipped,color:0xe5b126,roughness:.82});
  const markings=[], yellowMarkings=[];
  for(let x=-22;x<=22;x+=4) markings.push(new THREE.PlaneGeometry(1.9,.14).translate(x,0,0));
  for(const z of [-3.55,3.55]) markings.push(new THREE.PlaneGeometry(59,.11).translate(0,z,0));
  for(const x of [-25,25]) for(let z=-3.0;z<=3.0;z+=1.0) markings.push(new THREE.PlaneGeometry(1.4,.42).translate(x,-z,0));
  for(const sideX of [-27.5, 27.5]) for(const dz of [-0.14, 0.14]) {
    yellowMarkings.push(new THREE.PlaneGeometry(4.2,.09).translate(sideX,dz,0));
  }
  mergeFlat(markings,paint,.03,2);
  mergeFlat(yellowMarkings,yellowPaint,.031,2);
  extras.push(paint,yellowPaint);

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

  // Buildings along both sides with parapets, foundations, rooftop units, and specular glazed facade bands
  const rng = mulberry32(3), buildings = [], parapets = [], plinths = [], rooftopUnits = [];
  for (const side of [-1, 1]) for (let x = -26; x <= 26; x += 7) {
    const d = 5 + rng() * 3, h = 3.2 + rng() * 6, bz = side * (10.5 + d / 2);
    const geometry=tiled(new THREE.BoxGeometry(5.5,h,d),2.75,3);
    const {uv,normal}=geometry.attributes;
    for(let i=0;i<uv.count;i++) if(Math.abs(normal.getY(i))>.9) uv.setXY(i,0.04,0.15);
    const b=new THREE.Mesh(geometry,library.material('facade',{roughness:.88,metalness:.06,
      color:new THREE.Color().setHSL(.08+rng()*.06,.14,.64+rng()*.12)}));
    b.position.set(x, h / 2, bz);
    b.castShadow=b.receiveShadow=true;
    group.add(b); buildings.push(b);
    parapets.push(new THREE.BoxGeometry(5.75, 0.28, d + 0.24).translate(x, h + 0.14, bz));
    plinths.push(new THREE.BoxGeometry(5.68, 1.15, d + 0.18).translate(x, -0.075, bz));
    if(h > 5) {
      rooftopUnits.push(new THREE.BoxGeometry(1.4, 0.65, 1.3).translate(x + 0.8 * side, h + 0.6, bz));
    }
  }
  const trimMat=new THREE.MeshStandardMaterial({color:0x586067,roughness:.84,metalness:.14});
  const plinthMat=library.material('curb',{color:0x88847a,roughness:.92});
  const parapetMesh=new THREE.Mesh(mergeGeometries(parapets),trimMat);
  const plinthMesh=new THREE.Mesh(tiled(mergeGeometries(plinths),2,1),plinthMat);
  parapetMesh.castShadow=parapetMesh.receiveShadow=true;
  plinthMesh.castShadow=plinthMesh.receiveShadow=true;
  parapets.forEach(g=>g.dispose());plinths.forEach(g=>g.dispose());
  group.add(parapetMesh,plinthMesh);

  // Environmental horizon + sky dome + rooftop units kept outside `capGroup` check (children.length !== 5).
  const envGroup=new THREE.Group();
  envGroup.name='environmentHorizon';
  const skyDome=createSkyDome();
  envGroup.add(skyDome);
  if(rooftopUnits.length){
    const hvacMesh=new THREE.Mesh(mergeGeometries(rooftopUnits),trimMat);
    hvacMesh.castShadow=hvacMesh.receiveShadow=true;
    rooftopUnits.forEach(g=>g.dispose());
    envGroup.add(hvacMesh);
  }
  const distantGeoms=[];
  for(let i=-4;i<=4;i++){
    const bh=8+(Math.abs(i*7)%12);
    distantGeoms.push(new THREE.BoxGeometry(12,bh,8).translate(i*15,bh/2,-48));
    distantGeoms.push(new THREE.BoxGeometry(12,bh+3,8).translate(i*15+6,(bh+3)/2,48));
  }
  const skyline=new THREE.Mesh(mergeGeometries(distantGeoms),new THREE.MeshStandardMaterial({color:0x8d9aa6,roughness:0.95}));
  distantGeoms.forEach(g=>g.dispose());
  envGroup.add(skyline);
  group.add(envGroup);

  const { props: propsGroup, excavator, poles, arms, fixtures, coneBases } = buildConstructionProps(library, clipped);
  group.add(propsGroup);

  // Open ground around the street + retaining skirt + solid subbase floor at -3 m
  const outer = new THREE.Shape([new THREE.Vector2(-100, -100), new THREE.Vector2(100, -100), new THREE.Vector2(100, 100), new THREE.Vector2(-100, 100)]);
  outer.holes.push(new THREE.Path([new THREE.Vector2(-30, -8), new THREE.Vector2(-30, 8), new THREE.Vector2(30, 8), new THREE.Vector2(30, -8)]));
  const fieldGeom = new THREE.ShapeGeometry(outer);
  const fieldUv = fieldGeom.attributes.uv;
  for (let i = 0; i < fieldUv.count; i++) fieldUv.setXY(i, fieldUv.getX(i) / 4, fieldUv.getY(i) / 4);
  const field = new THREE.Mesh(fieldGeom, library.material('grass', { color: 0x71875b, roughness: 0.96 }));
  field.rotation.x = -Math.PI / 2; field.position.y = -0.02;
  field.receiveShadow = true;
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
  subbase.receiveShadow = true;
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

  let userOpacity=1, belowGround=false, quality='high';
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
    skyDome.visible=!belowGround && quality!=='low';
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
  function setQuality(tier='high') {
    quality=tier;
    excavator.visible=tier!=='low';
    poles.visible=arms.visible=fixtures.visible=tier!=='low';
    skyDome.visible=!belowGround && tier!=='low';
    skyline.visible=tier!=='low';
    const shadows=tier!=='low';
    propsGroup.traverse(o=>{ if(o.isMesh||o.isInstancedMesh){ o.castShadow=shadows && o!==coneBases; } });
    for(const b of buildings){ b.castShadow=shadows; b.receiveShadow=shadows; }
  }
  return {group,overlay,clip,mats,extras,buildings,propsGroup,setOpacity,setBelowGround,setQuality,syncCutaway,
    setSee:on=>setOpacity(on ? 0.25 : 1),
    dispose(){disposeMeshes(group);if(ownsLibrary)library.dispose();}};
}
