# Dig Rehearsal

**Uncertainty-aware 3D & WebXR underground utility excavation simulator with interactive inspection, Bayesian test-hole updates, and Value-of-Information guidance.**

A browser-based 3D and WebXR rehearsal environment built with Three.js and Vite for planning trenches around buried utilities (`water`, `sewer`, `power`, `fibre`). Users inspect utility records, reliability grades, and record coverage bands, explore underground infrastructure via cutaway, side-view, X-ray, and vertical cross-section tools, dig virtual test holes that update correlated Gaussian beliefs, compare Value-of-Information (VoI) trench recommendations, and commit excavations with progressive reveal and debrief scoring.

Project for *Computer Graphics and Virtual Reality (CS373IA)*, Semester VII.

> **Disclaimer:** This is a synthetic rehearsal and research visualization tool. It does not detect real-world utilities and must not be used to make real excavation decisions. Field verification and professional utility locating are always required.

---

## Table of Contents

- [Key Capabilities](#key-capabilities)
- [Quick Start](#quick-start)
- [Desktop Controls & Viewing Modes](#desktop-controls--viewing-modes)
- [VR Controls & Workflow](#vr-controls--workflow)
- [Simulation & Mathematical Model](#simulation--mathematical-model)
- [Project Structure](#project-structure)
- [Testing & Build](#testing--build)
- [Known Limitations](#known-limitations)

---

## Key Capabilities

| Area | Implemented Features |
|---|---|
| **3D Street & Soil Environment** | Asphalt road with markings, gutters, crosswalks, curbs, sidewalks, drainage grates, manholes, grounded buildings, and five synthetic teaching soil strata (`Topsoil`, `Compacted soil`, `Sandy soil`, `Clay-rich soil`, `Gravel / aggregate`) with procedural `128×128` textures. |
| **Solid Utilities & Identification** | Solid cylindrical pipe/cable meshes (`water`, `sewer`, `power`, `fibre`), broken core for missing-depth records (`fibre-4`), translucent uncertainty shells, staggered distance-aware world-space labels with leader lines, and click/controller selection cards. |
| **Viewing & Inspection Modes** | Four camera presets (**Street**, **Side view**, **X-ray**, **Section**) + **Reset view**, continuous cut-away slice with solid vertical soil cap, ground opacity slider, mouse/controller X-ray lens with depth ruler, and interactive 2D/3D vertical cross-section. |
| **Uncertainty & Test Holes** | Correlated Gaussian lateral/vertical belief model (`belief.js`), quality grades `D`–`A`, color-coded clickable test-hole markers (up to 5 per scenario), and local Kalman/Gaussian updates on utility contact. |
| **Risk & Value-of-Information (VoI)** | Monte Carlo strike-risk estimation (`400` samples), VoI candidate test-hole ranking, before-and-after **Apply Best Plan** comparison card + 3D cyan recommended-trench preview, and stale-revision protection. |
| **Excavation & Debrief** | Lockable commitment workflow, 5-second progressive soil removal and hidden-truth reveal, strike/near-miss markers and consequence messages, decision vs realized loss scoring, and deterministic replay. |
| **WebXR Support** | Single `#VRButton` entry point, dual controller ray pointers, trigger selection/placement, grip X-ray lens, A/X mode cycling, B/Y VoI suggestion, thumbstick teleportation, and world-space interactive VR panel. |

---

## Quick Start

### Prerequisites
- **Node.js 18+** (`node -v`)
- A **Chromium-based browser** (Chrome, Chromium, Edge, Brave) with WebGL2 enabled
- Optional for VR testing without a headset: **Immersive Web Emulator** browser extension

### Installation & Commands

```bash
git clone https://github.com/suhasshetti02/dig-rehearsal.git
cd dig-rehearsal
npm install
npm run dev      # Start development server (default: http://localhost:5173)
```

Other npm scripts:

```bash
npm run build    # Production bundle in dist/
npm run preview  # Serve the production build locally
```

Query parameters:
- `?seed=2` — Generate a different seeded street layout (e.g., `http://localhost:5173/?seed=2`).
- `?debug=1` — Expose the debug checkbox to toggle true utility paths during planning.

---

## Desktop Controls & Viewing Modes

The collapsible left control panel (`Hide` / `Controls`) groups all tools into four sections plus a persistent risk/coverage banner:

### 1. View & Inspection
- **Camera Presets**:
  - **Street**: Default above-grade street overview with orbit bounds preventing accidental clipping below ground.
  - **Side view**: Slices the foreground (`clip = -4.2 m`) and frames the vertical 5-layer soil cutaway wall and all five solid cylindrical utilities by depth.
  - **X-ray**: Elevated see-through ground view (`opacity = 0.25`) with muted soil and faint coverage bands.
  - **Section**: Opens the interactive cross-section view (enabled once a trench is planned) and frames the trench station.
  - **Reset view**: Restores default Street overview settings.
- **Sliders & Toggles**: **Cut-away** (`-8` to `+8 m`), **See-through (X-ray)**, **Opacity**, **Uncertainty shells**, **X-ray lens (mouse)** + **Lens size**, and **Record coverage**.
- **Interactive Selection**: Click any pipe, floating label, test-hole marker, or legend item to highlight it and open its compact inspection card in the HUD.

### 2. Trench Planning
- Click **Plan trench**, then click two points on the street slab (`|x| ≤ 30 m`, `|z| ≤ 8 m`).
- Adjust **Width (m)** (`0.6–2.0 m`), **Depth (m)** (`0.5–3.0 m`), and **Near-miss clearance (m)** (`0.25 m` default).
- Click **Inspect cross-section** to inspect the perpendicular slice along any trench station, toggle the **3D plane**, and read 3D surface-to-trench clearance.

### 3. Risk & Guidance
- Click **Test hole** to place up to 5 investigation holes (budget `5`). Holes contacting a utility update its belief locally.
- Click **Suggest hole (VoI)** to rank candidate hole positions and compute the best sideways shift (`-2, -1, 0, +1, +2 m`).
- Review the **Current plan vs Recommended plan** comparison card and cyan 3D preview footprint, then click **Apply best plan** or **Cancel**.

### 4. Excavation
- Click **Commit excavation** → **Confirm and excavate** to lock the plan, excavate progressively over 5 seconds, reveal hidden truth paths inside the trench, and view the post-excavation debrief.
- Click **Reset scenario** (or reload) to start fresh.

---

## VR Controls & Workflow

Click **Enter VR** (`#VRButton`) with a WebXR headset or the Immersive Web Emulator extension:

| Controller Input | Action |
|---|---|
| **Trigger** | Select hovered VR panel button; in *Inspect* mode select a utility/label (or section station if open); in *Trench* / *Hole* mode place a point on the street |
| **Grip (hold)** | Activate the X-ray lens along the controller ray |
| **A / X button** | Cycle mode: *Inspect* → *Plan trench* → *Test hole* |
| **B / Y button** | Run Value-of-Information test-hole guidance |
| **Thumbstick press** | Teleport reference space to the aimed point on the street |

---

## Simulation & Mathematical Model

- **Unified 3D Geometry (`geometry.js`)**: Utilities are modeled as piecewise linear capsules (`radius`: water `0.12 m`, sewer `0.20 m`, power `0.08 m`, fibre `0.05 m`), trenches as oriented boxes (`width × depth`), and test holes as vertical cylinders (`radius = 1.5 m`, `depth = 3.0 m`). Both collision risk and cross-section clearance share the same segment-to-box math.
- **Correlated Uncertainty (`belief.js`)**: Independent lateral (`z`) and vertical (`y`, `0.5×` lateral SD) Gaussian fields with exponential correlation (`ℓ = 10 m`) and quality-level priors (`D: 0.8 m`, `C: 0.5 m`, `B: 0.25 m`, `A: 0.03 m`). Measurement updates apply `0.03 m` observation noise.
- **Data Coverage & Missing Depth (`coverage.js`, `utilities.js`)**: Two seeded bands mark `Partial` (amber) and `No local records` (violet) zones independently of utility grade. `fibre-4` lacks recorded depth (`depthAvailable: false`), rendered as a segmented core with `"Depth not recorded"` until updated by a test hole.
- **Losses & Scoring (`voi.js`, `excavation.js`)**: Decision and realized losses combine hole costs, `0.05` per trench metre, and consequence weights (`water: 6`, `sewer: 4`, `fibre: 3`, `power: 9`; plus `1` per near miss for realized loss).

---

## Project Structure

```text
dig-rehearsal/
├─ index.html                Application shell and 4-section HUD layout
├─ package.json              Dependencies (three, vite) and npm scripts
├─ README.md                 Project documentation
├─ src/
│  ├─ main.js                Renderer, lighting, camera presets, selection, render loop
│  ├─ materials.js           Soil strata palette, surface/pipe finishes, procedural textures
│  ├─ street.js              Road, sidewalks, gutters, buildings, cutaway soil cap, coverage bands
│  ├─ utilities.js           Seeded utility generator, quality levels, truth vs recorded paths
│  ├─ belief.js              Correlated Gaussian belief model, sampling, Bayesian updates
│  ├─ geometry.js            3D capsule-box/cylinder collision and clearance geometry
│  ├─ coverage.js            Seeded coverage band classification and footprint checks
│  ├─ scenario.js            Street bounds and sideways trench shifting
│  ├─ uncertainty.js         Solid utility meshes, uncertainty shells, distance-aware labels
│  ├─ labels.js              Canvas sprite label builder and 3-state depth formatter
│  ├─ lens.js                Ellipsoid X-ray lens shader, depth ruler, and target beacon
│  ├─ risk.js                Monte Carlo strike-risk estimator
│  ├─ trench.js              Trench planner state, revisions, risk strip visuals
│  ├─ trenchui.js            Trench DOM controls and risk summary formatting
│  ├─ testholes.js           Test-hole execution, color-coded markers, belief updates
│  ├─ voi.js                 Value-of-Information engine and best sideways plan search
│  ├─ voiview.js             VoI overlay, before/after comparison card, 3D recommended preview
│  ├─ crosssection.js        Exact perpendicular slice polygons and shell intersections
│  ├─ sectionview.js         2D canvas cross-section plot and translucent 3D section sheet
│  ├─ excavation.js          Locked excavation state machine and loss scoring
│  ├─ excavationview.js      Progressive soil reveal, strike/near-miss markers, debrief
│  ├─ ui.js                  View controls, collapsible panel, legend, utility info card
│  ├─ vr.js                  WebXR controller rays, teleport, lens, utility picking
│  ├─ vrpanel.js             World-space interactive VR menu and canvas renderer
│  └─ style.css              Responsive HUD, comparison card, and section pane styling
└─ test/
   ├─ coverage.test.js       Coverage bands, missing-depth lens, and risk isolation tests
   ├─ crosssection.test.js   Slice geometry, oblique cuts, clearance, and truth-guard tests
   ├─ excavation.test.js     Commitment immutability, progression, scoring, and clipping tests
   ├─ geometry.test.js       Segment-to-trench and cylinder collision edge-case tests
   ├─ inspection.test.js     Render order, solid cores, cutaway cap, lens, and X-ray sync tests
   ├─ labels.test.js         Label separation, depth states, test-hole cards, and VoI cancel tests
   ├─ materials.test.js      Strata ordering, finish contrast, texture reuse, and disposal tests
   ├─ scenario.test.js       Revisions, invalidation, replay, and Apply Best Plan endpoint tests
   ├─ uncertainty.test.js    Covariance, Bayesian updates, shell vertices, and sampler tests
   └─ vr.test.js             VR review/confirm, debrief, UV picking, and sprite raycast tests
```

---

## Testing & Build

Run the Node unit/integration test suite (64 tests across 10 test files):

```bash
node --test test/*.test.js
```

Run the production build:

```bash
npm run build
```

---

## Known Limitations

- **Synthetic data**: All utilities, strata, coverage bands, and consequence weights are synthetic training models; unmapped utilities are not modeled.
- **Negative test holes**: A test hole that makes no contact with a modeled utility does not update beliefs.
- **Main-thread VoI computation**: VoI ranking evaluates candidate holes on the main thread and briefly takes a couple of seconds for long trenches.
- **VR validation scope**: Live WebXR headset/controller rendering in a real physical headset has not been tested; VR validation consists of unit tests (`test/vr.test.js`) and desktop browser checks.
