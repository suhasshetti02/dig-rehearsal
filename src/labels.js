import * as THREE from 'three';

// Text drawn on a canvas and shown as a sprite that always faces the viewer.
export function makeLabel(w, h) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = Math.round((512 * h) / w);
  const ctx = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sprite.scale.set(w, h, 1);
  sprite.renderOrder = 10;
  let last = null;
  const set = (text) => {
    const lines = Array.isArray(text) ? text : [text], key = lines.join('|');
    if (key === last) return;                       // redraw only when the text changes
    last = key;
    ctx.clearRect(0, 0, cv.width, cv.height);       // clear first, so old text never shows through
    ctx.fillStyle = 'rgba(20,24,32,0.85)';
    ctx.fillRect(0, 0, cv.width, cv.height);
    const size = Math.min(44, Math.floor(cv.height / (lines.length + 0.6)));
    ctx.fillStyle = '#fff';
    ctx.font = `${size}px sans-serif`;
    lines.forEach((l, i) => ctx.fillText(l, 14, size * (i + 1) + 4));
    tex.needsUpdate = true;
  };
  return { sprite, set };
}