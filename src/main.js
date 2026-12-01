import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { generateUtilities } from './utilities.js';
import { buildStreet } from './street.js';
import { buildUtilityMeshes } from './uncertainty.js';
import { wireUI } from './ui.js';
import { createTrenchPlanner } from './trench.js';
import { wireTrenchUI } from './trenchUI.js';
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
scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(10, 20, 10); scene.add(sun);

const street = buildStreet(data.silentZone, data.lines);
const utils = buildUtilityMeshes(data.lines);
scene.add(street.group, utils.group);

const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 200);
camera.position.set(0, 7, 14);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, -1, 0);

wireUI({ clip: street.clip, mats: street.mats, shells: utils.shells, truths: utils.truths, lines: data.lines });
const planner = createTrenchPlanner({ scene, camera, dom: renderer.domElement, lines: data.lines });
wireTrenchUI(planner);
createTestHoles({ scene, lines: data.lines, planner, utils });
wireVoI({ scene, planner, lines: data.lines });

const lens = createLens([...street.mats, ...street.extras], scene);
lens.setLines(data.lines);
const xray = document.getElementById('xray');
if (xray) xray.onchange = (e) => street.setSee(e.target.checked);
const desktopLens = wireLens({ lens, camera, dom: renderer.domElement });
const vr = setupVR({ renderer, scene, planner, lens });

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight);
});
renderer.setAnimationLoop(() => {
  controls.update();
  if (renderer.xr.isPresenting) vr.update(); else desktopLens.update();
  renderer.render(scene, camera);
});