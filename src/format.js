// Shared precision formatters for desktop and WebXR risk, clearance, and debrief displays.

export function formatRiskPct(p, hits = null, samples = null) {
  const validCount = Number.isInteger(hits) && Number.isInteger(samples) && samples > 0;
  const pNum = (p === null || p === undefined || p === '') ? NaN : Number(p);
  const countMatches = validCount && Number.isFinite(pNum) && Math.abs(pNum - hits / samples) < 1e-9;
  const prob = Number.isFinite(pNum) ? pNum : validCount ? hits / samples : NaN;
  if (!Number.isFinite(prob)) return 'n/a';
  if ((countMatches && hits === 0) || prob <= 0) return '0%';
  if ((countMatches && hits === samples) || prob >= 1) return '100%';
  const pct = prob * 100;
  if (pct < 0.01) return '<0.01%';
  if (pct > 99.99) return '>99.99%';
  if (Math.abs(pct - Math.round(pct)) < 1e-6) return `${Math.round(pct)}%`;
  if (Math.abs(pct * 10 - Math.round(pct * 10)) < 1e-6) return `${pct.toFixed(1)}%`;
  return `${pct.toFixed(2)}%`;
}

export function riskDeltaPP(currP, recP) {
  const c = Number(currP), r = Number(recP);
  if (!Number.isFinite(c) || !Number.isFinite(r)) return null;
  return (r - c) * 100;
}

export function formatRiskDelta(currP, recP) {
  const raw = riskDeltaPP(currP, recP);
  if (raw === null) return '';
  const sign = raw < 0 ? '\u2212' : '+';
  const abs = Math.abs(raw);
  // Symmetric half-away-from-zero; keep 2 decimals when exact hundredths exist (e.g. -99.75 pp) so curr + delta = rec.
  const r2 = Math.round((abs + 1e-12) * 100) / 100;
  if (r2 === 0) return '0 pp';
  if (Math.abs(r2 - Math.round(r2)) < 1e-6) return `${sign}${Math.round(r2)} pp`;
  if (Math.abs(r2 * 10 - Math.round(r2 * 10)) < 1e-6) return `${sign}${r2.toFixed(1)} pp`;
  return `${sign}${r2.toFixed(2)} pp`;
}

export function formatClearance(clearance, isStrike = false) {
  if (isStrike) return 'Contact';
  const c = Number(clearance);
  if (!Number.isFinite(c)) return 'n/a';
  if (c <= 0) return 'Contact';
  if (c < 0.005) return '<0.01 m';
  return `${c.toFixed(2)} m`;
}

export function formatClearanceDetail(clearance, isStrike = false) {
  if (isStrike) return 'Contact (0.0 mm)';
  const c = Number(clearance);
  if (!Number.isFinite(c)) return 'n/a';
  if (c <= 0) return 'Contact (0.0 mm)';
  if (c < 0.005) return `<0.01 m (${(c * 1000).toFixed(1)} mm)`;
  return `${c.toFixed(2)} m`;
}

export function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function breakdownOutcomes(outcomes = []) {
  let strikes = 0, near = 0, clear = 0;
  for (const e of outcomes) {
    if (e.kind === 'strike') strikes++;
    else if (e.kind === 'near miss') near++;
    else if (e.kind === 'clear') clear++;
  }
  return { strikes, near, clear, total: strikes + near + clear };
}
