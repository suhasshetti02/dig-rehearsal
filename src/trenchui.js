import { footprintCoverage, coverageLabels } from './coverage.js';
import { escapeHtml } from './ui.js';
export function wireTrenchUI(planner, coverage = []) {
  const $ = (id) => document.getElementById(id);
  const labels = { plan: ['Plan trench', 'Planning: click start, then end'], hole: ['Test hole', 'Click the road to dig a hole'] };
  const modes = { plan: 'trench', hole: 'hole' };
  const paint = () => { for (const k in labels) $(k).textContent = labels[k][planner.state.mode === modes[k] ? 1 : 0]; };
  const setMode = (id) => { planner.setMode(planner.state.mode === modes[id] ? null : modes[id]); paint(); };
  window.addEventListener('modechange', paint);
  const setOut = (id, txt) => { const o = $(id); if (o) o.textContent = txt; };
  $('plan').onclick = () => setMode('plan');
  $('hole').onclick = () => setMode('hole');
  $('twidth').oninput = (e) => { setOut('twidthVal', `${(+e.target.value).toFixed(1)} m`); planner.setParams({ width: +e.target.value }); };
  $('tdepth').oninput = (e) => { setOut('tdepthVal', `${(+e.target.value).toFixed(1)} m`); planner.setParams({ depth: +e.target.value }); };
  $('clear').onclick = () => { planner.clear(); $('risk').innerHTML = ''; };
  planner.onResult((r) => {
    if (planner.calculating) {
      $('risk').textContent = 'Calculating...';
      return;
    }
    if (!r || r.revision !== planner.revision) {
      $('risk').textContent = planner.state.b
        ? 'Risk unavailable'
        : planner.state.a ? 'Select the second trench point.' : '';
      return;
    }
    const pct = (v) => Math.round(v * 100) + '%';
    const areas = footprintCoverage(coverage, planner.state).map(s => coverageLabels[s]).join(', ');
    $('risk').innerHTML = `<b>Mapped strike risk: ${pct(r.overall)}</b><div>Trench footprint: ${areas}.</div>` +
      '<div>Unmapped exposure is unquantified. A low estimate does not establish safe excavation.</div>' +
      r.perLine.map((l) => `<div>${escapeHtml(l.id)}: ${pct(l.p)}</div>`).join('');
  });
}