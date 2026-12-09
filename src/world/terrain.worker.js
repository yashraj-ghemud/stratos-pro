// Generates the 32 km heightmap off the main thread and places the world's sites.
import { fbm, ridged, smoothstep, lerp, clamp } from '../util.js';
import { HN, WORLD, TEX, DN, BASE, ROADS, wrapD } from './layout.js';

const N = HN;
const HM = new Float32Array(N * N * 4);   // r height, g detail amplitude, b forest, a feature mask
const DM = new Float32Array(DN * DN * 4);
const RAW = new Float32Array(N * N);
const AUX = new Float32Array(N * N * 2);   // mountain mask, hills

const post = (p, msg) => self.postMessage({ type: 'progress', p, msg });

function rawAt(x, z) {   // bilinear sample of the raw (pre-flatten) heights
  const p = x / TEX - 0.5, q = z / TEX - 0.5;
  const i = Math.floor(p), j = Math.floor(q), fx = p - i, fz = q - j;
  const i0 = ((i % N) + N) % N, j0 = ((j % N) + N) % N, i1 = (i0 + 1) % N, j1 = (j0 + 1) % N;
  const a = RAW[j0 * N + i0], b = RAW[j0 * N + i1], c = RAW[j1 * N + i0], d = RAW[j1 * N + i1];
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}

function generate() {
  // ---- 1. raw terrain ----
  for (let j = 0; j < N; j++) {
    const v = (j + 0.5) / N;
    for (let i = 0; i < N; i++) {
      const u = (i + 0.5) / N;
      const uu = u + 0.028 * fbm(u, v, 3, 3, 101), vv = v + 0.028 * fbm(u, v, 3, 3, 202);
      const c = fbm(uu, vv, 2, 4, 1);
      const land = smoothstep(-0.26, 0.14, c);
      const hills = fbm(uu, vv, 12, 4, 2);
      const mm = smoothstep(-0.04, 0.32, fbm(uu, vv, 3, 3, 3));
      const r = ridged(uu, vv, 8, 6, 4);
      RAW[j * N + i] = -160 + 235 * land + land * hills * 120 + land * mm * Math.pow(r, 1.55) * 2900;
      AUX[(j * N + i) * 2] = mm; AUX[(j * N + i) * 2 + 1] = hills;
    }
    if ((j & 63) === 63) post(0.05 + 0.5 * j / N, 'Raising mountains');
  }

  // ---- 2. mountain airfield site: flattest high plateau 5–13 km from the base ----
  post(0.57, 'Surveying a mountain airstrip');
  let best = null;
  for (let cz = -13000; cz <= 13000; cz += 400) for (let cx = -13000; cx <= 13000; cx += 400) {
    const d = Math.hypot(cx, cz);
    if (d < 5500 || d > 13000) continue;
    if (Math.abs(cx - ROADS[0].pts[0][0]) < 1500) continue;
    let s = 0, s2 = 0, mn = 1e9, n = 0;
    for (let a = -1; a <= 1; a++) for (let b = -3; b <= 3; b++) {
      const h = rawAt(cx + a * 160, cz + b * 330); s += h; s2 += h * h; mn = Math.min(mn, h); n++;
    }
    const mean = s / n, std = Math.sqrt(Math.max(0, s2 / n - mean * mean));
    if (mean < 650 || mean > 1700 || mn < 40) continue;
    const score = std + Math.abs(mean - 1150) * 0.04;
    if (!best || score < best.score) best = { x: cx, z: cz, h: Math.round(mean), score: score };
  }
  const MTN = best ? { name: 'EAGLE PASS', x: best.x, z: best.z, h: best.h, len: 1700, width: 32, rect: [320, 1150] } : null;

  // ---- 2b. large regional airports: flattest lowland sites, far from everything else ----
  post(0.6, 'Surveying regional airports');
  const AIRPORT_DEFS = [
    { name: 'NORTHGATE INTL', code: 'NGT', len: 3800, width: 60 },
    { name: 'PORT KESTREL', code: 'PKS', len: 3000, width: 50 },
    { name: 'RIVERSIDE FIELD', code: 'RVF', len: 2600, width: 45 }
  ];
  const taken = [{ x: 0, z: 0 }, { x: ROADS[0].pts[0][0], z: 0, line: true }];
  if (MTN) taken.push({ x: MTN.x, z: MTN.z });
  const cands = [];
  for (let cz = -15500; cz <= 15500; cz += 500) for (let cx = -15500; cx <= 15500; cx += 500) {
    if (Math.abs(cx - ROADS[0].pts[0][0]) < 2200) continue;
    let s = 0, s2 = 0, mn = 1e9, n = 0;
    for (let a = -1; a <= 1; a++) for (let b = -4; b <= 4; b++) {
      const h = rawAt(cx + a * 220, cz + b * 520); s += h; s2 += h * h; mn = Math.min(mn, h); n++;
    }
    const mean = s / n, std = Math.sqrt(Math.max(0, s2 / n - mean * mean));
    if (mean < 12 || mean > 480 || mn < 6) continue;
    cands.push({ x: cx, z: cz, h: Math.round(mean), score: std + mean * 0.01 });
  }
  cands.sort((p, q) => p.score - q.score);
  const AIRPORTS = [];
  for (const def of AIRPORT_DEFS) {
    const c = cands.find((p) => taken.every((t) => Math.hypot(wrapD(p.x - t.x), wrapD(p.z - t.z)) > (t.line ? 0 : 8500)) && AIRPORTS.every((a) => Math.hypot(wrapD(p.x - a.x), wrapD(p.z - a.z)) > 8500));
    if (!c) continue;
    const ap = Object.assign({}, def, { x: c.x, z: c.z, h: c.h, rect: [def.width / 2 + 700, def.len / 2 + 800] });
    AIRPORTS.push(ap); taken.push({ x: c.x, z: c.z });
  }

  // ---- 3. road profiles (smoothed cut-and-fill alignment) ----
  post(0.62, 'Surveying roads');
  const roads = ROADS.map((R) => {
    const segs = []; let total = 0;
    for (let k = 0; k < R.pts.length - 1; k++) {
      const [x0, z0] = R.pts[k], [x1, z1] = R.pts[k + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      segs.push({ x0, z0, x1, z1, len, s0: total }); total += len;
    }
    const STEP = 16, n = Math.ceil(total / STEP) + 1;
    const raw = new Float32Array(n);
    const pointAt = (s) => { for (const g of segs) if (s <= g.s0 + g.len || g === segs[segs.length - 1]) { const t = clamp((s - g.s0) / g.len, 0, 1); return [lerp(g.x0, g.x1, t), lerp(g.z0, g.z1, t)]; } };
    for (let k = 0; k < n; k++) { const p = pointAt(k * STEP); raw[k] = Math.max(rawAt(p[0], p[1]), 6); }
    const prof = new Float32Array(n), W = Math.round(450 / STEP);
    for (let k = 0; k < n; k++) { let s = 0, c = 0; for (let q = -W; q <= W; q++) { const kk = clamp(k + q, 0, n - 1); s += raw[kk]; c++; } prof[k] = Math.max(s / c, 6); }
    if (R.strip) {   // perfectly flat, straight highway strip
      const z0 = R.strip[0], z1 = R.strip[1], zStart = R.pts[0][1];
      const k0 = Math.round((z0 - zStart) / STEP), k1 = Math.round((z1 - zStart) / STEP);
      let s = 0; for (let k = k0; k <= k1; k++) s += prof[k];
      const flat = s / (k1 - k0 + 1);
      for (let k = 0; k < n; k++) {
        const ramp = 1 - smoothstep(0, 900 / STEP, Math.max(k0 - k, k - k1, 0));
        prof[k] = lerp(prof[k], flat, ramp);
      }
      R.stripH = flat;
    }
    if (R.baseEnd) for (let k = 0; k < n; k++) prof[k] = lerp(BASE.h, prof[k], smoothstep(0, 500 / STEP, k));
    return { name: R.name, width: R.width, segs, total, step: STEP, prof: Array.from(prof), strip: R.strip || null, stripH: R.stripH || null };
  });
  function nearestRoad(x, z) {
    let bd = 1e9, bh = 0, bw = 0;
    for (const R of roads) for (const g of R.segs) {
      const dx = g.x1 - g.x0, dz = g.z1 - g.z0, L2 = dx * dx + dz * dz;
      const px = wrapD(x - g.x0), pz = wrapD(z - g.z0);
      const t = clamp((px * dx + pz * dz) / L2, 0, 1);
      const d = Math.hypot(px - dx * t, pz - dz * t);
      if (d < bd) { bd = d; const s = g.s0 + t * g.len, k = s / R.step, k0 = Math.floor(k); bh = lerp(R.prof[Math.min(k0, R.prof.length - 1)], R.prof[Math.min(k0 + 1, R.prof.length - 1)], k - k0); bw = R.width; }
    }
    return [bd, bh, bw];
  }

  // ---- 4. apply flattening + masks ----
  post(0.68, 'Grading airfields and roads');
  const rectT = (dx, dz, site) => { const ex = Math.max(Math.abs(dx) - site.rect[0], 0), ez = Math.max(Math.abs(dz) - site.rect[1], 0); return 1 - smoothstep(0, site.fall || 2000, Math.hypot(ex, ez)); };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i + 0.5) * TEX, z = (j + 0.5) * TEX, o = j * N + i;
    let h = RAW[o], mask = 0;
    const tb = rectT(wrapD(x - BASE.x), wrapD(z - BASE.z), BASE);
    if (tb > 0) { h = lerp(h, BASE.h, tb); mask = Math.max(mask, tb); }
    if (MTN) { const tm = rectT(wrapD(x - MTN.x), wrapD(z - MTN.z), { rect: MTN.rect, fall: 1100 }); if (tm > 0) { h = lerp(h, MTN.h, tm); mask = Math.max(mask, tm); } }
    for (const ap of AIRPORTS) { const ta = rectT(wrapD(x - ap.x), wrapD(z - ap.z), { rect: ap.rect, fall: 1800 }); if (ta > 0) { h = lerp(h, ap.h, ta); mask = Math.max(mask, ta); } }
    const [rd, rh, rw] = nearestRoad(x, z);
    const tr = 1 - smoothstep(rw / 2 + 10, rw / 2 + 110, rd);
    if (tr > 0) { h = lerp(h, rh, tr); mask = Math.max(mask, tr * 0.9); }
    HM[o * 4] = h;
    const mm = AUX[o * 2], hills = AUX[o * 2 + 1];
    HM[o * 4 + 1] = Math.max(0, (0.25 + mm * 1.3 + Math.max(hills, 0) * 0.4) * (1 - mask));
    HM[o * 4 + 2] = smoothstep(-0.05, 0.28, fbm((i + 0.5) / N, (j + 0.5) / N, 20, 3, 7)) * (1 - smoothstep(0.0, 0.25, mask));
    HM[o * 4 + 3] = mask;
  }

  // ---- 5. carrier site: deep open water ----
  post(0.8, 'Positioning the carrier group');
  let carrier = null;
  for (const lim of [[-30, 3200], [-15, 2400], [-5, 1800]]) {
    let bestD = 1e9;
    for (let cz = -16000; cz < 16000; cz += 512) for (let cx = -16000; cx < 16000; cx += 512) {
      const d = Math.hypot(cx, cz); if (d < 6500 || d > bestD) continue;
      let ok = true;
      for (let r = 0; r <= lim[1] && ok; r += 800) for (let a = 0; a < 24 && ok; a++) { const an = a / 24 * Math.PI * 2; if (rawAt(cx + Math.cos(an) * r, cz + Math.sin(an) * r) > lim[0]) ok = false; }
      if (ok) { bestD = d; carrier = { x: cx, z: cz, R: Math.max(900, lim[1] - 1200) }; }
    }
    if (carrier) break;
  }

  // ---- 6. slope-aware forest mask + towns ----
  post(0.86, 'Planting forests');
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const o = (j * N + i) * 4;
    const hx = HM[(j * N + (i + 1) % N) * 4] - HM[(j * N + (i - 1 + N) % N) * 4];
    const hz = HM[(((j + 1) % N) * N + i) * 4] - HM[(((j - 1 + N) % N) * N + i) * 4];
    const slope = Math.hypot(hx, hz) / (2 * TEX), h = HM[o];
    HM[o + 2] *= (1 - smoothstep(0.35, 0.65, slope)) * smoothstep(6, 18, h) * (1 - smoothstep(1350, 1750, h));
  }
  const towns = [];
  const hAt = (x, z) => { const i = ((Math.floor(x / TEX) % N) + N) % N, j = ((Math.floor(z / TEX) % N) + N) % N; return HM[(j * N + i) * 4]; };
  for (let z = -9500; z <= 8500 && towns.length < 4; z += 250) for (const side of [-1, 1]) {
    if (towns.length >= 4) break;
    const x = ROADS[0].pts[0][0] + side * 520;
    if (z > -1400 && z < 2600) continue;
    if (towns.some((t) => Math.hypot(t.x - x, t.z - z) < 3600)) continue;
    let ok = true, mn = 1e9, mx = -1e9;
    for (let a = 0; a < 12 && ok; a++) for (const r of [0, 200, 380]) { const h = hAt(x + Math.cos(a / 12 * 6.283) * r, z + Math.sin(a / 12 * 6.283) * r); mn = Math.min(mn, h); mx = Math.max(mx, h); }
    if (mn < 8 || mx > 420 || mx - mn > 70) ok = false;
    if (ok) towns.push({ x, z, r: 380, name: ['Valdris', 'Kerro', 'Mirna', 'Ostvik'][towns.length] });
  }
  for (const t of towns) {
    const r0 = t.r + 120;
    const i0 = Math.floor((t.x - r0) / TEX), i1 = Math.ceil((t.x + r0) / TEX), j0 = Math.floor((t.z - r0) / TEX), j1 = Math.ceil((t.z + r0) / TEX);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const ii = ((i % N) + N) % N, jj = ((j % N) + N) % N, x = (i + 0.5) * TEX, z = (j + 0.5) * TEX;
      const d = Math.hypot(x - t.x, z - t.z); if (d > r0) continue;
      const o = (jj * N + ii) * 4; HM[o + 2] *= smoothstep(t.r - 40, r0, d); HM[o + 1] *= 0.3;
    }
  }

  // ---- 7. detail map ----
  post(0.94, 'Adding fine relief');
  for (let j = 0; j < DN; j++) for (let i = 0; i < DN; i++) {
    const u = (i + 0.5) / DN, v = (j + 0.5) / DN;
    DM[(j * DN + i) * 4] = (fbm(u, v, 8, 5, 55) + 0.5 * ridged(u, v, 4, 3, 66) - 0.2) * 5.0;
  }
  return { mountain: MTN, carrier, roads, towns, airports: AIRPORTS };
}

self.onmessage = () => {
  const sites = generate();
  self.postMessage({ type: 'done', HM, DM, sites }, [HM.buffer, DM.buffer]);
};
