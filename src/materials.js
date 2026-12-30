import * as THREE from 'three';

// Heights are world metres. Clean, illustrative synthetic strata within the 3 m excavation slab.
export const strata = [
  { name: 'Topsoil', top: 0, bottom: -0.45, color: 0x735b46, pattern: 'earth', roughness: 0.96 },
  { name: 'Compacted soil', top: -0.45, bottom: -1.0, color: 0x947e68, pattern: 'compacted', roughness: 0.94 },
  { name: 'Sandy soil', top: -1.0, bottom: -1.8, color: 0xcfb488, pattern: 'sand', roughness: 0.95 },
  { name: 'Clay-rich soil', top: -1.8, bottom: -2.55, color: 0xb0785a, pattern: 'clay', roughness: 0.90 },
  { name: 'Gravel / aggregate', top: -2.55, bottom: -3, color: 0x969188, pattern: 'gravel', roughness: 0.96 },
];
export const surfaces = { asphalt: 0x3e434a, concrete: 0xc7c6bf, curb: 0xb4b3ac, marking: 0xf2f2ec };
// Dielectric matte-satin HDPE/PVC/conduit scalar roughness (paired with ~0.92-1.0 roughnessMap to prevent double-squaring!).
export const utilityFinishes = {
  water: { roughness: 0.62, metalness: 0.03, pattern: 'barrel' },
  sewer: { roughness: 0.74, metalness: 0.02, pattern: 'sewer' },
  power: { roughness: 0.66, metalness: 0.03, pattern: 'jacket' },
  fibre: { roughness: 0.58, metalness: 0.03, pattern: 'conduit' },
};
export function layerAtDepth(depth) {
  return strata.find((s) => depth < -s.bottom) ?? strata.at(-1);
}

// Deterministic hash & seamless toroidal value noise (repeatable across browser and Node tests).
function hash2(x, y, s = 0) {
  let h = Math.imul((x | 0) + 1, 374761393) + Math.imul((y | 0) + 1, 668265263) + Math.imul(s + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function tileNoise(x, y, period, s = 0) {
  const px = ((x % period) + period) % period;
  const py = ((y % period) + period) % period;
  return hash2(px, py, s);
}
function fbm(u, v, baseFreq = 8, s = 0) {
  let sum = 0, amp = 0.5, norm = 0, freq = baseFreq;
  for (let o = 0; o < 4; o++) {
    const fx = u * freq, fy = v * freq;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const n00 = tileNoise(x0, y0, freq, s + o * 17);
    const n10 = tileNoise(x0 + 1, y0, freq, s + o * 17);
    const n01 = tileNoise(x0, y0 + 1, freq, s + o * 17);
    const n11 = tileNoise(x0 + 1, y0 + 1, freq, s + o * 17);
    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    sum += (nx0 + (nx1 - nx0) * sy) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

// Smooth organic rounded pebble Voronoi distance (toroidal seamless — zero square grid artifacts!)
function pebbleField(u, v, cells = 12, s = 71) {
  const fu = u * cells, fv = v * cells;
  const cx = Math.floor(fu), cy = Math.floor(fv);
  let d1 = 9, d2 = 9, shade = 0.5;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const ix = ((cx + dx) % cells + cells) % cells;
      const iy = ((cy + dy) % cells + cells) % cells;
      const jx = hash2(ix, iy, s) * 0.72 + 0.14;
      const jy = hash2(ix, iy, s + 13) * 0.72 + 0.14;
      const px = cx + dx + jx - fu;
      const py = cy + dy + jy - fv;
      const dist = Math.hypot(px, py);
      if (dist < d1) {
        d2 = d1;
        d1 = dist;
        shade = hash2(ix, iy, s + 29);
      } else if (dist < d2) {
        d2 = dist;
      }
    }
  }
  const edge = Math.min(1, (d2 - d1) * 2.2);
  return { dome: Math.max(0, 1 - d1 * 1.45), edge, shade };
}

const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
const TEX_SIZE = isBrowser ? 256 : 64;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Clean, newly-constructed modern PBR procedural textures (instant frame-1 & offline/Node fallback).
 * Zero cracks, zero potholes, zero heavy grime, zero square/brick soil patterns.
 */
function samplePBR(kind, x, y, sz) {
  const u = x / sz, v = y / sz;
  const fine = hash2(x, y, 3);
  const f1 = fbm(u, v, 8, 1);
  const f2 = fbm(u, v, 24, 11);

  switch (kind) {
    case 'asphalt': {
      // Newly paved dense-graded charcoal asphalt: uniform base, fine aggregate micro-grain, ZERO cracks.
      const speck = (fine - 0.5) * 0.12;
      const micro = fine > 0.94 ? 0.08 : fine < 0.06 ? -0.05 : 0;
      const base = clamp01(0.86 + (f1 - 0.5) * 0.08 + (f2 - 0.5) * 0.08 + speck + micro);
      const r = base, g = base, b = clamp01(base + 0.01);
      const h = clamp01(0.5 + (f2 - 0.5) * 0.22 + speck * 1.1);
      const rough = clamp01(0.86 + (0.5 - f1) * 0.08 + (fine - 0.5) * 0.06);
      return [r, g, b, h, rough];
    }
    case 'concrete': {
      // Clean architectural concrete plaza slabs with narrow hairline joints (zero checkerboard).
      const cols = 2, rows = 4;
      const rowIdx = Math.floor(v * rows);
      const offsetU = (rowIdx % 2) * 0.25;
      const cu = ((u + offsetU) * cols) % 1;
      const cv = (v * rows) % 1;
      const edgeX = Math.min(cu, 1 - cu);
      const edgeY = Math.min(cv, 1 - cv);
      const isJoint = edgeX < 0.008 || edgeY < 0.014;
      const tileSeed = hash2(Math.floor((u + offsetU) * cols) % cols, rowIdx, 41);
      const shade = isJoint ? 0.78 : clamp01(0.92 + (tileSeed - 0.5) * 0.045 + (f2 - 0.5) * 0.04 + (fine - 0.5) * 0.03);
      return [
        shade,
        shade,
        clamp01(shade * 0.99),
        isJoint ? 0.34 : 0.52 + (f2 - 0.5) * 0.08 + (fine - 0.5) * 0.05,
        isJoint ? 0.94 : clamp01(0.82 + (f1 - 0.5) * 0.08),
      ];
    }
    case 'curb': {
      const seg = (u * 2) % 1;
      const joint = seg < 0.012 || seg > 0.988;
      const val = clamp01((joint ? 0.78 : 0.94) + (f2 - 0.5) * 0.05 + (fine - 0.5) * 0.03);
      return [val, val, clamp01(val * 0.99), joint ? 0.35 : 0.58 + (f2 - 0.5) * 0.08, joint ? 0.92 : 0.80];
    }
    case 'grass': {
      // Manicured modern urban lawn turf: fresh, soft, subtle variation.
      const patch = fbm(u, v, 6, 53);
      const r = clamp01(0.82 + (patch - 0.5) * 0.10 + (fine - 0.5) * 0.08);
      const g = clamp01(0.88 + (patch - 0.5) * 0.08 + (fine - 0.5) * 0.07);
      const b = clamp01(0.76 + (patch - 0.5) * 0.08 + (fine - 0.5) * 0.06);
      return [r, g, b, clamp01(0.42 + f2 * 0.25 + fine * 0.18), clamp01(0.90 + (fine - 0.5) * 0.08)];
    }
    case 'iron': {
      const grain = (f2 - 0.5) * 0.08 + (fine - 0.5) * 0.05;
      const ring = Math.abs(Math.hypot(u - 0.5, v - 0.5) - 0.32) < 0.02 ? 0.12 : 0;
      const base = clamp01(0.80 + grain + ring);
      return [base, base, clamp01(base * 1.02), 0.5 + grain + ring, clamp01(0.48 - ring * 0.5)];
    }
    case 'drain': {
      const bar = v > 0.12 && v < 0.88 && ((u * 9) % 1) < 0.48;
      const vCol = bar ? 0.16 : clamp01(0.84 + (f2 - 0.5) * 0.08);
      return [vCol, vCol, vCol, bar ? 0.12 : 0.80, bar ? 0.92 : 0.55];
    }
    case 'earth': {
      // Smooth organic topsoil with tiny natural granules.
      const g0 = pebbleField(u, v, 14, 17);
      const v0 = clamp01(0.76 + (f1 - 0.5) * 0.22 + (f2 - 0.5) * 0.14 + (g0.dome - 0.3) * 0.08);
      return [clamp01(v0 * 1.05), v0, clamp01(v0 * 0.89), clamp01(0.46 + (f2 - 0.5) * 0.24 + g0.dome * 0.16), 0.94];
    }
    case 'compacted': {
      // Engineered compacted road-base fill: subtle horizontal lift bands, fine aggregate.
      const band = Math.sin(v * Math.PI * 6 + f1 * 1.1) * 0.035;
      const v0 = clamp01(0.84 + (f1 - 0.5) * 0.14 + (f2 - 0.5) * 0.10 + band);
      return [clamp01(v0 * 1.03), v0, clamp01(v0 * 0.93), clamp01(0.5 + band * 1.2 + (f2 - 0.5) * 0.16), 0.89];
    }
    case 'clay': {
      // Smooth cohesive clay stratum with gentle sedimentary flow lines.
      const lamina = Math.sin((v * 5 + Math.sin(u * Math.PI * 2) * 0.25) * Math.PI) * 0.045;
      const v0 = clamp01(0.86 + lamina + (f1 - 0.5) * 0.10 + (f2 - 0.5) * 0.06);
      return [clamp01(v0 * 1.06), clamp01(v0 * 0.96), clamp01(v0 * 0.88), clamp01(0.5 + lamina * 1.3 + (f2 - 0.5) * 0.12), 0.82];
    }
    case 'sand': {
      // Fine clean geological sand bedding.
      const ripple = Math.sin((v * 8 + f1 * 1.2) * Math.PI) * 0.025;
      const grit = (fine - 0.5) * 0.09;
      const v0 = clamp01(0.90 + ripple + grit + (f2 - 0.5) * 0.06);
      return [clamp01(v0 * 1.03), v0, clamp01(v0 * 0.92), clamp01(0.5 + ripple * 1.2 + grit * 0.6), 0.92];
    }
    case 'gravel': {
      // Organic Voronoi rounded aggregate & bedding stones (ZERO square/brick grid!).
      const p1 = pebbleField(u, v, 14, 71);
      const p2 = pebbleField(u + 0.37, v + 0.19, 22, 113);
      const mix = p1.dome * 0.62 + p2.dome * 0.38;
      const shade = p1.shade * 0.6 + p2.shade * 0.4;
      const v0 = clamp01(0.66 + shade * 0.22 + (f1 - 0.5) * 0.12 + (mix - 0.35) * 0.16);
      const tint = (shade - 0.5) * 0.05;
      return [clamp01(v0 + tint), v0, clamp01(v0 - tint * 0.6), clamp01(0.28 + mix * 0.52 + p1.edge * 0.12), 0.93];
    }
    case 'barrel': {
      // Clean blue HDPE water pipe: roughnessMap near 1.0 so scalar roughness 0.62 controls dielectric response.
      const seam = u < 0.012 || (u > 0.494 && u < 0.506);
      const stripe = Math.abs(v - 0.5) < 0.020;
      const v0 = seam ? 0.82 : stripe ? 0.98 : clamp01(0.94 + (f2 - 0.5) * 0.04);
      return [v0, v0, v0, seam ? 0.68 : 0.5 + (f2 - 0.5) * 0.03, stripe ? 0.88 : clamp01(0.95 + (f2 - 0.5) * 0.05)];
    }
    case 'sewer': {
      // Clean green industrial PVC sewer pipe with soft matte-satin socket cuff shading.
      const socket = u < 0.03;
      const v0 = clamp01((socket ? 0.80 : 0.93) + (f1 - 0.5) * 0.06);
      return [v0, v0, v0, socket ? 0.72 : 0.5 + (f2 - 0.5) * 0.05, socket ? 0.92 : clamp01(0.97 + (f1 - 0.5) * 0.04)];
    }
    case 'jacket': {
      // Red electrical protective conduit with restrained corrugation & subtle warning stripe.
      const rib = Math.sin(u * Math.PI * 28) * 0.04;
      const stripe = Math.abs(v - 0.5) < 0.022;
      const v0 = stripe ? 0.76 : clamp01(0.94 + rib + (f2 - 0.5) * 0.03);
      return [v0, v0, v0, clamp01(0.5 + rib * 1.4), stripe ? 0.88 : clamp01(0.96 + rib * 0.4)];
    }
    case 'conduit': {
      // Orange HDPE telecom duct with soft dual identification stripes.
      const stripe = Math.abs(v - 0.44) < 0.016 || Math.abs(v - 0.56) < 0.016;
      const v0 = stripe ? 0.98 : clamp01(0.93 + (f2 - 0.5) * 0.03);
      return [v0, v0, v0, 0.5 + (f2 - 0.5) * 0.03, stripe ? 0.88 : clamp01(0.95 + (f2 - 0.5) * 0.04)];
    }
    case 'chevron': {
      // Crisp modern safety-orange & white reflective traffic barrier band.
      const d = (u * 3 + v * 1.5) % 1;
      const isBand = v > 0.22 && v < 0.78;
      const isWhite = isBand && d < 0.46;
      const r = isWhite ? 0.98 : 0.92;
      const g = isWhite ? 0.98 : 0.36;
      const b = isWhite ? 0.98 : 0.14;
      return [r, g, b, isWhite ? 0.54 : 0.48, isWhite ? 0.26 : 0.48];
    }
    case 'caution': {
      const d = (u * 3 + v * 3) % 1;
      const hi = d < 0.5;
      return [hi ? 0.98 : 0.18, hi ? 0.95 : 0.18, hi ? 0.88 : 0.18, 0.50, 0.40];
    }
    case 'shoring': {
      const rib = ((u * 8) % 1) < 0.35 ? 0.80 : 0.92;
      return [rib, rib, clamp01(rib * 1.02), rib, 0.58];
    }
    case 'glass': {
      // Smooth clean blue-grey architectural glass tint.
      const g0 = clamp01(0.76 + v * 0.18 + (f1 - 0.5) * 0.03);
      return [g0 * 0.86, g0 * 0.95, clamp01(g0 * 1.06), 0.50, 0.10];
    }
    case 'facade': {
      // Clean modern smooth architectural plaster (real window mullions & recesses live in street.js!).
      const plaster = clamp01(0.95 + (f1 - 0.5) * 0.04 + (f2 - 0.5) * 0.03 + (fine - 0.5) * 0.02);
      return [plaster, plaster, clamp01(plaster * 0.99), 0.50 + (f2 - 0.5) * 0.06, 0.86];
    }
    default:
      throw new Error('Unknown material pattern ' + kind);
  }
}

// Curated CC0 Poly Haven 512/768px asset mappings (all under /assets/pbr/, zero external fetch!).
const REAL_PBR_SPECS = {
  asphalt:   { base: 'clean_asphalt',     realColor: 0xd0d4da },
  concrete:  { base: 'concrete_pavement', realColor: 0xd8d6d0 },
  facade:    { base: 'plastered_wall',    realColor: null },     // keeps per-archetype architectural color tint
  earth:     { base: 'brown_mud_02',      realColor: 0xd2b89e },
  compacted: { base: 'sandy_gravel_02',   realColor: 0xd8c8b4 },
  sand:      { base: 'sand_01',           realColor: 0xe6d4b2 },
  gravel:    { base: 'sandy_gravel_02',   realColor: 0xbababa },
};

export function createSurfaceLibrary() {
  const textures = new Map(), normalTextures = new Map(), roughTextures = new Map(), bumpTextures = new Map();
  const realLoaded = new Set();
  const trackedMaterials = new Set();
  let currentTier = 'high';
  let disposed = false;

  // Restrained, natural archviz normal strengths (no exaggerated bumpiness!).
  const NORMAL_SCALES = {
    asphalt: 0.24, concrete: 0.30, curb: 0.26, grass: 0.35,
    earth: 0.65, compacted: 0.55, clay: 0.40, sand: 0.48, gravel: 0.62,
    facade: 0.18, iron: 0.30, drain: 0.72, sewer: 0.26, barrel: 0.16,
    jacket: 0.36, conduit: 0.14, shoring: 0.50, chevron: 0.14,
  };

  function buildTriplet(kind) {
    if (textures.has(kind)) return;
    const sz = TEX_SIZE;
    const albedo = new Uint8Array(sz * sz * 4);
    const rough = new Uint8Array(sz * sz * 4);
    const bump = new Uint8Array(sz * sz * 4);
    const height = new Float32Array(sz * sz);

    for (let y = 0; y < sz; y++) {
      for (let x = 0; x < sz; x++) {
        const idx = y * sz + x;
        const p = idx * 4;
        const [r, g, b, h, ro] = samplePBR(kind, x, y, sz);
        albedo[p] = Math.round(r * 255);
        albedo[p + 1] = Math.round(g * 255);
        albedo[p + 2] = Math.round(b * 255);
        albedo[p + 3] = 255;

        const rv = Math.round(clamp01(ro) * 255);
        rough[p] = rough[p + 1] = rough[p + 2] = rv;
        rough[p + 3] = 255;

        const hv = Math.round(clamp01(h) * 255);
        bump[p] = bump[p + 1] = bump[p + 2] = hv;
        bump[p + 3] = 255;
        height[idx] = h;
      }
    }

    const norm = new Uint8Array(sz * sz * 4);
    const strength = 2.0;
    const at = (ix, iy) => height[((iy + sz) % sz) * sz + ((ix + sz) % sz)];
    for (let y = 0; y < sz; y++) {
      for (let x = 0; x < sz; x++) {
        const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) -
                   (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
        const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) -
                   (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
        let nx = -dx * strength, ny = -dy * strength, nz = 1.0;
        const invLen = 1 / Math.hypot(nx, ny, nz);
        nx *= invLen; ny *= invLen; nz *= invLen;
        const p = (y * sz + x) * 4;
        norm[p] = Math.round((nx * 0.5 + 0.5) * 255);
        norm[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
        norm[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
        norm[p + 3] = 255;
      }
    }

    const wrap = (data, name, isColor) => {
      const t = new THREE.DataTexture(data, sz, sz);
      t.name = name;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = isBrowser ? 4 : 1;
      t.generateMipmaps = true;
      t.needsUpdate = true;
      return t;
    };
    textures.set(kind, wrap(albedo, kind, true));
    normalTextures.set(kind, wrap(norm, `${kind}_normal`, false));
    roughTextures.set(kind, wrap(rough, `${kind}_rough`, false));
    bumpTextures.set(kind, wrap(bump, `${kind}_bump`, false));
  }

  function applyTierToMaterial(m) {
    if (!m || m.userData.noBump) return;
    const kind = m.userData.patternKind;
    if (!kind || kind === 'glass' || kind === 'caution') return;
    const balancedKeepNormal = kind === 'asphalt' || kind === 'concrete' || kind === 'barrel' || kind === 'sewer' || kind === 'jacket' || kind === 'conduit';
    const wantNorm = currentTier === 'high' || (currentTier === 'balanced' && balancedKeepNormal);
    const wantRough = currentTier !== 'low';
    const targetNorm = wantNorm ? normalTextures.get(kind) : null;
    const targetRough = wantRough ? roughTextures.get(kind) : null;
    let changed = false;
    if (m.normalMap !== targetNorm) { m.normalMap = targetNorm; changed = true; }
    if (m.roughnessMap !== targetRough) { m.roughnessMap = targetRough; changed = true; }
    if (changed) m.needsUpdate = true;
    const baseNs = m.userData.baseNormalScale ?? 0.35;
    const ns = wantNorm ? (currentTier === 'balanced' ? baseNs * 0.65 : baseNs) : 0;
    if (m.normalScale) m.normalScale.set(ns, ns);
  }

  return {
    texture(kind) {
      buildTriplet(kind);
      return textures.get(kind);
    },
    normalTexture(kind) {
      buildTriplet(kind);
      return normalTextures.get(kind);
    },
    roughnessTexture(kind) {
      buildTriplet(kind);
      return roughTextures.get(kind);
    },
    bumpTexture(kind) {
      buildTriplet(kind);
      return bumpTextures.get(kind);
    },
    material(kind, parameters = {}) {
      const { useRealTint = true, ...rest } = parameters;
      const useDetail = rest.bumpMap !== null && kind !== 'glass' && kind !== 'caution';
      const ns = NORMAL_SCALES[kind] ?? 0.35;
      const mat = new THREE.MeshStandardMaterial({
        map: this.texture(kind),
        ...(useDetail ? {
          normalMap: this.normalTexture(kind),
          normalScale: new THREE.Vector2(ns, ns),
          roughnessMap: this.roughnessTexture(kind),
        } : {}),
        ...rest,
      });
      mat.userData.patternKind = kind;
      mat.userData.baseNormalScale = ns;
      mat.userData.useRealTint = useRealTint;
      if (realLoaded.has(kind)) {
        const spec = REAL_PBR_SPECS[kind];
        if (spec?.realColor && mat.userData.useRealTint) mat.color.setHex(spec.realColor);
      }
      trackedMaterials.add(mat);
      applyTierToMaterial(mat);
      return mat;
    },
    /**
     * Asynchronously enhances key surfaces with CC0 Poly Haven PBR textures from /assets/pbr/.
     * Zero runtime external requests; falls back silently to clean procedural textures if unavailable.
     */
    loadRealTextures(onUpdate = () => {}) {
      if (!isBrowser || typeof THREE.TextureLoader !== 'function') return Promise.resolve(0);
      const loader = new THREE.TextureLoader();
      const cacheByFile = new Map();
      const loadOne = (file, isColor) => {
        if (cacheByFile.has(file)) return cacheByFile.get(file);
        const p = new Promise((resolve) => {
          loader.load(
            `/assets/pbr/${file}`,
            (tex) => {
              if (disposed) { tex.dispose(); resolve(null); return; }
              tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
              tex.magFilter = THREE.LinearFilter;
              tex.minFilter = THREE.LinearMipmapLinearFilter;
              tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
              tex.anisotropy = currentTier === 'high' ? 8 : currentTier === 'balanced' ? 4 : 1;
              tex.generateMipmaps = true;
              tex.needsUpdate = true;
              resolve(tex);
            },
            undefined,
            () => resolve(null)
          );
        });
        cacheByFile.set(file, p);
        return p;
      };

      return Promise.all(Object.entries(REAL_PBR_SPECS).map(async ([kind, spec]) => {
        const [dTex, nTex, rTex] = await Promise.all([
          loadOne(`${spec.base}_diffuse.jpg`, true),
          loadOne(`${spec.base}_nor_gl.jpg`, false),
          loadOne(`${spec.base}_rough.jpg`, false),
        ]);
        if (disposed || !dTex) return 0;
        buildTriplet(kind);
        const oldD = textures.get(kind);
        const oldN = normalTextures.get(kind);
        const oldR = roughTextures.get(kind);
        textures.set(kind, dTex);
        if (nTex) normalTextures.set(kind, nTex);
        if (rTex) roughTextures.set(kind, rTex);
        realLoaded.add(kind);
        for (const m of trackedMaterials) {
          if (m.userData.patternKind !== kind) continue;
          m.map = dTex;
          if (spec.realColor && m.userData.useRealTint) m.color.setHex(spec.realColor);
          applyTierToMaterial(m);
          m.needsUpdate = true;
        }
        onUpdate(kind, spec.realColor);
        // Dispose superseded procedural textures only if no other kind shares the real tex instance.
        if (oldD && oldD !== dTex && ![...textures.values()].includes(oldD)) oldD.dispose();
        if (oldN && nTex && oldN !== nTex && ![...normalTextures.values()].includes(oldN)) oldN.dispose();
        if (oldR && rTex && oldR !== rTex && ![...roughTextures.values()].includes(oldR)) oldR.dispose();
        return 1;
      })).then((arr) => arr.reduce((a, b) => a + b, 0));
    },
    setQuality(tier) {
      currentTier = tier;
      const aniso = tier === 'high' ? 8 : tier === 'balanced' ? 4 : 1;
      for (const texMap of [textures, normalTextures, roughTextures]) {
        for (const t of texMap.values()) {
          if (t.anisotropy !== (isBrowser ? aniso : 1)) {
            t.anisotropy = isBrowser ? aniso : 1;
            t.needsUpdate = true;
          }
        }
      }
      for (const m of trackedMaterials) applyTierToMaterial(m);
    },
    getLoadedRealKinds() {
      return [...realLoaded];
    },
    dispose() {
      disposed = true;
      const uniq = new Set([...textures.values(), ...normalTextures.values(), ...roughTextures.values(), ...bumpTextures.values()]);
      for (const t of uniq) t.dispose();
      textures.clear(); normalTextures.clear(); roughTextures.clear(); bumpTextures.clear();
      trackedMaterials.clear();
    },
  };
}

// Project UVs in metres on each planar face, including narrow curb ends.
export function tiled(geometry, periodX = 1, periodY = periodX) {
  const { position, normal, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const top = Math.abs(normal.getY(i)) > 0.9, end = Math.abs(normal.getX(i)) > 0.9;
    uv.setXY(i, (end ? position.getZ(i) : position.getX(i)) / periodX,
      (top ? position.getZ(i) : position.getY(i)) / periodY);
  }
  return geometry;
}

export function disposeMeshes(group) {
  const geometries = new Set(), materials = new Set(), labels = new Set(), instanced = [];
  group.traverse((o) => {
    if (o.isInstancedMesh) instanced.push(o);
    if (o.geometry && !o.isSprite && !o.userData?.sharedGeom) geometries.add(o.geometry);
    const list = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of list) {
      materials.add(m);
      if (m?.map?.isCanvasTexture) labels.add(m.map);
    }
  });
  for (const inst of instanced) inst.dispose?.();
  for (const resource of [...geometries, ...materials, ...labels]) resource.dispose();
  group.clear();
  group.removeFromParent();
}