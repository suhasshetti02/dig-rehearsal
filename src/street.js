import * as THREE from 'three';
import { makeLabel } from './labels.js';
import { mulberry32 } from './utilities.js';

// Street with layered soil, surface features, buildings and a "records silent" area.
// mats = ground and soil (slider, cut-away); extras = flat surface details that the X-ray lens must also cut.
export function buildStreet(silentZone, lines) {
  const group = new THREE.Group(), mats = [], surface = [], soil = [], extras = [];
  const clip = new THREE.Plane(new THREE.Vector3(0, 0, -1), 8); // keeps z <= constant
  const SURF = 0.9, SOIL = 0.55;
  const mat = (color, opacity, list) => {
    const m = new THREE.MeshStandardMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: [clip] });
    mats.push(m); list.push(m);
    return m;
  };
  const flat = (geom, color, x, z, y = 0.04) => {   // flat marking lying on the road
    const m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, clippingPlanes: [clip] });
    extras.push(m);
    const o = new THREE.Mesh(geom, m);
    o.rotation.x = -Math.PI / 2; o.position.set(x, y, z);
    group.add(o);
    return o;
  };

  // soil in three layers: topsoil, clay, sand
  [[0, -0.6, 0x5e4630], [-0.6, -1.6, 0x8b6b4a], [-1.6, -3, 0xb09468]].forEach(([top, bot, col]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(60, top - bot, 16), mat(col, SOIL, soil));
    m.position.y = (top + bot) / 2;
    group.add(m);
  });
  // road, footpaths and kerbs
  const road = new THREE.Mesh(new THREE.PlaneGeometry(60, 8), mat(0x2f3136, SURF, surface));
  road.rotation.x = -Math.PI / 2; road.position.y = 0.01;
  group.add(road);
  for (const z of [-6, 6]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(60, 4), mat(0xa8a49a, SURF, surface));
    p.rotation.x = -Math.PI / 2; p.position.set(0, 0.01, z);
    const k = new THREE.Mesh(new THREE.BoxGeometry(60, 0.15, 0.2), mat(0x8d8d8d, SURF, surface));
    k.position.set(0, 0.075, z > 0 ? 4.1 : -4.1);
    group.add(p, k);
  }
  for (let x = -28; x <= 28; x += 4) flat(new THREE.PlaneGeometry(1.8, 0.15), 0xffffff, x, 0, 0.03); // lane dashes

  // surface features above some utilities (manhole covers, valve and pull boxes): the evidence behind quality level C
  for (const l of lines) for (const i of [2, 6]) {
    const p = l.recorded[i];
    if (l.type === 'sewer') { flat(new THREE.CircleGeometry(0.45, 20), 0x1c1c1c, p.x, p.z, 0.05); flat(new THREE.RingGeometry(0.45, 0.55, 20), 0x777777, p.x, p.z, 0.05); }
    else flat(new THREE.PlaneGeometry(0.5, 0.5), l.color, p.x, p.z, 0.05);
  }

  // buildings along both sides (later: they depend on the utilities that serve them)
  const rng = mulberry32(3), buildings = [];
  for (const side of [-1, 1]) for (let x = -26; x <= 26; x += 7) {
    const d = 5 + rng() * 3, h = 3 + rng() * 6;
    const b = new THREE.Mesh(new THREE.BoxGeometry(5.5, h, d), new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(0.08 + rng() * 0.06, 0.12, 0.62 + rng() * 0.12) }));
    b.position.set(x, h / 2, side * (10.5 + d / 2));
    group.add(b); buildings.push(b);
  }
  // open ground around the street (a big square with a street-shaped hole)
  const outer = new THREE.Shape([new THREE.Vector2(-100, -100), new THREE.Vector2(100, -100), new THREE.Vector2(100, 100), new THREE.Vector2(-100, 100)]);
  outer.holes.push(new THREE.Path([new THREE.Vector2(-30, -8), new THREE.Vector2(-30, 8), new THREE.Vector2(30, 8), new THREE.Vector2(30, -8)]));
  const field = new THREE.Mesh(new THREE.ShapeGeometry(outer), new THREE.MeshStandardMaterial({ color: 0x7f8f6a }));
  field.rotation.x = -Math.PI / 2; field.position.y = -0.02;
  group.add(field);

  // "records silent" area: soft amber patch, border and a floating note
  const s = silentZone;
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.d), new THREE.MeshBasicMaterial({ color: 0xffc107, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
  patch.rotation.x = -Math.PI / 2; patch.position.set(s.x, 0.06, s.z);
  const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(s.x - s.w / 2, 0.07, s.z - s.d / 2), new THREE.Vector3(s.x + s.w / 2, 0.07, s.z - s.d / 2),
    new THREE.Vector3(s.x + s.w / 2, 0.07, s.z + s.d / 2), new THREE.Vector3(s.x - s.w / 2, 0.07, s.z + s.d / 2)]),
    new THREE.LineBasicMaterial({ color: 0xffc107 }));
  const note = makeLabel(1.8, 0.4);
  note.set('No utility records here');
  note.sprite.position.set(s.x, 1.4, s.z);
  group.add(patch, edge, note.sprite);

  const setSee = (on) => {             // see-through ground (X-ray) or opaque surface
    surface.forEach((m) => { m.opacity = on ? 0.25 : SURF; });
    soil.forEach((m) => { m.opacity = on ? 0.25 : SOIL; });
  };
  return { group, clip, mats, extras, setSee, buildings };
}