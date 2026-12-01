import * as THREE from 'three';
import { makeLabel } from './labels.js';
import { weights } from './belief.js';

// X-ray lens: inside a sphere the ground and soil are not drawn, so buried pipes show through.
// It also shows a depth ruler and the details of the pipe closest to its centre.
export function createLens(mats, scene) {
  const uniforms = { uLens: { value: new THREE.Vector3(0, -100, 0) }, uLensR: { value: 0 } };
  for (const m of mats) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uLens = uniforms.uLens;
      sh.uniforms.uLensR = uniforms.uLensR;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLensPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLensPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLensPos;\nuniform vec3 uLens;\nuniform float uLensR;')
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (uLensR > 0.0 && distance(vLensPos, uLens) < uLensR) discard;');
    };
    m.customProgramCacheKey = () => 'lens';
    m.needsUpdate = true;
  }
  const ring = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0x9fd8ff, wireframe: true, transparent: true, opacity: 0.35 }));
  const gauge = new THREE.Group();                 // depth ruler: a pole with a tick and a label every 0.5 m
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 3, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  pole.position.y = -1.5;
  gauge.add(pole);
  for (const d of [0.5, 1, 1.5, 2, 2.5]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 0.02), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    t.position.y = -d;
    const l = makeLabel(0.5, 0.13);
    l.set(`${d.toFixed(1)} m`);
    l.sprite.position.set(0.45, -d, 0);
    gauge.add(t, l.sprite);
  }
  const info = makeLabel(1.5, 0.45);
  ring.visible = gauge.visible = info.sprite.visible = false;
  scene.add(ring, gauge, info.sprite);

  let lines = [];
  const nearest = (p, c) => {                      // pipe whose best-estimate path passes closest to the lens centre
    let best = null;
    for (const l of lines) {
      const h = weights(l.belief.xs, p.x), at = (f) => h.reduce((s, w, i) => s + w * f(i), 0);
      const z = at((i) => l.recorded[i].z + l.belief.z.m[i]), y = at((i) => l.recorded[i].y + l.belief.y.m[i]);
      const d = Math.hypot(z - p.z, y - c.y);
      if (d < lens.radius && (!best || d < best.d)) best = { d, l, y, sd: Math.sqrt(at((i) => l.belief.z.P[i][i])) };
    }
    return best;
  };
  const lens = {
    radius: 1.8,
    setLines(ls) { lines = ls; },
    show(p) {                                       // p = point on the ground; the lens sits just below it
      uniforms.uLens.value.set(p.x, -0.8, p.z);
      uniforms.uLensR.value = lens.radius;
      ring.position.copy(uniforms.uLens.value);
      ring.scale.setScalar(lens.radius);
      gauge.position.set(p.x, 0, p.z);
      info.sprite.position.set(p.x, 1.1, p.z);
      const n = nearest(p, uniforms.uLens.value);
      info.set(n ? [`${n.l.name}  (quality ${n.l.quality})`, `depth about ${(-n.y).toFixed(1)} m`, `position +/- ${n.sd.toFixed(1)} m`] : ['No pipe inside the lens']);
      ring.visible = gauge.visible = info.sprite.visible = true;
    },
    hide() { uniforms.uLensR.value = 0; ring.visible = gauge.visible = info.sprite.visible = false; },
  };
  return lens;
}

// Desktop version: the lens follows the mouse while the "X-ray lens" box is ticked.
export function wireLens({ lens, camera, dom }) {
  const $ = (id) => document.getElementById(id);
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const m = new THREE.Vector2(), p = new THREE.Vector3();
  let seen = false;
  $('lensr').oninput = (e) => { lens.radius = +e.target.value; };
  dom.addEventListener('pointermove', (e) => {
    const r = dom.getBoundingClientRect();
    m.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    seen = true;
  });
  return {
    update() {
      if (!$('lens').checked || !seen) { lens.hide(); return; }
      ray.setFromCamera(m, camera);
      if (ray.ray.intersectPlane(plane, p)) lens.show(p); else lens.hide();
    },
  };
}