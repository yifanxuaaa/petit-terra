import * as THREE from 'three';
import { MapControls } from '../vendor/MapControls.js';
import { Terrain } from './terrain.js';
import { Planet } from './scene.js';
import { Sky } from './sky.js';
import { Studio } from './studio.js';
import { Plan } from './plan.js';
import { shared } from './materials.js';

const $ = (id) => document.getElementById(id), query = new URLSearchParams(location.search);
const say = (text) => { $('note').textContent = text; $('note').hidden = !text; };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const canvas = $('view3d'), plan = new Plan($('view2d'));

let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); } catch { say('This browser cannot draw 3D (WebGL 2 is off). The 2D plan still works.'); }
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 1, .5, 1600);
const controls = renderer && new MapControls(camera, canvas);
let planet, sky, terrain, flat = !renderer, redrawShadows = true;

if (renderer) {
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.02;
  sky = new Sky(scene); planet = new Planet(scene);
  Object.assign(controls, { enableDamping: true, dampingFactor: .09, minDistance: 6, maxDistance: 330, maxPolarAngle: 1.5, zoomToCursor: true, screenSpacePanning: false });
  controls.listenToKeyEvents(window); controls.keyPanSpeed = 30;
}

function home() {
  const { W, H } = terrain, wide = Math.max(1, 1.25 / (innerWidth / innerHeight));
  plan.x = W / 2; plan.y = H / 2; plan.scale = Math.max(2, Math.min(innerWidth / (W + 6), innerHeight / (H + 6)));
  if (controls) { controls.target.set(W / 2 - 4, 1, H / 2 + 10); camera.position.set(W / 2 - 38 * wide, 122 * wide, H / 2 + 190 * wide); controls.update(); }
  plan.draw();
}

function setView(to2d) {
  if (!renderer) to2d = true;
  if (to2d !== flat && terrain && renderer) {
    // Keep looking at the same place, about as closely.
    const seen = 2 * Math.tan(camera.fov * Math.PI / 360);
    if (to2d) { plan.x = controls.target.x; plan.y = controls.target.z; plan.scale = Math.min(60, Math.max(2, innerHeight / (camera.position.distanceTo(controls.target) * seen))); }
    else {
      const way = camera.position.clone().sub(controls.target).normalize();
      controls.target.set(plan.x, terrain.surface(plan.x, plan.y), plan.y);
      camera.position.copy(controls.target).addScaledVector(way, Math.min(330, Math.max(6, innerHeight / plan.scale / seen)));
    }
  }
  flat = to2d;
  if (!flat && terrain && planet.t !== terrain) buildScene();
  if (!flat) $('heat').checked = false;
  $('view2d').hidden = !flat; canvas.style.visibility = flat ? 'hidden' : '';
  $('to2d').setAttribute('aria-pressed', flat); $('to3d').setAttribute('aria-pressed', !flat);
  plan.draw(); studio.overlay();
}

function resize() {
  if (renderer) { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); planet.mist.material.uniforms.uPx.value = renderer.domElement.height / (2 * Math.tan(camera.fov * Math.PI / 360)); }
  plan.draw();
}

// Maps: load one, then watch it so edits from the command line or Claude appear by themselves.
let name = null, turn = 0;
async function load(next, fresh) {
  const mine = ++turn;
  const r = await fetch(`/api/map/${encodeURIComponent(next)}${fresh ? '' : `?since=${terrain?.stamp ?? ''}`}`);
  if (r.status === 204 || mine !== turn || (!fresh && studio.occupied)) return;
  const d = await r.json();
  if (mine !== turn || (!fresh && studio.occupied)) return;
  if (!r.ok) throw new Error(d.error);
  studio.accept(d);
  if (fresh) { name = next; $('maps').value = next; const u = new URL(location); u.searchParams.set('map', next); history.replaceState(null, '', u); home(); }
}

function render(d) {
  turn++;
  terrain = new Terrain(d);
  if (!flat) buildScene();
  plan.show(terrain);
}

function buildScene() {
  const from = performance.now(), built = planet.show(terrain);
  stats.build = Math.round(performance.now() - from); stats.areas = built;
  redrawShadows = true;
}
async function listMaps() {
  const names = await (await fetch('/api/maps')).json(), box = $('maps');
  if (names.join() !== [...box.options].map((o) => o.value).join()) { box.replaceChildren(...names.map((n) => new Option(n, n))); box.value = name ?? ''; }
  return names;
}
async function watch() {
  try { const names = await listMaps(); if (!studio.occupied && name && names.includes(name)) await load(name); if (lost) { lost = false; say(''); } }
  catch { lost = true; say('The map server has stopped. Start it again with: ./terra view'); }
  setTimeout(watch, document.hidden ? 4000 : 1000);
}
let lost = false;

/** The tile under a screen point in 3D: walk along the ray until it goes below the land. */
function pick(px, py) {
  const ray = new THREE.Vector3(px / innerWidth * 2 - 1, 1 - py / innerHeight * 2, .5).unproject(camera).sub(camera.position).normalize();
  const p = camera.position.clone(), f = shared.uFocus.value, below = () => {
    const bend = shared.uBend.value * ((p.x - f.x) ** 2 + (p.z - f.y) ** 2);
    return p.y + bend < terrain.surface(p.x, p.z);
  };
  for (let k = 0; k < 900; k++) {
    const step = Math.max(.12, Math.min(3, (p.y - 10) * .35));
    p.addScaledVector(ray, step);
    if (below()) { for (let s = step / 2; s > .01; s /= 2) p.addScaledVector(ray, below() ? -s : s); return [p.x, p.z]; }
  }
  return null;
}

const stats = window.terraStats = { build: 0, areas: 0, fps: 0 };
let last = 0, frames = 0, mark = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.1, (now - last) / 1000); last = now; frames++;
  if (now - mark > 1000) { stats.fps = Math.round(frames * 1000 / (now - mark)); frames = 0; mark = now; }
  if (flat || !terrain) return;
  if (!calm.matches) shared.uTime.value += dt;
  controls.update();
  const t = controls.target, far = camera.position.distanceTo(t);
  t.x = Math.min(terrain.W + 10, Math.max(-10, t.x)); t.z = Math.min(terrain.H + 10, Math.max(-10, t.z));
  const floor = terrain.surface(camera.position.x, camera.position.z) + 1.2;
  if (camera.position.y < floor) camera.position.y = floor;
  shared.uFocus.value.set(t.x, t.z);
  shared.uBend.value = $('curve').checked ? .00085 * Math.min(1, 90 / far) : 0;
  if (sky.follow(t, far)) redrawShadows = true;
  if (redrawShadows) { renderer.shadowMap.needsUpdate = true; redrawShadows = false; }
  for (const c of planet.chunks.values()) for (const o of c.group.children) if (o.userData.grass) o.visible = far < 170;
  renderer.render(scene, camera);
  if (studio.rect || studio.cursor || studio.drag) studio.overlay();
}

async function openMap(next) {
  studio.loading = true;
  studio.buttons();
  try { await listMaps(); await load(next, true); }
  catch (error) { $('maps').value = name; say(error.message); }
  finally { studio.loading = false; studio.buttons(); }
}

function project(x,y) {
  if (flat) return [innerWidth/2+(x-plan.x)*plan.scale, innerHeight/2+(y-plan.y)*plan.scale];
  const f = shared.uFocus.value;
  const bend = shared.uBend.value*((x-f.x)**2+(y-f.y)**2);
  const p = new THREE.Vector3(x,terrain.surface(x,y)-bend,y).project(camera);
  return [(1+p.x)*innerWidth/2,(1-p.y)*innerHeight/2];
}

const studio = new Studio({say, render, open:openMap, setView, project, plan,
  point:(x,y)=>flat ? plan.toMap(x,y) : pick(x,y)});
plan.overlay = () => studio.overlay();
$('maps').onchange = (e) => openMap(e.target.value);
$('to2d').onclick = () => setView(true); $('to3d').onclick = () => setView(false);
$('to3d').disabled = !renderer;
$('home').onclick = () => { if (terrain) home(); };
$('grid').onchange = (e) => { shared.uGrid.value = e.target.checked ? 1 : 0; plan.grid = e.target.checked; plan.draw(); };
$('time').oninput = (e) => {
  const h = +e.target.value;
  $('clock').textContent = `${h | 0}:${String(Math.round(h % 1 * 60)).padStart(2, '0')}`;
  sky?.setHour(h); redrawShadows = true;
};
const point = (x, y) => { if (terrain) { const at = flat ? plan.toMap(x, y) : pick(x, y); $('where').textContent = at ? terrain.describe(at[0], at[1]) : 'Sky'; } };
canvas.addEventListener('pointermove', (e) => { if (!e.buttons) point(e.clientX, e.clientY); });
const sheet = $('view2d'), held = new Map();
sheet.addEventListener('pointerdown', (e) => { sheet.setPointerCapture(e.pointerId); held.set(e.pointerId, [e.clientX, e.clientY]); });
sheet.addEventListener('pointermove', (e) => {
  const was = held.get(e.pointerId);
  if (!was) return point(e.clientX, e.clientY);
  if (held.size === 2) {
    const other = [...held].find(([id]) => id !== e.pointerId)[1];
    plan.zoom(Math.hypot(e.clientX - other[0], e.clientY - other[1]) / Math.max(1, Math.hypot(was[0] - other[0], was[1] - other[1])), (e.clientX + other[0]) / 2, (e.clientY + other[1]) / 2);
  } else { plan.x -= (e.clientX - was[0]) / plan.scale; plan.y -= (e.clientY - was[1]) / plan.scale; plan.draw(); }
  held.set(e.pointerId, [e.clientX, e.clientY]);
});
for (const k of ['pointerup', 'pointercancel']) sheet.addEventListener(k, (e) => held.delete(e.pointerId));
sheet.addEventListener('wheel', (e) => { e.preventDefault(); plan.zoom(Math.exp(-e.deltaY * .0016), e.clientX, e.clientY); }, { passive: false });
addEventListener('resize', resize);

window.terra = { camera, controls, get terrain() { return terrain; }, pick, plan, setView };
$('time').oninput({ target: $('time') });
resize();
if (query.get('view') === '2d' || !renderer) setView(true);
try {
  const names = await listMaps(), asked = query.get('map');
  if (!names.length) say('Choose + to create your first island.');
  else await openMap(names.includes(asked) ? asked : names[0]);
} catch (e) { say(e.message); }
requestAnimationFrame(frame);
setTimeout(watch, 1000);
