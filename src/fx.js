// Particles (smoke, fire, dust, spray), wingtip vortices, airshow smoke, flares, cannon tracers.
import * as THREE from 'three';
import { scene } from './gfx.js';
import { canvas, TAU, clamp, lerp, smoothstep } from './util.js';

function spriteTex(draw, S = 128) { const c = canvas(S), g = c.getContext('2d'); draw(g, S); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
const smokeTex = spriteTex((g, S) => { for (let k = 0; k < 16; k++) { const x = S / 2 + (Math.random() - 0.5) * S * 0.35, y = S / 2 + (Math.random() - 0.5) * S * 0.35, r = S * (0.18 + Math.random() * 0.18);
  const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.32)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); } });
const fireTex = spriteTex((g, S) => { const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.25, 'rgba(255,200,90,0.9)'); gr.addColorStop(0.6, 'rgba(255,90,20,0.45)'); gr.addColorStop(1, 'rgba(120,20,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); });
const flashTex = spriteTex((g, S) => { const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,240,200,0.8)'); gr.addColorStop(1, 'rgba(255,200,120,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); });

const particles = [], pool = [];
export function emit(kind, pos, vel, s0, s1, life, color, opacity) {
  let s = pool.pop();
  if (!s) s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: true }));
  const m = s.material;
  m.map = kind === 'fire' ? fireTex : kind === 'flash' ? flashTex : smokeTex;
  m.blending = (kind === 'fire' || kind === 'flash') ? THREE.AdditiveBlending : THREE.NormalBlending;
  m.color.setHex(color || 0xffffff);
  if (kind === 'flash') m.color.multiplyScalar(6);
  m.rotation = Math.random() * TAU; m.needsUpdate = true;
  s.position.copy(pos); s.scale.setScalar(s0); scene.add(s);
  particles.push({ s, v: vel.clone(), life, max: life, s0, s1, kind, op: opacity == null ? 0.55 : opacity });
}
export function clearParticles() { particles.forEach((p) => { scene.remove(p.s); pool.push(p.s); }); particles.length = 0; }
export function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { scene.remove(p.s); pool.push(p.s); particles.splice(i, 1); continue; }
    const k = 1 - p.life / p.max;
    p.s.position.addScaledVector(p.v, dt);
    p.v.multiplyScalar(Math.max(0, 1 - dt * (p.kind === 'fire' ? 1.2 : p.kind === 'trail' ? 0.3 : 0.8)));
    if (p.kind === 'smoke') p.v.y += 2.2 * dt;
    if (p.kind === 'flare') p.v.y -= 9.8 * dt;
    p.s.scale.setScalar(lerp(p.s0, p.s1, Math.sqrt(k)));
    p.s.material.opacity = (p.kind === 'fire' || p.kind === 'flare') ? (1 - k) * 0.95 : p.kind === 'flash' ? (1 - k) : Math.sin(Math.PI * Math.min(1, k * 1.3)) * p.op;
  }
}

// ---------- wingtip vortex ribbons ----------
const vortex = [];
export function buildVortex() {
  for (let s = 0; s < 2; s++) {
    const n = 60, pos = new Float32Array(n * 6), col = new Float32Array(n * 8), idx = [];
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true }));
    m.frustumCulled = false; scene.add(m);
    const pts = []; for (let i = 0; i < n; i++) pts.push({ p: new THREE.Vector3(), a: 0 });
    vortex.push({ g, pts, n, acc: 0 });
  }
}
const _a = new THREE.Vector3(), _u = new THREE.Vector3();
export function updateVortex(dt, jet, humid) {
  const intensity = jet.onGround || jet.crashed ? 0 : (clamp((jet.g - 3.5) / 3, 0, 1) + clamp((jet.alpha - 0.2) / 0.2, 0, 1) * 0.6) * (0.6 + humid * 0.6);
  vortex.forEach((V, s) => {
    _a.set(s ? 4.95 : -4.95, -0.1, 2.9).applyQuaternion(jet.q).add(jet.pos);
    V.acc += dt;
    if (V.acc > 1 / 60) { V.acc = 0; for (let i = V.n - 1; i > 0; i--) { V.pts[i].p.copy(V.pts[i - 1].p); V.pts[i].a = V.pts[i - 1].a; } }
    V.pts[0].p.copy(_a); V.pts[0].a = Math.min(1, intensity);
    const pos = V.g.attributes.position.array, col = V.g.attributes.color.array;
    _u.set(0, 1, 0).applyQuaternion(jet.q);
    for (let i = 0; i < V.n; i++) {
      const P = V.pts[i], w = 0.04 + i * 0.0035, o = i * 6, c = i * 8, f = Math.pow(1 - i / V.n, 1.5);
      pos[o] = P.p.x - _u.x * w; pos[o + 1] = P.p.y - _u.y * w; pos[o + 2] = P.p.z - _u.z * w;
      pos[o + 3] = P.p.x + _u.x * w; pos[o + 4] = P.p.y + _u.y * w; pos[o + 5] = P.p.z + _u.z * w;
      col[c] = col[c + 1] = col[c + 2] = col[c + 4] = col[c + 5] = col[c + 6] = 1; col[c + 3] = col[c + 7] = P.a * f * 0.3;
    }
    V.g.attributes.position.needsUpdate = true; V.g.attributes.color.needsUpdate = true;
  });
}

// ---------- cannon tracers ----------
const MAXB = 400;
export const bullets = [];
const tPos = new Float32Array(MAXB * 6);
const tGeo = new THREE.BufferGeometry(); tGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3).setUsage(THREE.DynamicDrawUsage));
const tracers = new THREE.LineSegments(tGeo, new THREE.LineBasicMaterial({ color: new THREE.Color(6, 3.2, 1.2), transparent: true, opacity: 0.95, fog: true }));
tracers.frustumCulled = false; scene.add(tracers);
export function fireBullet(pos, vel, tracer) { if (bullets.length >= MAXB) bullets.shift(); bullets.push({ p: pos.clone(), v: vel.clone(), life: 2.6, tracer }); }
export function updateBullets(dt, hitTest) {
  let n = 0;
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    const p0 = _a.copy(b.p);
    b.v.y -= 9.81 * dt; b.p.addScaledVector(b.v, dt); b.life -= dt;
    const hit = hitTest(p0, b.p);
    if (hit || b.life <= 0) { bullets.splice(i, 1); continue; }
    if (b.tracer && n < MAXB) { const o = n * 6; tPos[o] = b.p.x; tPos[o + 1] = b.p.y; tPos[o + 2] = b.p.z; tPos[o + 3] = b.p.x - b.v.x * 0.012; tPos[o + 4] = b.p.y - b.v.y * 0.012; tPos[o + 5] = b.p.z - b.v.z * 0.012; n++; }
  }
  tGeo.setDrawRange(0, n * 2); tGeo.attributes.position.needsUpdate = true;
}
export function explosion(pos, scale = 1, vel) {
  const base = vel || _u.set(0, 0, 0);
  emit('flash', pos, base, 10 * scale, 40 * scale, 0.35);
  for (let k = 0; k < 24 * scale; k++) emit('fire', pos, _a.set((Math.random() - 0.5) * 36, Math.random() * 26, (Math.random() - 0.5) * 36).multiplyScalar(scale).addScaledVector(base, 0.25), 5 * scale, 22 * scale, 1 + Math.random() * 1.1);
  for (let k = 0; k < 18 * scale; k++) emit('smoke', pos, _a.set((Math.random() - 0.5) * 22, Math.random() * 14, (Math.random() - 0.5) * 22).multiplyScalar(scale), 7 * scale, 36 * scale, 3.5 + Math.random() * 3, 0x2a2622);
}
export { smoothstep };
