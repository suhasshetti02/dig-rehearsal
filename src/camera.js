import * as THREE from 'three';

export const MAX_POLAR_ANGLE = Math.PI * 0.68;
export const MIN_CAMERA_DISTANCE = 1.0;
export const MAX_CAMERA_DISTANCE = 36;
export const MIN_UNDERGROUND_Y = -2.75;
export const CORRIDOR_MAX_X = 29.2;
export const CORRIDOR_MAX_Z = 9.8;

const _box = new THREE.Box3();

export function keepCameraOutsideBuildings(pos, buildings = []) {
  if (pos.y < -0.05 || !buildings?.length) return pos;
  for (const b of buildings) {
    _box.setFromObject(b).expandByScalar(0.35);
    if (!_box.containsPoint(pos)) continue;
    const dz = b.position.z > 0 ? _box.min.z - pos.z : _box.max.z - pos.z;
    const dx = pos.x >= b.position.x ? _box.max.x - pos.x : _box.min.x - pos.x;
    const dy = _box.max.y - pos.y;
    const absDx = Math.abs(dx), absDy = Math.abs(dy), absDz = Math.abs(dz);
    if (absDy <= absDz && absDy <= absDx) pos.y = _box.max.y;
    else if (absDz <= absDx) pos.z += dz;
    else pos.x += dx;
  }
  return pos;
}

export function constrainCameraAndTarget(cameraPos, target, buildings = [], isPresenting = false) {
  if (isPresenting) return { belowGround: false };

  target.x = THREE.MathUtils.clamp(target.x, -28, 28);
  target.y = THREE.MathUtils.clamp(target.y, -2.4, 4.0);
  target.z = THREE.MathUtils.clamp(target.z, -7.5, 7.5);

  if (cameraPos.y < 0) {
    cameraPos.x = THREE.MathUtils.clamp(cameraPos.x, -CORRIDOR_MAX_X, CORRIDOR_MAX_X);
    cameraPos.z = THREE.MathUtils.clamp(cameraPos.z, -CORRIDOR_MAX_Z, CORRIDOR_MAX_Z);
    cameraPos.y = Math.max(MIN_UNDERGROUND_Y, cameraPos.y);
  } else {
    cameraPos.x = THREE.MathUtils.clamp(cameraPos.x, -38, 38);
    cameraPos.z = THREE.MathUtils.clamp(cameraPos.z, -22, 22);
    cameraPos.y = Math.min(32, cameraPos.y);
    if (Math.abs(cameraPos.z) > CORRIDOR_MAX_Z || Math.abs(cameraPos.x) > CORRIDOR_MAX_X) {
      cameraPos.y = Math.max(0.45, cameraPos.y);
    }
    keepCameraOutsideBuildings(cameraPos, buildings);
  }
  return { belowGround: cameraPos.y < 0 };
}

export function describeViewState({ belowGround, preset, clip, opacity, sectionOpen }) {
  if (belowGround) return { label: 'Underground inspection · below grade', mode: 'underground' };
  if (sectionOpen) return { label: 'Cross-section inspection', mode: 'section' };
  if (preset === 'side' || clip < 7.99) return { label: `Cutaway side view (slice ${clip.toFixed(1)} m)`, mode: 'side' };
  if (preset === 'xray' || opacity < 1) return { label: `X-ray ground view (opacity ${opacity.toFixed(2)})`, mode: 'xray' };
  return { label: 'Street overview · above grade', mode: 'street' };
}
