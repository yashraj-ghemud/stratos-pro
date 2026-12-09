// Exercise real flight dynamics with a flat airfield instead of the renderer/world.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { clamp, lerp, smoothstep, DEG } from '../src/util.js';
import { landing, resetLanding, prepareLanding, stabilizeLanding, stabilizeRollout } from '../src/aircraft/landing.js';
const runway = { name: 'Test AB', x: 0, z: 0, h: 62, len: 3200, width: 45 };
const env = { wind: new THREE.Vector3(), gust: new THREE.Vector3(), W: { turb: 0, rain: 0 } };
const dependencies = { THREE, clamp, lerp, smoothstep, DEG, landing, resetLanding, prepareLanding, stabilizeLanding, stabilizeRollout,
  groundH: () => 62, terrainH: () => 62, pavedAt: () => true, obstacles: [], runways: [runway],
  carrier: { present: false, vel: new THREE.Vector3() }, deckHeight: () => null, env };
const source = readFileSync(new URL('../src/aircraft/flight.js', import.meta.url), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/\bexport /g, '');
const { jet, ctrl, resetJet, setAirSpawn, setGroundSpawn, physicsStep } = new Function(...Object.keys(dependencies), source + '\nreturn {jet, ctrl, resetJet, setAirSpawn, setGroundSpawn, physicsStep};')(...Object.values(dependencies));
function simulate(label, x, height, kts, wind = 0) {
  landing.enabled = true; env.wind.set(wind, 0, 0);
  resetJet(() => setAirSpawn(x, 64.12 + height, 4600, 0, kts, false, 0));
  ctrl.pitch = ctrl.roll = ctrl.yaw = 0; jet.vel.y = -4;
  let touchdown = null;
  for (let i = 0; i < 120 * 160 && !jet.crashed; i++) {
    physicsStep(1 / 120);
    const event = jet.events.find(e => e.type === 'touchdown');
    if (event && !touchdown) touchdown = { vs: event.data.vs, x: jet.pos.x, z: jet.pos.z };
    jet.events.length = 0;
    if (touchdown && jet.gs < 1.5) break;
  }
  console.log(label, { touchdown, stopped: jet.gs, z: jet.pos.z, damage: jet.damage, crash: jet.crashWhy });
  assert.equal(jet.crashed, false, label + ': no crash');
  assert.ok(touchdown, label + ': touchdown registered');
  assert.ok(touchdown.vs > -3, label + ': gentle sink');
  assert.ok(Math.abs(touchdown.x) < 20, label + ': centreline');
  assert.ok(Math.abs(touchdown.z) < 1600, label + ': on runway');
  assert.ok(jet.gs < 1.5 && jet.pos.z > -1600, label + ': stopped before runway end');
  assert.equal(jet.damage, 0, label + ': no landing damage');
}
simulate('standard final', 0, 170, 190);
simulate('offset + crosswind', 95, 200, 220, 7);
simulate('low final', -40, 90, 160);
landing.enabled = false;
resetJet(() => setAirSpawn(0, 230, 4600, 0, 180, true, 2));
prepareLanding(jet, ctrl, [runway], 2.12); assert.equal(landing.active, false);
landing.enabled = true; ctrl.pitch = 1;
prepareLanding(jet, ctrl, [runway], 2.12); assert.equal(landing.active, false);
ctrl.pitch = 0; jet.fcs = 'RAW';
prepareLanding(jet, ctrl, [runway], 2.12); assert.equal(landing.active, false);
jet.fcs = 'FBW'; jet.ap.on = true;
prepareLanding(jet, ctrl, [runway], 2.12); assert.equal(landing.active, false);
resetJet(() => setGroundSpawn(0, 1480, 62, 0));
prepareLanding(jet, ctrl, [runway], 2.12); assert.equal(landing.active, false);
resetJet(() => setAirSpawn(2000, 1000, 5000, 0, 600, true, 0));
for (let i = 0; i < 600; i++) physicsStep(1 / 120);
assert.equal(jet.gearPos, 1); jet.gearDown = false;
for (let i = 0; i < 600; i++) physicsStep(1 / 120);
assert.ok(jet.gearPos < 0.01, 'overspeed gear can still retract');
console.log('Manual override, RAW/AP exclusion, takeoff, and overspeed gear checks passed.');
