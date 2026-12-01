import * as THREE from 'three';
import { computeVoI, bestPlan } from './voi.js';

export function wireVoI({ scene, planner, lines }) {
  const $ = (id) => document.getElementById(id);
  const group = new THREE.Group();
  scene.add(group);
  let last = null;
  const say = (h) => { $('voi').innerHTML = h; };
  const clear = () => { group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); group.clear(); };
  const trench = () => { const { a, b, width, depth } = planner.state; return a && b ? { a, b, width, depth } : null; };
  const f = (v) => v.toFixed(2);

  function show(res) {
    const max = Math.max(...res.results.map((r) => r.net), 0);
    for (const r of res.results) {
      const k = max > 0 ? Math.max(0, r.net) / max : 0, rad = 0.3 + 0.5 * k;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, 0.05, 20),
        new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(0.62 - 0.55 * k, 0.9, 0.5) }));
      m.position.set(r.x, 0.12, r.z);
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
    const plan = res.bestShift === 0 ? 'keep your trench' : `shift it ${res.bestShift > 0 ? '+' : ''}${res.bestShift} m`;
    say(`<b>Expected loss now:</b> ${f(res.currentLoss)} (best nearby plan: ${plan})<br>` +
      (good.length ? good.map((r, i) => `${i + 1}. hole at (${r.x.toFixed(1)}, ${r.z.toFixed(1)}): value ${f(r.voi)}, net ${f(r.net)}`).join('<br>')
        : 'No test hole is worth its cost for this trench.'));
  }

  $('suggest').onclick = async () => {
    const t = trench();
    if (!t) { say('Draw a trench first (Plan trench, then two clicks).'); return; }
    clear();
    $('suggest').disabled = true; $('digtop').disabled = true;
    const res = await computeVoI({ lines, trench: t, holeCost: +$('hcost').value, onProgress: (k, n) => say(`Computing ${k}/${n}...`) });
    $('suggest').disabled = false;
    last = res;
    show(res);
  };
  $('digtop').onclick = () => { const r = last?.results[0]; if (r && r.net > 0) planner.dig({ x: r.x, z: r.z }); };
  $('applyplan').onclick = () => {
    const t = trench();
    if (!t) return;
    const { shift } = bestPlan({ lines, trench: t });
    if (shift === 0) { say('Your trench is already the best of the nearby options.'); return; }
    const L = Math.hypot(t.b.x - t.a.x, t.b.z - t.a.z), nx = -(t.b.z - t.a.z) / L, nz = (t.b.x - t.a.x) / L;
    planner.setParams({ a: { x: t.a.x + shift * nx, z: t.a.z + shift * nz }, b: { x: t.b.x + shift * nx, z: t.b.z + shift * nz } });
    clear(); last = null;
    say(`Trench moved ${shift} m sideways. Press "Suggest hole" again.`);
  };
  window.addEventListener('beliefchange', () => { clear(); last = null; $('digtop').disabled = true; say('New information. Press "Suggest hole" again.'); });
  $('clear').addEventListener('click', () => { clear(); last = null; say(''); });
}