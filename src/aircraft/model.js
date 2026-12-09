// Procedural fighter: PBR panel-line paint, moving control surfaces, retractable gear, tailhook, canopy, afterburner.
import * as THREE from 'three';
import { lit, litTree, MAX_ANISO } from '../gfx.js';
import { canvas, TAU, lerp, clamp } from '../util.js';
import { mergeDirectChildren } from '../merge.js';

function finishTex(t, srgb, repeat) {
  t.wrapS = t.wrapT = repeat === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = MAX_ANISO;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
function heightToNormal(srcCanvas, strength, wrap) {
  const w = srcCanvas.width, h = srcCanvas.height;
  const sd = srcCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const c = canvas(w, h), g = c.getContext('2d'), img = g.createImageData(w, h), d = img.data;
  const H = (x, y) => {
    if (wrap) { x = (x + w) % w; y = (y + h) % h; } else { x = clamp(x, 0, w - 1); y = clamp(y, 0, h - 1); }
    return sd[(y * w + x) * 4] / 255;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    const o = (y * w + x) * 4;
    d[o] = (-dx / l * 0.5 + 0.5) * 255; d[o + 1] = (-dy / l * 0.5 + 0.5) * 255; d[o + 2] = (1 / l * 0.5 + 0.5) * 255; d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/* ============================ JET TEXTURES ============================ */
export function jetTextures() {
  // ---------- fuselage: canvas x = around (u), y = along (v, nose at top) ----------
  const FW = 1024, FH = 2048;
  const col = canvas(FW, FH), g = col.getContext('2d');
  const hgt = canvas(FW, FH), hg = hgt.getContext('2d');
  const rgh = canvas(FW, FH), rg = rgh.getContext('2d');
  const grd = g.createLinearGradient(0, 0, FW, 0);
  grd.addColorStop(0, '#7b838b'); grd.addColorStop(0.22, '#8f979e'); grd.addColorStop(0.5, '#a9aeb3');
  grd.addColorStop(0.78, '#8f979e'); grd.addColorStop(1, '#7b838b');
  g.fillStyle = grd; g.fillRect(0, 0, FW, FH);
  hg.fillStyle = '#808080'; hg.fillRect(0, 0, FW, FH);
  rg.fillStyle = '#8c8c8c'; rg.fillRect(0, 0, FW, FH);
  // camo blotches on the upper surface
  g.save(); g.filter = 'blur(10px)';
  for (let k = 0; k < 18; k++) {
    const cx = (Math.random() < 0.5 ? Math.random() * 0.2 : 0.8 + Math.random() * 0.2) * FW, cy = (0.12 + Math.random() * 0.8) * FH;
    g.fillStyle = 'rgba(92,99,106,0.55)'; g.beginPath();
    for (let a = 0; a < TAU; a += 0.5) { const r = 60 + Math.random() * 90; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 1.8); }
    g.fill();
  }
  g.restore();
  // radome
  const rgd = g.createLinearGradient(0, 0, 0, FH * 0.1);
  rgd.addColorStop(0, '#5c6168'); rgd.addColorStop(0.85, '#5f646b'); rgd.addColorStop(1, 'rgba(95,100,107,0)');
  g.fillStyle = rgd; g.fillRect(0, 0, FW, FH * 0.1);
  // panel lines
  const pline = (x0, y0, x1, y1) => {
    g.strokeStyle = 'rgba(30,34,38,0.55)'; g.lineWidth = 2; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x0 + 1.5, y0 + 1.5); g.lineTo(x1 + 1.5, y1 + 1.5); g.stroke();
    hg.strokeStyle = '#3a3a3a'; hg.lineWidth = 3; hg.beginPath(); hg.moveTo(x0, y0); hg.lineTo(x1, y1); hg.stroke();
    rg.strokeStyle = '#c0c0c0'; rg.lineWidth = 3; rg.beginPath(); rg.moveTo(x0, y0); rg.lineTo(x1, y1); rg.stroke();
  };
  const frames = [0.085, 0.15, 0.205, 0.33, 0.4, 0.47, 0.53, 0.6, 0.67, 0.74, 0.8, 0.86, 0.92];
  frames.forEach((f) => {
    const y = f * FH; let x = 0;
    while (x < FW) { const len = 120 + Math.random() * 300; if (Math.random() < 0.82) pline(x, y, Math.min(FW, x + len), y); x += len; }
  });
  [0.07, 0.17, 0.28, 0.36, 0.45, 0.55, 0.64, 0.72, 0.83, 0.93].forEach((u) => {
    const x = u * FW; let y = 0.085 * FH;
    while (y < FH * 0.95) { const len = 90 + Math.random() * 260; if (Math.random() < 0.75) pline(x, y, x, Math.min(FH * 0.95, y + len)); y += len; }
  });
  // access panels with fasteners
  for (let k = 0; k < 70; k++) {
    const w = 30 + Math.random() * 80, h = 30 + Math.random() * 110, x = Math.random() * (FW - w), y = FH * (0.1 + Math.random() * 0.82);
    pline(x, y, x + w, y); pline(x + w, y, x + w, y + h); pline(x + w, y + h, x, y + h); pline(x, y + h, x, y);
    g.fillStyle = 'rgba(40,44,48,0.6)'; hg.fillStyle = '#9a9a9a';
    for (let t = 0; t <= 1; t += 1 / Math.max(2, Math.round(w / 14))) { g.fillRect(x + t * w - 1, y + 4, 2, 2); g.fillRect(x + t * w - 1, y + h - 6, 2, 2); hg.fillRect(x + t * w - 1, y + 4, 2, 2); }
    if (Math.random() < 0.35) { g.fillStyle = 'rgba(0,0,0,0.04)'; g.fillRect(x, y, w, h); rg.fillStyle = 'rgba(180,180,180,0.5)'; rg.fillRect(x, y, w, h); }
  }
  // rivet rows on frames
  g.fillStyle = 'rgba(50,54,58,0.45)';
  frames.forEach((f) => { for (let x = 4; x < FW; x += 9) { g.fillRect(x, f * FH + 6, 1.6, 1.6); hg.fillStyle = '#9a9a9a'; hg.fillRect(x, f * FH + 6, 2, 2); } });
  // exhaust soot & weathering streaks
  const sg = g.createLinearGradient(0, FH * 0.84, 0, FH);
  sg.addColorStop(0, 'rgba(40,34,28,0)'); sg.addColorStop(1, 'rgba(40,34,28,0.75)');
  g.fillStyle = sg; g.fillRect(0, FH * 0.84, FW, FH * 0.16);
  for (let k = 0; k < 260; k++) {
    const x = Math.random() * FW, y = FH * (0.1 + Math.random() * 0.8), l = 40 + Math.random() * 200;
    g.fillStyle = 'rgba(30,28,25,' + (0.02 + Math.random() * 0.05) + ')'; g.fillRect(x, y, 2 + Math.random() * 6, l);
    rg.fillStyle = 'rgba(200,200,200,0.15)'; rg.fillRect(x, y, 4, l);
  }
  // gun soot (left side, behind gun port)
  const gx = 0.79 * FW, gy = 0.3 * FH;
  const gg = g.createLinearGradient(0, gy, 0, gy + 260); gg.addColorStop(0, 'rgba(20,18,15,0.7)'); gg.addColorStop(1, 'rgba(20,18,15,0)');
  g.fillStyle = gg; g.fillRect(gx - 14, gy, 28, 260); g.fillStyle = '#111'; g.fillRect(gx - 9, gy - 18, 18, 22);
  // markings (low-visibility)
  const sideText = (u, rot, txt, size, color, v) => {
    g.save(); g.translate(u * FW, v * FH); g.rotate(rot); g.font = 'bold ' + size + 'px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = color; g.fillText(txt, 0, 0); g.restore();
  };
  sideText(0.3, -Math.PI / 2, '07', 120, 'rgba(70,76,82,0.85)', 0.21);
  sideText(0.7, Math.PI / 2, '07', 120, 'rgba(70,76,82,0.85)', 0.21);
  sideText(0.3, -Math.PI / 2, 'STRATOS AIR ARM', 22, 'rgba(66,72,78,0.8)', 0.47);
  sideText(0.7, Math.PI / 2, 'STRATOS AIR ARM', 22, 'rgba(66,72,78,0.8)', 0.47);
  const roundel = (u, v) => {
    g.save(); g.translate(u * FW, v * FH);
    g.strokeStyle = 'rgba(68,74,80,0.9)'; g.lineWidth = 7; g.beginPath(); g.arc(0, 0, 46, 0, TAU); g.stroke();
    g.fillStyle = 'rgba(68,74,80,0.9)'; g.beginPath();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? 15 : 36, a = i / 10 * TAU - Math.PI / 2; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.fill(); g.restore();
  };
  roundel(0.29, 0.61); roundel(0.71, 0.61);
  sideText(0.13, -Math.PI / 2, 'RESCUE ▶', 16, 'rgba(230,180,40,0.9)', 0.24);
  sideText(0.87, Math.PI / 2, 'RESCUE ▶', 16, 'rgba(230,180,40,0.9)', 0.24);
  g.fillStyle = 'rgba(200,40,30,0.85)'; g.beginPath(); g.moveTo(0.2 * FW, 0.235 * FH); g.lineTo(0.2 * FW + 16, 0.235 * FH + 28); g.lineTo(0.2 * FW - 16, 0.235 * FH + 28); g.fill();
  g.beginPath(); g.moveTo(0.8 * FW, 0.235 * FH); g.lineTo(0.8 * FW + 16, 0.235 * FH + 28); g.lineTo(0.8 * FW - 16, 0.235 * FH + 28); g.fill();
  // roughness micro noise
  const rimg = rg.getImageData(0, 0, FW, FH), rd = rimg.data;
  for (let i = 0; i < rd.length; i += 4) { const n = (Math.random() - 0.5) * 18; rd[i] = rd[i + 1] = rd[i + 2] = clamp(rd[i + 1] + n, 60, 230); }
  rg.putImageData(rimg, 0, 0);
  const mk = (c, srgb) => { const t = new THREE.CanvasTexture(c); t.flipY = false; return finishTex(t, srgb); };
  const fus = { map: mk(col, true), rough: mk(rgh, false), normal: mk(heightToNormal(hgt, 1.6, false), false) };

  // ---------- wing / stab: x = span, y = chord (LE at top) ----------
  const WS = 1024;
  const wc = canvas(WS), wg = wc.getContext('2d'), wh = canvas(WS), whg = wh.getContext('2d'), wr = canvas(WS), wrg = wr.getContext('2d');
  wg.fillStyle = '#8a9299'; wg.fillRect(0, 0, WS, WS); whg.fillStyle = '#808080'; whg.fillRect(0, 0, WS, WS); wrg.fillStyle = '#8c8c8c'; wrg.fillRect(0, 0, WS, WS);
  wg.save(); wg.filter = 'blur(12px)';
  for (let k = 0; k < 10; k++) { wg.fillStyle = 'rgba(96,103,110,0.5)'; wg.beginPath(); wg.ellipse(Math.random() * WS, Math.random() * WS, 80 + Math.random() * 120, 60 + Math.random() * 90, Math.random() * 3, 0, TAU); wg.fill(); }
  wg.restore();
  const wl = (x0, y0, x1, y1) => {
    wg.strokeStyle = 'rgba(30,34,38,0.5)'; wg.lineWidth = 2; wg.beginPath(); wg.moveTo(x0, y0); wg.lineTo(x1, y1); wg.stroke();
    whg.strokeStyle = '#3c3c3c'; whg.lineWidth = 3; whg.beginPath(); whg.moveTo(x0, y0); whg.lineTo(x1, y1); whg.stroke();
    wrg.strokeStyle = '#bdbdbd'; wrg.lineWidth = 3; wrg.beginPath(); wrg.moveTo(x0, y0); wrg.lineTo(x1, y1); wrg.stroke();
  };
  for (let k = 1; k < 9; k++) wl(k / 9 * WS, 0, k / 9 * WS, WS);
  for (let k = 1; k < 7; k++) { const y = k / 7 * WS; let x = 0; while (x < WS) { const l = 100 + Math.random() * 260; if (Math.random() < 0.8) wl(x, y, Math.min(WS, x + l), y); x += l; } }
  for (let k = 0; k < 40; k++) { const w = 30 + Math.random() * 70, h = 30 + Math.random() * 70, x = Math.random() * (WS - w), y = Math.random() * (WS - h); wl(x, y, x + w, y); wl(x + w, y, x + w, y + h); wl(x + w, y + h, x, y + h); wl(x, y + h, x, y); }
  wg.fillStyle = 'rgba(40,44,48,0.4)'; for (let y = 6; y < WS; y += 10) for (let k = 1; k < 9; k++) wg.fillRect(k / 9 * WS + 5, y, 1.5, 1.5);
  wg.fillStyle = 'rgba(60,64,68,0.6)'; wg.fillRect(20, 500, 120, 6); wg.fillRect(20, 640, 120, 6);
  wg.save(); wg.translate(80, 570); wg.font = 'bold 20px Arial'; wg.textAlign = 'center'; wg.fillStyle = 'rgba(60,64,68,0.8)'; wg.fillText('NO STEP', 0, 0); wg.restore();
  const le = wg.createLinearGradient(0, 0, 0, 70); le.addColorStop(0, 'rgba(70,74,78,0.8)'); le.addColorStop(1, 'rgba(70,74,78,0)'); wg.fillStyle = le; wg.fillRect(0, 0, WS, 70);
  const wing = { map: finishTex(Object.assign(new THREE.CanvasTexture(wc), { flipY: false }), true),
                 rough: finishTex(Object.assign(new THREE.CanvasTexture(wr), { flipY: false }), false),
                 normal: finishTex(Object.assign(new THREE.CanvasTexture(heightToNormal(wh, 1.4, true)), { flipY: false }), false) };

  // ---------- vertical fin: x = along (z), y = height (top at y=0) ----------
  const fc = canvas(512), fg = fc.getContext('2d');
  fg.fillStyle = '#8a9299'; fg.fillRect(0, 0, 512, 512);
  fg.strokeStyle = 'rgba(30,34,38,0.5)'; fg.lineWidth = 2;
  for (let k = 1; k < 6; k++) { fg.beginPath(); fg.moveTo(0, k * 85); fg.lineTo(512, k * 85); fg.stroke(); }
  for (let k = 1; k < 5; k++) { fg.beginPath(); fg.moveTo(k * 102, 0); fg.lineTo(k * 102, 512); fg.stroke(); }
  fg.fillStyle = 'rgba(64,70,76,0.9)'; fg.font = 'bold 54px Arial'; fg.textAlign = 'center'; fg.fillText('SA', 300, 250); fg.font = 'bold 34px Arial'; fg.fillText('94-0007', 300, 300);
  fg.fillStyle = 'rgba(40,44,48,0.85)'; fg.fillRect(150, 110, 300, 18);
  const fin = { map: finishTex(Object.assign(new THREE.CanvasTexture(fc), { flipY: false }), true) };

  // ---------- missile ----------
  const mc = canvas(256, 64), mg = mc.getContext('2d');
  mg.fillStyle = '#d9dad6'; mg.fillRect(0, 0, 256, 64);
  mg.fillStyle = '#c9a22a'; mg.fillRect(40, 0, 8, 64); mg.fillStyle = '#7a5530'; mg.fillRect(70, 0, 8, 64);
  mg.fillStyle = 'rgba(0,0,0,0.5)'; mg.font = '10px Arial'; mg.fillText('LIVE  MSL', 110, 36);
  const msl = { map: finishTex(new THREE.CanvasTexture(mc), true) };
  return { fus: fus, wing: wing, fin: fin, msl: msl };
}

/* ============================ JET MODEL ============================ */
function loftGeometry(st, seg) {
  const pos = [], uv = [], idx = [];
  const z0 = st[0][0], z1 = st[st.length - 1][0];
  st.forEach((s) => {
    const [z, w, ht, hb, yc, n] = s, ex = 2 / n;
    for (let k = 0; k <= seg; k++) {
      const t = k / seg, a = t * TAU, sa = Math.sin(a), ca = Math.cos(a);
      const x = w * Math.sign(sa) * Math.pow(Math.abs(sa), ex);
      const y = yc + (ca >= 0 ? ht : hb) * Math.sign(ca) * Math.pow(Math.abs(ca), ex);
      pos.push(x, y, z); uv.push(t, (z - z0) / (z1 - z0));
    }
  });
  for (let r = 0; r < st.length - 1; r++) for (let k = 0; k < seg; k++) {
    const a = r * (seg + 1) + k, b = a + seg + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function flatShape(points, depth, bevel) {
  const s = new THREE.Shape(); s.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) s.lineTo(points[i][0], points[i][1]);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4 });
}
function setUV(g, fu, fv) {
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, fu(p.getX(i), p.getY(i), p.getZ(i)), fv(p.getX(i), p.getY(i), p.getZ(i)));
  uv.needsUpdate = true;
}
function mirrorPoints(pts) { return pts.map((p) => [-p[0], p[1]]).reverse(); }

export function buildJet(T) {
  const jet = new THREE.Group();
  const P = {};
  const paint = new THREE.MeshStandardMaterial({ map: T.fus.map, roughnessMap: T.fus.rough, normalMap: T.fus.normal, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.95, metalness: 0.28, envMapIntensity: 1.1 });
  const wingM = new THREE.MeshStandardMaterial({ map: T.wing.map, roughnessMap: T.wing.rough, normalMap: T.wing.normal, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 0.95, metalness: 0.28, envMapIntensity: 1.1 });
  const finM = new THREE.MeshStandardMaterial({ map: T.fin.map, roughness: 0.62, metalness: 0.28 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.4, metalness: 0.9 });
  const titanium = new THREE.MeshStandardMaterial({ color: 0x5b554c, roughness: 0.32, metalness: 0.95 });
  const black = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.9 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92 });
  const strutM = new THREE.MeshStandardMaterial({ color: 0xcfd2d4, roughness: 0.25, metalness: 0.9 });
  const gearBay = new THREE.MeshStandardMaterial({ color: 0xd8d9d4, roughness: 0.6, metalness: 0.2 });
  const glassM = new THREE.MeshStandardMaterial({ color: 0x3a3020, roughness: 0.03, metalness: 1.0, transparent: true, opacity: 0.42, envMapIntensity: 1.6, depthWrite: false });
  const add = (geo, mat, parent, shadow) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow !== false; m.receiveShadow = true; (parent || jet).add(m); return m; };

  // fuselage loft: [z, halfWidth, top, bottom, yCentre, superellipse n]
  const fus = loftGeometry([
    [-8.35, 0.02, 0.02, 0.02, -0.02, 2], [-8.05, 0.11, 0.11, 0.1, -0.02, 2], [-7.5, 0.25, 0.25, 0.24, -0.01, 2],
    [-6.7, 0.41, 0.41, 0.39, 0, 2], [-5.9, 0.53, 0.55, 0.51, 0, 2.2], [-5.1, 0.61, 0.66, 0.6, 0.02, 2.4],
    [-4.2, 0.68, 0.78, 0.68, 0.05, 2.6], [-3.2, 0.75, 0.86, 0.76, 0.08, 2.8], [-2.2, 0.82, 0.88, 0.86, 0.08, 3.0],
    [-1.0, 0.92, 0.86, 0.92, 0.05, 3.2], [0.4, 1.0, 0.82, 0.92, 0.02, 3.4], [1.8, 1.02, 0.78, 0.88, 0, 3.4],
    [3.2, 0.95, 0.72, 0.78, 0, 3.0], [4.6, 0.8, 0.66, 0.68, 0, 2.6], [5.8, 0.64, 0.6, 0.6, 0, 2.2], [6.6, 0.56, 0.56, 0.56, 0, 2.0]
  ], 48);
  add(fus, paint);
  // ventral intake
  const intake = loftGeometry([
    [-2.75, 0.6, 0.3, 0.36, -1.12, 3.6], [-2.4, 0.63, 0.34, 0.38, -1.12, 3.6], [-1.2, 0.63, 0.36, 0.34, -1.08, 3.4],
    [0.4, 0.58, 0.34, 0.27, -1.0, 3.0], [1.8, 0.48, 0.3, 0.18, -0.92, 2.6], [3.0, 0.3, 0.2, 0.08, -0.85, 2.2]
  ], 32);
  setUV(intake, (x) => 0.5 + x * 0.1, (x, y, z) => 0.3 + z * 0.03);
  add(intake, paint);
  const lip = add(new THREE.TorusGeometry(1, 0.045, 8, 32), darkMetal); lip.scale.set(0.6, 0.35, 1); lip.position.set(0, -1.12, -2.74);
  const mouth = add(new THREE.CircleGeometry(1, 32), black, jet, false); mouth.scale.set(0.58, 0.33, 1); mouth.position.set(0, -1.12, -2.62); mouth.rotation.y = Math.PI;
  // radome tip + pitot
  add(new THREE.CylinderGeometry(0.012, 0.02, 0.8, 8).rotateX(Math.PI / 2), strutM).position.set(0, -0.02, -8.7);
  // dorsal details: antennas, AoA probes
  add(new THREE.BoxGeometry(0.03, 0.18, 0.25), darkMetal).position.set(0, 0.95, -1.0);
  add(new THREE.BoxGeometry(0.02, 0.12, 0.2), darkMetal).position.set(0, -0.98, 2.6);
  [-1, 1].forEach((s) => add(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 6).rotateZ(Math.PI / 2), strutM).position.set(s * 0.45, -0.05, -6.2));
  // canopy
  const canopyG = new THREE.Group(); canopyG.position.set(0, 0.64, -2.2); jet.add(canopyG); P.canopy = canopyG;
  const can = add(new THREE.SphereGeometry(1, 40, 20, 0, TAU, 0, Math.PI / 2), glassM, canopyG, false);
  can.scale.set(0.5, 0.56, 1.8); can.position.set(0, -0.02, -1.75); can.renderOrder = 3;
  const bow = add(new THREE.TorusGeometry(1, 0.03, 8, 30, Math.PI), darkMetal, canopyG); bow.scale.set(0.5, 0.52, 1); bow.position.set(0, 0.0, -0.55);
  const sill = add(new THREE.TorusGeometry(1, 0.025, 6, 48), darkMetal); sill.scale.set(0.5, 1.8, 1); sill.rotation.x = Math.PI / 2; sill.position.set(0, 0.64, -3.95);
  // cockpit interior + pilot
  const cockpit = new THREE.Group(); jet.add(cockpit);
  const panelM = new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 0.85, metalness: 0.1 });
  const shroud = add(new THREE.CylinderGeometry(0.44, 0.44, 0.5, 20, 1, false, -Math.PI / 2, Math.PI), panelM, cockpit);
  shroud.rotation.x = Math.PI / 2; shroud.scale.set(1, 1, 0.42); shroud.position.set(0, 0.58, -4.95);
  add(new THREE.BoxGeometry(0.8, 0.3, 0.3), panelM, cockpit).position.set(0, 0.45, -4.8);
  const mfdC = canvas(256, 256), mg = mfdC.getContext('2d');
  mg.fillStyle = '#031208'; mg.fillRect(0, 0, 256, 256); mg.strokeStyle = '#3dff7a'; mg.lineWidth = 2;
  for (let r = 30; r < 128; r += 30) { mg.beginPath(); mg.arc(128, 200, r, Math.PI, TAU); mg.stroke(); }
  mg.beginPath(); mg.moveTo(128, 200); mg.lineTo(128, 40); mg.stroke(); mg.font = '18px monospace'; mg.fillStyle = '#3dff7a'; mg.fillText('RDR  40', 14, 26); mg.fillText('TWS', 200, 26);
  const mfdM = new THREE.MeshBasicMaterial({ map: finishTex(new THREE.CanvasTexture(mfdC), true) });
  [-0.2, 0.2].forEach((x) => { const s = add(new THREE.PlaneGeometry(0.2, 0.2), mfdM, cockpit, false); s.position.set(x, 0.62, -4.735); s.rotation.x = -0.35; });
  const hudGlass = add(new THREE.PlaneGeometry(0.2, 0.2), new THREE.MeshStandardMaterial({ color: 0x9fffc0, transparent: true, opacity: 0.12, roughness: 0, metalness: 1 }), cockpit, false);
  hudGlass.position.set(0, 0.9, -4.75); hudGlass.rotation.x = -0.4;
  add(new THREE.BoxGeometry(0.62, 0.9, 0.5), new THREE.MeshStandardMaterial({ color: 0x2b2f26, roughness: 0.85 }), cockpit).position.set(0, 0.55, -3.2);
  const pilot = new THREE.Group(); jet.add(pilot);
  add(new THREE.BoxGeometry(0.46, 0.5, 0.32), new THREE.MeshStandardMaterial({ color: 0x4b5233, roughness: 0.9 }), pilot).position.set(0, 0.55, -3.65);
  add(new THREE.SphereGeometry(0.15, 16, 12), new THREE.MeshStandardMaterial({ color: 0xd8dad6, roughness: 0.35, metalness: 0.1 }), pilot).position.set(0, 0.97, -3.7);
  const visor = add(new THREE.SphereGeometry(0.152, 16, 12, -0.9, 1.8, 0.9, 0.9), new THREE.MeshStandardMaterial({ color: 0x1a1408, roughness: 0.05, metalness: 1 }), pilot);
  visor.position.set(0, 0.97, -3.7); visor.rotation.y = Math.PI;
  P.pilot = pilot; P.cockpit = cockpit;

  // wings (with LERX), flaperons
  const wingPts = [[0.62, -4.4], [1.05, -1.5], [4.9, 2.35], [4.9, 3.2], [3.45, 3.2], [3.45, 2.66], [1.0, 2.66], [0.62, 2.66]];
  const wingG = (sign) => {
    const g = flatShape(sign > 0 ? wingPts : mirrorPoints(wingPts), 0.1, 0.04);
    g.translate(0, 0, -0.05); g.rotateX(Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const ax = Math.abs(p.getX(i)); p.setY(i, p.getY(i) * lerp(1.0, 0.45, clamp((ax - 1) / 4, 0, 1))); }
    g.computeVertexNormals();
    setUV(g, (x) => (Math.abs(x) - 0.5) / 4.6, (x, y, z) => (z + 4.5) / 8);
    return g;
  };
  P.flaperons = []; P.stabs = [];
  [-1, 1].forEach((sign) => {
    const w = add(wingG(sign), wingM); w.position.y = -0.12;
    const hinge = new THREE.Group(); hinge.position.set(sign * 2.22, -0.12, 2.68); jet.add(hinge);
    const fg = flatShape(sign > 0 ? [[-1.2, 0], [1.2, 0], [1.2, 0.56], [-1.2, 0.56]] : mirrorPoints([[-1.2, 0], [1.2, 0], [1.2, 0.56], [-1.2, 0.56]]), 0.05, 0.02);
    fg.translate(0, 0, -0.025); fg.rotateX(Math.PI / 2);
    setUV(fg, (x) => (Math.abs(x + sign * 2.22) - 0.5) / 4.6, (x, y, z) => (z + 2.68 + 4.5) / 8);
    add(fg, wingM, hinge);
    hinge.userData.sign = sign; P.flaperons.push(hinge);
    // horizontal stabilator (all-moving)
    const piv = new THREE.Group(); piv.position.set(sign * 1.0, -0.06, 5.6); jet.add(piv);
    const sp = [[0, -1.0], [2.35, 0.75], [2.35, 1.35], [0, 1.45]].map((p) => [p[0], p[1]]);
    const sg = flatShape(sign > 0 ? sp : mirrorPoints(sp), 0.07, 0.03);
    sg.translate(0, 0, -0.035); sg.rotateX(Math.PI / 2);
    setUV(sg, (x) => Math.abs(x) / 3.0 + 0.05, (x, y, z) => (z + 1) / 2.8);
    add(sg, wingM, piv);
    piv.userData.sign = sign; P.stabs.push(piv);
    // ventral fin
    const vf = flatShape([[0, 0], [0.9, 0], [1.1, -0.55], [0.4, -0.55]], 0.04, 0.015);
    vf.rotateY(-Math.PI / 2); vf.translate(sign * 0.45, -0.55, 4.3);
    const vm = add(vf, paint); vm.rotation.z = sign * 0.35;
    // wingtip missile rail + missile
    add(new THREE.BoxGeometry(0.1, 0.12, 1.9), darkMetal).position.set(sign * 4.97, -0.1, 2.5);
    jet.add(buildMissile(T, 2.9, 0.064, sign * 4.97, -0.24, 2.1, darkMetal));
    // underwing pylons + missiles + tanks
    add(new THREE.BoxGeometry(0.08, 0.32, 1.4), paint).position.set(sign * 3.25, -0.3, 1.5);
    jet.add(buildMissile(T, 3.6, 0.09, sign * 3.25, -0.6, 1.2, darkMetal));
    add(new THREE.BoxGeometry(0.08, 0.3, 1.6), paint).position.set(sign * 2.05, -0.28, 0.3);
    const tank = add(new THREE.SphereGeometry(1, 24, 12), new THREE.MeshStandardMaterial({ color: 0x8f969c, roughness: 0.5, metalness: 0.35 }));
    tank.scale.set(0.34, 0.34, 2.1); tank.position.set(sign * 2.05, -0.78, 0.4);
    // nav lights
    const nl = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: sign < 0 ? 0xff2a1a : 0x2aff5a }));
    nl.position.set(sign * 4.92, -0.05, 2.3); jet.add(nl);
    // gun port
    if (sign < 0) add(new THREE.CylinderGeometry(0.05, 0.05, 0.2, 8).rotateX(Math.PI / 2), black).position.set(-0.86, 0.45, -3.4);
  });
  // vertical fin + rudder
  const finPts = [[2.6, 0.55], [4.85, 3.35], [5.55, 3.35], [5.35, 1.15], [5.9, 1.15], [6.0, 0.55]];
  const fing = flatShape(finPts, 0.1, 0.035);
  fing.translate(0, 0, -0.05); fing.rotateY(-Math.PI / 2);
  setUV(fing, (x, y, z) => (z - 2.4) / 3.8, (x, y) => 1 - (y - 0.4) / 3.2);
  add(fing, finM);
  const rud = new THREE.Group(); rud.position.set(0, 0, 5.38); jet.add(rud);
  const rg2 = flatShape([[0, 1.15], [0.1, 3.3], [0.55, 3.3], [0.62, 1.15]], 0.06, 0.02);
  rg2.translate(0, 0, -0.03); rg2.rotateY(-Math.PI / 2);
  setUV(rg2, (x, y, z) => (z + 5.38 - 2.4) / 3.8, (x, y) => 1 - (y - 0.4) / 3.2);
  add(rg2, finM, rud);
  P.rudder = rud;
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  strobe.position.set(0, 3.38, 5.2); jet.add(strobe); P.strobe = strobe;
  // speed brakes
  P.speedbrakes = [];
  [-1, 1].forEach((s) => {
    const h = new THREE.Group(); h.position.set(s * 0.62, 0, 6.35); jet.add(h);
    add(new THREE.BoxGeometry(0.05, 0.9, 0.9), paint, h).position.set(0, 0, -0.45);
    h.userData.sign = s; P.speedbrakes.push(h);
  });
  // engine nozzle
  const noz = add(new THREE.CylinderGeometry(0.5, 0.57, 1.25, 32, 1, true).rotateX(Math.PI / 2), titanium); noz.position.set(0, 0, 7.18);
  noz.material.side = THREE.DoubleSide;
  for (let k = 0; k < 16; k++) {
    const a = k / 16 * TAU, pet = add(new THREE.BoxGeometry(0.17, 0.025, 0.55), titanium);
    pet.position.set(Math.cos(a) * 0.49, Math.sin(a) * 0.49, 7.95); pet.rotation.z = a + Math.PI / 2; pet.rotation.order = 'ZXY'; pet.rotateX(0.12);
  }
  const turb = add(new THREE.CircleGeometry(0.46, 32), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6, metalness: 0.8 }), jet, false);
  turb.position.set(0, 0, 7.2); turb.rotation.y = Math.PI;
  const holderM = new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0 });
  const holder = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.4, 32), holderM); holder.position.set(0, 0, 7.25); holder.rotation.y = Math.PI; jet.add(holder);
  P.holder = holder;

  // landing gear
  P.gear = [];
  const wheel = (r, w) => {
    const g = new THREE.Group();
    add(new THREE.CylinderGeometry(r, r, w, 28).rotateZ(Math.PI / 2), rubber, g);
    add(new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.02, 20).rotateZ(Math.PI / 2), strutM, g);
    add(new THREE.CylinderGeometry(r * 0.22, r * 0.22, w + 0.05, 10).rotateZ(Math.PI / 2), darkMetal, g);
    return g;
  };
  // nose gear
  const ng = new THREE.Group(); ng.position.set(0, -0.62, -5.0); jet.add(ng);
  const nst = add(new THREE.CylinderGeometry(0.055, 0.07, 1.2, 10), strutM, ng); nst.position.y = -0.6;
  add(new THREE.CylinderGeometry(0.08, 0.08, 0.3, 10), darkMetal, ng).position.y = -0.95;
  const nsteer = new THREE.Group(); nsteer.position.y = -1.18; ng.add(nsteer);
  const nw = wheel(0.3, 0.17); nsteer.add(nw);
  add(new THREE.BoxGeometry(0.5, 0.03, 0.9), gearBay, ng).position.set(0, -0.02, 0.1);
  P.gear.push({ grp: ng, axis: 'x', up: -1.75, wheels: [nw], r: 0.3, steer: nsteer });
  // mains
  [-1, 1].forEach((s) => {
    const mg2 = new THREE.Group(); mg2.position.set(s * 0.98, -0.72, 0.95); jet.add(mg2);
    const st = add(new THREE.CylinderGeometry(0.07, 0.09, 1.0, 10), strutM, mg2); st.position.set(s * 0.06, -0.5, 0); st.rotation.z = -s * 0.12;
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), darkMetal, mg2).position.set(s * 0.02, -0.45, -0.25);
    const mw = wheel(0.38, 0.24); mw.position.set(s * 0.2, -1.0, 0); mg2.add(mw);
    const door = add(new THREE.BoxGeometry(0.03, 0.75, 1.1), paint, mg2); door.position.set(s * 0.42, -0.35, 0);
    P.gear.push({ grp: mg2, axis: 'z', up: s * 1.65, wheels: [mw], r: 0.38 });
  });

  // afterburner flame
  const flameMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uAB: { value: 0 }, uThr: { value: 0 } },
    vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv; varying vec3 vP;
void main(){ vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
#include <logdepthbuf_vertex>
}`,
    fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uTime, uAB, uThr; varying vec2 vUv; varying vec3 vP;
void main(){
#include <logdepthbuf_fragment>
  float t = vUv.y;
  float diamonds = 0.55 + 0.45 * pow(abs(sin(t * 18.0 - uTime * 2.0)), 6.0) * (1.0 - t);
  float flick = 0.85 + 0.15 * sin(uTime * 63.0 + vUv.x * 40.0) * sin(uTime * 41.0);
  float a = pow(1.0 - t, 1.6) * flick;
  vec3 core = mix(vec3(1.0, 0.82, 0.55), vec3(1.0, 0.62, 0.3), smoothstep(0.0, 0.2, t));
  vec3 outer = mix(vec3(1.0, 0.45, 0.12), vec3(0.7, 0.18, 0.04), t);
  vec3 col = mix(core, outer, smoothstep(0.15, 0.7, t)) * diamonds;
  float k = uAB;
  float rim = 0.35 + 0.65 * abs(sin(vUv.x * 3.14159 * 6.0 + uTime * 9.0)) ;
  gl_FragColor = vec4(col * a * k * 0.7 * mix(1.0, rim, 0.35), a * k * 0.55);
}`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
  });
  const fgeo = new THREE.ConeGeometry(0.44, 1, 32, 1, true); fgeo.translate(0, -0.5, 0); fgeo.rotateX(-Math.PI / 2);
  const flame = new THREE.Mesh(fgeo, flameMat); flame.position.set(0, 0, 7.3); jet.add(flame);
  const fgeo2 = new THREE.ConeGeometry(0.28, 1, 24, 1, true); fgeo2.translate(0, -0.5, 0); fgeo2.rotateX(-Math.PI / 2);
  const flame2 = new THREE.Mesh(fgeo2, flameMat); flame2.position.set(0, 0, 7.3); jet.add(flame2);
  P.flames = [flame, flame2]; P.flameMat = flameMat;

  // vapor cone (transonic)
  const vc = canvas(64, 256), vg = vc.getContext('2d'); const vgr = vg.createLinearGradient(0, 0, 0, 256);
  vgr.addColorStop(0, 'rgba(255,255,255,0)'); vgr.addColorStop(0.2, 'rgba(255,255,255,0.9)'); vgr.addColorStop(1, 'rgba(255,255,255,0)');
  vg.fillStyle = vgr; vg.fillRect(0, 0, 64, 256);
  const vapor = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 2.6, 4, 40, 1, true).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ alphaMap: finishTex(new THREE.CanvasTexture(vc), false, false), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  vapor.position.set(0, 0, -0.5); jet.add(vapor); P.vapor = vapor;

  // tailhook (hinged under the tail)
  const hook = new THREE.Group(); hook.position.set(0, -0.58, 5.7); jet.add(hook);
  const rod = add(new THREE.CylinderGeometry(0.05, 0.06, 2.2, 8).rotateX(Math.PI / 2), darkMetal, hook); rod.position.z = 1.1;
  const hk = add(new THREE.BoxGeometry(0.22, 0.12, 0.18), strutM, hook); hk.position.set(0, -0.06, 2.2);
  const stripe = add(new THREE.BoxGeometry(0.11, 0.11, 0.5), new THREE.MeshStandardMaterial({ color: 0xffd23a, roughness: 0.5 }), hook); stripe.position.set(0, 0, 1.6);
  P.hook = hook;
  // gun muzzle + wingtip smoke ports + landing lamp
  P.gun = new THREE.Object3D(); P.gun.position.set(-0.88, 0.45, -3.6); jet.add(P.gun);
  P.tips = [new THREE.Object3D(), new THREE.Object3D()]; P.tips[0].position.set(-4.97, -0.24, 3.4); P.tips[1].position.set(4.97, -0.24, 3.4); P.tips.forEach((t) => jet.add(t));
  const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.08, 12), new THREE.MeshBasicMaterial({ color: 0x222222 })); lamp.position.set(0.1, -0.9, -0.12); lamp.rotation.y = Math.PI; P.gear[0].grp.add(lamp); P.lamp = lamp;
  jet.traverse((o) => { if (o.isMesh && o.material !== glassM && o.material.type !== 'ShaderMaterial' && !(o.material.isMeshBasicMaterial)) o.castShadow = true; });
  // draw-call reduction: bake every static part into one mesh per material
  const animated = new Set([...P.flaperons, ...P.stabs, P.rudder, ...P.speedbrakes, ...P.gear.map((g) => g.grp), P.hook, P.canopy, P.pilot, P.cockpit]);
  jet.children.forEach((c) => { if (!c.isMesh && !animated.has(c) && c.children.length) mergeDirectChildren(c, new Set()); });
  [P.pilot, P.cockpit, P.rudder, P.hook, P.canopy, ...P.flaperons, ...P.stabs, ...P.speedbrakes].forEach((g) => mergeDirectChildren(g, new Set()));
  mergeDirectChildren(jet, new Set([P.strobe, P.vapor, P.holder, ...P.flames]));
  litTree(jet);
  return { group: jet, P: P };
}
function buildMissile(T, len, r, x, y, z, finMat) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ map: T.msl.map, roughness: 0.45, metalness: 0.2 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 16).rotateX(Math.PI / 2), mat); g.add(body);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(r, r * 4, 16).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x9a8f70, roughness: 0.3, metalness: 0.5 }));
  nose.position.z = -len / 2 - r * 2; g.add(nose);
  for (let k = 0; k < 4; k++) {
    const a = k / 4 * TAU + Math.PI / 4;
    [[-len / 2 + 0.35, 0.22], [len / 2 - 0.2, 0.3]].forEach((f) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.012, f[1], f[1] * 1.3), finMat);
      fin.position.set(Math.cos(a) * (r + f[1] / 2), Math.sin(a) * (r + f[1] / 2), f[0]); fin.rotation.z = a - Math.PI / 2; g.add(fin);
    });
  }
  g.position.set(x, y, z);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

