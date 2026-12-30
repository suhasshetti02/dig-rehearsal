import { coverageAt, coverageLabels } from './coverage.js';
import * as THREE from 'three';
import { makeLabel } from './labels.js';
import { queryBelief } from './belief.js';
import { disposeMeshes } from './materials.js';

const LENS_DEPTH = -0.8, VERTICAL_REACH = 0.72;

// X-ray lens: inside a vertical ellipsoid the ground and soil are not drawn, so buried pipes show through.
// It also shows a depth ruler, target depth beacon, and the details of the pipe closest to its centre.
export function createLens(mats, scene, coverage = [], report = () => {}, onSelect = () => {}) {
  const uniforms = { uLens: { value: new THREE.Vector3(0, -100, 0) }, uLensR: { value: 0 } };
  const digFrame = { value: new THREE.Vector4() }, digSize = { value: new THREE.Vector3() };
  function attachMaterials(list = []) {
    for (const m of list) {
      m.onBeforeCompile = (sh) => {
        sh.uniforms.digFrame = digFrame;
        sh.uniforms.digSize = digSize;
        sh.uniforms.uLens = uniforms.uLens;
        sh.uniforms.uLensR = uniforms.uLensR;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vLensPos;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLensPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vLensPos;\nuniform vec3 uLens;\nuniform float uLensR;\nuniform vec4 digFrame; uniform vec3 digSize;')
          .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\nvec2 dp = vLensPos.xz - digFrame.xy; float along = dot(dp,digFrame.zw); if (digSize.x > 0.0 && along >= 0.0 && along <= digSize.x && abs(dot(dp,vec2(-digFrame.w,digFrame.z))) <= digSize.y && vLensPos.y >= -digSize.z) discard;\nvec3 ld = vLensPos - uLens; ld.y *= ${VERTICAL_REACH}; if (uLensR > 0.0 && length(ld) < uLensR) discard;`);
      };
      m.customProgramCacheKey = () => 'lens';
      m.needsUpdate = true;
    }
  }
  attachMaterials(mats);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.95, 1.0, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x7ee6ff, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthTest: false }),
  );
  ring.renderOrder = 9;
  const gauge = new THREE.Group();                 // depth ruler: a pole with a tick and a label every 0.5 m
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 3.2, 8), new THREE.MeshBasicMaterial({ color: 0xe6eff2 }));
  pole.position.y = -1.6;
  gauge.add(pole);
  const tickGeom = new THREE.BoxGeometry(0.3, 0.02, 0.02);
  const tickMat = new THREE.MeshBasicMaterial({ color: 0xe6eff2 });
  for (const d of [0.5, 1, 1.5, 2, 2.5, 3]) {
    const t = new THREE.Mesh(tickGeom, tickMat);
    t.position.y = -d;
    const l = makeLabel(0.5, 0.13);
    l.set(`${d.toFixed(1)} m`);
    l.sprite.position.set(0.45, -d, 0);
    gauge.add(t, l.sprite);
  }
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
  beacon.renderOrder = 9;
  beacon.visible = false;
  gauge.add(beacon);

  const info = makeLabel(2.1, 0.88);
  ring.visible = gauge.visible = info.sprite.visible = false;
  scene.add(ring, gauge, info.sprite);

  let lines = [], previous = '', selectedId = null;
  function publish(rows) {
    const text = rows.join(' · ');
    if (text !== previous) { report(text); previous = text; }
  }
  function select(id) {
    if (id !== selectedId) { selectedId = id; onSelect(id); }
  }
  const nearest = (p, c) => {                      // pipe whose best-estimate path passes closest to the lens centre
    let best = null;
    for (const l of lines) {
      const q = queryBelief(l, p.x);
      if (!q) continue;
      const d = Math.hypot(q.z.estimated - p.z, q.y.estimated - c.y);
      if (d < lens.radius && (!best || d < best.d)) best = { d, l, q };
    }
    return best;
  };
  const lens = {
    radius: 1.8,
    excavate(f, progress) {
      digFrame.value.set(f.ax,f.az,f.ux,f.uz);
      digSize.value.set(f.L*progress,f.half,f.depth);
    },
    setLines(ls) { lines = ls; },
    setCoverage(next) { coverage = next; },
    attachMaterials,
    show(p) {                                       // p = point on the ground; the lens sits just below it
      uniforms.uLens.value.set(p.x, LENS_DEPTH, p.z);
      uniforms.uLensR.value = lens.radius;
      const gradeOffset = (0.01 - LENS_DEPTH) * VERTICAL_REACH;
      const surfaceRadius = Math.sqrt(Math.max(0.04, lens.radius * lens.radius - gradeOffset * gradeOffset));
      ring.position.set(p.x, 0.055, p.z);
      ring.scale.setScalar(surfaceRadius);
      gauge.position.set(p.x, 0, p.z);
      // Offset the label clearly above and behind the aperture so buried pipes & street labels stay legible.
      info.sprite.position.set(p.x, 2.7, p.z - Math.max(1.2, lens.radius * 0.85));
      const n = nearest(p, uniforms.uLens.value);
      select(n ? n.l.id : null);
      const status = coverageAt(coverage, p);
      const rows = [coverageLabels[status]];
      if (n) {
        const { l, q } = n;
        const local = status !== 'none' && status !== 'outside';
        beacon.position.y = q.y.estimated;
        beacon.material.color.setHex(l.color);
        beacon.visible = true;
        rows.push(`${l.id} · synthetic grade ${l.quality}`);
        if (local) {
          rows.push(`Record z ${q.z.recorded.toFixed(2)} m`, l.record.depthAvailable
            ? `Recorded depth ${(-q.y.recorded).toFixed(2)} m` : 'Recorded depth unknown');
        } else rows.push('Model continuation only');
        rows.push(`Estimate z ${q.z.estimated.toFixed(2)} m`,
          local && l.record.depthAvailable ? `Est. depth ${(-q.y.estimated).toFixed(2)} m` : 'Model depth assumed',
          `SD lateral ${q.z.sd.toFixed(2)} m`, `SD vertical ${q.y.sd.toFixed(2)} m`);
      } else {
        beacon.visible = false;
        rows.push('No modeled pipe selected', 'Unmapped exposure unknown');
      }
      info.set(rows);
      publish(rows);
      ring.visible = gauge.visible = info.sprite.visible = true;
    },
    hide() {
      publish([]);
      select(null);
      uniforms.uLensR.value = 0;
      ring.visible = gauge.visible = info.sprite.visible = beacon.visible = false;
    },
    getReadoutWorldPos() {
      return info.sprite.visible ? info.sprite.position : null;
    },
    dispose() {
      disposeMeshes(gauge);
      ring.removeFromParent(); ring.geometry.dispose(); ring.material.dispose();
      info.sprite.removeFromParent(); info.sprite.material.map?.dispose(); info.sprite.material.dispose();
    },
  };
  return lens;
}

// Desktop version: the lens follows the mouse while the "X-ray lens" box is ticked.
export function wireLens({ lens, camera, dom }) {
  const $ = (id) => document.getElementById(id);
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const m = new THREE.Vector2(), p = new THREE.Vector3();
  let seen = false;
  $('lensr').oninput = (e) => {
    lens.radius = +e.target.value;
    const out = $('lensrVal');
    if (out) out.textContent = `${lens.radius.toFixed(1)} m`;
  };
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
