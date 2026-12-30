import * as THREE from 'three';

// Crisp content-sized text sprite that always faces the viewer without oversized empty boxes.
export function makeLabel(w, h, accentColor = null, options = {}) {
  const dashed = !!options.dashed;
  const height = Math.round((512 * h) / w);
  const cv = typeof document !== 'undefined' && typeof document.createElement === 'function' ? document.createElement('canvas') : null;
  if (cv) { cv.width = 512; cv.height = height; }
  const ctx = cv?.getContext?.('2d') ?? null;
  const tex = ctx ? new THREE.CanvasTexture(cv) : null;
  if (tex) tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthTest: false,
  }));
  sprite.scale.set(w, h, 1);
  sprite.renderOrder = 10;
  let last = null;
  let widthRatio = 1;

  const set = (text) => {
    const lines = Array.isArray(text) ? text : [text], key = lines.join('|');
    sprite.userData.labelLines = lines;
    if (key === last) return;
    last = key;
    if (!ctx) return;
    const size = Math.min(44, Math.floor(cv.height / (lines.length + 0.58)));
    const padX = accentColor ? 26 : 16;

    let maxTextW = 0;
    lines.forEach((l, i) => {
      ctx.font = `${i === 0 && lines.length > 1 ? '600 ' : ''}${size}px system-ui, sans-serif`;
      const mw = ctx.measureText ? ctx.measureText(l).width : l.length * size * 0.55;
      if (mw > maxTextW) maxTextW = mw;
    });
    const boxW = Math.min(cv.width, Math.max(120, Math.round(maxTextW + padX + 20)));
    widthRatio = boxW / cv.width;
    sprite.userData.widthRatio = widthRatio;

    ctx.clearRect?.(0, 0, cv.width, cv.height);
    const drawX = Math.round((cv.width - boxW) / 2);
    ctx.fillStyle = 'rgba(13, 27, 38, 0.90)';
    if (ctx.roundRect) {
      ctx.beginPath();
      ctx.roundRect(drawX, 2, boxW - 1, cv.height - 4, 12);
      ctx.fill();
      if (accentColor) {
        ctx.fillStyle = accentColor;
        ctx.beginPath();
        ctx.roundRect(drawX, 2, 10, cv.height - 4, [12, 0, 0, 12]);
        ctx.fill();
      }
      ctx.strokeStyle = accentColor || 'rgba(159, 216, 255, 0.42)';
      ctx.lineWidth = 2.5;
      if (dashed && ctx.setLineDash) ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.roundRect(drawX + 1, 3, boxW - 3, cv.height - 6, 12);
      ctx.stroke();
      if (dashed && ctx.setLineDash) ctx.setLineDash([]);
    } else {
      ctx.fillRect(drawX, 0, boxW, cv.height);
      if (accentColor) {
        ctx.fillStyle = accentColor;
        ctx.fillRect(drawX, 0, 10, cv.height);
      }
      if (ctx.strokeRect) {
        ctx.strokeStyle = accentColor || 'rgba(159, 216, 255, 0.42)';
        ctx.lineWidth = 2;
        ctx.strokeRect(drawX + 1, 1, boxW - 2, cv.height - 2);
      }
    }
    const maxW = boxW - padX - 10;
    ctx.fillStyle = '#f3f8fb';
    lines.forEach((l, i) => {
      ctx.font = `${i === 0 && lines.length > 1 ? '600 ' : ''}${size}px system-ui, sans-serif`;
      ctx.fillText(l, drawX + padX, size * (i + 1) + 4, maxW);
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
  const verticalUpdated = line.belief.y.m.some((v) => Math.abs(v) > 1e-6) ||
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
