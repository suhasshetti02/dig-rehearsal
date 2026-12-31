import { createSurfaceLibrary } from './materials.js';
import { createSectionView } from './sectionview.js';
import { wireExcavation } from './excavationview.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { trenchFrame } from './geometry.js';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { buildStreet, createDaylightEnvironment, loadDaylightHDR } from './street.js';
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
import { formatRiskPct, breakdownOutcomes } from './format.js';
import { queryBelief } from './belief.js';
import {
  MAX_POLAR_ANGLE,
  MIN_CAMERA_DISTANCE,
  MAX_CAMERA_DISTANCE,
  constrainCameraAndTarget,
  describeViewState,
} from './camera.js';

function showWebGLFallback(err) {
  const loading = document.getElementById('loading-overlay');
  if (loading) loading.remove();
  const hud = document.getElementById('hud');
  if (hud) hud.hidden = true;
  const strip = document.getElementById('status-strip');
  if (strip) strip.hidden = true;
  const fallback = document.getElementById('webgl-fallback');
  if (fallback) fallback.hidden = false;
  const detail = document.getElementById('webgl-error-detail');
  if (detail && err) detail.textContent = String(err.message || err);
}

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (err) {
  showWebGLFallback(err);
  throw err;
}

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

renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.localClippingEnabled = true;
renderer.xr.enabled = true;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.00;
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const ctxLostBanner = document.getElementById('context-lost-banner');
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  if (ctxLostBanner) ctxLostBanner.hidden = false;
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  if (ctxLostBanner) ctxLostBanner.hidden = true;
  renderer.shadowMap.needsUpdate = qualityTier !== 'low';
});

const glCtx = renderer.getContext();
const dbgExt = glCtx?.getExtension?.('WEBGL_debug_renderer_info');
const glRendererStr = String(
  (dbgExt ? glCtx.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) : '') || glCtx?.getParameter?.(glCtx.RENDERER) || ''
);
const isSoftwareRenderer = /swiftshader|llvmpipe|softpipe/i.test(glRendererStr);
const isIntegratedGPU = /intel|uhd|iris|radeon\(tm\)|vega|adreno|mali/i.test(glRendererStr);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xdbe8f4);
scene.fog = new THREE.Fog(0xdbe8f4, 52, 165);
let envRT = createDaylightEnvironment(renderer);
if (envRT?.texture) {
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.52;
}
loadDaylightHDR(renderer, (hdrRT) => {
  const prev = envRT;
  envRT = hdrRT;
  if (qualityTier !== 'low') {
    scene.environment = envRT.texture;
    scene.environmentIntensity = qualityTier === 'high' ? 0.52 : 0.40;
  }
  prev?.dispose();
});
const hemi = new THREE.HemisphereLight(0xe4effa, 0x7b7872, 1.08);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff4e2, 1.88);
sun.position.set(18, 32, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 2;
sun.shadow.camera.far = 82;
sun.shadow.camera.left = -32;
sun.shadow.camera.right = 32;
sun.shadow.camera.top = 19;
sun.shadow.camera.bottom = -19;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.025;
scene.add(sun);
const fill = new THREE.DirectionalLight(0xd0e0f2, 0.36);
fill.position.set(-16, 12, -14);
scene.add(fill);

const DAYLIGHT_PRESETS = {
  midday:    { pos: [18, 32, 6],   sunColor: 0xfff4e2, sunInt: 1.88, hemiSky: 0xe4effa, hemiGround: 0x7b7872, bg: 0xdbe8f4, exp: 1.00 },
  morning:   { pos: [28, 18, 12],  sunColor: 0xffe6c2, sunInt: 1.72, hemiSky: 0xd8e8f8, hemiGround: 0x746d64, bg: 0xdce6f0, exp: 0.99 },
  afternoon: { pos: [-26, 16, 12], sunColor: 0xffd5a6, sunInt: 1.58, hemiSky: 0xc2d7ee, hemiGround: 0x6f645a, bg: 0xe2dcd4, exp: 0.98 },
};
function applyDaylight(key) {
  const p = DAYLIGHT_PRESETS[key] ?? DAYLIGHT_PRESETS.midday;
  sun.position.set(...p.pos);
  sun.color.setHex(p.sunColor);
  sun.intensity = p.sunInt;
  hemi.color.setHex(p.hemiSky);
  hemi.groundColor.setHex(p.hemiGround);
  scene.background.setHex(p.bg);
  scene.fog.color.setHex(p.bg);
  renderer.toneMappingExposure = p.exp;
  renderer.shadowMap.needsUpdate = qualityTier !== 'low';
}
const daylightEl = document.getElementById('daylightPreset');
if (daylightEl) daylightEl.onchange = () => applyDaylight(daylightEl.value);

const library = createSurfaceLibrary();
const sharedClip = new THREE.Plane(new THREE.Vector3(0, 0, -1), 8);
const streetHolder = new THREE.Group();
let street = buildStreet(data.coverage, data.lines, library, sharedClip);
streetHolder.add(street.group);
const utils = buildUtilityMeshes(data.lines, library);
scene.add(streetHolder, utils.group);

const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.05, 220);
camera.position.set(0, 7.6, 10.2);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, -0.4, -1.6);
controls.maxPolarAngle = MAX_POLAR_ANGLE;
controls.minDistance = MIN_CAMERA_DISTANCE;
controls.maxDistance = MAX_CAMERA_DISTANCE;

let clickedSelected = null, clickedHole = null, lensSelected = null, sectionSelected = null, lensText = '', lastLegendId, lastBelief = -1;
const activeId = () => sectionSelected ?? lensSelected ?? clickedSelected;
const inspection = document.getElementById('inspection');
let ui;
let measurement;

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
  if (measurement?.tool && !pathPickCb && !planner.state.mode && execution.run.phase !== 'EXCAVATING' && execution.run.phase !== 'COMMITTED') {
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
let execution;
ui = wireUI({
  debug: params.get('debug') === '1',
  overlay: street.overlay, clip: street.clip, setOpacity: street.setOpacity, syncCutaway: street.syncCutaway,
  shells: utils.shells, truths: utils.truths, lines: data.lines, onSelect: selectUtility,
  onWorkspaceChange: () => { if (execution?.reviewing) execution.cancel('Review cancelled — switched tab. Trench unchanged.'); },
});
const planner = createTrenchPlanner({ scene, camera, dom: renderer.domElement, seed: scenarioState.seed, lines: data.lines });
wireTrenchUI(planner, data.coverage);
const holes = createTestHoles({ scene, lines: data.lines, planner, utils });
const guidance = wireVoI({ scene, planner, holes, lines: data.lines });

const lens = createLens([...street.mats, ...street.extras], scene, data.coverage, text => {
  lensText = text;
  renderInspection();
}, id => { lensSelected = id; renderInspection(); });
lens.setLines(data.lines);
execution = wireExcavation({ scene, planner, lines: data.lines, coverage: data.coverage,
  holes, truths: utils.truths, lens, library, clip: street.clip, street, onSelectUtility: selectUtility });
const excavPauseBtn = document.getElementById('excavPause');
const excavSpeedEl = document.getElementById('excavSpeed');
if (excavPauseBtn) {
  excavPauseBtn.onclick = () => {
    execution.setPaused(!execution.paused);
    excavPauseBtn.textContent = execution.paused ? 'Resume' : 'Pause';
  };
}
if (excavSpeedEl) {
  excavSpeedEl.onchange = () => execution.setSpeed(Number(excavSpeedEl.value));
}

const measureReadout = document.getElementById('measureReadout');
const measureBtns = {
  'pipe-pipe': document.getElementById('mPipePipe'),
  'point-point': document.getElementById('mPointPoint'),
  'pipe-trench': document.getElementById('mPipeTrench'),
  'pipe-depth': document.getElementById('mPipeDepth'),
};
const mThreshInput = document.getElementById('mThreshold');
const mClearBtn = document.getElementById('mClear');
const stripMode = document.getElementById('strip-mode');
const stripHoles = document.getElementById('strip-holes');
const stripRisk = document.getElementById('strip-risk');

function syncStatusStrip(riskArg) {
  if (stripHoles) stripHoles.textContent = `Holes left: ${holes.remaining}`;
  if (stripRisk) {
    const r = riskArg !== undefined ? riskArg : planner.risk;
    const hasTrench = Boolean(trenchFrame(planner.state));
    if (planner.calculating) {
      stripRisk.textContent = 'Calculating...';
      stripRisk.className = 'chip chip-risk';
    } else if (r && r.revision === planner.revision && Number.isFinite(r.overall)) {
      const pctTxt = formatRiskPct(r.overall, r.anyHits, r.samples);
      stripRisk.textContent = `Risk: ${pctTxt}`;
      stripRisk.className = `chip chip-risk ${r.overall >= 0.6 ? 'high' : r.overall >= 0.25 ? 'med' : 'low'}`;
    } else if (hasTrench) {
      stripRisk.textContent = 'Risk unavailable';
      stripRisk.className = 'chip chip-risk';
    } else {
      stripRisk.textContent = 'Risk: —';
      stripRisk.className = 'chip chip-risk';
    }
  }
  if (stripMode) {
    if (execution.run.phase === 'EXCAVATING') stripMode.textContent = 'Excavating';
    else if (execution.run.phase === 'COMPLETED') stripMode.textContent = 'Debrief';
    else if (measurement?.tool) stripMode.textContent = `Tool: ${measurement.tool}`;
    else if (planner.state.mode === 'trench') stripMode.textContent = 'Tool: Plan trench';
    else if (planner.state.mode === 'hole') stripMode.textContent = 'Tool: Test hole';
    else stripMode.textContent = 'Inspect';
  }
}

let savedMeasureView = null;
const mInspectBtn = document.getElementById('mInspectToggle');
function restoreMeasureView() {
  if (!savedMeasureView) return;
  const s = savedMeasureView;
  savedMeasureView = null;
  setGroundControls(s.clip, s.opacity);
  camera.position.set(...s.pos);
  controls.target.set(...s.target);
  controls.update();
  activePreset = s.preset;
  lastViewKey = '';
  if (mInspectBtn) mInspectBtn.textContent = 'Inspect X-ray';
}
if (mInspectBtn) {
  mInspectBtn.onclick = () => {
    if (savedMeasureView) {
      restoreMeasureView();
      return;
    }
    savedMeasureView = {
      clip: street.clip.constant,
      opacity: Number(document.getElementById('opacity')?.value ?? 1),
      pos: [camera.position.x, camera.position.y, camera.position.z],
      target: [controls.target.x, controls.target.y, controls.target.z],
      preset: activePreset,
    };
    applyPreset('xray');
    mInspectBtn.textContent = 'Restore view';
  };
}

function renderMeasureReadout(res) {
  const lockedPhase = execution.run.phase === 'COMMITTED' || execution.run.phase === 'EXCAVATING';
  for (const [k, btn] of Object.entries(measureBtns)) {
    if (!btn) continue;
    btn.classList.toggle('primary', !lockedPhase && measurement?.tool === k);
    btn.disabled = lockedPhase;
  }
  const activeIds = !lockedPhase && measurement?.tool
    ? [measurement.selection?.selA, measurement.selection?.selB].filter(Boolean)
    : [];
  utils.setMeasureFilter?.(res && res.kind !== 'point-to-point' ? activeIds : null);
  if (!measureReadout) return;
  if (lockedPhase && !res) {
    measureReadout.textContent = '';
    return;
  }
  const summary = formatMeasurementSummary(res);
  if (!summary) {
    measureReadout.textContent = (!lockedPhase && measurement?.tool)
      ? `Active: ${measurement.tool} · Click ${measurement.tool === 'point-point' ? 'two 3D points on road/pipes' : measurement.tool === 'pipe-pipe' ? 'two utilities' : 'a utility'} in scene or legend.`
      : '';
    return;
  }
  measureReadout.innerHTML = '';
  const strong = document.createElement('strong');
  strong.textContent = summary.headline || summary.primary || summary.title;
  const sub = document.createElement('div');
  sub.className = 'measure-sub';
  sub.textContent = summary.title;
  const det = document.createElement('details');
  det.className = 'measure-details';
  const sum = document.createElement('summary');
  sum.textContent = 'Details & sampled stats';
  const body = document.createElement('div');
  body.textContent = summary.rows.join('\n');
  det.append(sum, body);
  measureReadout.append(strong, sub, det);
}
measurement = createMeasurementView({
  scene,
  lines: data.lines,
  coverage: data.coverage,
  planner,
  execution,
  onUpdate: (res) => { renderMeasureReadout(res); syncStatusStrip(); },
});
for (const [toolName, btn] of Object.entries(measureBtns)) {
  if (btn) {
    btn.onclick = () => {
      if (execution.run.phase === 'COMMITTED' || execution.run.phase === 'EXCAVATING') return;
      if (execution.reviewing) execution.cancel('Review cancelled — switched tool. Trench unchanged.');
      if (planner.state.mode) {
        planner.setMode(null);
        window.dispatchEvent(new Event('modechange'));
      }
      measurement.setTool(toolName);
      renderMeasureReadout(measurement.result);
      syncStatusStrip();
    };
  }
}
if (mThreshInput) {
  mThreshInput.oninput = () => measurement.setThreshold(Number(mThreshInput.value));
}
if (mClearBtn) {
  mClearBtn.onclick = () => {
    restoreMeasureView();
    measurement.clear();
    measurement.setTool(null);
    utils.setMeasureFilter?.(null);
    renderMeasureReadout(null);
    syncStatusStrip();
  };
}
window.addEventListener('modechange', () => {
  if (execution.reviewing && planner.state.mode) execution.cancel('Review cancelled — switched tool. Trench unchanged.');
  if (planner.state.mode && measurement.tool) {
    measurement.setTool(null);
    renderMeasureReadout(measurement.result);
  }
  syncStatusStrip();
});

// Differentiate quality tiers genuinely for integrated GPU performance (Intel UHD D3D11).
let selectedQuality = isSoftwareRenderer ? 'low' : 'high';
let qualityTier = selectedQuality;
function resolveQuality(choice) {
  if (choice === 'auto') {
    if (isSoftwareRenderer) return 'low';
    if (isIntegratedGPU) return 'balanced';
    return 'high';
  }
  return choice;
}
function setQuality(choice) {
  selectedQuality = choice;
  const tier = resolveQuality(choice);
  qualityTier = tier;
  const qEl = document.getElementById('gfxQuality');
  if (qEl && qEl.value !== choice) qEl.value = choice;
  library.setQuality(tier);
  street.setQuality(tier);
  const res = tier === 'high' ? 2048 : tier === 'balanced' ? 1024 : 512;
  const shadowsOn = tier !== 'low';
  renderer.shadowMap.enabled = shadowsOn;
  renderer.shadowMap.type = tier === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  sun.castShadow = shadowsOn;
  fill.visible = tier === 'high';
  hemi.intensity = tier === 'high' ? 1.08 : 1.28;
  scene.environment = tier === 'low' ? null : (envRT?.texture ?? null);
  scene.environmentIntensity = tier === 'high' ? 0.52 : 0.40;
  if (sun.shadow.mapSize.x !== res) {
    sun.shadow.mapSize.set(res, res);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  const dpr = tier === 'high' ? Math.min(devicePixelRatio, 1.5)
    : tier === 'balanced' ? Math.min(devicePixelRatio, 1.0)
      : Math.min(devicePixelRatio, 0.85);
  renderer.setPixelRatio(dpr);
  const xrScale = tier === 'high' ? 1.25 : tier === 'balanced' ? 1.0 : 0.85;
  renderer.xr.setFramebufferScaleFactor?.(xrScale);
  renderer.shadowMap.needsUpdate = shadowsOn;
}
const gfxEl = document.getElementById('gfxQuality');
if (gfxEl) gfxEl.onchange = () => setQuality(gfxEl.value);
setQuality(selectedQuality);
// Upgrade key surfaces with bundled CC0 Poly Haven PBR maps asynchronously (zero external requests).
library.loadRealTextures((kind, realColor) => {
  street.syncRealTint?.(kind, realColor);
  if (qualityTier !== 'low') renderer.shadowMap.needsUpdate = true;
});

const labelModeEl = document.getElementById('labelMode');
if (labelModeEl) {
  labelModeEl.onchange = () => utils.setLabelMode(labelModeEl.value);
}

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
    camera.position.set(0, 7.6, 10.2);
    controls.target.set(0, -0.4, -1.6);
  } else if (mode === 'side') {
    setGroundControls(-4.2, 1);
    camera.position.set(3.2, 2.3, 10.6);
    controls.target.set(0, -1.0, -0.8);
  } else if (mode === 'xray') {
    setGroundControls(8, 0.25);
    camera.position.set(2.5, 8.0, 10.8);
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
const toggleUgBtn = document.getElementById('toggleUnderground');
if (toggleUgBtn) {
  toggleUgBtn.onclick = () => {
    const isOpaque = Number(document.getElementById('opacity')?.value ?? 1) >= 0.99 && street.clip.constant >= 7.99;
    applyPreset(isOpaque ? 'xray' : 'street');
    toggleUgBtn.textContent = isOpaque ? 'Show opaque street' : 'Show underground utilities';
  };
}

// Auto-collapse HUD and switch to compact minimal labels on narrow mobile viewports.
if (innerWidth <= 720 && hudEl && !hudEl.classList.contains('collapsed')) {
  hudEl.classList.add('collapsed');
  const pt = document.getElementById('paneltoggle');
  if (pt) { pt.textContent = 'Controls'; pt.setAttribute('aria-expanded', 'false'); }
  utils.setLabelMode?.('minimal');
  if (labelModeEl) labelModeEl.value = 'minimal';
}

// Keyboard shortcuts (ignored when typing inside inputs/selects)
addEventListener('keydown', (e) => {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  if (e.key === '1') applyPreset('street');
  else if (e.key === '2') applyPreset('side');
  else if (e.key === '3') applyPreset('xray');
  else if (e.key === 'h' || e.key === 'H') document.getElementById('paneltoggle')?.click();
  else if (e.key === 'Escape') {
    const helpModal = document.getElementById('helpModal');
    if (helpModal && !helpModal.hidden) { helpModal.hidden = true; return; }
    if (execution.reviewing) { execution.cancel('Review cancelled — trench and budget unchanged.'); return; }
    if (measurement.tool) { measurement.setTool(null); renderMeasureReadout(measurement.result); }
    if (planner.state.mode) { planner.setMode(null); window.dispatchEvent(new Event('modechange')); }
    syncStatusStrip();
  }
});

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
  execution.setStreet?.(street);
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
  measurement.setTool(null);
  section.open(false);
  section.syncUtilities();
  ui.renderLegend(null);
  renderInspection();
  renderMeasureReadout(null);
  syncStatusStrip();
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
      measurement.setTool(null);
      utils.setMeasureFilter?.(null);
      restoreMeasureView();
      section.open(false);
      renderInspection();
      renderMeasureReadout(null);
      scenarioMgr.render();
      syncStatusStrip();
    } else if (execution.run.phase === 'PLANNING') {
      clickedSelected = null; clickedHole = null; lensSelected = null; sectionSelected = null; lensText = '';
      lastLegendId = undefined;
      holes.reset();
      planner.reset();
      measurement.clear();
      measurement.setTool(null);
      utils.setMeasureFilter?.(null);
      restoreMeasureView();
      section.open(false);
      renderInspection();
      renderMeasureReadout(null);
      syncStatusStrip();
    }
  };
}

planner.subscribeResult((r) => {
  if (presetButtons.section) presetButtons.section.disabled = !r;
  syncStatusStrip(r);
});

planner.onChange(() => {
  if (presetButtons.section) presetButtons.section.disabled = !planner.risk;
  renderInspection();
  syncStatusStrip();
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
  const lockedPhase = execution.run.phase === 'COMMITTED' || execution.run.phase === 'EXCAVATING';
  if (measurement.tool && !planner.state.mode && !lockedPhase) {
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

// Wire desktop audio mute/volume controls to VR audio engine
const muteEl = document.getElementById('audioMute');
const volEl = document.getElementById('audioVol');
if (muteEl) muteEl.onchange = () => vr.audio?.setMuted?.(muteEl.checked);
if (volEl) volEl.oninput = () => vr.audio?.setVolume?.(Number(volEl.value));

// Expose lightweight read-only diagnostics for automated verification scripts
Object.defineProperty(window, '__digInfo', {
  configurable: true,
  get: () => {
    const rev = planner.revision;
    const r = planner.risk;
    const snap = execution.run.snapshot;
    return {
      phase: execution.run.phase,
      progress: execution.run.progress,
      quality: qualityTier,
      selectedQuality,
      pixelRatio: renderer.getPixelRatio(),
      effectiveResolution: [renderer.domElement.width, renderer.domElement.height],
      realPBRKinds: library.getLoadedRealKinds?.() ?? [],
      labelMode: utils.getLabelMode?.() ?? 'detailed',
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      renderer: glRendererStr,
      cameraPos: [camera.position.x, camera.position.y, camera.position.z],
      targetPos: [controls.target.x, controls.target.y, controls.target.z],
      scenarioName: scenarioState.name,
      scenarioSeed: rev.seed,
      revision: { trench: rev.trench, belief: rev.belief, holes: rev.holes },
      holesRemaining: holes.remaining,
      holesUsed: holes.observations.length,
      holeObservations: holes.observations,
      voiPreviewEndpoints: guidance.getPreviewEndpoints?.() ?? null,
      trench: {
        a: planner.state.a ? { ...planner.state.a } : null,
        b: planner.state.b ? { ...planner.state.b } : null,
        width: planner.state.width,
        depth: planner.state.depth,
      },
      riskCalculating: planner.calculating,
      riskOverall: r ? r.overall : null,
      riskAnyHits: r ? r.anyHits ?? null : null,
      riskSamples: r ? r.samples ?? null : null,
      riskSeed: r ? r.seed ?? null : null,
      riskRevisionMatches: Boolean(r && r.revision === rev),
      reviewing: execution.reviewing,
      cancelBtnVisible: Boolean(document.getElementById('cancelcommit') && !document.getElementById('cancelcommit').hidden),
      excavatorInReach: execution.excavatorInReach,
      strataVisibleCount: street.strataMeshes?.filter((b) => b.visible).length ?? 0,
      offscreenUtils: utils.getOffscreenIds?.() ?? [],
      contextCompact: utils.getContextCompact?.() ?? false,
      debriefBreakdown: execution.run.report ? breakdownOutcomes(execution.run.report.outcomes) : null,
      stripRiskText: stripRisk?.textContent ?? '',
      panelRiskText: document.getElementById('risk')?.textContent ?? '',
      voiCompareText: document.getElementById('plancompare')?.textContent ?? '',
      debriefText: document.getElementById('debrief')?.textContent ?? '',
      snapshotTrench: snap?.trench ? structuredClone(snap.trench) : null,
    };
  },
});

let lastPhase = execution.run.phase;
let lastShadowTick = 0;
let diagSkipShadowUpdate = false;
let loadingDismissed = false;
const lensProj = new THREE.Vector3();
const avoidRects = [];
const offscreenEl = document.getElementById('offscreen-utils');
let lastOffscreenKey = '';
function focusUtility(id) {
  const line = data.lines.find((l) => l.id === id);
  if (!line) return;
  selectUtility(id);
  const midX = line.belief.xs[Math.floor(line.belief.xs.length / 2)];
  const mid = line.recorded.find((p) => p.x >= midX) ?? line.recorded[Math.floor(line.recorded.length / 2)];
  if (mid) {
    controls.target.set(mid.x, Math.min(-0.8, mid.y), mid.z);
    if (camera.position.z < 5) camera.position.z = 9.5;
    controls.update();
  }
}
function syncOffscreenChips(ids) {
  if (!offscreenEl) return;
  const key = ids.join(',');
  if (key === lastOffscreenKey) return;
  lastOffscreenKey = key;
  offscreenEl.textContent = '';
  if (!ids.length || execution.run.phase === 'EXCAVATING' || Boolean(measurement?.tool)) {
    offscreenEl.hidden = true;
    return;
  }
  const lbl = document.createElement('span');
  lbl.className = 'offscreen-label';
  lbl.textContent = 'Focus:';
  offscreenEl.append(lbl);
  for (const id of ids) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'offscreen-chip';
    btn.textContent = id;
    btn.title = `Select and focus ${id}`;
    btn.onclick = () => focusUtility(id);
    offscreenEl.append(btn);
  }
  offscreenEl.hidden = false;
}

// Clean camera positioning helper for verification scripts (passes through identical constraints as user orbiting)
window.__digCamera = {
  get: () => ({ pos: [camera.position.x, camera.position.y, camera.position.z], target: [controls.target.x, controls.target.y, controls.target.z] }),
  set: (pos, target) => {
    if (Array.isArray(pos) && pos.length === 3) camera.position.set(pos[0], pos[1], pos[2]);
    if (Array.isArray(target) && target.length === 3) controls.target.set(target[0], target[1], target[2]);
    controls.update();
    const { belowGround } = constrainCameraAndTarget(camera.position, controls.target, street.buildings, false);
    street.setBelowGround(belowGround);
    lastViewKey = '';
    syncViewIndicator(belowGround);
    return { pos: [camera.position.x, camera.position.y, camera.position.z], target: [controls.target.x, controls.target.y, controls.target.z], belowGround };
  },
};

if (params.get('diag') === '1') {
  window.__digDiag = {
    getLights: () => ({
      hemi: { color: '#' + hemi.color.getHexString(), ground: '#' + hemi.groundColor.getHexString(), intensity: hemi.intensity },
      sun: { pos: sun.position.toArray(), color: '#' + sun.color.getHexString(), intensity: sun.intensity, castShadow: sun.castShadow, mapSize: [sun.shadow.mapSize.x, sun.shadow.mapSize.y], bias: sun.shadow.bias, normalBias: sun.shadow.normalBias },
      fill: { visible: fill.visible, pos: fill.position.toArray(), color: '#' + fill.color.getHexString(), intensity: fill.intensity },
      toneMapping: renderer.toneMapping,
      toneMappingExposure: renderer.toneMappingExposure,
      outputColorSpace: renderer.outputColorSpace,
      environmentLoaded: Boolean(scene.environment),
      environmentIntensity: scene.environmentIntensity,
      shadowType: renderer.shadowMap.type,
      shadowAutoUpdate: renderer.shadowMap.autoUpdate,
      qualityTier,
    }),
    inspectMaterials: () => {
      const pipeRows = utils.cores.map((mesh, i) => {
        const m = mesh.material;
        return {
          id: data.lines[i]?.id,
          type: data.lines[i]?.type,
          color: '#' + m.color.getHexString(),
          metalness: m.metalness,
          roughness: m.roughness,
          hasMap: Boolean(m.map),
          mapCS: m.map?.colorSpace ?? null,
          hasNormal: Boolean(m.normalMap),
          normalCS: m.normalMap?.colorSpace ?? null,
          normalScale: m.normalScale ? [m.normalScale.x, m.normalScale.y] : null,
          hasRoughMap: Boolean(m.roughnessMap),
          roughCS: m.roughnessMap?.colorSpace ?? null,
          emissive: '#' + m.emissive.getHexString(),
          emissiveIntensity: m.emissiveIntensity,
          envMapIntensity: m.envMapIntensity,
          clearcoat: m.clearcoat ?? null,
          side: m.side,
        };
      });
      const sample = (label, mat) => !mat ? null : {
        label,
        color: '#' + (mat.color?.getHexString?.() ?? 'ffffff'),
        metalness: mat.metalness ?? null,
        roughness: mat.roughness ?? null,
        hasMap: Boolean(mat.map),
        mapCS: mat.map?.colorSpace ?? null,
        hasNormal: Boolean(mat.normalMap),
        normalScale: mat.normalScale ? [mat.normalScale.x, mat.normalScale.y] : null,
        hasRoughMap: Boolean(mat.roughnessMap),
        envMapIntensity: mat.envMapIntensity ?? null,
      };
      const seen = [];
      street.propsGroup.traverse((o) => {
        if ((o.isMesh || o.isInstancedMesh) && o.material && !o.material.isMeshBasicMaterial) {
          if (o === street.propsGroup.getObjectByName('siteExcavator')) return;
          if (seen.length < 8 && !seen.some(s => s.m === o.material)) seen.push({ n: o.name || o.geometry?.type, m: o.material });
        }
      });
      return {
        pipes: pipeRows,
        streetMats: street.mats.map((m, idx) => sample(`street.mats[${idx}]:${m.userData?.patternKind}`, m)),
        props: seen.map((s) => sample(s.n, s.m)),
      };
    },
    setTrial: (opts = {}) => {
      if (opts.clearPipeRoughMap) {
        utils.cores.forEach((mesh) => { mesh.material.roughnessMap = null; mesh.material.needsUpdate = true; });
      }
      if (opts.pipeRoughness != null) {
        utils.cores.forEach((mesh) => { mesh.material.roughness = opts.pipeRoughness; mesh.material.needsUpdate = true; });
      }
      if (opts.pipeEnv != null) {
        utils.cores.forEach((mesh) => { mesh.material.envMapIntensity = opts.pipeEnv; mesh.material.needsUpdate = true; });
      }
      if (opts.sunScale != null) sun.intensity = 2.05 * opts.sunScale;
      if (opts.fillScale != null) fill.intensity = 0.42 * opts.fillScale;
      if (opts.hemiScale != null) hemi.intensity = (qualityTier === 'high' ? 1.15 : 1.38) * opts.hemiScale;
      if (opts.envIntensity != null) scene.environmentIntensity = opts.envIntensity;
      renderer.shadowMap.needsUpdate = qualityTier !== 'low';
    },
    setXrayOpt: (opts = {}) => {
      if (opts.hideStrata !== undefined) street.setXrayHideStrata?.(opts.hideStrata);
      if (opts.frontSide !== undefined) street.setStrataFrontSide?.(opts.frontSide);
      if (opts.noNormal !== undefined) {
        street.mats.forEach((m) => {
          if (opts.noNormal) {
            if (!m.userData._savedNormal && m.normalMap) m.userData._savedNormal = m.normalMap;
            m.normalMap = null;
          } else if (m.userData._savedNormal) {
            m.normalMap = m.userData._savedNormal;
          }
          m.needsUpdate = true;
        });
      }
      return { strataVisible: street.strataMeshes?.filter((b) => b.visible).length ?? 0 };
    },
    setExcavOpt: (opts = {}) => {
      if (opts.skipShadowUpdate !== undefined) diagSkipShadowUpdate = Boolean(opts.skipShadowUpdate);
      if (opts.hideStrataInOpaqueExcav !== undefined) street.setHideStrataInOpaqueExcav?.(Boolean(opts.hideStrataInOpaqueExcav));
      return { diagSkipShadowUpdate, strataVisible: street.strataMeshes?.filter((b) => b.visible).length ?? 0 };
    },
    queryStation: (x) => data.lines.map((l) => {
      const q = queryBelief(l, x);
      const xs = l.belief.xs;
      let nearestIdx = 0, bestD = Infinity;
      for (let i = 0; i < xs.length; i++) {
        const d = Math.abs(xs[i] - x);
        if (d < bestD) { bestD = d; nearestIdx = i; }
      }
      return {
        id: l.id,
        type: l.type,
        depthAvailable: l.record.depthAvailable,
        radius: l.radius,
        queriedX: x,
        nearestControlX: xs[nearestIdx],
        nearestControlIndex: nearestIdx,
        recorded: q ? { z: q.z.recorded, y: q.y.recorded } : null,
        estimated: q ? { z: q.z.estimated, y: q.y.estimated } : null,
        sdZ: q ? q.z.sd : null,
        sdY: q ? q.y.sd : null,
      };
    }),
    getLineCoords: (x = 0) => data.lines.map((l) => {
      const idx = l.recorded.findIndex((p) => p.x >= x);
      const p = l.recorded[Math.max(0, idx)];
      return { id: l.id, type: l.type, depthAvailable: l.record.depthAvailable, radius: l.radius, recAt: p, beliefAt0: { z: l.belief.z.m[4], y: l.belief.y.m[4], sdZ: Math.sqrt(l.belief.z.P[4][4]), sdY: Math.sqrt(l.belief.y.P[4][4]) } };
    }),
  };
}

addEventListener('pagehide', event => { if (!event.persisted) { clearPathPickVisuals(); measurement.dispose(); vr.dispose(); section.dispose(); execution.dispose(); lens.dispose(); holes.dispose(); utils.dispose(); street.dispose(); library.dispose(); envRT?.dispose(); } });
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight);
});
renderer.setAnimationLoop(time => {
  execution.update(time);
  const curPhase = execution.run.phase;
  const shadowIntervalMs = execution.excavatorInReach ? 90 : 350;
  if (curPhase === 'EXCAVATING' && qualityTier !== 'low' && !diagSkipShadowUpdate && time - lastShadowTick > shadowIntervalMs) {
    renderer.shadowMap.needsUpdate = true;
    lastShadowTick = time;
  }
  if (curPhase !== lastPhase && curPhase === 'COMPLETED' && qualityTier !== 'low') {
    renderer.shadowMap.needsUpdate = true;
  }
  if (excavPauseBtn) {
    excavPauseBtn.disabled = curPhase !== 'EXCAVATING';
    if (curPhase !== 'EXCAVATING') excavPauseBtn.textContent = 'Pause';
  }
  if (curPhase !== lastPhase) {
    lastPhase = curPhase;
    if ((curPhase === 'COMMITTED' || curPhase === 'EXCAVATING') && measurement.tool) {
      measurement.setTool(null);
    }
    renderMeasureReadout(measurement.result);
    syncStatusStrip();
  }
  measurement.checkRevisionSync();
  section.update();
  if (presetButtons.section) presetButtons.section.disabled = document.getElementById('sectiontoggle')?.disabled ?? !planner.risk;
  if (resetBtn) resetBtn.disabled = curPhase === 'COMMITTED' || curPhase === 'EXCAVATING';
  const presenting = renderer.xr.isPresenting;
  controls.enabled = !presenting;
  if (!presenting) {
    controls.update();
    const { belowGround } = constrainCameraAndTarget(camera.position, controls.target, street.buildings, false);
    street.setBelowGround(belowGround);
    syncViewIndicator(belowGround);
    const sidebarWidth = hudEl && !hudEl.classList.contains('collapsed') ? hudEl.getBoundingClientRect().right + 4 : 0;
    avoidRects.length = 0;
    const secEl = document.getElementById('sectionpane');
    if (secEl && !secEl.hidden) {
      const r = secEl.getBoundingClientRect();
      avoidRects.push({ left: r.left - 6, right: r.right + 6, top: r.top - 6, bottom: r.bottom + 6 });
    }
    if (street.depthRuler?.visible) {
      const rp = street.depthRuler.position;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, anyIn = false;
      for (const [dx, dy] of [[-0.2, 0.25], [1.15, 0.25], [-0.2, -3.15], [1.15, -3.15]]) {
        lensProj.set(rp.x + dx, rp.y + dy, rp.z).project(camera);
        if (lensProj.z >= -1 && lensProj.z <= 1) {
          anyIn = true;
          const sx = (lensProj.x * 0.5 + 0.5) * innerWidth;
          const sy = (-lensProj.y * 0.5 + 0.5) * innerHeight;
          if (sx < minX) minX = sx;
          if (sx > maxX) maxX = sx;
          if (sy < minY) minY = sy;
          if (sy > maxY) maxY = sy;
        }
      }
      if (anyIn) avoidRects.push({ left: minX - 8, right: maxX + 8, top: minY - 6, bottom: maxY + 6 });
    }
    const lensPos = lens.getReadoutWorldPos?.();
    if (lensPos) {
      lensProj.copy(lensPos).project(camera);
      if (lensProj.z >= -1 && lensProj.z <= 1) {
        const lx = (lensProj.x * 0.5 + 0.5) * innerWidth;
        const ly = (-lensProj.y * 0.5 + 0.5) * innerHeight;
        avoidRects.push({ left: lx - 140, right: lx + 140, top: ly - 65, bottom: ly + 65 });
      }
    }
    utils.setContextCompact?.(curPhase !== 'PLANNING' || Boolean(measurement.tool) || Boolean(planner.state.mode));
    utils.updateLabels(camera, street.buildings, { sidebarWidth, viewportWidth: innerWidth, viewportHeight: innerHeight, avoidRects });
    syncOffscreenChips(utils.getOffscreenIds?.() ?? []);
    desktopLens.update();
    street.setLensActive?.(Boolean(lens.getReadoutWorldPos?.()));
    street.setExcavating?.(curPhase !== 'PLANNING');
  } else {
    utils.updateLabels(renderer.xr.getCamera(), street.buildings);
    vr.update();
    street.setLensActive?.(true);
    street.setExcavating?.(curPhase !== 'PLANNING');
  }
  renderer.render(scene, camera);
  if (!loadingDismissed) {
    loadingDismissed = true;
    const lo = document.getElementById('loading-overlay');
    if (lo) { lo.classList.add('done'); setTimeout(() => lo.remove(), 300); }
    syncStatusStrip();
  }
});
