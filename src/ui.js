import { QUALITY } from './utilities.js';
import { queryBelief } from './belief.js';
import { describeUtilityDepth } from './labels.js';

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

export function formatUtilityCard(line, x = 0) {
  const q = queryBelief(line, x) ?? queryBelief(line, line.belief.xs[Math.floor(line.belief.xs.length / 2)]);
  const depth = describeUtilityDepth(line, q);
  return {
    title: `${line.type.toUpperCase()} · ${line.id}`,
    rows: [
      `Grade ${line.quality} (${QUALITY[line.quality].label.split(': ')[1]})`,
      depth.detail,
      `Lateral: rec. ${q.z.recorded.toFixed(2)} m · est. ${q.z.estimated.toFixed(2)} m`,
      `Positional SD: lateral ${q.z.sd.toFixed(2)} m · vertical ${q.y.sd.toFixed(2)} m`,
    ],
  };
}

export function wireUI({ overlay, clip, setOpacity, syncCutaway, shells, truths, lines, debug = false, onSelect = null, onWorkspaceChange = null }) {
  const $ = (id) => document.getElementById(id);
  const toggleBtn = $('paneltoggle');
  if (toggleBtn) {
    toggleBtn.onclick = () => {
      const hud = $('hud');
      const collapsed = hud?.classList?.toggle('collapsed');
      toggleBtn.textContent = collapsed ? 'Controls' : 'Hide';
      toggleBtn.setAttribute('aria-expanded', String(!collapsed));
    };
  }
  const presentBtn = $('presentToggle');
  if (presentBtn && toggleBtn) {
    presentBtn.onclick = () => toggleBtn.click();
  }
  const fsBtn = $('fullscreenToggle');
  if (fsBtn && typeof document !== 'undefined') {
    fsBtn.onclick = () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
      else document.exitFullscreen?.().catch(() => {});
    };
  }
  const helpBtn = $('helpToggle'), helpModal = $('helpModal'), helpClose = $('helpClose');
  if (helpBtn && helpModal) {
    helpBtn.onclick = () => { helpModal.hidden = false; };
    helpClose?.addEventListener?.('click', () => { helpModal.hidden = true; });
    helpModal?.addEventListener?.('click', (e) => { if (e.target === helpModal) helpModal.hidden = true; });
  }
  // True contextual workspace tabs: activates target section cleanly while keeping DOM state alive.
  const wsTabs = typeof document !== 'undefined' && typeof document.querySelectorAll === 'function'
    ? Array.from(document.querySelectorAll('.ws-tab'))
    : [];
  const wsSections = typeof document !== 'undefined' && typeof document.querySelectorAll === 'function'
    ? Array.from(document.querySelectorAll('#hud details[data-ws]'))
    : [];
  function selectWorkspace(ws) {
    const prev = wsTabs.find((t) => t.classList.contains('active'))?.dataset.ws ?? null;
    if (prev && prev !== ws) onWorkspaceChange?.(ws, prev);
    wsTabs.forEach((t) => {
      const active = t.dataset.ws === ws;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
    });
    wsSections.forEach((sec) => {
      sec.open = sec.dataset.ws === ws;
      if (sec.dataset.ws === ws) sec.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    });
    // Keep top-right tool chip dedicated to active tool/phase (tab highlight indicates active workspace).
  }
  wsTabs.forEach((tab) => {
    tab.onclick = () => selectWorkspace(tab.dataset.ws);
  });
  let currentOverlay = overlay, currentClip = clip, currentSetOpacity = setOpacity, currentSyncCutaway = syncCutaway;
  const setOut = (id, txt) => { const o = $(id); if (o) o.textContent = txt; };
  $('coverage').onchange = e => { currentOverlay.visible = e.target.checked; };
  $('clip').oninput = (e) => {
    const val = +e.target.value;
    currentClip.constant = val;
    setOut('clipVal', `${val.toFixed(1)} m`);
    currentSyncCutaway?.();
  };
  $('opacity').oninput = (e) => {
    const val = +e.target.value;
    currentSetOpacity(val);
    setOut('opacityVal', val.toFixed(2));
    if ($('xray')) $('xray').checked = val < 1;
  };
  $('shells').onchange = (e) => shells.forEach((s) => { s.visible = e.target.checked; });
  if (debug) {
    $('truth').parentElement.hidden = false;
    $('truth').onchange = e => truths.forEach(t => { t.visible = e.target.checked; });
  }
  const legend = $('legend');
  function renderLegend(activeId = null) {
    legend.innerHTML = lines.map((l) => {
      const hex = '#' + l.color.toString(16).padStart(6, '0');
      const mid = l.belief.xs[Math.floor(l.belief.xs.length / 2)];
      const depth = describeUtilityDepth(l, queryBelief(l, mid));
      const cls = ['legend-item', l.id === activeId ? 'active' : ''].filter(Boolean).join(' ');
      const safeId = escapeHtml(l.id);
      return `<div class="${cls}" data-id="${safeId}"><i class="${l.record.depthAvailable ? '' : 'unknown'}" style="background:${hex}"></i><span><strong>${escapeHtml(l.type.toUpperCase())}</strong> · ${safeId}${l.record.depthAvailable ? '' : ' <span class="muted-hint">(depth ?)</span>'}<span class="legend-meta">Grade ${escapeHtml(l.quality)} · ${escapeHtml(depth.short)}</span></span></div>`;
    }).join('') +
      '<div class="legend-cov"><span class="cov-chip"><i style="background:#eef2f5;border:1px solid #9ab"></i>Documented</span><span class="cov-chip"><i style="background:#ffbf45"></i>Partial</span><span class="cov-chip"><i style="background:#9663ba"></i>No local records</span></div>' +
      '<div class="legend-note">Solid core: estimated pipe · dashed guide: missing depth (assumed model path) · rings/shell: ±1.5 SD uncertainty envelope (not a formal confidence %).</div>';
    if (onSelect) {
      legend.querySelectorAll?.('.legend-item').forEach(el => {
        el.onclick = () => {
          const next = el.dataset.id === activeId ? null : el.dataset.id;
          onSelect(next);
          if (next) $('inspection')?.scrollIntoView?.({ block: 'nearest' });
        };
      });
    }
  }
  renderLegend();
  return {
    renderLegend,
    setRefs(next = {}) {
      if (next.overlay) currentOverlay = next.overlay;
      if (next.clip) currentClip = next.clip;
      if (next.setOpacity) currentSetOpacity = next.setOpacity;
      if (next.syncCutaway) currentSyncCutaway = next.syncCutaway;
    },
  };
}
