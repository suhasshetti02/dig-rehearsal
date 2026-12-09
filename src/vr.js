import * as THREE from 'three';
import { createVRMenu, createVRPanel } from './vrpanel.js';
import { onStreet } from './scenario.js';

// Controllers: trigger places points, grip holds the X-ray lens, A/X cycles the mode,
// B/Y runs the test-hole suggestion, thumbstick press teleports to where the ray hits the ground.
export function setupVR({ renderer, scene, planner, lens, execution, guidance, holes, coverage, section, utils, inspect, onSelectUtility }) {
  const removeListeners=[];
  function listen(object, event, handler) {
    object.addEventListener(event,handler);
    removeListeners.push(()=>object.removeEventListener(event,handler));
  }
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const ray = new THREE.Ray(), origin = new THREE.Vector3(), dir = new THREE.Vector3(), hit = new THREE.Vector3();
  const aim = (c) => {                             // where the controller points on the ground (or null)
    c.updateMatrixWorld(true);
    origin.setFromMatrixPosition(c.matrixWorld);
    dir.set(0, 0, -1).transformDirection(c.matrixWorld);
    ray.set(origin, dir);
    return ray.intersectPlane(ground, hit) ? { x: hit.x, z: hit.z } : null;
  };
  const modes = [null, 'trench', 'hole'], squeeze = new Set();
  const modeColor = { trench: 0x3ea6ff, hole: 0xffd400 };

  const input=id=>document.getElementById(id);
  const settings={
    value(id){ const el=input(id);return el.type==='checkbox'?el.checked:Number(el.value); },
    adjust(id,delta){
      const el=input(id);
      const min=el.min===''||el.min==null?-Infinity:Number(el.min);
      const max=el.max===''||el.max==null?Infinity:Number(el.max);
      el.value=Math.max(min,Math.min(max,Number((Number(el.value)+delta).toFixed(2))));
      el.dispatchEvent(new Event('input'));
    },
    toggle(id){const el=input(id);el.checked=!el.checked;el.dispatchEvent(new Event('change'));}
  };
  const panel=createVRPanel(createVRMenu({planner,holes,guidance,execution,coverage,settings,section,inspect,onSelectUtility}));
  scene.add(panel.mesh);
  const caster=new THREE.Raycaster();
  const intersections=[];
  function panelHit(c) {
    intersections.length=0;
    caster.setFromXRController(c);
    caster.intersectObject(panel.mesh,false,intersections);
    return intersections[0];
  }
  let anchor=2, tick=0, hover;
  const eye=new THREE.Vector3(), forward=new THREE.Vector3(), side=new THREE.Vector3();
  function positionPanel() {
    const camera=renderer.xr.getCamera();
    camera.getWorldPosition(eye);
    camera.getWorldDirection(forward);forward.y=0;
    if(forward.lengthSq()<0.001)forward.set(0,0,-1);
    forward.normalize();side.set(-forward.z,0,forward.x);
    panel.mesh.position.copy(eye).addScaledVector(forward,1.65).addScaledVector(side,-0.62);
    panel.mesh.position.y-=0.16;
    panel.mesh.lookAt(eye);panel.mesh.updateMatrixWorld();
  }
  const controllers = [0, 1].map((i) => {
    const c = renderer.xr.getController(i);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.14), new THREE.MeshStandardMaterial({ color: 0x333333 }));
    body.position.z = 0.05;
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
      new THREE.LineBasicMaterial({ color: 0xffffff }));
    const reticle = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.17, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
    reticle.renderOrder = 9; reticle.visible = false;
    c.add(body, line);
    scene.add(reticle);
    c.userData = { body, line, reticle };
    listen(c,'connected', (e) => { c.userData.active=true; c.userData.gp = e.data.gamepad; });
    listen(c,'disconnected',()=>{squeeze.delete(c);c.userData.active=false;c.userData.gp=null;c.userData.prev=[];reticle.visible=false;});
    listen(c,'selectstart', () => {
      if (!renderer.xr.isPresenting || !c.userData.active) return;
      const target=panelHit(c);
      if(target) { panel.select(panel.pick(target.uv)); panel.render(); return; }
      const point=aim(c);
      if(execution.reviewing) return;
      if(section?.visible) { if(point && onStreet(point)) section.pickStation(point); return; }
      if(!planner.state.mode && utils?.pickTargets?.length) {
        caster.camera=renderer.xr.getCamera();
        caster.setFromXRController(c);
        const hits=caster.intersectObjects(utils.pickTargets,false);
        onSelectUtility?.(hits[0]?.object?.userData?.utilityId ?? null);
        panel.render();
        return;
      }
      if(point) planner.place(point);
    });
    listen(c,'squeezestart', () => squeeze.add(c));
    listen(c,'squeezeend', () => squeeze.delete(c));
    scene.add(c);
    return c;
  });


  let base = null;                                  // teleport: shift the VR reference space
  listen(renderer.xr,'sessionstart', () => { base = renderer.xr.getReferenceSpace(); anchor=2; tick=0; });
  listen(renderer.xr,'sessionend', () => {
    base=null;panel.mesh.visible=false;squeeze.clear();lens.hide();
    if(execution.reviewing) execution.cancel();
    for(const c of controllers){c.userData.reticle.visible=false;c.userData.prev=[];}
  });
  const teleport = (p) => {
    if (!base || !onStreet(p)) return;
    try { renderer.xr.setReferenceSpace(base.getOffsetReferenceSpace(new XRRigidTransform({ x: -p.x, y: 0, z: -p.z, w: 1 }))); anchor=2; }
    catch (e) { console.warn('teleport failed', e); }
  };

  function buttons(c) {                            // 3 = thumbstick press, 4 = A/X, 5 = B/Y on Touch-style controllers
    const b = c.userData.gp?.buttons;
    if (!b) return;
    const prev = (c.userData.prev ??= []);
    for (const i of [3, 4, 5]) {
      const now = !!b[i]?.pressed;
      if (now && !prev[i]) {
        if (i === 3) { const p = aim(c); if (p) teleport(p); }
        else if (i === 4 && !execution.reviewing) { planner.setMode(modes[(modes.indexOf(planner.state.mode) + 1) % modes.length]); window.dispatchEvent(new Event('modechange')); }
        else if(i===5 && !execution.reviewing && !planner.locked) guidance.suggest();
      }
      prev[i] = now;
    }
  }
  return {
    update() {
      if(anchor>0){positionPanel();anchor--;}
      panel.mesh.visible=true;
      let nextHover;
      for(const c of controllers) {
        if(!c.userData.active) continue;
        buttons(c);
        const target=panelHit(c), p=aim(c), {line,reticle}=c.userData;
        let utilHit=null;
        if(!target && !planner.state.mode && utils?.pickTargets?.length){
          caster.camera=renderer.xr.getCamera();
          caster.setFromXRController(c);
          utilHit=caster.intersectObjects(utils.pickTargets,false)[0] ?? null;
        }
        if(target) nextHover=panel.pick(target.uv) ?? nextHover;
        reticle.visible=!target && !utilHit && onStreet(p);
        line.scale.z=target ? target.distance : utilHit ? utilHit.distance : p ? origin.distanceTo(hit) : 4;
        line.material.color.set(target?0x65ffcd:utilHit?0x7ee6ff:reticle.visible?0xffffff:0x888888);
        if(reticle.visible){reticle.position.set(p.x,0.08,p.z);reticle.material.color.set(modeColor[planner.state.mode]??0xffffff);}
      }
      const holder=squeeze.values().next().value;
      const p=holder && !panelHit(holder) ? aim(holder) : null;
      if(p) lens.show(p);else lens.hide();
      if(tick++%6===0 || nextHover!==hover) panel.render(nextHover);
      hover=nextHover;
    },
    dispose(){
      removeListeners.forEach(remove=>remove());
      panel.dispose();
      for (const c of controllers) {
        for (const obj of [c.userData.body,c.userData.line,c.userData.reticle]) {
          obj.removeFromParent();
          obj.geometry.dispose();
          obj.material.dispose();
        }
        c.removeFromParent();
      }
    }
  };
}
