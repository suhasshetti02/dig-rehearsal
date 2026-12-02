import { trenchFrame, localPath, trenchContact, trenchClearance } from './geometry.js';
import { footprintCoverage } from './coverage.js';
import { queryBelief } from './belief.js';
import { CONSEQUENCE } from './voi.js';

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function evaluate(line, frame, threshold) {
  const path = localPath(line.truth, frame);
  const { clearance, segment, t } = trenchClearance(path, line.radius, frame);
  const strike = trenchContact(path, line.radius, frame);
  const kind = strike ? 'strike' : clearance <= threshold ? 'near miss' : 'clear';
  const a = line.truth[segment], b = line.truth[segment+1];
  const position = Object.fromEntries(['x','y','z'].map(k => [k,a[k]+t*(b[k]-a[k])]));
  const q = queryBelief(line,position.x);
  // Earliest excavated prefix reaching the physical or training-clearance boundary.
  let lo = 0, hi = 1;
  if (kind !== 'clear') {
    const radius = line.radius + (strike ? 0 : threshold);
    for (let i = 0; i < 32; i++) {
      const mid = (lo+hi)/2;
      if (trenchContact(path,radius,frame,0,mid*frame.L)) hi = mid; else lo = mid;
    }
  }
  return { id:line.id, type:line.type, kind, clearance, position, progress:hi,
    recordedZ:q.z.recorded, recordedY:line.record.depthAvailable ? q.y.recorded : null,
    estimatedZ:q.z.estimated, estimatedY:q.y.estimated };
}

export function createExcavation({planner, lines, holes, coverage}) {
  let phase = 'PLANNING', snapshot, outcomes, report, progress = 0, cursor = 0;
  return {
    get phase() { return phase; }, get snapshot() { return snapshot; },
    get progress() { return progress; }, get report() { return report; },
    commit(expectedRisk, threshold = 0.25) {
      if (phase !== 'PLANNING' || !Number.isFinite(threshold) || threshold < 0 ||
          !expectedRisk || planner.risk !== expectedRisk || planner.revision !== expectedRisk.revision) return false;
      const {a,b,width,depth} = planner.state;
      const trench = structuredClone({a,b,width,depth}), frame = trenchFrame(trench);
      if (!frame) return false;
      const { revision, ...risk } = expectedRisk;
      const observations = holes.observations;
      const cost = observations.reduce((sum,h) => sum+h.cost,0);
      const areas = footprintCoverage(coverage,trench);
      const expectedLoss = risk.perLine.reduce((sum,r,i) => sum+r.p*CONSEQUENCE[lines[i].type],0);
      const baseCost = cost + 0.05*frame.L;
      if (!planner.lock(expectedRisk)) return false;
      snapshot = freeze({ revision, seed:revision.seed, trench, length:frame.L, risk:structuredClone(risk),
        observations, remaining:holes.remaining, cost, threshold, coverage:areas,
        assumedDepth:lines.filter(l=>!l.record.depthAvailable).map(l=>l.id),
        baseCost, decisionLoss:baseCost+expectedLoss });
      phase = 'COMMITTED';
      return true;
    },
    start() {
      if (phase !== 'COMMITTED') return false;
      const frame = trenchFrame(snapshot.trench);
      outcomes = lines.map(l=>evaluate(l,frame,snapshot.threshold)).sort((a,b)=>a.progress-b.progress);
      phase = 'EXCAVATING';
      return true;
    },
    advance(value) {
      if (phase !== 'EXCAVATING' || !Number.isFinite(value)) return [];
      progress = Math.max(progress,Math.min(1,value));
      const fresh = [];
      while (cursor < outcomes.length && outcomes[cursor].progress <= progress) {
        const event = outcomes[cursor++];
        if (event.kind !== 'clear') fresh.push(event);
      }
      if (progress === 1) {
        const strikes = outcomes.filter(e=>e.kind==='strike');
        const near = outcomes.filter(e=>e.kind==='near miss').length;
        report = freeze({ outcomes, strikes:strikes.length, near, avoided:lines.length-strikes.length,
          realizedLoss:snapshot.baseCost+near+strikes.reduce((sum,e)=>sum+CONSEQUENCE[e.type],0) });
        phase = 'COMPLETED';
      }
      return fresh;
    },
  };
}
