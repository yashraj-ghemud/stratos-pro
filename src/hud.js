// Conformal HUD (canvas), ILS / carrier meatball guidance, gun pipper, warnings, systems strip and moving map.
import * as THREE from 'three';
import { camera } from './gfx.js';
import { T, groundH } from './world/terrain.js';
import { runways } from './world/structures.js';
import { carrier, meatball, toLocal, landingFrame } from './world/carrier.js';
import { HN, WORLD, TEX } from './world/layout.js';
import { DEG, TAU, clamp, canvas } from './util.js';
import { GEAR_H } from './aircraft/flight.js';

const hud = document.getElementById('hud'), hx = hud.getContext('2d');
let HW = 0, HH = 0, HDPR = 1;
export function sizeHUD() { HDPR = Math.min(window.devicePixelRatio || 1, 2); HW = window.innerWidth; HH = window.innerHeight; hud.width = HW * HDPR; hud.height = HH * HDPR; }
sizeHUD(); window.addEventListener('resize', sizeHUD);
const _p = new THREE.Vector3(), _f = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _qi = new THREE.Quaternion(), tmp = new THREE.Vector3(), dir = new THREE.Vector3();
function proj(v) { _p.copy(v).project(camera); if (_p.z > 1 || _p.z < -1) return null; return [(_p.x * 0.5 + 0.5) * HW, (-_p.y * 0.5 + 0.5) * HH]; }
const far = (d) => _p.copy(d).multiplyScalar(5000).add(camera.position);
let blink = 0;

/** ILS-style guidance to the runway the aircraft is lined up for */
export function approachGuide(jet) {
  _f.set(0, 0, -1).applyQuaternion(jet.q);
  const hdg = Math.atan2(_f.x, -_f.z);
  let best = null;
  for (const r of runways) {
    const thrZ = r.z + r.len / 2, dz = jet.pos.z - thrZ, dx = jet.pos.x - r.x;
    if (dz < -r.len * 0.2 || dz > 20000) continue;
    const loc = Math.atan2(dx, dz + 300);                    // localizer angle
    if (Math.abs(loc) > 0.35 || Math.abs(hdg) > 0.7) continue;
    const dist = Math.hypot(dx, dz + 300);
    const gsDev = (Math.atan2(jet.pos.y - GEAR_H - r.h, dz + 300) / DEG - 3) / 0.7;
    if (!best || dist < best.dist) best = { name: r.name, dist, loc: clamp(-loc / 0.044, -1, 1), gs: clamp(gsDev, -1, 1), r };
  }
  return best;
}
export function drawHUD(s) {
  const { jet, mode, camMode, target, gunMode, pip, extra } = s;
  hx.setTransform(HDPR, 0, 0, HDPR, 0, 0); hx.clearRect(0, 0, HW, HH);
  if (mode !== 'fly' || jet.crashed) return;
  const S = Math.min(HW, HH), cx = HW / 2, cy = HH / 2;
  const C = jet.glocT > 0 ? 'rgba(0,0,0,0)' : 'rgba(125,255,168,0.95)';
  hx.strokeStyle = C; hx.fillStyle = C; hx.lineWidth = Math.max(1.2, S * 0.0022);
  hx.shadowColor = 'rgba(0,40,10,0.9)'; hx.shadowBlur = 3;
  const fs = Math.round(S * 0.021);
  hx.font = fs + 'px "Share Tech Mono", monospace';
  _f.set(0, 0, -1).applyQuaternion(jet.q);
  const fh = _a.set(_f.x, 0, _f.z); if (fh.lengthSq() < 1e-6) fh.set(0, 0, -1); fh.normalize();
  const rh = _b.set(-fh.z, 0, fh.x), up = tmp.set(0, 1, 0).clone();
  const pitchDeg = Math.asin(clamp(_f.y, -1, 1)) / DEG;
  // pitch ladder
  hx.save(); hx.beginPath(); hx.rect(cx - S * 0.3, cy - S * 0.33, S * 0.6, S * 0.62); hx.clip();
  if (camMode !== 1) hx.globalAlpha = 0.45;
  for (let d = -90; d <= 90; d += 5) {
    if (Math.abs(d - pitchDeg) > 30) continue;
    const pr = d * DEG;
    dir.copy(fh).multiplyScalar(Math.cos(pr)).addScaledVector(up, Math.sin(pr));
    const wd = d === 0 ? 0.32 : 0.12, gap = d === 0 ? 0.05 : 0.035;
    const pts = [-wd, -gap, gap, wd].map((o) => proj(far(_p.copy(dir).addScaledVector(rh, o).normalize().clone())));
    if (pts.some((p) => !p)) continue;
    hx.setLineDash(d < 0 ? [S * 0.012, S * 0.008] : []);
    hx.beginPath(); hx.moveTo(pts[0][0], pts[0][1]); hx.lineTo(pts[1][0], pts[1][1]); hx.moveTo(pts[2][0], pts[2][1]); hx.lineTo(pts[3][0], pts[3][1]); hx.stroke();
    hx.setLineDash([]);
    if (d !== 0) {
      const tk = S * 0.012 * (d > 0 ? 1 : -1), ang = Math.atan2(pts[3][1] - pts[0][1], pts[3][0] - pts[0][0]);
      const nx = Math.sin(ang) * tk, ny = -Math.cos(ang) * tk;
      hx.beginPath(); hx.moveTo(pts[0][0], pts[0][1]); hx.lineTo(pts[0][0] - nx, pts[0][1] - ny); hx.moveTo(pts[3][0], pts[3][1]); hx.lineTo(pts[3][0] - nx, pts[3][1] - ny); hx.stroke();
      hx.textAlign = 'right'; hx.fillText(Math.abs(d), pts[0][0] - 6, pts[0][1] + fs * 0.35);
      hx.textAlign = 'left'; hx.fillText(Math.abs(d), pts[3][0] + 6, pts[3][1] + fs * 0.35);
    }
  }
  hx.restore();
  // boresight + flight path marker (air-referenced)
  const bs = proj(far(_f.clone()));
  if (bs) { const w = S * 0.018; hx.beginPath(); hx.moveTo(bs[0] - w * 2, bs[1]); hx.lineTo(bs[0] - w, bs[1]); hx.lineTo(bs[0] - w * 0.5, bs[1] + w * 0.6); hx.lineTo(bs[0], bs[1]); hx.lineTo(bs[0] + w * 0.5, bs[1] + w * 0.6); hx.lineTo(bs[0] + w, bs[1]); hx.lineTo(bs[0] + w * 2, bs[1]); hx.stroke(); }
  const spd = jet.vel.length();
  if (spd > 15) {
    const fp = proj(far(jet.vel.clone().normalize()));
    if (fp) { const r = S * 0.011; hx.beginPath(); hx.arc(fp[0], fp[1], r, 0, TAU); hx.moveTo(fp[0] - r, fp[1]); hx.lineTo(fp[0] - r * 2.6, fp[1]); hx.moveTo(fp[0] + r, fp[1]); hx.lineTo(fp[0] + r * 2.6, fp[1]); hx.moveTo(fp[0], fp[1] - r); hx.lineTo(fp[0], fp[1] - r * 2); hx.stroke(); }
  }
  // heading tape
  const hdg = (Math.atan2(fh.x, -fh.z) / DEG + 360) % 360, ty = cy - S * 0.38, tw = S * 0.32;
  hx.save(); hx.beginPath(); hx.rect(cx - tw / 2, ty - fs * 1.5, tw, fs * 2.6); hx.clip();
  for (let h = Math.floor((hdg - 30) / 5) * 5; h <= hdg + 30; h += 5) {
    const x = cx + (h - hdg) * tw / 60, big = h % 10 === 0;
    hx.beginPath(); hx.moveTo(x, ty); hx.lineTo(x, ty - (big ? fs * 0.6 : fs * 0.3)); hx.stroke();
    if (big) { const hv = (((Math.round(h / 10) % 36) + 36) % 36) || 36; hx.textAlign = 'center'; hx.fillText(String(hv).padStart(2, '0'), x, ty - fs * 0.8); }
  }
  hx.restore();
  hx.beginPath(); hx.moveTo(cx, ty + 2); hx.lineTo(cx - 5, ty + 10); hx.lineTo(cx + 5, ty + 10); hx.closePath(); hx.stroke();
  // tapes: indicated airspeed (left), barometric altitude (right)
  const kts = jet.ias * 1.94384, ft = jet.pos.y * 3.28084, tapeH = S * 0.32, lx = cx - S * 0.33, rx = cx + S * 0.33;
  const tape = (x, val, step, scale, side) => {
    hx.save(); hx.beginPath(); hx.rect(x - S * 0.06, cy - tapeH / 2, S * 0.12, tapeH); hx.clip();
    for (let v = Math.floor((val - scale) / step) * step; v <= val + scale; v += step) {
      const y = cy + (val - v) / scale * tapeH / 2;
      hx.beginPath(); hx.moveTo(x, y); hx.lineTo(x + side * (v % (step * 5) === 0 ? fs * 0.7 : fs * 0.35), y); hx.stroke();
      if (v % (step * 5) === 0 && v >= 0) { hx.textAlign = side < 0 ? 'right' : 'left'; hx.fillText(Math.round(v), x + side * fs, y + fs * 0.35); }
    }
    hx.restore();
  };
  tape(lx, kts, 10, 60, -1); tape(rx, ft, 100, 600, 1);
  const box = (x, txt, align) => { const w = fs * 4.4, bx = align === 'right' ? x - w : x; hx.fillStyle = 'rgba(0,20,8,0.55)'; hx.fillRect(bx, cy - fs * 0.8, w, fs * 1.6); hx.fillStyle = C; hx.strokeRect(bx, cy - fs * 0.8, w, fs * 1.6); hx.textAlign = 'center'; hx.fillText(txt, bx + w / 2, cy + fs * 0.35); };
  box(lx + fs * 0.4, Math.round(kts).toString(), 'right'); box(rx - fs * 0.4, Math.round(ft).toString(), 'left');
  hx.textAlign = 'right'; hx.fillText('GS ' + Math.round(spd * 1.944), lx - fs * 4.6, cy + fs * 0.35);
  hx.textAlign = 'left'; hx.fillText('VS ' + Math.round(jet.vel.y * 196.85), rx + fs * 4.6, cy + fs * 0.35);
  const gnd = Math.max(groundH(jet.pos.x, jet.pos.z), 0), aglFt = (jet.pos.y - GEAR_H - gnd) * 3.28084;
  if (aglFt < 1500 && !jet.onGround) hx.fillText('R ' + Math.max(0, Math.round(aglFt)), rx + fs * 4.6, cy + fs * 1.6);
  // data blocks
  const L = cx - S * 0.36, B = cy + S * 0.2;
  hx.textAlign = 'left';
  hx.fillText('M ' + jet.mach.toFixed(2) + '  TAS ' + Math.round(jet.tas * 1.944), L, B);
  hx.fillText('G ' + jet.g.toFixed(1) + '  α ' + (jet.alpha / DEG).toFixed(1), L, B + fs * 1.2);
  hx.fillText('GMAX ' + jet.maxG.toFixed(1), L, B + fs * 2.4);
  hx.fillText((jet.fcs === 'FBW' ? 'FBW' : 'FCS RAW') + (jet.ap.on ? '  AP ALT ' + Math.round(jet.ap.alt * 3.28) : '') + (jet.fcs !== 'FBW' ? '  TRIM ' + (jet.trim * 100).toFixed(0) : ''), L, B + fs * 3.6);
  hx.textAlign = 'right';
  const R = cx + S * 0.36;
  hx.fillText('THR ' + Math.round(Math.min(jet.throttle, 1) * 100) + '%' + (jet.ab > 0.05 ? ' AB' : ''), R, B);
  hx.fillText((jet.engineOn ? 'RPM ' : jet.starting ? 'START ' : 'ENG OFF ') + Math.round(jet.rpm * 100) + '%  FF ' + Math.round(jet.flow * 3600 / 1000 * 10) / 10 + 't/h', R, B + fs * 1.2);
  hx.fillText('FUEL ' + Math.round(jet.fuel) + ' kg', R, B + fs * 2.4);
  hx.fillText((jet.gearPos > 0.98 ? 'GEAR DN' : jet.gearPos < 0.02 ? 'GEAR UP' : 'GEAR ··') + (jet.flaps ? ' FLP ' + (jet.flaps === 1 ? 'H' : 'F') : '') + (jet.hookPos > 0.5 ? ' HOOK' : '') + (jet.sbPos > 0.1 ? ' SB' : '') + (jet.brakes && jet.onGround ? ' BRK' : ''), R, B + fs * 3.6);
  // ILS needles
  const ils = approachGuide(jet);
  if (ils && !jet.onGround) {
    const box2 = S * 0.12, bx = cx, by = cy + S * 0.02;
    hx.globalAlpha = 0.85;
    hx.strokeRect(bx - box2, by - box2, box2 * 2, box2 * 2);
    for (let k = -2; k <= 2; k++) { hx.beginPath(); hx.arc(bx + k * box2 / 2.5, by + box2 + fs * 0.6, 2, 0, TAU); hx.fill(); hx.beginPath(); hx.arc(bx + box2 + fs * 0.6, by + k * box2 / 2.5, 2, 0, TAU); hx.fill(); }
    hx.lineWidth *= 1.6;
    hx.beginPath(); hx.moveTo(bx + ils.loc * box2, by - box2); hx.lineTo(bx + ils.loc * box2, by + box2); hx.stroke();
    hx.beginPath(); hx.moveTo(bx - box2, by - ils.gs * box2); hx.lineTo(bx + box2, by - ils.gs * box2); hx.stroke();
    hx.lineWidth /= 1.6;
    hx.textAlign = 'center'; hx.fillText(ils.name + '  ' + (ils.dist / 1852).toFixed(1) + 'nm', bx, by - box2 - fs * 0.5);
    hx.globalAlpha = 1;
  }
  // carrier optical landing aid ("meatball")
  if (carrier.present && !jet.onGround && jet.pos.distanceTo(carrier.pos) < 4000) {
    toLocal(jet.pos, tmp); const f = landingFrame(tmp);
    if (f.s < 0 && Math.abs(f.o) < 900) {
      const ball = meatball(jet.pos), mx = cx - S * 0.22, my = cy;
      hx.fillStyle = '#30ff60'; hx.fillRect(mx - fs * 3, my - 2, fs * 2.2, 4); hx.fillRect(mx + fs * 0.8, my - 2, fs * 2.2, 4);
      hx.fillStyle = ball > 0.95 || ball < -0.95 ? '#ff3a2a' : '#ffb020';
      hx.beginPath(); hx.arc(mx, my - ball * fs * 3, fs * 0.45, 0, TAU); hx.fill();
      hx.fillStyle = C; hx.textAlign = 'center'; hx.fillText('BALL', mx, my + fs * 3.8);
      hx.fillText('LINE ' + (f.o > 8 ? '◀' : f.o < -8 ? '▶' : '●'), mx, my + fs * 5);
    }
  }
  // gun pipper
  if (gunMode && pip) {
    const pp = proj(pip.p);
    if (pp) { const r = S * 0.03; hx.beginPath(); hx.arc(pp[0], pp[1], r, 0, TAU); hx.stroke(); hx.beginPath(); hx.arc(pp[0], pp[1], 2, 0, TAU); hx.fill();
      const frac = clamp(pip.range / 1800, 0, 1); hx.beginPath(); hx.arc(pp[0], pp[1], r * 1.25, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - frac)); hx.stroke();
      hx.textAlign = 'center'; hx.fillText((pip.range / 1000).toFixed(1) + ' km', pp[0], pp[1] + r * 1.8); }
    if (pip.target) { const tp = proj(pip.target.m.position); if (tp) { const r = S * 0.018; hx.strokeRect(tp[0] - r, tp[1] - r, r * 2, r * 2); } }
    hx.textAlign = 'left'; hx.fillText('GUN ' + extra.ammo, L, B - fs * 1.2);
  }
  // mouse-stick position indicator (so the player always knows the mouse is flying the jet)
  if (s.stick) {
    const r = S * 0.05, x0 = cx, y0 = cy + S * 0.3;
    hx.globalAlpha = 0.8; hx.beginPath(); hx.arc(x0, y0, r, 0, TAU); hx.stroke();
    hx.beginPath(); hx.moveTo(x0 - r * 0.25, y0); hx.lineTo(x0 + r * 0.25, y0); hx.moveTo(x0, y0 - r * 0.25); hx.lineTo(x0, y0 + r * 0.25); hx.stroke();
    hx.fillStyle = s.stick.armed ? '#ffbe5a' : C; hx.beginPath(); hx.arc(x0 + s.stick.x * r, y0 + s.stick.y * r, 4, 0, TAU); hx.fill();
    hx.textAlign = 'center'; hx.fillText(s.stick.armed ? 'MOUSE STICK' : 'MOUSE STICK · move mouse', x0, y0 + r + fs * 1.1); hx.globalAlpha = 1; hx.fillStyle = C;
  }
  // warnings
  blink++;
  const warn = [];
  const sink = -jet.vel.y, tti = sink > 1 ? (jet.pos.y - gnd) / sink : 99;
  const ahead = groundH(jet.pos.x + jet.vel.x * 5, jet.pos.z + jet.vel.z * 5);
  if (!jet.onGround && ((tti < 6 && aglFt > 50 && !(jet.gearPos > 0.98 && sink < 8)) || (jet.pos.y + jet.vel.y * 5 < ahead + 20 && spd > 80))) warn.push('PULL UP');
  if (jet.stall) warn.push('STALL');
  if (jet.departed) warn.push('DEPARTURE');
  if (!jet.onGround && jet.gearPos < 0.98 && aglFt < 800 && kts < 200 && jet.vel.y < 0) warn.push('GEAR');
  if (jet.scrape) warn.push('TAIL STRIKE');
  if (!jet.engineOn && !jet.starting) warn.push('ENGINE');
  if (jet.fuel < 600) warn.push(jet.fuel <= 0 ? 'FUEL EMPTY' : 'BINGO');
  if (jet.damage > 0.2) warn.push('OVER-G');
  if (warn.length && (blink >> 4) % 2 === 0) {
    hx.fillStyle = 'rgba(255,90,70,0.95)'; hx.font = 'bold ' + Math.round(fs * 1.5) + 'px "Share Tech Mono", monospace';
    hx.textAlign = 'center'; hx.fillText(warn.join('  '), cx, cy + S * 0.14);
    hx.font = fs + 'px "Share Tech Mono", monospace';
  }
  // waypoint cue
  if (target) {
    const p = proj(target.pos), dist = jet.pos.distanceTo(target.pos);
    hx.fillStyle = hx.strokeStyle = 'rgba(255,190,90,0.95)';
    const inView = p && p[0] > 20 && p[0] < HW - 20 && p[1] > 20 && p[1] < HH - 20;
    if (inView) {
      const r = S * 0.016; hx.beginPath(); hx.moveTo(p[0], p[1] - r); hx.lineTo(p[0] + r, p[1]); hx.lineTo(p[0], p[1] + r); hx.lineTo(p[0] - r, p[1]); hx.closePath(); hx.stroke();
      hx.textAlign = 'center'; hx.fillText(target.name + ' ' + (dist / 1852).toFixed(1) + 'nm', p[0], p[1] + r + fs * 1.1);
    } else {
      _a.copy(target.pos).sub(camera.position).applyQuaternion(_qi.copy(camera.quaternion).invert());
      const ang = Math.atan2(-_a.y, _a.x), rr = S * 0.42, ax = cx + Math.cos(ang) * rr, ay = cy + Math.sin(ang) * rr;
      hx.save(); hx.translate(ax, ay); hx.rotate(ang); hx.beginPath(); hx.moveTo(14, 0); hx.lineTo(-8, -9); hx.lineTo(-8, 9); hx.closePath(); hx.fill(); hx.restore();
      hx.textAlign = 'center'; hx.fillText(target.name + ' ' + (dist / 1852).toFixed(1) + 'nm', ax - Math.cos(ang) * 30, ay - Math.sin(ang) * 30 + 4);
    }
  }
}

// ---------------- moving map ----------------
let relief = null;
export function buildRelief() {
  const N = 512, c = canvas(N), g = c.getContext('2d'), img = g.createImageData(N, N), d = img.data, HM = T.HM;
  const at = (x, z, ch) => { const i = ((Math.floor(x / TEX) % HN) + HN) % HN, j = ((Math.floor(z / TEX) % HN) + HN) % HN; return HM[(j * HN + i) * 4 + ch]; };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i + 0.5) / N * WORLD, z = (j + 0.5) / N * WORLD, h = at(x, z, 0);
    const shade = clamp(0.75 + (-(at(x + 64, z, 0) - at(x - 64, z, 0)) * 0.6 - (at(x, z + 64, 0) - at(x, z - 64, 0)) * 0.4) / 128 * 1.2, 0.35, 1.25);
    let r, gg, b;
    if (h < 0) { r = 30; gg = 60; b = 92; } else if (h < 300) { r = 80; gg = 104; b = 60; } else if (h < 1200) { r = 100; gg = 104; b = 72; } else if (h < 2000) { r = 122; gg = 114; b = 102; } else { r = 226; gg = 230; b = 236; }
    const f = at(x, z, 2); if (h >= 0 && h < 1500) { r *= 1 - f * 0.4; gg *= 1 - f * 0.2; b *= 1 - f * 0.4; }
    const o = (j * N + i) * 4; d[o] = r * shade; d[o + 1] = gg * shade; d[o + 2] = b * shade; d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0); relief = c;
}
const mm = document.getElementById('minimap'), mmx = mm.getContext('2d');
export function drawMap(s) {
  const { jet, mode, gates, gateIdx, roads, towns, drones, target } = s;
  const S = mm.width, R = S / 2;
  mmx.clearRect(0, 0, S, S);
  mm.style.display = mode === 'fly' ? '' : 'none';
  if (mode !== 'fly' || !relief) return;
  const range = s.range || 14000, scale = S / range, pxPerM = relief.width / WORLD;
  _f.set(0, 0, -1).applyQuaternion(jet.q);
  const hdg = Math.atan2(_f.x, -_f.z);
  mmx.save(); mmx.beginPath(); mmx.arc(R, R, R, 0, TAU); mmx.clip();
  mmx.fillStyle = '#18202a'; mmx.fillRect(0, 0, S, S);
  mmx.translate(R, R); mmx.rotate(-hdg); mmx.scale(scale / pxPerM, scale / pxPerM);
  const px = jet.pos.x * pxPerM, pz = jet.pos.z * pxPerM, RW = relief.width, ox = Math.floor(px / RW) * RW, oz = Math.floor(pz / RW) * RW;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) mmx.drawImage(relief, ox + a * RW - px, oz + b * RW - pz);
  mmx.restore();
  mmx.save(); mmx.translate(R, R); mmx.rotate(-hdg);
  const toMap = (x, z) => [(x - jet.pos.x) * scale, (z - jet.pos.z) * scale];
  if (roads) { mmx.strokeStyle = 'rgba(240,220,160,0.7)'; mmx.lineWidth = 2; roads.forEach((r) => { mmx.beginPath(); r.segs.forEach((g, i) => { const a = toMap(g.x0, g.z0), b = toMap(g.x1, g.z1); if (!i) mmx.moveTo(a[0], a[1]); mmx.lineTo(b[0], b[1]); }); mmx.stroke(); }); }
  if (towns) towns.forEach((t) => { const p = toMap(t.x, t.z); mmx.fillStyle = 'rgba(230,200,170,0.55)'; mmx.beginPath(); mmx.arc(p[0], p[1], t.r * scale, 0, TAU); mmx.fill(); });
  runways.forEach((r) => { const a = toMap(r.x, r.z - r.len / 2), b = toMap(r.x, r.z + r.len / 2); mmx.strokeStyle = r.highway ? '#ffe08a' : '#f2f2f2'; mmx.lineWidth = 4; mmx.beginPath(); mmx.moveTo(a[0], a[1]); mmx.lineTo(b[0], b[1]); mmx.stroke(); });
  if (carrier.present) { const p = toMap(carrier.pos.x, carrier.pos.z); mmx.save(); mmx.translate(p[0], p[1]); mmx.rotate(carrier.heading); mmx.fillStyle = '#d0d4d8'; mmx.fillRect(-3, -9, 6, 18); mmx.restore(); }
  if (gates) gates.forEach((gt, i) => { const p = toMap(gt.pos.x, gt.pos.z); mmx.fillStyle = i === gateIdx ? '#ffbe5a' : i < gateIdx ? 'rgba(120,255,160,0.7)' : 'rgba(255,190,90,0.45)'; mmx.beginPath(); mmx.arc(p[0], p[1], 6, 0, TAU); mmx.fill(); });
  if (drones) drones.forEach((d) => { if (d.dead) return; const p = toMap(d.m.position.x, d.m.position.z); mmx.fillStyle = '#ff4a3a'; mmx.beginPath(); mmx.arc(p[0], p[1], 5, 0, TAU); mmx.fill(); });
  if (target) { const p = toMap(target.pos.x, target.pos.z); mmx.strokeStyle = '#ffbe5a'; mmx.lineWidth = 2; mmx.beginPath(); mmx.moveTo(p[0], p[1] - 8); mmx.lineTo(p[0] + 8, p[1]); mmx.lineTo(p[0], p[1] + 8); mmx.lineTo(p[0] - 8, p[1]); mmx.closePath(); mmx.stroke(); }
  mmx.restore();
  mmx.fillStyle = '#7dffa8'; mmx.beginPath(); mmx.moveTo(R, R - 10); mmx.lineTo(R + 7, R + 8); mmx.lineTo(R, R + 4); mmx.lineTo(R - 7, R + 8); mmx.closePath(); mmx.fill();
  mmx.strokeStyle = 'rgba(255,255,255,0.35)'; mmx.lineWidth = 2; mmx.beginPath(); mmx.arc(R, R, R - 1, 0, TAU); mmx.stroke();
  mmx.fillStyle = '#fff'; mmx.font = 'bold 20px Rajdhani'; mmx.textAlign = 'center';
  mmx.fillText('N', R + Math.sin(-hdg) * (R - 16), R - Math.cos(-hdg) * (R - 16) + 7);
  mmx.font = '15px "Share Tech Mono"'; mmx.fillText((range / 1852 / 2).toFixed(0) + 'nm', R, S - 12);
}
