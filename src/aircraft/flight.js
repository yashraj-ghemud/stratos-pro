// Flight dynamics + aircraft systems.
//  • Aerodynamics: lift/drag/side force vs AoA, sideslip, Mach (transonic drag rise), air density, ground effect.
//  • Air mass: wind, gusts and turbulence — all aerodynamics use the air-relative velocity.
//  • Two flight-control laws: FBW (G-command / attitude-hold with gear down, AoA + G limiters)
//    and RAW (direct surfaces with stability derivatives: real stalls, over-G, departures and spins).
//  • Engine with spool-up, start/stop, afterburner, fuel burn and flameout; mass changes with fuel.
//  • Gear (no overspeed damage), flaps (auto-retract), speed brake, wheel brakes, nosewheel steering.
//  • Pilot physiology: G-LOC and red-out.  Structural over-G failure.
//  • Carrier ops: moving deck, arresting wires, bolters, catapult launches.
import * as THREE from 'three';
import { clamp, lerp, smoothstep, DEG } from '../util.js';
import { groundH, terrainH } from '../world/terrain.js';
import { landing, resetLanding, prepareLanding, stabilizeLanding, stabilizeRollout } from './landing.js';
import { pavedAt, obstacles, runways } from '../world/structures.js';
import { carrier, deckHeight, toLocal, toWorld, landingFrame, WIRES, DECK_Y, hitsIsland } from '../world/carrier.js';
import { env } from '../world/sky.js';

export const GEAR_H = 2.12, GRAV = 9.81;
const AC = { empty: 9300, stores: 650, S: 27.9, CL0: 0.12, CLA: 4.3, ALPHA_STALL: 0.42, ALPHA_LIM: 0.44, T_DRY: 79000, T_AB: 129000, K: 0.11, FUEL_INT: 3200, FUEL_EXT: 2200 };
export const jet = {
  pos: new THREE.Vector3(), vel: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), air: new THREE.Vector3(),
  onGround: true, plat: false, lp: new THREE.Vector3(), lyaw: 0, yaw: 0, pitchG: 0, gs: 0,
  throttle: 0, rpm: 0.25, engineOn: true, starting: 0, ab: 0, fuel: 5400, flow: 0,
  gearDown: true, gearPos: 1, flaps: 1, flapPos: 0.5, sbPos: 0, speedbrake: false, brakes: false,
  hookDown: false, hookPos: 0, canopyOpen: false, canopyPos: 0,
  alpha: 0, beta: 0, mach: 0, g: 1, ias: 0, tas: 0, maxG: 1, maxSpeed: 0, crashed: false, crashWhy: '', airborne: false, stall: false,
  surf: { ail: 0, elev: 0, rud: 0 }, wheelRot: 0, steer: 0, landingVS: null, scrape: 0,
  fcs: 'FBW', trim: 0, gStress: 0, gloc: 0, glocT: 0, redout: 0, damage: 0, departed: false,
  ap: { on: false, alt: 0, hdg: 0 }, arrest: { wire: 0, decel: 0 }, cat: { state: 'none', idx: 0 }, events: []
};
export const ctrl = { pitch: 0, roll: 0, yaw: 0, invert: false };
export const mass = () => AC.empty + AC.stores + jet.fuel;
const ev = (type, data) => jet.events.push({ type, data });
const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3(), _vb = new THREE.Vector3(), _qi = new THREE.Quaternion();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _dq = new THREE.Quaternion(), _e = new THREE.Euler(), _w = new THREE.Vector3();
export const RHO = (alt) => 1.225 * Math.pow(Math.max(0.05, 1 - 2.2558e-5 * Math.max(alt, 0)), 4.256);
export const SOUND = (alt) => Math.max(295, 340.3 - Math.max(alt, 0) * 0.0040);
function CL(a, flap) {
  const as = AC.ALPHA_STALL, aa = Math.abs(a);
  let c;
  if (aa <= as) c = AC.CL0 + AC.CLA * a;
  else { const s = Math.sign(a); c = (AC.CL0 + AC.CLA * as * s) * Math.max(0.42, 1 - (aa - as) * 2.4); }
  return c + flap * 0.38 * (1 - smoothstep(0.3, 0.6, aa));
}
function CD(cl, mach, a) {
  let cd0 = 0.021 + 0.034 * smoothstep(0.82, 1.05, mach) - 0.012 * smoothstep(1.2, 2.0, mach);
  cd0 += jet.gearPos * 0.022 + jet.flapPos * 0.03 + jet.sbPos * 0.055 + jet.hookPos * 0.002 + (jet.canopyPos > 0.05 ? 0.06 : 0);
  return cd0 + AC.K * cl * cl + 0.5 * smoothstep(0.42, 0.8, Math.abs(a));
}
function thrustNow(alt, mach) {
  if (jet.rpm < 0.25) return 0;
  const dry = AC.T_DRY * Math.pow(clamp((jet.rpm - 0.25) / 0.75, 0, 1), 1.35);
  return (dry + (AC.T_AB - AC.T_DRY) * jet.ab) * Math.pow(RHO(alt) / 1.225, 0.72) * (1 + 0.25 * Math.min(mach, 1.6));
}
function engineStep(dt) {
  if (jet.fuel <= 0 && jet.engineOn) { jet.engineOn = false; ev('flameout'); }
  if (jet.starting > 0) {                                // start sequence: starter → light-off → idle
    jet.starting += dt;
    jet.rpm = Math.min(0.25, jet.starting / 14 * 0.25);
    if (jet.starting > 14) { jet.starting = 0; jet.engineOn = true; ev('engineOn'); }
  } else if (jet.engineOn) {
    const target = 0.25 + 0.75 * Math.min(jet.throttle, 1);
    const rate = target > jet.rpm ? 0.33 : 0.5;
    jet.rpm += clamp(target - jet.rpm, -rate * dt, rate * dt);
  } else {
    const windmill = clamp(jet.tas / 400, 0, 0.18);
    jet.rpm += (windmill - jet.rpm) * dt * 0.25;
  }
  const abOn = jet.engineOn && jet.throttle > 1.0 && jet.rpm > 0.96;
  jet.ab = clamp(jet.ab + clamp((abOn ? (jet.throttle - 1) / 0.1 : 0) - jet.ab, -dt * 2.5, dt * 1.6), 0, 1);
  jet.flow = jet.engineOn ? 0.11 + Math.pow(jet.rpm, 3) * 0.85 + jet.ab * 5.6 : 0;
  jet.fuel = Math.max(0, jet.fuel - jet.flow * dt);
  // gear / flaps / brakes / hook / canopy actuators
  jet.gearPos += clamp((jet.gearDown ? 1 : 0) - jet.gearPos, -dt / 4.5, dt / 4.5);
  if (jet.flaps && jet.ias > 125 && !jet.onGround) { jet.flaps = 0; ev('flapsAuto'); }
  jet.flapPos += clamp(jet.flaps / 2 - jet.flapPos, -dt / 3, dt / 3);
  jet.sbPos += clamp((jet.speedbrake ? 1 : 0) - jet.sbPos, -dt * 1.2, dt * 1.2);
  jet.hookPos += clamp((jet.hookDown ? 1 : 0) - jet.hookPos, -dt * 0.8, dt * 1.5);
  jet.canopyPos += clamp((jet.canopyOpen ? 1 : 0) - jet.canopyPos, -dt / 4, dt / 4);
  if (jet.canopyPos > 0.05 && jet.ias > 70) { jet.canopyOpen = false; ev('canopyRip'); jet.damage += 0.2; }

}
function pilotStep(dt) {
  const g = jet.g;
  // G tolerance: ~9 G for a few seconds with a G-suit, sustained >7.5 builds up stress
  const on = jet.gEffects !== false;
  if (on && g > 8.6) jet.gStress += (g - 8.6) * 0.09 * dt; else jet.gStress = Math.max(0, jet.gStress - dt * (g < 5 ? 0.35 : 0.15));
  if (on && g < -2.5) jet.redout = Math.min(1, jet.redout + (-g - 2.5) * 0.2 * dt); else jet.redout = Math.max(0, jet.redout - dt * 0.6);
  if (jet.gStress > 1 && jet.glocT <= 0) { jet.glocT = 4; ev('gloc'); }
  if (jet.glocT > 0) { jet.glocT -= dt; if (jet.glocT <= 0) { jet.gStress = 0.3; ev('glocRecover'); } }
  const tunnel = on ? clamp((g - 7.2) / 3.0, 0, 1) * 0.45 + clamp(jet.gStress, 0, 1) * 0.35 : 0;
  jet.gloc = jet.glocT > 0 ? 1 : lerp(jet.gloc || 0, tunnel, Math.min(1, dt * 3));
  // structural limit
  if (g > 10.5 || g < -4.2) { jet.damage += (Math.max(g - 10.5, -4.2 - g)) * dt * 0.6; if (jet.damage > 0.2 && !jet._warnedDmg) { jet._warnedDmg = 1; ev('overG'); } }
  if (jet.damage >= 1) crash('Structural failure — airframe over-stressed (' + jet.g.toFixed(1) + ' G)');
}

// ----------------------------------------------------------------------------------------------
function stepAir(dt) {
  const q = jet.q, m = mass();
  _f.set(0, 0, -1).applyQuaternion(q); _u.set(0, 1, 0).applyQuaternion(q); _r.set(1, 0, 0).applyQuaternion(q);
  // air-relative velocity (wind + gusts + turbulence scaled by height above ground)
  const agl = jet.pos.y - Math.max(groundH(jet.pos.x, jet.pos.z), 0);
  const turb = env.W.turb * (0.4 + 0.6 * (1 - smoothstep(200, 1500, agl)));
  _w.copy(env.wind).multiplyScalar(smoothstep(-5, 300, agl) * 0.4 + 0.6).add(env.gust);
  _w.x += (Math.random() - 0.5) * turb * 3; _w.y += (Math.random() - 0.5) * turb * 2.2; _w.z += (Math.random() - 0.5) * turb * 3;
  const va = jet.air.copy(jet.vel).sub(_w);
  const speed = va.length(), alt = jet.pos.y;
  _vb.copy(va).applyQuaternion(_qi.copy(q).invert());
  const alpha = speed > 2 ? Math.atan2(-_vb.y, -_vb.z) : 0;
  const beta = speed > 2 ? Math.atan2(_vb.x, Math.hypot(_vb.y, _vb.z)) : 0;
  const rho = RHO(alt), qd = 0.5 * rho * speed * speed, mach = speed / SOUND(alt);
  const ge = 1 + 0.12 * (1 - smoothstep(2, 12, agl - GEAR_H));
  const cl = CL(alpha, jet.flapPos) * ge, cd = CD(cl, mach, alpha);
  const F = _a.set(0, -m * GRAV, 0);
  if (speed > 0.5) {
    const vh = _b.copy(va).divideScalar(speed);
    const liftDir = _c.crossVectors(_r, vh).normalize();
    F.addScaledVector(liftDir, qd * AC.S * cl * (1 - jet.damage * 0.3));
    F.addScaledVector(vh, -qd * AC.S * cd);
    F.addScaledVector(_r, -qd * AC.S * 0.9 * beta);
  }
  const T = thrustNow(alt, mach);
  F.addScaledVector(_f, T);
  const aero = _c.copy(F).add(_b.set(0, m * GRAV, 0)).divideScalar(m * GRAV);
  jet.g = lerp(jet.g, aero.dot(_u), 0.2);
  jet.vel.addScaledVector(F, dt / m);
  stabilizeLanding(jet, dt, GEAR_H);
  jet.pos.addScaledVector(jet.vel, dt);

  // ---------------- flight controls ----------------
  const auth = clamp(qd / 9000, 0, 1.25);
  let pitchIn = ctrl.pitch, rollIn = ctrl.roll, yawIn = ctrl.yaw;
  if (jet.glocT > 0) { pitchIn = 0.1; rollIn = 0; yawIn = 0; }
  // autopilot (FBW only): altitude + heading hold
  if (jet.ap.on && jet.fcs === 'FBW') {
    if (Math.abs(ctrl.pitch) > 0.25 || Math.abs(ctrl.roll) > 0.25) { jet.ap.on = false; ev('apOff'); }
    else {
      _e.setFromQuaternion(q, 'YXZ');
      const hdg = Math.atan2(_f.x, -_f.z);
      let dh = jet.ap.hdg - hdg; while (dh > Math.PI) dh -= Math.PI * 2; while (dh < -Math.PI) dh += Math.PI * 2;
      const bankT = clamp(dh * 1.6, -0.5, 0.5), bank = -_e.z;
      rollIn = clamp((bankT - bank) * 2.2, -0.6, 0.6);
      const vsT = clamp((jet.ap.alt - alt) * 0.15, -25, 25);
      pitchIn = clamp((vsT - jet.vel.y) * 0.03 + (1 / Math.max(Math.cos(bank), 0.5) - 1) / 8, -0.4, 0.6);
    }
  }
  if (jet.fcs === 'FBW') {
    const gearLim = jet.gearPos > 0.5 ? 3.0 : 8;
    const nCmd = 1 + (pitchIn >= 0 ? pitchIn * gearLim : pitchIn * 3);
    const clReq = nCmd * m * GRAV / Math.max(qd * AC.S, 1);
    const aReq = clamp((clReq - AC.CL0 - jet.flapPos * 0.38) / AC.CLA, -0.2, AC.ALPHA_LIM);
    const liftAcc = qd * AC.S * cl / m;
    const gUp = _b.set(0, -1, 0).dot(_c.crossVectors(_r, _vb.copy(va).normalize()).normalize()) * GRAV;
    const gammaRate = speed > 5 ? (liftAcc + gUp + T * Math.sin(alpha) / m) / speed : 0;
    let qT = gammaRate + 3.2 * (aReq - alpha);
    qT += 0.25 * (nCmd - jet.g) * GRAV / Math.max(speed, 40);
    qT = lerp(-1.2 * alpha * clamp(qd / 4000, 0, 1), qT, smoothstep(0.08, 0.3, auth));
    const qTg = pitchIn * 0.3 - 4 * Math.max(0, alpha - 0.36) + 3 * Math.max(0, -0.05 - alpha);
    qT = lerp(qT, qTg, smoothstep(0.5, 1, jet.gearPos));
    if (jet.catAssist > 0) {                // carrier takeoff trim: FCS rotates to ~10° hands-off after the shot
      jet.catAssist -= dt;
      const pitchNow = Math.asin(clamp(_f.y, -1, 1));
      if (Math.abs(pitchIn) < 0.15) qT = Math.max(qT, clamp((0.18 - pitchNow) * 1.6, 0, 0.35));
    }
    const rateLim = jet.catAssist > 0 ? 0.35 : jet.gearPos > 0.5 ? lerp(0.1, 0.45, smoothstep(3, 40, agl)) : 1.5;
    qT = clamp(qT, -1.5, rateLim);
    jet.w.x += (qT - jet.w.x) * Math.min(1, dt * 7 * clamp(auth, 0.2, 1));
    const pT = -rollIn * 4.2 * clamp(auth * 1.4, 0, 1);
    jet.w.z += (pT - jet.w.z) * Math.min(1, dt * 6 * clamp(auth, 0.12, 1));
    const rT = (-yawIn * 0.32 - 2.6 * beta) * clamp(auth, 0, 1);
    jet.w.y += (rT - jet.w.y) * Math.min(1, dt * 3.5);
    jet.surf.elev = clamp(qT * 0.5 + pitchIn * 0.4, -1, 1); jet.surf.ail = rollIn; jet.surf.rud = yawIn - beta * 2;
  } else {
    // RAW: stability derivatives, no protections
    const k = qd / 1000, sq = Math.sqrt(Math.max(qd, 1));
    const stalled = smoothstep(AC.ALPHA_STALL, AC.ALPHA_STALL + 0.12, Math.abs(alpha));
    const de = clamp(pitchIn + jet.trim, -1, 1), da = rollIn, dr = yawIn;
    const pitchAcc = k * (-0.95 * (alpha - 0.03) + 0.46 * de * (1 - stalled * 0.35)) - 0.05 * sq * jet.w.x * (1 - stalled * 0.6);
    // post-stall: the advancing wing keeps lift, the retreating wing stalls deeper → autorotation (spin)
    const rollAcc = k * (-1.7 * da * (1 - stalled * 0.7) + 0.35 * beta) - 0.065 * sq * jet.w.z * (1 - stalled * 0.9) + stalled * 4.2 * jet.w.y + stalled * (Math.random() - 0.5) * 1.2;
    const yawAcc = k * (-1.0 * beta * (1 - stalled * 0.8) - 0.42 * dr) - 0.04 * sq * jet.w.y * (1 - stalled * 0.85) + stalled * 0.45 * jet.w.z;
    jet.w.x += pitchAcc * dt; jet.w.z += rollAcc * dt; jet.w.y += yawAcc * dt;
    jet.w.x += (Math.random() - 0.5) * stalled * 0.6 * dt * 10;
    jet.w.clampLength(0, 6);
    const dep = stalled > 0.5 && Math.abs(jet.w.y) > 0.6;
    if (dep && !jet.departed) { jet.departed = true; ev('departure'); }
    if (!dep && jet.departed && stalled < 0.1) jet.departed = false;
    jet.surf.elev = de; jet.surf.ail = da; jet.surf.rud = dr;
  }
  const wl = jet.w.length();
  if (wl > 1e-6) { _dq.setFromAxisAngle(_a.copy(jet.w).divideScalar(wl), wl * dt); q.multiply(_dq).normalize(); }
  jet.alpha = alpha; jet.beta = beta; jet.mach = mach; jet.tas = speed; jet.ias = speed * Math.sqrt(rho / 1.225);
  jet.stall = Math.abs(alpha) > 0.4 && jet.ias < 140;

  // ---------------- contact ----------------
  const pts = [[0, -GEAR_H, -5.0], [-1.18, -GEAR_H, 0.95], [1.18, -GEAR_H, 0.95]];
  let wheelContact = false;
  if (jet.noContact > 0) { jet.noContact -= dt; if (jet.pos.y < 0.5 && terrainH(jet.pos.x, jet.pos.z) < 0) crash('Settled into the sea off the bow'); return; }
  if (jet.gearPos > 0.98) for (const p of pts) {
    _a.set(p[0], p[1], p[2]).applyQuaternion(q).add(jet.pos);
    const gh = groundH(_a.x, _a.z) + (pavedAt(_a.x, _a.z) ? 0.05 : 0);
    if (_a.y < gh) { wheelContact = true; if (deckHeight(_a.x, _a.z) !== null) jet._deckContact = true; }
  }
  jet.scrape = 0;
  for (let hp = 0; hp < HARD.length; hp++) {
    const p = HARD[hp];
    _a.set(p[0], p[1], p[2]).applyQuaternion(q).add(jet.pos);
    const gh = groundH(_a.x, _a.z);
    if (hp === 3 && _a.y < gh && jet.vel.y > -3 && jet.gearPos > 0.98) { jet.pos.y += gh - _a.y; jet.vel.y = Math.max(jet.vel.y, 0.2); jet.w.x = Math.min(jet.w.x, 0); jet.scrape = 1; ev('scrape', _a.clone()); continue; }
    if (_a.y < gh - 0.05) {
      if (gh < 0.3 && deckHeight(_a.x, _a.z) === null) { crash('Ditched in the water'); return; }
      const sl = slopeAt(_a.x, _a.z);
      if (sl > 0.35) { crash('Flew into the mountainside'); return; }      // terrain impact only in the mountains
      groundSlide();                                                       // flat ground: belly / rough landing, no fire
      return;
    }
    if (_a.y < 0.3 && gh < 0) { crash(carrier.present && _a.distanceTo(carrier.pos) < 400 ? 'Hit the water short of the carrier' : 'Ditched in the water'); return; }
  }
  if (carrier.present && jet.pos.distanceToSquared(carrier.pos) < 250 * 250) {
    if (hitsIsland(jet.pos)) { crash('Hit the carrier island'); return; }
    toLocal(jet.pos, _b);
    if (Math.abs(_b.x) < 40 && _b.z > 160 && _b.z < 200 && _b.y < DECK_Y - 1 && _b.y > -10) { crash('Ramp strike — hit the stern of the carrier'); return; }
  }
  for (const o of obstacles) if (jet.pos.x > o.min.x - 4 && jet.pos.x < o.max.x + 4 && jet.pos.z > o.min.z - 4 && jet.pos.z < o.max.z + 4 && jet.pos.y < o.max.y + 1.5 && jet.pos.y > o.min.y - 2) { crash('Hit a structure'); return; }
  if (wheelContact) touchdown(); jet._deckContact = false;
}
const HARD = [[0, -0.1, -8.4], [0, -1.5, -2.6], [0, -1.0, 2.0], [0, -0.6, 7.6], [-5.0, -0.25, 2.8], [5.0, -0.25, 2.8], [0, 3.3, 5.2], [-3.3, -0.2, 6.6], [3.3, -0.2, 6.6]];

function touchdown() {
  const v = jet.vel;
  _e.setFromQuaternion(jet.q, 'YXZ');
  const pitch = _e.x, roll = _e.z, yawE = _e.y;
  const deck = jet._deckContact || deckHeight(jet.pos.x, jet.pos.z) !== null;
  const rel = _c.copy(v); if (deck) rel.sub(carrier.vel);
  const fh = _a.set(-Math.sin(yawE), 0, -Math.cos(yawE));
  const along = rel.dot(fh), lateral = Math.abs(_b.crossVectors(fh, _w.set(0, 1, 0)).dot(rel));
  const vs = v.y;
  const gx = jet.pos.x, gz = jet.pos.z;
  const slope = deck ? 0 : Math.abs(terrainH(gx + 6, gz) - terrainH(gx - 6, gz)) / 12 + Math.abs(terrainH(gx, gz + 6) - terrainH(gx, gz - 6)) / 12;
  const limit = deck ? -7.6 : -6.5;                   // naval gear takes ~1500 ft/min
  if (slope > 0.35 && !deck) { crash('Flew into the mountainside'); return; }
  let rough = '';
  if (vs < limit) rough = 'HARD LANDING · ' + Math.round(-vs * 196.85) + ' FPM';
  else if (Math.abs(roll) > 0.32) rough = 'WINGTIP STRIKE';
  else if (pitch < -0.06) rough = 'NOSE-FIRST TOUCHDOWN';
  else if (lateral > 9) rough = 'SIDEWAYS TOUCHDOWN';
  if (rough) { jet.damage = Math.min(0.9, jet.damage + 0.25); ev('rough', rough); if (vs < limit * 2 || Math.abs(roll) > 0.6) { groundSlide(); return; } }
  jet.onGround = true; jet.yaw = -yawE; jet.pitchG = clamp(pitch, 0, 12.5 * DEG); jet.gs = Math.max(0, along); jet.w.set(0, 0, 0);
  jet.plat = deck;
  if (deck) { toLocal(jet.pos, jet.lp); jet.lyaw = jet.yaw - carrier.heading; jet.lastS = null; }
  if (jet.airborne && vs < -0.6) { jet.landingVS = vs; ev('touchdown', { vs, deck }); }
}

function slopeAt(x, z) { return Math.abs(terrainH(x + 8, z) - terrainH(x - 8, z)) / 16 + Math.abs(terrainH(x, z + 8) - terrainH(x, z - 8)) / 16; }
/** Airframe on flat ground without a proper landing: level out and slide to a stop (sparks + dust, no fire). */
function groundSlide() {
  _e.setFromQuaternion(jet.q, 'YXZ');
  const fh = _a.set(-Math.sin(_e.y), 0, -Math.cos(_e.y));
  jet.onGround = true; jet.plat = deckHeight(jet.pos.x, jet.pos.z) !== null;
  jet.yaw = -_e.y; jet.pitchG = 0; jet.gs = Math.max(0, jet.vel.dot(fh)) * 0.85; jet.w.set(0, 0, 0);
  jet.belly = jet.gearPos < 0.98;
  if (jet.plat) { toLocal(jet.pos, jet.lp); jet.lyaw = jet.yaw - carrier.heading; }
  jet.damage = Math.min(0.9, jet.damage + 0.3);
  if (jet.belly) jet.throttle = 0;
  ev(jet.belly ? 'belly' : 'rough', jet.belly ? 'BELLY LANDING' : 'ROUGH LANDING');
}
const _lp = new THREE.Vector3(), _hk = new THREE.Vector3();
function stepGround(dt) {
  const m = mass(), alt = jet.pos.y;
  let fh;
  if (jet.plat) { jet.yaw = jet.lyaw + carrier.heading; }
  fh = _a.set(Math.sin(jet.yaw), 0, -Math.cos(jet.yaw));
  // air-relative speed along the nose (wind over deck, headwind on the runway)
  _w.copy(env.wind).add(env.gust);
  const groundVel = _b.copy(fh).multiplyScalar(jet.gs); if (jet.plat) groundVel.add(carrier.vel);
  const airAlong = Math.max(0, _c.copy(groundVel).sub(_w).dot(fh));
  const th = jet.pitchG;
  const rho = RHO(alt), qd = 0.5 * rho * airAlong * airAlong, mach = airAlong / SOUND(alt);
  const cl = CL(th, jet.flapPos) * 1.1, cd = CD(cl, mach, th) + 0.01;
  const L = qd * AC.S * cl, D = qd * AC.S * cd, T = thrustNow(alt, mach);
  const surfPaved = jet.plat || pavedAt(jet.pos.x, jet.pos.z);
  const N = jet.belly ? m * GRAV : Math.max(0, m * GRAV - L - T * Math.sin(th));   // sliding on the fuselage: full contact
  const mu = jet.belly ? (surfPaved ? 0.35 : 0.5) : surfPaved ? 0.018 : 0.07, mub = jet.belly ? 0 : jet.brakes ? (surfPaved ? (env.W.rain ? 0.32 : 0.5) : 0.3) : 0;
  if (jet.belly && jet.gs > 3) ev('sliding');
  let Fx = T * Math.cos(th) - D;
  // catapult stroke
  if (jet.cat.state === 'firing') {
    Fx += m * 30;
    toLocal(jet.pos, _lp);
    if (_lp.z <= jet.cat.z1) { jet.cat.state = 'none'; jet.catAssist = 5; ev('catEnd'); }
  } else if (jet.cat.state === 'hooked') { Fx = 0; jet.gs = 0; }
  if (jet.gs > 0.05) Fx -= (mu + mub) * N;
  else if (Fx < (mu + mub) * N && jet.cat.state !== 'firing') Fx = 0;
  // arresting gear
  if (jet.arrest.wire) Fx = -m * jet.arrest.decel;
  jet.gs = Math.max(0, jet.gs + Fx / m * dt);
  if (jet.arrest.wire && jet.gs < 0.3) { jet.gs = 0; if (!jet.arrest.done) { jet.arrest.done = true; ev('trapped', jet.arrest.wire); } }
  // steering (crosswind weathervaning on the runway)
  const steerIn = clamp(ctrl.yaw + (jet.gs < 40 ? ctrl.roll : 0), -1, 1);
  jet.steer = lerp(jet.steer, steerIn, Math.min(1, dt * 6));
  let yawRate = jet.steer * clamp(jet.gs / 6, 0, 1) * lerp(0.5, 0.05, clamp(jet.gs / 70, 0, 1));
  const cross = _c.copy(_w).dot(_r.set(-fh.z, 0, fh.x));
  yawRate += -cross * 0.0008 * clamp(airAlong / 40, 0, 1);
  if (jet.cat.state === 'none' && !jet.arrest.wire) { if (jet.plat) jet.lyaw += yawRate * dt; else jet.yaw += yawRate * dt; }
  // rotation about the main gear
  const auth = clamp(qd / 9000, 0, 1.2), elevAuth = smoothstep(0.18, 0.4, auth);
  if (ctrl.pitch > 0.05) jet.pitchG += ctrl.pitch * 0.09 * elevAuth * dt;
  else if (L < m * GRAV * 0.6) jet.pitchG -= 0.05 * dt;
  if (ctrl.pitch < -0.05) jet.pitchG -= 0.1 * dt;
  jet.pitchG = clamp(jet.pitchG, 0, 12.5 * DEG);
  jet.scrape = jet.pitchG > 11.8 * DEG ? 1 : 0;
  stabilizeRollout(jet, ctrl, dt);
  // position
  if (jet.plat) {
    jet.yaw = jet.lyaw + carrier.heading;
    _lp.set(Math.sin(jet.lyaw), 0, -Math.cos(jet.lyaw));
    jet.lp.addScaledVector(_lp, jet.gs * dt);
    const keepY = jet.pos.y;
    toWorld(jet.lp, jet.pos);
    jet.pos.y = keepY;
    let dh = deckHeight(jet.pos.x, jet.pos.z);
    if (dh === null && Math.abs(jet.lp.x) < 36 && jet.lp.z > 0 && jet.lp.z < 190) dh = DECK_Y + carrier.group.position.y;   // centre just aft of the round-down
    // arresting wires: hook crossing a wire in the landing area
    if (jet.hookPos > 0.95 && !jet.arrest.wire) {
      _hk.set(0, -1.5, 7.9).applyQuaternion(jet.q).add(jet.pos); toLocal(_hk, _hk);
      const f = landingFrame(_hk);
      if (jet.lastS != null && Math.abs(f.o) < 14) for (let k = 0; k < WIRES.length; k++) if (jet.lastS < WIRES[k] && f.s >= WIRES[k]) {
        jet.arrest.wire = k + 1; jet.arrest.decel = Math.max(jet.gs * jet.gs / (2 * 92), 8); jet.arrest.done = false; ev('wire', k + 1); break;
      }
      jet.lastS = f.s;
      if (f.s > WIRES[3] + 20 && !jet.arrest.wire && jet.gs > 35 && !jet._bolter) { jet._bolter = true; ev('bolter'); }
    }
    if (dh === null) {                                   // rolled off the deck edge
      jet.onGround = false; jet.plat = false;
      jet.q.setFromEuler(_e.set(th, -jet.yaw, 0, 'YXZ'));
      jet.vel.copy(groundVel); jet.vel.y = 0;
      jet.noContact = 0.7; ev('offDeck'); return;
    }
    jet.pos.y = dh + GEAR_H + 0.95 * Math.sin(th) + carrier.group.position.y * 0;
  } else {
    jet.pos.addScaledVector(fh, jet.gs * dt);
    const gh = groundH(jet.pos.x, jet.pos.z) + (surfPaved ? 0.05 : 0);
    const bump = surfPaved ? 0 : (Math.random() - 0.5) * 0.05 * clamp(jet.gs / 30, 0, 1);
    jet.pos.y = gh + (jet.belly ? 1.55 : GEAR_H + 0.95 * Math.sin(th)) + bump;
  }
  jet.q.setFromEuler(_e.set(th, -jet.yaw, 0, 'YXZ'));
  jet.vel.copy(groundVel);
  jet.w.set(0, 0, 0);
  jet.alpha = th; jet.beta = 0; jet.mach = mach; jet.g = 1; jet.stall = false; jet.tas = airAlong; jet.ias = airAlong * Math.sqrt(rho / 1.225);
  jet.surf.elev = ctrl.pitch; jet.surf.ail = ctrl.roll; jet.surf.rud = ctrl.yaw;
  // lift-off
  const vert = L * Math.cos(th) + T * Math.sin(th) - m * GRAV;
  if (vert > 0 && airAlong > 45 && !jet.arrest.wire && !(landing.active && landing.runway)) {
    jet.onGround = false; jet.plat = false; jet.airborne = true; jet._bolter = false;
    jet.vel.y = vert / m * dt * 4 + 0.4;
    ev('liftoff');
  }
  for (const o of obstacles) if (jet.pos.x > o.min.x - 4 && jet.pos.x < o.max.x + 4 && jet.pos.z > o.min.z - 4 && jet.pos.z < o.max.z + 4 && jet.pos.y < o.max.y + 1.5) { crash('Taxied into a structure'); return; }
  if (!surfPaved && slopeAt(jet.pos.x, jet.pos.z) > 0.35 && jet.gs > 15) crash('Slid into the mountainside');
  if (!surfPaved && jet.gs > 20) jet.gs = Math.max(0, jet.gs - (slopeAt(jet.pos.x, jet.pos.z) * 25 + 1.5) * dt);   // rough field: bumpy, bleeds speed
  if (!jet.plat && jet.pos.y - GEAR_H < 0.4 && terrainH(jet.pos.x, jet.pos.z) < 0.5) crash('Rolled into the water');
}
export function physicsStep(dt) {
  prepareLanding(jet, ctrl, runways, GEAR_H);
  engineStep(dt);
  if (jet.crashed) return;
  if (jet.onGround) stepGround(dt); else { stepAir(dt); if (!jet.crashed) pilotStep(dt); }
  jet.maxSpeed = Math.max(jet.maxSpeed, jet.tas);
  if (!jet.onGround) jet.maxG = Math.max(jet.maxG, jet.g);
}
export function crash(why) { if (jet.crashed) return; jet.crashed = true; jet.crashWhy = why; ev('crash', why); }

export function resetJet(spawn) {
  resetLanding();
  Object.assign(jet, {
    onGround: true, plat: false, yaw: 0, pitchG: 0, gs: 0, throttle: 0, rpm: 0.27, engineOn: true, starting: 0, ab: 0, fuel: AC.FUEL_INT + AC.FUEL_EXT,
    gearDown: true, gearPos: 1, flaps: 1, flapPos: 0.5, sbPos: 0, speedbrake: false, brakes: false,
    hookDown: false, hookPos: 0, canopyOpen: false, canopyPos: 0, alpha: 0, beta: 0, mach: 0, g: 1, ias: 0, tas: 0, maxG: 1, maxSpeed: 0,
    crashed: false, crashWhy: '', airborne: false, stall: false, wheelRot: 0, steer: 0, landingVS: null, scrape: 0, trim: 0,
    gStress: 0, gloc: 0, glocT: 0, redout: 0, damage: 0, departed: false, _warnedDmg: 0, _bolter: false, lastS: null, catAssist: 0, noContact: 0, belly: false
  });
  jet.ap = { on: false, alt: 0, hdg: 0 }; jet.arrest = { wire: 0, decel: 0, done: false }; jet.cat = { state: 'none', idx: 0, z1: 0 };
  jet.events.length = 0; jet.w.set(0, 0, 0); jet.vel.set(0, 0, 0);
  spawn(jet);
}
export function setGroundSpawn(x, z, h, yaw) {
  jet.onGround = true; jet.plat = false; jet.yaw = yaw; jet.pitchG = 0; jet.gs = 0;
  jet.pos.set(x, h + GEAR_H + 0.05, z);
  jet.q.setFromEuler(_e.set(0, -yaw, 0, 'YXZ'));
}
export function setDeckSpawn(lx, lz, lyaw) {
  jet.onGround = true; jet.plat = true; jet.lp.set(lx, DECK_Y + 0.6, lz); jet.lyaw = lyaw; jet.yaw = lyaw + carrier.heading; jet.gs = 0; jet.pitchG = 0;
  toWorld(jet.lp, jet.pos); jet.pos.y = DECK_Y + 0.6 + GEAR_H;
  jet.q.setFromEuler(_e.set(0, -jet.yaw, 0, 'YXZ'));
  jet.vel.copy(carrier.vel);
}
export function setAirSpawn(x, y, z, yaw, kts, gearDown, flaps) {
  jet.onGround = false; jet.plat = false; jet.airborne = true; jet.pos.set(x, y, z);
  jet.q.setFromEuler(_e.set(0.04, -yaw, 0, 'YXZ'));
  jet.vel.set(Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(kts / 1.944);
  jet.gearDown = !!gearDown; jet.gearPos = gearDown ? 1 : 0; jet.flaps = flaps || 0; jet.flapPos = (flaps || 0) / 2;
  jet.throttle = 0.72; jet.rpm = 0.79;
}
export const AIRFRAME = AC;
