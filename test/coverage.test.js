import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { coverageAt, footprintCoverage } from '../src/coverage.js';
import { generateUtilities, mulberry32 } from '../src/utilities.js';
import { wireTrenchUI } from '../src/trenchui.js';
import { buildStreet } from '../src/street.js';
import { wireUI } from '../src/ui.js';
import { createLens } from '../src/lens.js';
import { prepareLines, estimateRisk } from '../src/risk.js';

const { lines, coverage } = generateUtilities(1);
const trench = { a:{x:5.5,z:-2}, b:{x:5.5,z:2}, width:1, depth:1.5 };
function dom(t) {
  const elements = new Map();
  globalThis.document = {
    createElement: () => ({ getContext: () => ({ clearRect(){},fillRect(){},fillText(){} }) }),
    getElementById(id) { if (!elements.has(id)) elements.set(id, {}); return elements.get(id); },
  };
  globalThis.window = new EventTarget();
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  return document.getElementById;
}
test('documented B record, incomplete fibre and uncertain sewer have independent scope and quality', () => {
  assert.equal(lines[2].quality,'B');
  assert.equal(lines[2].record.depthAvailable,true);
  assert.equal(lines[4].record.depthAvailable,false);
  assert.ok(lines[4].record.synthetic);
  assert.equal(lines[1].record.depthAvailable,true);
  assert.ok(lines[1].sigma > lines[2].sigma);
});
test('coverage repeats per seed and includes exact band boundaries', () => {
  assert.deepEqual(generateUtilities(1).coverage,coverage);
  assert.notDeepEqual(generateUtilities(2).coverage,coverage);
  for (const {status,minX,maxX} of coverage) {
    for (const x of [minX,(minX+maxX)/2,maxX]) assert.equal(coverageAt(coverage,{x,z:8}),status);
    assert.equal(coverageAt(coverage,{x:maxX+0.001,z:0}),'documented');
  }
  assert.equal(coverageAt(coverage,{x:0,z:8.1}),'outside');
  assert.deepEqual(footprintCoverage(coverage,trench),['none']); // width touches band
});
test('lens reports missing depth and modeled continuation without assigning recorded depth', t => {
  dom(t);
  let text;
  const lens = createLens([],new Scene(),coverage,value => { text=value; });
  lens.setLines([lines[4]]);
  lens.show(lines[4].recorded[4]);
  assert.match(text,/Recorded depth unknown/);
  assert.doesNotMatch(text,/depth [0-9]/i);
  lens.show({x:7,z:-1});
  assert.match(text,/No local records.*Model continuation only/);
  assert.doesNotMatch(text,/Record z|Recorded depth/);
  lens.show({x:7,z:7});
  assert.match(text,/Unmapped exposure unknown/);
});
test('toggling actual overlay leaves mapped collisions and footprint warning intact', t => {
  const get = dom(t), street = buildStreet(coverage,lines);
  wireUI({...street,lines,shells:[],truths:[]});
  const risk = () => estimateRisk(prepareLines(lines),trench,40,mulberry32(42));
  const before = risk();
  get('coverage').onchange({target:{checked:false}});
  assert.equal(street.overlay.visible,false);
  assert.deepEqual(risk(),before);
  let render;
  wireTrenchUI({state:trench,onResult(fn){render=fn;}},coverage);
  render({...before,overall:0});
  assert.match(get('risk').innerHTML,/Mapped strike risk: 0%.*No local records.*Unmapped exposure is unquantified/);
});
