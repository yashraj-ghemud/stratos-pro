import * as THREE from 'three';
import { clamp, DEG } from '../util.js';

const forward = new THREE.Vector3(), attitude = new THREE.Quaternion(), euler = new THREE.Euler();
export const landing = { enabled: true, active: false, runway: null, phase: '', cue: '', distance: 0 };
export function resetLanding() {
  Object.assign(landing, { active: false, runway: null, phase: '', cue: '', distance: 0 });
}

// Capture only a final approach, never a takeoff or a carrier approach.
export function prepareLanding(jet, ctrl, runways, gearHeight) {
  landing.active = false;
  if (jet.crashed || jet.plat) { resetLanding(); return; }
  if (jet.onGround) {
    if (landing.runway && jet.airborne && ['FINAL', 'FLARE', 'ROLLOUT', 'STOPPED'].includes(landing.phase)) {
      const r = landing.runway;
      if (Math.abs(jet.pos.x - r.x) > r.width / 2 + 5 || Math.abs(jet.pos.z - r.z) > r.len / 2 + 30) { resetLanding(); return; }
      landing.phase = jet.gs < 1.5 ? 'STOPPED' : 'ROLLOUT';
      landing.cue = jet.gs < 1.5 ? 'Landed! F3 turns assist off for taxi / takeoff.' : 'Keep straight. Auto brakes are slowing you down; SPACE adds manual brakes.';
      landing.active = landing.enabled;
      if (landing.active) { jet.throttle = 0; jet.brakes = true; jet.speedbrake = true; }
      return;
    }
    resetLanding(); return;
  }
  forward.set(0, 0, -1).applyQuaternion(jet.q);
  let best = null;
  for (const r of runways) {
    const distance = jet.pos.z - (r.z + r.len / 2);
    const height = jet.pos.y - gearHeight - r.h;
    if (distance < -r.len * 0.65 || distance > 6500 || height < -3 || height > Math.max(100, (distance + 300) * 0.16)) continue;
    if (forward.z > -0.85 || jet.vel.z > -20 || Math.abs(jet.pos.x - r.x) > Math.max(r.width, Math.max(0, distance) * 0.18)) continue;
    if (!best || distance < best.distance) best = { r, distance, height };
  }
  if (!best) { resetLanding(); return; }
  const { r, distance, height } = best;
  landing.runway = r; landing.distance = distance;
  const override = Math.max(Math.abs(ctrl.pitch), Math.abs(ctrl.roll), Math.abs(ctrl.yaw)) > 0.35;
  const ready = jet.ias < 140 && jet.engineOn && jet.fcs === 'FBW' && !override && !jet.ap.on;
  // Gear down expresses landing intent; a descending, aligned final also captures automatically.
  landing.active = landing.enabled && ready && (jet.gearDown || jet.vel.y < -0.4 || landing.phase === 'FINAL' || landing.phase === 'FLARE');
  landing.phase = height < 12 ? 'FLARE' : 'FINAL';
  if (!landing.enabled) landing.cue = 'Manual: G gear down, V full flaps, 150 kt. S gently raises nose; SPACE brakes after touchdown. F3 enables assist.';
  else if (jet.fcs !== 'FBW') landing.cue = 'Press F2 for FBW to use landing assist. G gear, V full flaps; aim for 150 kt.';
  else if (jet.ap.on) landing.cue = 'Press Y to release altitude hold so landing assist can descend.';
  else if (!jet.engineOn) landing.cue = 'Engine off: J restarts it. Maintain 150 kt and lower gear with G.';
  else if (jet.ias >= 140) landing.cue = 'Too fast: hold F to reduce throttle, B for speed brake. Assist captures below 270 kt.';
  else if (override) landing.cue = 'You have control. Release W/S, A/D, Q/E or centre the stick for stabilization.';
  else if (!landing.active) landing.cue = 'To land: G lowers gear, or start a gentle descent with W. Line up with the runway.';
  else {
    jet.gearDown = true; jet.flaps = 2; jet.speedbrake = false;
    landing.cue = height < 12 ? 'Flare assist: nose lifts gently and descent slows. Keep controls centred; auto brakes after touchdown.' : 'Assist holds ~150 kt, descent and wings level. Keep controls centred; steer gently if needed. F3 = manual.';
  }
}

// Bounded corrections supplement the aerodynamic model; the pilot can override immediately.
export function stabilizeLanding(jet, dt, gearHeight) {
  if (!landing.active || jet.onGround || !landing.runway) return;
  const r = landing.runway, height = jet.pos.y - gearHeight - r.h;
  const distance = jet.pos.z - (r.z + r.len / 2);
  const speed = Math.max(40, -jet.vel.z);
  const glideHeight = Math.max(0, (distance + 220) * Math.tan(3 * DEG));
  const sink = height < 12 ? -clamp(0.65 + height * 0.13, 0.65, 2.2) : clamp(-speed * Math.tan(3 * DEG) + (glideHeight - height) * 0.18, -6, 2.5);
  jet.vel.y += clamp((sink - jet.vel.y) * 2.8, -7, 7) * dt;
  const cross = clamp((r.x - jet.pos.x) * 0.12, -12, 12);
  jet.vel.x += clamp((cross - jet.vel.x) * 1.8, -4, 4) * dt;
  const targetSpeed = height < 12 ? 72 : 77.2;
  jet.throttle = height < 2 ? 0 : clamp(0.64 + (targetSpeed - jet.ias) * 0.035, 0.08, 0.95);
  // Gentle assisted speed control also handles engine spool lag and gusts.
  const groundTarget = targetSpeed / Math.sqrt(Math.max(0.5, Math.pow(Math.max(0.05, 1 - 2.2558e-5 * Math.max(jet.pos.y, 0)), 4.256))) + (jet.air.z - jet.vel.z);
  jet.vel.z += clamp((-groundTarget - jet.vel.z) * 0.65, -3, 3) * dt;
  const pitch = clamp(jet.alpha + Math.atan2(sink, speed), 3 * DEG, 11 * DEG);
  attitude.setFromEuler(euler.set(pitch, -Math.atan2(cross, speed), 0, 'YXZ'));
  jet.q.slerp(attitude, 1 - Math.exp(-dt * 2));
  jet.w.multiplyScalar(Math.exp(-dt * 5));
}

export function stabilizeRollout(jet, ctrl, dt) {
  if (!landing.active || !jet.onGround || jet.plat || !landing.runway) return;
  const manual = Math.max(Math.abs(ctrl.pitch), Math.abs(ctrl.roll), Math.abs(ctrl.yaw)) > 0.35;
  if (manual) return;
  jet.pitchG = Math.max(0, jet.pitchG - dt * 0.18);
  const targetYaw = clamp((landing.runway.x - jet.pos.x) * 0.006, -0.1, 0.1);
  jet.yaw += clamp((targetYaw - jet.yaw) * 2, -0.2, 0.2) * dt;
}
