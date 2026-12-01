import * as THREE from 'three';
import { weights, observeAxis, SIGMA_M, gauss } from './belief.js';
import { mulberry32 } from './utilities.js';

export function createTestHoles({ scene, lines, planner, utils, radius = 1.5, budget = 5 }) {
  const group = new THREE.Group();
  scene.add(group);
  const rand = mulberry32(7);
  let left = budget;
  const say = (t) => { document.getElementById('holes').textContent = t; };
  const at = (v, h) => v.reduce((s, x, i) => s + x * h[i], 0);
  say(`Test holes left: ${left}`);

  planner.onHole(({ x, z }) => {
    if (left <= 0) { say('No test holes left'); return; }
    left--;
    const mark = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.05, 24),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 }));
    mark.position.set(x, 0.06, z);
    group.add(mark);
    let found = 0;
    for (const l of lines) {
      const h = weights(l.belief.xs, x);
      if (Math.abs(at(l.truth.map((p) => p.z), h) - z) > radius) continue; // pipe not inside the hole
      found++;
      observeAxis(l.belief.z, h, at(l.truth.map((p, i) => p.z - l.recorded[i].z), h) + gauss(rand) * SIGMA_M);
      observeAxis(l.belief.y, h, at(l.truth.map((p, i) => p.y - l.recorded[i].y), h) + gauss(rand) * SIGMA_M);
    }
    utils.refresh();
    planner.refresh();
    window.dispatchEvent(new Event('beliefchange'));
    say(`Test holes left: ${left} | pipes exposed: ${found}`);
  });
}