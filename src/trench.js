import { onStreet } from './scenario.js';
import { trenchFrame } from './geometry.js';
import * as THREE from 'three';
import { mulberry32 } from './utilities.js';
import { prepareLines, estimateRisk } from './risk.js';
export function createTrenchPlanner({ scene, camera, dom, lines, seed = 1 }) {
  const state = { a: null, b: null, width: 1, depth: 1.5, mode: null };
  // Each page load creates a fresh scenario identity, including a same-seed reset.
  let revision = Object.freeze({ scenario: Symbol(), seed, trench: 0, belief: 0, holes: 0 });
  let locked = false, risk = null, calculating = false;
  const listeners = new Set();
  const resultListeners = new Set();
  let callback = () => {};
  const emitResult = (val) => {
    callback(val);
    for (const fn of resultListeners) fn(val);
  };
  function changed(key, found = false) {
    revision = Object.freeze({ ...revision, [key]: revision[key] + 1,
      belief: revision.belief + Number(found) });
    // Invalidate stale risk BEFORE notifying listeners so no observer ever reads previous-trench risk.
    risk = null;
    calculating = Boolean(trenchFrame(state));
    for (const notify of listeners) notify();
    update();
  }
  const group = new THREE.Group();
  scene.add(group);
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), hit = new THREE.Vector3();
  let down = null, holeCb = () => {};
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
    if (!trenchFrame(state)) {
      if (state.a) showStart();
      calculating = false;
      risk = null;
      emitResult(null);
      return;
    }
    const calcRevision = revision;
    const prepared = prepareLines(lines);
    const { a, b, width, depth } = state;
    const res = estimateRisk(prepared, { a, b, width, depth }, 400, mulberry32(42));
    if (calcRevision !== revision) return;
    calculating = false;
    if (!res) {
      risk = null;
      emitResult(null);
      return;
    }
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
    risk = { ...res, revision: calcRevision, samples: 400, seed: 42 };
    emitResult(risk);
  }
  // one entry point for every kind of input (mouse, VR controller)
  function place(p) {
    if (locked || !state.mode || !onStreet(p)) return;
    if (state.mode === 'hole') { holeCb(p); return; }
    if (!state.a || state.b) { state.a = { ...p }; state.b = null; changed('trench'); }
    else if (trenchFrame({ ...state, b: p })) { state.b = { ...p }; state.mode = null; changed('trench'); window.dispatchEvent(new Event('modechange')); }
  }
  dom.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  dom.addEventListener('pointerup', (e) => {
    const start = down;
    down = null;
    if (!state.mode || !start) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) return; // it was an orbit drag
    const p = pick(e);
    if (p) place(p);
  });
  return {
    state,
    reset(nextSeed = seed) {
      seed = nextSeed;
      locked=false; group.visible=true; calculating=false; risk=null;
      Object.assign(state,{a:null,b:null,width:1,depth:1.5,mode:null});
      revision=Object.freeze({scenario:Symbol(),seed,trench:0,belief:0,holes:0});
      for (const notify of listeners) notify();
      update();
      window.dispatchEvent(new Event('modechange'));
    },
    get risk() { return risk && risk.revision === revision ? risk : null; },
    get calculating() { return calculating; },
    get locked() { return locked; },
    lock(expected) {
      if (locked || calculating || !risk || risk !== expected || risk.revision !== revision || !trenchFrame(state)) return false;
      locked = true;
      state.mode = null;
      group.visible = false;
      for (const notify of listeners) notify();
      return true;
    },
    onResult: (fn) => { callback = fn; },
    subscribeResult: (fn) => { resultListeners.add(fn); return () => resultListeners.delete(fn); },
    setMode: (m) => { if (!locked) state.mode = m; },
    onHole: (fn) => { holeCb = fn; },
    dig: (p) => !locked && holeCb(p),
    place,
    get revision() { return revision; },
    onChange: fn => listeners.add(fn),
    holePlaced: found => changed('holes', found),
    setParams(p) {
      if (locked) return false;
      const next = { ...state, ...p };
      if (![next.width, next.depth].every(v => Number.isFinite(v) && v > 0)) return false;
      if ((next.a && !onStreet(next.a)) || (next.b && (!onStreet(next.b) || !trenchFrame(next)))) return false;
      Object.assign(state, next);
      changed('trench');
      return true;
    },
    clear() {
      if (locked) return;
      state.a = state.b = state.mode = null;
      changed('trench');
      window.dispatchEvent(new Event('modechange'));
    },
  };
}
