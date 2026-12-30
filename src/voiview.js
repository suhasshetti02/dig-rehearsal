import * as THREE from 'three';
import { computeVoI } from './voi.js';
import { shiftedEndpoints } from './scenario.js';
import { prepareLines, estimateRisk } from './risk.js';
import { mulberry32 } from './utilities.js';

export function wireVoI({ scene, planner, lines, holes, calculate = computeVoI }) {
  const $ = (id) => document.getElementById(id);
  const group = new THREE.Group();
  scene.add(group);
  let last = null, pending = null;
  const say = (h) => { $('voi').innerHTML = h; };
  const clear = () => { group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); group.clear(); };
  const trench = () => { const { a, b, width, depth } = planner.state; return !planner.locked && a && b ? { a, b, width, depth } : null; };
  const f = (v) => v.toFixed(2);
  const pt = (p) => `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`;
  const pct = (v) => Math.round(v * 100) + '%';

  function renderComparison(t, res, plan) {
    const comp = $('plancompare');
    if (!comp) return;
    const prepared = prepareLines(lines);
    const currRisk = (planner.risk && planner.risk.revision === planner.revision)
      ? planner.risk
      : estimateRisk(prepared, t, 400, mulberry32(42));
    const recRisk = estimateRisk(prepared, { ...t, ...plan }, 400, mulberry32(42));
    const len = currRisk ? f(currRisk.length) : f(Math.hypot(t.b.x - t.a.x, t.b.z - t.a.z));
    const recLen = recRisk ? f(recRisk.length) : len;
    const shiftText = res.bestShift === 0 ? 'Keep current (0 m)' : `Shift ${res.bestShift > 0 ? '+' : ''}${res.bestShift} m`;
    const currLoss = res.currentLoss != null ? ` · Exp. loss ${f(res.currentLoss)}` : '';
    const recLoss = res.bestLoss != null ? ` · Exp. loss ${f(res.bestLoss)}` : '';
    const ppDelta = (currRisk && recRisk)
      ? Math.round((recRisk.overall - currRisk.overall) * 100)
      : null;
    const deltaTxt = ppDelta !== null
      ? ` (${ppDelta > 0 ? '+' : ''}${ppDelta} pp)`
      : '';
    comp.hidden = false;
    comp.innerHTML =
      `<div class="cmp-col"><strong>Current plan</strong>` +
      `<div>${pt(t.a)} → ${pt(t.b)}</div>` +
      `<div>${len} × ${f(t.width)} × ${f(t.depth)} m</div>` +
      `<div>Mapped risk ${currRisk ? pct(currRisk.overall) : 'n/a'}${currLoss}</div></div>` +
      `<div class="cmp-col rec"><strong>Recommended (${shiftText})</strong>` +
      `<div>${pt(plan.a)} → ${pt(plan.b)}</div>` +
      `<div>${recLen} × ${f(t.width)} × ${f(t.depth)} m</div>` +
      `<div>Mapped risk ${recRisk ? pct(recRisk.overall) : 'n/a'}${deltaTxt}${recLoss}</div></div>` +
      `<div class="cmp-note">Model-based decision aid only; not a guarantee of safe excavation.</div>`;
  }

  function show(res, t, plan) {
    const max = Math.max(...res.results.map((r) => r.net), 0);
    for (const r of res.results) {
      const k = max > 0 ? Math.max(0, r.net) / max : 0, rad = 0.28 + 0.44 * k;
      const onSidewalk = Math.abs(r.z) > 4.0;
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(rad, rad, onSidewalk ? 0.025 : 0.05, 20),
        new THREE.MeshBasicMaterial({
          color: onSidewalk ? 0x6b7f8e : new THREE.Color().setHSL(0.62 - 0.55 * k, 0.88, 0.48),
          transparent: onSidewalk || r.net <= 0,
          opacity: onSidewalk ? 0.42 : r.net > 0 ? 0.92 : 0.72,
        })
      );
      m.position.set(r.x, onSidewalk ? 0.07 : 0.12, r.z);
      group.add(m);
    }
    const good = res.results.filter((r) => r.net > 0).slice(0, 3);
    if (good.length) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.2, 16), new THREE.MeshBasicMaterial({ color: 0xffd400 }));
      cone.rotation.x = Math.PI;
      cone.position.set(good[0].x, 1.2, good[0].z);
      group.add(cone);
    }
    $('digtop').disabled = !good.length;
    const label = res.bestShift === 0 ? 'keep your trench' : `shift it ${res.bestShift > 0 ? '+' : ''}${res.bestShift} m`;
    say(`<b>Expected loss now:</b> ${f(res.currentLoss)} (best nearby plan: ${label})<br>` +
      (good.length ? good.map((r, i) => `${i + 1}. hole at (${r.x.toFixed(1)}, ${r.z.toFixed(1)}): value ${f(r.voi)}, net ${f(r.net)}`).join('<br>')
        : 'No test hole is worth its cost for this trench.'));
    renderComparison(t, res, plan);
  }

  function invalidate(message = '') {
    pending?.abort();
    pending = last = null;
    clear();
    $('suggest').disabled = !trench();
    $('digtop').disabled = $('applyplan').disabled = true;
    const cancelBtn = $('cancelplan');
    if (cancelBtn) cancelBtn.disabled = true;
    const comp = $('plancompare');
    if (comp) { comp.hidden = true; comp.innerHTML = ''; }
    say(message);
  }
  function changed() {
    invalidate(trench() ? 'Plan inputs changed. Request fresh guidance.' : '');
  }
  planner.onChange(changed);
  $('hcost').oninput = () => {
    const out = $('hcostVal');
    if (out) out.textContent = (+$('hcost').value).toFixed(2);
    changed();
  };
  invalidate();

  const suggest = async () => {
    const t = trench();
    if (!t || pending) return;
    invalidate('Computing guidance…');
    const revision = planner.revision, controller = new AbortController();
    const cost = +$('hcost').value;
    pending = controller;
    $('suggest').disabled = true;
    const current = () => pending === controller && planner.revision === revision && +$('hcost').value === cost;
    try {
      const res = await calculate({ lines, trench: t, holeCost: cost, signal: controller.signal,
        canDig: holes.canDig, onProgress(k,n) { if (current()) say(`Computing ${k}/${n}...`); } });
      if (!current()) return;
      const plan = shiftedEndpoints(t, res.bestShift);
      last = { res, revision, cost, plan };
      show(res, t, plan);
      if (res.bestShift) {
        const L = Math.hypot(plan.b.x - plan.a.x, plan.b.z - plan.a.z);
        const preview = new THREE.Group();
        preview.position.set((plan.a.x + plan.b.x) / 2, 0, (plan.a.z + plan.b.z) / 2);
        preview.rotation.y = -Math.atan2(plan.b.z - plan.a.z, plan.b.x - plan.a.x);
        const boxEdges = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(L, t.depth, t.width)),
          new THREE.LineBasicMaterial({ color: 0x2de1c2 }),
        );
        boxEdges.position.y = -t.depth / 2;
        const cap = new THREE.Mesh(
          new THREE.PlaneGeometry(L, t.width).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color: 0x2de1c2, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }),
        );
        cap.position.y = 0.08;
        preview.add(boxEdges, cap);
        group.add(preview);
        // Keep the centerline endpoints as the last child of `group` for exact endpoint verification.
        const points = [plan.a, plan.b].map(p => new THREE.Vector3(p.x,0.16,p.z));
        group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),
          new THREE.LineBasicMaterial({ color: 0x2de1c2 })));
      }
      $('applyplan').disabled = false;
      const cancelBtn = $('cancelplan');
      if (cancelBtn) cancelBtn.disabled = false;
    } catch (error) {
      if (current()) invalidate('Guidance failed. Request a fresh calculation.');
    } finally {
      if (pending === controller) {
        pending = null;
        $('suggest').disabled = !trench();
      }
    }
  };
  function available() {
    if (last && last.revision === planner.revision && last.cost === +$('hcost').value) return true;
    invalidate('Request fresh guidance for the current plan.');
    return false;
  }
  const dig = () => {
    if (!available()) return;
    const r = last.res.results[0];
    if (r?.net > 0 && holes.canDig(r)) planner.dig(r);
  };
  const apply = () => {
    if (!available()) return;
    if (!last.res.bestShift) { say('Your trench is already the best nearby plan.'); return; }
    planner.setParams(last.plan);
  };
  const cancel = () => {
    if (last) invalidate('Recommendation dismissed. Current plan retained.');
  };
  $('suggest').onclick=suggest; $('digtop').onclick=dig; $('applyplan').onclick=apply;
  const cancelBtn = $('cancelplan');
  if (cancelBtn) cancelBtn.onclick = cancel;
  return { suggest,dig,apply,cancel, get result(){return last?.res;}, get busy(){return !!pending;} };
}
