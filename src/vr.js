import * as THREE from 'three';
import { makeLabel } from './labels.js';

// Controllers: trigger places points, grip holds the X-ray lens, A/X cycles the mode,
// B/Y runs the test-hole suggestion, thumbstick press teleports to where the ray hits the ground.
export function setupVR({ renderer, scene, planner, lens }) {
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const ray = new THREE.Ray(), origin = new THREE.Vector3(), dir = new THREE.Vector3(), hit = new THREE.Vector3();
  const aim = (c) => {                             // where the controller points on the ground (or null)
    c.updateMatrixWorld(true);
    origin.setFromMatrixPosition(c.matrixWorld);
    dir.set(0, 0, -1).transformDirection(c.matrixWorld);
    ray.set(origin, dir);
    return ray.intersectPlane(ground, hit) ? { x: hit.x, z: hit.z } : null;
  };
  const modes = [null, 'trench', 'hole'], squeeze = new Set();
  const modeColor = { trench: 0x3ea6ff, hole: 0xffd400 };

  const status = makeLabel(0.3, 0.17);             // small panel on the first controller (the side panel is invisible in VR)
  status.sprite.position.set(0, 0.12, -0.05);
  let tick = 0;

  const controllers = [0, 1].map((i) => {
    const c = renderer.xr.getController(i);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.14), new THREE.MeshStandardMaterial({ color: 0x333333 }));
    body.position.z = 0.05;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
      new THREE.LineBasicMaterial({ color: 0xffffff }));
    const reticle = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.17, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
    reticle.renderOrder = 9; reticle.visible = false;
    c.add(body, line);
    scene.add(reticle);
    c.userData = { line, reticle };
    c.addEventListener('connected', (e) => { c.userData.gp = e.data.gamepad; });
    c.addEventListener('selectstart', () => { const p = aim(c); if (p) planner.place(p); });
    c.addEventListener('squeezestart', () => squeeze.add(c));
    c.addEventListener('squeezeend', () => squeeze.delete(c));
    scene.add(c);
    return c;
  });
  controllers[0].add(status.sprite);

  let base = null;                                  // teleport: shift the VR reference space
  renderer.xr.addEventListener?.('sessionstart', () => { base = renderer.xr.getReferenceSpace(); });
  renderer.xr.addEventListener?.('sessionend', () => { base = null; });
  const teleport = (p) => {
    if (!base) return;
    try { renderer.xr.setReferenceSpace(base.getOffsetReferenceSpace(new XRRigidTransform({ x: -p.x, y: 0, z: -p.z, w: 1 }))); }
    catch (e) { console.warn('teleport failed', e); }
  };

  function buttons(c) {                            // 3 = thumbstick press, 4 = A/X, 5 = B/Y on Touch-style controllers
    const b = c.userData.gp?.buttons;
    if (!b) return;
    const prev = (c.userData.prev ??= []);
    for (const i of [3, 4, 5]) {
      const now = !!b[i]?.pressed;
      if (now && !prev[i]) {
        if (i === 3) { const p = aim(c); if (p) teleport(p); }
        else if (i === 4) { planner.setMode(modes[(modes.indexOf(planner.state.mode) + 1) % modes.length]); window.dispatchEvent(new Event('modechange')); }
        else document.getElementById('suggest').click();
      }
      prev[i] = now;
    }
  }
  const line = (id) => (document.getElementById(id)?.innerText || '').split('\n')[0].slice(0, 30);
  return {
    update() {
      for (const c of controllers) {
        buttons(c);
        const p = aim(c), { line: l, reticle } = c.userData;   // shorten the ray to the ground and mark the spot
        reticle.visible = !!p;
        l.scale.z = p ? origin.distanceTo(hit) : 4;
        l.material.color.set(p ? 0xffffff : 0x888888);
        if (p) { reticle.position.set(p.x, 0.08, p.z); reticle.material.color.set(modeColor[planner.state.mode] ?? 0xffffff); }
      }
      const holder = [...squeeze][0], p = holder ? aim(holder) : null;
      if (p) lens.show(p); else lens.hide();
      if (tick++ % 15 === 0) {                       // refresh the small panel a few times per second
        const m = { trench: 'PLAN: trigger twice', hole: 'TEST HOLE: trigger' }[planner.state.mode] || 'A mode  B suggest';
        status.set([m, line('risk'), line('holes'), line('voi')]);
      }
    },
  };
}