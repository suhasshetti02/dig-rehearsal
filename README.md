# Dig Rehearsal

**Uncertainty-aware VR excavation planning with interactive visualization and Value-of-Information test-hole guidance**

A browser-based 3D / VR rehearsal environment for planning a trench around buried utilities. You walk a virtual street, see the buried water, sewer, fibre and power lines **together with how reliable each record is**, draw a trench, get a live strike-risk estimate, dig virtual test holes that update what is known, and get guidance on where the next test hole is most worth digging.

Project for *Computer Graphics and Virtual Reality (CS373IA)*, Semester VII.

> **Important:** this is a rehearsal and exploration tool built on **synthetic data**. It does not detect utilities and must not be used to decide real excavations. Field verification and professional utility locating are always required.

---

## What it does

| Area | Feature |
|---|---|
| Visualization | Layered 3D street (road, footpaths, kerbs, three soil layers, buildings), utility tubes, cut-away slider, see-through ground toggle, ground opacity slider |
| Reliability | Every line has a quality level (D records only, C surface features, B geophysics, A exposed by a test hole). Lower quality gives a fainter pipe and a wider uncertainty shell. A "No utility records here" area is marked |
| Hidden truth | The real positions are generated but hidden. You only see the recorded positions. A debug tick box shows the truth |
| Trench planning | Pick two points, set width and depth. The app estimates strike risk per line and shows a green-to-red risk strip along the trench |
| Test holes | Spend a limited budget (5). A hole exposes pipes inside its footprint, takes a slightly noisy reading and updates the belief near that spot only |
| Guidance | **Value of Information (VoI)** ranks candidate hole positions for the current trench, shows a heat overlay on the street, and **Apply best plan** moves the trench to the lowest-loss nearby position |
| X-ray lens | A sphere around the mouse (or VR controller ray) where the ground is not drawn. It shows a depth ruler and a label with the nearest pipe's name, quality, depth and position uncertainty |
| VR | WebXR with controller rays, a ground reticle, trigger placement, grip lens, mode and suggest buttons, teleport and a small status panel on the controller |

---

## Quick start

Requirements:
- **Node.js 18 or newer** (`node -v`)
- A **Chromium-based browser** (Chrome, Chromium, Edge, Brave)
- Optional, for VR testing without a headset: the **Immersive Web Emulator** extension (Chrome Web Store or Edge Add-ons)

```bash
cd dig-rehearsal
npm install
npm run dev        # open http://localhost:5173
```

Other commands: `npm run build` (production build in `dist/`), `npm run preview`.

Add `?seed=2` to the address for a different generated street, for example `http://localhost:5173/?seed=2`.

Works on Windows, macOS and Linux. On Linux, if Vite reports `ENOSPC: System limit for number of file watchers reached`, run:
```bash
echo fs.inotify.max_user_watches=524288 | sudo tee -a /etc/sysctl.conf && sudo sysctl -p
```
If the scene is black or very slow, open `chrome://gpu` and check that WebGL is not disabled.

---

## How to use it (desktop)

The side panel has three collapsible sections.

**View**
- *Cut-away* slices the ground to show a cross-section.
- *Ground opacity* and *See through ground (X-ray)* make the street transparent.
- *Show uncertainty shells* and *Show true positions (debug)*.
- *X-ray lens (follows mouse)* and *Lens size*.

**Trench**
1. Press **Plan trench**, then click two points on the road. Planning switches off after the second point.
2. Adjust *width* and *depth*. Risk updates live.
3. **Clear trench** removes it.

**Test holes and guidance**
1. **Test hole** mode, then click the road to dig. The panel shows holes left and pipes exposed.
2. **Suggest test hole (VoI)** ranks candidate spots for the current trench. The overlay discs get bigger and more orange with higher value. The cone marks the top spot. *Test-hole cost* sets how much a hole must be worth.
3. **Dig top suggestion** digs the top-ranked spot. **Apply best plan** shifts the trench sideways to the best nearby position.

Tip: a trench near the power and sewer lines (the most uncertain ones) shows the largest VoI. A trench down the middle of the road may show that no hole is worth its cost, which is a valid answer.

---

## VR use (with the emulator or a headset)

Open the page, then press **Enter VR**. With the Immersive Web Emulator, use the **WebXR** tab in the browser's developer tools (F12) to move the emulated headset and controllers.

| Control | Action |
|---|---|
| Trigger | Place a trench end or a test hole (in the current mode) |
| Grip (hold) | X-ray lens where the controller ray meets the ground |
| A / X button | Cycle the mode: none, plan trench, test hole |
| B / Y button | Run the test-hole suggestion |
| Thumbstick press | Teleport to where the ray meets the ground |

- Tilt a controller down so its ray reaches the road. A ring marks the spot (blue in trench mode, yellow in hole mode, white otherwise).
- The small panel on the first controller shows the mode, risk, holes left and the top VoI line.
- Set the cut-away and opacity sliders on the side panel before entering VR, because the side panel is not visible inside VR.
- Emulator keyboard shortcuts are listed on the extension's page. Button mapping can differ by emulator version.

---

## How it works

**Data model.** Each line has a *recorded* path (what the map says), a hidden *true* path, a quality level and a belief about its position error.

**Uncertainty.** The position error of a line is a Gaussian random offset that varies smoothly along the line (correlation length about 10 m). The vertical error is half the lateral error. Illustrative errors by quality level: D 0.8 m, C 0.5 m, B 0.25 m, A 0.03 m. The hidden truth is drawn from the same model.

**Risk.** For a trench, the app samples about 400 possible true layouts from the current belief and counts how often the trench volume (including pipe radius) touches each line. Results use a fixed random seed, so the same trench gives the same numbers.

**Test holes.** A hole exposes a line only if its true position lies inside the footprint (radius 1.5 m). The reading has 3 cm noise and updates the belief with a standard Gaussian (Kalman-type) update. A hole that finds nothing does not update the belief (a known simplification).

**Value of Information.** Candidate plans are the trench shifted sideways by -2, -1, 0, +1, +2 m. The loss of a plan is the weight of every line it hits (water 6, sewer 4, fibre 3, power 9, illustrative "people affected" values) plus 0.05 per metre moved. For each candidate hole, the app simulates scenarios drawn from the current belief, digs the hole, updates, replans, and compares the real loss of the new plan with the best plan available now. The average gain is the VoI, and net = VoI minus hole cost.

**X-ray lens.** A small shader addition on the ground and soil materials discards pixels inside a sphere. The lens centre sits below the aimed ground point.

---

## Project structure

```
dig-rehearsal/
├─ index.html        side panel and page
├─ package.json      dependencies (three, vite) and commands
├─ README.md
└─ src/
   ├─ main.js        renderer, camera, VR button, render loop, wiring
   ├─ utilities.js   generated street data: recorded vs true paths, quality levels
   ├─ belief.js      correlated Gaussian uncertainty, sampling, measurement update
   ├─ street.js      road, soil layers, kerbs, markings, manholes, buildings, silent area
   ├─ uncertainty.js utility tubes and uncertainty shells (redrawn when belief changes)
   ├─ risk.js        Monte Carlo strike risk for a trench
   ├─ trench.js      trench planner: input, outline, risk strip
   ├─ trenchUI.js    side-panel buttons and risk text
   ├─ testholes.js   test holes: exposure, noisy reading, belief update
   ├─ voi.js         Value-of-Information engine and best-plan search (no browser dependencies)
   ├─ voiview.js     VoI overlay, ranking text, dig-top and apply-plan buttons
   ├─ lens.js        X-ray lens (shader), depth ruler, pipe label; desktop mouse version
   ├─ labels.js      text-on-sprite helper
   ├─ vr.js          controllers, reticle, teleport, status panel
   ├─ ui.js          view sliders, toggles and legend
   └─ style.css
```

## Values you can tune

| What | Where |
|---|---|
| Error size per quality level, line positions and types | `utilities.js` |
| Correlation length, vertical ratio, measurement noise | `belief.js` |
| Risk samples (400) | `trench.js` |
| Hole footprint (1.5 m) and budget (5) | `testholes.js` |
| Consequence weights, sideways shifts, shift cost, sample counts | `voi.js` |
| Surface and soil opacity | `street.js` |
| Default lens size (1.8 m) | `lens.js` |

---

## Tech stack

- **JavaScript** (ES modules), **Three.js** (WebGL), **WebXR**
- **Vite** and **npm** for development and builds
- **Immersive Web Emulator** (browser extension) to test VR without a headset
- No backend. Everything runs in the browser.

Possible additions: Web Workers for the VoI calculation, Web Audio for spatial proximity cues, GeoJSON import of real records, glTF models from Blender, a native headset build in Unity.

---

## Status

| Part | State |
|---|---|
| Street, utilities, uncertainty shells, cut-away | Done |
| Trench planner and Monte Carlo risk | Done |
| Correlated uncertainty and test holes | Done |
| VoI guidance, heat overlay, apply best plan | Done |
| VR controllers, lens, teleport, reticle | Done (tested with the emulator) |
| Handheld map (World in Miniature) for trench planning | Planned |
| Headless evaluation over seeded streets (VoI vs random vs most-uncertain vs none) | Planned (`voi.js` is ready for it) |
| Consequence visuals (water jet, outages) and spatial audio | Planned |
| Soil deformation, bucket kinematics, controller haptics | Stretch |

## Known limitations

- Data is synthetic. Probabilities are consistent with the generator by construction, so results show the method works inside the model, not that it is accurate for real utilities.
- A test hole that finds nothing does not update the belief.
- Plans are sideways shifts only. Consequence weights and costs are illustrative.
- VoI estimates are noisy (about plus or minus 0.1). Small differences between spots mean little. Raise `OUTER` in `voi.js` for steadier numbers.
- The VoI calculation runs on the main thread and takes a second or two.
- The VR view has been tested with an emulator, not a physical headset. The lens shader has not been tested on every GPU.

## Related work (short list)

Depth-cue and X-ray vision studies for AR utility visualization, uncertainty-aware AR for excavation, VR excavator training, rule-based test-trench decision support, Value of Information in site investigation, and the World in Miniature technique (Stoakley, Conway and Pausch, CHI 1995). See the project report for the full list.

## Author

[Student Name], [USN]. Guide: [Faculty Name].