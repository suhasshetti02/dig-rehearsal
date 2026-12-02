import test from 'node:test';
import assert from 'node:assert/strict';
import { trenchFrame, localPath, trenchContact, holeStation } from '../src/geometry.js';
import { generateUtilities, mulberry32 } from '../src/utilities.js';
import { estimateRisk, prepareLines } from '../src/risk.js';
import { bestPlan, CONSEQUENCE, computeVoI } from '../src/voi.js';

const trench = { a: { x: 0, z: 0 }, b: { x: 4, z: 0 }, width: 2, depth: 2 };
const frame = trenchFrame(trench);
const point = (x,y,z) => ({ x,y,z });
for (const [name, a, b, expected] of [
  ['direct crossing', point(2,-1,-3), point(2,-1,3), true],
  ['wall tangency', point(1,-1,1.1), point(2,-1,1.1), true],
  ['outside wall', point(1,-1,1.10001), point(2,-1,1.10001), false],
  ['diagonal crossing', point(-5,-4,-4), point(8,2,4), true],
  ['end cap contact', point(4.1,-1,0), point(6,-1,0), true],
  ['rounded corner miss', point(4.09,-1,1.09), point(6,-1,2), false],
  ['floor tangency', point(0,-2.1,0), point(2,-2.1,0), true],
  ['above surface', point(0,0.11,0), point(2,0.11,0), false]
]) test(name, () => assert.equal(trenchContact(localPath([a,b],frame),0.1,frame),expected));

test('hole beyond endpoint', () => {
  assert.equal(holeStation([point(0,-1,0),point(2,-1,0)],0.1,{x:4,z:0},1,2), null);
});
test('finite hole depth and rim', () => {
  const station = (y,z) => holeStation([point(-2,y,z),point(2,y,z)],0.1,{x:0,z:0},1,2);
  assert.notEqual(station(-2.1,0), null);
  assert.equal(station(-2.11,0), null);
  assert.equal(station(-2.09,1.09), null);
});
for (const [name, change] of [['zero length',{b:trench.a}],['invalid width',{width:0}],
  ['invalid depth',{depth:-1}],['nonfinite dimension',{depth:NaN}]]) {
  test(name, () => assert.equal(trenchFrame({...trench,...change}),null));
}
test('risk and VoI agree on identical seeded layouts including a rotated trench', () => {
  const lines = generateUtilities(1).lines;
  const t = {...trench, a:{x:-4,z:-2}, b:{x:3,z:-1}};
  const evaluate = () => estimateRisk(prepareLines(lines),t,300,mulberry32(5));
  const risk = evaluate();
  assert.deepEqual(risk,evaluate());
  const loss = risk.perLine.reduce((sum,line,i) => sum + line.p*CONSEQUENCE[lines[i].type],0);
  assert.ok(Math.abs(bestPlan({lines,trench:t}).currentLoss-loss)<1e-10);
});
test('seed 1 audit scenario and guidance are repeatable', async () => {
  const lines = generateUtilities(1).lines;
  const t = {a:{x:0,z:-4},b:{x:0,z:4},width:1,depth:1.5};
  assert.equal(estimateRisk(prepareLines(lines),t,400,mulberry32(42)).overall,1);
  const run = () => computeVoI({lines,trench:t});
  const result = await run();
  assert.ok(result.results.length && result.results.every(h => Number.isFinite(h.net)));
  assert.deepEqual(result,await run());
});
