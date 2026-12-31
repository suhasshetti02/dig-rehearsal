import * as THREE from 'three';
import { createVRMenu, createVRPanel } from './vrpanel.js';
import { onStreet } from './scenario.js';
import { createVRAudio } from './vraudio.js';
import { formatMeasurementSummary } from './measurementview.js';
import { formatRiskPct } from './format.js';

function createErgonomicController(modeMat) {
  const model = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x222931, roughness: 0.48, metalness: 0.25 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0x384452, roughness: 0.35, metalness: 0.55 });
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.021, 0.125, 14), bodyMat);
  grip.rotation.x = 0.38;
  grip.position.set(0, -0.025, 0.035);
  const head = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.008, 10, 20), accentMat);
  head.rotation.x = Math.PI / 2 - 0.18;
  head.position.set(0, 0.012, -0.022);
  const triggerBtn = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.022, 0.02), accentMat);
  triggerBtn.position.set(0, -0.012, -0.012);
  const statusRing = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.012, 16), modeMat);
  statusRing.position.set(0, 0.014, -0.022);
  model.add(grip, head, triggerBtn, statusRing);
  return model;
}

function createHandheldScanner() {
  const scanner = new THREE.Group();
  scanner.name = 'handheldSubsurfaceScanner';
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x26313c, roughness: 0.36, metalness: 0.42 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xe66524, roughness: 0.44, metalness: 0.14 });
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x161b20, roughness: 0.88, metalness: 0.06 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xdbe3eb, roughness: 0.16, metalness: 0.88 });
  const screenMat = new THREE.MeshBasicMaterial({ color: 0x124b59 });
  const ledMat = new THREE.MeshStandardMaterial({ color: 0x2ad1c9, emissive: 0x2ad1c9, emissiveIntensity: 0.35, roughness: 0.22 });
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.11, 10), gripMat);
  handle.position.set(0, -0.048, 0.032);
  handle.rotation.x = 0.30;
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.046, 0.145), bodyMat);
  housing.position.set(0, 0.015, -0.048);
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.106, 0.014, 0.151), trimMat);
  bumper.position.set(0, 0.008, -0.048);
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.018, 16).rotateX(Math.PI / 2), chromeMat);
  dish.position.set(0, 0.015, -0.122);
  const lensCore = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.030, 0.020, 14).rotateX(Math.PI / 2), ledMat);
  lensCore.position.set(0, 0.015, -0.124);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.072, 0.038), screenMat);
  screen.position.set(0, 0.040, -0.032);
  screen.rotation.x = -Math.PI / 2 + 0.36;
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 8), ledMat);
  led.position.set(0.038, 0.041, -0.082);
  scanner.add(handle, housing, bumper, dish, lensCore, screen, led);
  scanner.position.set(0, 0.03, -0.02);
  return { group: scanner, screenMat, ledMat };
}

function createWristHUD(maxAnisotropy = 8) {
  const DPR = 2;
  const cv = typeof document !== 'undefined' && typeof document.createElement === 'function' ? document.createElement('canvas') : null;
  const ctx = cv?.getContext?.('2d') ?? null;
  if (cv) { cv.width = 256 * DPR; cv.height = 128 * DPR; }
  const tex = ctx ? new THREE.CanvasTexture(cv) : null;
  if (tex) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  }
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.18, 0.09),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 1, depthTest: false, depthWrite: false, toneMapped: false })
  );
  mesh.position.set(0.02, 0.075, 0.03);
  mesh.rotation.set(-0.65, 0.15, 0);
  mesh.renderOrder = 95;
  let lastKey = '';
  function update({ modeLabel, holesLeft, riskPct, elevLabel, measTxt }) {
    if (!ctx || !tex) return;
    const key = [modeLabel, holesLeft, riskPct, elevLabel, measTxt].join('|');
    if (key === lastKey) return;
    lastKey = key;
    ctx.setTransform?.(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = 'rgba(11, 24, 34, 0.98)';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#7ee6ff';
    ctx.lineWidth = 3;
    ctx.strokeRect?.(2, 2, 252, 124);
    ctx.fillStyle = '#7ee6ff';
    ctx.font = 'bold 20px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(modeLabel, 12, 28, 232);
    ctx.fillStyle = '#f2f7fa';
    ctx.font = '600 18px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`Holes: ${holesLeft}  ·  Risk: ${riskPct}`, 12, 58, 232);
    ctx.fillStyle = '#ffd470';
    ctx.fillText(measTxt || `Level: ${elevLabel}`, 12, 88, 232);
    ctx.fillStyle = '#a8c6d8';
    ctx.font = '14px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('Grip: X-ray · B/Y: VoI/Menu', 12, 114, 232);
    tex.needsUpdate = true;
  }
  function dispose() {
    tex?.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
  return { mesh, update, dispose };
}

// Controllers: trigger places points or selects measurements, grip holds the handheld X-ray lens,
// A/X cycles interaction mode, thumbstick press teleports, right thumbstick X performs comfortable 30 deg snap turn.
export function setupVR({
  renderer, scene, planner, lens, execution, guidance, holes, coverage, section, utils, inspect,
  onSelectUtility, measurement, street, scenarios, setQuality, getQuality,
}) {
  const removeListeners = [];
  function listen(object, event, handler) {
    object.addEventListener(event, handler);
    removeListeners.push(() => object.removeEventListener(event, handler));
  }
  const audio = createVRAudio();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const ray = new THREE.Ray(), origin = new THREE.Vector3(), dir = new THREE.Vector3(), hit = new THREE.Vector3();
  const aim = (c) => {
    c.updateMatrixWorld(true);
    origin.setFromMatrixPosition(c.matrixWorld);
    dir.set(0, 0, -1).transformDirection(c.matrixWorld);
    ray.set(origin, dir);
    return ray.intersectPlane(ground, hit) ? { x: hit.x, z: hit.z, point: hit.clone() } : null;
  };
  const modes = [null, 'trench', 'hole', 'measure'];
  const squeeze = new Set();
  const modeColor = { trench: 0x3ea6ff, hole: 0xffd400, measure: 0xff7a3e };

  const elevLevels = [
    { id: 'street', label: 'Grade (0 m)', y: 0 },
    { id: 'pit', label: 'Pit walk (-1.2 m)', y: -1.2 },
    { id: 'underground', label: 'Underground (-2.9 m)', y: -2.9 },
  ];
  let elevIdx = 0;
  let navPos = { x: 0, z: 0 };
  let navYaw = 0;
  let base = null;
  let adaptiveUndergroundY = -2.9;

  function applyReferenceTransform() {
    if (!base || typeof XRRigidTransform === 'undefined') return;
    try {
      const half = navYaw * 0.5;
      const cos = Math.cos(half), sin = Math.sin(half);
      const targetLevelY = elevLevels[elevIdx].id === 'underground' ? adaptiveUndergroundY : elevLevels[elevIdx].y;
      const ey = -targetLevelY;
      const rx = -navPos.x * Math.cos(navYaw) - navPos.z * Math.sin(navYaw);
      const rz = navPos.x * Math.sin(navYaw) - navPos.z * Math.cos(navYaw);
      const xform = new XRRigidTransform(
        { x: rx, y: ey, z: rz, w: 1 },
        { x: 0, y: sin, z: 0, w: cos }
      );
      renderer.xr.setReferenceSpace(base.getOffsetReferenceSpace(xform));
      street?.setBelowGround?.(elevLevels[elevIdx].id === 'underground');
      anchor = 2;
    } catch (e) { console.warn('XR transform failed', e); }
  }

  const input = id => document.getElementById(id);
  const settings = {
    value(id) { const el = input(id); return el.type === 'checkbox' ? el.checked : Number(el.value); },
    adjust(id, delta) {
      const el = input(id);
      const min = el.min === '' || el.min == null ? -Infinity : Number(el.min);
      const max = el.max === '' || el.max == null ? Infinity : Number(el.max);
      el.value = Math.max(min, Math.min(max, Number((Number(el.value) + delta).toFixed(2))));
      el.dispatchEvent(new Event('input'));
    },
    toggle(id) { const el = input(id); el.checked = !el.checked; el.dispatchEvent(new Event('change')); },
  };

  const vrState = {
    elevationLabel: () => elevLevels[elevIdx].label,
    cycleElevation() {
      elevIdx = (elevIdx + 1) % elevLevels.length;
      if (elevLevels[elevIdx].id === 'underground') {
        // Adaptive eye placement: sample current tracked eye height ONCE on mode transition
        // so both seated (~1.1 m) and standing (~1.65 m) users sit near -1.35 m inside the pipe corridor.
        const xrCam = renderer.xr.getCamera?.();
        const trackedY = xrCam?.position?.y;
        if (Number.isFinite(trackedY) && trackedY > 0.3 && trackedY < 2.4) {
          adaptiveUndergroundY = Math.max(-3.0, Math.min(-1.8, -1.35 - trackedY));
        } else {
          adaptiveUndergroundY = -2.9;
        }
      }
      applyReferenceTransform();
      audio.turn();
    },
    qualityLabel: () => getQuality?.() || 'high',
    cycleQuality() {
      const order = ['high', 'balanced', 'low'];
      const cur = getQuality?.() || 'high';
      setQuality?.(order[(order.indexOf(cur) + 1) % order.length]);
    },
  };

  const maxAniso = renderer.capabilities?.getMaxAnisotropy?.() ?? 8;
  const panel = createVRPanel(createVRMenu({
    planner, holes, guidance, execution, coverage, settings, section, inspect, onSelectUtility,
    measurement, vrState, scenarios, audio,
    onSetMode: () => audio.click(),
  }), { maxAnisotropy: maxAniso });
  scene.add(panel.mesh);

  const wrist = createWristHUD(maxAniso);
  const scanner = createHandheldScanner();
  const caster = new THREE.Raycaster();
  const intersections = [];
  function panelHit(c) {
    intersections.length = 0;
    caster.setFromXRController(c);
    caster.intersectObject(panel.mesh, false, intersections);
    return intersections[0];
  }

  let anchor = 2, tick = 0, hover, lastLensPipe = null;
  const eye = new THREE.Vector3(), forward = new THREE.Vector3(), side = new THREE.Vector3();
  function positionPanel() {
    const camera = renderer.xr.getCamera();
    camera.getWorldPosition(eye);
    camera.getWorldDirection(forward); forward.y = 0;
    if (forward.lengthSq() < 0.001) forward.set(0, 0, -1);
    forward.normalize(); side.set(-forward.z, 0, forward.x);
    panel.mesh.position.copy(eye).addScaledVector(forward, 1.55).addScaledVector(side, -0.58);
    panel.mesh.position.y -= 0.04;
    panel.mesh.lookAt(eye); panel.mesh.updateMatrixWorld();
  }

  const controllers = [0, 1].map((i) => {
    const c = renderer.xr.getController(i);
    const modeMat = new THREE.MeshStandardMaterial({ color: 0x7ee6ff, emissive: 0x7ee6ff, emissiveIntensity: 0.6, roughness: 0.3 });
    const body = createErgonomicController(modeMat);
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
      new THREE.LineBasicMaterial({ color: 0xffffff })
    );
    const reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.11, 0.17, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.9 })
    );
    reticle.renderOrder = 9; reticle.visible = false;
    c.add(body, line);
    if (i === 0) c.add(wrist.mesh);
    if (i === 1) c.add(scanner.group);
    scene.add(reticle);
    c.userData = { body, line, reticle, modeMat };

    listen(c, 'connected', (e) => { c.userData.active = true; c.userData.gp = e.data.gamepad; });
    listen(c, 'disconnected', () => {
      squeeze.delete(c); c.userData.active = false; c.userData.gp = null;
      c.userData.prev = []; c.userData.snapLock = false; reticle.visible = false;
    });

    listen(c, 'selectstart', () => {
      if (!renderer.xr.isPresenting || !c.userData.active) return;
      const target = panelHit(c);
      if (target) {
        audio.click(c);
        panel.select(panel.pick(target.uv));
        panel.render();
        return;
      }

      if (execution.reviewing) { audio.alert(c); return; }
      const point = aim(c);
      if (section?.visible) {
        if (point && onStreet(point)) { audio.click(c); section.pickStation(point); }
        return;
      }

      // Measurement mode handles utility picks or 3D point-to-point picks
      if (measurement?.tool) {
        caster.camera = renderer.xr.getCamera();
        caster.setFromXRController(c);
        const utilHits = utils?.pickTargets?.length ? caster.intersectObjects(utils.pickTargets, false) : [];
        if (measurement.tool === 'point-point') {
          const hit3D = utilHits[0]?.point ?? point?.point ?? null;
          if (hit3D) {
            measurement.pickPoint({ x: hit3D.x, y: hit3D.y, z: hit3D.z });
            audio.measure(c);
            panel.render();
          }
          return;
        }
        const utilId = utilHits[0]?.object?.userData?.utilityId ?? null;
        if (utilId) {
          const hp = utilHits[0].point;
          measurement.pickUtility(utilId, { x: hp.x, y: hp.y, z: hp.z });
          audio.measure(c);
          panel.render();
        }
        return;
      }

      if (!planner.state.mode && utils?.pickTargets?.length) {
        caster.camera = renderer.xr.getCamera();
        caster.setFromXRController(c);
        const hits = caster.intersectObjects(utils.pickTargets, false);
        const uid = hits[0]?.object?.userData?.utilityId ?? null;
        if (uid) audio.click(c);
        onSelectUtility?.(uid);
        panel.render();
        return;
      }

      if (point) {
        const beforeHoles = holes.remaining;
        planner.place(point);
        if (holes.remaining < beforeHoles) {
          const lastObs = holes.observations.at(-1);
          audio.holeResult((lastObs?.readings?.length ?? 0) > 0, c);
        } else {
          audio.place(c);
        }
      }
    });

    listen(c, 'squeezestart', () => { squeeze.add(c); audio.click(c); });
    listen(c, 'squeezeend', () => squeeze.delete(c));
    scene.add(c);
    return c;
  });

  listen(renderer.xr, 'sessionstart', () => {
    base = renderer.xr.getReferenceSpace();
    navPos = { x: 0, z: 0 };
    navYaw = 0;
    elevIdx = 0;
    anchor = 2;
    tick = 0;
  });

  listen(renderer.xr, 'sessionend', () => {
    base = null; panel.mesh.visible = false; squeeze.clear(); lens.hide();
    street?.setBelowGround?.(false);
    if (execution.reviewing) execution.cancel('Review cancelled — XR session ended.');
    for (const c of controllers) { c.userData.reticle.visible = false; c.userData.prev = []; c.userData.snapLock = false; }
  });

  const teleport = (p, c) => {
    if (!base || !onStreet(p)) return;
    navPos = { x: p.x, z: p.z };
    applyReferenceTransform();
    audio.place(c);
  };

  function cycleToolMode() {
    const cur = measurement?.tool ? 'measure' : planner.state.mode;
    const next = modes[(modes.indexOf(cur) + 1) % modes.length];
    if (next === 'measure' && measurement) {
      planner.setMode(null);
      if (!measurement.tool) measurement.setTool('pipe-pipe');
    } else {
      measurement?.setTool(null);
      planner.setMode(next);
    }
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('modechange'));
  }

  function buttons(c) { // 3 = thumbstick press, 4 = A/X, 5 = B/Y on Touch-style controllers
    const gp = c.userData.gp;
    const b = gp?.buttons;
    if (!b) return;
    const prev = (c.userData.prev ??= []);
    for (const i of [3, 4, 5]) {
      const now = !!b[i]?.pressed;
      if (now && !prev[i]) {
        if (i === 3) { const p = aim(c); if (p) teleport(p, c); }
        else if (i === 4 && !execution.reviewing) { audio.click(c); cycleToolMode(); }
        else if (i === 5) {
          audio.click(c);
          const cam = renderer.xr.getCamera();
          cam.getWorldPosition(eye);
          if (panel.mesh.position.distanceTo(eye) > 2.8) {
            positionPanel();
          } else if (!execution.reviewing && !planner.locked && planner.risk) {
            guidance.suggest();
          } else {
            positionPanel();
          }
        }
      }
      prev[i] = now;
    }
    // Comfortable 30 deg discrete snap-turning via thumbstick horizontal axis (axes[2] or axes[0])
    const ax = gp.axes?.[2] ?? gp.axes?.[0] ?? 0;
    if (Math.abs(ax) > 0.68 && !c.userData.snapLock) {
      c.userData.snapLock = true;
      navYaw += ax > 0 ? -Math.PI / 6 : Math.PI / 6;
      applyReferenceTransform();
      audio.turn();
    } else if (Math.abs(ax) < 0.35) {
      c.userData.snapLock = false;
    }
  }

  let prevPhase = execution.run.phase;
  return {
    audio,
    update() {
      if (anchor > 0) { positionPanel(); anchor--; }
      panel.mesh.visible = true;
      if (execution.run.phase === 'COMPLETED' && prevPhase !== 'COMPLETED') audio.complete();
      prevPhase = execution.run.phase;

      const curMode = measurement?.tool ? 'measure' : planner.state.mode;
      const ledHex = modeColor[curMode] ?? 0x7ee6ff;
      let nextHover;
      for (const c of controllers) {
        if (!c.userData.active) continue;
        c.userData.modeMat.color.setHex(ledHex);
        c.userData.modeMat.emissive.setHex(ledHex);
        buttons(c);
        const target = panelHit(c), p = aim(c), { line, reticle } = c.userData;
        let utilHit = null;
        if (!target && (!planner.state.mode || measurement?.tool) && utils?.pickTargets?.length) {
          caster.camera = renderer.xr.getCamera();
          caster.setFromXRController(c);
          utilHit = caster.intersectObjects(utils.pickTargets, false)[0] ?? null;
        }
        if (target) nextHover = panel.pick(target.uv) ?? nextHover;
        reticle.visible = !target && !utilHit && !!p && onStreet(p);
        line.scale.z = target ? target.distance : utilHit ? utilHit.distance : p ? origin.distanceTo(hit) : 4;
        line.material.color.set(target ? 0x65ffcd : utilHit ? 0x7ee6ff : reticle.visible ? ledHex : 0x888888);
        if (reticle.visible) {
          reticle.position.set(p.x, 0.08, p.z);
          reticle.material.color.setHex(modeColor[curMode] ?? 0xffffff);
        }
      }

      const holder = squeeze.values().next().value;
      const p = holder && !panelHit(holder) ? aim(holder) : null;
      if (p) {
        lens.show(p);
        scanner.ledMat.emissiveIntensity = 1.4;
        scanner.screenMat.color.setHex(0x2ad1c9);
        const curPipe = utils?.cores?.find?.(m => m.material.emissiveIntensity > 0.3)?.userData?.utilityId ?? null;
        if (curPipe && curPipe !== lastLensPipe) audio.haptic(holder, 0.25, 25);
        lastLensPipe = curPipe;
      } else {
        lens.hide();
        scanner.ledMat.emissiveIntensity = 0.25;
        scanner.screenMat.color.setHex(0x185c6b);
        lastLensPipe = null;
      }

      const measSummary = formatMeasurementSummary(measurement?.result);
      wrist.update({
        modeLabel: curMode ? `MODE: ${curMode.toUpperCase()}` : 'MODE: INSPECT',
        holesLeft: holes.remaining,
        riskPct: planner.risk ? formatRiskPct(planner.risk.overall, planner.risk.anyHits, planner.risk.samples) : 'n/a',
        elevLabel: elevLevels[elevIdx].label,
        measTxt: measSummary?.primary ?? '',
      });

      if (tick++ % 6 === 0 || nextHover !== hover) panel.render(nextHover);
      hover = nextHover;
    },
    dispose() {
      removeListeners.forEach(remove => remove());
      panel.dispose();
      wrist.dispose();
      scanner.group.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
      scanner.group.removeFromParent();
      audio.dispose();
      for (const c of controllers) {
        c.userData.body.traverse?.(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
        for (const obj of [c.userData.body, c.userData.line, c.userData.reticle]) {
          obj.removeFromParent();
          obj.geometry?.dispose?.();
          obj.material?.dispose?.();
        }
        c.removeFromParent();
      }
    },
  };
}
