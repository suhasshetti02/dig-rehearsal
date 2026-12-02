import { createSurfaceLibrary } from './materials.js';
import { createSectionView } from './sectionview.js';
import { wireExcavation } from './excavationview.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { trenchFrame } from './geometry.js';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { generateUtilities } from './utilities.js';
import { buildStreet } from './street.js';
import { buildUtilityMeshes } from './uncertainty.js';
import { wireUI, formatUtilityCard } from './ui.js';
import { createTrenchPlanner } from './trench.js';
import { wireTrenchUI } from './trenchui.js';
import { createTestHoles } from './testholes.js';
import { wireVoI } from './voiview.js';
import { createLens, wireLens } from './lens.js';
import { setupVR } from './vr.js';

const seed = +(new URLSearchParams(location.search).get('seed') || 1);
const data = generateUtilities(seed);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.localClippingEnabled = true;
renderer.xr.enabled = true;
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfd8e3);
scene.fog = new THREE.Fog(0xcfd8e3, 45, 130);
scene.add(new THREE.HemisphereLight(0xdcebff, 0x8f8272, 1.3));
const sun = new THREE.DirectionalLight(0xfff1dd, 1.75); sun.position.set(14, 24, 12); scene.add(sun);

const library=createSurfaceLibrary();
const street = buildStreet(data.coverage, data.lines,library);
const utils = buildUtilityMeshes(data.lines,library);
scene.add(street.group, utils.group);

const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.05, 200);
camera.position.set(0, 9.5, 10.2);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, -1, 0);
controls.maxPolarAngle = Math.PI * 0.45;
controls.minDistance = 2.5;
controls.maxDistance = 42;

let clickedSelected = null, clickedHole = null, lensSelected = null, sectionSelected = null, lensText = '', lastLegendId, lastBelief = -1;
const activeId = () => sectionSelected ?? lensSelected ?? clickedSelected;
const inspection = document.getElementById('inspection');
let ui;
function renderInspection() {
  const id = activeId();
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
function selectUtility(id) {
  clickedSelected = id;
  if (id) clickedHole = null;
  renderInspection();
}
function selectHole(idx) {
  clickedHole = idx;
  if (idx !== null) clickedSelected = null;
  renderInspection();
}
ui = wireUI({ debug: new URLSearchParams(location.search).get('debug') === '1', overlay: street.overlay, clip: street.clip, setOpacity:street.setOpacity, syncCutaway:street.syncCutaway, shells: utils.shells, truths: utils.truths, lines: data.lines, onSelect: selectUtility });
const planner = createTrenchPlanner({ scene, camera, dom: renderer.domElement, seed, lines: data.lines });
wireTrenchUI(planner, data.coverage);
const holes = createTestHoles({ scene, lines: data.lines, planner, utils });
const guidance=wireVoI({ scene, planner, holes, lines: data.lines });
document.getElementById('reset').onclick = () => location.reload();

const lens = createLens([...street.mats, ...street.extras], scene, data.coverage, text => {
  lensText = text;
  renderInspection();
}, id => { lensSelected = id; renderInspection(); });
lens.setLines(data.lines);
const execution = wireExcavation({ scene, planner, lines:data.lines, coverage:data.coverage,
  holes, truths:utils.truths, lens,library,clip:street.clip });
const xray = document.getElementById('xray');
if (xray) xray.onchange = (e) => {
  street.setSee(e.target.checked);
  const opacity = document.getElementById('opacity');
  if (opacity) opacity.value = e.target.checked ? '0.25' : '1';
};
const desktopLens = wireLens({ lens, camera, dom: renderer.domElement });
const section = createSectionView({ scene, planner, lines:data.lines, shells:utils.shells, coverage:data.coverage, execution,
  onSelect: id => { sectionSelected = id; renderInspection(); } });

let currentPreset = 'street';
const presetButtons = {
  street: document.getElementById('viewStreet'),
  side: document.getElementById('viewSide'),
  xray: document.getElementById('viewXray'),
  section: document.getElementById('viewSection'),
};
function setGroundControls(clipVal, opacityVal) {
  street.clip.constant = clipVal;
  const clipInput = document.getElementById('clip');
  if (clipInput) clipInput.value = String(clipVal);
  street.setOpacity(opacityVal);
  const opInput = document.getElementById('opacity');
  if (opInput) opInput.value = String(opacityVal);
  if (xray) xray.checked = opacityVal < 1;
  street.syncCutaway();
}
function applyPreset(mode) {
  if (mode === 'section' && !planner.risk) return;
  currentPreset = mode;
  for (const [k, btn] of Object.entries(presetButtons)) btn?.classList.toggle('primary', k === mode);
  if (mode === 'street') {
    setGroundControls(8, 1);
    camera.position.set(0, 9.5, 10.2);
    controls.target.set(0, -1, 0);
    controls.maxPolarAngle = Math.PI * 0.45;
  } else if (mode === 'side') {
    setGroundControls(-4.2, 1);
    camera.position.set(2.8, 2.4, 9.8);
    controls.target.set(-1.6, -1.0, -1.0);
    controls.maxPolarAngle = Math.PI * 0.60;
  } else if (mode === 'xray') {
    setGroundControls(8, 0.25);
    camera.position.set(2.5, 8.2, 8.8);
    controls.target.set(0, -1.0, 0);
    controls.maxPolarAngle = Math.PI * 0.47;
  } else if (mode === 'section') {
    const f = trenchFrame(execution.run.snapshot?.trench ?? planner.state);
    if (f) {
      const mx = f.ax + f.ux * f.L * 0.5, mz = f.az + f.uz * f.L * 0.5;
      camera.position.set(mx + f.ux * 5.5 + f.nx * 3.5, 6.2, mz + f.uz * 5.5 + f.nz * 3.5);
      controls.target.set(mx, -1.2, mz);
      controls.maxPolarAngle = Math.PI * 0.47;
    }
    section.open(true);
  }
  controls.update();
}
if (presetButtons.street) presetButtons.street.onclick = () => applyPreset('street');
if (presetButtons.side) presetButtons.side.onclick = () => applyPreset('side');
if (presetButtons.xray) presetButtons.xray.onclick = () => applyPreset('xray');
if (presetButtons.section) presetButtons.section.onclick = () => applyPreset('section');
const viewResetBtn = document.getElementById('viewReset');
if (viewResetBtn) viewResetBtn.onclick = () => applyPreset('street');
planner.onChange(() => {
  if (presetButtons.section) presetButtons.section.disabled = !planner.risk;
  renderInspection();
});

// Desktop click-to-select a utility pipe or its floating label when not placing trench/hole points.
const pickRay = new THREE.Raycaster(), pickMouse = new THREE.Vector2();
let pickDown = null;
renderer.domElement.addEventListener('pointerdown', e => { pickDown = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('pointerup', e => {
  const start = pickDown;
  pickDown = null;
  if (!start || planner.state.mode || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) return;
  const r = renderer.domElement.getBoundingClientRect();
  pickMouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  pickRay.setFromCamera(pickMouse, camera);
  const hit = pickRay.intersectObjects(utils.pickTargets, false)[0];
  if (hit?.object?.userData?.utilityId) {
    const hitId = hit.object.userData.utilityId;
    selectUtility(hitId === clickedSelected ? null : hitId);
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

const vr = setupVR({ renderer, scene, planner, lens, execution, guidance, holes, section, coverage:data.coverage,
  utils, onSelectUtility: selectUtility, inspect: () => {
    const line = clickedSelected ? data.lines.find(l => l.id === clickedSelected) : null;
    return line ? formatUtilityCard(line) : null;
  } });

addEventListener('pagehide', event => { if (!event.persisted) { vr.dispose(); section.dispose(); execution.dispose(); lens.dispose(); holes.dispose(); utils.dispose(); street.dispose(); library.dispose(); } });
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight);
});
renderer.setAnimationLoop(time => {
  execution.update(time);
  section.update();
  if (presetButtons.section) presetButtons.section.disabled = document.getElementById('sectiontoggle')?.disabled ?? !planner.risk;
  controls.enabled=!renderer.xr.isPresenting;
  if (controls.enabled) {
    controls.update();
    const minY = currentPreset === 'side' ? -2.2 : 0.4;
    if (camera.position.y < minY) camera.position.y = minY;
  }
  street.setBelowGround(!renderer.xr.isPresenting && camera.position.y < -0.05);
  utils.updateLabels(renderer.xr.isPresenting ? renderer.xr.getCamera().position : camera.position, street.buildings);
  if (renderer.xr.isPresenting) vr.update(); else desktopLens.update();
  renderer.render(scene, camera);
});