// Airfields, highway + roads with traffic, towns and forests.
import * as THREE from 'three';
import { scene, lit, MAX_ANISO } from '../gfx.js';
import { T, terrainH, forestAt, featureAt } from './terrain.js';
import { BASE, STRIP, HIGHWAY_X } from './layout.js';
import { canvas, clamp, lerp, ihash, TAU, smoothstep } from '../util.js';

export const obstacles = [];           // axis-aligned boxes {min,max} (world)
export const runways = [];             // {name, x, z, h, len, width, heading(rad, 0 = north/-z)}
export const nightMats = [];           // materials whose emissive follows night
const surfaces = [];                   // paved rectangles for ground physics {x0,x1,z0,z1}
export function pavedAt(x, z) { for (const s of surfaces) if (x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1) return true; return false; }

function tiled(tex, rx, ry) { if (!tex) return null; const t = tex.clone(); t.repeat.set(rx, ry); t.needsUpdate = true; return t; }
function asphaltMat(rx, ry, markTex, tint) {
  const t = T.tex;
  const m = new THREE.MeshStandardMaterial({
    map: tiled(t.asphalt_diff, rx, ry), normalMap: tiled(t.asphalt_nor, rx, ry), roughnessMap: tiled(t.asphalt_rough, rx, ry),
    color: tint || 0xb5b5b5, roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  });
  if (markTex) {
    m.onBeforeCompile = function markPatch(sh) {
      sh.uniforms.tMark = { value: markTex };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRawUv;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvRawUv = uv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tMark; varying vec2 vRawUv;')
        .replace('#include <map_fragment>', '#include <map_fragment>\n{ vec4 mk = texture2D(tMark, vRawUv); diffuseColor.rgb = mix(diffuseColor.rgb, mk.rgb, mk.a); }');
    };
  }
  return lit(m);
}

// ---------- runway markings (transparent canvas overlay, u across, v along; v=0 at north end) ----------
function runwayMarks(len, width, numN, numS, opts) {
  const W = 256, H = 4096, c = canvas(W, H), g = c.getContext('2d');
  const px = (m) => m / len * H, ax = W / width;
  const paint = 'rgba(236,236,230,0.95)';
  if (opts.rubber) {
    const rub = (y0, y1) => { for (let i = 0; i < 1100; i++) { const y = y0 + Math.random() * (y1 - y0), x = W / 2 + (Math.random() - 0.5) * width * 0.45 * ax * (0.4 + Math.random());
      g.fillStyle = 'rgba(10,10,10,' + (0.05 + Math.random() * 0.1) + ')'; g.fillRect(x, y, 2 + Math.random() * 3, px(4 + Math.random() * 20)); } };
    rub(px(len * 0.08), px(len * 0.3)); rub(H - px(len * 0.3), H - px(len * 0.08));
  }
  g.fillStyle = paint;
  if (opts.edges) { g.fillRect(ax * 1.0, 0, ax * 0.9, H); g.fillRect(W - ax * 1.9, 0, ax * 0.9, H); }
  const bars = Math.max(4, Math.floor(width / 6));
  const piano = (y0, dir) => { for (let k = 0; k < bars; k++) { const x1 = ax * (3 + k * 2.4), x2 = W - ax * (3 + k * 2.4) - ax * 1.8; g.fillRect(x1, y0, ax * 1.8, dir * px(30)); g.fillRect(x2, y0, ax * 1.8, dir * px(30)); } };
  piano(px(6), 1); piano(H - px(6), -1);
  g.save(); g.font = 'bold ' + Math.round(px(18)) + 'px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const sx = ax * 9 / px(18) * 1.1;
  g.save(); g.translate(W / 2, H - px(60)); g.scale(sx, 1); g.fillText(numS, 0, 0); g.restore();
  g.save(); g.translate(W / 2, px(60)); g.rotate(Math.PI); g.scale(sx, 1); g.fillText(numN, 0, 0); g.restore();
  g.restore();
  for (let y = px(100); y < H - px(100); y += px(50)) g.fillRect(W / 2 - ax * 0.45, y, ax * 0.9, px(30));
  if (len > 2000) {
    const aim = (y, dir) => { g.fillRect(ax * 13, y, ax * 4, dir * px(45)); g.fillRect(W - ax * 17, y, ax * 4, dir * px(45)); };
    aim(px(400), 1); aim(H - px(400), -1);
    const tdz = (y, dir) => { for (let k = 0; k < 3; k++) for (let b = 0; b < 3 - k; b++) { g.fillRect(ax * (10 + b * 2), y + dir * px(150 * (k + 1)), ax * 1.2, dir * px(22)); g.fillRect(W - ax * (11.2 + b * 2), y + dir * px(150 * (k + 1)), ax * 1.2, dir * px(22)); } };
    tdz(0, 1); tdz(H, -1);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = MAX_ANISO; return t;
}

const lightPts = [];   // [x, y, z, colorHex]
function edgeLights(x, z, h, len, width, approach) {
  for (let s = -len / 2; s <= len / 2; s += 60) { lightPts.push([x - width / 2 - 1.5, h, z + s, 0xfff3d6]); lightPts.push([x + width / 2 + 1.5, h, z + s, 0xfff3d6]); }
  for (let o = -width / 2; o <= width / 2; o += 3) { lightPts.push([x + o, h, z + len / 2 + 1.5, 0x5dff6a]); lightPts.push([x + o, h, z - len / 2 - 1.5, 0xff3a2a]); }
  for (let k = 0; k < 4; k++) lightPts.push([x - width / 2 - 15 - k * 9, h, z + len / 2 - 330, k < 2 ? 0xffffff : 0xff3a2a]);   // PAPI
  if (approach) for (let k = 1; k <= 30; k++) for (let o = -12; o <= 12; o += 3) if (k % 3 === 0 || Math.abs(o) < 2) lightPts.push([x + o, null, z + len / 2 + k * 30, 0xfff3d6]);
}
export function buildRunway(def) {
  const { x, z, h, len, width } = def;
  const g = new THREE.PlaneGeometry(width, len); g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv, p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / width + 0.5, (p.getZ(i) + len / 2) / len);
  const m = new THREE.Mesh(g, asphaltMat(width / 12, len / 12, runwayMarks(len, width, def.numN || '18', def.numS || '36', { rubber: true, edges: true })));
  m.position.set(x, h + 0.05, z); m.receiveShadow = true; scene.add(m);
  surfaces.push({ x0: x - width / 2 - 3, x1: x + width / 2 + 3, z0: z - len / 2 - 20, z1: z + len / 2 + 20 });
  runways.push({ name: def.name, x, z, h, len, width, heading: 0 });
  edgeLights(x, z, h, len, width, def.approach);
  return m;
}
function concreteSlab(w, l, x, z, h, tint) {
  const t = T.tex, g = new THREE.PlaneGeometry(w, l); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, lit(new THREE.MeshStandardMaterial({ map: tiled(t.concrete_diff, w / 8, l / 8), normalMap: tiled(t.concrete_nor, w / 8, l / 8), color: tint || 0xd0d0cc, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })));
  m.position.set(x, h + 0.03, z); m.receiveShadow = true; scene.add(m);
  surfaces.push({ x0: x - w / 2, x1: x + w / 2, z0: z - l / 2, z1: z + l / 2 });
  return m;
}
function box(w, hgt, d, x, z, baseY, mat, solid = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), mat);
  m.position.set(x, baseY + hgt / 2, z); m.castShadow = m.receiveShadow = true; scene.add(m);
  if (solid) obstacles.push({ min: new THREE.Vector3(x - w / 2, baseY, z - d / 2), max: new THREE.Vector3(x + w / 2, baseY + hgt, z + d / 2) });
  return m;
}
function windowsTex(w, h, rows, cols, lit_) {
  const c = canvas(512, 256), g = c.getContext('2d');
  if (!lit_) { g.fillStyle = '#b9b6ad'; g.fillRect(0, 0, 512, 256); }
  else { g.fillStyle = '#000'; g.fillRect(0, 0, 512, 256); }
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
    const x = 18 + k * (476 / cols), y = 30 + r * (200 / rows), ww = 476 / cols - 14, hh = 200 / rows - 22;
    if (lit_) { if (Math.random() < 0.55) { g.fillStyle = Math.random() < 0.7 ? '#ffd9a0' : '#cfe6ff'; g.fillRect(x, y, ww, hh); } }
    else { g.fillStyle = '#1b2530'; g.fillRect(x, y, ww, hh); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x, y, ww, 3); }
  }
  const t = new THREE.CanvasTexture(c); if (!lit_) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

// ---------- main airbase ----------
export function buildAirbase() {
  const H = BASE.h, t = T.tex;
  buildRunway({ name: 'RWY 36 · ' + BASE.name, x: 0, z: 0, h: H, len: BASE.len, width: BASE.width, approach: true });
  concreteSlab(BASE.width + 16, BASE.len + 60, 0, 0, H - 0.02, 0x8f8f8a);
  concreteSlab(23, 3000, 190, 0, H, 0xa5a5a0);
  [-1450, 0, 1450].forEach((z) => concreteSlab(170, 23, 105, z, H, 0xa5a5a0));
  concreteSlab(320, 560, 360, 0, H, 0xd6d6d0);
  const concrete = lit(new THREE.MeshStandardMaterial({ map: tiled(t.concrete_diff, 4, 2), normalMap: tiled(t.concrete_nor, 4, 2), color: 0xc8c6be, roughness: 0.9 }));
  const metalM = lit(new THREE.MeshStandardMaterial({ map: tiled(t.metal_diff, 6, 3), normalMap: tiled(t.metal_nor, 6, 3), roughnessMap: tiled(t.metal_rough, 6, 3), color: 0x9a9ea4, metalness: 0.8, roughness: 1 }));
  const dark = lit(new THREE.MeshStandardMaterial({ color: 0x0d0f12, roughness: 0.8 }));
  const glass = lit(new THREE.MeshStandardMaterial({ color: 0x0c1824, roughness: 0.05, metalness: 0.9, emissive: 0x2a3a40, emissiveIntensity: 0 }));
  nightMats.push({ m: glass, i: 0.6 });
  const white = lit(new THREE.MeshStandardMaterial({ color: 0xd8d8d2, roughness: 0.6, metalness: 0.2 }));
  // hardened aircraft shelters
  for (let k = 0; k < 6; k++) {
    const z = -230 + k * 92, x = 560;
    const g = new THREE.CylinderGeometry(13, 13, 34, 28, 1, false, 0, Math.PI); g.rotateZ(Math.PI / 2); g.rotateY(Math.PI / 2);
    const hs = new THREE.Mesh(g, concrete); hs.position.set(x, H, z); hs.rotation.y = Math.PI / 2; hs.castShadow = hs.receiveShadow = true; scene.add(hs);
    const door = new THREE.Mesh(new THREE.CircleGeometry(11.8, 24, 0, Math.PI), dark); door.position.set(x - 16.9, H, z); door.rotation.y = -Math.PI / 2; scene.add(door);
    obstacles.push({ min: new THREE.Vector3(x - 17, H, z - 13), max: new THREE.Vector3(x + 17, H + 13, z + 13) });
  }
  // control tower
  box(9, 26, 9, 470, 360, H, concrete);
  box(13, 5, 13, 470, 360, H + 26, glass);
  box(14, 0.8, 14, 470, 360, H + 31, white);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3.2, 24, 14), white); dome.position.set(470, H + 35, 360); dome.castShadow = true; scene.add(dome);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3020 })); beacon.position.set(470, H + 38.5, 360); scene.add(beacon);
  // ops buildings
  const winA = windowsTex(0, 0, 2, 8, false), winL = windowsTex(0, 0, 2, 8, true);
  [[640, -420, 60, 9, 24], [650, 420, 46, 12, 30], [720, 120, 30, 7, 60], [470, 470, 40, 8, 18]].forEach((b) => {
    const m = lit(new THREE.MeshStandardMaterial({ map: winA.clone(), emissiveMap: winL.clone(), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.7 }));
    m.map.repeat.set(b[2] / 30, 1); m.emissiveMap.repeat.set(b[2] / 30, 1); m.map.needsUpdate = m.emissiveMap.needsUpdate = true;
    nightMats.push({ m, i: 1.4 });
    box(b[2], b[3], b[4], b[0], b[1], H, m);
  });
  // hangar with curved metal roof
  box(70, 14, 50, 380, -470, H, concrete);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(36, 36, 50, 40, 1, false, -0.7, 1.4), metalM);
  roof.rotation.x = Math.PI / 2; roof.position.set(380, H + 14 - 36 * Math.cos(0.7) + 0.5, -470); roof.castShadow = true; scene.add(roof);
  for (let k = 0; k < 3; k++) {
    const tk = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 10, 32), white); tk.position.set(760 + k * 18, H + 5, -260); tk.castShadow = tk.receiveShadow = true; scene.add(tk);
    obstacles.push({ min: new THREE.Vector3(753 + k * 18, H, -267), max: new THREE.Vector3(767 + k * 18, H + 10, -253) });
  }
  return { windsock: makeWindsock(-60, 1150, H) };
}
export function makeWindsock(x, z, h) {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 6, 8), lit(new THREE.MeshStandardMaterial({ color: 0xdddddd })));
  pole.position.set(x, h + 3, z); pole.castShadow = true; scene.add(pole);
  const sc = canvas(64, 16), sg = sc.getContext('2d'); for (let i = 0; i < 5; i++) { sg.fillStyle = i % 2 ? '#f2f2f2' : '#ff5a1a'; sg.fillRect(i * 13, 0, 13, 16); }
  const tex = new THREE.CanvasTexture(sc); tex.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.CylinderGeometry(0.45, 0.2, 3.5, 12, 1, true); g.translate(0, -1.75, 0); g.rotateZ(Math.PI / 2);
  const sock = new THREE.Mesh(g, lit(new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.8 })));
  const piv = new THREE.Group(); piv.position.set(x, h + 5.8, z); piv.add(sock); scene.add(piv);
  return piv;
}

// ---------- large regional airport (runway 36, parallel taxiway, terminal, tower, hangars) ----------
export function buildAirport(ap, jetTemplate) {
  const H = ap.h, t = T.tex, x0 = ap.x, z0 = ap.z, L = ap.len, Wd = ap.width;
  buildRunway({ name: 'RWY 36 · ' + ap.name, x: x0, z: z0, h: H, len: L, width: Wd, approach: true });
  concreteSlab(Wd + 18, L + 60, x0, z0, H - 0.02, 0x8f8f8a);
  const tx = x0 + Wd / 2 + 160;
  concreteSlab(25, L - 200, tx, z0, H, 0xa5a5a0);
  [-(L / 2 - 150), -L / 6, L / 6, L / 2 - 150].forEach((dz) => concreteSlab(tx - x0 - Wd / 2, 25, (x0 + Wd / 2 + tx) / 2, z0 + dz, H, 0xa5a5a0));
  const apronX = tx + 210;
  concreteSlab(360, Math.min(900, L * 0.4), apronX, z0, H, 0xd2d2cc);
  const concrete = lit(new THREE.MeshStandardMaterial({ map: tiled(t.concrete_diff, 4, 2), normalMap: tiled(t.concrete_nor, 4, 2), color: 0xc8c6be, roughness: 0.9 }));
  const metalM = lit(new THREE.MeshStandardMaterial({ map: tiled(t.metal_diff, 6, 3), normalMap: tiled(t.metal_nor, 6, 3), roughnessMap: tiled(t.metal_rough, 6, 3), color: 0xa4a8ae, metalness: 0.8, roughness: 1 }));
  const glass = lit(new THREE.MeshStandardMaterial({ color: 0x0c1824, roughness: 0.05, metalness: 0.9, emissive: 0x2a3a40, emissiveIntensity: 0 }));
  nightMats.push({ m: glass, i: 0.6 });
  // terminal: long glass-fronted building with window bands
  const tw = windowsTex(0, 0, 3, 10, false), twl = windowsTex(0, 0, 3, 10, true);
  const termM = lit(new THREE.MeshStandardMaterial({ map: tw, emissiveMap: twl, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.6 }));
  termM.map.repeat.set(8, 1); termM.emissiveMap.repeat.set(8, 1); nightMats.push({ m: termM, i: 1.5 });
  const termX = apronX + 230;
  box(60, 18, Math.min(700, L * 0.3), termX, z0, H, termM);
  box(64, 1.5, Math.min(704, L * 0.3) + 4, termX, z0, H + 18, metalM, false);
  // control tower
  box(10, 34, 10, termX + 20, z0 - Math.min(700, L * 0.3) / 2 - 60, H, concrete);
  box(15, 6, 15, termX + 20, z0 - Math.min(700, L * 0.3) / 2 - 60, H + 34, glass);
  // hangars
  [1, -1].forEach((s) => {
    const hz = z0 + s * (Math.min(900, L * 0.4) / 2 + 160);
    box(80, 16, 60, apronX + 40, hz, H, concrete);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(42, 42, 60, 40, 1, false, -0.7, 1.4), metalM);
    roof.rotation.x = Math.PI / 2; roof.rotation.z = Math.PI / 2; roof.position.set(apronX + 40, H + 16 - 42 * Math.cos(0.7) + 0.5, hz); roof.castShadow = true; scene.add(roof);
  });
  // parked aircraft on the apron
  if (jetTemplate) for (let k = 0; k < 5; k++) {
    const c = jetTemplate.clone(); const pz = z0 - 220 + k * 110;
    c.position.set(apronX - 110, H + 2.15, pz); c.rotation.y = -Math.PI / 2; scene.add(c);
    obstacles.push({ min: new THREE.Vector3(apronX - 118, H, pz - 6), max: new THREE.Vector3(apronX - 102, H + 5, pz + 6) });
  }
  return { windsock: makeWindsock(x0 - Wd / 2 - 40, z0 + L / 2 - 250, H) };
}

// ---------- mountain airstrip ----------
export function buildMountainStrip(site) {
  if (!site) return;
  buildRunway({ name: 'RWY 36 · ' + site.name, x: site.x, z: site.z, h: site.h, len: site.len, width: site.width, numN: '18', numS: '36', approach: false });
  concreteSlab(80, 120, site.x + 70, site.z + 300, site.h, 0xc8c8c2);
  const t = T.tex;
  const shed = lit(new THREE.MeshStandardMaterial({ map: tiled(t.metal_diff, 3, 1), normalMap: tiled(t.metal_nor, 3, 1), color: 0x8a6a4a, metalness: 0.6, roughness: 0.8 }));
  box(26, 7, 18, site.x + 70, site.z + 250, site.h, shed);
  return { windsock: makeWindsock(site.x - 30, site.z + 600, site.h) };
}

// ---------- roads + highway strip + traffic ----------
let roadData = [];
export function buildRoads(roads) {
  roadData = roads;
  const markC = canvas(128, 512), mg = markC.getContext('2d');
  mg.fillStyle = 'rgba(240,240,232,0.92)'; mg.fillRect(4, 0, 4, 512); mg.fillRect(120, 0, 4, 512);
  mg.fillStyle = 'rgba(245,215,80,0.95)'; mg.fillRect(62, 0, 4, 300);
  const markTex = new THREE.CanvasTexture(markC); markTex.colorSpace = THREE.SRGBColorSpace; markTex.wrapT = THREE.RepeatWrapping; markTex.anisotropy = MAX_ANISO;
  for (const R of roads) {
    const pts = [], STEP = R.step;
    const n = R.prof.length;
    for (let k = 0; k < n; k++) {
      const s = Math.min(k * STEP, R.total);
      let px, pz, dx, dz;
      for (const g of R.segs) if (s <= g.s0 + g.len + 0.01 || g === R.segs[R.segs.length - 1]) { const tt = clamp((s - g.s0) / g.len, 0, 1); px = lerp(g.x0, g.x1, tt); pz = lerp(g.z0, g.z1, tt); dx = (g.x1 - g.x0) / g.len; dz = (g.z1 - g.z0) / g.len; break; }
      pts.push([px, pz, dx, dz, R.prof[k], s]);
    }
    const pos = [], uv = [], idx = [];
    pts.forEach((p, k) => {
      const nx = -p[3], nz = p[2], w = R.width / 2, y = Math.max(terrainH(p[0], p[1]), p[4]) + 0.09;
      pos.push(p[0] - nx * w, y, p[1] - nz * w, p[0] + nx * w, y, p[1] + nz * w);
      uv.push(0, p[5] / 24, 1, p[5] / 24);
      if (k > 0) { const a = (k - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    // flip winding if normals face down
    if (g.attributes.normal.getY(0) < 0) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t2 = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t2; } g.computeVertexNormals(); }
    const mat = asphaltMat(2, 1, markTex, 0xa8a8a8);
    mat.map.repeat.set(2, 1); mat.normalMap.repeat.set(2, 1); mat.roughnessMap.repeat.set(2, 1);
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.frustumCulled = false; scene.add(m);
    for (const sg of R.segs) {   // paved corridor for physics (axis aligned boxes around each segment)
      const x0 = Math.min(sg.x0, sg.x1), x1 = Math.max(sg.x0, sg.x1), z0 = Math.min(sg.z0, sg.z1), z1 = Math.max(sg.z0, sg.z1);
      if (Math.abs(sg.x1 - sg.x0) < 1 || Math.abs(sg.z1 - sg.z0) < 1) surfaces.push({ x0: x0 - R.width / 2, x1: x1 + R.width / 2, z0: z0 - R.width / 2, z1: z1 + R.width / 2 });
    }
    if (R.strip) {
      const h = R.stripH;
      runways.push({ name: STRIP.name, x: HIGHWAY_X, z: (STRIP.z0 + STRIP.z1) / 2, h, len: STRIP.z1 - STRIP.z0, width: STRIP.width, heading: 0, highway: true });
      // white piano keys + "36" on the strip ends, barriers that close the road
      const kc = canvas(128, 256), kg = kc.getContext('2d'); kg.fillStyle = 'rgba(240,240,236,0.95)';
      for (let k = 0; k < 6; k++) { kg.fillRect(6 + k * 21, 10, 12, 120); }
      kg.font = 'bold 90px Arial'; kg.textAlign = 'center'; kg.save(); kg.translate(64, 220); kg.scale(0.7, 1); kg.fillText('36', 0, 0); kg.restore();
      const kt = new THREE.CanvasTexture(kc); kt.colorSpace = THREE.SRGBColorSpace;
      const km = new THREE.MeshBasicMaterial({ map: kt, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
      const decal = (z, flip) => { const p = new THREE.PlaneGeometry(22, 44); p.rotateX(-Math.PI / 2); if (flip) p.rotateY(Math.PI); const d = new THREE.Mesh(p, km); d.position.set(HIGHWAY_X, h + 0.12, z); scene.add(d); };
      decal(STRIP.z1 - 40, false); decal(STRIP.z0 + 40, true);
      const barM = lit(new THREE.MeshStandardMaterial({ color: 0xdd2222, roughness: 0.6 }));
      [STRIP.z0 - 260, STRIP.z1 + 260].forEach((z) => { for (let k = -3; k <= 3; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 0.5), barM); b.position.set(HIGHWAY_X + k * 3.3, terrainH(HIGHWAY_X, z) + 0.55, z); b.castShadow = true; scene.add(b); } });
      edgeLights(HIGHWAY_X, (STRIP.z0 + STRIP.z1) / 2, h, STRIP.z1 - STRIP.z0, STRIP.width, false);
    }
  }
  buildTraffic(roads);
}
let cars = null, carState = [];
function buildTraffic(roads) {
  const body = new THREE.BoxGeometry(1.8, 0.75, 4.3); body.translate(0, 0.65, 0);
  const cab = new THREE.BoxGeometry(1.6, 0.6, 2.2); cab.translate(0, 1.3, 0.2);
  const merged = mergeSimple([body, cab]);
  cars = new THREE.InstancedMesh(merged, lit(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.6 })), 160);
  cars.castShadow = true; cars.frustumCulled = false; scene.add(cars);
  const palette = [0xd8d8d8, 0x1d1d1f, 0x8a1010, 0x2c4c8a, 0x6b6e72, 0xe8e8e0, 0x214b2a, 0xb08a2a];
  const c = new THREE.Color();
  for (let i = 0; i < 160; i++) {
    const R = roads[i % 5 === 0 ? 1 : 0];
    carState.push({ R, s: Math.random() * R.total, dir: Math.random() < 0.5 ? 1 : -1, v: 22 + Math.random() * 12 });
    cars.setColorAt(i, c.setHex(palette[i % palette.length]));
  }
}
function mergeSimple(list) {
  const parts = list.map((g) => g.index ? g.toNonIndexed() : g);
  let n = 0; parts.forEach((p) => n += p.attributes.position.count);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
  parts.forEach((p) => { pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); o += p.attributes.position.count; });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); return g;
}
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
export function updateTraffic(dt) {
  if (!cars) return;
  carState.forEach((C, i) => {
    const R = C.R;
    C.s += C.v * C.dir * dt;
    if (C.s > R.total) C.s -= R.total; if (C.s < 0) C.s += R.total;
    let g = R.segs[0];
    for (const sg of R.segs) if (C.s <= sg.s0 + sg.len) { g = sg; break; }
    const tt = clamp((C.s - g.s0) / g.len, 0, 1);
    const dx = (g.x1 - g.x0) / g.len, dz = (g.z1 - g.z0) / g.len;
    const lane = (R.width > 14 ? 4.2 : 2.6) * C.dir;
    const x = lerp(g.x0, g.x1, tt) - dz * lane, z = lerp(g.z0, g.z1, tt) + dx * lane;
    const k = C.s / R.step, k0 = Math.floor(k), prof = R.prof;
    const y = Math.max(lerp(prof[Math.min(k0, prof.length - 1)], prof[Math.min(k0 + 1, prof.length - 1)], k - k0), terrainH(x, z)) + 0.1;
    let hide = false;
    if (R.strip && x > HIGHWAY_X - 20 && x < HIGHWAY_X + 20 && z > STRIP.z0 - 260 && z < STRIP.z1 + 260) hide = true;
    _q.setFromAxisAngle(_up, Math.atan2(dx * C.dir, dz * C.dir));
    _m4.compose(_p.set(x, hide ? -500 : y, z), _q, _s);
    cars.setMatrixAt(i, _m4);
  });
  cars.instanceMatrix.needsUpdate = true;
}

// ---------- towns ----------
export function buildTowns(towns) {
  if (!towns || !towns.length) return;
  const t = T.tex;
  const facade = (() => { const c = canvas(256, 256), g = c.getContext('2d'); g.fillStyle = '#e7dfcf'; g.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 2; r++) for (let k = 0; k < 3; k++) { g.fillStyle = '#26313a'; g.fillRect(30 + k * 75, 40 + r * 110, 40, 55); g.fillStyle = '#f4f1ea'; g.fillRect(26 + k * 75, 92 + r * 110, 48, 6); }
    g.fillStyle = '#5a3a24'; g.fillRect(110, 190, 36, 66);
    const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; return tx; })();
  const lights = (() => { const c = canvas(256, 256), g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 2; r++) for (let k = 0; k < 3; k++) if (Math.random() < 0.6) { g.fillStyle = '#ffcf8a'; g.fillRect(30 + k * 75, 40 + r * 110, 40, 55); }
    return new THREE.CanvasTexture(c); })();
  const wallM = lit(new THREE.MeshStandardMaterial({ map: facade, emissiveMap: lights, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.9 }));
  nightMats.push({ m: wallM, i: 1.6 });
  const roofM = lit(new THREE.MeshStandardMaterial({ map: tiled(t.roof_diff, 2, 2), normalMap: tiled(t.roof_nor, 2, 2), roughness: 0.85, color: 0xffffff }));
  const bodyG = new THREE.BoxGeometry(1, 1, 1); bodyG.translate(0, 0.5, 0);
  const roofG = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-0.55, 0), new THREE.Vector2(0.55, 0), new THREE.Vector2(0, 0.5)]), { depth: 1.06, bevelEnabled: false }); roofG.translate(0, 0, -0.53);
  const max = towns.length * 160;
  const houses = new THREE.InstancedMesh(bodyG, wallM, max), roofs = new THREE.InstancedMesh(roofG, roofM, max);
  houses.castShadow = roofs.castShadow = true; houses.receiveShadow = roofs.receiveShadow = true;
  const c = new THREE.Color(); let n = 0;
  towns.forEach((tw, ti) => {
    for (let k = 0; k < 220 && n < max; k++) {
      const h = ihash(k, ti, 77), a = (h & 1023) / 1024 * TAU, r = Math.sqrt(((h >>> 10) & 1023) / 1024) * tw.r;
      const gx = Math.round((tw.x + Math.cos(a) * r) / 28) * 28 + ((h >>> 20) & 7), gz = Math.round((tw.z + Math.sin(a) * r) / 22) * 22;
      if (Math.abs(gx - HIGHWAY_X) < 40) continue;
      const y = terrainH(gx, gz);
      if (Math.abs(terrainH(gx + 8, gz) - terrainH(gx - 8, gz)) > 3) continue;
      const w = 8 + ((h >>> 3) & 7), d = 9 + ((h >>> 6) & 7), ht = 5 + ((h >>> 9) & 3) * 2.6;
      _q.setFromAxisAngle(_up, ((h >>> 13) & 1) * Math.PI / 2);
      _m4.compose(_p.set(gx, y - 0.3, gz), _q, _s.set(w, ht, d)); houses.setMatrixAt(n, _m4);
      _m4.compose(_p.set(gx, y - 0.3 + ht, gz), _q, _s.set(w, w * 0.75, d)); roofs.setMatrixAt(n, _m4);
      const tint = [0xffffff, 0xf2e4c9, 0xe3d6c6, 0xd9e2e6, 0xf0d8c8][h % 5];
      houses.setColorAt(n, c.setHex(tint));
      roofs.setColorAt(n, c.setHex([0xffffff, 0xc8a090, 0x8a8a8a][(h >>> 4) % 3]));
      obstacles.push({ min: new THREE.Vector3(gx - w / 2, y, gz - d / 2), max: new THREE.Vector3(gx + w / 2, y + ht + 3, gz + d / 2) });
      n++;
    }
  });
  houses.count = roofs.count = n;
  scene.add(houses); scene.add(roofs);
}

// ---------- forests: billboard-cross trees with painted foliage ----------
const trees = { meshes: [], lastX: 1e9, lastZ: 1e9, offsets: null, CELL: 18 };
function treeAtlas() {
  const W = 512, H = 512, c = canvas(W * 2, H), g = c.getContext('2d');
  const blob = (x, y, r, col) => { const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r); gr.addColorStop(0, col[0]); gr.addColorStop(1, col[1]); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
  // conifer (left half)
  g.fillStyle = '#3b2a1c'; g.fillRect(W / 2 - 8, H - 90, 16, 90);
  for (let k = 0; k < 15; k++) {
    const y = H - 70 - k * 27, half = (15 - k) * 13 + 10;
    for (let j = 0; j < 22; j++) { const x = W / 2 + (Math.random() - 0.5) * 2 * half * (0.3 + Math.random() * 0.7), yy = y + (Math.random() - 0.3) * 22;
      blob(x, yy, 8 + Math.random() * 10, Math.random() < 0.3 ? ['#3f6b35', '#14260f'] : ['#2d5527', '#0b1a08']); }
  }
  // broadleaf (right half)
  g.fillStyle = '#4a3624'; g.fillRect(W + W / 2 - 10, H - 160, 20, 160);
  for (let j = 0; j < 260; j++) { const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * 170;
    blob(W + W / 2 + Math.cos(a) * r * 1.1, 200 + Math.sin(a) * r * 0.85, 12 + Math.random() * 14, Math.random() < 0.35 ? ['#6f8f3a', '#22350f'] : ['#4c6e2c', '#172808']); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAX_ANISO; return t;
}
function crossGeo(u0, u1, height, width) {
  const pos = [], uv = [], nor = [], idx = [];
  for (let k = 0; k < 3; k++) {
    const a = k / 3 * Math.PI, cx = Math.cos(a) * width / 2, cz = Math.sin(a) * width / 2, base = pos.length / 3;
    pos.push(-cx, 0, -cz, cx, 0, cz, cx, height, cz, -cx, height, -cz);
    uv.push(u0, 0, u1, 0, u1, 1, u0, 1);
    const nx = -Math.sin(a), nz = Math.cos(a);
    for (let q = 0; q < 4; q++) nor.push(nx * 0.35, 0.9, nz * 0.35);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}
export function buildForests(cap) {
  const atlas = treeAtlas();
  const mat = lit(new THREE.MeshStandardMaterial({ map: atlas, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95, metalness: 0 }));
  const geos = [crossGeo(0, 0.5, 16, 11), crossGeo(0.5, 1, 13, 12)];
  const mk = (g) => { const m = new THREE.InstancedMesh(g, mat, cap); m.setColorAt(0, new THREE.Color(1, 1, 1)); m.count = 0; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; scene.add(m); return m; };
  trees.sets = [geos.map(mk), geos.map(mk)];
  trees.front = 0; trees.meshes = trees.sets[0]; trees.sets[1].forEach((m) => (m.visible = false));
  const R = 3200, n = Math.ceil(R / trees.CELL), offs = [];
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const d = Math.hypot(i, j) * trees.CELL; if (d <= R) offs.push([i, j, d]); }
  offs.sort((a, b) => a[2] - b[2]);
  trees.offsets = offs;
}
const _tc = new THREE.Color();
/** synchronous rebuild (used at spawn) */
export function placeTrees(cx, cz, limit) { trees.job = null; const job = treeJob(cx, cz, limit, trees.sets[trees.front]); while (!job.next().done); finishJob(trees.front); }
/** incremental rebuild into the hidden buffer; stepTrees() runs a slice every frame */
export function startTrees(cx, cz, limit) { if (trees.job) return; const back = 1 - trees.front; trees.job = treeJob(cx, cz, limit, trees.sets[back]); trees.jobBack = back; }
export function stepTrees() {
  if (!trees.job) return;
  if (trees.job.next().done) { finishJob(trees.jobBack); trees.sets[1 - trees.jobBack].forEach((m) => (m.visible = false)); trees.front = trees.jobBack; trees.meshes = trees.sets[trees.front]; trees.job = null; }
}
function finishJob(k) { trees.sets[k].forEach((m) => { m.visible = true; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }); }
function* treeJob(cx, cz, limit, meshes) {
  trees.lastX = cx; trees.lastZ = cz;
  const CELL = trees.CELL, ci = Math.floor(cx / CELL), cj = Math.floor(cz / CELL);
  const cnt = [0, 0];
  let n = 0;
  for (const o of trees.offsets) {
    if (cnt[0] + cnt[1] >= limit) break;
    if (++n % 1800 === 0) yield;
    const i = ci + o[0], j = cj + o[1], h1 = ihash(i, j, 991);
    const x = (i + (h1 & 1023) / 1024) * CELL, z = (j + ((h1 >>> 10) & 1023) / 1024) * CELL;
    const f = forestAt(x, z);
    if (f < 0.1 || ((h1 >>> 20) & 1023) / 1024 > f * 0.97) continue;
    if (featureAt(x, z) > 0.05) continue;
    const y = terrainH(x, z); if (y < 3) continue;
    const h2 = ihash(i, j, 517), type = (y < 900 && (h2 % 5) < 2) ? 1 : 0, s = 0.7 + (h2 & 255) / 255 * 0.8;
    _q.setFromAxisAngle(_up, ((h2 >>> 8) & 255) / 255 * TAU);
    _m4.compose(_p.set(x, y - 0.3, z), _q, _s.set(s, s * (0.85 + ((h2 >>> 16) & 255) / 255 * 0.4), s));
    const m = meshes[type], k = cnt[type]++;
    m.setMatrixAt(k, _m4);
    const tint = 0.78 + ((h2 >>> 24) & 255) / 255 * 0.4;
    m.setColorAt(k, _tc.setRGB(tint * (type ? 1.05 : 0.95), tint, tint * 0.85));
  }
  meshes.forEach((m, k) => { m.count = cnt[k]; });
}
export function treesNeedUpdate(x, z) { return !trees.job && Math.hypot(x - trees.lastX, z - trees.lastZ) > 220; }

// ---------- all runway & approach lights in one instanced mesh ----------
export let lightsMesh = null;
export function finishLights() {
  const g = new THREE.SphereGeometry(0.28, 8, 6);
  const m = new THREE.MeshBasicMaterial({ color: 0xffffff });
  lightsMesh = new THREE.InstancedMesh(g, m, lightPts.length);
  const c = new THREE.Color();
  lightPts.forEach((L, i) => {
    const y = L[1] === null ? terrainH(L[0], L[2]) : L[1];
    _m4.compose(_p.set(L[0], y + 0.35, L[2]), _q.identity(), _s.set(1, 1, 1)); lightsMesh.setMatrixAt(i, _m4);
    lightsMesh.setColorAt(i, c.setHex(L[3]));
  });
  lightsMesh.frustumCulled = false; scene.add(lightsMesh);
}
export function setNight(night) {
  nightMats.forEach((n) => (n.m.emissiveIntensity = n.i * night));
  if (lightsMesh) { const k = lerp(1.2, 9, night); lightsMesh.material.color.setRGB(k, k, k); }
}
