// Camera modes: chase, cockpit (head look), orbit, flyby, tower.
import * as THREE from 'three';
import { camera } from './gfx.js';
import { groundH } from './world/terrain.js';
import { runways } from './world/structures.js';
import { clamp } from './util.js';

export const CAMS = ['CHASE', 'COCKPIT', 'ORBIT', 'FLYBY', 'TOWER'];
export const cam = { mode: 0, q: new THREE.Quaternion(), yaw: 0, pitch: 0.15, dist: 26, lookYaw: 0, lookPitch: 0, flyby: new THREE.Vector3(), shake: 0, crashT: 0, tower: new THREE.Vector3() };
const _cp = new THREE.Vector3(), _cl = new THREE.Vector3(), _cq = new THREE.Quaternion(), _cu = new THREE.Vector3(), _e = new THREE.Euler(), _a = new THREE.Vector3(), _b = new THREE.Vector3();

export function placeFlyby(jet) {
  _a.copy(jet.vel).setLength(Math.max(jet.vel.length() * 3.2, 60));
  cam.flyby.copy(jet.pos).add(_a);
  _b.set(_a.z, 0, -_a.x).normalize().multiplyScalar(30 + Math.random() * 30);
  cam.flyby.add(_b); cam.flyby.y += 6 + Math.random() * 15;
  cam.flyby.y = Math.max(cam.flyby.y, Math.max(groundH(cam.flyby.x, cam.flyby.z), 0) + 3);
}
function placeTower(jet) {
  let best = null, bd = Infinity;
  for (const r of runways) { const d = Math.hypot(r.x - jet.pos.x, r.z - jet.pos.z); if (d < bd) { bd = d; best = r; } }
  if (best) cam.tower.set(best.x + 260, best.h + 32, best.z + 120);
}
export function setCamMode(i, jet) {
  cam.mode = (i + CAMS.length) % CAMS.length;
  cam.lookYaw = cam.lookPitch = 0;
  if (cam.mode === 3) placeFlyby(jet);
  if (cam.mode === 4) placeTower(jet);
  return CAMS[cam.mode];
}
export function updateCamera(dt, jet, crashPos) {
  let fov = 58;
  const target = jet.crashed ? crashPos : jet.pos;
  if (jet.crashed) {
    cam.crashT += dt; cam.yaw += dt * 0.15;
    _cp.set(Math.sin(cam.yaw) * 70, 30, Math.cos(cam.yaw) * 70).add(crashPos);
    _cp.y = Math.max(_cp.y, Math.max(groundH(_cp.x, _cp.z), 0) + 8);
    camera.position.lerp(_cp, Math.min(1, dt * 1.5)); camera.up.set(0, 1, 0); camera.lookAt(crashPos);
  } else if (cam.mode === 0) {
    cam.q.slerp(jet.q, 1 - Math.exp(-dt * (jet.onGround ? 8 : 4.5)));
    _cp.set(0, 3.6, 19.5).applyQuaternion(cam.q).add(jet.pos);
    const gmin = Math.max(groundH(_cp.x, _cp.z), 0) + 1.5; if (_cp.y < gmin) _cp.y = gmin;
    camera.position.copy(_cp);
    _cu.set(0, 1, 0).applyQuaternion(cam.q); camera.up.copy(_cu);
    _cl.set(0, 1.4, -14).applyQuaternion(cam.q).add(jet.pos); camera.lookAt(_cl);
    fov = 58 + clamp(jet.tas / 400, 0, 1) * 8 + jet.ab * 3;
  } else if (cam.mode === 1) {
    // head moves with G (pushed down/back) — subtle
    const gOff = clamp((jet.g - 1) * 0.012, -0.05, 0.1);
    _cp.set(0, 1.0 - gOff, -3.72 + gOff * 0.5).applyQuaternion(jet.q).add(jet.pos);
    camera.position.copy(_cp);
    _cq.setFromEuler(_e.set(cam.lookPitch, cam.lookYaw, 0, 'YXZ'));
    camera.quaternion.copy(jet.q).multiply(_cq);
    camera.up.set(0, 1, 0).applyQuaternion(jet.q);
    fov = 74;
  } else if (cam.mode === 2) {
    _cp.set(Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch)).multiplyScalar(cam.dist).add(target);
    _cp.y = Math.max(_cp.y, Math.max(groundH(_cp.x, _cp.z), 0) + 1.5);
    camera.position.copy(_cp); camera.up.set(0, 1, 0); camera.lookAt(target);
  } else if (cam.mode === 3) {
    if (camera.position.distanceTo(jet.pos) > 700 || cam.flyby.distanceTo(jet.pos) > 900) placeFlyby(jet);
    camera.position.copy(cam.flyby); camera.up.set(0, 1, 0); camera.lookAt(jet.pos);
    fov = clamp(2400 / Math.max(camera.position.distanceTo(jet.pos), 30), 6, 60);
  } else {
    if (cam.tower.distanceTo(jet.pos) > 9000) placeTower(jet);
    camera.position.copy(cam.tower); camera.up.set(0, 1, 0); camera.lookAt(jet.pos);
    fov = clamp(3000 / Math.max(camera.position.distanceTo(jet.pos), 40), 3, 60);
  }
  const buffet = (jet.stall ? 0.6 : 0) + Math.max(0, jet.g - 6) * 0.06 + cam.shake + (jet.departed ? 1 : 0);
  if (buffet > 0 && !jet.crashed) { camera.position.x += (Math.random() - 0.5) * 0.05 * buffet; camera.position.y += (Math.random() - 0.5) * 0.05 * buffet; }
  cam.shake = Math.max(0, cam.shake - dt * 1.5);
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); }
}
