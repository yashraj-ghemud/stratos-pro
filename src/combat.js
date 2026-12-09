// 20 mm cannon (6000 rpm, ballistic rounds with tracers) and manoeuvring target drones.
import * as THREE from 'three';
import { scene, lit } from './gfx.js';
import { fireBullet, updateBullets, emit, explosion } from './fx.js';
import { terrainH, groundH } from './world/terrain.js';
import { Snd } from './audio.js';
import { TAU, clamp } from './util.js';

export const gun = { ammo: 510, cd: 0, firing: false, rounds: 0, hits: 0 };
export const drones = [];
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();

function droneModel() {
  const g = new THREE.Group();
  const orange = lit(new THREE.MeshStandardMaterial({ color: 0xff5a14, roughness: 0.45, metalness: 0.2 }));
  const white = lit(new THREE.MeshStandardMaterial({ color: 0xe8e8e2, roughness: 0.5, metalness: 0.2 }));
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 5.2, 14).rotateX(Math.PI / 2), white); g.add(body);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.2, 14).rotateX(-Math.PI / 2), orange); nose.position.z = -3.2; g.add(nose);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.08, 1.1), orange); wing.position.z = 0.3; g.add(wing);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.06, 0.7), orange); tail.position.z = 2.3; g.add(tail);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.0, 0.8), orange); fin.position.set(0, 0.5, 2.3); g.add(fin);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  g.scale.setScalar(1.6);
  return g;
}
export function spawnDrones(center, n) {
  clearDrones();
  for (let k = 0; k < n; k++) {
    const m = droneModel(); scene.add(m);
    const R = 1400 + Math.random() * 1800, a0 = Math.random() * TAU, cx = center.x + (Math.random() - 0.5) * 6000, cz = center.z + (Math.random() - 0.5) * 6000;
    const alt = Math.max(terrainH(cx, cz), 0) + 700 + Math.random() * 1200;
    drones.push({ m, cx, cz, R, a: a0, alt, speed: 120 + Math.random() * 60, hp: 9, dead: false, fall: null, dir: Math.random() < 0.5 ? 1 : -1, weave: Math.random() * TAU, smokeT: 0 });
  }
}
export function clearDrones() { drones.forEach((d) => scene.remove(d.m)); drones.length = 0; }
export function aliveDrones() { return drones.filter((d) => !d.dead).length; }
export function updateDrones(dt) {
  for (const d of drones) {
    if (d.fall) {
      d.fall.v.y -= 9.81 * dt; d.m.position.addScaledVector(d.fall.v, dt); d.m.rotation.x += dt * 1.5; d.m.rotation.z += dt * 2.2;
      d.smokeT -= dt; if (d.smokeT <= 0) { d.smokeT = 0.05; emit('smoke', d.m.position, _a.set(0, 1, 0), 3, 14, 4, 0x222222, 0.6); emit('fire', d.m.position, _a.set(0, 0, 0), 2, 5, 0.4); }
      if (d.m.position.y < groundH(d.m.position.x, d.m.position.z)) { explosion(d.m.position, 0.8); scene.remove(d.m); d.fall = null; d.m.visible = false; }
      continue;
    }
    if (d.dead) continue;
    d.a += d.dir * d.speed / d.R * dt; d.weave += dt * 0.4;
    const x = d.cx + Math.cos(d.a) * d.R, z = d.cz + Math.sin(d.a) * d.R, y = d.alt + Math.sin(d.weave) * 120;
    const tx = -Math.sin(d.a) * d.dir, tz = Math.cos(d.a) * d.dir;
    d.m.position.set(x, y, z);
    d.vel = _b.set(tx * d.speed, Math.cos(d.weave) * 48 * 0.4, tz * d.speed).clone();
    d.m.lookAt(_c.copy(d.m.position).sub(d.vel));
    d.m.rotateZ(d.dir * 0.55);
  }
}
/** segment p0→p1 against drones; ground impacts make dust */
function hitTest(p0, p1) {
  for (const d of drones) {
    if (d.dead) continue;
    const c = d.m.position;
    _a.subVectors(p1, p0); const L2 = _a.lengthSq();
    const t = clamp(_b.subVectors(c, p0).dot(_a) / L2, 0, 1);
    const dist = _c.copy(p0).addScaledVector(_a, t).distanceTo(c);
    if (dist < 5.5) {
      d.hp--; gun.hits++;
      emit('flash', _c, _b.set(0, 0, 0), 2, 6, 0.12); emit('smoke', _c, _b.set(0, 2, 0), 1, 5, 1.2, 0x333333, 0.5);
      if (d.hp <= 0) { d.dead = true; d.fall = { v: d.vel.clone() }; explosion(c, 0.6, d.vel); Snd.boom(); }
      return true;
    }
  }
  const gh = groundH(p1.x, p1.z);
  if (p1.y < Math.max(gh, 0)) { emit('smoke', _a.set(p1.x, Math.max(gh, 0) + 1, p1.z), _b.set(0, 3, 0), 1.5, 7, 1.5, gh > 0 ? 0x8a7a5a : 0xffffff, 0.6); return true; }
  return false;
}
const _m = new THREE.Vector3(), _v = new THREE.Vector3();
export function updateGun(dt, jet, muzzleObj, wantFire, onGround) {
  gun.cd -= dt;
  gun.firing = wantFire && gun.ammo > 0 && !onGround;
  if (gun.firing) {
    while (gun.cd <= 0 && gun.ammo > 0) {
      gun.cd += 0.01; gun.ammo--; gun.rounds++;
      muzzleObj.getWorldPosition(_m);
      _v.set((Math.random() - 0.5) * 0.004, 0.005 + (Math.random() - 0.5) * 0.004, -1).normalize().applyQuaternion(jet.q).multiplyScalar(1050).add(jet.vel);
      fireBullet(_m, _v, gun.rounds % 4 === 0);
      if (gun.rounds % 5 === 0) Snd.gun();
    }
    if (Math.random() < 0.5) emit('flash', _m, jet.vel, 0.8, 1.6, 0.04);
  } else gun.cd = Math.max(gun.cd, 0);
  updateBullets(dt, hitTest);
}
/** lead-computing pipper: where a round fired now will be after flying to the nearest target's range */
export function pipper(jet, muzzleObj) {
  let best = null, bd = 2500;
  muzzleObj.getWorldPosition(_m);
  for (const d of drones) { if (d.dead) continue; const r = d.m.position.distanceTo(_m); if (r < bd) { bd = r; best = d; } }
  const range = best ? bd : 900;
  const t = range / 1050;
  const p = _v.set(0, 0.005, -1).normalize().applyQuaternion(jet.q).multiplyScalar(1050 * t).add(_m);
  p.y -= 0.5 * 9.81 * t * t;
  return { p: p.clone(), range, target: best };
}
