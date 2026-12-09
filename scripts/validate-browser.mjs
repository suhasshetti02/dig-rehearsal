import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';

const ROOT = process.cwd();
const SHOTS_DIR = path.join(ROOT, 'docs', 'screenshots');
const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];

async function findBrowser() {
  for (const p of CHROME_CANDIDATES) {
    try {
      await fs.access(p);
      return p;
    } catch {}
  }
  throw new Error('No Chromium-based browser executable found.');
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(`${entry.method}: ${msg.error.message}`));
        else entry.resolve(msg.result);
      } else if (msg.method) {
        const list = this.handlers.get(msg.method) || [];
        for (const fn of list) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    const list = this.handlers.get(method) || [];
    list.push(fn);
    this.handlers.set(method, list);
  }
  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Eval exception: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`);
    }
    return res.result?.value;
  }
  async clickSelector(selector) {
    const box = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, disabled: !!el.disabled };
    })()`);
    assert.ok(box, `Element not found: ${selector}`);
    assert.equal(box.disabled, false, `Element is disabled: ${selector}`);
    await this.clickAt(box.x, box.y);
  }
  async clickAt(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }
  async drag(x1, y1, x2, y2, steps = 12) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', clickCount: 1 });
    for (let i = 1; i <= steps; i++) {
      const x = x1 + ((x2 - x1) * i) / steps;
      const y = y1 + ((y2 - y1) * i) / steps;
      await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 });
      await sleep(25);
    }
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', clickCount: 1 });
  }
  async screenshot(filePath) {
    await sleep(120);
    const { data } = await this.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
    await fs.writeFile(filePath, Buffer.from(data, 'base64'));
  }
  close() {
    this.ws.close();
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (msg) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);

async function waitFor(fn, timeoutMs = 15000, label = 'condition') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await fn();
    if (val) return val;
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${label} after ${timeoutMs} ms`);
}

async function waitForServer(url, timeoutMs = 15000) {
  await waitFor(async () => {
    try {
      const res = await fetch(url);
      return res.ok;
    } catch {
      return false;
    }
  }, timeoutMs, `server at ${url}`);
}

async function main() {
  await fs.mkdir(SHOTS_DIR, { recursive: true });
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dig-rehearsal-e2e-'));
  const downloadDir = path.join(tempDir, 'downloads');
  const profileDir = path.join(tempDir, 'profile');
  await fs.mkdir(downloadDir, { recursive: true });
  await fs.mkdir(profileDir, { recursive: true });

  const port = 4173;
  const baseUrl = `http://127.0.0.1:${port}/`;
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const preview = spawn(process.execPath, [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: ROOT,
    stdio: 'pipe',
  });

  let browserProc = null;
  let cdp = null;
  const errors = [];

  try {
    await waitForServer(baseUrl);
    const browserPath = await findBrowser();
    browserProc = spawn(browserPath, [
      '--headless=new',
      '--disable-gpu-sandbox',
      '--enable-webgl',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      '--window-size=1280,800',
      baseUrl,
    ], { stdio: ['ignore', 'pipe', 'pipe'] });

    const debugPort = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Browser DevTools port timeout')), 15000);
      const onData = (chunk) => {
        const match = String(chunk).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/);
        if (match) {
          clearTimeout(timeout);
          resolve(Number(match[1]));
        }
      };
      browserProc.stderr.on('data', onData);
      browserProc.stdout.on('data', onData);
    });

    const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
    const pageTarget = targets.find(t => t.type === 'page');
    assert.ok(pageTarget, 'Page target not found');

    cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('DOM.enable');
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir });

    cdp.on('Runtime.exceptionThrown', (p) => {
      errors.push(`Runtime exception: ${p.exceptionDetails?.text || ''} ${p.exceptionDetails?.exception?.description || ''}`);
    });
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') errors.push(`Console error: ${p.args.map(a => a.value ?? a.description).join(' ')}`);
    });
    cdp.on('Log.entryAdded', (p) => {
      if (p.entry?.level === 'error') errors.push(`Log error: ${p.entry.text}`);
    });

    // Clear storage first to guarantee clean start
    await waitFor(() => cdp.eval(`!!document.querySelector('canvas') && document.querySelectorAll('#legend .legend-item').length === 5`), 15000, 'initial app load');
    await cdp.eval(`localStorage.clear()`);
    await cdp.send('Page.reload', { ignoreCache: true });
    await waitFor(() => cdp.eval(`!!document.querySelector('canvas') && document.querySelectorAll('#legend .legend-item').length === 5`), 15000, 'clean reload');
    await sleep(600);

    // Check WebGL context, XR button count, and viewports (1280x800, 1366x768, 1920x1080)
    const initialMetrics = await cdp.eval(`(() => {
      const c = document.querySelector('body > canvas');
      const gl = c?.getContext('webgl2') || c?.getContext('webgl');
      const vrBtn = document.getElementById('VRButton')?.getBoundingClientRect();
      const hudBox = document.getElementById('hud')?.getBoundingClientRect();
      return {
        webgl: !!gl,
        renderer: gl ? gl.getParameter(gl.RENDERER) : null,
        vrButtons: document.querySelectorAll('#VRButton').length,
        vrInViewport: !!vrBtn && vrBtn.left >= 0 && vrBtn.top >= 0 && vrBtn.right <= window.innerWidth && vrBtn.bottom <= window.innerHeight,
        vrClearOfHud: !!vrBtn && !!hudBox && (vrBtn.left >= hudBox.right || vrBtn.top >= hudBox.bottom),
        legendCount: document.querySelectorAll('#legend .legend-item').length,
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
      };
    })()`);
    assert.equal(initialMetrics.webgl, true, 'WebGL context failed');
    assert.equal(initialMetrics.vrButtons, 1, 'Expected single VRButton');
    assert.equal(initialMetrics.vrInViewport, true, 'VRButton clipped outside viewport');
    assert.equal(initialMetrics.vrClearOfHud, true, 'VRButton overlaps HUD');
    assert.equal(initialMetrics.legendCount, 5);
    assert.equal(initialMetrics.overflowX, false, 'Horizontal overflow at 1280x800');

    // Screenshot 1: Default Street View
    await cdp.screenshot(path.join(SHOTS_DIR, '01-street-view.png'));

    // Check 1366x768 & 1920x1080 viewports, then restore 1280x800
    for (const [w, h] of [[1366, 768], [1920, 1080], [1280, 800]]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await sleep(150);
      const ov = await cdp.eval(`document.documentElement.scrollWidth > window.innerWidth`);
      assert.equal(ov, false, `Horizontal overflow at ${w}x${h}`);
    }

    // Verify orbiting downward below ground (drag upward in OrbitControls) transitions cleanly into Underground inspection mode
    log('Testing below-road orbit, view indicator, zoom, left/right/top-down angles');
    await cdp.drag(740, 680, 740, 180, 16);
    await sleep(300);
    const belowState = await cdp.eval(`(() => ({
      viewState: document.getElementById('viewState')?.textContent,
      isUnderground: document.getElementById('viewState')?.classList.contains('underground'),
      streetActive: document.getElementById('viewStreet')?.classList.contains('primary'),
    }))()`);
    assert.equal(belowState.isUnderground, true, 'Expected underground view indicator when orbiting below grade');
    assert.equal(belowState.streetActive, false, 'Street preset should not remain active while underground');
    await cdp.screenshot(path.join(SHOTS_DIR, '15-below-road-orbit.png'));

    // Test left/right orbit, top-down orbit (drag downward), and wheel zoom in/out
    await cdp.drag(740, 420, 560, 420, 8);
    await cdp.drag(560, 420, 860, 420, 8);
    await cdp.drag(860, 200, 860, 620, 10);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 740, y: 420, deltaX: 0, deltaY: -400 });
    await sleep(150);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 740, y: 420, deltaX: 0, deltaY: 600 });
    await sleep(150);

    // Step 3: Underground Side View
    await cdp.clickSelector('#viewSide');
    await sleep(400);
    assert.equal(await cdp.eval(`document.getElementById('clip').value`), '-4.2');
    await cdp.screenshot(path.join(SHOTS_DIR, '02-underground-side-view.png'));

    // Step 4: X-ray Visualization
    await cdp.clickSelector('#viewXray');
    await sleep(400);
    assert.equal(await cdp.eval(`document.getElementById('xray').checked`), true);
    await cdp.screenshot(path.join(SHOTS_DIR, '03-xray-view.png'));

    // Step 5: Toggle uncertainty shells off and on
    await cdp.clickSelector('#shells');
    await sleep(150);
    await cdp.clickSelector('#shells');
    await sleep(250);
    await cdp.screenshot(path.join(SHOTS_DIR, '04-uncertainty-shells.png'));

    // Step 6: Inspect missing-depth utility (fibre-4)
    await cdp.clickSelector('#legend .legend-item[data-id="fibre-4"]');
    await sleep(250);
    const inspText = await cdp.eval(`document.getElementById('inspection').textContent`);
    assert.match(inspText, /Depth not recorded/);
    await cdp.screenshot(path.join(SHOTS_DIR, '05-missing-depth-inspection.png'));

    // Step 7: Test cutaway min (-8), midpoint (0), max (8) and return to Street view
    for (const cutVal of ['-8', '0', '8']) {
      await cdp.eval(`(() => {
        const clip = document.getElementById('clip');
        clip.value = ${JSON.stringify(cutVal)};
        clip.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      await sleep(120);
    }
    await cdp.clickSelector('#viewStreet');
    await sleep(350);
    assert.equal(await cdp.eval(`document.getElementById('viewStreet')?.classList.contains('primary')`), true);

    // Step 8-10: Plan trench, adjust dimensions, verify mapped strike risk
    await cdp.clickSelector('#plan');
    await cdp.clickAt(760, 290);
    await sleep(150);
    await cdp.clickAt(760, 520);
    await waitFor(() => cdp.eval(`document.getElementById('risk').textContent.includes('Mapped strike risk')`), 5000, 'trench risk');
    await cdp.eval(`(() => {
      const w = document.getElementById('twidth'); w.value = '1.2'; w.dispatchEvent(new Event('input', { bubbles: true }));
      const d = document.getElementById('tdepth'); d.value = '1.8'; d.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(250);
    await cdp.screenshot(path.join(SHOTS_DIR, '06-trench-risk.png'));

    // Step 11: Cross-section inspection
    log('Step 11: Cross-section inspection');
    await cdp.clickSelector('#sectiontoggle');
    await waitFor(() => cdp.eval(`!document.getElementById('sectionpane').hidden`), 5000, 'section pane open');
    await sleep(300);
    const secInfo = await cdp.eval(`(() => {
      const cv = document.getElementById('sectionplot');
      const ctx = cv?.getContext?.('2d');
      return {
        exists: !!cv,
        hasCtx: !!ctx,
        w: cv?.width, h: cv?.height, cw: cv?.clientWidth, ch: cv?.clientHeight,
        aria: cv?.getAttribute('aria-label'),
        pxCorner: ctx && cv.width > 0 ? Array.from(ctx.getImageData(25, 25, 1, 1).data) : null,
        pxStrata: ctx && cv.width > 0 ? Array.from(ctx.getImageData(480, 120, 1, 1).data) : null,
      };
    })()`);
    log('Section canvas info: ' + JSON.stringify(secInfo));
    assert.equal(secInfo.hasCtx, true, 'Section 2D context missing');
    assert.ok(secInfo.aria && secInfo.aria.includes('water-0'), 'Section aria-label missing');
    assert.ok(secInfo.pxCorner[3] === 255 && secInfo.pxStrata[3] === 255, 'Section canvas pixels blank');
    await cdp.screenshot(path.join(SHOTS_DIR, '10-cross-section.png'));
    await cdp.clickSelector('#sectionclose');
    await sleep(150);

    // Step 12-15: Request VoI guidance, dig recommended hole, check observation & belief update
    await cdp.clickSelector('#suggest');
    await waitFor(() => cdp.eval(`!document.getElementById('applyplan').disabled`), 20000, 'VoI calculation 1');
    await sleep(250);
    await cdp.screenshot(path.join(SHOTS_DIR, '08-voi-recommendation.png'));
    await cdp.screenshot(path.join(SHOTS_DIR, '09-plan-comparison.png'));

    const digEnabled = await cdp.eval(`!document.getElementById('digtop').disabled`);
    if (digEnabled) {
      await cdp.clickSelector('#digtop');
      await sleep(300);
      const holesText = await cdp.eval(`document.getElementById('holes').textContent`);
      assert.match(holesText, /Test holes left: 4/);
    } else {
      // Fallback: place a manual hole on the road if top hole had negative net value
      await cdp.clickSelector('#hole');
      await cdp.clickAt(760, 410);
      await sleep(300);
    }
    await cdp.screenshot(path.join(SHOTS_DIR, '07-test-hole-observation.png'));

    // Step 16-19: Request updated guidance, review comparison, apply best plan
    await cdp.clickSelector('#suggest');
    await waitFor(() => cdp.eval(`!document.getElementById('applyplan').disabled`), 20000, 'VoI calculation 2');
    assert.equal(await cdp.eval(`!document.getElementById('plancompare').hidden`), true);
    await cdp.clickSelector('#applyplan');
    await sleep(300);
    assert.match(await cdp.eval(`document.getElementById('risk').textContent`), /Mapped strike risk/);

    // Step 20-22: Commit excavation, capture progress & final debrief
    await cdp.clickSelector('#commit');
    await sleep(150);
    assert.equal(await cdp.eval(`document.getElementById('commit').textContent`), 'Confirm and excavate');
    await cdp.clickSelector('#commit');
    await sleep(1800);
    await cdp.screenshot(path.join(SHOTS_DIR, '11-excavation-progress.png'));

    await waitFor(() => cdp.eval(`document.getElementById('debrief').textContent.includes('Excavation completed')`), 12000, 'excavation completion');
    const debriefText = await cdp.eval(`document.getElementById('debrief').textContent`);
    assert.match(debriefText, /Decision score.*Realized score/);
    await cdp.screenshot(path.join(SHOTS_DIR, '12-excavation-debrief.png'));

    // Step 23: Replay scenario
    await cdp.clickSelector('#reset');
    await sleep(300);
    assert.equal(await cdp.eval(`document.getElementById('debrief').textContent`), '');
    assert.match(await cdp.eval(`document.getElementById('holes').textContent`), /Test holes left: 5/);

    // Step 24-26: Open Scenario Manager, add custom utility, edit it, verify scene + risk
    await cdp.eval(`document.getElementById('scenarioSection').open = true`);
    await cdp.clickSelector('#utilAddOpen');
    await cdp.eval(`(() => {
      document.getElementById('utilId').value = 'custom-water-1';
      document.getElementById('utilType').value = 'water';
      document.getElementById('utilDiameter').value = '0.32';
      document.getElementById('utilUnknownDepth').checked = false;
      document.getElementById('utilDepth').value = '1.05';
      document.getElementById('utilGrade').value = 'B';
      document.getElementById('utilSigma').value = '0.25';
      document.getElementById('utilStartX').value = '-24';
      document.getElementById('utilStartZ').value = '0.4';
      document.getElementById('utilEndX').value = '24';
      document.getElementById('utilEndZ').value = '0.6';
      document.getElementById('utilMidpoints').value = '0, 0.1';
    })()`);
    await cdp.clickSelector('#utilSave');
    await waitFor(() => cdp.eval(`document.querySelectorAll('#legend .legend-item').length === 6`), 5000, 'custom utility added');

    // Edit the new utility
    await cdp.clickSelector('#scenarioList button[data-act="edit"][data-idx="5"]');
    await cdp.eval(`document.getElementById('utilDepth').value = '1.25';`);
    await cdp.clickSelector('#utilSave');
    await sleep(250);
    await cdp.screenshot(path.join(SHOTS_DIR, '13-custom-scenario-manager.png'));

    // Collapse HUD or switch to Side view to show newly added utility rendered cleanly in 3D
    await cdp.clickSelector('#viewSide');
    await sleep(350);
    await cdp.screenshot(path.join(SHOTS_DIR, '14-custom-utility-scene.png'));
    await cdp.clickSelector('#viewStreet');
    await sleep(250);

    // Step 27-30: Export JSON, verify file, test invalid import rejection, re-import exported JSON
    log('Step 27-30: Export, invalid import rejection, valid re-import');
    await cdp.clickSelector('#scenarioExport');
    await waitFor(() => cdp.eval(`document.getElementById('scenarioMsg').textContent.includes('Exported scenario JSON')`), 5000, 'export status message');
    const exportedFile = await waitFor(async () => {
      const files = await fs.readdir(downloadDir);
      const json = files.find(f => f.endsWith('.json'));
      return json ? path.join(downloadDir, json) : null;
    }, 15000, 'exported JSON download');
    const exportedObj = JSON.parse(await fs.readFile(exportedFile, 'utf8'));
    assert.equal(exportedObj.schemaVersion, 1);
    assert.equal(exportedObj.utilities.length, 6);
    assert.equal(exportedObj.utilities.some(u => 'truth' in u), false);

    // Reject malformed import without corrupting current scenario
    const badFile = path.join(tempDir, 'bad-scenario.json');
    await fs.writeFile(badFile, '{"schemaVersion":99,"utilities":[]}');
    const doc = await cdp.send('DOM.getDocument', { depth: 2 });
    const fileNode = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#scenarioImportFile' });
    await cdp.send('DOM.setFileInputFiles', { nodeId: fileNode.nodeId, files: [badFile] });
    await waitFor(() => cdp.eval(`document.getElementById('scenarioMsg').textContent.includes('Import rejected')`), 5000, 'invalid import rejection');
    assert.equal(await cdp.eval(`document.querySelectorAll('#legend .legend-item').length`), 6);

    // Re-import exported valid file
    await cdp.send('DOM.setFileInputFiles', { nodeId: fileNode.nodeId, files: [exportedFile] });
    await waitFor(() => cdp.eval(`document.getElementById('scenarioMsg').textContent.includes('Imported')`), 5000, 'valid re-import');
    assert.equal(await cdp.eval(`document.querySelectorAll('#legend .legend-item').length`), 6);

    // Step 31: Complete planning & excavation workflow on imported custom scenario
    log('Step 31: Excavate imported custom scenario');
    await cdp.clickSelector('#plan');
    await cdp.clickAt(760, 290);
    await sleep(150);
    await cdp.clickAt(760, 520);
    await waitFor(() => cdp.eval(`document.getElementById('risk').textContent.includes('custom-water-1')`), 5000, 'custom utility in risk');
    await cdp.clickSelector('#commit');
    await sleep(150);
    await cdp.clickSelector('#commit');
    await waitFor(() => cdp.eval(`document.getElementById('debrief').textContent.includes('custom-water-1')`), 12000, 'custom scenario debrief');

    // Step 32: Replay and verify dense 10-utility custom scenario import & label decluttering
    await cdp.clickSelector('#reset');
    await sleep(200);
    const denseFile = path.join(tempDir, 'dense-scenario.json');
    const densePayload = {
      schemaVersion: 1,
      name: 'Dense 10-Utility Corridor',
      seed: 3,
      utilities: Array.from({ length: 10 }, (_, i) => ({
        id: `dense-${i}`,
        type: ['water', 'sewer', 'power', 'fibre'][i % 4],
        diameter: 0.16,
        depthAvailable: i !== 9,
        depth: i !== 9 ? 0.6 + (i % 4) * 0.45 : undefined,
        quality: 'C',
        sigma: 0.4,
        waypoints: [{ x: -28, z: -3.2 + i * 0.7 }, { x: 28, z: -3.0 + i * 0.65 }],
      })),
    };
    await fs.writeFile(denseFile, JSON.stringify(densePayload));
    await cdp.send('DOM.setFileInputFiles', { nodeId: fileNode.nodeId, files: [denseFile] });
    await waitFor(() => cdp.eval(`document.querySelectorAll('#legend .legend-item').length === 10`), 5000, 'dense scenario import');
    await cdp.clickSelector('#viewSide');
    await sleep(350);
    await cdp.screenshot(path.join(SHOTS_DIR, '16-dense-custom-scenario.png'));

    // Measure approximate render frame rate over 1 second
    const perf = await cdp.eval(`new Promise(resolve => {
      let frames = 0; const t0 = performance.now();
      function step() { frames++; if (performance.now() - t0 >= 1000) resolve({ frames, ms: performance.now() - t0 }); else requestAnimationFrame(step); }
      requestAnimationFrame(step);
    })`);

    assert.equal(errors.length, 0, `Browser errors encountered:\n${errors.join('\n')}`);
    console.log(JSON.stringify({
      status: 'PASSED',
      webglRenderer: initialMetrics.renderer,
      swiftShaderMeasuredFps: Number((perf.frames * 1000 / perf.ms).toFixed(1)),
      screenshotsCaptured: (await fs.readdir(SHOTS_DIR)).length,
      browserErrors: errors.length,
    }, null, 2));
  } finally {
    if (cdp) cdp.close();
    if (browserProc) browserProc.kill('SIGKILL');
    preview.kill('SIGKILL');
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('E2E validation failed:', err);
    process.exit(1);
  });
