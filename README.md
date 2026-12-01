# Dig Rehearsal (phase 1)
Walkable 3D street with buried utilities, quality-level uncertainty shells and a cut-away slider.

## Run
npm install
npm run dev      # open http://localhost:5173
npm run build    # production build in dist/

## Files
src/utilities.js   data: recorded vs true paths, quality levels
src/street.js      road, ground, clipping plane
src/uncertainty.js tubes + uncertainty shells
src/ui.js          sliders / toggles / legend
src/main.js        renderer, camera, VR button, loop
