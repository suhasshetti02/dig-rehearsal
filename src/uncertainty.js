import * as THREE from 'three';
import { utilityFinishes,createSurfaceLibrary,disposeMeshes } from './materials.js';
import { queryBelief } from './belief.js';
import { makeLabel, describeUtilityDepth } from './labels.js';
const K = 80, M = 12, CORE_M = 20; // stations along a pipe; 12 rings for shells, 20 for smooth solid cores

// Staggered anchor stations and inward lateral offsets keep all five tags separated over the road.
const LABEL_ANCHORS = [
  { x: -4.5, dy: 0.62, dz: -0.45 },
  { x: -2.5, dy: 0.72, dz: 0.45 },
  { x: 5.5, dy: 0.58, dz: -0.45 },
  { x: -7.0, dy: 0.58, dz: 0.45 },
  { x: 1.5, dy: 0.58, dz: 0.35 },
];
const LABEL_W = 2.0, LABEL_H = 0.66;
const labelRay = new THREE.Raycaster(), labelDir = new THREE.Vector3();

function tube(pts, vertical, lateral = vertical, broken = false, textured = false, rings = M) {
  const pos = [], idx = [], uv=[];
  pts.forEach((p, k) => { for (let m = 0; m < rings; m++) { const a = (m / rings) * Math.PI * 2;
    if(textured) uv.push(p.x/4,(1+Math.sin(a))*.5);
    pos.push(p.x, p.y + vertical[k] * Math.cos(a), p.z + lateral[k] * Math.sin(a)); } });
  for (let k = 0; k < K; k++) for (let m = 0; m < rings; m++) {
    if (broken && k % 5 === 4) continue;
    const a = k * rings + m, b = k * rings + ((m + 1) % rings), c = a + rings, d = b + rings;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if(textured) g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function stations(l) {
  const xs = l.belief.xs;
  return Array.from({ length: K + 1 }, (_, k) =>
    queryBelief(l, xs[0] + (xs.at(-1) - xs[0]) * k / K));

}

export function buildUtilityMeshes(lines, library) {
  const ownsLibrary=!library;
  library ??=createSurfaceLibrary();
  const group = new THREE.Group(), shells = [], truths = [], cores = [], labels = [], items = [], pickTargets = [];
  let highlighted = null;
  function populate(nextLines) {
    const shellsEl = typeof document !== 'undefined' ? document.getElementById?.('shells') : null;
    const truthEl = typeof document !== 'undefined' ? document.getElementById?.('truth') : null;
    const showShells = shellsEl?.checked ?? shells[0]?.visible ?? true;
    const showTruths = truthEl?.checked ?? truths[0]?.visible ?? false;
    const parent = group.parent;
    disposeMeshes(group);
    if (parent) parent.add(group);
    shells.length = truths.length = cores.length = labels.length = items.length = pickTargets.length = 0;
    for (let idx = 0; idx < nextLines.length; idx++) {
      const l = nextLines[idx];
      const {pattern,roughness,metalness}=utilityFinishes[l.type];
      const baseColor=new THREE.Color(l.color);
      const hex='#'+l.color.toString(16).padStart(6,'0');
      const core=new THREE.Mesh(new THREE.BufferGeometry(),
        library.material(pattern,{
          color:baseColor.clone(),
          emissive:baseColor.clone(),
          emissiveIntensity:.12,
          roughness,
          metalness,
          side:l.record.depthAvailable?THREE.FrontSide:THREE.DoubleSide,
        }));
      core.userData.utilityId = l.id;
      const shell = new THREE.Mesh(new THREE.BufferGeometry(),
        new THREE.MeshBasicMaterial({ color: l.color, transparent: true, opacity: 0.09, depthWrite: false }));
      shell.visible = showShells;
      shell.renderOrder = 4;
      const truth = new THREE.Line(new THREE.BufferGeometry().setFromPoints(
        l.truth.map((p) => new THREE.Vector3(p.x, p.y, p.z))),
        new THREE.LineBasicMaterial({ color: 0x000000 }));
      truth.visible = showTruths;
      truth.renderOrder = 5;
      const label = makeLabel(LABEL_W, LABEL_H, hex);
      label.sprite.userData.utilityId = l.id;
      const leader = new THREE.Line(new THREE.BufferGeometry(),
        new THREE.LineBasicMaterial({ color: l.color, transparent: true, opacity: 0.78 }));
      leader.renderOrder = 9;
      const anchor = LABEL_ANCHORS[idx] ?? {
        x: l.belief.xs[Math.floor(l.belief.xs.length / 2)],
        dy: 0.62 + (idx % 3) * 0.14,
        dz: idx % 2 ? -0.5 : 0.5,
      };
      group.add(core, shell, truth, leader, label.sprite);
      shells.push(shell); truths.push(truth); cores.push(core); labels.push(label.sprite);
      pickTargets.push(core, label.sprite);
      items.push({ l, baseColor, core, shell, label, leader, anchor });
    }
    if (highlighted && !items.some(it => it.l.id === highlighted)) highlighted = null;
  }
  const refresh = () => items.forEach(item => {
    const { l, core, shell, label, leader, anchor } = item;
    if (item.y === l.belief.y.P && item.z === l.belief.z.P) return;
    item.y = l.belief.y.P;
    item.z = l.belief.z.P;
    const samples = stations(l);
    const pts = samples.map(q => ({ x: q.x, y: q.y.estimated, z: q.z.estimated }));
    core.geometry.dispose(); shell.geometry.dispose(); leader.geometry.dispose();
    const radii = pts.map(() => l.radius);
    core.geometry = tube(pts, radii, radii, !l.record.depthAvailable, true, CORE_M);
    shell.geometry = tube(pts, samples.map(q => l.radius + 1.5 * q.y.sd),
      samples.map(q => l.radius + 1.5 * q.z.sd), false, false, M);
    const q = queryBelief(l, anchor.x) ?? queryBelief(l, l.belief.xs[Math.floor(l.belief.xs.length / 2)]);
    const px = q.x, py = q.y.estimated, pz = q.z.estimated;
    const lx = px, ly = py + anchor.dy, lz = pz + anchor.dz;
    label.sprite.position.set(lx, ly, lz);
    leader.geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(px, py + l.radius, pz),
      new THREE.Vector3(lx, ly - LABEL_H * 0.35, lz),
    ]);
    const depth = describeUtilityDepth(l, q);
    label.set([`${l.type.toUpperCase()} · ${l.id}`, `Grade ${l.quality} · ${depth.short}`]);
  });
  function applyHighlight() {
    for (const { l, baseColor, core, shell, label, leader } of items) {
      const active = highlighted && l.id === highlighted;
      core.material.color.copy(baseColor).multiplyScalar(!highlighted || active ? 1 : 0.68);
      core.material.emissiveIntensity = !highlighted ? 0.12 : active ? 0.36 : 0.05;
      shell.material.opacity = !highlighted ? 0.09 : active ? 0.13 : 0.04;
      leader.material.opacity = !highlighted ? 0.78 : active ? 1 : 0.35;
    }
  }
  function highlight(id = null) {
    if (id === highlighted) return;
    highlighted = id;
    applyHighlight();
    for (const { l, label } of items) {
      const active = id && l.id === id;
      label.sprite.scale.set(LABEL_W * (active ? 1.14 : 1), LABEL_H * (active ? 1.14 : 1), 1);
      label.sprite.material.opacity = !id || active ? 1 : 0.72;
    }
  }
  function updateLabels(cameraPos, occluders = []) {
    if (!cameraPos) return;
    const checkBuildings = occluders.length > 0 && cameraPos.y >= -0.05 &&
      (Math.abs(cameraPos.z) > 9.5 || Math.abs(cameraPos.x) > 30);
    for (const { l, label, leader } of items) {
      const pos = label.sprite.position;
      const d = pos.distanceTo(cameraPos);
      let occluded = false;
      if (checkBuildings && d > 0.01) {
        labelDir.subVectors(pos, cameraPos).divideScalar(d);
        labelRay.set(cameraPos, labelDir);
        labelRay.far = d;
        occluded = labelRay.intersectObjects(occluders, false).length > 0;
      }
      const active = highlighted && l.id === highlighted;
      const distScale = Math.max(0.88, Math.min(1.42, d * 0.095)) * (active ? 1.14 : 1);
      label.sprite.scale.set(LABEL_W * distScale, LABEL_H * distScale, 1);
      const distFade = d <= 26 ? 1 : Math.max(0, Math.min(1, (38 - d) / 12));
      const baseOpacity = !highlighted || active ? 1 : 0.72;
      label.sprite.material.opacity = baseOpacity * distFade;
      label.sprite.visible = !occluded && distFade > 0.02;
      leader.visible = label.sprite.visible;
    }
  }
  populate(lines);
  refresh();
  return { group, shells, truths, cores, labels, pickTargets, refresh, highlight, updateLabels,
    setLines(nextLines) { populate(nextLines); refresh(); applyHighlight(); },
    dispose(){disposeMeshes(group);if(ownsLibrary)library.dispose();} };
}
