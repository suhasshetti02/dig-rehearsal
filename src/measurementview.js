import * as THREE from 'three';
import {
  measurePointToPoint,
  measurePipeDepth,
  measurePipeToPipe,
  measurePipeToTrench,
} from './measurement.js';
import { makeLabel } from './labels.js';
import { formatRiskPct } from './format.js';

const fmt = (v) => Number(v).toFixed(2);
const pct = (v, hits = null, samples = null) => formatRiskPct(v, hits, samples);

export function formatMeasurementSummary(res) {
  if (!res) return null;
  if (res.kind === 'point-to-point') {
    return {
      title: 'POINT TO POINT (3D)',
      primary: `3D ${fmt(res.distance3D)} m`,
      rows: [
        `P1 (${fmt(res.pA.x)}, ${fmt(res.pA.z)}, d ${fmt(res.depthA)} m) -> P2 (${fmt(res.pB.x)}, ${fmt(res.pB.z)}, d ${fmt(res.depthB)} m)`,
        `3D distance: ${fmt(res.distance3D)} m (${Math.round(res.distance3D * 1000)} mm)`,
        `Horizontal Δxz: ${fmt(res.horizontalSeparation)} m (Δx ${fmt(res.dx)} m, Δz ${fmt(res.dz)} m)`,
        `Vertical Δy: ${fmt(res.verticalSeparation)} m`,
      ],
    };
  }
  if (res.kind === 'pipe-depth') {
    const rec = res.recordedDepth !== null ? `rec. ${fmt(res.recordedDepth)} m` : 'rec. unavailable';
    const act = res.actualDepth !== null ? ` · actual ${fmt(res.actualDepth)} m` : '';
    return {
      title: `DEPTH · ${res.id} (Grade ${res.quality})`,
      primary: `Depth ${fmt(res.estimatedDepth.center)} m`,
      rows: [
        `Center depth: ${fmt(res.estimatedDepth.center)} m (${rec}${act})`,
        `Cover to crown: ${fmt(res.estimatedDepth.crown)} m · invert ${fmt(res.estimatedDepth.invert)} m`,
        `Uncertainty SD: vertical ±${fmt(res.sdVertical)} m · lateral ±${fmt(res.sdLateral)} m`,
        res.caution,
      ],
    };
  }
  if (res.kind === 'pipe-to-pipe') {
    const m = res.minimum;
    const u = res.uncertainty;
    const recTxt = res.recorded
      ? `Recorded path min gap: ${fmt(res.recorded.surfaceClearance)} m`
      : 'Recorded gap unavailable (missing depth or local record)';
    const rows = [
      `Min surface gap (est.): ${fmt(m.surfaceClearance)} m${m.overlap ? ' [OVERLAP CONFLICT]' : ''} · center dist ${fmt(m.centerDistance)} m`,
      `Separation at min gap: Δxz ${fmt(m.horizontalSeparation)} m · Δy ${fmt(m.verticalSeparation)} m`,
      `Depths at min gap: ${res.lineA.id} ${fmt(m.depthA.center)} m · ${res.lineB.id} ${fmt(m.depthB.center)} m`,
    ];
    if (res.atPoints) {
      rows.push(`Selected-point gap: ${fmt(res.atPoints.surfaceClearance)} m (center ${fmt(res.atPoints.centerDistance)} m, Δxz ${fmt(res.atPoints.horizontalSeparation)} m, Δy ${fmt(res.atPoints.verticalSeparation)} m)`);
    }
    if (u) {
      const hitTxt = u.violations != null
        ? `${u.violations}/${u.samples} layouts ≤ ${fmt(u.threshold)} m (${pct(u.violationProb, u.violations, u.samples)})`
        : `P(gap ≤ ${fmt(u.threshold)} m) = ${pct(u.violationProb)}`;
      rows.push(`MC belief (N=${u.samples}): mean ${fmt(u.mean)} m · 5–95% [${fmt(u.p5)}, ${fmt(u.p95)}] m · ${hitTxt}`);
    }
    rows.push(recTxt);
    if (res.actual) {
      rows.push(`Revealed actual gap: ${fmt(res.actual.surfaceClearance)} m (center ${fmt(res.actual.centerDistance)} m)`);
    }
    rows.push(res.caution);
    return {
      title: `PIPE CLEARANCE · ${res.lineA.id} vs ${res.lineB.id}`,
      primary: `Min surface gap (est.): ${fmt(m.surfaceClearance)} m`,
      headline: `Min surface gap (est.): ${fmt(m.surfaceClearance)} m${m.overlap ? ' [OVERLAP]' : ''}`,
      rows,
    };
  }
  if (res.kind === 'pipe-to-trench') {
    const m = res.minimum;
    const u = res.uncertainty;
    const recTxt = res.recorded
      ? `Recorded pipe-trench gap: ${fmt(res.recorded.surfaceClearance)} m`
      : 'Recorded trench gap unavailable';
    const rows = [
      `Est. pipe-to-trench surface gap: ${fmt(m.surfaceClearance)} m${m.overlap ? ' [TRENCH CONTACT]' : ''} · center gap ${fmt(m.centerDistance)} m`,
      `Separation at witness: Δxz ${fmt(m.horizontalSeparation)} m · Δy ${fmt(m.verticalSeparation)} m · pipe depth ${fmt(m.depthA.center)} m`,
    ];
    if (u) {
      const hitTxt = u.violations != null
        ? `${u.violations}/${u.samples} layouts ≤ ${fmt(u.threshold)} m (${pct(u.violationProb, u.violations, u.samples)})`
        : `P(gap ≤ ${fmt(u.threshold)} m) = ${pct(u.violationProb)}`;
      rows.push(`MC belief (N=${u.samples}): mean ${fmt(u.mean)} m · 5–95% [${fmt(u.p5)}, ${fmt(u.p95)}] m · ${hitTxt}`);
    }
    rows.push(recTxt);
    if (res.actual) {
      rows.push(`Revealed actual trench gap: ${fmt(res.actual.surfaceClearance)} m`);
    }
    rows.push(res.caution);
    return {
      title: `PIPE TO TRENCH · ${res.line.id}`,
      primary: `Min surface gap (est.): ${fmt(m.surfaceClearance)} m`,
      headline: `Min surface gap (est.): ${fmt(m.surfaceClearance)} m${m.overlap ? ' [CONTACT]' : ''}`,
      rows,
    };
  }
  return null;
}

export function createMeasurementView({ scene, lines, coverage, planner, execution, onUpdate = () => {} }) {
  const group = new THREE.Group();
  group.name = 'measurementVisuals';
  scene.add(group);

  const label = makeLabel(2.45, 0.62, '#ff7a3e');
  label.sprite.renderOrder = 11;
  label.sprite.visible = false;
  const labelA = makeLabel(1.5, 0.34, '#2ad1c9');
  const labelB = makeLabel(1.5, 0.34, '#ffb703');
  labelA.sprite.renderOrder = labelB.sprite.renderOrder = 12;
  labelA.sprite.visible = labelB.sprite.visible = false;
  group.add(label.sprite, labelA.sprite, labelB.sprite);

  const visualItems = new THREE.Group();
  group.add(visualItems);

  const ptGeom = new THREE.SphereGeometry(0.085, 14, 12);
  const arrowGeom = new THREE.ConeGeometry(0.075, 0.22, 10);
  const ringGeom = new THREE.RingGeometry(0.14, 0.21, 20).rotateX(-Math.PI / 2);
  const UP_VEC = new THREE.Vector3(0, 1, 0);

  let tool = null; // null | 'pipe-pipe' | 'point-point' | 'pipe-trench' | 'pipe-depth'
  let threshold = 0.25;
  let selA = null;
  let selB = null;
  let ptA = null;
  let ptB = null;
  let lastResult = null;
  let revisionKey = '';

  function clearVisualItems() {
    visualItems.traverse((o) => {
      if (o.isMesh || o.isLine) {
        if (o.geometry !== ptGeom && o.geometry !== ringGeom && o.geometry !== arrowGeom) o.geometry?.dispose();
        o.material?.dispose();
      }
    });
    visualItems.clear();
    label.sprite.visible = false;
    labelA.sprite.visible = false;
    labelB.sprite.visible = false;
  }

  function addWitnessSegment(p1, p2, badgeLines, colorHex = 0x2ad1c9, endTags = null) {
    const v1 = new THREE.Vector3(p1.x, p1.y, p1.z);
    const v2 = new THREE.Vector3(p2.x, p2.y, p2.z);
    const corner = new THREE.Vector3(p2.x, p1.y, p2.z);
    const dir = new THREE.Vector3().subVectors(v2, v1);
    const len = dir.length();

    // CAD surface attachment markers
    const mMat = new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false });
    const m1 = new THREE.Mesh(ptGeom, mMat);
    const m2 = new THREE.Mesh(ptGeom, mMat.clone());
    m1.position.copy(v1);
    m2.position.copy(v2);
    m1.renderOrder = m2.renderOrder = 11;
    visualItems.add(m1, m2);

    // Primary 3D CAD dimension line
    const dimLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([v1, v2]),
      new THREE.LineBasicMaterial({ color: colorHex, depthTest: false })
    );
    dimLine.renderOrder = 11;
    visualItems.add(dimLine);

    // Double-ended engineering arrowheads (when line > 0.32 m)
    if (len > 0.32) {
      const unit = dir.clone().divideScalar(len);
      const a1 = new THREE.Mesh(arrowGeom, new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false }));
      a1.position.copy(v1).addScaledVector(unit, 0.13);
      a1.quaternion.setFromUnitVectors(UP_VEC, unit.clone().negate());
      const a2 = new THREE.Mesh(arrowGeom, new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false }));
      a2.position.copy(v2).addScaledVector(unit, -0.13);
      a2.quaternion.setFromUnitVectors(UP_VEC, unit);
      a1.renderOrder = a2.renderOrder = 11;
      visualItems.add(a1, a2);
    }

    // Orthogonal horizontal & vertical projection leg guides
    const legLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([v1, corner, v2]),
      new THREE.LineDashedMaterial({ color: 0x7ee6ff, dashSize: 0.16, gapSize: 0.1, depthTest: false })
    );
    legLine.computeLineDistances();
    legLine.renderOrder = 10;
    visualItems.add(legLine);

    // Floating CAD badge lifted clearly above the midpoint to avoid overlapping nearby pipe labels
    const mid = v1.clone().add(v2).multiplyScalar(0.5);
    label.sprite.position.set(mid.x, Math.max(1.35, mid.y + 1.45), mid.z);
    label.set(badgeLines);
    label.sprite.visible = true;

    // Explicit endpoint A/B badges attached beside witness spheres so dimensions never look misattached
    if (Array.isArray(endTags) && endTags.length === 2) {
      const away = len > 1e-4 ? dir.clone().divideScalar(len) : new THREE.Vector3(1, 0, 0);
      labelA.sprite.position.copy(v1).addScaledVector(away, -0.35);
      labelA.sprite.position.y += 0.24;
      labelA.set([endTags[0]]);
      labelA.sprite.visible = true;
      labelB.sprite.position.copy(v2).addScaledVector(away, 0.35);
      labelB.sprite.position.y += 0.24;
      labelB.set([endTags[1]]);
      labelB.sprite.visible = true;
    }
  }

  function currentTrench() {
    if (execution?.run?.snapshot?.trench) return execution.run.snapshot.trench;
    const { a, b, width, depth } = planner.state;
    return a && b ? { a, b, width, depth } : null;
  }

  function isRevealed() {
    return execution?.run?.phase === 'COMPLETED';
  }

  function renderResultVisuals(res) {
    clearVisualItems();
    if (!res) return;
    if (res.kind === 'point-to-point') {
      addWitnessSegment(res.pA, res.pB, [
        `3D Dist: ${fmt(res.distance3D)} m`,
        `Δxz ${fmt(res.horizontalSeparation)} m · Δy ${fmt(res.verticalSeparation)} m`,
      ], 0x2ad1c9, ['A: P1', 'B: P2']);
    } else if (res.kind === 'pipe-depth') {
      const top = { x: res.point.x, y: 0, z: res.point.z };
      const ring = new THREE.Mesh(ringGeom, new THREE.MeshBasicMaterial({ color: 0x7ee6ff, side: THREE.DoubleSide, depthTest: false }));
      ring.position.set(top.x, 0.06, top.z);
      ring.renderOrder = 10;
      visualItems.add(ring);
      addWitnessSegment(top, res.point, [
        `${res.id} Depth: ${fmt(res.estimatedDepth.center)} m`,
        `Cover ${fmt(res.estimatedDepth.crown)} m · SD ±${fmt(res.sdVertical)} m`,
      ], 0x2ad1c9, ['A: Ground', `B: ${res.id}`]);
    } else if (res.kind === 'pipe-to-pipe') {
      const m = res.minimum;
      const probTxt = res.uncertainty ? ` · P(≤${fmt(res.uncertainty.threshold)}m) ${pct(res.uncertainty.violationProb, res.uncertainty.violations, res.uncertainty.samples)}` : '';
      const colorHex = (m.overlap || m.surfaceClearance <= threshold) ? 0xff5b4a : m.surfaceClearance <= threshold * 2 ? 0xffb703 : 0x2ad1c9;
      addWitnessSegment(m.pA, m.pB, [
        `Gap ${fmt(m.surfaceClearance)} m (Ctr ${fmt(m.centerDistance)} m)`,
        `Δxz ${fmt(m.horizontalSeparation)} m · Δy ${fmt(m.verticalSeparation)} m${probTxt}`,
      ], colorHex, [`A: ${res.lineA.id}`, `B: ${res.lineB.id}`]);
      if (res.atPoints) {
        const ptLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(res.atPoints.pA.x, res.atPoints.pA.y, res.atPoints.pA.z),
            new THREE.Vector3(res.atPoints.pB.x, res.atPoints.pB.y, res.atPoints.pB.z),
          ]),
          new THREE.LineBasicMaterial({ color: 0x65ffcd, depthTest: false })
        );
        ptLine.renderOrder = 10;
        visualItems.add(ptLine);
      }
    } else if (res.kind === 'pipe-to-trench') {
      const m = res.minimum;
      const probTxt = res.uncertainty ? ` · P(≤${fmt(res.uncertainty.threshold)}m) ${pct(res.uncertainty.violationProb, res.uncertainty.violations, res.uncertainty.samples)}` : '';
      const colorHex = (m.overlap || m.surfaceClearance <= threshold) ? 0xff5b4a : 0x2ad1c9;
      addWitnessSegment(m.pA, m.pB, [
        `Trench Gap: ${fmt(m.surfaceClearance)} m`,
        `Δxz ${fmt(m.horizontalSeparation)} m · Δy ${fmt(m.verticalSeparation)} m${probTxt}`,
      ], colorHex, [`A: ${res.line.id}`, 'B: Trench']);
    }
  }

  function recompute() {
    const findLine = (id) => lines.find(l => l.id === id) || null;
    if (selA && !findLine(selA)) { selA = null; ptA = null; }
    if (selB && !findLine(selB)) { selB = null; ptB = null; }

    let res = null;
    if (tool === 'point-point' || (ptA && ptB && !selA && !selB)) {
      if (ptA && ptB) res = measurePointToPoint(ptA, ptB);
    } else if (tool === 'pipe-depth' && selA) {
      res = measurePipeDepth(findLine(selA), ptA?.x ?? 0, coverage, isRevealed());
    } else if (tool === 'pipe-trench' && selA) {
      const t = currentTrench();
      if (t) {
        res = measurePipeToTrench(findLine(selA), t, {
          coverage, threshold, revealed: isRevealed(),
        });
      }
    } else if (selA && selB) {
      res = measurePipeToPipe(findLine(selA), findLine(selB), {
        pointA: ptA, pointB: ptB, coverage, threshold, revealed: isRevealed(),
      });
    } else if (lastResult?.kind === 'point-to-point' && ptA && ptB) {
      res = measurePointToPoint(ptA, ptB);
    }

    lastResult = res;
    renderResultVisuals(res);

    // Show pending single marker before 2nd pick
    if (!res && ptA) {
      const m = new THREE.Mesh(ptGeom, new THREE.MeshBasicMaterial({ color: 0xffd400, depthTest: false }));
      m.position.set(ptA.x, ptA.y, ptA.z);
      m.renderOrder = 11;
      visualItems.add(m);
      label.sprite.position.set(ptA.x, Math.max(0.55, ptA.y + 0.55), ptA.z);
      label.set([selA ? `1st pipe: ${selA}` : 'Point 1 set', 'Select 2nd target']);
      label.sprite.visible = true;
    }

    onUpdate(res);
  }

  function setTool(nextTool) {
    if (tool === nextTool) {
      tool = null;
    } else {
      tool = nextTool;
      if (tool === 'point-point') { selA = selB = null; ptA = ptB = null; }
      else if (tool === 'pipe-depth' || tool === 'pipe-trench') { selB = null; ptB = null; }
    }
    if (!tool && !lastResult) clearVisualItems();
    onUpdate(lastResult);
  }

  function pickUtility(id, hitPoint = { x: 0, y: 0, z: 0 }) {
    if (!id) return false;
    if (!tool) tool = 'pipe-pipe';
    if (tool === 'pipe-depth' || tool === 'pipe-trench') {
      selA = id;
      selB = null;
      ptA = { ...hitPoint };
      ptB = null;
      recompute();
      return true;
    }
    if (!selA || (selA && selB) || selA === id) {
      selA = id;
      selB = null;
      ptA = { ...hitPoint };
      ptB = null;
    } else {
      selB = id;
      ptB = { ...hitPoint };
    }
    recompute();
    return true;
  }

  function pickPoint(hitPoint) {
    if (!hitPoint) return false;
    if (!ptA || (ptA && ptB)) {
      selA = selB = null;
      ptA = { ...hitPoint };
      ptB = null;
    } else {
      ptB = { ...hitPoint };
    }
    recompute();
    return true;
  }

  function clear() {
    selA = selB = ptA = ptB = lastResult = null;
    clearVisualItems();
    onUpdate(null);
  }

  function setThreshold(val) {
    if (!Number.isFinite(val) || val < 0) return;
    threshold = val;
    recompute();
  }

  function checkRevisionSync() {
    const r = planner.revision;
    const key = [r.trench, r.belief, r.holes, execution?.run?.phase, lines.length].join('|');
    if (key !== revisionKey) {
      revisionKey = key;
      if (selA || selB || ptA || lastResult) recompute();
    }
  }

  return {
    group,
    get tool() { return tool; },
    get threshold() { return threshold; },
    get selection() { return { selA, selB, ptA, ptB }; },
    get result() { return lastResult; },
    setTool,
    setThreshold,
    pickUtility,
    pickPoint,
    recompute,
    checkRevisionSync,
    clear,
    dispose() {
      clearVisualItems();
      ptGeom.dispose();
      arrowGeom.dispose();
      ringGeom.dispose();
      label.dispose();
      labelA.dispose();
      labelB.dispose();
      group.removeFromParent();
    },
  };
}
