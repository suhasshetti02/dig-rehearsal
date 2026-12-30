import { onStreet } from './scenario.js';
import { holeStation, HOLE_RADIUS } from './geometry.js';
import * as THREE from 'three';
import { makeBelief, weights, observeAxis, SIGMA_M, gauss } from './belief.js';
import { mulberry32 } from './utilities.js';
import { makeLabel } from './labels.js';

export function createTestHoles({ scene, lines, planner, utils, radius = HOLE_RADIUS, budget = 5 }) {
  const group = new THREE.Group();
  scene.add(group);
  const discGeom = new THREE.CylinderGeometry(radius, radius, 0.04, 24);
  const rimGeom = new THREE.RingGeometry(radius, radius + 0.14, 28).rotateX(-Math.PI / 2);
  let rand = mulberry32(7);
  let left = budget;
  const say = (t) => { document.getElementById('holes').textContent = t; };
  const at = (v, h) => v.reduce((s, x, i) => s + x * h[i], 0);
  say(`Test holes left: ${left}`);

  const placed = [], entries = [], pickTargets = [];
  const canDig = p => !planner.locked && left > 0 && onStreet(p) &&
    !placed.some(q => Math.hypot(q.x - p.x, q.z - p.z) < 1e-6);

  function clearVisuals() {
    for (const e of entries) {
      e.disc.material.dispose();
      e.rim.material.dispose();
      e.label.dispose();
      e.holder.removeFromParent();
    }
    entries.length = 0;
    pickTargets.length = 0;
    group.clear();
  }

  planner.onHole(p => {
    if (left <= 0) { say('No test holes left'); return; }
    if (!canDig(p)) {
      say(`Test holes left: ${left} | choose a new location on the street`);
      return;
    }
    const { x, z } = p;
    const observation = { x, z, cost: Number(document.getElementById('hcost').value), readings: [] };
    const holeIndex = placed.length;
    placed.push(observation);
    left--;
    let found = 0;
    for (const l of lines) {
      const station = holeStation(l.truth, l.radius, { x, z }, radius);
      if (station === null) continue;
      const h = weights(l.belief.xs, station);
      found++;
      const dz = at(l.truth.map((p, i) => p.z - l.recorded[i].z), h) + gauss(rand) * SIGMA_M;
      const dy = at(l.truth.map((p, i) => p.y - l.recorded[i].y), h) + gauss(rand) * SIGMA_M;
      observation.readings.push({ id: l.id, station, dz, dy });
      observeAxis(l.belief.z, h, dz);
      observeAxis(l.belief.y, h, dy);
    }

    const detected = found > 0;
    const rimColor = detected ? 0x2ad1a3 : 0x9fb0ba;
    const discColor = detected ? 0xc7fced : 0xdce4e8;
    const accent = detected ? '#2ad1a3' : '#9fb0ba';
    const holder = new THREE.Group();
    holder.position.set(x, 0, z);
    const disc = new THREE.Mesh(discGeom, new THREE.MeshBasicMaterial({
      color: discColor, transparent: true, opacity: detected ? 0.45 : 0.34, depthWrite: false,
    }));
    disc.position.y = 0.05;
    disc.renderOrder = 2;
    const rim = new THREE.Mesh(rimGeom, new THREE.MeshBasicMaterial({
      color: rimColor, side: THREE.DoubleSide, transparent: true, opacity: 0.9,
    }));
    rim.position.y = 0.075;
    rim.renderOrder = 2;
    const label = makeLabel(1.45, 0.44, accent);
    label.sprite.material.depthTest = true;
    label.sprite.renderOrder = 9;
    label.sprite.position.set(0, 0.34, 0);
    label.set([`TH #${holeIndex + 1}`, detected ? `${found} ${found === 1 ? 'utility' : 'utilities'} detected` : 'No contact']);
    for (const obj of [disc, rim, label.sprite]) obj.userData.holeIndex = holeIndex;
    holder.add(disc, rim, label.sprite);
    group.add(holder);
    entries.push({ holder, disc, rim, label, detected });
    pickTargets.push(disc, rim, label.sprite);

    utils.refresh();
    planner.holePlaced(found > 0);
    const holeBtn = document.getElementById('hole');
    if (holeBtn) holeBtn.disabled = left === 0;
    if (left === 0 && planner.state.mode === 'hole') {
      planner.setMode(null);
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('modechange'));
    }
    say(`Test holes left: ${left} | pipes exposed: ${found}`);
  });

  function highlight(index = null) {
    entries.forEach((e, i) => {
      const active = index === i;
      e.rim.material.color.setHex(active ? 0xffe066 : e.detected ? 0x2ad1a3 : 0x9fb0ba);
      e.disc.material.opacity = active ? 0.65 : e.detected ? 0.45 : 0.34;
    });
  }

  function describeHole(index) {
    const obs = placed[index];
    if (!obs) return null;
    const detected = obs.readings.length > 0;
    const rows = [
      `Location: (${obs.x.toFixed(2)} m, ${obs.z.toFixed(2)} m) · cost ${obs.cost.toFixed(2)}`,
      detected ? `Status: ${obs.readings.length} utility observation(s) recorded` : 'Status: No modeled utility detected (belief unchanged)',
      ...obs.readings.map(r => `${r.id} at x ${r.station.toFixed(2)} m · offset Δz ${r.dz.toFixed(2)} m, Δy ${r.dy.toFixed(2)} m`),
    ];
    return { title: `TEST HOLE #${index + 1}`, rows };
  }

  return {
    reset() {
      placed.length = 0; left = budget; rand = mulberry32(7);
      for (const l of lines) l.belief = makeBelief(l.belief.xs, l.sigma);
      clearVisuals();
      utils.refresh();
      const holeBtn = document.getElementById('hole');
      if (holeBtn) holeBtn.disabled = false;
      say(`Test holes left: ${left}`);
    },
    dispose() {
      clearVisuals();
      discGeom.dispose();
      rimGeom.dispose();
      group.removeFromParent();
    },
    canDig,
    pickTargets,
    highlight,
    describeHole,
    get observations() { return structuredClone(placed); },
    get remaining() { return left; },
  };
}
