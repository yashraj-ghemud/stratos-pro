// Missions: objectives, spawns, guidance targets and scoring.
import * as THREE from 'three';
import { scene, lit } from './gfx.js';
import { T, groundH, terrainH } from './world/terrain.js';
import { BASE, STRIP, HIGHWAY_X } from './world/layout.js';
import { carrier, toWorld, LAND_ORIGIN, LAND_DIR, DECK_Y, CATS, WIRES } from './world/carrier.js';
import { jet, setGroundSpawn, setDeckSpawn, setAirSpawn, GEAR_H } from './aircraft/flight.js';
import { landing } from './aircraft/landing.js';
import { spawnDrones, clearDrones, aliveDrones, drones, gun } from './combat.js';
import { say } from './audio.js';
import { TAU } from './util.js';

const _v = new THREE.Vector3();
export const gateGroup = new THREE.Group();
export const M = { id: 'free', phase: '', time: 0, gates: [], gateIdx: 0, lastSide: 0, result: null, msg: null, spawnId: 'base', score: {} };
let ui = null;
export function bindUI(u) { ui = u; }
const tell = (k, t, s) => ui && ui.mission(k, t, s);
const call = (t) => ui && ui.callout(t);

function buildGates() {
  scene.remove(gateGroup); gateGroup.clear(); M.gates = [];
  const C = { x: -2000, z: -11500 }, R = 7600;
  for (let i = 0; i < 7; i++) {
    const a = Math.PI + i / 7 * TAU * 0.86;
    const x = C.x + Math.sin(a) * R * (i % 2 ? 0.85 : 1), z = C.z - Math.cos(a) * R;
    let hmax = groundH(x, z);
    for (let k = 0; k < 9; k++) { const aa = k / 9 * TAU; hmax = Math.max(hmax, groundH(x + Math.cos(aa) * 500, z + Math.sin(aa) * 500)); }
    M.gates.push({ pos: new THREE.Vector3(x, Math.max(hmax + 260 + (i % 3) * 120, 420), z), name: 'GATE ' + (i + 1) });
  }
  const on = lit(new THREE.MeshStandardMaterial({ color: 0x2a1a08, emissive: 0xffa53a, emissiveIntensity: 2.5, roughness: 0.4, metalness: 0.5 }));
  const off = lit(new THREE.MeshStandardMaterial({ color: 0x1a1208, emissive: 0x8a5a22, emissiveIntensity: 0.8, roughness: 0.4, metalness: 0.5 }));
  M.gates.forEach((g, i) => {
    const next = M.gates[i + 1] ? M.gates[i + 1].pos : new THREE.Vector3(0, 400, 9000), prev = i ? M.gates[i - 1].pos : new THREE.Vector3(0, BASE.h, -1600);
    g.normal = new THREE.Vector3().subVectors(next, prev).setY(0).normalize();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(70, 2.6, 12, 72), off);
    ring.position.copy(g.pos); ring.lookAt(_v.copy(g.pos).add(g.normal));
    for (let k = 0; k < 8; k++) { const b = new THREE.Mesh(new THREE.SphereGeometry(3.4, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.2, 1.2) })); const a = k / 8 * TAU; b.position.set(Math.cos(a) * 70, Math.sin(a) * 70, 0); ring.add(b); }
    gateGroup.add(ring); g.mesh = ring;
  });
  M.ringOn = on; M.ringOff = off;
  scene.add(gateGroup);
}

const sites = () => T.sites;
export const SPAWNS = {
  base:    { label: 'Airbase · runway 36', fn: () => { setGroundSpawn(0, BASE.len / 2 - 120, BASE.h, 0); } },
  carrier: { label: 'Carrier · catapult 1', fn: () => { catSpawn(0); }, needs: () => carrier.present },
  highway: { label: 'Highway strip', fn: () => { setGroundSpawn(HIGHWAY_X, STRIP.z1 - 80, sites().roads[0].stripH, 0); } },
  mountain:{ label: 'Eagle Pass (mountain)', fn: () => { const m = sites().mountain; setGroundSpawn(m.x, m.z + m.len / 2 - 80, m.h, 0); }, needs: () => !!sites().mountain },
  air:     { label: 'Airborne · 6000 ft', fn: () => { setAirSpawn(0, 1830, 6000, 0, 330, false, 0); } }
};
export function registerAirportSpawns() {
  (T.sites.airports || []).forEach((ap, i) => {
    SPAWNS['ap' + i] = { label: ap.name + ' · runway 36', fn: () => setGroundSpawn(ap.x, ap.z + ap.len / 2 - 140, ap.h, 0) };
    SPAWNS['apf' + i] = { label: ap.name + ' · 10 nm final', fn: () => { approachSpawn({ x: ap.x, z: ap.z, h: ap.h, len: ap.len }, 18500, 3000, 250); } };
  });
}
function catSpawn(k) {
  const c = CATS[k];
  setDeckSpawn(c.x, c.z0, 0);
  jet.cat = { state: 'hooked', idx: k, z1: c.z1 };
  jet.flaps = 1; jet.flapPos = 0.5;
}
function approachSpawn(runway, distM, altFt, kts) {
  const thrZ = runway.z + runway.len / 2;
  setAirSpawn(runway.x, runway.h + GEAR_H + altFt / 3.28, thrZ + distM, 0, kts, false, 0);
}

export const MISSIONS = {
  landing: {
    title: 'Easy Landing', tag: 'PRACTICE · ASSISTED APPROACH', desc: 'Start lined up with the airbase. Learn the approach, gentle flare and auto braking. F3 switches assist on/off.',
    start() {
      landing.enabled = true; jet.fcs = 'FBW';
      setAirSpawn(0, BASE.h + GEAR_H + 170, BASE.len / 2 + 3000, 0, 190, true, 2);
      jet.vel.y = -4; M.phase = 'final'; gateGroup.visible = false;
    },
    target() { return { pos: new THREE.Vector3(0, BASE.h, BASE.len / 2 - 250), name: 'RWY 36' }; },
    text() {
      return M.phase === 'rollout'
        ? ['STEP 3 · STOP', 'Auto brakes slow the jet. Keep straight; <b>SPACE</b> adds brakes.']
        : ['EASY LANDING · FOLLOW THE GREEN GUIDE', 'Keep controls centred for assisted speed, descent and flare. <b>F3</b> toggles assist; <b>W/S</b> pitch, <b>A/D</b> roll override it.'];
    },
    update() {
      if (M.phase === 'rollout' && jet.onGround && jet.gs < 1.5) {
        finish(true, 'Landing practice complete', [['TOUCHDOWN', M.landVS + ' fpm'], ['TIME', M.time.toFixed(0) + ' s'], ['NEXT', 'Try a circuit, then return to runway 36']]);
      }
    },
    on(e) { if (e.type === 'touchdown' && !e.data.deck) { M.phase = 'rollout'; landCallout(e.data.vs); } }
  },
  circuit: {
    title: 'Mountain Circuit', tag: 'TAKEOFF · 7 GATES · LAND', desc: 'Take off from STRATOS AB, thread seven gates through the valleys and land back on runway 36.',
    start() { setGroundSpawn(0, BASE.len / 2 - 120, BASE.h, 0); gateGroup.visible = true; M.phase = 'ready'; say('Stratos zero seven, runway three six, wind ' + windStr() + ', cleared for takeoff.', 'atc', 1, true); },
    target() { if (M.phase === 'course') return M.gates[M.gateIdx]; if (M.phase === 'return') return { pos: new THREE.Vector3(0, BASE.h + 480, BASE.len / 2 + 8500), name: 'IAF' }; if (M.phase === 'final') return { pos: new THREE.Vector3(0, BASE.h, BASE.len / 2 - 300), name: 'RWY 36' }; return null; },
    text() {
      switch (M.phase) {
        case 'ready': return ['STEP 1 · TAKEOFF', 'Hold <b>R</b> to full power (keep holding past 100% for afterburner). Rotate with <b>S</b> at ~150 kt.'];
        case 'roll': return ['STEP 1 · TAKEOFF ROLL', 'Keep it on the centreline with <b>Q</b>/<b>E</b>. Rotate at <b>150 kt</b>.'];
        case 'climb': return ['STEP 2 · CLIMB OUT', 'Positive rate — <b>G</b> gear up, climb through 1500 ft.'];
        case 'course': return ['STEP 3 · GATE ' + (M.gateIdx + 1) + ' / 7', 'Fly through the orange gates. Follow the diamond on your HUD.'];
        case 'return': return ['STEP 4 · RETURN', 'Head for the <b>IAF</b> south of the field, ~1500 ft, 220 kt.'];
        case 'final': return ['STEP 5 · LAND', 'Follow the ILS needles. <b>G</b> gear, <b>V</b> full flaps, ~150 kt, flare, <b>SPACE</b> brakes.'];
        case 'rollout': return ['STEP 5 · ROLLOUT', 'Idle (<b>1</b>) and brake to a full stop.'];
      }
      return ['', ''];
    },
    update(dt) {
      const kts = jet.ias * 1.944;
      if (M.phase === 'ready' && kts > 20) M.phase = 'roll';
      if (M.phase === 'roll') { if (kts > 120 && !M.c1) { M.c1 = 1; call('V1'); say('V one', 'v1'); } if (kts > 145 && !M.c2) { M.c2 = 1; call('ROTATE'); say('Rotate', 'rot'); } }
      if (M.phase === 'climb' && jet.pos.y - BASE.h > 450) { M.phase = 'course'; M.gates[0].mesh.material = M.ringOn; }
      if (M.phase === 'course') gatePass();
      if (M.phase === 'return' && jet.pos.distanceTo(this.target().pos) < 2400) { M.phase = 'final'; call('CLEARED TO LAND'); say('Stratos zero seven, runway three six, cleared to land.', 'atc2', 1, true); }
      if (M.phase === 'rollout' && jet.onGround && jet.gs < 1.5) finishLanding('Runway 36');
    },
    on(e) { if (e.type === 'liftoff' && (M.phase === 'roll' || M.phase === 'ready')) { M.phase = 'climb'; call('POSITIVE RATE'); say('Positive rate', 'pr'); } if (e.type === 'touchdown' && (M.phase === 'final' || M.phase === 'return')) { M.phase = 'rollout'; landCallout(e.data.vs); } }
  },
  catLaunch: {
    title: 'Catapult Launch', tag: 'CARRIER · CAT SHOT', desc: 'You are hooked up on catapult 1 of CVN-77. Run up to full power, launch, climb out and recover at STRATOS AB.', needs: () => carrier.present,
    start() { catSpawn(0); M.phase = 'ready'; gateGroup.visible = false; say('Seven seven, cat one, tension. Run it up.', 'atc', 1, true); },
    target() { if (M.phase === 'return') return { pos: new THREE.Vector3(0, BASE.h + 480, BASE.len / 2 + 8500), name: 'IAF' }; if (M.phase === 'final') return { pos: new THREE.Vector3(0, BASE.h, BASE.len / 2 - 300), name: 'RWY 36' }; return null; },
    text() {
      if (M.phase === 'ready') return ['STEP 1 · CAT SHOT', 'Hold <b>R</b> to 100% (afterburner optional), then press <b>K</b> to salute & launch. Hands off the stick!'];
      if (M.phase === 'shot') return ['STEP 1 · CAT SHOT', 'Stand by…'];
      if (M.phase === 'climb') return ['STEP 2 · CLEAR THE SHIP', '<b>G</b> gear up, climb to 1500 ft.'];
      if (M.phase === 'return') return ['STEP 3 · RECOVER', 'Fly to the <b>IAF</b> and land on runway 36 at STRATOS AB.'];
      if (M.phase === 'final') return ['STEP 3 · LAND', 'Follow the ILS needles, gear + full flaps, ~150 kt.'];
      return ['STEP 3 · ROLLOUT', 'Brake to a full stop.'];
    },
    update(dt) {
      if (M.phase === 'climb' && jet.pos.y > 450) M.phase = 'return';
      if (M.phase === 'return' && jet.pos.distanceTo(this.target().pos) < 2400) { M.phase = 'final'; call('CLEARED TO LAND'); }
      if (M.phase === 'rollout' && jet.onGround && jet.gs < 1.5) finishLanding('Runway 36');
    },
    on(e) {
      if (e.type === 'catFire') { M.phase = 'shot'; }
      if ((e.type === 'offDeck' || e.type === 'liftoff') && (M.phase === 'shot' || M.phase === 'ready')) { M.phase = 'climb'; call('GOOD SHOT'); say('Good shot', 'gs'); }
      if (e.type === 'touchdown' && !e.data.deck && (M.phase === 'final' || M.phase === 'return')) { M.phase = 'rollout'; landCallout(e.data.vs); }
    }
  },
  trap: {
    title: 'Carrier Trap', tag: 'CARRIER · ARRESTED LANDING', desc: 'Final approach to a moving deck. Hook down, keep the ball centred and catch a wire — the 3-wire is perfect.', needs: () => carrier.present,
    start() {
      const p = toWorld(new THREE.Vector3(LAND_ORIGIN.x - LAND_DIR.x * 3200, 0, LAND_ORIGIN.z - LAND_DIR.z * 3200), new THREE.Vector3());
      const yaw = carrier.heading - 9 * Math.PI / 180;
      setAirSpawn(p.x, DECK_Y + 3260 * Math.tan(3.5 * Math.PI / 180) + 2.12, p.z, yaw, 150, true, 2);
      jet.throttle = 0.6; jet.rpm = 0.7; jet.hookDown = false;
      jet.vel.add(carrier.vel);
      M.phase = 'final'; gateGroup.visible = false;
      say('Seven seven, three quarter mile, call the ball.', 'atc', 1, true);
    },
    target() { return null; },
    text() {
      if (M.phase === 'final') return ['CARRIER TRAP', '<b>H</b> hook down! Fly the ball (left of HUD) — ball above the green datum = high. Line up on the angled deck. ~140 kt. Full power on touchdown.'];
      if (M.phase === 'trapped') return ['TRAPPED', 'Throttle idle.'];
      return ['BOLTER', 'Missed the wires — full power, climb out and come around.'];
    },
    update() { if (M.phase === 'trapped' && jet.gs < 0.5) finish(true, 'Trapped on wire ' + jet.arrest.wire, [['WIRE', '#' + jet.arrest.wire + (jet.arrest.wire === 3 ? ' (OK)' : '')], ['SINK', (M.vs || 0) + ' fpm'], ['GRADE', jet.arrest.wire === 3 ? 'OK 3-WIRE' : jet.arrest.wire === 2 || jet.arrest.wire === 4 ? 'FAIR' : 'NO GRADE']]); },
    on(e) {
      if (e.type === 'touchdown' && e.data.deck) M.vs = Math.round(-e.data.vs * 196.85);
      if (e.type === 'wire') { M.phase = 'trapped'; call('WIRE ' + e.data); say(e.data === 3 ? 'Three wire. Nice.' : 'Wire ' + e.data, 'wire'); }
      if (e.type === 'bolter') { M.phase = 'bolter'; call('BOLTER BOLTER'); say('Bolter, bolter, bolter', 'bolt'); }
      if (e.type === 'liftoff' && M.phase === 'bolter') M.phase = 'final';
    }
  },
  highway: {
    title: 'Highway Strip', tag: 'ROAD LANDING · E7', desc: 'The airbase is closed. Land on the 2.5 km highway strip on the E7, stop, then take off again from the road.',
    start() { const r = { x: HIGHWAY_X, z: (STRIP.z0 + STRIP.z1) / 2, h: sites().roads[0].stripH, len: STRIP.z1 - STRIP.z0 }; approachSpawn(r, 9000, 1600, 240); M.phase = 'final'; gateGroup.visible = false; say('Stratos zero seven, base closed. Divert highway strip E seven, runway three six.', 'atc', 1, true); },
    target() { if (M.phase === 'final') return { pos: new THREE.Vector3(HIGHWAY_X, sites().roads[0].stripH, STRIP.z1 - 200), name: 'E7 STRIP' }; return null; },
    text() {
      if (M.phase === 'final') return ['HIGHWAY LANDING', 'Line up with the road. <b>G</b> gear, <b>V</b> full flaps, ~145 kt, use the ILS needles. It is only 24 m wide!'];
      if (M.phase === 'rollout') return ['ROLLOUT', 'Brake to a stop on the road.'];
      if (M.phase === 'stopped') return ['ROAD TAKEOFF', 'Now take off again from the road. Flaps half (<b>V</b>), full power.'];
      return ['', ''];
    },
    update() { if (M.phase === 'rollout' && jet.onGround && jet.gs < 1.5) { M.phase = 'stopped'; M.landVS = M.landVS || 0; call('STOPPED ON THE ROAD'); jet.flaps = 1; } if (M.phase === 'stopped' && !jet.onGround && jet.pos.y - sites().roads[0].stripH > 120) finish(true, 'Highway landing and road takeoff', [['TOUCHDOWN', M.landVS + ' fpm'], ['TIME', M.time.toFixed(0) + ' s'], ['RATING', M.landVS < 300 ? 'ACE' : 'GOOD']]); },
    on(e) { if (e.type === 'touchdown' && M.phase === 'final') { M.phase = 'rollout'; M.landVS = Math.round(-e.data.vs * 196.85); landCallout(e.data.vs); } }
  },
  mountain: {
    title: 'Eagle Pass', tag: 'HIGH ALTITUDE · SHORT STRIP', desc: 'A 1700 m strip high in the mountains. Thin air means higher true speed and longer rollout. Get it down and stop before the end.', needs: () => !!sites().mountain,
    start() { const m = sites().mountain; approachSpawn({ x: m.x, z: m.z, h: m.h, len: m.len }, 9500, 1700, 230); M.phase = 'final'; gateGroup.visible = false; say('Eagle Pass traffic, Stratos zero seven, nine miles south, landing three six.', 'atc', 1, true); },
    target() { const m = sites().mountain; return M.phase === 'final' ? { pos: new THREE.Vector3(m.x, m.h, m.z + m.len / 2 - 150), name: 'EAGLE PASS' } : null; },
    text() { const m = sites().mountain; return M.phase === 'final' ? ['MOUNTAIN STRIP · ' + Math.round(m.h * 3.28) + ' ft', 'Short runway: aim for the very start, ~140 kt, full flaps, max braking after touchdown.'] : ['ROLLOUT', 'Max braking — hold <b>SPACE</b>.']; },
    update() { const m = sites().mountain; if (M.phase === 'rollout' && jet.onGround && jet.gs < 1.5) { const left = Math.round(jet.pos.z - (m.z - m.len / 2)); finish(true, 'Stopped at Eagle Pass', [['TOUCHDOWN', M.landVS + ' fpm'], ['RUNWAY LEFT', left + ' m'], ['RATING', left > 300 && M.landVS < 400 ? 'ACE' : left > 0 ? 'GOOD' : 'OVERRUN']]); } },
    on(e) { if (e.type === 'touchdown' && M.phase === 'final') { M.phase = 'rollout'; M.landVS = Math.round(-e.data.vs * 196.85); landCallout(e.data.vs); } }
  },
  gunnery: {
    title: 'Gunnery Range', tag: 'CANNON · 6 TARGET DRONES', desc: 'Six target drones orbit over the range. Use the lead-computing pipper and the 20 mm cannon (X or mouse) to shoot them all down.',
    start() { setAirSpawn(0, 1900, -2000, 0, 380, false, 0); spawnDrones(new THREE.Vector3(0, 0, -11000), 6); gun.ammo = 510; gun.rounds = gun.hits = 0; M.phase = 'fight'; gateGroup.visible = false; say('Range is hot. Six targets, cleared to engage.', 'atc', 1, true); },
    target() { let best = null, bd = 1e9; for (const d of drones) if (!d.dead) { const r = d.m.position.distanceTo(jet.pos); if (r < bd) { bd = r; best = d; } } return best ? { pos: best.m.position, name: 'TGT' } : null; },
    text() { return ['GUNNERY · ' + (6 - aliveDrones()) + ' / 6 DOWN', 'Put the pipper on a drone and fire with <b>X</b> (or click with mouse-stick on). Ammo ' + gun.ammo]; },
    update() { if (M.phase === 'fight' && aliveDrones() === 0) finish(true, 'All targets destroyed', [['TIME', M.time.toFixed(0) + ' s'], ['ROUNDS', gun.rounds], ['ACCURACY', (gun.rounds ? Math.round(gun.hits / gun.rounds * 100) : 0) + '%']]); if (M.phase === 'fight' && gun.ammo <= 0 && aliveDrones() > 0 && !M.winch) { M.winch = 1; call('WINCHESTER'); say('Winchester', 'win'); } },
    on() {}
  },
  crossCountry: {
    title: 'Cross-Country', tag: 'AIRPORT HOP · LONG FLIGHT', desc: 'Take off from STRATOS AB and fly to the farthest regional airport. Follow the HUD diamond and the ILS, land and stop on its runway.', needs: () => (T.sites.airports || []).length > 0,
    start() {
      setGroundSpawn(0, BASE.len / 2 - 120, BASE.h, 0); gateGroup.visible = false;
      let best = null, bd = -1; for (const ap of T.sites.airports) { const d = Math.hypot(ap.x, ap.z); if (d > bd) { bd = d; best = ap; } }
      M.dest = best; M.phase = 'ready';
      say('Stratos zero seven, cleared to ' + best.name.toLowerCase() + ', runway three six, cleared for takeoff.', 'atc', 1, true);
    },
    target() { const a = M.dest; if (!a) return null; if (M.phase === 'final' || M.phase === 'rollout') return { pos: new THREE.Vector3(a.x, a.h, a.z + a.len / 2 - 300), name: a.code + ' RWY 36' }; return { pos: new THREE.Vector3(a.x, a.h + 600, a.z + a.len / 2 + 9000), name: a.code + ' IAF' }; },
    text() {
      const a = M.dest, d = a ? (Math.hypot(jet.pos.x - a.x, jet.pos.z - a.z) / 1852).toFixed(0) : 0;
      if (M.phase === 'ready' || M.phase === 'cruise') return ['CROSS-COUNTRY · ' + (a ? a.name : ''), 'Climb out, raise the gear and fly to the <b>IAF</b> diamond south of ' + (a ? a.code : '') + ' · ' + d + ' nm.'];
      if (M.phase === 'final') return ['APPROACH · ' + a.name, 'Follow the ILS needles: gear <b>G</b>, full flaps <b>V</b>, ~150 kt, land on runway 36.'];
      return ['ROLLOUT', 'Brake to a full stop (<b>SPACE</b>).'];
    },
    update() {
      const a = M.dest; if (!a) return;
      if (M.phase === 'ready' && !jet.onGround) M.phase = 'cruise';
      if (M.phase === 'cruise' && Math.hypot(jet.pos.x - a.x, jet.pos.z - (a.z + a.len / 2 + 9000)) < 3500) { M.phase = 'final'; call('CLEARED TO LAND'); say(a.name.toLowerCase() + ' tower, cleared to land runway three six.', 'atc2', 1, true); }
      if (M.phase === 'rollout' && jet.onGround && jet.gs < 1.5) finish(true, 'Landed at ' + a.name, [['DISTANCE', (Math.hypot(a.x, a.z) / 1852).toFixed(0) + ' nm'], ['TIME', (M.time / 60).toFixed(1) + ' min'], ['TOUCHDOWN', M.landVS + ' fpm'], ['FUEL LEFT', Math.round(jet.fuel) + ' kg'], ['MAX SPEED', Math.round(jet.maxSpeed * 1.944) + ' kt'], ['RATING', M.landVS < 300 ? 'ACE' : 'GOOD']]);
    },
    on(e) { if (e.type === 'touchdown' && (M.phase === 'final' || M.phase === 'cruise') && M.dest && Math.abs(jet.pos.x - M.dest.x) < 60 && Math.abs(jet.pos.z - M.dest.z) < M.dest.len / 2 + 50) { M.phase = 'rollout'; landCallout(e.data.vs); } }
  },
  free: {
    title: 'Free Flight', tag: 'ANY SPAWN · NO RULES', desc: 'Fly anywhere: the airbase, the carrier, the highway strip, the mountains, or start in the air.',
    start() { const s = SPAWNS[M.spawnId] || SPAWNS.base; if (s.needs && !s.needs()) SPAWNS.base.fn(); else s.fn(); M.phase = 'free'; gateGroup.visible = false; },
    target() { return null; },
    text() { return ['FREE FLIGHT', 'Weather: <b>' + (ui ? ui.weatherName() : '') + '</b>. Explore — carrier, highway strip, Eagle Pass, towns.']; },
    update() {}, on() {}
  }
};
function windStr() { return (ui ? ui.windText() : 'calm'); }
function landCallout(vs) { const fpm = Math.round(-vs * 196.85); call(fpm < 250 ? 'BUTTER · ' + fpm + ' FPM' : fpm < 600 ? 'GOOD LANDING · ' + fpm + ' FPM' : 'FIRM · ' + fpm + ' FPM'); M.landVS = fpm; }
function finishLanding(where) {
  const fpm = M.landVS || 0;
  finish(true, 'Stopped on ' + where, [['TIME', M.time.toFixed(0) + ' s'], ['GATES', M.gateIdx + '/7'], ['TOUCHDOWN', fpm + ' fpm'], ['MAX SPEED', Math.round(jet.maxSpeed * 1.944) + ' kt'], ['MAX G', jet.maxG.toFixed(1)], ['RATING', fpm < 250 ? 'ACE' : fpm < 600 ? 'GOOD' : 'FIRM']]);
}
function gatePass() {
  const g = M.gates[M.gateIdx];
  const side = Math.sign(_v.copy(jet.pos).sub(g.pos).dot(g.normal));
  if (M.lastSide < 0 && side >= 0 && jet.pos.distanceTo(g.pos) < 72) {
    ui && ui.chime(); call(g.name + ' ✓');
    g.mesh.visible = false; M.gateIdx++;
    if (M.gateIdx >= M.gates.length) M.phase = 'return'; else M.gates[M.gateIdx].mesh.material = M.ringOn;
  }
  M.lastSide = side;
}
function finish(ok, why, stats) { if (M.result) return; M.result = { ok, why, stats }; ui && ui.result(ok, why, stats); }

export function startMission(id) {
  if (!M.gates.length) buildGates();
  M.id = id; M.time = 0; M.gateIdx = 0; M.lastSide = 0; M.result = null; M.c1 = M.c2 = 0; M.landVS = 0; M.winch = 0;
  M.gates.forEach((g) => { g.mesh.visible = true; g.mesh.material = M.ringOff; });
  clearDrones();
  MISSIONS[id].start();
}
export function missionUpdate(dt) {
  if (jet.crashed || M.result) return;
  M.time += dt;
  const mi = MISSIONS[M.id];
  mi.update(dt);
  const [k, t] = mi.text();
  tell(k, t, M.id === 'circuit' && M.phase === 'course' ? 'Time ' + M.time.toFixed(0) + ' s' : '');
}
export function missionEvent(e) { if (!M.result) MISSIONS[M.id].on(e); }
export function missionTarget() { return MISSIONS[M.id].target(); }
export function missionCrash(why) {
  if (M.result) return;
  M.result = { ok: false };
  setTimeout(() => ui && ui.result(false, why, [['FLIGHT TIME', M.time.toFixed(0) + ' s'], ['MAX SPEED', Math.round(jet.maxSpeed * 1.944) + ' kt'], ['MAX G', jet.maxG.toFixed(1)], ['MACH', jet.mach.toFixed(2)]]), 3200);
}
