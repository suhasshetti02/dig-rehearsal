import * as THREE from 'three';

// Text drawn on a canvas and shown as a sprite that always faces the viewer.
export function makeLabel(w, h, accentColor = null) {
  const height = Math.round((512 * h) / w);
  const cv = typeof document !== 'undefined' && typeof document.createElement === 'function' ? document.createElement('canvas') : null;
  if (cv) { cv.width = 512; cv.height = height; }
  const ctx = cv?.getContext?.('2d') ?? null;
  const tex = ctx ? new THREE.CanvasTexture(cv) : null;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthTest: false,
  }));
  sprite.scale.set(w, h, 1);
  sprite.renderOrder = 10;
  let last = null;
  const set = (text) => {
    const lines = Array.isArray(text) ? text : [text], key = lines.join('|');
    sprite.userData.labelLines = lines;
    if (key === last) return;                       // redraw only when the text changes
    last = key;
    if (!ctx) return;
    ctx.clearRect?.(0, 0, cv.width, cv.height);       // clear first, so old text never shows through
    ctx.fillStyle = 'rgba(15, 27, 36, 0.92)';
    ctx.fillRect(0, 0, cv.width, cv.height);
    if (accentColor) {
      ctx.fillStyle = accentColor;
      ctx.fillRect(0, 0, 12, cv.height);
    }
    if (ctx.strokeRect) {
      ctx.strokeStyle = accentColor || 'rgba(159, 216, 255, 0.38)';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, cv.width - 2, cv.height - 2);
    }
    const size = Math.min(44, Math.floor(cv.height / (lines.length + 0.6)));
    const padX = accentColor ? 24 : 14;
    const maxW = cv.width - padX - 10;
    ctx.fillStyle = '#f2f7f9';
    lines.forEach((l, i) => {
      ctx.font = `${i === 0 && lines.length > 1 ? '600 ' : ''}${size}px sans-serif`;
      ctx.fillText(l, padX, size * (i + 1) + 4, maxW);
    });
    tex.needsUpdate = true;
  };
  const dispose = () => {
    tex?.dispose();
    sprite.material.dispose();
  };
  return { sprite, set, dispose };
}

// Formats utility depth status cleanly without ever reading hidden truth positions.
export function describeUtilityDepth(line, q) {
  const rec = -q.y.recorded, est = -q.y.estimated;
  const priorVar = (line.sigma * 0.5) ** 2;
  const verticalUpdated = line.belief.y.m.some(v => Math.abs(v) > 1e-6) ||
    line.belief.y.P.some((row, i) => row[i] < priorVar - 1e-6);
  if (!line.record.depthAvailable && !verticalUpdated) {
    return { state: 'unknown', short: 'Depth not recorded', detail: 'Depth not recorded' };
  }
  if (verticalUpdated) {
    return {
      state: 'estimated',
      short: `Estimated depth ${est.toFixed(2)} m`,
      detail: line.record.depthAvailable
        ? `Estimated depth ${est.toFixed(2)} m (recorded ${rec.toFixed(2)} m)`
        : `Estimated depth ${est.toFixed(2)} m (depth not recorded)`,
    };
  }
  return {
    state: 'recorded',
    short: `Recorded depth ${rec.toFixed(2)} m`,
    detail: `Recorded depth ${rec.toFixed(2)} m`,
  };
}
