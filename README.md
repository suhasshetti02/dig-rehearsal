# DigRehearsal

**Uncertainty-aware 3D & WebXR underground utility excavation planning and rehearsal simulator with interactive inspection, Bayesian test-hole updating, Value-of-Information guidance, and custom scenario management.**

Built for *Computer Graphics and Virtual Reality (CS373IA)*, Semester VII.

> **Disclaimer:** DigRehearsal is a synthetic academic rehearsal and visualization tool. All utilities, soil strata, coverage bands, and consequence weights are synthetic models. It does not detect real underground infrastructure and must never be used to plan real-world excavations.

---

## 1. Project Overview

DigRehearsal models the decision-making challenge of excavating trenches in urban streets where buried utility records (`water`, `sewer`, `power`, `fibre`) vary in positional quality and depth completeness. Users inspect underground utilities in 3D and WebXR, drill virtual test holes to update correlated Gaussian beliefs, evaluate Value-of-Information (VoI) recommendations, compare current vs shifted trench plans, commit excavations with progressive hidden-truth reveal, and create or import custom utility scenarios.

## 2. Problem Statement

Subsurface excavation frequently suffers from utility strikes because:
- Utility records have varying positional accuracy (from rough records-only Grade D to exposed Grade A) and sometimes omit depth entirely.
- Record coverage can vary across a street corridor (`Documented`, `Partial`, `No local records`).
- Deterministic drawings hide positional uncertainty, leading planners to treat nominal lines as exact.

## 3. Main Objectives

1. Visualize buried utility records, missing-depth indicators, coverage zones, and 3D positional uncertainty envelopes in a coherent street-and-strata scene.
2. Separate **recorded**, **estimated**, **observed**, and **hidden simulation truth** paths without leaking ground truth into planning views.
3. Combine correlated Gaussian priors, Bayesian test-hole updates, Monte Carlo strike-risk estimation, and VoI guidance on shared 3D capsule-box geometry.
4. Support both desktop 3D (above-grade and below-road inspection) and WebXR immersive VR interaction.
5. Enable user-authored custom utilities and reproducible JSON scenario import/export with client-side persistence.

## 4. Features

- **3D Street & Soil Environment (v3.1 — Modern Urban Corridor):** Newly paved clean charcoal asphalt (`clean_asphalt` CC0), crisp road markings, crosswalks, curbs, hairline-joint architectural concrete footpaths (`concrete_pavement` CC0), drainage grates, manholes/service hatches, 5 contemporary building archetypes sharing 4 plaster facade materials (recessed blue-grey curtain glass, extruded mullions, glass-railed balconies, timber canopies, rooftop HVAC & solar panels, padded signage), extended continuation avenue & skyline, Y-forked layered avenue trees in kerb pits, concrete planters, timber benches, beveled Jersey barriers with reflective chevron bands, contoured parked sedans, industrial beveled mini-excavator v3.1, vertical `0.00 m → −3.00 m` engineering depth ruler, bundled `kloppenheim_06_puresky_1k.hdr` PMREM daylight sky (`Midday` / `Morning` / `Late afternoon`), and five natural synthetic soil strata backed by CC0 `brown_mud_02`, `sandy_gravel_02`, `sand_01` (with crack-free/Voronoi procedural fallback for offline & Node tests).
- **Solid & Missing-Depth Utilities:** Utility-specific PBR finishes (`water` HDPE blue w/ joint rings, `sewer` matte green PVC, `power` ribbed red conduit, `fibre` orange duct), segmented/broken geometry for missing-depth lines (`depthAvailable: false`), translucent uncertainty shells, content-sized rounded pill labels with leader lines, and click/VR selection cards.
- **Contextual Desktop UI & Inspection Modes:** 5 contextual workspace tabs (**Explore | Measure | Plan | Investigate | Excavate**); **Street**, **Side view** (cutaway), **X-ray**, **Section**, and **Reset view** presets; free orbit above and below the road (`setBelowGround`); continuous cut-away slider (`-8` to `+8 m`) with solid vertical soil cap; ground opacity slider; CAD measurements (point-to-point, pipe-to-pipe, depth, pipe-to-trench); and ellipsoid X-ray lens with depth ruler and target beacon.
- **Custom Scenario & Utility Manager:** Add, edit, and delete utilities via numeric coordinates or interactive street path picking; versioned `schemaVersion: 1` JSON import/export (planning records only, never exporting hidden truth); built-in example scenario (`examples/custom-scenario.json`); and `localStorage` persistence.
- **Risk, Test Holes & VoI Guidance:** 400-sample Monte Carlo strike-risk estimation with strict revision-checked synchronization across the top-right status strip, `#risk` panel, VoI comparison card, 3D heatmap, and VR tablet (`Calculating...` / `Risk unavailable` states prevent stale readings); up to 5 test holes per scenario with local Gaussian/Kalman updates; Value-of-Information test-hole ranking; and cyan 3D shifted-trench preview.
- **Cross-Section, Excavation & Structured Debrief:** Perpendicular 2D/3D cross-section viewer with 3D trench clearance, locked excavation confirmation, spoil berms, progressive soil reveal with **`Pause`/`Resume` and `0.5×`/`1×`/`2×` playback controls**, strike/near-miss markers, **6-KPI + clickable per-utility debrief table**, and in-session replay.
- **WebXR Support:** Single `#VRButton` entry point, adaptive underground eye height (`-1.35 − trackedY`, clamped `[-3.0, -1.8]`), dual controller ray pointers, world-space canvas VR menu (`vrpanel.js`), trigger selection/placement, grip X-ray lens, A/X mode cycling, B/Y VoI suggestion, thumbstick snap turning/teleportation, and spatial audio/haptics (`vraudio.js`).

## 5. Technology Stack

- **3D & WebXR Engine:** [Three.js](https://threejs.org/) (`^0.170.0`) (`WebGLRenderer`, `OrbitControls`, `VRButton`, custom GLSL `onBeforeCompile` lens/cutout shaders)
- **Build & Dev Server:** [Vite](https://vitejs.dev/) (`^5.4.0`)
- **Language & Runtime:** Vanilla ES Modules (JavaScript), HTML5, CSS3, Node.js (`node --test`)

## 6. System Architecture

```text
dig-rehearsal/
├─ index.html                  Application shell, 5-section HUD, and cross-section pane
├─ package.json                Dependencies (three, vite) and npm scripts
├─ README.md                   Documentation
├─ FINAL_AUDIT_REPORT.md       Comprehensive audit, validation, and readiness report
├─ examples/
│  └─ custom-scenario.json     Sample schemaVersion 1 custom scenario dataset
├─ docs/screenshots/           Captured production-build visual verification images
├─ scripts/
│  └─ validate-browser.mjs     Automated 31-step headless Chromium CDP E2E & screenshot script
├─ src/
│  ├─ main.js                  Renderer, lights, OrbitControls, presets, view indicator, loop
│  ├─ camera.js                Camera/target bounds, building collision push-out, view-state sync
│  ├─ materials.js             Strata palette, turf/facade/pipe finishes, procedural DataTextures
│  ├─ street.js                Street geometry, buildings, subbase pit floor, 4-wall skirt, cutaway cap
│  ├─ utilities.js             Seeded utility generator, quality grades D–A, utility types
│  ├─ scenarioschema.js        Scenario validation, JSON import/export, station builder, persistence
│  ├─ scenariomanager.js       Scenario & Utilities HUD editor, path picker, import/export UI
│  ├─ scenario.js              Street bounds (|x| <= 30, |z| <= 8) and sideways trench shifting
│  ├─ belief.js                Correlated Gaussian prior, Cholesky sampling, Bayesian updates
│  ├─ geometry.js              Unified 3D capsule-box and capsule-cylinder distance/contact math
│  ├─ coverage.js              Seeded coverage bands and trench footprint coverage check
│  ├─ uncertainty.js           Pipe/shell/truth/label meshes, dynamic setLines(), label decluttering
│  ├─ labels.js                CanvasTexture sprite labels and 3-state depth descriptions
│  ├─ lens.js                  Ellipsoid X-ray lens shader, depth ruler, and depth beacon
│  ├─ risk.js                  Monte Carlo mapped strike-risk estimator
│  ├─ trench.js                Trench planner state, immutable revisions, risk strip preview
│  ├─ trenchui.js              Trench DOM controls and escaped risk summary rendering
│  ├─ testholes.js             Test-hole budget, placement, hit detection, belief updates
│  ├─ voi.js                   Value-of-Information engine and sideways shift search
│  ├─ voiview.js               VoI markers, comparison card, 3D recommended-trench preview
│  ├─ crosssection.js          Exact perpendicular slice polygons and shell intersections
│  ├─ sectionview.js           2D cross-section canvas plot and translucent 3D section sheet
│  ├─ excavation.js            Locked excavation state machine, strike/near-miss evaluation, scoring
│  ├─ excavationview.js        Progressive trench soil reveal, markers, debrief, in-session replay
│  ├─ ui.js                    View controls, legend, utility cards, HTML escaping
│  ├─ vr.js                    WebXR session, controller rays, teleport, lens, picking
│  ├─ vrpanel.js               World-space interactive VR menu canvas & UV button picking
│  └─ style.css                Responsive HUD, scenario list/form, comparison, and section styles
└─ test/                       Automated Node unit/integration tests (90 tests across 16 files)
```

## 7. Data Generation and Scenario Management

- **Seeded Default Generator (`utilities.js`):** Generates 5 utilities (`water-0`, `sewer-1`, `fibre-2`, `power-3`, `fibre-4`) along `x ∈ [-28, 28]` using `mulberry32(seed)`. `fibre-4` has `depthAvailable: false` (missing recorded depth), while `quality` (`D`–`A`) independently controls positional uncertainty (`σ`).
- **Four-State Information Separation:**
  1. *Recorded:* Original synthetic map records (or omitted depth when `depthAvailable: false`).
  2. *Estimated:* Posterior mean/SD (`belief.z`, `belief.y`) shown in cores, shells, lens, and cross-section.
  3. *Observed:* Test-hole contact readings (`Δz`, `Δy`) with `0.03 m` measurement noise.
  4. *Hidden Simulation Truth:* Sampled from the prior at scenario generation; never exposed to planning risk, VoI, labels, or exported JSON, and revealed progressively only during excavation (or via `?debug=1`).
- **Custom Scenario Manager (`scenarioschema.js`, `scenariomanager.js`):** Supports adding, editing, and deleting utilities (disabled once excavation is committed), interactive street path picking, transactional JSON import/export, and `localStorage` persistence (`dig-rehearsal:scenario:v1`).

## 8. Mathematical & Simulation Models

### Gaussian Uncertainty Modelling (`belief.js`)
Each utility has independent lateral (`z`) and vertical (`y`, scaled by `0.5`) zero-mean Gaussian offset fields over control stations `xs` with exponential covariance $C(x_i, x_j) = \sigma^2 \exp(-|x_i - x_j| / \ell)$, correlation length $\ell = 10\text{ m}$, and priors by quality grade (`D: 0.80 m`, `C: 0.50 m`, `B: 0.25 m`, `A: 0.03 m`). Uncertainty shells visualize $\pm 1.5\text{ SD}$ around the estimated core (clearly presented as a visual uncertainty envelope rather than a formal confidence claim).

### Bayesian Updates (`belief.js`, `testholes.js`)
When a test hole (`radius = 1.5 m`, `depth = 3.0 m`) contacts a utility's hidden truth, noisy offsets ($\sigma_m = 0.03\text{ m}$) are observed at interpolation weights $h(x)$ and applied via exact rank-1 Kalman/Gaussian updates (`observeAxis`) with symmetry/PSD clamping. Empty test holes consume budget without altering beliefs.

### Monte Carlo Risk Estimation (`risk.js`)
Evaluates `400` deterministic-seed samples drawn via Cholesky factorization (`sampleAxis`) from the current posterior belief. Computes per-utility strike probabilities, per-segment probabilities along the trench, and the overall probability of striking **at least one** mapped utility (union across lines per sample, not additive summation). Unmapped utilities and unrecorded coverage areas remain explicitly unquantified.

### Value of Information (`voi.js`)
Evaluates candidate test-hole positions around the trench across `OUTER = 100` prior draws and `INNER = 20` posterior replanning draws across candidate sideways shifts (`-2, -1, 0, +1, +2 m`), ranking candidates by $\text{Net VoI} = \text{VoI} - \text{holeCost}$ without reading hidden `truth`.

### Collision Detection & Scoring (`geometry.js`, `excavation.js`)
Utilities are piecewise linear capsules (`radius`: water `0.12 m`, sewer `0.20 m`, power `0.08 m`, fibre `0.05 m`) tested against oriented trench boxes (`width × depth`) and cylindrical test holes using convex residual bisection (`52` iterations). Both decision loss and realized loss add investigation cost + `0.05` per trench metre + consequence weights (`water: 6`, `sewer: 4`, `fibre: 3`, `power: 9`; plus `1` per near miss for realized loss).

## 9. Computer Graphics & WebXR Integration

- **Graphics Techniques:** Bundled CC0 Poly Haven PBR maps (`clean_asphalt`, `concrete_pavement`, `plastered_wall`, `brown_mud_02`, `sandy_gravel_02`, `sand_01`) + `kloppenheim_06_puresky_1k.hdr` (`RGBELoader` → `PMREMGenerator`) with seamless `256×256` procedural fallback (`64×64` in Node tests), buried-strata overdraw culling when solid above grade, world-space planar UV tiling (`tiled`), world-Z clipping plane with moving vertical soil cap & depth ruler (`street.js`), custom GLSL fragment discard in `onBeforeCompile` for the ellipsoid X-ray lens and progressive trench soil cutout (`lens.js`), backface-culled translucent below-ground rendering (`setBelowGround`), content-sized rounded pill labels (`labels.js`) with cached building occlusion raycasting (`uncertainty.js`), and synchronized 2D/3D cross-section canvas textures (`sectionview.js`).
- **WebXR (`vr.js`, `vrpanel.js`):** Uses Three.js `VRButton` as the single XR entry control. Supports controller raycasting against the world-space `960×720` canvas menu, utilities/labels, and street plane; grip-activated X-ray lens; A/X mode cycling; B/Y VoI guidance; and thumbstick-press reference-space teleportation.

## 10. Installation & Running

### Prerequisites
- **Node.js 18+**
- A Chromium-based browser with WebGL2 enabled

### Commands
```bash
npm install
npm run dev      # Start Vite dev server (http://localhost:5173)
npm run build    # Build production bundle in dist/
npm run preview  # Preview production bundle (http://localhost:4173)
```

Query parameters:
- `?seed=2` — Load default scenario with seed `2` (bypasses `localStorage` custom scenario).
- `?debug=1` — Reveal the debug checkbox to display true utility paths during planning.

## 11. Desktop & VR Controls

### Desktop Controls
- **Orbit / Go Below Road:** Left-drag to orbit (`maxPolarAngle = 0.68π`, allowing controlled below-road inspection inside the `3 m` street corridor down to `y = -2.75 m` above the solid gravel subbase), right-drag to pan, mouse wheel to zoom (`1.0–36 m`). The view-state indicator updates automatically between above-grade presets and **Underground inspection · below grade**.
- **View Presets:** **Street**, **Side view**, **X-ray**, **Section**, and **Reset view**, plus **Cut-away**, **See-through (X-ray)**, **Opacity**, **Uncertainty shells**, **X-ray lens (mouse)**, and **Record coverage**.
- **Planning & Excavation:** **Plan trench** (click start & end on street) → adjust **Width / Depth / Near-miss** → **Inspect cross-section** → **Test hole** / **Suggest hole (VoI)** → **Apply best plan** → **Commit excavation** → **Confirm and excavate** → **Replay this seed**.
- **Scenario & Utilities:** Expand **Scenario & Utilities** to add/edit/delete utilities, pick path waypoints on the street, load the built-in example, or import/export JSON.

### VR Controls
- **Trigger:** Click VR panel button; select utility/label in Inspect mode (or section station when open); place trench/test-hole point on street.
- **Grip (hold):** Project the X-ray lens along the controller ray.
- **A / X:** Cycle interaction mode (*Inspect* → *Plan trench* → *Test hole*).
- **B / Y:** Compute Value-of-Information guidance.
- **Thumbstick Press:** Teleport on the street slab.

## 12. Custom Scenario JSON Format (`schemaVersion: 1`)

See [`examples/custom-scenario.json`](examples/custom-scenario.json) for a complete working example.

```json
{
  "schemaVersion": 1,
  "name": "Example Multi-Utility Crossing",
  "seed": 7,
  "coverage": [
    { "status": "partial", "minX": -16, "maxX": -9 },
    { "status": "none", "minX": 4, "maxX": 12 }
  ],
  "utilities": [
    {
      "id": "water-main",
      "type": "water",
      "diameter": 0.30,
      "depthAvailable": true,
      "depth": 1.35,
      "quality": "B",
      "sigma": 0.25,
      "waypoints": [
        { "x": -28, "z": 2.4 },
        { "x": -4, "z": 1.9 },
        { "x": 28, "z": 2.5 }
      ]
    }
  ]
}
```

Validation rules:
- `schemaVersion`: must be `1` (payload limit `512 KB`, `1–50` utilities).
- `id`: unique `1–40` chars (`[A-Za-z0-9][A-Za-z0-9._-]*`).
- `type`: `water | sewer | power | fibre`; `quality`: `A | B | C | D`.
- `diameter`: `0.02–1.50 m` (or `radius`); `sigma`: `0.01–2.50 m`.
- `depth`: `0.10–3.00 m` when `depthAvailable: true` (optional `nominalDepth` when `depthAvailable: false`).
- `waypoints`: `2–100` `{ x, z }` coordinates within `|x| <= 30`, `|z| <= 8`, spanning `>= 1.0 m` along `x` with `>= 0.2 m` spacing between station `x` coordinates.

## 13. Testing Instructions

```bash
# Run all 90 automated unit and integration tests
npm test
# or: node --test test/*.test.js

# Run the production build and headless Chromium E2E capture / verification suites
npm run build
node res_v2_1/tools/verify_v2_1.mjs
node res_v3/tools/capture_v3.mjs
```

## 14. Project Screenshots

Captured from the production build (`npm run build` + `vite preview`) in `docs/screenshots/`:

| View | Screenshot |
|---|---|
| Default Street View | [`docs/screenshots/01-street-view.png`](docs/screenshots/01-street-view.png) |
| Underground Side Inspection | [`docs/screenshots/02-underground-side-view.png`](docs/screenshots/02-underground-side-view.png) |
| X-Ray Visualization | [`docs/screenshots/03-xray-view.png`](docs/screenshots/03-xray-view.png) |
| Missing-Depth Inspection | [`docs/screenshots/05-missing-depth-inspection.png`](docs/screenshots/05-missing-depth-inspection.png) |
| Trench Risk & Cross-Section | [`docs/screenshots/10-cross-section.png`](docs/screenshots/10-cross-section.png) |
| VoI Recommendation & Comparison | [`docs/screenshots/08-voi-recommendation.png`](docs/screenshots/08-voi-recommendation.png) |
| Excavation Debrief | [`docs/screenshots/12-excavation-debrief.png`](docs/screenshots/12-excavation-debrief.png) |
| Custom Scenario & Added Utility | [`docs/screenshots/14-custom-utility-scene.png`](docs/screenshots/14-custom-utility-scene.png) |
| Below-Road Orbit Inspection | [`docs/screenshots/15-below-road-orbit.png`](docs/screenshots/15-below-road-orbit.png) |
| Dense 10-Utility Corridor | [`docs/screenshots/16-dense-custom-scenario.png`](docs/screenshots/16-dense-custom-scenario.png) |

## 15. Current Limitations

- **Synthetic Training Model:** Utilities, soil strata, coverage bands, and consequence weights are synthetic; unmapped third-party utilities are not modeled.
- **Station-Indexed Paths:** The Gaussian belief field parameterizes utilities as `z(x), y(x)` along strictly increasing `x` stations along the street corridor (purely north-south cross-street lines with constant `x` are rejected by validation).
- **Zero-Contact Test Holes:** Test holes that do not intersect a modeled pipe do not perform negative-evidence belief updates.
- **Main-Thread VoI:** Candidate test-hole VoI sweeps run synchronously per candidate (yielding via `setTimeout` between candidates) and can take a few seconds for long trenches.
- **VR Hardware Scope:** Automated WebXR unit tests (`test/vr.test.js`) and desktop browser fallback checks (`#VRButton`) were executed; live Immersive Web Emulator extension playback and physical VR headset testing could not be executed in this environment.

## 16. Future Scope

- Offloading Monte Carlo risk and VoI sweeps to a Web Worker for zero-jank UI during large scenarios.
- Extending the Gaussian process parameterization from `x`-indexed functions to arc-length parameterization `s` to support arbitrary 2D curves and perpendicular street crossings.
- Negative-evidence Bayesian updates when a test hole misses a utility within its cylindrical footprint.
- In-VR scenario selector to switch saved custom scenarios directly inside a headset session.
