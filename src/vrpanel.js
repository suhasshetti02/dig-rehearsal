import * as THREE from 'three';
import { footprintCoverage, coverageAt, coverageLabels } from './coverage.js';
import { formatMeasurementSummary } from './measurementview.js';
import { formatRiskPct, formatClearance, breakdownOutcomes, plural } from './format.js';

const fixed = n => Number(n).toFixed(2);
const percent = (n, hits = null, samples = null) => formatRiskPct(n, hits, samples);

export function createVRMenu({
  planner, holes, guidance, execution, coverage, settings, section, inspect, onSelectUtility,
  measurement, vrState, scenarios, audio, onSetMode,
}) {
  let tab = 'plan', page = 0;
  const go = name => { tab = name; page = 0; };

  function setMode(next) {
    if (next && measurement?.tool) measurement.setTool(null);
    planner.setMode(planner.state.mode === next ? null : next);
    onSetMode?.();
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('modechange'));
  }

  function view() {
    const actions = [];
    const button = (id, label, run) => actions.push({ id, label, run });
    const nav = (id, label) => button(id, label, () => go(id));
    const { run } = execution, s = run.snapshot, r = run.report, t = planner.state;
    let title, rows = [];

    if (section?.visible && planner.risk && !execution.reviewing) {
      title = 'Trench cross-section';
      button('stationBack', 'Previous station', () => section.step(-1));
      button('stationNext', 'Next station', () => section.step(1));
      button('utility', 'Highlight next utility', () => section.next());
      button('closeSection', 'Back', () => section.open(false));
      return { title, rows, actions, section };
    }

    if (run.phase === 'COMPLETED') {
      title = 'Excavation debrief';
      const b = breakdownOutcomes(r.outcomes);
      if (page === 0) rows = [
        `${plural(b.strikes, 'strike')} · ${plural(b.near, 'near miss', 'near misses')} · ${b.clear} clear`,
        `${fixed(s.length)} m × ${s.trench.width} m × ${s.trench.depth} m · ${plural(s.observations.length, 'hole')} used`,
        'Commit risk ' + percent(s.risk.overall, s.risk.anyHits, s.risk.samples),
        `Decision loss ${fixed(s.decisionLoss)} · realized loss ${fixed(r.realizedLoss)}`,
        `Threshold ${s.threshold} m · Clear = realized outcome only`,
        s.coverage.map(c => coverageLabels[c]).join(' / '),
        'Unmapped exposure is unquantified.',
      ];
      else {
        const e = r.outcomes[page - 1], p = e.position, area = coverageAt(coverage, p);
        title = e.id + ' · ' + e.kind;
        rows = [
          `At x ${fixed(p.x)} m · gap ${formatClearance(e.clearance, e.kind === 'strike')}`,
          'Lateral z / depth, metres',
          area === 'none' || area === 'outside' ? 'No local record'
            : `Record: ${fixed(e.recordedZ)} / ${e.recordedY === null ? 'unknown' : fixed(-e.recordedY)}`,
          `Estimate: ${fixed(e.estimatedZ)} / ${fixed(-e.estimatedY)}`,
          `Actual: ${fixed(p.z)} / ${fixed(-p.y)}`, coverageLabels[area],
        ];
      }
      button('prev', 'Previous', () => { page = (page + r.outcomes.length) % (r.outcomes.length + 1); });
      button('next', 'Next', () => { page = (page + 1) % (r.outcomes.length + 1); });
      if (measurement) nav('measure', 'Measure gap');
      button('replay', 'Replay this seed', () => { execution.replay(); go('plan'); });
    } else if (run.phase !== 'PLANNING') {
      title = 'Excavating · ' + percent(run.progress);
      rows = [execution.lastEvent || 'Advancing from trench start', 'Black lines reveal actual positions.'];
    } else {
      const risk = planner.risk && planner.risk.revision === planner.revision ? planner.risk : null;
      const mode = measurement?.tool ? `Measure (${measurement.tool})`
        : t.mode === 'trench' ? 'Place trench point'
        : t.mode === 'hole' ? 'Place test hole' : 'Inspect';
      const plan = risk ? `${fixed(risk.length)} × ${t.width} × ${t.depth} m · mapped risk ${percent(risk.overall, risk.anyHits, risk.samples)}`
        : t.a ? 'First point set · place the end' : 'No trench · choose Plan trench';
      const areas = risk ? footprintCoverage(coverage, t).map(c => coverageLabels[c]).join(' / ') : '';

      if (execution.reviewing) {
        title = 'Confirm excavation';
        rows = [plan, areas, 'Unmapped exposure is unquantified.', 'Confirm locks edits and starts excavation.'];
        button('cancel', 'Cancel review', () => execution.cancel('Review cancelled — trench and budget unchanged.'));
        button('confirm', 'Confirm and dig', execution.confirm);
      } else if (tab === 'measure' && measurement) {
        const card = formatMeasurementSummary(measurement.result);
        title = card ? card.title : 'Utility Measurement';
        rows = card
          ? card.rows.slice(0, 5)
          : ['Select measurement mode below, then aim trigger at pipe(s) or points.', 'Uncertainty updates live after test holes (never uses hidden truth).', `Threshold violation limit: ${fixed(measurement.threshold)} m`];
        const mTool = (id, label, toolName) => button(id, (measurement.tool === toolName ? '● ' : '') + label, () => {
          planner.setMode(null);
          measurement.setTool(toolName);
          onSetMode?.();
        });
        mTool('mPipe', 'Pipe–Pipe gap', 'pipe-pipe');
        mTool('mPoint', 'Point–Point 3D', 'point-point');
        mTool('mTrench', 'Pipe–Trench', 'pipe-trench');
        mTool('mDepth', 'Pipe depth', 'pipe-depth');
        button('mThrMinus', `Threshold ${fixed(measurement.threshold)} −`, () => measurement.setThreshold(Math.max(0, Number((measurement.threshold - 0.05).toFixed(2)))));
        button('mThrPlus', `Threshold ${fixed(measurement.threshold)} +`, () => measurement.setThreshold(Number((measurement.threshold + 0.05).toFixed(2))));
        button('mClear', 'Clear measure', () => measurement.clear());
        nav('plan', 'Back');
      } else if (tab === 'scenarios' && scenarios) {
        title = 'Scenarios (VR)';
        const list = scenarios.list?.() ?? [];
        const curName = scenarios.currentName?.() ?? 'Active scenario';
        rows = [`Current: ${curName}`, 'Select a scenario preset or saved custom dataset:'];
        list.slice(0, 6).forEach((sc, idx) => {
          button(`sc_${idx}`, sc.label, () => { scenarios.load(sc.key); go('plan'); });
        });
        nav('plan', 'Back');
      } else if (tab === 'guide') {
        title = 'Investigation guidance';
        const g = guidance.result, best = g?.results[0];
        const lossRow = g && g.bestLoss != null ? `Loss ${fixed(g.currentLoss)} → ${fixed(g.bestLoss)} · shift ${g.bestShift} m`
          : g ? `Recommended shift: ${g.bestShift} m` : 'Request guidance for the current trench.';
        rows = [plan, `Holes left: ${holes.remaining}`, guidance.busy ? 'Calculating guidance…' : lossRow];
        if (g) rows.push(best?.net > 0 ? `Top hole x ${fixed(best.x)}, z ${fixed(best.z)} · net ${fixed(best.net)}` : 'No hole exceeds its cost.');
        if (risk && !guidance.busy) button('suggest', 'Calculate', guidance.suggest);
        if (g) button('apply', 'Apply plan', guidance.apply);
        if (best?.net > 0 && holes.canDig(best)) button('dig', 'Dig top hole', guidance.dig);
        nav('plan', 'Back');
      } else if (tab === 'settings' || tab === 'view') {
        const planning = tab === 'settings';
        title = planning ? 'Plan settings' : 'Inspection & VR view';
        for (const [id, label, step] of planning
          ? [['twidth', 'Width m', .1], ['tdepth', 'Depth m', .1], ['near', 'Near miss m', .05], ['hcost', 'Hole cost', .05]]
          : [['clip', 'Cutaway', 1], ['opacity', 'Opacity', .05], ['lensr', 'Lens m', .1]]) {
          for (const sign of [-1, 1]) {
            button(id + sign, `${label} ${fixed(settings.value(id))} ${sign < 0 ? '−' : '+'}`,
              () => settings.adjust(id, sign * step));
          }
        }
        if (!planning) {
          for (const id of ['coverage', 'shells', 'xray']) {
            button(id, (id === 'xray' ? 'X-ray' : id) + ' ' + (settings.value(id) ? 'on' : 'off'), () => settings.toggle(id));
          }
          if (vrState?.cycleElevation) {
            button('vrElev', `View level: ${vrState.elevationLabel()}`, () => vrState.cycleElevation());
          }
          if (vrState?.cycleQuality) {
            button('vrQual', `Quality: ${vrState.qualityLabel()}`, () => vrState.cycleQuality());
          }
          if (audio) {
            button('vrAudio', `Audio: ${audio.muted ? 'muted' : 'on'}`, () => audio.setMuted(!audio.muted));
          }
          nav('settings', 'Plan settings');
          if (scenarios) nav('scenarios', 'Scenarios');
        }
        nav('plan', 'Back');
      } else {
        const picked = !t.mode && !measurement?.tool ? inspect?.() : null;
        if (picked) {
          title = picked.title;
          rows = picked.rows;
          button('clearSelect', 'Clear selection', () => onSelectUtility?.(null));
        } else if (measurement?.tool || measurement?.result) {
          const card = formatMeasurementSummary(measurement.result);
          title = `${mode} · ${holes.remaining} holes left`;
          rows = card ? [card.title, ...card.rows.slice(0, 2)] : [plan, 'Aim trigger at pipe(s) or street to measure.'];
        } else {
          title = mode + ' · ' + holes.remaining + ' holes left';
          rows = [plan, areas || 'Aim at a pipe or street and press trigger.', 'Grip: X-ray · Stick: teleport/turn'];
        }
        button('draw', 'Plan trench', () => setMode('trench'));
        if (holes.remaining) button('hole', 'Test hole', () => setMode('hole'));
        nav('view', 'View & settings');
        if (measurement) nav('measure', 'Measure 3D');
        if (risk || t.a) {
          nav('settings', 'Plan settings');
          if (risk) { nav('guide', 'Guidance'); button('review', 'Review commit', execution.review); }
          if (t.a) button('clear', 'Clear trench', () => planner.clear());
        }
      }
    }
    if (section && planner.risk && !execution.reviewing &&
      (run.phase !== 'PLANNING' || tab === 'plan')) button('section', 'Cross-section', () => section.open(true));
    return { title, rows, actions };
  }

  return {
    view,
    go,
    activate(id) {
      const action = view().actions.find(a => a.id === id);
      if (action) { action.run(); return true; }
      return false;
    },
  };
}

// One texture and one ray target. UV coordinates select the same rectangles that are drawn.
export function createVRPanel(menu, { maxAnisotropy = 8 } = {}) {
  const DPR = 2;
  const LOG_W = 960, LOG_H = 720;
  const canvas = document.createElement('canvas');
  canvas.width = LOG_W * DPR; canvas.height = LOG_H * DPR;
  const ctx = canvas.getContext('2d'), texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  // transparent: true ensures Three.js renders this AFTER all transparent world labels & coverage bands.
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.2, .9),
    new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 1,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }));
  mesh.renderOrder = 100; mesh.visible = false;
  let regions = [], previous = '';
  function render(hover) {
    const { title, rows, actions, section } = menu.view();
    const key = JSON.stringify([title, rows, actions.map(a => [a.id, a.label]), hover, section?.version]);
    if (key === previous) return;
    previous = key;
    ctx.setTransform?.(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#0d1d29'; ctx.fillRect(0, 0, LOG_W, LOG_H);
    ctx.strokeStyle = '#3f7696'; ctx.lineWidth = 4; ctx.strokeRect?.(2, 2, LOG_W - 4, LOG_H - 4);
    ctx.fillStyle = '#5eead4'; ctx.fillRect?.(0, 0, LOG_W, 8);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 40px "Segoe UI", system-ui, Arial, sans-serif'; ctx.fillText(title, 30, 60, 900);
    if (section) ctx.drawImage(section.canvas, 12, 76, 936, 460);

    const nRows = Math.ceil(actions.length / 2);
    const compact = nRows > 4;
    const rowStep = compact ? 54 : 78;
    const btnH = compact ? 44 : 64;
    const btnFont = compact ? '700 26px "Segoe UI", system-ui, Arial, sans-serif' : '700 31px "Segoe UI", system-ui, Arial, sans-serif';
    const textRowStep = compact ? 38 : 48;
    ctx.font = compact ? '600 26px "Segoe UI", system-ui, Arial, sans-serif' : '600 31px "Segoe UI", system-ui, Arial, sans-serif';
    ctx.fillStyle = '#eef6fa';
    rows.forEach((s, i) => ctx.fillText(s, 30, 118 + textRowStep * i, 900));

    const top = Math.max(138 + rows.length * textRowStep, 706 - nRows * rowStep);
    ctx.font = btnFont;
    regions = actions.map((a, i) => {
      const x = 24 + 460 * (i % 2), y = top + rowStep * Math.floor(i / 2);
      ctx.fillStyle = hover === a.id ? '#0e9aa7' : '#23445c';
      ctx.fillRect(x, y, 444, btnH);
      ctx.strokeStyle = hover === a.id ? '#7ee6ff' : '#437391';
      ctx.lineWidth = 2;
      ctx.strokeRect?.(x + 1, y + 1, 442, btnH - 2);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(a.label, x + 16, y + (compact ? 31 : 43), 412);
      return { id: a.id, x, y, w: 444, h: btnH };
    });
    texture.needsUpdate = true;
  }
  return {
    mesh,
    render,
    pick(uv) {
      const x = uv.x * LOG_W, y = (1 - uv.y) * LOG_H;
      return regions.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)?.id;
    },
    select: id => menu.activate(id),
    dispose() { mesh.removeFromParent(); texture.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); },
  };
}
