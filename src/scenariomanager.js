import { TYPES, QUALITY } from './utilities.js';
import {
  buildDefaultScenario,
  buildUtilityLine,
  clearScenarioStorage,
  exportScenarioJSON,
  importScenarioJSON,
  lineToSpec,
  parseWaypointsText,
  saveScenarioToStorage,
  validateUtilityInput,
} from './scenarioschema.js';
import { escapeHtml } from './ui.js';

const EXAMPLE_SCENARIO = {
  schemaVersion: 1,
  name: 'Example Multi-Utility Crossing',
  seed: 7,
  coverage: [
    { status: 'partial', minX: -16, maxX: -9 },
    { status: 'none', minX: 4, maxX: 12 },
  ],
  utilities: [
    {
      id: 'water-main',
      type: 'water',
      diameter: 0.3,
      depthAvailable: true,
      depth: 1.35,
      quality: 'B',
      sigma: 0.25,
      waypoints: [{ x: -28, z: 2.4 }, { x: -4, z: 1.9 }, { x: 14, z: 2.3 }, { x: 28, z: 2.5 }],
    },
    {
      id: 'trunk-sewer',
      type: 'sewer',
      diameter: 0.45,
      depthAvailable: true,
      depth: 2.15,
      quality: 'D',
      sigma: 0.8,
      waypoints: [{ x: -28, z: -2.4 }, { x: 0, z: -2.1 }, { x: 28, z: -2.6 }],
    },
    {
      id: 'hv-power',
      type: 'power',
      diameter: 0.16,
      depthAvailable: true,
      depth: 0.95,
      quality: 'C',
      sigma: 0.5,
      waypoints: [{ x: -28, z: -0.8 }, { x: -2, z: -0.2 }, { x: 28, z: -0.9 }],
    },
    {
      id: 'legacy-fibre',
      type: 'fibre',
      diameter: 0.1,
      depthAvailable: false,
      quality: 'C',
      sigma: 0.5,
      waypoints: [{ x: -28, z: 3.2 }, { x: 28, z: 3.0 }],
    },
  ],
};

export function wireScenarioManager({
  state,
  isLocked,
  onApplyScenario,
  onStartPickPath,
  onStopPickPath,
}) {
  const $ = (id) => document.getElementById(id);
  const listEl = $('scenarioList');
  const statusEl = $('scenarioStatus');
  const msgEl = $('scenarioMsg');
  const formEl = $('utilityForm');
  const editHeading = $('utilityFormTitle');
  const idInput = $('utilId');
  const typeInput = $('utilType');
  const diamInput = $('utilDiameter');
  const radiusHint = $('utilRadiusHint');
  const unknownInput = $('utilUnknownDepth');
  const depthInput = $('utilDepth');
  const depthLabel = $('utilDepthLabel');
  const gradeInput = $('utilGrade');
  const sigmaInput = $('utilSigma');
  const startXInput = $('utilStartX');
  const startZInput = $('utilStartZ');
  const endXInput = $('utilEndX');
  const endZInput = $('utilEndZ');
  const midInput = $('utilMidpoints');
  const pickBtn = $('utilPickPath');
  const addBtn = $('utilAddOpen');
  const cancelBtn = $('utilCancel');
  const saveBtn = $('utilSave');
  const exportBtn = $('scenarioExport');
  const importInput = $('scenarioImportFile');
  const importBtn = $('scenarioImportBtn');
  const exampleBtn = $('scenarioExample');
  const defaultBtn = $('scenarioDefault');

  let editingIndex = -1;
  let pendingDeleteIndex = -1;
  let pickingPath = false;
  let pickedPoints = [];

  function setMessage(text, isError = false) {
    if (!msgEl) return;
    msgEl.textContent = text || '';
    msgEl.classList.toggle('error', !!isError);
  }

  function syncDiameterHint() {
    if (!radiusHint || !diamInput) return;
    const d = Number(diamInput.value);
    radiusHint.textContent = Number.isFinite(d) && d > 0 ? `radius ${(d / 2).toFixed(3)} m` : 'invalid';
  }

  function syncDepthLabel() {
    if (!depthLabel || !unknownInput) return;
    depthLabel.textContent = unknownInput.checked ? 'Assumed model depth (m)' : 'Recorded depth (m)';
  }

  function stopPicking() {
    if (!pickingPath) return;
    pickingPath = false;
    pickedPoints = [];
    if (pickBtn) pickBtn.textContent = 'Pick path on street';
    onStopPickPath?.();
  }

  function openForm(index = -1) {
    if (isLocked()) {
      setMessage('Replay or reset the completed excavation before editing utilities.', true);
      return;
    }
    stopPicking();
    pendingDeleteIndex = -1;
    editingIndex = index;
    formEl.hidden = false;
    setMessage('');

    if (index >= 0 && state.lines[index]) {
      const spec = lineToSpec(state.lines[index]);
      editHeading.textContent = `Edit utility: ${spec.id}`;
      idInput.value = spec.id;
      typeInput.value = spec.type;
      diamInput.value = String(spec.diameter);
      unknownInput.checked = !spec.depthAvailable;
      depthInput.value = String(spec.depth);
      gradeInput.value = spec.quality;
      sigmaInput.value = String(spec.sigma);
      const first = spec.waypoints[0];
      const last = spec.waypoints.at(-1);
      startXInput.value = String(first.x);
      startZInput.value = String(first.z);
      endXInput.value = String(last.x);
      endZInput.value = String(last.z);
      const mids = spec.waypoints.slice(1, -1).map(p => `${p.x}, ${p.z}`);
      midInput.value = mids.join('; ');
    } else {
      const nextNum = state.lines.length;
      const type = 'water';
      editHeading.textContent = 'Add new utility';
      idInput.value = `${type}-${nextNum}`;
      typeInput.value = type;
      diamInput.value = String(Number((TYPES[type].radius * 2).toFixed(2)));
      unknownInput.checked = false;
      depthInput.value = String(TYPES[type].depth);
      gradeInput.value = 'C';
      sigmaInput.value = String(QUALITY.C.sigma);
      startXInput.value = '-28';
      startZInput.value = '1.2';
      endXInput.value = '28';
      endZInput.value = '1.2';
      midInput.value = '';
    }
    syncDiameterHint();
    syncDepthLabel();
    render();
  }

  function closeForm() {
    stopPicking();
    editingIndex = -1;
    formEl.hidden = true;
    setMessage('');
  }

  function persistAndApply(nextScenario, { persist = true, message = '' } = {}) {
    if (persist) {
      const payload = exportScenarioJSON({
        name: nextScenario.name,
        seed: nextScenario.seed,
        lines: nextScenario.lines,
        coverage: nextScenario.coverage,
      });
      saveScenarioToStorage(globalThis.localStorage, payload);
    } else {
      clearScenarioStorage(globalThis.localStorage);
    }
    onApplyScenario(nextScenario);
    render();
    if (message) setMessage(message, false);
  }

  function buildScenarioFromLines(lines, name = state.isCustom ? state.name : `Custom Scenario (seed ${state.seed})`) {
    return {
      name,
      seed: state.seed,
      coverage: state.coverage,
      lines,
      isCustom: true,
    };
  }

  function render() {
    const locked = isLocked();
    if (statusEl) {
      statusEl.textContent = `${state.name} · ${state.lines.length} utilit${state.lines.length === 1 ? 'y' : 'ies'} (seed ${state.seed})`;
    }
    for (const btn of [addBtn, importBtn, exampleBtn, defaultBtn]) {
      if (btn) btn.disabled = locked;
    }
    if (locked && !formEl.hidden) closeForm();

    if (!listEl) return;
    if (!state.lines.length) {
      listEl.innerHTML = '<div class="scenario-empty">No utilities in scenario. Add a utility or load a preset.</div>';
      return;
    }
    listEl.innerHTML = state.lines.map((l, i) => {
      const hex = '#' + l.color.toString(16).padStart(6, '0');
      const safeId = escapeHtml(l.id);
      const diam = (l.radius * 2).toFixed(2);
      const depth = l.record.depthAvailable ? `${(-l.recorded[0].y).toFixed(2)} m` : 'unknown depth';
      const delBtns = pendingDeleteIndex === i
        ? `<button type="button" class="danger" data-act="confirm-del" data-idx="${i}" ${locked ? 'disabled' : ''}>Confirm?</button>` +
          `<button type="button" data-act="cancel-del" data-idx="${i}">No</button>`
        : `<button type="button" data-act="del" data-idx="${i}" ${locked ? 'disabled' : ''}>Delete</button>`;
      return `<div class="sc-row">` +
        `<span class="sc-meta"><i style="background:${hex}"></i><strong>${safeId}</strong> (${escapeHtml(l.type)}, Ø${diam} m, ${depth}, Grade ${escapeHtml(l.quality)})</span>` +
        `<span class="sc-actions"><button type="button" data-act="edit" data-idx="${i}" ${locked ? 'disabled' : ''}>Edit</button>${delBtns}</span>` +
        `</div>`;
    }).join('');
  }

  if (listEl) {
    listEl.onclick = (e) => {
      const btn = e.target?.closest?.('button[data-act]');
      if (!btn) return;
      const idx = Number(btn.dataset.idx);
      const act = btn.dataset.act;
      if (act === 'edit') openForm(idx);
      else if (act === 'del') { pendingDeleteIndex = idx; render(); }
      else if (act === 'cancel-del') { pendingDeleteIndex = -1; render(); }
      else if (act === 'confirm-del') {
        if (isLocked()) { setMessage('Cannot delete utilities during excavation.', true); return; }
        const removed = state.lines[idx];
        const nextLines = state.lines.filter((_, i) => i !== idx);
        pendingDeleteIndex = -1;
        if (editingIndex === idx) closeForm();
        else if (editingIndex > idx) editingIndex--;
        persistAndApply(buildScenarioFromLines(nextLines), {
          persist: true,
          message: `Removed "${removed?.id ?? 'utility'}".`,
        });
      }
    };
  }

  if (typeInput) {
    typeInput.onchange = () => {
      if (editingIndex < 0) {
        const t = TYPES[typeInput.value];
        if (t) {
          diamInput.value = String(Number((t.radius * 2).toFixed(2)));
          depthInput.value = String(t.depth);
          if (/^(water|sewer|power|fibre)-\d+$/.test(idInput.value.trim())) {
            idInput.value = `${typeInput.value}-${state.lines.length}`;
          }
          syncDiameterHint();
        }
      }
    };
  }
  if (gradeInput) {
    gradeInput.onchange = () => {
      const q = QUALITY[gradeInput.value];
      if (q) sigmaInput.value = String(q.sigma);
    };
  }
  if (diamInput) diamInput.oninput = syncDiameterHint;
  if (unknownInput) unknownInput.onchange = syncDepthLabel;

  if (addBtn) addBtn.onclick = () => openForm(-1);
  if (cancelBtn) cancelBtn.onclick = closeForm;

  if (pickBtn) {
    pickBtn.onclick = () => {
      if (pickingPath) {
        stopPicking();
        setMessage('Path picking stopped.');
        return;
      }
      if (isLocked()) return;
      pickingPath = true;
      pickedPoints = [];
      pickBtn.textContent = 'Picking on street… (stop)';
      setMessage('Click 2 or more points along the street (from left to right) to set the path.');
      onStartPickPath?.((pt) => {
        pickedPoints.push({ x: Number(pt.x.toFixed(2)), z: Number(pt.z.toFixed(2)) });
        if (pickedPoints.length === 1) {
          startXInput.value = String(pickedPoints[0].x);
          startZInput.value = String(pickedPoints[0].z);
          setMessage(`Start set at (${pickedPoints[0].x}, ${pickedPoints[0].z}). Click end point.`);
        } else {
          const ordered = [...pickedPoints].sort((a, b) => a.x - b.x);
          startXInput.value = String(ordered[0].x);
          startZInput.value = String(ordered[0].z);
          endXInput.value = String(ordered.at(-1).x);
          endZInput.value = String(ordered.at(-1).z);
          midInput.value = ordered.slice(1, -1).map(p => `${p.x}, ${p.z}`).join('; ');
          setMessage(`Path updated (${ordered.length} points). Click more points or Save utility.`);
        }
      });
    };
  }

  if (formEl) {
    formEl.onsubmit = (e) => {
      e.preventDefault();
      if (isLocked()) {
        setMessage('Replay or reset the completed excavation before editing utilities.', true);
        return;
      }
      let midpoints = [];
      try {
        midpoints = parseWaypointsText(midInput.value);
      } catch (err) {
        setMessage(err.message, true);
        return;
      }
      const existingIds = new Set(
        state.lines.filter((_, i) => i !== editingIndex).map(l => l.id),
      );
      const raw = {
        id: idInput.value,
        type: typeInput.value,
        quality: gradeInput.value,
        diameter: diamInput.value,
        depthAvailable: !unknownInput.checked,
        depth: unknownInput.checked ? undefined : depthInput.value,
        nominalDepth: unknownInput.checked ? depthInput.value : undefined,
        sigma: sigmaInput.value,
        waypoints: [
          { x: Number(startXInput.value), z: Number(startZInput.value) },
          ...midpoints,
          { x: Number(endXInput.value), z: Number(endZInput.value) },
        ],
      };
      const res = validateUtilityInput(raw, existingIds);
      if (!res.ok) {
        setMessage(res.errors[0], true);
        return;
      }
      const idx = editingIndex >= 0 ? editingIndex : state.lines.length;
      const built = buildUtilityLine(res.spec, state.seed, idx);
      const nextLines = editingIndex >= 0
        ? state.lines.map((l, i) => (i === editingIndex ? built : l))
        : [...state.lines, built];
      const actionLabel = editingIndex >= 0 ? 'Updated' : 'Added';
      closeForm();
      persistAndApply(buildScenarioFromLines(nextLines), {
        persist: true,
        message: `${actionLabel} "${built.id}". Records are synthetic; truth is seeded from model uncertainty.`,
      });
    };
  }

  if (exportBtn) {
    exportBtn.onclick = () => {
      const payload = exportScenarioJSON({
        name: state.name,
        seed: state.seed,
        lines: state.lines,
        coverage: state.coverage,
      });
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dig-rehearsal-seed-${payload.seed}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage('Exported scenario JSON (planning records only; hidden truth excluded).');
    };
  }

  function handleImportText(text) {
    if (isLocked()) {
      setMessage('Replay or reset the completed excavation before importing a scenario.', true);
      return false;
    }
    const res = importScenarioJSON(text);
    if (!res.ok) {
      setMessage(`Import rejected: ${res.errors[0]}`, true);
      return false;
    }
    closeForm();
    persistAndApply(res.scenario, {
      persist: true,
      message: `Imported "${res.scenario.name}" (${res.scenario.lines.length} utilities). Imported records do not establish actual underground ground truth.`,
    });
    return true;
  }

  if (importBtn && importInput) {
    importBtn.onclick = () => {
      if (!isLocked()) importInput.click();
    };
    importInput.onchange = async (e) => {
      const file = e.target.files?.[0];
      importInput.value = '';
      if (!file) return;
      if (file.size > 512 * 1024) {
        setMessage('Import rejected: file exceeds 512 KB limit.', true);
        return;
      }
      const text = await file.text();
      handleImportText(text);
    };
  }

  if (exampleBtn) {
    exampleBtn.onclick = () => {
      if (isLocked()) return;
      const res = importScenarioJSON(EXAMPLE_SCENARIO);
      if (res.ok) {
        closeForm();
        persistAndApply(res.scenario, {
          persist: true,
          message: `Loaded example "${res.scenario.name}" (${res.scenario.lines.length} utilities).`,
        });
      }
    };
  }

  if (defaultBtn) {
    defaultBtn.onclick = () => {
      if (isLocked()) return;
      closeForm();
      const def = buildDefaultScenario(state.defaultSeed ?? 1);
      persistAndApply(def, {
        persist: false,
        message: `Loaded default scenario (seed ${def.seed}).`,
      });
    };
  }

  render();
  return {
    render,
    importText: handleImportText,
    setMessage,
    loadDefault: () => defaultBtn?.onclick?.(),
    loadExample: () => exampleBtn?.onclick?.(),
    loadSeed: (seed) => {
      if (isLocked()) return;
      closeForm();
      const s = buildDefaultScenario(seed);
      persistAndApply(s, { persist: false, message: `Loaded scenario (seed ${s.seed}).` });
    },
  };
}
