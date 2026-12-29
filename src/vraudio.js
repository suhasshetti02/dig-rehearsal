// Lightweight procedural Web Audio synthesizer and WebXR haptic helper.
// Requires no external sound files and safely no-ops in non-browser/Node tests.
export function createVRAudio() {
  let ctx = null;
  let muted = false;

  function ensureContext() {
    if (muted || typeof globalThis === 'undefined') return null;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      try { ctx = new AC(); } catch { return null; }
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(freq, endFreq, durationSec = 0.06, gainLevel = 0.08, type = 'sine', delaySec = 0) {
    const ac = ensureContext();
    if (!ac) return;
    try {
      const now = ac.currentTime + delaySec;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq && endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainLevel, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.01);
    } catch {}
  }

  function haptic(controller, intensity = 0.35, durationMs = 35) {
    try {
      const actuator = controller?.userData?.gp?.hapticActuators?.[0];
      if (actuator && typeof actuator.pulse === 'function') {
        actuator.pulse(intensity, durationMs);
      }
    } catch {}
  }

  return {
    get muted() { return muted; },
    setMuted(v) { muted = !!v; },
    haptic,
    click(c) { tone(640, 860, 0.04, 0.06, 'triangle'); haptic(c, 0.25, 25); },
    place(c) { tone(160, 82, 0.08, 0.10, 'sine'); haptic(c, 0.45, 45); },
    holeResult(detected, c) {
      if (detected) { tone(520, 780, 0.11, 0.08, 'sine'); haptic(c, 0.5, 60); }
      else { tone(240, 190, 0.09, 0.07, 'triangle'); haptic(c, 0.25, 35); }
    },
    measure(c) { tone(880, 960, 0.05, 0.06, 'sine'); tone(1174, 1174, 0.05, 0.05, 'sine', 0.055); haptic(c, 0.3, 35); },
    turn() { tone(260, 220, 0.03, 0.04, 'sine'); },
    alert(c) { tone(300, 240, 0.12, 0.09, 'sawtooth'); haptic(c, 0.65, 80); },
    complete() {
      tone(523.25, 523.25, 0.12, 0.07, 'sine', 0);
      tone(659.25, 659.25, 0.12, 0.07, 'sine', 0.09);
      tone(783.99, 783.99, 0.18, 0.08, 'sine', 0.18);
    },
    dispose() {
      if (ctx && typeof ctx.close === 'function') {
        ctx.close().catch(() => {});
      }
      ctx = null;
    },
  };
}
