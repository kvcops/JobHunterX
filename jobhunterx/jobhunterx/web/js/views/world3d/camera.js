// Office stage 16: camera views and pointer input (orbit, zoom, hover, select).
import * as THREE from '../../../vendor/three.module.min.js';
import { V } from './constants.js';

export function buildCamera(office) {
  const { container, onSelect, renderer, camera, pickables, T } = office;
  Object.assign(office, { select, view, resize });
  // ------------------------------------------------------------------ camera & pointer
  const VIEWS = {
    all: { look: V(1, 6.2, 0.4), r: null },
    work: { look: V(0, 0.2, 0.4), r: 32 },
    meeting: { look: V(21, -2, 0.2), r: 21 },
    pantry: { look: V(-20, 6, 0.2), r: 18 },
    server: { look: V(-20, -6, 0.2), r: 18 },
    game: { look: V(-13, 16.2, 0.2), r: 22 },
    garden: { look: V(12.5, 16.2, 0.2), r: 24 },
  };
  const cam = { theta: 0, phi: 0.82, phiNow: 0.82, r: 60, base: 60, zoomed: false, userUntil: 0, follow: true, rNow: null, view: 'all' };
  const look = VIEWS.all.look.clone();
  office.dragging = null;
  const el = renderer.domElement;
  el.style.touchAction = 'none';
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function agentAt(e) {
    const r = el.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pickables.filter((m) => m.visible && office.agents[m.userData.agentKey].holder.visible), false)[0];
    return hit ? hit.object.userData.agentKey : null;
  }
  const onDown = (e) => { office.dragging = { x: e.clientX, y: e.clientY, theta: cam.theta, phi: cam.phi, moved: false }; el.setPointerCapture(e.pointerId); };
  let hoverT = 0;
  const onMove = (e) => {
    if (office.dragging) {
      if (Math.hypot(e.clientX - office.dragging.x, e.clientY - office.dragging.y) > 4) { office.dragging.moved = true; el.classList.add('grabbing'); }
      if (!office.dragging.moved) return;
      cam.theta = Math.max(-1.1, Math.min(1.1, office.dragging.theta - (e.clientX - office.dragging.x) * 0.005));
      cam.phi = Math.min(1.3, Math.max(0.38, office.dragging.phi - (e.clientY - office.dragging.y) * 0.005));
      cam.userUntil = performance.now() + 9000;
      return;
    }
    const now = performance.now(); if (now - hoverT < 60) return; hoverT = now;
    office.hovered = agentAt(e);
    el.style.cursor = office.hovered ? 'pointer' : '';
  };
  const onUp = (e) => {
    const click = office.dragging && !office.dragging.moved;
    office.dragging = null; el.classList.remove('grabbing');
    if (click) select(agentAt(e));
  };
  const onLeave = () => { office.hovered = null; el.style.cursor = ''; };
  const onWheel = (e) => { e.preventDefault(); cam.r = Math.min(100, Math.max(9, cam.r + Math.sign(e.deltaY) * 2.8)); cam.zoomed = true; cam.userUntil = performance.now() + 9000; };
  el.addEventListener('pointerdown', onDown);
el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onUp);
el.addEventListener('pointercancel', onUp);
el.addEventListener('pointerleave', onLeave);
  el.addEventListener('wheel', onWheel, { passive: false });

  /** Click a robot: the camera goes to it and it says hello (or what it is doing). */
  function select(key) {
    office.selected = key && office.agents[key] ? key : null;
    onSelect(office.selected);
    if (!office.selected) return;
    const a = office.agents[office.selected];
    if (!a.hasWork && !a.convo && !a.meeting && !a.scene && a.doing !== 'napping') {
      a.pushIdle(...(a.seated ? [] : [T.faceAngle(() => cam.theta), T.anim('Wave')]), T.say(a.s.intro, 4, 'chat'));
      a.face('happy', 2);
    } else if (a.doing === 'napping') office.onSay(a.key, 'z z z… (shh, it is napping)', 2.4, 'think');
  }
  function view(name) {
    if (!VIEWS[name]) return;
    cam.view = name; cam.zoomed = false; cam.theta = 0; cam.phi = 0.82;
    cam.userUntil = name === 'all' ? 0 : performance.now() + 25000;
    if (office.selected) select(null);
  }

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h < 1.3 ? 42 : 32;
    camera.updateProjectionMatrix();
    const aspect = w / h;
    cam.base = Math.max(44, Math.min(100, 28 + 64 / aspect));          // the whole floor (all rooms) fits
    if (!cam.zoomed) cam.r = cam.base;
  }
  const ro = new ResizeObserver(resize);
ro.observe(container);
resize();
  // for the stages that follow
  Object.assign(office, { VIEWS, cam, look, el, onDown, onMove, onUp, onLeave, onWheel, ro });
}
