// STRATOS Pro — boot, menu, main loop.
import * as THREE from 'three';
import { renderer, scene, camera, csm, render, gfx, setQuality, litTree, composer } from './gfx.js';
import { T, loadTextures, setTerrainData, buildTerrain, updateTerrain, buildWater, updateWater, groundH, terrainH } from './world/terrain.js';
import * as STR from './world/structures.js';
import { env, WEATHER, applyEnvironment, buildClouds, updateSky, T_wetness } from './world/sky.js';
import { buildAirport, buildAirbase, buildMountainStrip, buildRoads, buildTowns, buildForests, placeTrees, startTrees, stepTrees, treesNeedUpdate, finishLights, setNight, updateTraffic, obstacles } from './world/structures.js';
import { buildCarrier, updateCarrier, carrier } from './world/carrier.js';
import { BASE } from './world/layout.js';
import { jetTextures, buildJet } from './aircraft/model.js';
import { mergeStatic } from './merge.js';
import { landing, resetLanding } from './aircraft/landing.js';
import { jet, ctrl, physicsStep, resetJet, GEAR_H, crash } from './aircraft/flight.js';
import { emit, updateParticles, clearParticles, buildVortex, updateVortex, explosion } from './fx.js';
import { Snd, say } from './audio.js';
import { keys, input, onKey, readInputs } from './input.js';
import { cam, CAMS, setCamMode, updateCamera } from './camera.js';
import { drawHUD, drawMap, buildRelief } from './hud.js';
import { registerAirportSpawns, M, MISSIONS, SPAWNS, startMission, missionUpdate, missionEvent, missionTarget, missionCrash, bindUI, gateGroup } from './missions.js';
import { gun, updateGun, updateDrones, drones, pipper } from './combat.js';
import { clamp, lerp, smoothstep, nextFrame, DEG, TAU } from './util.js';

const $ = (id) => document.getElementById(id);
const state = { mode: 'loading', mission: 'circuit', mapRange: 14000, smoke: 0, flares: 30, landingLight: false };
let jetModel = null, abLight = null, spot = null, spotTarget = null, socks = [];
const crashPos = new THREE.Vector3();

// ---------------- UI helpers ----------------
let calloutT = null, toastT = null;
const ui = {
  mission(k, t, s) { $('mission').classList.remove('hidden'); $('m-k').textContent = k; if (ui._t !== t) { $('m-t').innerHTML = t; ui._t = t; } $('m-s').textContent = s || ''; },
  callout(t) { const c = $('callout'); c.textContent = t; c.classList.add('show'); clearTimeout(calloutT); calloutT = setTimeout(() => c.classList.remove('show'), 1900); },
  chime() { Snd.chime(); },
  weatherName() { return WEATHER[env.weather].label; },
  windText() { return Math.round(env.windDirDeg / 10) * 10 + ' at ' + env.W.wind; },
  result(ok, why, stats) {
    state.mode = 'result';
    $('r-title').textContent = ok ? 'MISSION COMPLETE' : 'AIRCRAFT LOST'; $('r-title').classList.toggle('bad', !ok);
    $('r-why').textContent = why;
    $('r-stats').innerHTML = stats.map((s) => '<div>' + s[0] + '<span>' + s[1] + '</span></div>').join('');
    $('result').classList.remove('hidden'); $('mission').classList.add('hidden'); $('touch').classList.add('hidden');
  }
};
bindUI(ui);
function toast(t) { const c = $('toast'); c.textContent = t; c.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => c.classList.remove('show'), 1500); }

// ---------------- boot ----------------
async function boot() {
  const bar = $('load-bar'), msg = $('load-msg');
  const step = (p, m) => { bar.style.width = (p * 100).toFixed(0) + '%'; if (m) msg.textContent = m; };
  try {
    step(0.02, 'Generating 32 km of terrain…');
    const worker = new Worker(new URL('./world/terrain.worker.js', import.meta.url), { type: 'module' });
    let texP = 0, terP = 0;
    const show = (m) => step(0.03 + terP * 0.55 + texP * 0.2, m);
    const terrainDone = new Promise((res) => { worker.onmessage = (e) => { if (e.data.type === 'progress') { terP = e.data.p; show(e.data.msg + '…'); } else res(e.data); }; });
    worker.postMessage('go');
    const texDone = loadTextures((p) => { texP = p; show(); });
    const [data] = await Promise.all([terrainDone, texDone]);
    worker.terminate();
    setTerrainData(data);
    T.deckFn = null;
    step(0.8, 'Building the aircraft…'); await nextFrame();
    const JT = jetTextures();
    jetModel = buildJet(JT);
    scene.add(jetModel.group);
    abLight = new THREE.PointLight(0xff8a3a, 0, 70, 2); scene.add(abLight);
    spot = new THREE.SpotLight(0xfff0dc, 0, 1400, 0.3, 0.6, 1.2); spotTarget = new THREE.Object3D(); spot.target = spotTarget; scene.add(spot); scene.add(spotTarget);
    step(0.84, 'Building airfields, roads and towns…'); await nextFrame();
    const base = buildAirbase(); socks.push(base.windsock);
    const mt = buildMountainStrip(data.sites.mountain); if (mt) socks.push(mt.windsock);
    buildRoads(data.sites.roads);
    buildTowns(data.sites.towns);
    [[300, -170], [300, -100], [300, -30], [300, 40]].forEach((sl) => {
      const c0 = jetModel.group.clone(); c0.position.set(sl[0], BASE.h + GEAR_H + 0.03, sl[1]); c0.rotation.y = -Math.PI / 2;
      const c = mergeStatic(c0, (o) => o.material.transparent && o.material.opacity === 0);
      scene.add(c); obstacles.push({ min: new THREE.Vector3(sl[0] - 8, BASE.h, sl[1] - 5), max: new THREE.Vector3(sl[0] + 8, BASE.h + 5, sl[1] + 5) });
    });
    step(0.88, 'Positioning the carrier group…'); await nextFrame();
    const tpl = mergeStatic(jetModel.group.clone(), (o) => o.material.transparent && o.material.opacity === 0); tpl.position.set(0, 0, 0); tpl.quaternion.identity();
    buildCarrier(data.sites.carrier, tpl);
    (data.sites.airports || []).forEach((ap) => { const r = buildAirport(ap, tpl); socks.push(r.windsock); });
    T.deckFn = carrier.present ? (x, z) => { const { deckHeight } = carrierMod; return deckHeight(x, z); } : null;
    step(0.9, 'Sky, water, forests, clouds…'); await nextFrame();
    env.hour = +(localStorage.getItem('stratos_pro_hour') || 9.0);
    env.weather = localStorage.getItem('stratos_pro_weather') || 'SCATTERED';
    if (!WEATHER[env.weather]) env.weather = 'SCATTERED';
    applyEnvironment();
    T.wet.value = T_wetness.value;
    buildTerrain(gfx.Q.grid);
    buildWater(gfx.Q.water, env.sunDir);
    buildForests(QCAP);
    buildClouds(gfx.Q.clouds);
    buildVortex();
    finishLights();
    setNight(env.night);
    buildRelief();
    registerAirportSpawns();
    resetJet(() => SPAWNS.base.fn());
    placeTrees(jet.pos.x, jet.pos.z, gfx.Q.trees);
    step(0.97, 'Compiling shaders…'); await nextFrame();
    camera.position.set(16, BASE.h + 4, jet.pos.z + 10); camera.lookAt(jet.pos);
    updateTerrain(camera.position.x, camera.position.z);
    csm.update();
    renderer.compile(scene, camera);
    step(1, 'Ready');
    buildMenu();
    $('loading').classList.add('hidden'); $('menu').classList.remove('hidden');
    state.mode = 'menu';
  } catch (err) { console.error(err); msg.textContent = 'Failed to start: ' + err.message; }
}
const QCAP = 26000;
import * as carrierMod from './world/carrier.js';

// ---------------- menu ----------------
function buildMenu() {
  const cards = $('cards'); cards.innerHTML = '';
  for (const [id, m] of Object.entries(MISSIONS)) {
    const ok = !m.needs || m.needs();
    const d = document.createElement('div'); d.className = 'card' + (ok ? '' : ' off');
    d.innerHTML = '<div class="tg">' + m.tag + '</div><div class="ti">' + m.title + '</div><div class="de">' + m.desc + '</div>';
    d.onclick = () => start(id);
    cards.appendChild(d);
  }
  const sp = $('s-spawn'); sp.innerHTML = '';
  for (const [id, s] of Object.entries(SPAWNS)) { if (s.needs && !s.needs()) continue; const o = document.createElement('option'); o.value = id; o.textContent = s.label; sp.appendChild(o); }
  sp.value = localStorage.getItem('stratos_pro_spawn') || 'base';
  sp.onchange = () => { M.spawnId = sp.value; localStorage.setItem('stratos_pro_spawn', sp.value); };
  M.spawnId = sp.value;
  const ws = $('s-weather'); ws.innerHTML = '';
  for (const [id, w] of Object.entries(WEATHER)) { const o = document.createElement('option'); o.value = id; o.textContent = w.label + ' · wind ' + w.wind + ' kt'; ws.appendChild(o); }
  ws.value = env.weather;
  ws.onchange = () => { env.weather = ws.value; localStorage.setItem('stratos_pro_weather', ws.value); reapplyEnv(true); };
  const tm = $('s-time'); tm.value = env.hour;
  const tl = () => { const h = Math.floor(env.hour), mi = Math.round((env.hour - h) * 60); $('s-time-v').textContent = String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0'); };
  tl();
  tm.oninput = () => { env.hour = +tm.value; tl(); };
  tm.onchange = () => { localStorage.setItem('stratos_pro_hour', env.hour); reapplyEnv(false); };
  const fc = $('s-fcs'); fc.value = localStorage.getItem('stratos_pro_fcs') || 'FBW'; fc.onchange = () => localStorage.setItem('stratos_pro_fcs', fc.value);
  document.querySelectorAll('#s-q button').forEach((b) => { b.classList.toggle('on', b.dataset.q === gfx.qName); b.onclick = () => { setQuality(b.dataset.q); document.querySelectorAll('#s-q button').forEach((x) => x.classList.toggle('on', x === b)); buildTerrain(gfx.Q.grid); buildWater(gfx.Q.water, env.sunDir); buildClouds(gfx.Q.clouds); placeTrees(jet.pos.x, jet.pos.z, gfx.Q.trees); toast('Graphics ' + b.textContent + ' (shadow detail applies after reload)'); }; });
  const ge = $('s-geff'), geOn = () => localStorage.getItem('stratos_pro_geff') !== '0';
  ge.classList.toggle('on', geOn()); ge.onclick = () => { localStorage.setItem('stratos_pro_geff', geOn() ? '0' : '1'); ge.classList.toggle('on', geOn()); };
  const ms = $('s-mouse'), inv = $('s-invert');
  input.mouseStick = localStorage.getItem('stratos_pro_mouse') === '1'; ctrl.invert = localStorage.getItem('stratos_pro_inv') === '1';
  ms.classList.toggle('on', input.mouseStick); inv.classList.toggle('on', ctrl.invert);
  ms.onclick = () => { input.mouseStick = !input.mouseStick; ms.classList.toggle('on', input.mouseStick); localStorage.setItem('stratos_pro_mouse', input.mouseStick ? '1' : '0'); };
  inv.onclick = () => { ctrl.invert = !ctrl.invert; inv.classList.toggle('on', ctrl.invert); localStorage.setItem('stratos_pro_inv', ctrl.invert ? '1' : '0'); };
}
function reapplyEnv(rebuildClouds) {
  applyEnvironment(); T.wet.value = T_wetness.value; setNight(env.night);
  if (rebuildClouds) buildClouds(gfx.Q.clouds);
}
function start(id) {
  Snd.init(); Snd.resume();
  state.mission = id;
  clearParticles();
  resetJet(() => {});
  jet.fcs = localStorage.getItem('stratos_pro_fcs') || 'FBW';
  startMission(id);
  jetModel.group.visible = true;
  ['menu', 'result', 'pause'].forEach((x) => $(x).classList.add('hidden'));
  if (gfx.isMobile) $('touch').classList.remove('hidden');
  state.mode = 'fly'; state.smoke = 0; state.flares = 30; gun.ammo = id === 'gunnery' ? 510 : 510;
  cam.q.copy(jet.q); setCamMode(0, jet); cam.crashT = 0;
  jetModel.P.pilot.visible = true;
  placeTrees(jet.pos.x, jet.pos.z, gfx.Q.trees);
  jet.gEffects = localStorage.getItem('stratos_pro_geff') !== '0';
  input.msArmed = false;
  if (input.mouseStick) setTimeout(() => toast('MOUSE STICK ON — mouse controls the jet · U to turn off'), 600);
  if (jet.fcs === 'RAW') setTimeout(() => toast('FCS RAW: no auto-stabilisation · press F2 for fly-by-wire'), 2200);
  $('blackout').style.opacity = '0'; $('gfx').style.opacity = '0'; $('redout').style.opacity = '0';
  snapInterp(); physAcc = 0;
  clock.update();
}
function togglePause() {
  if (state.mode === 'fly') { state.mode = 'paused'; $('pause').classList.remove('hidden'); }
  else if (state.mode === 'paused') { state.mode = 'fly'; $('pause').classList.add('hidden'); clock.update(); }
}
function toMenu() { state.mode = 'menu'; ['result', 'pause', 'mission', 'touch'].forEach((x) => $(x).classList.add('hidden')); $('menu').classList.remove('hidden'); buildMenu(); resetJet(() => SPAWNS.base.fn()); jetModel.group.visible = true; gateGroup.visible = false; }
$('resume').onclick = togglePause; $('restart').onclick = () => start(state.mission); $('restart-p').onclick = () => start(state.mission);
$('menu-r').onclick = toMenu; $('menu-p').onclick = toMenu;

// ---------------- keys ----------------
const flying = () => state.mode === 'fly' && !jet.crashed;
onKey('KeyP', togglePause); onKey('Escape', togglePause);
onKey('F1', () => $('help').classList.toggle('hidden'));
onKey('KeyM', () => { Snd.setMuted(!Snd.muted); toast(Snd.muted ? 'MUTED' : 'SOUND ON'); });
onKey('KeyG', () => { if (!flying()) return; if (jet.onGround) { toast('GEAR LOCKED — WEIGHT ON WHEELS'); return; } jet.gearDown = !jet.gearDown; Snd.thud(); toast(jet.gearDown ? 'GEAR DOWN' : 'GEAR UP'); });
onKey('KeyV', () => { if (!flying()) return; jet.flaps = (jet.flaps + 1) % 3; toast('FLAPS ' + ['UP', 'HALF', 'FULL'][jet.flaps]); });
onKey('KeyB', () => { if (!flying()) return; jet.speedbrake = !jet.speedbrake; toast(jet.speedbrake ? 'SPEED BRAKE OUT' : 'SPEED BRAKE IN'); });
onKey('KeyH', () => { if (!flying()) return; jet.hookDown = !jet.hookDown; Snd.thud(); toast(jet.hookDown ? 'HOOK DOWN' : 'HOOK UP'); });
onKey('KeyK', () => {
  if (!flying()) return;
  if (jet.cat.state !== 'hooked') { toast('NOT ON A CATAPULT'); return; }
  if (jet.throttle < 0.98 || jet.rpm < 0.92) { toast('FULL POWER FIRST (HOLD R)'); return; }
  jet.cat.state = 'firing'; jet.events.push({ type: 'catFire' }); Snd.noiseHit(0.9, 220, 1.2); say('Launch', 'cat'); cam.shake = 1.2;
});
onKey('KeyC', () => { if (state.mode === 'fly') { toast('CAMERA · ' + setCamMode(cam.mode + 1, jet)); jetModel.P.pilot.visible = cam.mode !== 1; } });
onKey('KeyT', () => { env.hour = (env.hour + 1) % 24; reapplyEnv(false); toast('TIME ' + String(Math.floor(env.hour)).padStart(2, '0') + ':00'); });
onKey('KeyY', () => { if (!flying() || jet.onGround) return; if (jet.fcs !== 'FBW') { toast('AUTOPILOT NEEDS FBW'); return; } jet.ap.on = !jet.ap.on; if (jet.ap.on) { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(jet.q); jet.ap.alt = jet.pos.y; jet.ap.hdg = Math.atan2(f.x, -f.z); } toast(jet.ap.on ? 'AUTOPILOT · ALT ' + Math.round(jet.ap.alt * 3.28) + ' FT · HDG HOLD' : 'AUTOPILOT OFF'); });
onKey('KeyU', () => { input.mouseStick = !input.mouseStick; input.msArmed = false; localStorage.setItem('stratos_pro_mouse', input.mouseStick ? '1' : '0'); toast(input.mouseStick ? 'MOUSE STICK ON (move mouse · centre = neutral)' : 'MOUSE STICK OFF'); });
onKey('KeyI', () => { ctrl.invert = !ctrl.invert; toast(ctrl.invert ? 'PITCH INVERTED' : 'PITCH NORMAL'); });
onKey('F3', () => { if (!flying()) return; landing.enabled = !landing.enabled; resetLanding(); toast(landing.enabled ? 'LANDING ASSIST ON ? LINE UP, DESCEND, RELEASE CONTROLS' : 'LANDING ASSIST OFF ? MANUAL CONTROL'); });
onKey('F2', () => { if (!flying()) return; jet.fcs = jet.fcs === 'FBW' ? 'RAW' : 'FBW'; jet.ap.on = false; toast(jet.fcs === 'FBW' ? 'FLY-BY-WIRE · PROTECTIONS ON' : 'RAW FCS · NO PROTECTIONS'); say(jet.fcs === 'FBW' ? 'Flight controls normal' : 'Flight controls direct', 'fcs'); });
onKey('KeyJ', () => { if (!flying()) return; if (jet.engineOn) { jet.engineOn = false; toast('ENGINE SHUTDOWN'); } else if (!jet.starting) { if (jet.fuel <= 0) { toast('NO FUEL'); return; } jet.starting = 0.01; toast('ENGINE START…'); } });
onKey('KeyO', () => { if (!flying()) return; if (!jet.onGround && !jet.canopyOpen) { toast('CANOPY — GROUND ONLY'); return; } jet.canopyOpen = !jet.canopyOpen; toast(jet.canopyOpen ? 'CANOPY OPEN' : 'CANOPY CLOSED'); });
onKey('KeyL', () => { if (!flying()) return; state.landingLight = !state.landingLight; toast(state.landingLight ? 'LANDING LIGHT ON' : 'LANDING LIGHT OFF'); });
onKey('KeyN', () => { if (!flying()) return; state.smoke = (state.smoke + 1) % 4; toast(['SMOKE OFF', 'SMOKE WHITE', 'SMOKE RED', 'SMOKE BLUE'][state.smoke]); });
onKey('KeyZ', () => { if (!flying() || jet.onGround || state.flares <= 0) return; state.flares -= 2; for (let k = 0; k < 2; k++) { const v = jet.vel.clone().multiplyScalar(0.8).add(new THREE.Vector3((k ? 1 : -1) * 18, -12, 0).applyQuaternion(jet.q)); emit('flare', jet.pos, v, 2.2, 0.6, 3.2, 0xffffff); } Snd.noiseHit(0.25, 2500, 0.2, 'highpass'); toast('FLARES ' + state.flares); });
onKey('Tab', () => { state.mapRange = state.mapRange === 14000 ? 40000 : state.mapRange === 40000 ? 6000 : 14000; });
for (let n = 0; n <= 9; n++) onKey('Digit' + n, () => { if (!flying()) return; jet.throttle = n === 1 ? 0 : n === 0 ? 1 : n / 10; toast('THROTTLE ' + Math.round(jet.throttle * 100) + '%'); });
onKey('*', (e) => { if (state.mode === 'menu' && e.code === 'Enter') start(state.mission); });
// mouse look / orbit / map
let drag = null;
renderer.domElement.addEventListener('mousedown', (e) => { if (!input.mouseStick || e.button === 2) drag = { x: e.clientX, y: e.clientY }; });
window.addEventListener('mouseup', () => (drag = null));
window.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('mousemove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
  if (cam.mode === 1) { cam.lookYaw = clamp(cam.lookYaw - dx * 0.004, -2.6, 2.6); cam.lookPitch = clamp(cam.lookPitch - dy * 0.004, -0.6, 1.2); }
  else { if (cam.mode !== 2) setCamMode(2, jet); cam.yaw -= dx * 0.006; cam.pitch = clamp(cam.pitch + dy * 0.005, -0.3, 1.4); }
});
renderer.domElement.addEventListener('dblclick', () => { cam.lookYaw = cam.lookPitch = 0; });
renderer.domElement.addEventListener('wheel', (e) => { e.preventDefault(); if (cam.mode === 2) cam.dist = clamp(cam.dist * (e.deltaY > 0 ? 1.1 : 0.9), 9, 300); else if (state.mode === 'fly') jet.throttle = clamp(jet.throttle - Math.sign(e.deltaY) * 0.04, 0, 1.1); }, { passive: false });
// touch controls
(() => {
  const T2 = input.touch, stick = $('stick');
  $('stickzone').addEventListener('touchstart', (e) => { e.preventDefault(); Snd.init(); Snd.resume(); const t = e.changedTouches[0]; T2.id = t.identifier; T2.cx = t.clientX; T2.cy = t.clientY; stick.style.display = 'block'; stick.style.left = t.clientX + 'px'; stick.style.top = t.clientY + 'px'; }, { passive: false });
  $('stickzone').addEventListener('touchmove', (e) => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === T2.id) { let dx = t.clientX - T2.cx, dy = t.clientY - T2.cy; const l = Math.hypot(dx, dy), m = 60; if (l > m) { dx = dx / l * m; dy = dy / l * m; } T2.x = dx / m; T2.y = dy / m; stick.firstChild.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; } }, { passive: false });
  const end = (e) => { for (const t of e.changedTouches) if (t.identifier === T2.id) { T2.id = null; T2.x = T2.y = 0; stick.style.display = 'none'; } };
  $('stickzone').addEventListener('touchend', end); $('stickzone').addEventListener('touchcancel', end);
  const thr = $('thr'), set = (e) => { e.preventDefault(); const r = thr.getBoundingClientRect(); jet.throttle = clamp((r.bottom - e.touches[0].clientY) / r.height * 1.1, 0, 1.1); };
  thr.addEventListener('touchstart', set, { passive: false }); thr.addEventListener('touchmove', set, { passive: false });
  const tap = (id, code) => $(id).addEventListener('touchstart', (e) => { e.preventDefault(); const ev = new KeyboardEvent('keydown', { code }); window.dispatchEvent(ev); window.dispatchEvent(new KeyboardEvent('keyup', { code })); }, { passive: false });
  tap('tb-gear', 'KeyG'); tap('tb-flap', 'KeyV'); tap('tb-hook', 'KeyH'); tap('tb-cat', 'KeyK'); tap('tb-cam', 'KeyC'); tap('tb-pause', 'KeyP');
  const hold = (id, key) => { $(id).addEventListener('touchstart', (e) => { e.preventDefault(); T2[key] = true; $(id).classList.add('on'); }, { passive: false }); $(id).addEventListener('touchend', (e) => { e.preventDefault(); T2[key] = false; $(id).classList.remove('on'); }, { passive: false }); };
  hold('tb-brk', 'brake'); hold('tb-gun', 'fire');
})();

// ---------------- events from the aircraft ----------------
function handleEvents() {
  for (const e of jet.events) {
    missionEvent(e);
    switch (e.type) {
      case 'touchdown': Snd.screech(); for (let k = 0; k < 10; k++) emit('smoke', new THREE.Vector3(jet.pos.x + (Math.random() - 0.5) * 3, jet.pos.y - GEAR_H + 0.3, jet.pos.z), new THREE.Vector3((Math.random() - 0.5) * 3, 1, 4), 2, 9, 2.2, 0xdddddd); break;
      case 'liftoff': break;
      case 'crash': onCrash(e.data); break;
      case 'gloc': $('blackout').style.opacity = '1'; break;
      case 'glocRecover': $('blackout').style.opacity = '0'; say('Recovered', 'glocr'); break;
      case 'overG': say('Over G', 'og', 3); Snd.caution(); break;
      case 'flapsAuto': toast('FLAPS AUTO-RETRACTED (OVERSPEED)'); break;
      case 'flameout': say('Engine flame out', 'fo'); Snd.caution(); break;
      case 'engineOn': toast('ENGINE RUNNING'); break;
      case 'departure': say('Departure, departure', 'dep', 4); break;
      case 'apOff': toast('AUTOPILOT DISENGAGED'); Snd.caution(); break;
      case 'wire': Snd.noiseHit(0.8, 180, 1.0); cam.shake = 1.4; break;
      case 'trapped': toast('TRAPPED · WIRE ' + e.data); break;
      case 'canopyRip': toast('CANOPY TORN OFF'); break;
      case 'catEnd': cam.shake = 0.6; break;
      case 'rough': case 'belly': toast(e.data); Snd.noiseHit(0.8, 260, 0.9); cam.shake = 1.2; say(e.type === 'belly' ? 'Belly landing' : 'Hard landing', 'rough', 4); break;
      case 'sliding': if (Math.random() < 0.5) { emit('fire', _v1.set(jet.pos.x + (Math.random() - 0.5) * 3, jet.pos.y - 1.4, jet.pos.z + (Math.random() - 0.5) * 6), _v2.set((Math.random() - 0.5) * 6, 2, (Math.random() - 0.5) * 6), 0.35, 0.1, 0.3); emit('smoke', _v1.set(jet.pos.x, jet.pos.y - 1.2, jet.pos.z + 3), _v2.set(0, 1.5, 3), 2, 10, 2.2, 0xa89a80, 0.35); } break;
      case 'scrape': if (Math.random() < 0.3) emit('fire', e.data, new THREE.Vector3(0, 1, 4), 0.4, 0.1, 0.25); break;
    }
  }
  jet.events.length = 0;
}
function onCrash(why) {
  crashPos.copy(jet.pos);
  jetModel.group.visible = false;
  Snd.boom(); cam.shake = 2.5;
  explosion(crashPos, 1.6, jet.vel.clone().multiplyScalar(0.3));
  if (crashPos.y < 2 && groundH(crashPos.x, crashPos.z) < 0) for (let k = 0; k < 40; k++) emit('smoke', crashPos, new THREE.Vector3((Math.random() - 0.5) * 30, 20 + Math.random() * 30, (Math.random() - 0.5) * 30), 5, 30, 3, 0xffffff, 0.7);
  missionCrash(why);
  $('blackout').style.opacity = '0';
}

// ---------------- per-frame visual sync ----------------
let strobeT = 0, smokeT = 0, lastSpeechCheck = 0;
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();
function syncJet(dt) {
  const g = jetModel.group, P = jetModel.P;
  g.position.copy(jet.pos); g.quaternion.copy(jet.q);
  P.flaperons.forEach((h) => { h.rotation.x = clamp(-jet.surf.ail * h.userData.sign * 0.35 + jet.flapPos * 0.38, -0.5, 0.6); });
  P.stabs.forEach((h) => { h.rotation.x = clamp(jet.surf.elev * 0.38 - jet.surf.ail * h.userData.sign * 0.12, -0.45, 0.45); });
  P.rudder.rotation.y = clamp(-jet.surf.rud * 0.4, -0.45, 0.45);
  P.speedbrakes.forEach((h) => { h.rotation.y = h.userData.sign * jet.sbPos * 0.9; });
  const k = smoothstep(0, 1, jet.gearPos);
  jet.wheelRot += (jet.onGround ? jet.gs : 0) * dt;
  P.gear.forEach((G) => { if (G.axis === 'x') G.grp.rotation.x = (1 - k) * G.up; else G.grp.rotation.z = (1 - k) * G.up; G.grp.visible = jet.gearPos > 0.01; G.wheels.forEach((w) => (w.rotation.x = -jet.wheelRot / G.r)); if (G.steer) G.steer.rotation.y = -jet.steer * 0.5 * (jet.onGround ? 1 : 0); });
  P.hook.rotation.x = -jet.hookPos * 0.5;
  P.canopy.rotation.x = -jet.canopyPos * 0.85;
  const ab = jet.ab;
  P.flameMat.uniforms.uAB.value = ab; P.flameMat.uniforms.uTime.value += dt;
  P.flames[0].scale.set(1 + ab * 0.08, 1 + ab * 0.08, 0.5 + ab * 3.6 * (0.94 + Math.random() * 0.1));
  P.flames[1].scale.set(1, 1, 0.3 + ab * 2.0);
  P.flames.forEach((f) => (f.visible = ab > 0.02));
  P.holder.material.opacity = 0.15 * jet.rpm + ab * 0.85;
  P.holder.material.color.setRGB(1 + ab * 4, 0.42 + ab * 1.6, 0.1 + ab * 0.3);
  abLight.intensity = ab * 40; abLight.position.set(0, 0, 9).applyQuaternion(jet.q).add(jet.pos);
  const vm = Math.max(0, 1 - Math.abs(jet.mach - 0.98) / 0.06) * (jet.pos.y < 6000 ? 1 : 0.4);
  P.vapor.material.opacity = vm * 0.35; P.vapor.visible = vm > 0.01;
  strobeT += dt; P.strobe.visible = (strobeT % 1.2) < 0.08;
  // landing light
  const lightOn = state.landingLight && jet.gearPos > 0.9;
  spot.intensity = lightOn ? 40000 : 0;
  P.lamp.material.color.setRGB(lightOn ? 8 : 0.1, lightOn ? 8 : 0.1, lightOn ? 7 : 0.1);
  spot.position.copy(_v1.set(0, -1.6, -5.2).applyQuaternion(jet.q).add(jet.pos));
  spotTarget.position.copy(_v2.set(0, -12, -90).applyQuaternion(jet.q).add(jet.pos));
  // airshow smoke
  if (state.smoke && !jet.onGround && !jet.crashed) {
    smokeT -= dt;
    if (smokeT <= 0) { smokeT = 0.035; const cols = [0, 0xf4f4f4, 0xe0322a, 0x2a52e0]; P.tips.forEach((t, i) => { t.getWorldPosition(_v1); emit('trail', _v1, jet.vel.clone().multiplyScalar(0.05), 1.6, 9, 16, state.smoke === 1 ? cols[1] : (state.smoke === 2 ? (i ? cols[2] : cols[1]) : (i ? cols[3] : cols[2])), 0.85); }); }
  }
  // dust on unpaved ground, spray on water when very low
  if (jet.onGround && jet.gs > 15 && Math.random() < 0.4 && !jet.plat) emit('smoke', _v1.set(jet.pos.x, jet.pos.y - GEAR_H + 0.4, jet.pos.z), _v2.set((Math.random() - 0.5) * 4, 1.5, 6), 1.5, 8, 2, 0xb59a74, 0.25);
  const agl = jet.pos.y; if (!jet.onGround && agl < 25 && terrainH(jet.pos.x, jet.pos.z) < 0 && jet.tas > 100 && Math.random() < 0.6) emit('smoke', _v1.set(jet.pos.x, 0.5, jet.pos.z), _v2.set((Math.random() - 0.5) * 10, 4, 0), 3, 14, 1.6, 0xffffff, 0.45);
  socks.forEach((s) => { const w = env.wind; const a = Math.atan2(w.x, w.z); s.rotation.y = a + Math.PI / 2; s.rotation.z = -lerp(1.2, 0.05, clamp(env.W.wind / 20, 0, 1)); });
}
function voiceWarnings() {
  const now = performance.now() / 1000; if (now - lastSpeechCheck < 0.5) return; lastSpeechCheck = now;
  if (jet.onGround || jet.crashed) return;
  const gnd = Math.max(groundH(jet.pos.x, jet.pos.z), 0), agl = jet.pos.y - GEAR_H - gnd, sink = -jet.vel.y;
  const ahead = groundH(jet.pos.x + jet.vel.x * 5, jet.pos.z + jet.vel.z * 5);
  if ((sink > 1 && agl / sink < 6 && agl > 15 && !(jet.gearPos > 0.98 && sink < 8)) || (jet.pos.y + jet.vel.y * 5 < ahead + 20 && jet.tas > 80)) say('Pull up. Pull up.', 'pull', 2.5);
  else if (jet.stall) say('Stall', 'stall', 3);
  else if (jet.fuel < 600 && jet.fuel > 0) say('Bingo. Bingo.', 'bingo', 30);
  else if (jet.gearPos < 0.98 && agl < 240 && jet.ias < 100 && jet.vel.y < 0) say('Landing gear', 'gearw', 8);
}

// ---------------- main loop ----------------
const clock = new THREE.Timer();
let physAcc = 0;
// render-state interpolation between the fixed 120 Hz physics steps → judder-free motion at any frame rate
const prevPos = new THREE.Vector3(), prevQ = new THREE.Quaternion(), truePos = new THREE.Vector3(), trueQ = new THREE.Quaternion();
let interpOn = false;
function snapInterp() { prevPos.copy(jet.pos); prevQ.copy(jet.q); truePos.copy(jet.pos); trueQ.copy(jet.q); interpOn = false; }
// dynamic resolution: holds the frame rate steady by trading a little sharpness when the GPU is busy
const dyn = { acc: 0, n: 0, t: 0, pr: 0 };
function dynamicResolution(rawDt) {
  if (!dyn.pr) dyn.pr = renderer.getPixelRatio();
  dyn.acc += rawDt; dyn.n++; dyn.t += rawDt;
  if (dyn.t < 3) return;
  const avg = dyn.acc / dyn.n; dyn.acc = dyn.n = dyn.t = 0;
  if (state.mode !== 'fly') return;
  const maxPr = Math.min(window.devicePixelRatio || 1, gfx.Q.pr);
  let pr = dyn.pr;
  dyn.good = avg < 1 / 57 ? (dyn.good || 0) + 1 : 0;
  if (avg > 1 / 42 && pr > 0.85) pr = Math.max(0.85, pr - 0.15);          // clearly GPU-bound: drop a step
  else if (dyn.good >= 3 && pr < maxPr) { pr = Math.min(maxPr, pr + 0.1); dyn.good = 0; }   // 9 s of headroom: step back up
  if (pr !== dyn.pr) { dyn.pr = pr; renderer.setPixelRatio(pr); composer.setPixelRatio(pr); composer.setSize(window.innerWidth, window.innerHeight); }
}
function frame() {
  requestAnimationFrame(frame);
  clock.update();
  const dt = Math.min(clock.getDelta(), 0.05);
  if (state.mode === 'loading') return;
  if (state.mode === 'fly') {
    if (interpOn) { jet.pos.copy(truePos); jet.q.copy(trueQ); }
    readInputs(dt);
    physAcc += dt;
    const h = 1 / 120;
    while (physAcc >= h) { prevPos.copy(jet.pos); prevQ.copy(jet.q); physicsStep(h); physAcc -= h; }
    truePos.copy(jet.pos); trueQ.copy(jet.q);
    if (!jet.crashed && prevPos.distanceToSquared(truePos) < 400) {
      const a = physAcc / h; jet.pos.lerpVectors(prevPos, truePos, a); jet.q.slerpQuaternions(prevQ, trueQ, a); interpOn = true;
    } else interpOn = false;
    handleEvents();
    missionUpdate(dt);
    voiceWarnings();
    if (jet.crashed && Math.random() < 0.4) emit('smoke', _v1.copy(crashPos).add(_v2.set((Math.random() - 0.5) * 8, 2, (Math.random() - 0.5) * 8)), _v2.set(3, 6 + Math.random() * 4, 0), 6, 45, 7, 0x2e2a26);
    if (jet.crashed && Math.random() < 0.3 && cam.crashT < 20 && crashPos.y > 1) emit('fire', _v1.copy(crashPos).add(_v2.set((Math.random() - 0.5) * 6, 1, (Math.random() - 0.5) * 6)), _v2.set(0, 6, 0), 4, 10, 0.8);
    updateGun(dt, jet, jetModel.P.gun, input.fire && !jet.crashed, jet.onGround);
  }
  if (state.mode !== 'paused') {
    updateCarrier(dt, jet.pos, terrainH);
    if (state.mode === 'menu' && jet.plat) { /* keep spawn on deck */ }
    syncJet(dt);
    updateVortex(dt, jet, env.W.dim > 0.3 || env.W.rain ? 1 : 0.3);
    updateParticles(dt);
    updateDrones(dt);
    updateTraffic(dt);
  }
  if (state.mode === 'menu') {
    cam.yaw += dt * 0.1;
    const t = cam.yaw;
    camera.position.set(jet.pos.x + Math.sin(t) * 17, jet.pos.y + 1.1 + Math.sin(t * 0.7) * 1.2, jet.pos.z + Math.cos(t) * 17);
    camera.up.set(0, 1, 0); camera.lookAt(jet.pos.x, jet.pos.y - 0.4, jet.pos.z);
    if (Math.abs(camera.fov - 42) > 0.1) { camera.fov = 42; camera.updateProjectionMatrix(); }
  } else if (state.mode !== 'paused') updateCamera(dt, jet, crashPos);
  camera.updateMatrixWorld();
  const cp = camera.position;
  updateTerrain(cp.x, cp.z);
  updateWater(dt, cp.x, cp.z, env.sunDir, env.sunColor);
  if (treesNeedUpdate(cp.x, cp.z)) startTrees(cp.x, cp.z, gfx.Q.trees);
  stepTrees();
  updateSky(dt, camera, state.mode === 'fly' ? jet.vel : null);
  csm.update();
  // physiology overlays
  const fly = state.mode === 'fly' && !jet.crashed;
  const landingPanel = $('landing-guide');
  landingPanel.classList.toggle('hidden', !fly || !landing.runway);
  if (fly && landing.runway) {
    $('landing-stage').textContent = (landing.active ? 'ASSIST' : 'GUIDE') + ' ? ' + landing.phase + ' ? ' + landing.runway.name;
    $('landing-cue').textContent = landing.cue;
    $('landing-data').textContent = Math.round(jet.ias * 1.944) + ' kt ? ' + Math.round(Math.max(0, jet.pos.y - GEAR_H - landing.runway.h) * 3.28) + ' ft ? GEAR ' + (jet.gearPos > 0.98 ? 'DOWN' : jet.gearDown ? 'LOWERING' : 'UP') + ' ? F3 ASSIST ' + (landing.enabled ? 'ON' : 'OFF');
  }
  $('gfx').style.opacity = (fly ? clamp(jet.gloc, 0, 1) : 0).toFixed(2);
  $('redout').style.opacity = (fly ? jet.redout * 0.8 : 0).toFixed(2);
  Snd.update({ rpm: jet.rpm, ab: jet.ab, speed: jet.tas, cockpit: cam.mode === 1, onGround: jet.onGround, gs: jet.gs, paused: state.mode !== 'fly' || jet.crashed, canopy: jet.canopyPos > 0.1, rain: env.W.rain || 0, buffet: (jet.stall ? 0.6 : 0) + (jet.departed ? 0.8 : 0) + Math.max(0, jet.g - 7) * 0.1 });
  if (env.lightning > 0.95) Snd.thunder();
  render();
  const target = missionTarget && state.mode === 'fly' ? missionTarget() : null;
  const gunMode = M.id === 'gunnery' || input.fire || gun.firing;
  drawHUD({ jet, mode: state.mode, camMode: cam.mode, target, gunMode, pip: gunMode ? pipper(jet, jetModel.P.gun) : null, extra: { ammo: gun.ammo }, stick: input.mouseStick ? { x: ctrl.roll, y: ctrl.pitch, armed: input.msArmed } : null });
  drawMap({ jet, mode: state.mode, gates: M.id === 'circuit' ? M.gates : null, gateIdx: M.gateIdx, roads: T.sites && T.sites.roads, towns: T.sites && T.sites.towns, drones, target, range: state.mapRange });
  if (gfx.isMobile && state.mode === 'fly') { $('thr-f').style.height = (jet.throttle / 1.1 * 100).toFixed(0) + '%'; $('thr-v').textContent = Math.round(jet.throttle * 100) + '%'; }
}
// if the GPU driver resets the WebGL context the canvas goes black — recover instead of staying dark
renderer.domElement.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  toast('GRAPHICS DRIVER RESET — RELOADING…');
  try { localStorage.setItem('stratos_pro_q', gfx.qName === 'high' ? 'medium' : 'low'); } catch (err) {}
  setTimeout(() => location.reload(), 1200);
});
frame();
boot();
window.__SIM = { STR, csm, composer, drones, gun, jet, ctrl, state, M, start, groundH, terrainH, T, env, carrier, scene, renderer, THREE, setCamMode: (i) => setCamMode(i, jet), keys, physicsStep };
