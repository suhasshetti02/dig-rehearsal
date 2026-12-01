export function wireTrenchUI(planner) {
  const $ = (id) => document.getElementById(id);
  const labels = { plan: ['Plan trench', 'Planning: click start, then end'], hole: ['Test hole', 'Click the road to dig a hole'] };
  const modes = { plan: 'trench', hole: 'hole' };
  const paint = () => { for (const k in labels) $(k).textContent = labels[k][planner.state.mode === modes[k] ? 1 : 0]; };
  const setMode = (id) => { planner.setMode(planner.state.mode === modes[id] ? null : modes[id]); paint(); };
  window.addEventListener('modechange', paint);
  $('plan').onclick = () => setMode('plan');
  $('hole').onclick = () => setMode('hole');
  $('twidth').oninput = (e) => planner.setParams({ width: +e.target.value });
  $('tdepth').oninput = (e) => planner.setParams({ depth: +e.target.value });
  $('clear').onclick = () => { planner.clear(); $('risk').innerHTML = ''; };
  planner.onResult((r) => {
    const pct = (v) => Math.round(v * 100) + '%';
    $('risk').innerHTML = `<b>Strike risk: ${pct(r.overall)}</b>` +
      r.perLine.map((l) => `<div>${l.id}: ${pct(l.p)}</div>`).join('');
  });
}