import * as THREE from 'three';
import { weights } from './belief.js';
const K = 80, M = 12; // stations along a pipe, points per ring

function tube(pts, radii) {
  const pos = [], idx = [];
  pts.forEach((p, k) => { for (let m = 0; m < M; m++) { const a = (m / M) * Math.PI * 2;
    pos.push(p.x, p.y + radii[k] * Math.cos(a), p.z + radii[k] * Math.sin(a)); } });
  for (let k = 0; k < K; k++) for (let m = 0; m < M; m++) {
    const a = k * M + m, b = k * M + ((m + 1) % M), c = a + M, d = b + M;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function stations(l) {
  const xs = l.belief.xs, { z, y } = l.belief, pts = [], sig = [];
  for (let k = 0; k <= K; k++) {
    const x = xs[0] + ((xs[xs.length - 1] - xs[0]) * k) / K, h = weights(xs, x);
    const at = (f) => h.reduce((s, w, i) => s + w * f(i), 0);
    pts.push({ x, y: at((i) => l.recorded[i].y + y.m[i]), z: at((i) => l.recorded[i].z + z.m[i]) });
    sig.push(Math.sqrt(at((i) => z.P[i][i])));
  }
  return { pts, sig };
}

export function buildUtilityMeshes(lines) {
  const group = new THREE.Group(), shells = [], truths = [], items = [];
  for (const l of lines) {
    const core = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: l.color, transparent: true }));
    const shell = new THREE.Mesh(new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ color: l.color, transparent: true, opacity: 0.12, depthWrite: false }));
    const truth = new THREE.Line(new THREE.BufferGeometry().setFromPoints(
      new THREE.CatmullRomCurve3(l.truth.map((p) => new THREE.Vector3(p.x, p.y, p.z))).getPoints(80)),
      new THREE.LineBasicMaterial({ color: 0x000000 }));
    truth.visible = false;
    group.add(core, shell, truth); shells.push(shell); truths.push(truth); items.push({ l, core, shell });
  }
  const refresh = () => items.forEach(({ l, core, shell }) => {
    const { pts, sig } = stations(l);
    core.geometry.dispose(); shell.geometry.dispose();
    core.geometry = tube(pts, pts.map(() => l.radius));
    shell.geometry = tube(pts, sig.map((s) => l.radius + Math.min(1.5 * s, 0.9)));
    const mean = sig.reduce((a, b) => a + b, 0) / sig.length;
    core.material.opacity = 0.35 + 0.65 * Math.max(0, 1 - mean / 0.8);
  });
  refresh();
  return { group, shells, truths, refresh };
}