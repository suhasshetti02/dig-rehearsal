import * as THREE from 'three';
import { mulberry32 } from './utilities.js';
import { prepareLines, estimateRisk } from './risk.js';
export function createTrenchPlanner({ scene, camera, dom, lines }) {
  const state = { a: null, b: null, width: 1, depth: 1.5, mode: null };
  const group = new THREE.Group();
  scene.add(group);
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), hit = new THREE.Vector3();
  let down = null, callback = () => {}, holeCb = () => {};
  const clearVisuals = () => { group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); group.clear(); };
  function pick(e) {
    const r = dom.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    return ray.ray.intersectPlane(ground, hit) ? { x: hit.x, z: hit.z } : null;
  }
  function showStart() {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.25), new THREE.MeshBasicMaterial({ color: 0x111111 }));
    m.position.set(state.a.x, 0.25, state.a.z);
    group.add(m);
  }
  function update() {
    clearVisuals();
    if (!state.a || !state.b) return;
    const prepared = prepareLines(lines);
    const { a, b, width, depth } = state;
    const res = estimateRisk(prepared, { a, b, width, depth }, 400, mulberry32(42));
    if (!res) return;
    const L = res.length, n = res.segments.length, segL = L / n;
    const holder = new THREE.Group();
    holder.position.set((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
    holder.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
    const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(L, depth, width)), new THREE.LineBasicMaterial({ color: 0x111111 }));
    outline.position.y = -depth / 2;
    holder.add(outline);
    res.segments.forEach((p, i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(segL * 0.98, 0.06, width), new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(0.33 * (1 - p), 0.9, 0.5) }));
      m.position.set(-L / 2 + segL * (i + 0.5), 0.05, 0);
      holder.add(m);
    });
    group.add(holder);
    callback(res);
  }
  // one entry point for every kind of input (mouse, VR controller)
  function place(p) {
    if (!state.mode) return;
    if (state.mode === 'hole') { holeCb(p); return; }
    if (!state.a || state.b) { state.a = p; state.b = null; clearVisuals(); showStart(); }
    else { state.b = p; state.mode = null; update(); window.dispatchEvent(new Event('modechange')); }
  }
  dom.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  dom.addEventListener('pointerup', (e) => {
    if (!state.mode || !down) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return; // it was an orbit drag
    const p = pick(e);
    if (p) place(p);
  });
  return {
    state,
    onResult: (fn) => { callback = fn; },
    setMode: (m) => { state.mode = m; },
    onHole: (fn) => { holeCb = fn; },
    dig: (p) => holeCb(p),
    place,
    refresh: update,
    setParams: (p) => { Object.assign(state, p); if (state.a && state.b) update(); },
    clear: () => { state.a = state.b = null; clearVisuals(); },
  };
}