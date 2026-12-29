import { createSurfaceLibrary } from './materials.js';
import { createSectionView } from './sectionview.js';
import { wireExcavation } from './excavationview.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { trenchFrame } from './geometry.js';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { buildStreet } from './street.js';
import { buildUtilityMeshes } from './uncertainty.js';
import { wireUI, formatUtilityCard } from './ui.js';
import { createTrenchPlanner } from './trench.js';
import { wireTrenchUI } from './trenchui.js';
import { createTestHoles } from './testholes.js';
import { wireVoI } from './voiview.js';
import { createLens, wireLens } from './lens.js';
import { createMeasurementView, formatMeasurementSummary } from './measurementview.js';
import { setupVR } from './vr.js';
import { onStreet } from './scenario.js';
import { buildDefaultScenario, loadScenarioFromStorage } from './scenarioschema.js';
import { wireScenarioManager } from './scenariomanager.js';
import {
  MAX_POLAR_ANGLE,
  MIN_CAMERA_DISTANCE,
  MAX_CAMERA_DISTANCE,
  constrainCameraAndTarget,
  describeViewState,
} from './camera.js';

const params = new URLSearchParams(location.search);
const hasSeedParam = params.has('seed');
const defaultSeed = Math.max(0, Math.floor(Number(params.get('seed') || 1))) || 1;
const storedScenario = !hasSeedParam ? loadScenarioFromStorage(globalThis.localStorage) : null;
const scenarioState = storedScenario ?? buildDefaultScenario(defaultSeed);
scenarioState.defaultSeed = defaultSeed;

const data = {
  lines: [...scenarioState.lines],
  coverage: [...scenarioState.coverage],
};
scenarioState.lines = data.lines;
scenarioState.coverage = data.coverage;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.localClippingEnabled = true;
renderer.xr.enabled = true;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const glCtx = renderer.getContext();
const dbgExt = glCtx?.getExtension?.('WEBGL_debug_renderer_info');
const glRendererStr = String(
  (dbgExt ? glCtx.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) : '') || glCtx?.getParameter?.(glCtx.RENDERER) || ''
);
const isSoftwareRenderer = /swiftshader|llvmpipe|softpipe/i.test(glRendererStr);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xd5dfea);
scene.fog = new THREE.Fog(0xd5dfea, 54, 155);
scene.add(new THREE.HemisphereLight(0xe4f1ff, 0x73695d, 1.18));
const sun = new THREE.DirectionalLight(0xfff1dc, 1.92);
sun.position.set(16, 26, 14);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 2;
sun.shadow.camera.far = 75;
sun.shadow.camera.left = -30;
sun.shadow.camera.right = 30;
sun.shadow.camera.top = 18;
sun.shadow.camera.bottom = -18;
sun.shadow.bias = -0.0006;
scene.add(sun);
const fill = new THREE.DirectionalLight(0xcfe0f5, 0.45); fill.position.set(-16, 10, -14); scene.add(fill);

const library = createSurfaceLibrary();
const sharedClip = new THREE.Plane(new THREE.Vector3(0, 0, -1), 8);
const streetHolder = new THREE.Group();
let street = buildStreet(data.coverage, data.lines, library, sharedClip);
streetHolder.add(street.group);
const utils = buildUtilityMeshes(data.lines, library);
scene.add(streetHolder, utils.group);

const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.05, 200);
camera.position.set(0, 9.5, 10.2);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, -1, 0);
controls.maxPolarAngle = MAX_POLAR_ANGLE;
controls.minDistance = MIN_CAMERA_DISTANCE;
controls.maxDistance = MAX_CAMERA_DISTANCE;

let clickedSelected = null, clickedHole = null, lensSelected = null, sectionSelected = null, lensText = '', lastLegendId, lastBelief = -1;
const activeId = () => sectionSelected ?? lensSelected ?? clickedSelected;
const inspection = document.getElementById('inspection');
let ui;
function renderInspection() {
  const id = activeId() ?? (!measurement?.tool ? measurement?.selection?.selA : null);
  utils.highlight(id);
  holes?.highlight(id ? null : clickedHole);
  const beliefRev = planner?.revision?.belief ?? 0;
  if (id !== lastLegendId || beliefRev !== lastBelief) {
    lastLegendId = id; lastBelief = beliefRev;
    ui?.renderLegend(id);
  }
  if (lensText) { inspection.textContent = lensText; return; }
  const line = id ? data.lines.find(l => l.id === id) : null;
  if (line) {
    const card = formatUtilityCard(line);
    inspection.textContent = `${card.title}\n${card.rows.join('\n')}`;
    if (clickedSelected === id && !sectionSelected && !lensSelected) {
      const clearBtn = document.createElement('button');
      clearBtn.textContent = 'Clear selection';
      clearBtn.onclick = () => selectUtility(null);
      inspection.append('\n', clearBtn);
    }
    return;
  }
  const holeCard = clickedHole !== null ? holes?.describeHole(clickedHole) : null;
  if (holeCard) {
    inspection.textContent = `${holeCard.title}\n${holeCard.rows.join('\n')}`;
    const clearBtn = document.createElement('button');
    clearBtn.textContent = 'Clear selection';
    clearBtn.onclick = () => selectHole(null);
    inspection.append('\n', clearBtn);
    return;
  }
  inspection.textContent = '';
}
function selectUtility(id, hitPoint = null) {
  if (measurement?.tool && !pathPickCb && !planner.state.mode) {
    if (id && measurement.tool !== 'point-point') {
      measurement.pickUtility(id, hitPoint ?? { x: 0, y: 0, z: 0 });
      return;
    }
  }
  clickedSelected = id;
  if (id) clickedHole = null;
  renderInspection();
}
function selectHole(idx) {
  clickedHole = idx;
  if (idx !== null) clickedSelected = null;
  renderInspection();
}
ui = wireUI({ debug: params.get('debug') === '1', overlay: street.overlay, clip: street.clip, setOpacity: street.setOpacity, syncCutaway: street.syncCutaway, shells: utils.shells, truths: utils.truths, lines: data.lines, onSelect: selectUtility });
const planner = createTrenchPlanner({ scene, camera, dom: renderer.domElement, seed: scenarioState.seed, lines: data.lines });
wireTrenchUI(planner, data.coverage);
const holes = createTestHoles({ scene, lines: data.lines, planner, utils });
const guidance = wireVoI({ scene, planner, holes, lines: data.lines });

const lens = createLens([...street.mats, ...street.extras], scene, data.coverage, text => {
  lensText = text;
  renderInspection();
}, id => { lensSelected = id; renderInspection(); });
lens.setLines(data.lines);
const execution = wireExcavation({ scene, planner, lines: data.lines, coverage: data.coverage,
  holes, truths: utils.truths, lens, library, clip: street.clip });

const measureReadout = document.getElementById('measureReadout');
const measureBtns = {
  'pipe-pipe': document.getElementById('mPipePipe'),
  'point-point': document.getElementById('mPointPoint'),
  'pipe-trench': document.getElementById('mPipeTrench'),
  'pipe-depth': document.getElementById('mPipeDepth'),
};
const mThreshInput = document.getElementById('mThreshold');
const mClearBtn = document.getElementById('mClear');
function renderMeasureReadout(res) {
  for (const [k, btn] of Object.entries(measureBtns)) {
    btn?.classList.toggle('primary', measurement?.tool === k);
  }
  if (!measureReadout) return;
  const summary = formatMeasurementSummary(res);
  if (!summary) {
    measureReadout.textContent = measurement?.tool
      ? `Active: ${measurement.tool} · Click ${measurement.tool === 'point-point' ? 'two 3D points on road/pipes' : measurement.tool === 'pipe-pipe' ? 'two utilities' : 'a utility'} in scene or legend.`
      : '';
    return;
  }
  measureReadout.innerHTML = '';
  const strong = document.createElement('strong');
  strong.textContent = summary.title;
  measureReadout.append(strong, summary.rows.join('\n'));
}
const measurement = createMeasurementView({
  scene,
  lines: data.lines,
  coverage: data.coverage,
  planner,
  execution,
  onUpdate: renderMeasureReadout,
});
for (const [toolName, btn] of Object.entries(measureBtns)) {
  if (btn) {
    btn.onclick = () => {
      if (planner.state.mode) {
        planner.setMode(null);
        window.dispatchEvent(new Event('modechange'));
      }
      measurement.setTool(toolName);
      renderMeasureReadout(measurement.result);
    };
  }
}
if (mThreshInput) {
  mThreshInput.oninput = () => measurement.setThreshold(Number(mThreshInput.value));
}
if (mClearBtn) {
  mClearBtn.onclick = () => {
    measurement.clear();
    measurement.setTool(null);
    renderMeasureReadout(null);
  };
}
window.addEventListener('modechange', () => {
  if (planner.state.mode && measurement.tool) {
    measurement.setTool(null);
    renderMeasureReadout(measurement.result);
  }
});

let qualityTier = isSoftwareRenderer ? 'low' : 'high';
function setQuality(tier) {
  qualityTier = tier;
  const qEl = document.getElementById('gfxQuality');
  if (qEl && qEl.value !== tier) qEl.value = tier;
  library.setQuality(tier);
  street.setQuality(tier);
  const res = tier === 'high' ? 2048 : tier === 'balanced' ? 1024 : 512;
  const shadowsOn = tier !== 'low';
  renderer.shadowMap.enabled = shadowsOn;
  sun.castShadow = shadowsOn;
  if (sun.shadow.mapSize.x !== res) {
    sun.shadow.mapSize.set(res, res);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  renderer.setPixelRatio(tier === 'high' ? Math.min(devicePixelRatio, 2) : tier === 'balanced' ? Math.min(devicePixelRatio, 1.5) : 1);
  renderer.shadowMap.needsUpdate = shadowsOn;
}
const gfxEl = document.getElementById('gfxQuality');
if (gfxEl) gfxEl.onchange = () => setQuality(gfxEl.value);
setQuality(qualityTier);

const xray = document.getElementById('xray');
if (xray) xray.onchange = (e) => {
  const val = e.target.checked ? 0.25 : 1;
  street.setSee(e.target.checked);
  const opacity = document.getElementById('opacity');
  if (opacity) opacity.value = String(val);
  const out = document.getElementById('opacityVal');
  if (out) out.textContent = val.toFixed(2);
};
const desktopLens = wireLens({ lens, camera, dom: renderer.domElement });
const section = createSectionView({ scene, planner, lines: data.lines, shells: utils.shells, coverage: data.coverage, execution, measurement,
  onSelect: id => { sectionSelected = id; renderInspection(); } });

let activePreset = 'street';
let lastViewKey = '';
const viewStateEl = document.getElementById('viewState');
const hudEl = document.getElementById('hud');
const presetButtons = {
  street: document.getElementById('viewStreet'),
  side: document.getElementById('viewSide'),
  xray: document.getElementById('viewXray'),
  section: document.getElementById('viewSection'),
};
function syncViewIndicator(belowGround) {
  const opVal = Number(document.getElementById('opacity')?.value ?? 1);
  const info = describeViewState({
    belowGround,
    preset: activePreset,
    clip: sharedClip.constant,
    opacity: opVal,
    sectionOpen: section.visible,
  });
  const key = `${info.mode}|${info.label}`;
  if (key === lastViewKey) return;
  lastViewKey = key;
  if (viewStateEl) {
    viewStateEl.textContent = info.label;
    viewStateEl.classList.toggle('underground', info.mode === 'underground');
  }
  for (const [k, btn] of Object.entries(presetButtons)) {
    btn?.classList.toggle('primary', info.mode === k);
  }
}
function setGroundControls(clipVal, opacityVal) {
  street.clip.constant = clipVal;
  const clipInput = document.getElementById('clip');
  if (clipInput) clipInput.value = String(clipVal);
  const clipOut = document.getElementById('clipVal');
  if (clipOut) clipOut.textContent = `${clipVal.toFixed(1)} m`;
  street.setOpacity(opacityVal);
  const opInput = document.getElementById('opacity');
  if (opInput) opInput.value = String(opacityVal);
  const opOut = document.getElementById('opacityVal');
  if (opOut) opOut.textContent = opacityVal.toFixed(2);
  if (xray) xray.checked = opacityVal < 1;
  street.syncCutaway();
}
function applyPreset(mode) {
  if (mode === 'section' && !planner.risk) return;
  activePreset = mode;
  if (mode !== 'section' && section.visible) section.open(false);
  if (mode === 'street') {
    setGroundControls(8, 1);
    camera.position.set(0, 9.5, 10.2);
    controls.target.set(0, -1, 0);
  } else if (mode === 'side') {
    setGroundControls(-4.2, 1);
    camera.position.set(3.2, 2.4, 9.8);
    controls.target.set(0, -1.0, -1.0);
  } else if (mode === 'xray') {
    setGroundControls(8, 0.25);
    camera.position.set(2.5, 8.2, 8.8);
    controls.target.set(0, -1.0, 0);
  } else if (mode === 'section') {
    setGroundControls(8, 1);
    const f = trenchFrame(execution.run.snapshot?.trench ?? planner.state);
    if (f) {
      const mx = f.ax + f.ux * f.L * 0.5, mz = f.az + f.uz * f.L * 0.5;
      camera.position.set(mx + f.ux * 5.5 + f.nx * 3.5, 6.2, mz + f.uz * 5.5 + f.nz * 3.5);
      controls.target.set(mx, -1.2, mz);
    }
    section.open(true);
  }
  controls.maxPolarAngle = MAX_POLAR_ANGLE;
  controls.update();
  const { belowGround } = constrainCameraAndTarget(camera.position, controls.target, street.buildings, false);
  street.setBelowGround(belowGround);
  lastViewKey = '';
  syncViewIndicator(belowGround);
}
if (presetButtons.street) presetButtons.street.onclick = () => applyPreset('street');
if (presetButtons.side) presetButtons.side.onclick = () => applyPreset('side');
if (presetButtons.xray) presetButtons.xray.onclick = () => applyPreset('xray');
if (presetButtons.section) presetButtons.section.onclick = () => applyPreset('section');
const viewResetBtn = document.getElementById('viewReset');
if (viewResetBtn) viewResetBtn.onclick = () => applyPreset('street');

// Interactive path picker support for custom utility creation/editing.
let pathPickCb = null;
const pathPickGroup = new THREE.Group();
scene.add(pathPickGroup);
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function clearPathPickVisuals() {
  pathPickGroup.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  pathPickGroup.clear();
}
function addPathPickMarker(pt) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0x1c5f82 }),
  );
  m.position.set(pt.x, 0.16, pt.z);
  pathPickGroup.add(m);
}

let scenarioMgr;
function applyScenario(nextScenario) {
  if (execution.run.phase !== 'PLANNING') return;
  data.lines.splice(0, data.lines.length, ...nextScenario.lines);
  data.coverage.splice(0, data.coverage.length, ...nextScenario.coverage);
  scenarioState.name = nextScenario.name;
  scenarioState.seed = nextScenario.seed;
  scenarioState.isCustom = !!nextScenario.isCustom;

  const coverageVisible = document.getElementById('coverage')?.checked ?? true;
  const opacityVal = Number(document.getElementById('opacity')?.value ?? 1);
  street.dispose();
  street = buildStreet(data.coverage, data.lines, library, sharedClip);
  streetHolder.add(street.group);
  street.overlay.visible = coverageVisible;
  street.setOpacity(opacityVal);
  street.setBelowGround(!renderer.xr.isPresenting && camera.position.y < 0);
  street.setQuality(qualityTier);
  renderer.shadowMap.needsUpdate = qualityTier !== 'low';
  lens.attachMaterials([...street.mats, ...street.extras]);
  lens.setCoverage(data.coverage);
  lens.setLines(data.lines);
  ui.setRefs({ overlay: street.overlay, clip: street.clip, setOpacity: street.setOpacity, syncCutaway: street.syncCutaway });

  utils.setLines(data.lines);
  clickedSelected = null;
  clickedHole = null;
  lensSelected = null;
  sectionSelected = null;
  lensText = '';
  lastLegendId = undefined;
  holes.reset();
  planner.reset(nextScenario.seed);
  measurement.clear();
  section.open(false);
  section.syncUtilities();
  ui.renderLegend(null);
  renderInspection();
}

scenarioMgr = wireScenarioManager({
  state: scenarioState,
  isLocked: () => execution.run.phase !== 'PLANNING',
  onApplyScenario: applyScenario,
  onStartPickPath: (cb) => {
    clearPathPickVisuals();
    pathPickCb = cb;
    if (planner.state.mode) {
      planner.setMode(null);
      window.dispatchEvent(new Event('modechange'));
    }
  },
  onStopPickPath: () => {
    pathPickCb = null;
    clearPathPickVisuals();
  },
});

const resetBtn = document.getElementById('reset');
if (resetBtn) {
  resetBtn.onclick = () => {
    if (execution.run.phase === 'COMPLETED') {
      execution.replay();
      clickedSelected = null; clickedHole = null; lensSelected = null; sectionSelected = null; lensText = '';
      lastLegendId = undefined;
      measurement.clear();
      section.open(false);
      renderInspection();
      scenarioMgr.render();
    } else if (execution.run.phase === 'PLANNING') {
      clickedSelected = null; clickedHole = null; lensSelected = null; sectionSelected = null; lensText = '';
      lastLegendId = undefined;
      holes.reset();
      planner.reset();
      measurement.clear();
      section.open(false);
      renderInspection();
    }
  };
}

planner.onChange(() => {
  if (presetButtons.section) presetButtons.section.disabled = !planner.risk;
  renderInspection();
  scenarioMgr?.render();
});

// Desktop click-to-select a utility pipe or its floating label when not placing trench/hole/path points.
const pickRay = new THREE.Raycaster(), pickMouse = new THREE.Vector2(), pickHit = new THREE.Vector3();
let pickDown = null;
renderer.domElement.addEventListener('pointerdown', e => { pickDown = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('pointerup', e => {
  const start = pickDown;
  pickDown = null;
  if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) return;
  const r = renderer.domElement.getBoundingClientRect();
  pickMouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  pickRay.setFromCamera(pickMouse, camera);
  if (pathPickCb) {
    if (pickRay.ray.intersectPlane(groundPlane, pickHit)) {
      const pt = { x: pickHit.x, z: pickHit.z };
      if (onStreet(pt)) {
        addPathPickMarker(pt);
        pathPickCb(pt);
      }
    }
    return;
  }
  if (measurement.tool && !planner.state.mode) {
    if (measurement.tool === 'point-point') {
      const pipeHit = pickRay.intersectObjects(utils.cores, false)[0];
      if (pipeHit) {
        measurement.pickPoint({ x: pipeHit.point.x, y: pipeHit.point.y, z: pipeHit.point.z });
        return;
      }
      if (pickRay.ray.intersectPlane(groundPlane, pickHit)) {
        measurement.pickPoint({ x: pickHit.x, y: pickHit.y, z: pickHit.z });
      }
      return;
    }
    const utilHit = pickRay.intersectObjects(utils.pickTargets, false)[0];
    if (utilHit?.object?.userData?.utilityId) {
      measurement.pickUtility(utilHit.object.userData.utilityId, utilHit.point);
      return;
    }
  }
  if (planner.state.mode) return;
  const hit = pickRay.intersectObjects(utils.pickTargets, false)[0];
  if (hit?.object?.userData?.utilityId) {
    const hitId = hit.object.userData.utilityId;
    selectUtility(hitId === clickedSelected ? null : hitId, hit.point);
    return;
  }
  const holeHit = pickRay.intersectObjects(holes.pickTargets, false)[0];
  if (holeHit && holeHit.object.userData.holeIndex !== undefined) {
    const idx = holeHit.object.userData.holeIndex;
    selectHole(idx === clickedHole ? null : idx);
    return;
  }
  selectUtility(null);
  selectHole(null);
});

const vrScenarios = {
  currentName: () => scenarioState.name,
  list: () => [
    { key: 'default', label: 'Default (seed 1)' },
    { key: 'seed2', label: 'City Block (seed 2)' },
    { key: 'seed5', label: 'Dense Mix (seed 5)' },
    { key: 'example', label: 'Example Crossing' },
  ],
  load: (key) => {
    if (key === 'default') scenarioMgr.loadDefault();
    else if (key === 'example') scenarioMgr.loadExample();
    else if (key === 'seed2') scenarioMgr.loadSeed(2);
    else if (key === 'seed5') scenarioMgr.loadSeed(5);
  },
};

const vr = setupVR({ renderer, scene, planner, lens, execution, guidance, holes, section, coverage: data.coverage,
  utils, measurement, street, scenarios: vrScenarios, setQuality, getQuality: () => qualityTier, onSelectUtility: selectUtility, inspect: () => {
    const line = clickedSelected ? data.lines.find(l => l.id === clickedSelected) : null;
    return line ? formatUtilityCard(line) : null;
  } });

addEventListener('pagehide', event => { if (!event.persisted) { clearPathPickVisuals(); measurement.dispose(); vr.dispose(); section.dispose(); execution.dispose(); lens.dispose(); holes.dispose(); utils.dispose(); street.dispose(); library.dispose(); } });
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight);
});
renderer.setAnimationLoop(time => {
  execution.update(time);
  measurement.checkRevisionSync();
  section.update();
  if (presetButtons.section) presetButtons.section.disabled = document.getElementById('sectiontoggle')?.disabled ?? !planner.risk;
  if (resetBtn) resetBtn.disabled = execution.run.phase === 'COMMITTED' || execution.run.phase === 'EXCAVATING';
  const presenting = renderer.xr.isPresenting;
  controls.enabled = !presenting;
  if (!presenting) {
    controls.update();
    const { belowGround } = constrainCameraAndTarget(camera.position, controls.target, street.buildings, false);
    street.setBelowGround(belowGround);
    syncViewIndicator(belowGround);
    const sidebarWidth = hudEl && !hudEl.classList.contains('collapsed') ? hudEl.getBoundingClientRect().right + 4 : 0;
    utils.updateLabels(camera, street.buildings, { sidebarWidth, viewportWidth: innerWidth, viewportHeight: innerHeight });
    desktopLens.update();
  } else {
    utils.updateLabels(renderer.xr.getCamera(), street.buildings);
    vr.update();
  }
  renderer.render(scene, camera);
});
