import * as THREE from 'three';
import { utilityFinishes,createSurfaceLibrary,disposeMeshes } from './materials.js';
import { queryBelief } from './belief.js';
import { makeLabel, describeUtilityDepth } from './labels.js';
const K = 80, M = 12, CORE_M = 20; // stations along a pipe; 12 rings for shells, 20 for smooth solid cores
const UP = new THREE.Vector3(0, 1, 0);
const FITTING_STATIONS = [8, 22, 36, 50, 64, 76];

// Staggered anchor stations and inward lateral offsets keep all five tags separated over the road.
const LABEL_ANCHORS = [
  { x: -4.5, dy: 0.62, dz: -0.45 },
  { x: -2.5, dy: 0.72, dz: 0.45 },
  { x: 5.5, dy: 0.58, dz: -0.45 },
  { x: -7.0, dy: 0.58, dz: 0.45 },
  { x: 1.5, dy: 0.58, dz: 0.35 },
];
const LABEL_W = 2.0, LABEL_H = 0.66;
const labelRay = new THREE.Raycaster(), labelDir = new THREE.Vector3(), labelProj = new THREE.Vector3();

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
  const group = new THREE.Group(), fittingsGroup = new THREE.Group(), shells = [], truths = [], cores = [], labels = [], items = [], pickTargets = [];
  fittingsGroup.name = 'pipeFittings';
  const jointGeom = new THREE.CylinderGeometry(1, 1, 1, 14);
  let highlighted = null;
  let labelMode = 'detailed'; // 'detailed' | 'minimal' | 'hidden'
  const _dummy = new THREE.Object3D();
  function buildFittings(l, pts, mat) {
    const broken = !l.record.depthAvailable;
    const collarR = l.radius * (l.type === 'sewer' ? 1.26 : l.type === 'water' ? 1.22 : 1.18);
    const collarL = l.type === 'sewer' ? 0.24 : l.type === 'water' ? 0.14 : 0.18;
    const pA = new THREE.Vector3(), pB = new THREE.Vector3(), dir = new THREE.Vector3();
    const matrices = [];
    for (const k of FITTING_STATIONS) {
      if (k <= 0 || k >= pts.length - 1) continue;
      if (broken && (k % 5 === 4 || (k - 1) % 5 === 4)) continue;
      pA.set(pts[k - 1].x, pts[k - 1].y, pts[k - 1].z);
      pB.set(pts[k + 1].x, pts[k + 1].y, pts[k + 1].z);
      dir.subVectors(pB, pA);
      if (dir.lengthSq() < 1e-8) continue;
      dir.normalize();
      _dummy.position.set(pts[k].x, pts[k].y, pts[k].z);
      _dummy.scale.set(collarR, collarL, collarR);
      _dummy.quaternion.setFromUnitVectors(UP, dir);
      _dummy.updateMatrix();
      matrices.push(_dummy.matrix.clone());
    }
    if (!matrices.length) return null;
    const inst = new THREE.InstancedMesh(jointGeom, mat, matrices.length);
    inst.userData.sharedGeom = true;
    matrices.forEach((mtx, i) => inst.setMatrixAt(i, mtx));
    inst.instanceMatrix.needsUpdate = true;
    return inst;
  }
  function populate(nextLines) {
    const shellsEl = typeof document !== 'undefined' ? document.getElementById?.('shells') : null;
    const truthEl = typeof document !== 'undefined' ? document.getElementById?.('truth') : null;
    const showShells = shellsEl?.checked ?? shells[0]?.visible ?? true;
    const showTruths = truthEl?.checked ?? truths[0]?.visible ?? false;
    const parent = group.parent;
    disposeMeshes(group);
    if (parent) parent.add(group);
    fittingsGroup.clear();
    group.add(fittingsGroup);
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
          emissiveIntensity:.07,
          roughness,
          metalness,
          side:l.record.depthAvailable?THREE.FrontSide:THREE.DoubleSide,
        }));
      core.userData.utilityId = l.id;
      const fittingMat = new THREE.MeshStandardMaterial({
        color: baseColor.clone().multiplyScalar(l.type === 'water' || l.type === 'sewer' ? 0.72 : 0.42),
        roughness: l.type === 'water' ? 0.32 : 0.72,
        metalness: l.type === 'water' ? 0.45 : 0.12,
      });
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
      items.push({ l, baseColor, core, fittingMat, fittingNode: null, shell, label, leader, anchor });
    }
    if (highlighted && !items.some(it => it.l.id === highlighted)) highlighted = null;
  }
  const refresh = () => items.forEach(item => {
    const { l, core, fittingMat, shell, label, leader, anchor } = item;
    if (item.y === l.belief.y.P && item.z === l.belief.z.P) return;
    item.y = l.belief.y.P;
    item.z = l.belief.z.P;
    const samples = stations(l);
    const pts = samples.map(q => ({ x: q.x, y: q.y.estimated, z: q.z.estimated }));
    core.geometry.dispose(); shell.geometry.dispose(); leader.geometry.dispose();
    if (item.fittingNode) {
      item.fittingNode.dispose?.();
      item.fittingNode.removeFromParent();
      item.fittingNode = null;
    }
    const radii = pts.map(() => l.radius);
    core.geometry = tube(pts, radii, radii, !l.record.depthAvailable, true, CORE_M);
    item.fittingNode = buildFittings(l, pts, fittingMat);
    if (item.fittingNode) fittingsGroup.add(item.fittingNode);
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
    if (labelMode === 'minimal') {
      const val = depth.state === 'unknown' ? 'depth ?' : `${(-q.y.estimated).toFixed(2)} m`;
      label.set([`${l.id} · ${val}`]);
    } else {
      label.set([`${l.type.toUpperCase()} · ${l.id}`, `Grade ${l.quality} · ${depth.short}`]);
    }
  });
  function updateLabelTexts() {
    for (const item of items) {
      const { l, label, anchor } = item;
      const q = queryBelief(l, anchor.x) ?? queryBelief(l, l.belief.xs[Math.floor(l.belief.xs.length / 2)]);
      const depth = describeUtilityDepth(l, q);
      if (labelMode === 'minimal') {
        const val = depth.state === 'unknown' ? 'depth ?' : `${(-q.y.estimated).toFixed(2)} m`;
        label.set([`${l.id} · ${val}`]);
      } else {
        label.set([`${l.type.toUpperCase()} · ${l.id}`, `Grade ${l.quality} · ${depth.short}`]);
      }
    }
  }
  function applyHighlight() {
    for (const { l, baseColor, core, shell, label, leader } of items) {
      const active = highlighted && l.id === highlighted;
      core.material.color.copy(baseColor).multiplyScalar(!highlighted || active ? 1 : 0.68);
      core.material.emissiveIntensity = !highlighted ? 0.07 : active ? 0.30 : 0.03;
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
  const lastCamPos = new THREE.Vector3(Infinity, Infinity, Infinity);
  const lastOccluded = new Map();
  function updateLabels(cameraOrPos, occluders = [], layout = null) {
    if (!cameraOrPos) return;
    const projCam = cameraOrPos.isCamera ? cameraOrPos : layout?.camera ?? null;
    const cameraPos = cameraOrPos.isCamera ? cameraOrPos.position : cameraOrPos;
    const checkBuildings = occluders.length > 0 && cameraPos.y >= -0.05 &&
      (Math.abs(cameraPos.z) > 9.5 || Math.abs(cameraPos.x) > 30);
    const needRaycast = checkBuildings && cameraPos.distanceToSquared(lastCamPos) > 0.0064;
    if (needRaycast) lastCamPos.copy(cameraPos);

    const candidates = [];
    for (const item of items) {
      const { l, label, leader } = item;
      const pos = label.sprite.position;
      const d = pos.distanceTo(cameraPos);
      let occluded = false;
      if (checkBuildings && d > 0.01) {
        if (needRaycast || !lastOccluded.has(l.id)) {
          labelDir.subVectors(pos, cameraPos).divideScalar(d);
          labelRay.set(cameraPos, labelDir);
          labelRay.far = d;
          occluded = labelRay.intersectObjects(occluders, false).length > 0;
          lastOccluded.set(l.id, occluded);
        } else {
          occluded = lastOccluded.get(l.id);
        }
      }
      const active = highlighted && l.id === highlighted;
      if (labelMode === 'hidden' && !active) {
        label.sprite.visible = false;
        leader.visible = false;
        continue;
      }
      const modeW = labelMode === 'minimal' ? LABEL_W * 0.72 : LABEL_W;
      const modeH = labelMode === 'minimal' ? LABEL_H * 0.56 : LABEL_H;
      const distScale = Math.max(0.75, Math.min(2.6, d * 0.115)) * (active ? 1.14 : 1);
      label.sprite.scale.set(modeW * distScale, modeH * distScale, 1);
      const distFade = d <= 26 ? 1 : Math.max(0, Math.min(1, (38 - d) / 12));
      const baseOpacity = !highlighted || active ? 1 : 0.72;
      label.sprite.material.opacity = baseOpacity * distFade;
      const baseVisible = !occluded && distFade > 0.02;
      if (!projCam || !baseVisible) {
        label.sprite.visible = baseVisible;
        leader.visible = baseVisible;
        continue;
      }
      labelProj.copy(pos).project(projCam);
      if (labelProj.z < -1 || labelProj.z > 1) {
        label.sprite.visible = false;
        leader.visible = false;
        continue;
      }
      const vw = layout?.viewportWidth || 1280;
      const vh = layout?.viewportHeight || 800;
      const sidebarW = layout?.sidebarWidth || 0;
      const sx = (labelProj.x * 0.5 + 0.5) * vw;
      const sy = (-labelProj.y * 0.5 + 0.5) * vh;
      const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(projCam.fov || 58) * 0.5);
      const pxPerMetre = vh / (2 * Math.max(0.5, d) * tanHalfFov);
      const halfW = modeW * distScale * pxPerMetre * 0.5;
      const halfH = modeH * distScale * pxPerMetre * 0.5;
      const outsideViewport = sx + halfW < 0 || sx - halfW > vw || sy + halfH < 0 || sy - halfH > vh;
      const behindSidebar = sidebarW > 0 && (active ? sx + halfW * 0.4 < sidebarW : sx - halfW * 0.85 < sidebarW);
      const avoidHit = !active && Array.isArray(layout?.avoidRects) && layout.avoidRects.some(r =>
        r && sx + halfW > r.left && sx - halfW < r.right && sy + halfH > r.top && sy - halfH < r.bottom
      );
      if (outsideViewport || behindSidebar || avoidHit) {
        label.sprite.visible = false;
        leader.visible = false;
        continue;
      }
      candidates.push({ item, active: !!active, d, sx, sy, halfW, halfH });
    }

    if (projCam && candidates.length) {
      candidates.sort((a, b) => (a.active === b.active ? a.d - b.d : a.active ? -1 : 1));
      const placed = [];
      const maxLabels = items.length > 8 ? 10 : items.length;
      let count = 0;
      for (const c of candidates) {
        const overlaps = !c.active && placed.some(p =>
          Math.abs(c.sx - p.sx) < (c.halfW + p.halfW + 6) &&
          Math.abs(c.sy - p.sy) < (c.halfH + p.halfH + 4));
        const show = !overlaps && (c.active || count < maxLabels);
        c.item.label.sprite.visible = show;
        c.item.leader.visible = show;
        if (show) {
          placed.push(c);
          if (!c.active) count++;
        }
      }
    }
  }
  populate(lines);
  refresh();
  return { group, fittingsGroup, shells, truths, cores, labels, pickTargets, refresh, highlight, updateLabels,
    setLabelMode(mode = 'detailed') {
      if (!['detailed', 'minimal', 'hidden'].includes(mode)) return;
      labelMode = mode;
      updateLabelTexts();
    },
    getLabelMode() { return labelMode; },
    setLines(nextLines) { populate(nextLines); refresh(); applyHighlight(); },
    dispose(){disposeMeshes(group);jointGeom.dispose();if(ownsLibrary)library.dispose();} };
}
