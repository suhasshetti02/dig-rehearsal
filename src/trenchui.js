import { footprintCoverage, coverageLabels } from './coverage.js';
import { escapeHtml } from './ui.js';
import { formatRiskPct } from './format.js';
export function wireTrenchUI(planner, coverage = []) {
  const $ = (id) => document.getElementById(id);
  const labels = { plan: ['Plan trench', 'Planning: click start, then end'], hole: ['Test hole', 'Click the road to dig a hole'] };
  const modes = { plan: 'trench', hole: 'hole' };
  const paint = () => { for (const k in labels) $(k).textContent = labels[k][planner.state.mode === modes[k] ? 1 : 0]; };
  const setMode = (id) => {
    planner.setMode(planner.state.mode === modes[id] ? null : modes[id]);
    paint();
    window.dispatchEvent(new Event('modechange'));
  };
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
    const areas = footprintCoverage(coverage, planner.state).map(s => coverageLabels[s]).join(', ');
    const n = r.samples ?? null;
    const rawUnion = (n && r.anyHits != null)
      ? `${r.anyHits} ${r.anyHits === 1 ? 'hit' : 'hits'} in ${n} simulated layouts`
      : '';
    const legendHtml =
      '<div class="seg-legend"><span class="seg-bar"></span>' +
      '<span>Segment hit rate: 0% → 100% (union above = ≥1 mapped hit anywhere in trench)</span></div>';
    $('risk').innerHTML = `<b>Mapped strike risk: ${formatRiskPct(r.overall, r.anyHits, n)}</b>` +
      (rawUnion ? `<div class="raw-count">${rawUnion}</div>` : '') +
      legendHtml +
      `<div>Trench footprint: ${areas}.</div>` +
      '<div>Unmapped exposure is unquantified. Estimated probabilities cannot declare a trench safe or clear.</div>' +
      r.perLine.map((l) => {
        const hitTxt = (n && l.hits != null) ? ` (${l.hits}/${n})` : '';
        return `<div>${escapeHtml(l.id)}: ${formatRiskPct(l.p, l.hits, n)}${hitTxt}</div>`;
      }).join('');
  });
}