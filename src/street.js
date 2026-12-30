import * as THREE from 'three';
import { coverageLabels } from './coverage.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { strata, surfaces, createSurfaceLibrary, tiled, disposeMeshes } from './materials.js';
import { makeLabel } from './labels.js';
import { mulberry32 } from './utilities.js';

function createSkyDome() {
  const g = new THREE.SphereGeometry(150, 24, 14);
  const pos = g.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const zenith = new THREE.Color(0x4c89cc);
  const mid = new THREE.Color(0x9bc4eb);
  const horizon = new THREE.Color(0xe6eff6);
  const underground = new THREE.Color(0x16222c);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const ny = pos.getY(i) / 150;
    if (ny >= 0) {
      if (ny < 0.22) c.lerpColors(horizon, mid, ny / 0.22);
      else c.lerpColors(mid, zenith, (ny - 0.22) / 0.78);
    } else {
      c.lerpColors(horizon, underground, Math.min(1, -ny * 4.5));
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

/**
 * Generates an instant procedural PMREM daylight environment (zero network wait / offline fallback).
 */
export function createDaylightEnvironment(renderer) {
  if (!renderer || typeof THREE.PMREMGenerator !== 'function') return null;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0xbcd3ea);
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(20, 16, 10),
      new THREE.MeshBasicMaterial({ color: 0xe3effa, side: THREE.BackSide })
    );
    const sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xfff8e6 })
    );
    sunDisc.position.set(10, 13, 8);
    const groundBounce = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x828688 })
    );
    groundBounce.position.y = -4;
    envScene.add(sky, sunDisc, groundBounce);
    const rt = pmrem.fromScene(envScene, 0.04);
    sky.geometry.dispose(); sky.material.dispose();
    sunDisc.geometry.dispose(); sunDisc.material.dispose();
    groundBounce.geometry.dispose(); groundBounce.material.dispose();
    pmrem.dispose();
    return rt;
  } catch {
    return null;
  }
}

/**
 * Asynchronously upgrades scene lighting with the bundled CC0 Poly Haven daylight HDR sky.
 */
export function loadDaylightHDR(renderer, onLoaded) {
  if (!renderer || typeof THREE.PMREMGenerator !== 'function' || typeof window === 'undefined') return;
  try {
    const loader = new RGBELoader();
    loader.load(
      '/assets/pbr/kloppenheim_06_puresky_1k.hdr',
      (hdr) => {
        try {
          const pmrem = new THREE.PMREMGenerator(renderer);
          pmrem.compileEquirectangularShader();
          const rt = pmrem.fromEquirectangular(hdr);
          hdr.dispose();
          pmrem.dispose();
          onLoaded?.(rt);
        } catch {
          hdr.dispose();
        }
      },
      undefined,
      () => {}
    );
  } catch {
    // Keep procedural daylight fallback silently.
  }
}

function makeBarrierStripeTexture() {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 64;
  const ctx = cv.getContext?.('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#f5f7f9';
  ctx.fillRect?.(0, 0, 512, 64);
  ctx.fillStyle = '#eb5d1e';
  const stripeW = 46, gap = 46;
  for (let x = -64; x < 576; x += stripeW + gap) {
    ctx.beginPath?.();
    ctx.moveTo?.(x, 64);
    ctx.lineTo?.(x + stripeW, 64);
    ctx.lineTo?.(x + stripeW + 30, 0);
    ctx.lineTo?.(x + 30, 0);
    ctx.closePath?.();
    ctx.fill?.();
  }
  ctx.fillStyle = '#e8ecf0';
  ctx.fillRect?.(0, 0, 512, 7);
  ctx.fillRect?.(0, 57, 512, 7);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function makeDecalTexture(text, bg = '#e5ad1e', fg = '#151b22', border = true) {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 112;
  const ctx = cv.getContext?.('2d');
  if (!ctx) return null;
  ctx.fillStyle = bg; ctx.fillRect?.(0, 0, 512, 112);
  if (border) {
    ctx.strokeStyle = fg; ctx.lineWidth = 4; ctx.strokeRect?.(5, 5, 502, 102);
  }
  ctx.fillStyle = fg; ctx.font = '600 44px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  // Generous horizontal padding (444 px maxWidth inside 512 px canvas) prevents any edge clipping.
  ctx.fillText(text, 256, 58, 444);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeExtrude(pts, depth, bevel = 0.02, zCenter = true) {
  const shape = new THREE.Shape();
  pts.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: bevel > 0 ? 2 : 0,
    curveSegments: 6,
  });
  if (zCenter) g.translate(0, 0, -depth * 0.5);
  return g;
}

// Normalizes geometry attributes (strips unused UVs or adds UVs + non-indexed conversion) so mergeGeometries never fails.
function prepForMerge(geom) {
  const g = geom.index ? geom.toNonIndexed() : geom;
  if (!g.attributes.normal) g.computeVertexNormals();
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}
function safeMerge(list) {
  const clean = list.map((g) => prepForMerge(g));
  const merged = mergeGeometries(clean);
  list.forEach((g) => g.dispose());
  clean.forEach((g) => { if (!list.includes(g)) g.dispose(); });
  return merged;
}
function safeMergeUV(list) {
  const clean = list.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of clean) if (!g.attributes.normal) g.computeVertexNormals();
  const merged = mergeGeometries(clean);
  list.forEach((g) => g.dispose());
  clean.forEach((g) => { if (!list.includes(g)) g.dispose(); });
  return merged;
}

/**
 * Refined industrial articulated mini-excavator v3.1 (beveled extruded bodywork, rounded stadium track frames,
 * clear glass cab with seat & joysticks, hydraulic cylinders/hoses, curved J-bucket & forged teeth).
 * Preserves exact parent-child pivot distances verified by test/v2-upgrades.test.js.
 */
function buildArticulatedExcavator(library) {
  const root = new THREE.Group();
  root.name = 'siteExcavator';

  const yellowPaint = new THREE.MeshStandardMaterial({ color: 0xe2ab24, roughness: 0.46, metalness: 0.12, envMapIntensity: 0.72 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x252c34, roughness: 0.58, metalness: 0.48, envMapIntensity: 0.78 });
  const slateTrim = new THREE.MeshStandardMaterial({ color: 0x3a434e, roughness: 0.52, metalness: 0.40, envMapIntensity: 0.75 });
  const rubberMat = new THREE.MeshStandardMaterial({ color: 0x1b2025, roughness: 0.94, metalness: 0.02, envMapIntensity: 0.35 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe3eaf1, roughness: 0.16, metalness: 0.90, envMapIntensity: 1.0 });
  const cabGlass = new THREE.MeshStandardMaterial({ color: 0x355873, roughness: 0.08, metalness: 0.42, transparent: true, opacity: 0.56, envMapIntensity: 1.0 });
  const tailLightMat = new THREE.MeshStandardMaterial({ color: 0xd93829, emissive: 0xb02216, emissiveIntensity: 0.65, roughness: 0.25 });
  const workLightMat = new THREE.MeshStandardMaterial({ color: 0xfff8e2, emissive: 0xffe8a8, emissiveIntensity: 0.55, roughness: 0.20 });
  const beaconMat = new THREE.MeshStandardMaterial({ color: 0xffa629, emissive: 0xff7b00, emissiveIntensity: 0.72, roughness: 0.22 });
  const safetyStripe = library.material('chevron', { color: 0xffffff, roughness: 0.42, metalness: 0.06, useRealTint: false });
  const decalTex = makeDecalTexture('CAUTION · DIG', '#f0b829', '#161b21', true);
  const decalMat = decalTex
    ? new THREE.MeshBasicMaterial({ map: decalTex, polygonOffset: true, polygonOffsetFactor: -1 })
    : yellowPaint;

  // Rounded stadium rubber track frames + steel grouser pads + sprockets + lower rollers
  const padPieces = [];
  const rollerPieces = [];
  const trackShape = new THREE.Shape();
  trackShape.absarc(-0.98, 0, 0.22, Math.PI * 0.5, Math.PI * 1.5, false);
  trackShape.absarc(0.98, 0, 0.22, -Math.PI * 0.5, Math.PI * 0.5, false);
  trackShape.closePath();
  const trackFrameGeom = new THREE.ExtrudeGeometry(trackShape, { depth: 0.34, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: 2, curveSegments: 10 });
  trackFrameGeom.translate(0, 0.24, -0.17);
  const trackFrames = [];
  for (const tz of [-0.66, 0.66]) {
    const tf = trackFrameGeom.clone();
    tf.translate(0, 0, tz);
    trackFrames.push(tf);
    rollerPieces.push(new THREE.CylinderGeometry(0.18, 0.18, 0.40, 14).rotateX(Math.PI / 2).translate(0.98, 0.24, tz));
    rollerPieces.push(new THREE.CylinderGeometry(0.18, 0.18, 0.40, 14).rotateX(Math.PI / 2).translate(-0.98, 0.24, tz));
    for (const rx of [-0.60, -0.20, 0.20, 0.60]) {
      rollerPieces.push(new THREE.CylinderGeometry(0.085, 0.085, 0.42, 10).rotateX(Math.PI / 2).translate(rx, 0.11, tz));
    }
    for (let px = -0.96; px <= 0.96; px += 0.22) {
      padPieces.push(new THREE.BoxGeometry(0.14, 0.04, 0.42).translate(px, 0.47, tz));
      padPieces.push(new THREE.BoxGeometry(0.14, 0.04, 0.42).translate(px, 0.02, tz));
    }
  }
  trackFrameGeom.dispose();
  const tracksMesh = new THREE.Mesh(safeMerge(trackFrames), rubberMat);
  tracksMesh.castShadow = tracksMesh.receiveShadow = true;
  const undercarriageParts = [
    ...rollerPieces,
    ...padPieces,
    new THREE.BoxGeometry(1.52, 0.24, 0.96).translate(0, 0.30, 0),
    new THREE.BoxGeometry(0.58, 0.11, 0.96).translate(0.96, 0.19, 0),
    new THREE.CylinderGeometry(0.56, 0.60, 0.14, 18).translate(0, 0.48, 0),
  ];
  const steelBase = new THREE.Mesh(safeMerge(undercarriageParts), darkSteel);
  steelBase.castShadow = steelBase.receiveShadow = true;

  // Curved dozer blade
  const bladeGeom = makeExtrude([[0, 0], [0.16, 0], [0.10, 0.18], [0.14, 0.36], [0.02, 0.36], [-0.04, 0.16]], 1.72, 0.02);
  bladeGeom.rotateY(Math.PI * 0.5);
  const dozerBlade = new THREE.Mesh(bladeGeom, yellowPaint);
  dozerBlade.position.set(1.22, 0.04, 0); dozerBlade.castShadow = true;
  root.add(tracksMesh, steelBase, dozerBlade);

  // Rotating upper house
  const upperHouse = new THREE.Group();
  upperHouse.name = 'excavatorHouse';
  upperHouse.position.set(0, 0.55, 0);
  root.add(upperHouse);

  // Beveled counterweight & sloped engine hood silhouette
  const bodyProfile = makeExtrude([
    [-1.42, 0.04], [0.80, 0.04], [0.82, 0.34], [0.18, 0.38],
    [-0.12, 0.94], [-1.18, 0.92], [-1.42, 0.72],
  ], 1.52, 0.05);
  const upperBody = new THREE.Mesh(bodyProfile, yellowPaint);
  upperBody.castShadow = upperBody.receiveShadow = true;

  const cwProfile = makeExtrude([
    [-1.48, 0.06], [-1.05, 0.06], [-1.05, 0.70], [-1.36, 0.70], [-1.48, 0.52],
  ], 1.58, 0.04);
  const cwMesh = new THREE.Mesh(cwProfile, darkSteel);
  cwMesh.castShadow = true;

  const houseTrimPieces = [
    // Recessed side louver bars
    new THREE.BoxGeometry(0.68, 0.04, 0.04).translate(-0.62, 0.74, 0.79),
    new THREE.BoxGeometry(0.68, 0.04, 0.04).translate(-0.62, 0.64, 0.79),
    new THREE.BoxGeometry(0.68, 0.04, 0.04).translate(-0.62, 0.54, 0.79),
    // Exhaust pipe & cap + boom yoke
    new THREE.CylinderGeometry(0.042, 0.052, 0.42, 10).translate(-0.92, 1.08, 0.52),
    new THREE.BoxGeometry(0.11, 0.025, 0.11).translate(-0.92, 1.30, 0.52),
    new THREE.BoxGeometry(0.46, 0.44, 0.50).translate(0.66, 0.34, 0.34),
  ];
  const houseTrim = new THREE.Mesh(safeMerge(houseTrimPieces), slateTrim);
  houseTrim.castShadow = true;

  const rearBand = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 1.32), safetyStripe);
  rearBand.position.set(-1.51, 0.28, 0);
  const tailL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.09, 0.16), tailLightMat);
  tailL.position.set(-1.51, 0.54, 0.50);
  const tailR = tailL.clone(); tailR.position.z = -0.50;

  // Cab with slim steel ROPS pillars, tinted safety glass, seat, console, wiper, grab rail & work light
  const cabGroup = new THREE.Group();
  cabGroup.position.set(0.20, 0.36, -0.26);
  const cabInterior = safeMerge([
    new THREE.BoxGeometry(1.06, 0.07, 0.96),
    new THREE.BoxGeometry(0.32, 0.30, 0.34).translate(-0.14, 0.18, 0),
    new THREE.BoxGeometry(0.08, 0.48, 0.34).translate(-0.28, 0.48, 0),
    new THREE.BoxGeometry(0.22, 0.05, 0.06).translate(0.08, 0.40, 0.22),
    new THREE.BoxGeometry(0.22, 0.05, 0.06).translate(0.08, 0.40, -0.22),
    new THREE.BoxGeometry(0.18, 0.32, 0.62).translate(0.34, 0.24, 0),
    ...[-0.47, 0.47].flatMap((px) => [-0.43, 0.43].map((pz) => new THREE.BoxGeometry(0.065, 1.06, 0.065).translate(px, 0.54, pz))),
    new THREE.BoxGeometry(0.96, 0.05, 0.05).translate(0, 0.16, -0.43),
    new THREE.BoxGeometry(0.03, 0.44, 0.03).translate(0.49, 0.58, 0.12), // front wiper
  ]);
  const cabFrame = new THREE.Mesh(cabInterior, darkSteel);
  const glassBox = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.94, 0.84), cabGlass);
  glassBox.position.set(0, 0.54, 0);
  const cabRoof = new THREE.Mesh(makeExtrude([[-0.56, 0], [0.58, 0], [0.52, 0.09], [-0.52, 0.09]], 1.04, 0.025), yellowPaint);
  cabRoof.position.set(0, 1.03, 0); cabRoof.castShadow = true;
  const grabRail = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.42, 0.032), chromeMat);
  grabRail.position.set(0.30, 0.48, -0.47);
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.082, 0.14, 12), beaconMat);
  beacon.position.set(-0.28, 1.18, 0);
  const workLight = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.11), workLightMat);
  workLight.position.set(0.56, 1.00, 0.34);
  cabGroup.add(cabFrame, glassBox, cabRoof, grabRail, beacon, workLight);
  upperHouse.add(upperBody, cwMesh, houseTrim, rearBand, tailL, tailR, cabGroup);

  function makeCylinder(barrelLen, barrelR, rodLen, rodR) {
    const g = new THREE.Group();
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(barrelR, barrelR, barrelLen, 10).rotateZ(-Math.PI / 2).translate(barrelLen / 2, 0, 0), darkSteel);
    const gland = new THREE.Mesh(new THREE.CylinderGeometry(barrelR * 1.24, barrelR * 1.24, 0.08, 10).rotateZ(-Math.PI / 2).translate(barrelLen, 0, 0), chromeMat);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(rodR, rodR, rodLen, 10).rotateZ(-Math.PI / 2).translate(barrelLen + rodLen * 0.35, 0, 0), chromeMat);
    g.add(barrel, gland, rod);
    return g;
  }

  // Boom pivot (exact hinge pin length BOOM_LEN = 2.05 m)
  const BOOM_LEN = 2.05;
  const boomPivot = new THREE.Group();
  boomPivot.name = 'excavatorBoom';
  boomPivot.position.set(0.76, 0.46, 0.34);
  upperHouse.add(boomPivot);

  const boomBodyGeom = makeExtrude([
    [-0.12, -0.14], [0.06, -0.17], [1.08, 0.12], [2.08, -0.06],
    [2.08, 0.12], [1.10, 0.42], [0.02, 0.14], [-0.12, 0.08],
  ], 0.24, 0.02);
  const boomBody = new THREE.Mesh(boomBodyGeom, yellowPaint);
  boomBody.castShadow = true;
  const boomPin = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.38, 12).rotateX(Math.PI / 2), chromeMat);
  const decalPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.15), decalMat);
  decalPlate.position.set(0.56, 0.14, 0.145); decalPlate.rotation.z = 0.25;
  const decalBack = decalPlate.clone(); decalBack.position.z = -0.145; decalBack.rotation.y = Math.PI; decalBack.rotation.z = -0.25;
  const boomLiftCyl = makeCylinder(0.68, 0.056, 0.65, 0.032);
  boomLiftCyl.position.set(0.06, -0.22, 0); boomLiftCyl.rotation.z = 0.40;
  const stickCyl = makeCylinder(0.62, 0.048, 0.62, 0.028);
  stickCyl.position.set(0.95, 0.44, 0); stickCyl.rotation.z = -0.15;
  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.05, 0.12, 0.13),
    new THREE.Vector3(0.65, 0.38, 0.16),
    new THREE.Vector3(1.12, 0.47, 0.14),
    new THREE.Vector3(1.70, 0.28, 0.12),
  ]);
  const hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 14, 0.02, 6, false), rubberMat);
  boomPivot.add(boomBody, boomPin, decalPlate, decalBack, boomLiftCyl, stickCyl, hose);

  // Stick (exact tip at BOOM_LEN)
  const STICK_LEN = 1.48;
  const stickPivot = new THREE.Group();
  stickPivot.name = 'excavatorStick';
  stickPivot.position.set(BOOM_LEN, 0.03, 0);
  boomPivot.add(stickPivot);

  const stickGeom = makeExtrude([
    [-0.14, 0.14], [0.14, 0.14], [0.09, -STICK_LEN], [-0.08, -STICK_LEN],
  ], 0.19, 0.015);
  const stickBody = new THREE.Mesh(stickGeom, yellowPaint);
  stickBody.castShadow = true;
  const stickPin = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.30, 12).rotateX(Math.PI / 2), chromeMat);
  const bucketCyl = makeCylinder(0.50, 0.042, 0.48, 0.024);
  bucketCyl.position.set(0.16, -0.22, 0); bucketCyl.rotation.z = -Math.PI / 2 + 0.08;
  const linkBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.36, 0.25), darkSteel);
  linkBar.position.set(0.16, -1.24, 0); linkBar.rotation.z = 0.28;
  stickPivot.add(stickBody, stickPin, bucketCyl, linkBar);

  // Smooth curved J-profile digging bucket with 5 forged tapered teeth
  const bucketPivot = new THREE.Group();
  bucketPivot.name = 'excavatorBucket';
  bucketPivot.position.set(0, -STICK_LEN, 0);
  stickPivot.add(bucketPivot);

  const bucketGeom = makeExtrude([
    [0.02, 0.08], [0.18, 0.08], [0.22, -0.10], [0.46, -0.24], [0.58, -0.28],
    [0.54, -0.35], [0.24, -0.40], [-0.06, -0.34], [-0.14, -0.18], [-0.08, 0.02],
  ], 0.52, 0.012);
  const bucketShell = new THREE.Mesh(bucketGeom, darkSteel);
  bucketShell.castShadow = true;
  const bPin = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.34, 12).rotateX(Math.PI / 2), chromeMat);
  const toothGeom = new THREE.ConeGeometry(0.032, 0.16, 6).rotateZ(-Math.PI / 2 + 0.18);
  const toothList = [-0.20, -0.10, 0, 0.10, 0.20].map((tz) => toothGeom.clone().translate(0.64, -0.29, tz));
  toothGeom.dispose();
  const teethMesh = new THREE.Mesh(safeMerge(toothList), slateTrim);
  bucketPivot.add(bucketShell, bPin, teethMesh);

  const poses = {
    idle:   { houseY: 0.00, boomZ:  0.62, stickZ:  0.32, bucketZ:  0.30 },
    lower:  { houseY: 0.08, boomZ:  0.22, stickZ:  0.08, bucketZ:  0.12 },
    dig:    { houseY: 0.12, boomZ: -0.08, stickZ: -0.35, bucketZ: -0.58 },
    curl:   { houseY: 0.12, boomZ:  0.08, stickZ: -0.62, bucketZ: -1.05 },
    lift:   { houseY: -0.18, boomZ: 0.56, stickZ: -0.12, bucketZ: -0.82 },
    return: { houseY: 0.00, boomZ:  0.58, stickZ:  0.26, bucketZ:  0.20 },
  };
  function setPose(name = 'idle', blend = 1) {
    const p = poses[name] ?? poses.idle;
    upperHouse.rotation.y = THREE.MathUtils.lerp(upperHouse.rotation.y, p.houseY, blend);
    boomPivot.rotation.z = THREE.MathUtils.lerp(boomPivot.rotation.z, p.boomZ, blend);
    stickPivot.rotation.z = THREE.MathUtils.lerp(stickPivot.rotation.z, p.stickZ, blend);
    bucketPivot.rotation.z = THREE.MathUtils.lerp(bucketPivot.rotation.z, p.bucketZ, blend);
  }
  setPose('idle', 1);

  return { group: root, setPose, beaconMat };
}

/**
 * Sleek modern parked passenger vehicles (contoured ExtrudeGeometry profiles instead of stacked boxes).
 */
function buildParkedVehicles() {
  const grp = new THREE.Group();
  grp.name = 'parkedVehicles';
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x2f4b61, roughness: 0.10, metalness: 0.52 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1e23, roughness: 0.88 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xd0d7df, roughness: 0.22, metalness: 0.82 });
  const carProfile = makeExtrude([
    [-1.92, 0.26], [1.92, 0.26], [1.96, 0.60], [1.56, 0.82],
    [0.92, 0.88], [0.34, 1.38], [-0.94, 1.38], [-1.54, 0.92],
    [-1.94, 0.80],
  ], 1.58, 0.05);
  const wheelG = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 14).rotateX(Math.PI / 2);
  const hubG = new THREE.CylinderGeometry(0.18, 0.18, 0.24, 10).rotateX(Math.PI / 2);

  function addCar(x, z, rotY, paintHex) {
    const car = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial({ color: paintHex, roughness: 0.24, metalness: 0.45 });
    const body = new THREE.Mesh(carProfile.clone(), paint);
    body.castShadow = body.receiveShadow = true;
    const winGeom = makeExtrude([[0.82, 0.90], [0.32, 1.31], [-0.88, 1.31], [-1.36, 0.94]], 1.62, 0.0);
    const windows = new THREE.Mesh(winGeom, glassMat);
    const tirePieces = [], rimPieces = [];
    for (const wx of [-1.20, 1.20]) for (const wz of [-0.79, 0.79]) {
      tirePieces.push(wheelG.clone().translate(wx, 0.32, wz));
      rimPieces.push(hubG.clone().translate(wx, 0.32, wz));
    }
    car.add(body, windows, new THREE.Mesh(safeMerge(tirePieces), tireMat), new THREE.Mesh(safeMerge(rimPieces), rimMat));
    car.position.set(x, 0.02, z); car.rotation.y = rotY;
    grp.add(car);
  }
  addCar(19.6, -6.2, 0.0, 0xd4dae0);
  addCar(-20.4, 6.25, Math.PI, 0x395875);
  addCar(23.5, 6.25, Math.PI, 0x5c6670);
  carProfile.dispose(); wheelG.dispose(); hubG.dispose();
  return grp;
}

/**
 * Natural layered broad-crown avenue trees (tapered trunks, splayed limbs, asymmetric flattened foliage plates —
 * ZERO spherical balloon clusters, positioned cleanly clear of buildings and compound walls).
 */
function buildVegetation(library) {
  const grp = new THREE.Group();
  grp.name = 'urbanVegetation';
  const treeSpots = [
    [-22.5, -8.55], [-13.0, -8.55], [13.5, -8.55], [22.8, -8.55],
    [-22.5, 8.55], [-13.0, 8.55], [13.5, 8.55], [22.8, 8.55],
  ];
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4a3e, roughness: 0.94 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, metalness: 0.0 });
  const pitMat = library.material('curb', { color: 0x9fa19e, roughness: 0.86, useRealTint: false });
  const mulchMat = new THREE.MeshStandardMaterial({ color: 0x473a30, roughness: 0.96 });

  const trunkPieces = [], branchPieces = [], pitPieces = [], mulchPieces = [];
  const leafMatrices = [], leafColors = [];
  const leafPalette = [
    new THREE.Color(0x46723e),
    new THREE.Color(0x588649),
    new THREE.Color(0x3a6134),
    new THREE.Color(0x689552),
  ];
  const UP_AXIS = new THREE.Vector3(0, 1, 0);
  const rng = mulberry32(23);
  const dummy = new THREE.Object3D();

  treeSpots.forEach(([tx, tz], i) => {
    const s = 0.92 + rng() * 0.28;
    pitPieces.push(new THREE.BoxGeometry(1.36, 0.14, 1.36).translate(tx, 0.06, tz));
    mulchPieces.push(new THREE.PlaneGeometry(1.14, 1.14).rotateX(-Math.PI / 2).translate(tx, 0.135, tz));
    // Tapered slender main trunk
    trunkPieces.push(new THREE.CylinderGeometry(0.085 * s, 0.18 * s, 2.55 * s, 8).translate(tx, 1.26 * s, tz));
    // 4 upward-reaching Y-fork primary limbs (exact quaternion alignment — ZERO downward droop!)
    const forkY = 2.15 * s;
    for (let b = 0; b < 4; b++) {
      const ang = (b * Math.PI) / 2 + i * 0.55 + (rng() - 0.5) * 0.35;
      const len = (1.35 + rng() * 0.35) * s;
      const dir = new THREE.Vector3(Math.cos(ang) * 0.62, 0.78 + rng() * 0.12, Math.sin(ang) * 0.62).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(UP_AXIS, dir);
      const mid = new THREE.Vector3(tx, forkY, tz).addScaledVector(dir, len * 0.5);
      const tip = new THREE.Vector3(tx, forkY, tz).addScaledVector(dir, len);
      const g = new THREE.CylinderGeometry(0.032 * s, 0.072 * s, len, 6);
      g.applyQuaternion(q);
      g.translate(mid.x, mid.y, mid.z);
      branchPieces.push(g);
      // 2 organic layered foliage tufts cradling each upward limb tip
      for (let t = 0; t < 2; t++) {
        const spread = ang + (t === 0 ? 0.24 : -0.28);
        const radOff = t === 0 ? 0.10 * s : 0.48 * s;
        dummy.position.set(
          tip.x + Math.cos(spread) * radOff,
          tip.y + (t === 0 ? 0.24 : 0.50) * s + (rng() - 0.5) * 0.18 * s,
          tip.z + Math.sin(spread) * radOff
        );
        dummy.rotation.set((rng() - 0.5) * 0.30, rng() * 3.14, (rng() - 0.5) * 0.30);
        dummy.scale.set((0.92 + rng() * 0.32) * s, (0.44 + rng() * 0.16) * s, (0.82 + rng() * 0.30) * s);
        dummy.updateMatrix();
        leafMatrices.push(dummy.matrix.clone());
        leafColors.push(leafPalette[Math.floor(rng() * leafPalette.length)]);
      }
    }
    // Natural rounded apex canopy pads with subtle airy sky-gaps
    for (let k = 0; k < 2; k++) {
      dummy.position.set(tx + (rng() - 0.5) * 0.55 * s, (3.78 + k * 0.48) * s, tz + (rng() - 0.5) * 0.48 * s);
      dummy.rotation.set((rng() - 0.5) * 0.22, rng() * 3.14, (rng() - 0.5) * 0.22);
      dummy.scale.set((1.05 - k * 0.22) * s, (0.46 - k * 0.06) * s, (0.90 - k * 0.18) * s);
      dummy.updateMatrix();
      leafMatrices.push(dummy.matrix.clone());
      leafColors.push(leafPalette[(i + k) % leafPalette.length]);
    }
  });

  // Clean concrete planter boxes with trimmed ornamental shrubs along outer frontage
  for (const sx of [-18.2, -9.2, 9.2, 18.2]) for (const side of [-1, 1]) {
    const pz = side * 8.95;
    pitPieces.push(new THREE.BoxGeometry(1.75, 0.44, 0.72).translate(sx, 0.22, pz));
    mulchPieces.push(new THREE.PlaneGeometry(1.56, 0.54).rotateX(-Math.PI / 2).translate(sx, 0.445, pz));
    for (let k = -1; k <= 1; k++) {
      dummy.position.set(sx + k * 0.48, 0.60, pz);
      dummy.rotation.set(0, rng() * 3, 0);
      dummy.scale.set(0.32 + rng() * 0.1, 0.24 + rng() * 0.08, 0.28 + rng() * 0.08);
      dummy.updateMatrix();
      leafMatrices.push(dummy.matrix.clone());
      leafColors.push(leafPalette[(k + 2) % leafPalette.length]);
    }
  }

  // Smooth organic gently-undulated foliage cluster geometry (detail 2, NO origami facets!)
  const tuftGeom = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = tuftGeom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const wave = 0.88 + 0.18 * Math.sin(x * 2.7 + z * 2.1) * Math.cos(y * 2.5);
    pos.setXYZ(i, x * wave, y * (0.90 + 0.12 * Math.sin(x * 3.4)), z * wave);
  }
  tuftGeom.computeVertexNormals();

  const trunks = new THREE.Mesh(safeMerge([...trunkPieces, ...branchPieces]), trunkMat);
  trunks.castShadow = trunks.receiveShadow = true;
  const pits = new THREE.Mesh(safeMerge(pitPieces), pitMat);
  pits.receiveShadow = true;
  const mulches = new THREE.Mesh(safeMerge(mulchPieces), mulchMat);
  const foliage = new THREE.InstancedMesh(tuftGeom, leafMat, leafMatrices.length);
  foliage.castShadow = true;
  leafMatrices.forEach((m, i) => {
    foliage.setMatrixAt(i, m);
    foliage.setColorAt(i, leafColors[i]);
  });
  foliage.instanceMatrix.needsUpdate = true;
  if (foliage.instanceColor) foliage.instanceColor.needsUpdate = true;

  grp.add(trunks, pits, mulches, foliage);
  return grp;
}

/**
 * Vertical engineering depth ruler (0.00 m down to -3.00 m) shown during cutaway, X-ray, or underground inspection.
 */
function buildDepthRuler() {
  const grp = new THREE.Group();
  grp.name = 'depthRuler';
  const staff = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 3.04, 0.08),
    new THREE.MeshBasicMaterial({ color: 0x0f2130 })
  );
  staff.position.y = -1.52;
  grp.add(staff);
  const tickGeom = new THREE.BoxGeometry(0.26, 0.025, 0.04);
  const tickMat = new THREE.MeshBasicMaterial({ color: 0x2ad1c9 });
  for (let d = 0; d <= 3.001; d += 0.5) {
    const t = new THREE.Mesh(tickGeom, tickMat);
    t.position.set(0.14, -d, 0);
    const lbl = makeLabel(0.72, 0.20, d % 1 === 0 ? '#2ad1c9' : '#9eb8c9');
    lbl.set([d === 0 ? '0.00 m' : `−${d.toFixed(2)} m`]);
    lbl.sprite.position.set(0.68, -d, 0);
    lbl.sprite.material.depthTest = false;
    lbl.sprite.renderOrder = 12;
    grp.add(t, lbl.sprite);
  }
  grp.position.set(-8.6, 0, -4.05);
  grp.visible = false;
  return grp;
}

function buildConstructionProps(library) {
  const props = new THREE.Group();
  props.name = 'constructionProps';

  // 1. Beveled modern concrete/polymer Jersey barriers with crisp reflective orange-white stripe panels
  const barrierPos = [
    [-9.2, -4.34], [-7.0, -4.34], [-4.8, -4.34], [-2.6, -4.34],
    [5.8, -4.34], [8.0, -4.34], [10.2, -4.34], [12.4, -4.34],
  ];
  const barrierProfile = new THREE.Shape();
  barrierProfile.moveTo(-0.26, 0); barrierProfile.lineTo(0.26, 0);
  barrierProfile.lineTo(0.22, 0.14); barrierProfile.lineTo(0.10, 0.34);
  barrierProfile.lineTo(0.08, 0.78); barrierProfile.lineTo(-0.08, 0.78);
  barrierProfile.lineTo(-0.10, 0.34); barrierProfile.lineTo(-0.22, 0.14);
  barrierProfile.closePath();
  const barrierGeom = new THREE.ExtrudeGeometry(barrierProfile, { depth: 2.02, bevelEnabled: false });
  barrierGeom.rotateY(Math.PI * 0.5);
  barrierGeom.translate(-1.01, 0.01, 0);
  const barrierBodyMat = new THREE.MeshStandardMaterial({ color: 0xd6d9de, roughness: 0.88, metalness: 0.02, envMapIntensity: 0.52 });
  const stripeTex = makeBarrierStripeTexture();
  const barrierBandMat = stripeTex
    ? new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.64, metalness: 0.02, envMapIntensity: 0.52 })
    : library.material('chevron', { color: 0xffffff, roughness: 0.62, metalness: 0.02, envMapIntensity: 0.52, useRealTint: false });
  const barrierBandGeom = new THREE.BoxGeometry(1.94, 0.22, 0.20);
  const barriers = new THREE.InstancedMesh(barrierGeom, barrierBodyMat, barrierPos.length);
  const bands = new THREE.InstancedMesh(barrierBandGeom, barrierBandMat, barrierPos.length);
  barriers.castShadow = barriers.receiveShadow = true;
  const dummy = new THREE.Object3D();
  barrierPos.forEach(([x, z], i) => {
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    barriers.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, 0.58, z);
    dummy.updateMatrix();
    bands.setMatrixAt(i, dummy.matrix);
  });
  barriers.instanceMatrix.needsUpdate = true;
  bands.instanceMatrix.needsUpdate = true;
  props.add(barriers, bands);

  // 2. High-visibility traffic cones with reflective white collars
  const coneSpots = [
    [-10.9, -4.35], [-1.0, -4.35], [4.2, -4.35], [13.9, -4.35],
    [-10.9, 4.35], [-4.5, 4.35], [6.5, 4.35], [13.9, 4.35],
  ];
  const coneGeom = new THREE.ConeGeometry(0.17, 0.64, 14);
  const collarGeom = new THREE.CylinderGeometry(0.082, 0.12, 0.12, 14);
  const coneBaseGeom = new THREE.BoxGeometry(0.36, 0.05, 0.36);
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xec6222, roughness: 0.58, metalness: 0.02, envMapIntensity: 0.60 });
  const collarMat = new THREE.MeshStandardMaterial({ color: 0xedf1f5, roughness: 0.44, metalness: 0.08, envMapIntensity: 0.68 });
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x202429, roughness: 0.94, envMapIntensity: 0.35 });
  const cones = new THREE.InstancedMesh(coneGeom, coneMat, coneSpots.length);
  const collars = new THREE.InstancedMesh(collarGeom, collarMat, coneSpots.length);
  const coneBases = new THREE.InstancedMesh(coneBaseGeom, baseMat, coneSpots.length);
  cones.castShadow = true;
  coneSpots.forEach(([x, z], i) => {
    dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1);
    dummy.position.set(x, 0.35, z); dummy.updateMatrix(); cones.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, 0.38, z); dummy.updateMatrix(); collars.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, 0.04, z); dummy.updateMatrix(); coneBases.setMatrixAt(i, dummy.matrix);
  });
  cones.instanceMatrix.needsUpdate = true; collars.instanceMatrix.needsUpdate = true; coneBases.instanceMatrix.needsUpdate = true;
  props.add(cones, collars, coneBases);

  // 3. Industrial Articulated Mini-Excavator v3.1
  const excavatorRig = buildArticulatedExcavator(library);
  const excavator = excavatorRig.group;
  excavator.position.set(-7.6, 0.02, -6.15);
  excavator.rotation.y = 0.28;
  props.add(excavator);

  // 4. Sleek modern tapered dark-charcoal LED streetlights
  const lampSpots = [[-19, -4.75], [-9.5, -4.75], [9.5, -4.75], [19, -4.75], [-19, 4.75], [-10.5, 4.75], [10.5, 4.75], [19, 4.75]];
  const poleGeom = new THREE.CylinderGeometry(0.045, 0.085, 4.5, 10);
  const armGeom = new THREE.BoxGeometry(0.075, 0.065, 1.08);
  const fixtureGeom = new THREE.BoxGeometry(0.24, 0.065, 0.48);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2b323b, metalness: 0.65, roughness: 0.38 });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0cc, emissiveIntensity: 0.42, roughness: 0.2 });
  const poles = new THREE.InstancedMesh(poleGeom, poleMat, lampSpots.length);
  const arms = new THREE.InstancedMesh(armGeom, poleMat, lampSpots.length);
  const fixtures = new THREE.InstancedMesh(fixtureGeom, glowMat, lampSpots.length);
  poles.castShadow = true;
  lampSpots.forEach(([x, z], i) => {
    const dir = z < 0 ? 1 : -1;
    dummy.rotation.set(0, 0, 0);
    dummy.position.set(x, 2.26, z); dummy.updateMatrix(); poles.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, 4.46, z + dir * 0.46); dummy.updateMatrix(); arms.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x, 4.42, z + dir * 0.92); dummy.updateMatrix(); fixtures.setMatrixAt(i, dummy.matrix);
  });
  poles.instanceMatrix.needsUpdate = true; arms.instanceMatrix.needsUpdate = true; fixtures.instanceMatrix.needsUpdate = true;
  props.add(poles, arms, fixtures);

  // 5. Minimalist timber-and-steel urban benches (clean street furniture)
  const benchMatWood = new THREE.MeshStandardMaterial({ color: 0x9c7651, roughness: 0.72, metalness: 0.04 });
  const benchWoodPieces = [], benchLegPieces = [];
  for (const [bx, bz] of [[3.5, -7.25], [-4.2, 7.25], [15.5, 7.25]]) {
    benchWoodPieces.push(new THREE.BoxGeometry(1.65, 0.07, 0.46).translate(bx, 0.46, bz));
    benchWoodPieces.push(new THREE.BoxGeometry(1.65, 0.30, 0.06).translate(bx, 0.74, bz + (bz < 0 ? -0.20 : 0.20)));
    benchLegPieces.push(new THREE.BoxGeometry(0.08, 0.45, 0.42).translate(bx - 0.65, 0.23, bz));
    benchLegPieces.push(new THREE.BoxGeometry(0.08, 0.45, 0.42).translate(bx + 0.65, 0.23, bz));
  }
  const benchWood = new THREE.Mesh(safeMerge(benchWoodPieces), benchMatWood);
  benchWood.castShadow = benchWood.receiveShadow = true;
  const benchLegs = new THREE.Mesh(safeMerge(benchLegPieces), poleMat);
  props.add(benchWood, benchLegs);

  // 6. Clean modern work-zone sign board (padded crisp text) + grounded utility cabinets
  const signTex = makeDecalTexture('WORK ZONE AHEAD', '#f4b41a', '#161b21', true);
  const signBoardMat = signTex ? new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.45 }) : new THREE.MeshStandardMaterial({ color: 0xf4b41a });
  const signPostGeom = new THREE.BoxGeometry(0.065, 1.38, 0.065);
  const signBoardGeom = new THREE.BoxGeometry(1.12, 0.38, 0.05);
  for (const [sx, sz, rot] of [[-1.0, -5.25, -0.18], [13.5, -5.25, 0.24]]) {
    const post = new THREE.Mesh(signPostGeom, poleMat);
    post.position.set(sx, 0.69, sz); post.castShadow = true;
    const board = new THREE.Mesh(signBoardGeom, signBoardMat);
    board.position.set(sx, 1.46, sz); board.rotation.y = rot; board.castShadow = true;
    props.add(post, board);
  }

  const cabMat = new THREE.MeshStandardMaterial({ color: 0x62707c, roughness: 0.50, metalness: 0.32 });
  const cabPieces = [], padPieces = [];
  for (const [cx, cz] of [[-14.6, -6.95], [16.5, -6.95], [-21.5, 6.95]]) {
    padPieces.push(new THREE.BoxGeometry(1.16, 0.09, 0.72).translate(cx, 0.05, cz));
    cabPieces.push(new THREE.BoxGeometry(0.84, 1.18, 0.44).translate(cx, 0.68, cz));
  }
  const cabGroup = new THREE.Group();
  const cabs = new THREE.Mesh(safeMerge(cabPieces), cabMat);
  cabs.castShadow = cabs.receiveShadow = true;
  const cabPads = new THREE.Mesh(safeMerge(padPieces), barrierBodyMat);
  cabPads.receiveShadow = true;
  cabGroup.add(cabs, cabPads);
  props.add(cabGroup);

  // Subtle grounded contact-shadow pads under barriers, excavator tracks & benches (zero extra render passes!)
  const contactMat = new THREE.MeshBasicMaterial({ color: 0x161d24, transparent: true, opacity: 0.24, depthWrite: false });
  const contactPieces = [];
  for (const [bx, bz] of barrierPos) contactPieces.push(new THREE.PlaneGeometry(2.14, 0.72).rotateX(-Math.PI / 2).translate(bx, 0.020, bz));
  contactPieces.push(new THREE.PlaneGeometry(2.75, 1.98).rotateX(-Math.PI / 2).rotateY(0.28).translate(-7.6, 0.022, -6.15));
  for (const [bx, bz] of [[3.5, -7.25], [-4.2, 7.25], [15.5, 7.25]]) contactPieces.push(new THREE.PlaneGeometry(1.78, 0.62).rotateX(-Math.PI / 2).translate(bx, 0.020, bz));
  const contactShadows = new THREE.Mesh(safeMerge(contactPieces), contactMat);
  contactShadows.renderOrder = 1;
  props.add(contactShadows);

  // 7. Natural branching layered trees + sleek parked modern vehicles
  const treesGroup = buildVegetation(library);
  const vehiclesGroup = buildParkedVehicles();
  props.add(treesGroup, vehiclesGroup);

  return { props, excavator, excavatorRig, poles, arms, fixtures, cones, coneBases, collars, barriers, bands, contactShadows, treesGroup, cabGroup, vehiclesGroup, benchWood, benchLegs };
}

/**
 * DigRehearsal 3.1 — Clean Modern Urban Infrastructure Corridor.
 * Preserves all exact simulation coordinates, cutaway/lens shaders, and test/materials.test.js contracts.
 */
export function buildStreet(coverage, lines, library, sharedClip = null) {
  const ownsLibrary = !library;
  library ??= createSurfaceLibrary();
  const group = new THREE.Group(), mats = [], soilMats = [], extras = [];
  const MUTED_SOIL = new THREE.Color(0x283038);
  const clip = sharedClip ?? new THREE.Plane(new THREE.Vector3(0, 0, -1), 8);
  const clipped = { clippingPlanes: [clip], side: THREE.DoubleSide };
  function substrate(pattern, color, roughness = 1, bump = true) {
    const isSoil = ['earth', 'compacted', 'sand', 'clay', 'gravel'].includes(pattern);
    const m = library.material(pattern, { ...clipped, color, roughness, envMapIntensity: isSoil ? 0.42 : 0.54, ...(bump ? {} : { bumpMap: null }) });
    if (!bump) m.userData.noBump = true;
    mats.push(m); return m;
  }
  function place(geometry, material, x, y, z, flat = false, shadowFlags = { receive: true, cast: false }) {
    const m = new THREE.Mesh(geometry, material);
    if (flat) m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    m.receiveShadow = !!shadowFlags.receive;
    m.castShadow = !!shadowFlags.cast;
    group.add(m); return m;
  }
  function mergeFlat(pieces, material, y, tilePeriod = 0) {
    if (!pieces.length) return;
    const g = mergeGeometries(pieces);
    pieces.forEach((p) => p.dispose());
    if (tilePeriod) tiled(g, tilePeriod);
    place(g, material, 0, y, 0, true, { receive: true, cast: false });
  }

  const capGroup = new THREE.Group();
  const strataMeshes = [];
  for (const layer of strata) {
    const thickness = Math.max(0.01, (layer.top - layer.bottom) - 0.002);
    const g = tiled(new THREE.BoxGeometry(60, thickness, 16), 2.4, 1.0);
    const m = substrate(layer.pattern, layer.color, layer.roughness ?? 0.92, true);
    soilMats.push({ m, pattern: layer.pattern, base: m.color.clone() });
    const box = new THREE.Mesh(g, m);
    box.position.set(0, (layer.top + layer.bottom) / 2, 0);
    box.receiveShadow = false; box.castShadow = false;
    box.visible = false; // Hidden when road is solid & un-sliced (cuts 5x full-screen overdraw!)
    group.add(box);
    strataMeshes.push(box);
    const capFace = new THREE.Mesh(tiled(new THREE.PlaneGeometry(60, thickness), 2.4, 1.0), m);
    capFace.position.y = (layer.top + layer.bottom) / 2;
    capGroup.add(capFace);
  }
  capGroup.visible = false;
  group.add(capGroup);

  // Core street & clean architectural sidewalks (exact geometry preserved for test/materials.test.js)
  const asphaltMat = substrate('asphalt', surfaces.asphalt, 0.88);
  soilMats.push({ m: asphaltMat, pattern: 'asphalt', base: asphaltMat.color.clone() });
  place(tiled(new THREE.PlaneGeometry(60, 8), 4.0), asphaltMat, 0, 0.01, 0, true, { receive: true, cast: false });
  const sidewalk = tiled(new THREE.PlaneGeometry(60, 4), 3.6, 2.4);
  const curb = tiled(new THREE.BoxGeometry(60, 0.15, 0.2), 1.6, 0.5);
  const paving = substrate('concrete', surfaces.concrete, 0.86);
  soilMats.push({ m: paving, pattern: 'concrete', base: paving.color.clone() });
  const edging = substrate('curb', surfaces.curb, 0.82);
  for (const side of [-1, 1]) {
    place(sidewalk, paving, 0, 0.01, side * 6, true, { receive: true, cast: false });
    place(curb, edging, 0, 0.075, side * 4.1, false, { receive: true, cast: true });
  }

  // Clean crisp thermoplastic road markings (NO dark asphalt tint multiplying them!)
  const paint = new THREE.MeshStandardMaterial({ ...clipped, color: surfaces.marking, roughness: 0.72, metalness: 0.02 });
  const yellowPaint = new THREE.MeshStandardMaterial({ ...clipped, color: 0xe6b52c, roughness: 0.72, metalness: 0.02 });
  const markings = [], yellowMarkings = [];
  for (let x = -22; x <= 22; x += 4) markings.push(new THREE.PlaneGeometry(1.9, 0.14).translate(x, 0, 0));
  for (const z of [-3.55, 3.55]) markings.push(new THREE.PlaneGeometry(59, 0.11).translate(0, z, 0));
  for (const x of [-25, 25]) for (let z = -3.0; z <= 3.0; z += 1.0) markings.push(new THREE.PlaneGeometry(1.45, 0.42).translate(x, -z, 0));
  for (const sideX of [-27.5, 27.5]) for (const dz of [-0.13, 0.13]) yellowMarkings.push(new THREE.PlaneGeometry(4.0, 0.09).translate(sideX, dz, 0));
  mergeFlat(markings, paint, 0.028);
  mergeFlat(yellowMarkings, yellowPaint, 0.029);

  const gutters = [];
  for (const z of [-3.92, 3.92]) gutters.push(new THREE.PlaneGeometry(60, 0.18).translate(0, -z, 0));
  mergeFlat(gutters, paving, 0.02, 2.5);
  extras.push(paint, yellowPaint);

  const iron = library.material('iron', { ...clipped, color: 0x6f7578, metalness: 0.56, roughness: 0.50, useRealTint: false });
  const rim = new THREE.MeshStandardMaterial({ ...clipped, color: 0x7b8388, metalness: 0.55, roughness: 0.48 });
  const covers = [], rings = [], aprons = [], serviceMaterials = new Map(), serviceHatches = new Map();
  for (const l of lines) {
    if (!l.recorded?.length) continue;
    const indices = l.recorded.length >= 7 ? [2, 6] : [...new Set([
      Math.floor((l.recorded.length - 1) * 0.25),
      Math.ceil((l.recorded.length - 1) * 0.75),
    ])];
    for (const i of indices) {
      const p = l.recorded[i];
      if (!p) continue;
      if (l.type === 'sewer') {
        aprons.push(new THREE.RingGeometry(0.55, 0.68, 32).translate(p.x, -p.z, 0));
        covers.push(new THREE.CircleGeometry(0.45, 32).translate(p.x, -p.z, 0));
        rings.push(new THREE.RingGeometry(0.45, 0.55, 32).translate(p.x, -p.z, 0));
      } else {
        if (!serviceMaterials.has(l.type)) {
          serviceMaterials.set(l.type, library.material('iron', { ...clipped, color: l.color, roughness: 0.58, metalness: 0.24, useRealTint: false }));
          serviceHatches.set(l.type, []);
        }
        aprons.push(new THREE.PlaneGeometry(0.64, 0.64).translate(p.x, -p.z, 0));
        serviceHatches.get(l.type).push(new THREE.PlaneGeometry(0.5, 0.5).translate(p.x, -p.z, 0));
      }
    }
  }
  mergeFlat(aprons, edging, 0.036, 1);
  mergeFlat(covers, iron, 0.044);
  mergeFlat(rings, rim, 0.044);
  for (const [type, pieces] of serviceHatches) mergeFlat(pieces, serviceMaterials.get(type), 0.044);

  const drain = library.material('drain', { ...clipped, color: 0x5c6368, metalness: 0.45, roughness: 0.60, useRealTint: false });
  const drainAprons = [], grates = [];
  for (const [x, z] of [[-16, -3.78], [-6, -3.78], [6, -3.78], [16, -3.78], [-12, 3.78], [12, 3.78]]) {
    drainAprons.push(new THREE.PlaneGeometry(0.98, 0.48).translate(x, -z, 0));
    grates.push(new THREE.PlaneGeometry(0.76, 0.30).translate(x, -z, 0));
  }
  mergeFlat(drainAprons, paving, 0.032, 1);
  mergeFlat(grates, drain, 0.040);
  extras.push(iron, rim, drain, ...serviceMaterials.values());

  // Extended visual-only continuation roads/sidewalks beyond ±30 m so avenue reaches the horizon cleanly!
  const extAsphaltPieces = [], extSidewalkPieces = [], extCurbPieces = [], extMarkPieces = [];
  for (const signX of [-1, 1]) {
    extAsphaltPieces.push(new THREE.PlaneGeometry(88, 8).rotateX(-Math.PI / 2).translate(signX * 74, 0.008, 0));
    for (const sZ of [-1, 1]) {
      extSidewalkPieces.push(new THREE.PlaneGeometry(88, 4).rotateX(-Math.PI / 2).translate(signX * 74, 0.008, sZ * 6));
      extCurbPieces.push(new THREE.BoxGeometry(88, 0.15, 0.2).translate(signX * 74, 0.075, sZ * 4.1));
    }
    for (let dx = 34; dx <= 112; dx += 5) extMarkPieces.push(new THREE.PlaneGeometry(2.0, 0.14).rotateX(-Math.PI / 2).translate(signX * dx, 0.024, 0));
  }
  const extRoad = new THREE.Mesh(tiled(safeMergeUV(extAsphaltPieces), 4.0), asphaltMat);
  const extWalk = new THREE.Mesh(tiled(safeMergeUV(extSidewalkPieces), 3.6, 2.4), paving);
  const extCurb = new THREE.Mesh(tiled(safeMergeUV(extCurbPieces), 1.6, 0.5), edging);
  const extMarks = new THREE.Mesh(safeMerge(extMarkPieces), paint);
  extRoad.receiveShadow = extWalk.receiveShadow = true;
  group.add(extRoad, extWalk, extCurb, extMarks);

  // Clean Modern Urban Architecture — 4 shared facade materials + batched real 3D recessed glass/mullions/balconies!
  const rng = mulberry32(7);
  const facadePalette = [0xf2f0ea, 0xe4dcd0, 0xd8dde2, 0xe0dbd2];
  const facadeMats = facadePalette.map((hex) => library.material('facade', { color: hex, roughness: 0.86, metalness: 0.02, useRealTint: false }));
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x3b5c75, roughness: 0.10, metalness: 0.56 });
  const balcGlassMat = new THREE.MeshStandardMaterial({ color: 0x7ca2bc, roughness: 0.12, metalness: 0.35, transparent: true, opacity: 0.45 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x2c333c, roughness: 0.48, metalness: 0.45 });
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0xbec2c6, roughness: 0.88, metalness: 0.02 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x9b7650, roughness: 0.68, metalness: 0.04 });
  const slabBandMat = new THREE.MeshStandardMaterial({ color: 0xe6e4de, roughness: 0.82, metalness: 0.02 });
  const solarMat = new THREE.MeshStandardMaterial({ color: 0x1e3046, roughness: 0.20, metalness: 0.65 });

  const buildings = [];
  const glassPieces = [], balcGlassPieces = [], framePieces = [], bandPieces = [], woodPieces = [], plinthPieces = [], parapetPieces = [], wallPieces = [], hvacPieces = [], solarPieces = [];

  for (const side of [-1, 1]) {
    let idx = 0;
    for (let x = -26; x <= 26; x += 7.4) {
      const archetype = (idx + (side > 0 ? 2 : 0)) % 5; // 0:residential, 1:apartment, 2:commercial, 3:office, 4:mixed-use
      idx++;
      const w = 5.9;
      const d = 5.4 + rng() * 2.2;
      const floors = archetype === 0 ? 2 : archetype === 1 ? 3 : archetype === 2 ? 2 : archetype === 3 ? 3 : 2;
      const h = floors * 3.1 + (archetype === 2 ? 0.5 : 0.35);
      const bz = side * (11.2 + d / 2);
      const frontZ = bz - side * (d / 2);
      const out = -side; // points toward road

      const b = new THREE.Mesh(
        tiled(new THREE.BoxGeometry(w, h, d), 3.0, 3.0),
        facadeMats[(idx + (side > 0 ? 1 : 0)) % facadeMats.length]
      );
      b.position.set(x, h / 2, bz);
      b.castShadow = b.receiveShadow = true;
      group.add(b);
      buildings.push(b);

      // Clean grounded foundation plinth & rooftop coping
      plinthPieces.push(new THREE.BoxGeometry(w + 0.14, 0.90, d + 0.14).translate(x, -0.04, bz));
      parapetPieces.push(new THREE.BoxGeometry(w + 0.28, 0.30, d + 0.28).translate(x, h + 0.15, bz));
      // Low clean architectural plot edging wall (strictly inside plot setback!)
      wallPieces.push(new THREE.BoxGeometry(4.4, 0.52, 0.18).translate(x - 0.5, 0.26, frontZ + out * 1.15));

      // Real architectural floor-slab bands & recessed 3D curtain windows with crisp aluminum mullions
      for (let fl = 0; fl < floors; fl++) {
        const floorY = fl * 3.1;
        if (fl > 0) {
          bandPieces.push(new THREE.BoxGeometry(w + 0.22, 0.18, d + 0.22).translate(x, floorY + 0.08, bz));
        }
        // Ground-floor commercial storefront vs upper clean windows
        const isStorefront = fl === 0 && (archetype === 2 || archetype === 4);
        const winH = isStorefront ? 2.15 : 1.52;
        const winY = isStorefront ? 1.25 : floorY + 1.62;
        const bays = isStorefront ? 2 : archetype === 3 ? 3 : 2;
        const bayW = (w - 1.1) / bays;
        for (let bi = 0; bi < bays; bi++) {
          const wx = x - (w - 1.1) / 2 + bayW * (bi + 0.5);
          const pw = bayW - 0.38;
          // Recessed glass pane proud of facade wall slightly in clean frame surround
          glassPieces.push(new THREE.BoxGeometry(pw, winH, 0.06).translate(wx, winY, frontZ + out * 0.02));
          // Top/bottom/left/right aluminium frames + central mullion
          framePieces.push(new THREE.BoxGeometry(pw + 0.10, 0.07, 0.14).translate(wx, winY + winH / 2 + 0.03, frontZ + out * 0.06));
          framePieces.push(new THREE.BoxGeometry(pw + 0.14, 0.08, 0.18).translate(wx, winY - winH / 2 - 0.03, frontZ + out * 0.08));
          framePieces.push(new THREE.BoxGeometry(0.06, winH + 0.08, 0.12).translate(wx - pw / 2 - 0.02, winY, frontZ + out * 0.05));
          framePieces.push(new THREE.BoxGeometry(0.06, winH + 0.08, 0.12).translate(wx + pw / 2 + 0.02, winY, frontZ + out * 0.05));
          framePieces.push(new THREE.BoxGeometry(0.045, winH, 0.10).translate(wx, winY, frontZ + out * 0.05));
        }

        // Sleek timber canopy above ground entrance / storefront
        if (fl === 0) {
          const cw = isStorefront ? 4.4 : 2.3;
          woodPieces.push(new THREE.BoxGeometry(cw, 0.10, 0.92).translate(x, 2.72, frontZ + out * 0.46));
          framePieces.push(new THREE.BoxGeometry(cw + 0.08, 0.06, 0.98).translate(x, 2.77, frontZ + out * 0.49));
        }

        // Properly aligned cantilevered upper-floor balconies with glass railings (NEVER overlapping windows!)
        if (fl >= 1 && (archetype === 1 || archetype === 4)) {
          const bw = 2.65;
          const bx = x + 0.7 * (fl % 2 === 1 ? 1 : -1);
          bandPieces.push(new THREE.BoxGeometry(bw, 0.14, 0.90).translate(bx, floorY + 0.08, frontZ + out * 0.45));
          balcGlassPieces.push(new THREE.BoxGeometry(bw - 0.08, 0.84, 0.04).translate(bx, floorY + 0.56, frontZ + out * 0.86));
          balcGlassPieces.push(new THREE.BoxGeometry(0.04, 0.84, 0.86).translate(bx - bw / 2 + 0.04, floorY + 0.56, frontZ + out * 0.43));
          balcGlassPieces.push(new THREE.BoxGeometry(0.04, 0.84, 0.86).translate(bx + bw / 2 - 0.04, floorY + 0.56, frontZ + out * 0.43));
          framePieces.push(new THREE.BoxGeometry(bw, 0.05, 0.06).translate(bx, floorY + 0.99, frontZ + out * 0.86));
        }
      }

      // Clean modern rooftop HVAC screening & angled solar panels
      if (floors >= 2) {
        hvacPieces.push(new THREE.BoxGeometry(1.5, 0.65, 1.35).translate(x + 1.1, h + 0.48, bz));
        const sp = new THREE.BoxGeometry(2.1, 0.05, 1.2);
        sp.rotateX(out * 0.25);
        sp.translate(x - 1.1, h + 0.45, bz);
        solarPieces.push(sp);
      }
    }
  }

  const glassMesh = new THREE.Mesh(safeMerge(glassPieces), glassMat);
  const frameMesh = new THREE.Mesh(safeMerge(framePieces), trimMat);
  const bandMesh = new THREE.Mesh(safeMerge(bandPieces), slabBandMat);
  const woodMesh = new THREE.Mesh(safeMerge(woodPieces), woodMat);
  const plinthMesh = new THREE.Mesh(safeMerge(plinthPieces), plinthMat);
  const parapetMesh = new THREE.Mesh(safeMerge(parapetPieces), trimMat);
  const wallMesh = new THREE.Mesh(safeMerge(wallPieces), plinthMat);
  const balcGlassMesh = balcGlassPieces.length ? new THREE.Mesh(safeMerge(balcGlassPieces), balcGlassMat) : null;
  parapetMesh.castShadow = parapetMesh.receiveShadow = true;
  plinthMesh.receiveShadow = wallMesh.receiveShadow = woodMesh.castShadow = true;
  group.add(glassMesh, frameMesh, bandMesh, woodMesh, plinthMesh, parapetMesh, wallMesh);
  if (balcGlassMesh) group.add(balcGlassMesh);

  // Clean padded architectural signage (zero clipped outer characters!)
  for (const [sx, sz, title, bg] of [[-4.0, -10.55, 'CIVIC PLAZA', '#1c3648'], [10.8, -10.55, 'METRO STUDIO', '#243c36']]) {
    const tex = makeDecalTexture(title, bg, '#f4f7fa', false);
    if (!tex) continue;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.75, 0.50), new THREE.MeshBasicMaterial({ map: tex }));
    sign.position.set(sx, 3.06, sz);
    group.add(sign);
  }

  // Horizon, sky dome, rooftop arrays & extended distant city blocks wrapping all approaches
  const envGroup = new THREE.Group();
  envGroup.name = 'environmentHorizon';
  const skyDome = createSkyDome();
  envGroup.add(skyDome);
  const detailRooftops = new THREE.Group();
  if (hvacPieces.length) detailRooftops.add(new THREE.Mesh(safeMerge(hvacPieces), trimMat));
  if (solarPieces.length) detailRooftops.add(new THREE.Mesh(safeMerge(solarPieces), solarMat));
  envGroup.add(detailRooftops);

  const distantGeoms = [];
  for (let i = -6; i <= 6; i++) {
    const bh = 9 + (Math.abs(i * 11) % 16);
    distantGeoms.push(new THREE.BoxGeometry(13, bh, 10).translate(i * 16, bh / 2, -52));
    distantGeoms.push(new THREE.BoxGeometry(13, bh + 4, 10).translate(i * 16 + 5, (bh + 4) / 2, 52));
  }
  for (const sideX of [-1, 1]) {
    for (const sideZ of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const bh = 8 + (k * 5 % 13);
        distantGeoms.push(new THREE.BoxGeometry(14, bh, 12).translate(sideX * (42 + k * 17), bh / 2, sideZ * 18));
      }
    }
  }
  const skyline = new THREE.Mesh(
    safeMerge(distantGeoms),
    new THREE.MeshStandardMaterial({ color: 0xaab9c7, roughness: 0.92, metalness: 0.02 })
  );
  envGroup.add(skyline);
  group.add(envGroup);

  const {
    props: propsGroup, excavator, excavatorRig, poles, arms, fixtures, cones, coneBases, collars,
    barriers, bands, contactShadows, treesGroup, cabGroup, vehiclesGroup, benchWood, benchLegs,
  } = buildConstructionProps(library);
  const depthRuler = buildDepthRuler();
  group.add(propsGroup, depthRuler);

  // Manicured urban turf surround + solid retaining skirt + seamless gravel subbase floor at -3 m
  const outer = new THREE.Shape([new THREE.Vector2(-130, -130), new THREE.Vector2(130, -130), new THREE.Vector2(130, 130), new THREE.Vector2(-130, 130)]);
  outer.holes.push(new THREE.Path([new THREE.Vector2(-30, -8), new THREE.Vector2(-30, 8), new THREE.Vector2(30, 8), new THREE.Vector2(30, -8)]));
  const fieldGeom = new THREE.ShapeGeometry(outer);
  const fieldUv = fieldGeom.attributes.uv;
  for (let i = 0; i < fieldUv.count; i++) fieldUv.setXY(i, fieldUv.getX(i) / 6, fieldUv.getY(i) / 6);
  const field = new THREE.Mesh(fieldGeom, library.material('grass', { color: 0x76915f, roughness: 0.94, useRealTint: false }));
  field.rotation.x = -Math.PI / 2; field.position.y = -0.02;
  field.receiveShadow = true;

  const skirtGeoms = [
    new THREE.PlaneGeometry(80, 3.04).translate(0, -1.52, -8.02),
    new THREE.PlaneGeometry(80, 3.04).rotateY(Math.PI).translate(0, -1.52, 8.02),
    new THREE.PlaneGeometry(16.04, 3.04).rotateY(Math.PI / 2).translate(-30.02, -1.52, 0),
    new THREE.PlaneGeometry(16.04, 3.04).rotateY(-Math.PI / 2).translate(30.02, -1.52, 0),
  ];
  const skirtMat = library.material('earth', { ...clipped, color: 0x5c5045, roughness: 0.95, side: THREE.FrontSide });
  soilMats.push({ m: skirtMat, pattern: 'earth', base: skirtMat.color.clone() });
  const skirt = new THREE.Mesh(tiled(mergeGeometries(skirtGeoms), 3.0, 1.4), skirtMat);
  skirtGeoms.forEach((g) => g.dispose());

  const subbaseMat = library.material('gravel', { color: library.getLoadedRealKinds?.().includes('gravel') ? 0x8a8b89 : 0x5c5954, roughness: 0.96, side: THREE.FrontSide });
  const subbase = new THREE.Mesh(tiled(new THREE.PlaneGeometry(60, 16), 3.2, 3.2), subbaseMat);
  subbase.rotation.x = -Math.PI / 2;
  subbase.position.y = -3.02;
  subbase.receiveShadow = true;
  group.add(field, skirt, subbase);

  const overlay = new THREE.Group(), patches = [];
  const tile = new THREE.PlaneGeometry(1, 1);
  for (const band of coverage) {
    const patch = new THREE.Mesh(tile, new THREE.MeshBasicMaterial({
      color: band.color, transparent: true, opacity: 0.18, depthWrite: false,
    }));
    patch.rotation.x = -Math.PI / 2;
    patch.renderOrder = 1;
    patch.scale.set(band.maxX - band.minX, 16, 1);
    patch.position.set((band.minX + band.maxX) / 2, 0.06, 0);
    const note = makeLabel(2.4, 0.40);
    note.set(coverageLabels[band.status]);
    note.sprite.material.depthTest = true;
    // Lifted above roadside utility cabinets (height 1.22 m) so labels remain unobstructed.
    note.sprite.position.set(patch.position.x, 1.72, -7.65);
    overlay.add(patch, note.sprite);
    patches.push(patch);
  }
  group.add(overlay);

  let userOpacity = 1, belowGround = false, lensActive = false, excavating = false, quality = 'high', hideStrataInXray = true, hideStrataInOpaqueExcav = true, strataFrontSideOnly = false;
  function syncCutaway() {
    const sliced = clip.constant < 7.99 && clip.constant > -7.99;
    capGroup.visible = sliced && !belowGround;
    if (sliced) capGroup.position.z = clip.constant - 0.002;
    // In pure full-road X-ray (no cutaway, lens, excavation, or below-grade), draw only the translucent road surface + utilities.
    const excavNeedsStrata = excavating && !hideStrataInOpaqueExcav;
    const showStrata = sliced || belowGround || lensActive || excavNeedsStrata || (userOpacity < 1 && !hideStrataInXray);
    for (const box of strataMeshes) {
      box.visible = showStrata;
      if (strataFrontSideOnly && box.material.side !== THREE.FrontSide) {
        box.material.side = THREE.FrontSide;
        box.material.needsUpdate = true;
      }
    }
    depthRuler.visible = sliced || belowGround || userOpacity < 1;
    contactShadows.visible = !belowGround && userOpacity >= 1 && !sliced && quality !== 'low';
    // Hide barriers/cones sitting on sliced-away ground so nothing floats in cutaway side view.
    const showRoadsideProps = clip.constant >= -4.25;
    barriers.visible = showRoadsideProps;
    bands.visible = showRoadsideProps && quality !== 'low';
    cones.visible = coneBases.visible = showRoadsideProps;
    collars.visible = showRoadsideProps && quality !== 'low';
    const muted = userOpacity < 1 || belowGround || clip.constant < 7.99;
    for (const p of patches) p.material.opacity = muted ? 0.06 : 0.18;
  }
  function setLensActive(on) { if (on === lensActive) return; lensActive = on; syncCutaway(); }
  function setExcavating(on) { if (on === excavating) return; excavating = on; syncCutaway(); }
  function setXrayHideStrata(on) { hideStrataInXray = !!on; syncCutaway(); }
  function setHideStrataInOpaqueExcav(on) { hideStrataInOpaqueExcav = !!on; syncCutaway(); }
  function setStrataFrontSide(on) {
    strataFrontSideOnly = !!on;
    for (const box of strataMeshes) {
      const next = on ? THREE.FrontSide : (userOpacity < 1 || belowGround ? THREE.FrontSide : THREE.DoubleSide);
      if (box.material.side !== next) { box.material.side = next; box.material.needsUpdate = true; }
    }
  }
  function applyVisibility() {
    const value = belowGround ? Math.min(userOpacity, 0.14) : userOpacity;
    const transparent = value < 1;
    for (const m of mats) {
      const nextSide = transparent ? THREE.FrontSide : THREE.DoubleSide;
      if (m.transparent !== transparent || m.side !== nextSide) {
        m.transparent = transparent; m.side = nextSide; m.needsUpdate = true;
      }
      m.depthWrite = !transparent; m.opacity = value;
    }
    for (const m of extras) {
      const nextSide = belowGround ? THREE.FrontSide : THREE.DoubleSide;
      if (m.side !== nextSide) { m.side = nextSide; m.needsUpdate = true; }
    }
    for (const { m, base } of soilMats) {
      if (transparent) m.color.copy(base).lerp(MUTED_SOIL, 0.55);
      else m.color.copy(base);
    }
    skyDome.visible = !belowGround && quality !== 'low';
    syncCutaway();
  }
  function setOpacity(value) { userOpacity = value; applyVisibility(); }
  function setBelowGround(below) { if (below === belowGround) return; belowGround = below; applyVisibility(); }
  function syncRealTint(kind, realColor) {
    if (!realColor) return;
    for (const entry of soilMats) {
      if (entry.pattern === kind) entry.base.setHex(realColor);
    }
    if (kind === 'gravel') subbaseMat.color.setHex(0x8a8b89);
    applyVisibility();
  }
  function setQuality(tier = 'high') {
    quality = tier;
    excavator.visible = tier !== 'low';
    poles.visible = arms.visible = fixtures.visible = tier !== 'low';
    collars.visible = tier !== 'low';
    bands.visible = tier !== 'low';
    treesGroup.visible = tier !== 'low';
    cabGroup.visible = tier !== 'low';
    benchWood.visible = benchLegs.visible = tier !== 'low';
    vehiclesGroup.visible = tier === 'high';
    skyDome.visible = !belowGround && tier !== 'low';
    skyline.visible = tier !== 'low';
    detailRooftops.visible = tier === 'high';
    const shadows = tier !== 'low';
    const fullShadows = tier === 'high';
    propsGroup.traverse((o) => {
      if (o.isMesh || o.isInstancedMesh) {
        o.castShadow = fullShadows ? (o !== coneBases && o !== collars && o !== bands)
          : shadows ? (o === barriers || o === excavator) : false;
      }
    });
    excavator.traverse((o) => { if (o.isMesh) o.castShadow = shadows; });
    for (const b of buildings) { b.castShadow = shadows; b.receiveShadow = shadows; }
    parapetMesh.castShadow = shadows;
    woodMesh.castShadow = fullShadows;
  }
  return {
    group, overlay, clip, mats, extras, buildings, propsGroup, excavatorRig, depthRuler, strataMeshes,
    setOpacity, setBelowGround, setLensActive, setExcavating, setXrayHideStrata, setHideStrataInOpaqueExcav, setStrataFrontSide, setQuality, syncCutaway, syncRealTint,
    setSee: (on) => setOpacity(on ? 0.25 : 1),
    dispose() { disposeMeshes(group); if (ownsLibrary) library.dispose(); },
  };
}