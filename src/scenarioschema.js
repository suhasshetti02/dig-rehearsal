import { TYPES, QUALITY, mulberry32, generateUtilities } from './utilities.js';
import { makeBelief, sampleAxis } from './belief.js';
import { offsetPath } from './geometry.js';
import { createCoverage } from './coverage.js';
import { onStreet } from './scenario.js';

export const SCHEMA_VERSION = 1;
export const MAX_IMPORT_BYTES = 512 * 1024;
export const MAX_UTILITIES = 50;
export const MAX_WAYPOINTS = 100;
export const STORAGE_KEY = 'dig-rehearsal:scenario:v1';

const VALID_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const BAND_COLORS = { documented: 0xeef2f5, partial: 0xffbf45, none: 0x9663ba };
const MAX_STATION_STEP = 7.0;

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function parseWaypointsText(text) {
  if (typeof text !== 'string' || !text.trim()) return [];
  const parts = text.split(/[;\n]+/).map(s => s.trim()).filter(Boolean);
  return parts.map((part, idx) => {
    const coords = part.split(',').map(v => v.trim());
    if (coords.length !== 2 || coords[0] === '' || coords[1] === '') {
      throw new RangeError(`Waypoint ${idx + 1} must be formatted as "x, z"`);
    }
    const x = Number(coords[0]), z = Number(coords[1]);
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      throw new RangeError(`Waypoint ${idx + 1} has non-numeric coordinates`);
    }
    return { x, z };
  });
}

export function buildStations(waypoints) {
  const ordered = [...waypoints].sort((a, b) => a.x - b.x);
  const pts = [];
  for (let i = 0; i < ordered.length - 1; i++) {
    const a = ordered[i], b = ordered[i + 1];
    const steps = Math.max(1, Math.ceil((b.x - a.x) / MAX_STATION_STEP));
    for (let s = 0; s < steps; s++) {
      const f = s / steps;
      pts.push({
        x: Number((a.x + (b.x - a.x) * f).toFixed(4)),
        z: Number((a.z + (b.z - a.z) * f).toFixed(4)),
      });
    }
  }
  const last = ordered.at(-1);
  pts.push({ x: Number(last.x.toFixed(4)), z: Number(last.z.toFixed(4)) });
  return pts;
}

export function validateUtilityInput(raw, existingIds = new Set()) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['Utility entry must be a JSON object.'] };
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id || !VALID_ID.test(id)) {
    errors.push('Utility ID must be 1-40 characters using letters, numbers, ".", "_" or "-".');
  } else if (existingIds.has(id)) {
    errors.push(`Utility ID "${id}" already exists in this scenario.`);
  }

  const type = raw.type;
  if (!Object.prototype.hasOwnProperty.call(TYPES, type)) {
    errors.push(`Unsupported utility type "${String(type)}". Expected water, sewer, power or fibre.`);
  }

  const quality = raw.quality;
  if (!Object.prototype.hasOwnProperty.call(QUALITY, quality)) {
    errors.push(`Unsupported quality grade "${String(quality)}". Expected A, B, C or D.`);
  }

  let diameter = raw.diameter;
  if (diameter === undefined && raw.radius !== undefined) {
    diameter = Number(raw.radius) * 2;
  } else {
    diameter = Number(diameter);
  }
  if (!Number.isFinite(diameter) || diameter < 0.02 || diameter > 1.5) {
    errors.push('Diameter must be between 0.02 m and 1.50 m.');
  }

  const depthAvailable = typeof raw.depthAvailable === 'boolean' ? raw.depthAvailable : true;
  const fallbackDepth = TYPES[type]?.depth ?? 1.0;
  let depth = fallbackDepth;
  if (depthAvailable) {
    depth = Number(raw.depth);
    if (!Number.isFinite(depth) || depth < 0.1 || depth > 3.0) {
      errors.push('Recorded depth must be between 0.10 m and 3.00 m.');
    }
  } else if (raw.nominalDepth !== undefined && raw.nominalDepth !== null && raw.nominalDepth !== '') {
    depth = Number(raw.nominalDepth);
    if (!Number.isFinite(depth) || depth < 0.1 || depth > 3.0) {
      errors.push('Assumed nominal model depth must be between 0.10 m and 3.00 m.');
    }
  }

  const defaultSigma = QUALITY[quality]?.sigma ?? 0.5;
  const sigma = raw.sigma === undefined || raw.sigma === null || raw.sigma === ''
    ? defaultSigma
    : Number(raw.sigma);
  if (!Number.isFinite(sigma) || sigma < 0.01 || sigma > 2.5) {
    errors.push('Positional uncertainty (sigma) must be between 0.01 m and 2.50 m.');
  }

  const waypoints = Array.isArray(raw.waypoints) ? raw.waypoints : [];
  if (waypoints.length < 2 || waypoints.length > MAX_WAYPOINTS) {
    errors.push(`Waypoints must contain between 2 and ${MAX_WAYPOINTS} coordinates.`);
  } else {
    const pts = [];
    for (let i = 0; i < waypoints.length; i++) {
      const p = waypoints[i];
      if (!p || typeof p !== 'object' || !Number.isFinite(Number(p.x)) || !Number.isFinite(Number(p.z))) {
        errors.push(`Waypoint ${i + 1} must have finite numeric x and z coordinates.`);
        break;
      }
      const pt = { x: Number(p.x), z: Number(p.z) };
      if (!onStreet(pt)) {
        errors.push(`Waypoint ${i + 1} (${pt.x}, ${pt.z}) is outside the street bounds (|x| <= 30, |z| <= 8).`);
        break;
      }
      pts.push(pt);
    }
    if (pts.length === waypoints.length) {
      const sorted = [...pts].sort((a, b) => a.x - b.x);
      if (sorted.at(-1).x - sorted[0].x < 1.0) {
        errors.push('Utility path must span at least 1.0 m along the street (x axis).');
      }
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].x - sorted[i - 1].x < 0.2) {
          errors.push('Utility waypoints must have distinct x coordinates (at least 0.2 m apart) to form a valid station profile.');
          break;
        }
      }
    }
  }

  if (errors.length) return { ok: false, errors };
  const normalizedWaypoints = [...waypoints]
    .map(p => ({ x: Number(p.x), z: Number(p.z) }))
    .sort((a, b) => a.x - b.x);
  return {
    ok: true,
    spec: {
      id,
      type,
      quality,
      diameter: Number(diameter.toFixed(4)),
      radius: Number((diameter / 2).toFixed(4)),
      depthAvailable,
      depth: Number(depth.toFixed(4)),
      sigma: Number(sigma.toFixed(4)),
      waypoints: normalizedWaypoints,
    },
  };
}

export function buildUtilityLine(spec, seed = 1, index = 0) {
  const t = TYPES[spec.type];
  const stations = buildStations(spec.waypoints);
  const xs = stations.map(p => p.x);
  const recorded = stations.map(p => ({ x: p.x, y: -spec.depth, z: p.z }));
  const belief = makeBelief(xs, spec.sigma);
  const r = mulberry32((Number(seed) ^ hashString(`${spec.id}#${index}`)) >>> 0);
  const dz = sampleAxis(belief.z, r), dy = sampleAxis(belief.y, r);
  const truth = offsetPath(recorded, dz, dy);
  return {
    record: { synthetic: true, depthAvailable: spec.depthAvailable },
    id: spec.id,
    type: spec.type,
    name: t.name,
    quality: spec.quality,
    sigma: spec.sigma,
    radius: spec.radius,
    color: t.color,
    recorded,
    truth,
    belief,
    waypoints: spec.waypoints.map(p => ({ ...p })),
  };
}

export function lineToSpec(line) {
  const waypoints = Array.isArray(line.waypoints) && line.waypoints.length >= 2
    ? line.waypoints.map(p => ({ x: Number(p.x.toFixed(4)), z: Number(p.z.toFixed(4)) }))
    : line.recorded.map(p => ({ x: Number(p.x.toFixed(4)), z: Number(p.z.toFixed(4)) }));
  return {
    id: line.id,
    type: line.type,
    quality: line.quality,
    diameter: Number((line.radius * 2).toFixed(4)),
    radius: line.radius,
    depthAvailable: line.record.depthAvailable,
    depth: Number((-line.recorded[0].y).toFixed(4)),
    sigma: line.sigma,
    waypoints,
  };
}

export function exportScenarioJSON({ name = 'DigRehearsal Scenario', seed = 1, lines = [], coverage = [] }) {
  return {
    schemaVersion: SCHEMA_VERSION,
    name: String(name || 'DigRehearsal Scenario').slice(0, 80),
    seed: Number.isInteger(seed) && seed >= 0 ? seed : 1,
    coverage: coverage.map(b => ({
      status: b.status,
      minX: Number(b.minX),
      maxX: Number(b.maxX),
    })),
    utilities: lines.map((l) => {
      const spec = lineToSpec(l);
      const out = {
        id: spec.id,
        type: spec.type,
        diameter: spec.diameter,
        depthAvailable: spec.depthAvailable,
        quality: spec.quality,
        sigma: spec.sigma,
        waypoints: spec.waypoints,
      };
      if (spec.depthAvailable) out.depth = spec.depth;
      else if (Math.abs(spec.depth - (TYPES[spec.type]?.depth ?? spec.depth)) > 1e-6) {
        out.nominalDepth = spec.depth;
      }
      return out;
    }),
  };
}

function validateCoverage(rawCoverage, seed) {
  if (rawCoverage === undefined) return { ok: true, coverage: createCoverage(seed) };
  if (!Array.isArray(rawCoverage) || rawCoverage.length > 20) {
    return { ok: false, errors: ['Coverage must be an array of at most 20 bands.'] };
  }
  const bands = [];
  for (let i = 0; i < rawCoverage.length; i++) {
    const b = rawCoverage[i];
    if (!b || typeof b !== 'object') return { ok: false, errors: [`Coverage band ${i + 1} must be an object.`] };
    if (!['partial', 'none'].includes(b.status)) {
      return { ok: false, errors: [`Coverage band ${i + 1} status must be "partial" or "none".`] };
    }
    const minX = Number(b.minX), maxX = Number(b.maxX);
    if (!Number.isFinite(minX) || !Number.isFinite(maxX) || minX < -30 || maxX > 30 || minX >= maxX) {
      return { ok: false, errors: [`Coverage band ${i + 1} bounds must satisfy -30 <= minX < maxX <= 30.`] };
    }
    bands.push({ status: b.status, minX, maxX, color: BAND_COLORS[b.status] });
  }
  return { ok: true, coverage: bands };
}

export function importScenarioJSON(input) {
  let raw = input;
  if (typeof input === 'string') {
    if (input.length > MAX_IMPORT_BYTES) {
      return { ok: false, errors: [`Scenario file exceeds maximum allowed size (${MAX_IMPORT_BYTES} bytes).`] };
    }
    try {
      raw = JSON.parse(input);
    } catch (err) {
      return { ok: false, errors: [`Invalid JSON syntax: ${err.message}`] };
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['Scenario JSON root must be an object.'] };
  }
  if (raw.schemaVersion !== SCHEMA_VERSION) {
    return { ok: false, errors: [`Unsupported schemaVersion "${String(raw.schemaVersion)}". Expected ${SCHEMA_VERSION}.`] };
  }
  const seed = raw.seed === undefined ? 1 : Number(raw.seed);
  if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647) {
    return { ok: false, errors: ['Scenario seed must be a non-negative 32-bit integer.'] };
  }
  const name = typeof raw.name === 'string' && raw.name.trim()
    ? raw.name.trim().slice(0, 80)
    : `Custom Scenario (seed ${seed})`;

  const covRes = validateCoverage(raw.coverage, seed);
  if (!covRes.ok) return covRes;

  if (!Array.isArray(raw.utilities) || raw.utilities.length < 1 || raw.utilities.length > MAX_UTILITIES) {
    return { ok: false, errors: [`Scenario must contain between 1 and ${MAX_UTILITIES} utilities.`] };
  }

  const seen = new Set();
  const specs = [];
  const errors = [];
  for (let i = 0; i < raw.utilities.length; i++) {
    const res = validateUtilityInput(raw.utilities[i], seen);
    if (!res.ok) {
      errors.push(...res.errors.map(e => `Utility #${i + 1}: ${e}`));
    } else {
      seen.add(res.spec.id);
      specs.push(res.spec);
    }
  }
  if (errors.length) return { ok: false, errors };

  const lines = specs.map((spec, idx) => buildUtilityLine(spec, seed, idx));
  return {
    ok: true,
    scenario: { name, seed, coverage: covRes.coverage, specs, lines, isCustom: true },
  };
}

export function buildDefaultScenario(seed = 1) {
  const { lines, coverage } = generateUtilities(seed);
  return {
    name: `Default Street (seed ${seed})`,
    seed,
    coverage,
    lines,
    isCustom: false,
  };
}

export function saveScenarioToStorage(storage, payload) {
  if (!storage?.setItem) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadScenarioFromStorage(storage) {
  if (!storage?.getItem) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const res = importScenarioJSON(raw);
    return res.ok ? res.scenario : null;
  } catch {
    return null;
  }
}

export function clearScenarioStorage(storage) {
  if (!storage?.removeItem) return false;
  try {
    storage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
