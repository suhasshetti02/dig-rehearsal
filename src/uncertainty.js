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
  { x: -5.8, dy: 0.62, dz: 0.35 },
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

function buildContourRings(pts, samples, r) {
  const pos = [], step = 8, segs = 16;
  for (let k = 0; k <= K; k += step) {
    const p = pts[k], q = samples[k];
    const vy = r + 1.5 * q.y.sd;
    const vz = r + 1.5 * q.z.sd;
    for (let m = 0; m < segs; m++) {
      const a0 = (m / segs) * Math.PI * 2;
      const a1 = ((m + 1) / segs) * Math.PI * 2;
      pos.push(
        p.x, p.y + vy * Math.cos(a0), p.z + vz * Math.sin(a0),
        p.x, p.y + vy * Math.cos(a1), p.z + vz * Math.sin(a1)
      );
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

export function buildUtilityMeshes(lines, library) {
  const ownsLibrary=!library;
  library ??=createSurfaceLibrary();
  const group = new THREE.Group(), fittingsGroup = new THREE.Group(), shells = [], truths = [], cores = [], labels = [], items = [], pickTargets = [];
  fittingsGroup.name = 'pipeFittings';
  const jointGeom = new THREE.CylinderGeometry(1, 1, 1, 14);
  let highlighted = null;
  let measureFilter = null; // Set<string> | null
  let labelMode = 'detailed'; // 'detailed' | 'minimal' | 'hidden'
  let contextCompact = false; // compact ID-only pins for unselected lines during trench/measure/debrief
  let offscreenIds = [];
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
          emissiveIntensity:.04,
          roughness,
          metalness,
          envMapIntensity: 0.72,
          side:l.record.depthAvailable?THREE.FrontSide:THREE.DoubleSide,
        }));
      core.userData.utilityId = l.id;
      const fittingMat = new THREE.MeshStandardMaterial({
        color: baseColor.clone().multiplyScalar(l.type === 'water' || l.type === 'sewer' ? 0.76 : 0.48),
        roughness: l.type === 'sewer' ? 0.76 : 0.64,
        metalness: l.type === 'water' ? 0.14 : 0.08,
        envMapIntensity: 0.65,
      });
      const shell = new THREE.Mesh(new THREE.BufferGeometry(),
        new THREE.MeshBasicMaterial({ color: l.color, transparent: true, opacity: 0.09, depthWrite: false }));
      shell.visible = showShells;
      shell.renderOrder = 4;
      // Sparse posterior uncertainty contour rings attached to shell (toggled identically by #shells!).
      const contour = new THREE.LineSegments(new THREE.BufferGeometry(),
        new THREE.LineBasicMaterial({ color: l.color, transparent: true, opacity: 0.13 }));
      contour.renderOrder = 5;
      shell.add(contour);
      // Schematic dashed continuation guide for missing-depth lines (brighter amber contrast vs dark soil, non-pickable).
      const guideColor = l.type === 'fibre' ? 0xffb85c : l.color;
      const guide = !l.record.depthAvailable ? new THREE.Line(new THREE.BufferGeometry(),
        new THREE.LineDashedMaterial({ color: guideColor, dashSize: 0.42, gapSize: 0.24, transparent: true, opacity: 0.95 })) : null;
      if (guide) { guide.renderOrder = 3; group.add(guide); }
      const truth = new THREE.Line(new THREE.BufferGeometry().setFromPoints(
        l.truth.map((p) => new THREE.Vector3(p.x, p.y, p.z))),
        new THREE.LineBasicMaterial({ color: 0x000000 }));
      truth.visible = showTruths;
      truth.renderOrder = 5;
      const label = makeLabel(LABEL_W, LABEL_H, hex, { dashed: !l.record.depthAvailable });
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
      items.push({ l, baseColor, core, fittingMat, fittingNode: null, shell, contour, guide, label, leader, anchor });
    }
    if (highlighted && !items.some(it => it.l.id === highlighted)) highlighted = null;
  }
  const refresh = () => items.forEach(item => {
    const { l, core, fittingMat, shell, contour, guide, label, leader, anchor } = item;
    if (item.y === l.belief.y.P && item.z === l.belief.z.P) return;
    item.y = l.belief.y.P;
    item.z = l.belief.z.P;
    const samples = stations(l);
    const pts = samples.map(q => ({ x: q.x, y: q.y.estimated, z: q.z.estimated }));
    core.geometry.dispose(); shell.geometry.dispose(); contour.geometry.dispose(); leader.geometry.dispose();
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
    contour.geometry = buildContourRings(pts, samples, l.radius);
    if (guide) {
      guide.geometry.dispose();
      guide.geometry = new THREE.BufferGeometry().setFromPoints(pts.map(p => new THREE.Vector3(p.x, p.y, p.z)));
      guide.computeLineDistances?.();
    }
    const q = queryBelief(l, anchor.x) ?? queryBelief(l, l.belief.xs[Math.floor(l.belief.xs.length / 2)]);
    const px = q.x, py = q.y.estimated, pz = q.z.estimated;
    const lx = px, ly = py + anchor.dy, lz = pz + anchor.dz;
    item.activeStation = anchor.x;
    label.sprite.position.set(lx, ly, lz);
    leader.geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(px, py + l.radius, pz),
      new THREE.Vector3(lx, ly - LABEL_H * 0.35, lz),
    ]);
    formatItemLabel(item, q);
  });
  function formatItemLabel(item, q) {
    const { l, label } = item;
    const active = (highlighted && l.id === highlighted) || Boolean(measureFilter?.has(l.id));
    if (contextCompact && !active) {
      label.set([l.id]);
      return;
    }
    const depth = describeUtilityDepth(l, q);
    if (labelMode === 'minimal') {
      const val = depth.state === 'unknown' ? 'depth ?' : `${(-q.y.estimated).toFixed(2)} m`;
      label.set([`${l.id} · ${val}`]);
    } else {
      label.set([`${l.type.toUpperCase()} · ${l.id}`, `Grade ${l.quality} · ${depth.short}`]);
    }
  }
  function positionItemAtStation(item, stationX, hScale = 1) {
    const { l, label, leader, anchor } = item;
    if (Math.abs((item.activeStation ?? anchor.x) - stationX) < 1e-4) return;
    const q = queryBelief(l, stationX);
    if (!q) return;
    item.activeStation = stationX;
    const px = q.x, py = q.y.estimated, pz = q.z.estimated;
    const lx = px, ly = py + anchor.dy, lz = pz + anchor.dz;
    label.sprite.position.set(lx, ly, lz);
    const posArr = leader.geometry.attributes.position?.array;
    if (posArr && posArr.length === 6) {
      posArr[0] = px; posArr[1] = py + l.radius; posArr[2] = pz;
      posArr[3] = lx; posArr[4] = ly - LABEL_H * hScale * 0.35; posArr[5] = lz;
      leader.geometry.attributes.position.needsUpdate = true;
    }
    formatItemLabel(item, q);
  }
  function updateLabelTexts() {
    for (const item of items) {
      const { l, anchor } = item;
      const sx = item.activeStation ?? anchor.x;
      const q = queryBelief(l, sx) ?? queryBelief(l, l.belief.xs[Math.floor(l.belief.xs.length / 2)]);
      if (q) formatItemLabel(item, q);
    }
  }
  function applyHighlight() {
    const hasFilter = Boolean(measureFilter?.size);
    for (const { l, baseColor, core, shell, contour, guide, leader } of items) {
      const inMeasure = hasFilter && measureFilter.has(l.id);
      const active = (highlighted && l.id === highlighted) || inMeasure;
      const dim = hasFilter ? !inMeasure : (highlighted && !active);
      core.material.color.copy(baseColor).multiplyScalar(dim ? 0.55 : 1);
      core.material.emissiveIntensity = !highlighted && !hasFilter ? 0.04 : active ? 0.22 : 0.01;
      shell.material.opacity = !highlighted && !hasFilter ? 0.09 : active ? 0.13 : 0.02;
      contour.material.opacity = !highlighted && !hasFilter ? 0.13 : active ? 0.94 : 0.05;
      if (guide) guide.material.opacity = dim ? 0.28 : 0.95;
      leader.material.opacity = !highlighted && !hasFilter ? 0.78 : active ? 1 : 0.20;
    }
    if (contextCompact) updateLabelTexts();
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
    const nextOffscreen = [];
    for (const item of items) {
      const { l, label, leader, anchor } = item;
      const active = (highlighted && l.id === highlighted) || (measureFilter?.has(l.id));
      const isCompact = contextCompact && !active;
      const modeW = isCompact ? LABEL_W * 0.56 : labelMode === 'minimal' ? LABEL_W * 0.72 : LABEL_W;
      const modeH = isCompact ? LABEL_H * 0.42 : labelMode === 'minimal' ? LABEL_H * 0.56 : LABEL_H;
      const hScale = isCompact ? 0.42 : labelMode === 'minimal' ? 0.56 : 1;

      if (measureFilter?.size && !measureFilter.has(l.id)) {
        label.sprite.visible = false;
        leader.visible = false;
        continue;
      }
      if (labelMode === 'hidden' && !active) {
        label.sprite.visible = false;
        leader.visible = false;
        continue;
      }

      const vw = layout?.viewportWidth || 1280;
      const vh = layout?.viewportHeight || 800;
      const sidebarW = layout?.sidebarWidth || 0;
      const xs = l.belief.xs;
      const minX = xs[0], maxX = xs.at(-1);
      const tryStations = projCam
        ? [anchor.x, 0, 2.5, 5.0, -2.0, 8.0, -5.0, 11.0].filter((x, i, arr) => x >= minX && x <= maxX && arr.indexOf(x) === i)
        : [anchor.x];

      let best = null;
      for (const sxTry of tryStations) {
        positionItemAtStation(item, sxTry, hScale);
        const pos = label.sprite.position;
        const d = pos.distanceTo(cameraPos);
        let occluded = false;
        if (checkBuildings && d > 0.01) {
          if (sxTry !== anchor.x || needRaycast || !lastOccluded.has(l.id)) {
            labelDir.subVectors(pos, cameraPos).divideScalar(d);
            labelRay.set(cameraPos, labelDir);
            labelRay.far = d;
            occluded = labelRay.intersectObjects(occluders, false).length > 0;
            if (sxTry === anchor.x) lastOccluded.set(l.id, occluded);
          } else {
            occluded = lastOccluded.get(l.id);
          }
        }
        const distScale = Math.max(0.75, Math.min(2.6, d * 0.115)) * (active ? 1.14 : 1);
        const distFade = d <= 26 ? 1 : Math.max(0, Math.min(1, (38 - d) / 12));
        if (occluded || distFade <= 0.02) continue;

        if (!projCam) {
          best = { item, active: !!active, d, sx: 0, sy: 0, halfW: 0, halfH: 0, modeW, modeH, distScale, distFade, sxTry };
          break;
        }
        labelProj.copy(pos).project(projCam);
        if (labelProj.z < -1 || labelProj.z > 1) continue;
        const sx = (labelProj.x * 0.5 + 0.5) * vw;
        const sy = (-labelProj.y * 0.5 + 0.5) * vh;
        const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(projCam.fov || 58) * 0.5);
        const pxPerMetre = vh / (2 * Math.max(0.5, d) * tanHalfFov);
        const wRatio = label.sprite.userData.widthRatio || 1;
        const halfW = modeW * distScale * pxPerMetre * 0.5 * wRatio;
        const halfH = modeH * distScale * pxPerMetre * 0.5;
        const marginX = 6, marginY = 6;
        const outsideViewport = sx - halfW < marginX || sx + halfW > vw - marginX || sy - halfH < marginY || sy + halfH > vh - marginY;
        const behindSidebar = sidebarW > 0 && (sx - halfW < sidebarW + 4);
        const avoidHit = !active && Array.isArray(layout?.avoidRects) && layout.avoidRects.some(r =>
          r && sx + halfW > r.left && sx - halfW < r.right && sy + halfH > r.top && sy - halfH < r.bottom
        );
        if (!outsideViewport && !behindSidebar && !avoidHit) {
          best = { item, active: !!active, d, sx, sy, halfW, halfH, modeW, modeH, distScale, distFade, sxTry };
          break;
        }
      }

      if (!best) {
        positionItemAtStation(item, anchor.x, hScale);
        label.sprite.visible = false;
        leader.visible = false;
        nextOffscreen.push(l.id);
        continue;
      }
      const baseOpacity = !highlighted || best.active ? 1 : 0.72;
      label.sprite.scale.set(best.modeW * best.distScale, best.modeH * best.distScale, 1);
      label.sprite.material.opacity = baseOpacity * best.distFade;
      if (!projCam) {
        label.sprite.visible = true;
        leader.visible = true;
      } else {
        candidates.push(best);
      }
    }
    offscreenIds = nextOffscreen;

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
        } else if (!c.active) {
          offscreenIds.push(c.item.l.id);
        }
      }
    }
  }
  populate(lines);
  refresh();
  return { group, fittingsGroup, shells, truths, cores, labels, pickTargets, refresh, highlight, updateLabels,
    getOffscreenIds() { return offscreenIds.slice(); },
    setContextCompact(on) {
      const next = !!on;
      if (next === contextCompact) return;
      contextCompact = next;
      updateLabelTexts();
    },
    getContextCompact() { return contextCompact; },
    setLabelMode(mode = 'detailed') {
      if (!['detailed', 'minimal', 'hidden'].includes(mode)) return;
      labelMode = mode;
      updateLabelTexts();
    },
    getLabelMode() { return labelMode; },
    setMeasureFilter(ids) {
      const next = Array.isArray(ids) && ids.length ? new Set(ids.filter(Boolean)) : null;
      measureFilter = next && next.size ? next : null;
      applyHighlight();
    },
    setLines(nextLines) { populate(nextLines); refresh(); applyHighlight(); },
    dispose(){disposeMeshes(group);jointGeom.dispose();if(ownsLibrary)library.dispose();} };
}
