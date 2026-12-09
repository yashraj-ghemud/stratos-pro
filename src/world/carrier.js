// Nuclear aircraft carrier: steams in a wide circle, flight deck with angled landing area,
// four arresting wires, two bow catapults. Exposes deck height + local/world transforms for physics.
import * as THREE from 'three';
import { scene, lit, MAX_ANISO } from '../gfx.js';
import { T } from './terrain.js';
import { canvas, TAU, DEG, clamp } from '../util.js';

export const DECK_Y = 19.5, HALF_W = 38, BOW = -165, STERN = 168;
export const ANGLE = 9 * DEG;                       // angled deck, to port
export const LAND_ORIGIN = new THREE.Vector3(-4, 0, 158);      // landing centreline start (local, at the ramp)
export const LAND_DIR = new THREE.Vector3(-Math.sin(ANGLE), 0, -Math.cos(ANGLE));
export const WIRES = [42, 56, 70, 84];             // metres from ramp along landing centreline
export const CATS = [{ x: 13, z0: -28, z1: -158 }, { x: -13, z0: -40, z1: -160 }];

export const carrier = {
  group: null, site: null, angle: 0, speed: 7.0, init: false, heading: 0, yawRate: 0, vel: new THREE.Vector3(), pos: new THREE.Vector3(), q: new THREE.Quaternion(),
  wireMeshes: [], R: 1800, present: false
};
const _v = new THREE.Vector3(), _inv = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);

function deckTexture() {
  const W = 512, H = 2048, c = canvas(W, H), g = c.getContext('2d');
  const sx = W / (HALF_W * 2), sz = H / (STERN - BOW);
  const X = (x) => (x + HALF_W) * sx, Z = (z) => (z - BOW) * sz;
  g.fillStyle = '#3d4044'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 9000; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.03)'; g.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 6, 2 + Math.random() * 6); }
  for (let i = 0; i < 260; i++) { g.fillStyle = 'rgba(20,18,16,' + (0.05 + Math.random() * 0.12) + ')'; g.beginPath(); g.ellipse(X(-4 + (Math.random() - 0.5) * 10 - Math.random() * 12), Z(150 - Math.random() * 120), 3 + Math.random() * 6, 10 + Math.random() * 25, -ANGLE, 0, TAU); g.fill(); }
  // angled deck lines
  const line = (x0, z0, x1, z1, col, w, dash) => { g.strokeStyle = col; g.lineWidth = w; g.setLineDash(dash || []); g.beginPath(); g.moveTo(X(x0), Z(z0)); g.lineTo(X(x1), Z(z1)); g.stroke(); g.setLineDash([]); };
  const L = (s, o) => [LAND_ORIGIN.x + LAND_DIR.x * s - LAND_DIR.z * o, LAND_ORIGIN.z + LAND_DIR.z * s + LAND_DIR.x * o];
  const a0 = L(0, -14), a1 = L(230, -14), b0 = L(0, 14), b1 = L(230, 14), c0 = L(0, 0), c1 = L(230, 0);
  line(a0[0], a0[1], a1[0], a1[1], '#f2f2ea', 5); line(b0[0], b0[1], b1[0], b1[1], '#f2f2ea', 5);
  line(c0[0], c0[1], c1[0], c1[1], '#f2f2ea', 4, [36, 26]);
  line(c0[0], c0[1], c1[0], c1[1], 'rgba(255,210,60,0.0)', 1);
  // foul lines / catapult tracks
  CATS.forEach((ct) => { line(ct.x, ct.z0, ct.x, ct.z1, '#d9d9d0', 3); line(ct.x - 1.2, ct.z0, ct.x - 1.2, ct.z1, '#222', 2); line(ct.x + 1.2, ct.z0, ct.x + 1.2, ct.z1, '#222', 2); });
  line(-HALF_W + 2, BOW + 3, HALF_W - 2, BOW + 3, '#f2f2ea', 3);
  g.fillStyle = 'rgba(240,240,230,0.9)'; g.font = 'bold 120px Arial'; g.textAlign = 'center';
  g.save(); g.translate(X(-6), Z(-100)); g.rotate(Math.PI); g.fillText('77', 0, 0); g.restore();
  // elevators
  g.strokeStyle = '#d0c94a'; g.lineWidth = 3; [[HALF_W - 18, -20, 16, 26], [HALF_W - 18, 30, 16, 26], [-HALF_W + 2, 90, 16, 24]].forEach((e) => g.strokeRect(X(e[0]), Z(e[1]), e[2] * sx, e[3] * sz));
  // ramp stripes
  for (let k = 0; k < 12; k++) { g.fillStyle = k % 2 ? '#f2f2ea' : '#cc2a20'; g.fillRect(k * W / 12, Z(STERN) - 10, W / 12, 10); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAX_ANISO; t.flipY = false; return t;
}
export function buildCarrier(site, jetTemplate) {
  if (!site) return null;
  carrier.site = site; carrier.R = Math.min(site.R, 2200); carrier.present = true;
  const g = new THREE.Group();
  const t = T.tex;
  const hullM = lit(new THREE.MeshStandardMaterial({ color: 0x7a838c, roughness: 0.6, metalness: 0.25, map: t.metal_diff ? (() => { const m = t.metal_diff.clone(); m.repeat.set(20, 3); m.needsUpdate = true; return m; })() : null }));
  const darkM = lit(new THREE.MeshStandardMaterial({ color: 0x23272b, roughness: 0.6, metalness: 0.4 }));
  const redM = lit(new THREE.MeshStandardMaterial({ color: 0x6a1a16, roughness: 0.8 }));
  // hull: lofted cross-sections with a flared bow
  const st = [[-182, 4, 26], [-160, 16, 30], [-120, 30, 31], [-60, 36, 32], [20, 38, 32], [120, 37, 31], [168, 33, 30]];
  const pos = [], idx = [];
  st.forEach(([z, w, d]) => { [[-w, DECK_Y - 1], [-w * 0.86, 2], [-w * 0.62, -10], [w * 0.62, -10], [w * 0.86, 2], [w, DECK_Y - 1]].forEach((p) => pos.push(p[0], p[1], z)); });
  for (let r = 0; r < st.length - 1; r++) for (let k = 0; k < 5; k++) { const a = r * 6 + k, b = a + 6; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); hg.setIndex(idx); hg.computeVertexNormals();
  if (hg.attributes.normal.getX(5) < 0) { for (let i = 0; i < idx.length; i += 3) { const t2 = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t2; } hg.setIndex(idx); hg.computeVertexNormals(); }
  const hull = new THREE.Mesh(hg, hullM); hull.castShadow = hull.receiveShadow = true; g.add(hull);
  // stern transom + bow cap
  const sternCap = new THREE.Mesh(new THREE.PlaneGeometry(66, DECK_Y + 10), hullM); sternCap.position.set(0, (DECK_Y - 10) / 2, 168); g.add(sternCap);
  const boot = new THREE.Mesh(new THREE.BoxGeometry(62, 3, 330), redM); boot.position.set(0, 0.5, 0); g.add(boot);
  // flight deck (with angled-deck overhang to port)
  const deckShape = new THREE.Shape([new THREE.Vector2(-26, BOW), new THREE.Vector2(26, BOW + 4), new THREE.Vector2(HALF_W, -60), new THREE.Vector2(HALF_W, STERN), new THREE.Vector2(-HALF_W, STERN), new THREE.Vector2(-HALF_W, -30)]);
  const dg = new THREE.ExtrudeGeometry(deckShape, { depth: 1.2, bevelEnabled: false }); dg.rotateX(Math.PI / 2); dg.translate(0, DECK_Y, 0);
  const uvA = dg.attributes.uv, pA = dg.attributes.position;
  for (let i = 0; i < uvA.count; i++) uvA.setXY(i, (pA.getX(i) + HALF_W) / (HALF_W * 2), (pA.getZ(i) - BOW) / (STERN - BOW));
  const deck = new THREE.Mesh(dg, lit(new THREE.MeshStandardMaterial({ map: deckTexture(), roughness: 0.85, metalness: 0.1 })));
  deck.receiveShadow = true; deck.castShadow = true; g.add(deck);
  // island superstructure
  const isl = new THREE.Group(); isl.position.set(28, DECK_Y, 40); g.add(isl);
  const ib = new THREE.Mesh(new THREE.BoxGeometry(10, 18, 34), hullM); ib.position.y = 9; isl.add(ib);
  const ib2 = new THREE.Mesh(new THREE.BoxGeometry(9, 8, 22), hullM); ib2.position.set(0, 22, -2); isl.add(ib2);
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(10.4, 2.4, 18), lit(new THREE.MeshStandardMaterial({ color: 0x0b1620, roughness: 0.05, metalness: 0.9 }))); bridge.position.set(0, 17, -4); isl.add(bridge);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 20, 8), darkM); mast.position.set(0, 36, -2); isl.add(mast);
  const radar = new THREE.Mesh(new THREE.BoxGeometry(8, 2.2, 0.4), darkM); radar.position.set(0, 40, -2); isl.add(radar); carrier.radar = radar;
  const num = (() => { const c2 = canvas(256, 128), q = c2.getContext('2d'); q.fillStyle = '#f2f2ea'; q.font = 'bold 110px Arial'; q.textAlign = 'center'; q.fillText('77', 128, 108); const tx = new THREE.CanvasTexture(c2); tx.colorSpace = THREE.SRGBColorSpace; return tx; })();
  const nm = new THREE.Mesh(new THREE.PlaneGeometry(8, 4), new THREE.MeshBasicMaterial({ map: num, transparent: true })); nm.position.set(-5.05, 12, 0); nm.rotation.y = -Math.PI / 2; isl.add(nm);
  isl.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  // arresting wires
  const wireM = lit(new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.8, roughness: 0.4 }));
  WIRES.forEach((s) => {
    const c0 = LAND_ORIGIN.clone().addScaledVector(LAND_DIR, s);
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 30, 6), wireM);
    w.rotation.z = Math.PI / 2; w.rotation.y = -ANGLE; w.position.set(c0.x, DECK_Y + 0.15, c0.z);
    g.add(w); carrier.wireMeshes.push(w);
  });
  // deck edge + centreline lights
  const lp = [];
  for (let z = BOW + 20; z < STERN; z += 12) { lp.push([-HALF_W + 0.5, z]); lp.push([HALF_W - 0.5, z]); }
  for (let s = 0; s < 220; s += 10) { const c0 = LAND_ORIGIN.clone().addScaledVector(LAND_DIR, s); lp.push([c0.x, c0.z]); }
  const lm = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), lp.length);
  const m4 = new THREE.Matrix4(), cc = new THREE.Color();
  lp.forEach((p, i) => { m4.makeTranslation(p[0], DECK_Y + 0.3, p[1]); lm.setMatrixAt(i, m4); lm.setColorAt(i, cc.setHex(i % 3 ? 0xffe9b0 : 0xb0d0ff)); });
  g.add(lm); carrier.lights = lm;
  // Fresnel "meatball" optical landing aid
  const lso = new THREE.Group(); lso.position.set(-HALF_W - 1, DECK_Y + 1.5, 70); g.add(lso);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffb020 })); lso.add(ball); carrier.ball = ball;
  for (let k = -2; k <= 2; k++) if (k) { const d = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.5, 1.4), new THREE.MeshBasicMaterial({ color: 0x30ff60 })); d.position.set(0, 0, k * 1.3 + Math.sign(k) * 1.5); lso.add(d); }
  // parked jets on the bow / along the island
  if (jetTemplate) [[28, -118, 0.35], [28, -96, 0.35], [27, 2, Math.PI / 2], [27, -15, Math.PI / 2]].forEach((p) => {
    const c2 = jetTemplate.clone(); c2.position.set(p[0], DECK_Y + 2.12, p[1]); c2.rotation.y = p[2]; g.add(c2);
  });
  // wake (foam trail behind stern) + bow wave
  const wc = canvas(64, 512), wg = wc.getContext('2d');
  for (let i = 0; i < 1800; i++) { const y = Math.random() * 512, spread = 6 + y / 512 * 26; wg.fillStyle = 'rgba(255,255,255,' + (0.25 * (1 - y / 512) + Math.random() * 0.15) + ')'; wg.fillRect(32 + (Math.random() - 0.5) * spread * 2, y, 2 + Math.random() * 3, 3 + Math.random() * 6); }
  const wt = new THREE.CanvasTexture(wc); wt.colorSpace = THREE.SRGBColorSpace;
  const wake = new THREE.Mesh(new THREE.PlaneGeometry(70, 900).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: wt, transparent: true, depthWrite: false, opacity: 0.85 }));
  wake.position.set(0, 0.35, STERN + 450); g.add(wake);
  scene.add(g);
  carrier.group = g;
  carrier.init = false;
  updateCarrier(0);
  return g;
}
/** Steams straight while the player is near (stable approaches); otherwise orbits the open-water site, and always turns away from shallow water. */
export function updateCarrier(dt, playerPos, depthAt) {
  if (!carrier.present) return;
  const s = carrier.site;
  if (!carrier.init) { carrier.init = true; carrier.pos.set(s.x + carrier.R, 0, s.z); carrier.heading = 0; }
  const fx = Math.sin(carrier.heading), fz = -Math.cos(carrier.heading);
  const near = playerPos && Math.hypot(playerPos.x - carrier.pos.x, playerPos.z - carrier.pos.z) < 9000;
  let shallow = false;
  if (depthAt) for (const d of [600, 1200, 1800]) if (depthAt(carrier.pos.x + fx * d, carrier.pos.z + fz * d) > -12) shallow = true;
  let turn = 0;
  if (shallow || !near) {
    // steer onto a circle of radius R around the site (counter-clockwise tangent + radial correction)
    const rx = carrier.pos.x - s.x, rz = carrier.pos.z - s.z, r = Math.hypot(rx, rz) || 1;
    const tx = -rz / r, tz = rx / r, corr = clamp((r - carrier.R) / 800, -1, 1);
    const dx = tx - rx / r * corr, dz = tz - rz / r * corr;
    let want = Math.atan2(dx, -dz) - carrier.heading;
    while (want > Math.PI) want -= TAU; while (want < -Math.PI) want += TAU;
    turn = clamp(want, -1, 1) * (shallow ? 0.02 : 0.006);
  }
  carrier.heading += turn * dt; carrier.yawRate = turn;
  carrier.vel.set(Math.sin(carrier.heading), 0, -Math.cos(carrier.heading)).multiplyScalar(carrier.speed);
  carrier.pos.addScaledVector(carrier.vel, dt);
  carrier.q.setFromAxisAngle(_up, -carrier.heading);
  carrier.group.position.copy(carrier.pos);
  carrier.group.quaternion.copy(carrier.q);
  carrier.group.position.y = Math.sin(performance.now() * 0.0004) * 0.25;
  if (carrier.radar) carrier.radar.rotation.y += dt * 2.5;
}
export function toLocal(p, out) { _inv.copy(carrier.q).invert(); return out.copy(p).sub(carrier.pos).applyQuaternion(_inv); }
export function toWorld(p, out) { return out.copy(p).applyQuaternion(carrier.q).add(carrier.pos); }
const _l = new THREE.Vector3();
export function deckHeight(x, z) {
  if (!carrier.present) return null;
  const dx = x - carrier.pos.x, dz = z - carrier.pos.z;
  if (dx * dx + dz * dz > 200 * 200) return null;
  toLocal(_l.set(x, 0, z), _l);
  if (_l.z < BOW || _l.z > STERN || Math.abs(_l.x) > HALF_W) return null;
  if (_l.z < -60 && Math.abs(_l.x) > 26 + (_l.z - BOW) * 0.12) return null;
  return DECK_Y + carrier.group.position.y;
}
/** island block test (local) */
export function hitsIsland(p) { toLocal(p, _l); return _l.x > 22 && _l.x < 34 && _l.z > 22 && _l.z < 58 && _l.y < DECK_Y + 45; }
export function landingFrame(localP) {
  const rx = localP.x - LAND_ORIGIN.x, rz = localP.z - LAND_ORIGIN.z;
  const s = rx * LAND_DIR.x + rz * LAND_DIR.z;
  const px = -LAND_DIR.z, pz = LAND_DIR.x;              // perpendicular (to starboard)
  const o = rx * px + rz * pz;
  return { s, o };
}
/** glideslope cue for the optical landing aid: >0 high, <0 low */
export function meatball(worldP) {
  toLocal(worldP, _l);
  const f = landingFrame(_l);
  if (f.s > 0) return 0;
  const dist = -f.s + 60, h = _l.y - DECK_Y;
  return clamp((Math.atan2(h, dist) / DEG - 3.5) / 1.5, -1, 1);
}
