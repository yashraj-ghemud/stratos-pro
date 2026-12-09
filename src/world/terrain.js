// Terrain: CPU height queries + GPU clipmap rendering with photo-scanned (Poly Haven CC0) materials, and water.
import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { HN, WORLD, TEX, DN, DTEX } from './layout.js';
import { scene, lit, MAX_ANISO } from '../gfx.js';
import { fbm, clamp, canvas } from '../util.js';

export const T = { HM: null, DM: null, hmTex: null, dmTex: null, sites: null, levels: [], geo: null, water: null, tex: {}, deckFn: null };

function bil(arr, n, stride, ch, x, z, texel) {
  const p = x / texel - 0.5, q = z / texel - 0.5;
  const i = Math.floor(p), j = Math.floor(q), fx = p - i, fz = q - j;
  const i0 = ((i % n) + n) % n, j0 = ((j % n) + n) % n, i1 = (i0 + 1) % n, j1 = (j0 + 1) % n;
  const a = arr[(j0 * n + i0) * stride + ch], b = arr[(j0 * n + i1) * stride + ch];
  const c = arr[(j1 * n + i0) * stride + ch], d = arr[(j1 * n + i1) * stride + ch];
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}
/** terrain surface height (no structures) */
export function terrainH(x, z) { return bil(T.HM, HN, 4, 0, x, z, TEX) + bil(T.DM, DN, 4, 0, x, z, DTEX) * bil(T.HM, HN, 4, 1, x, z, TEX); }
/** surface the aircraft can touch: terrain, carrier deck, … */
export function groundH(x, z) {
  const t = terrainH(x, z);
  if (T.deckFn) { const d = T.deckFn(x, z); if (d !== null && d > t) return d; }
  return t;
}
export function forestAt(x, z) { return bil(T.HM, HN, 4, 2, x, z, TEX); }
export function featureAt(x, z) { return bil(T.HM, HN, 4, 3, x, z, TEX); }

// ---------------- textures ----------------
const loader = new THREE.TextureLoader();
function loadTex(name, srgb) {
  return new Promise((res) => loader.load('tex/' + name + '.jpg', (t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = MAX_ANISO;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    res(t);
  }, undefined, () => res(null)));
}
export async function loadTextures(progress) {
  const list = [['grass_diff', 1], ['grass_nor', 0], ['rock_diff', 1], ['rock_nor', 0], ['snow_diff', 1], ['sand_diff', 1],
    ['dirt_diff', 1], ['forest_diff', 1], ['asphalt_diff', 1], ['asphalt_nor', 0], ['asphalt_rough', 0], ['concrete_diff', 1], ['concrete_nor', 0],
    ['metal_diff', 1], ['metal_nor', 0], ['metal_rough', 0], ['roof_diff', 1], ['roof_nor', 0], ['wall_diff', 1], ['wall_nor', 0], ['waternormals', 0]];
  let done = 0;
  await Promise.all(list.map(async ([n, s]) => { T.tex[n] = await loadTex(n, s); progress(++done / list.length); }));
  const S = 256, c = canvas(S), g = c.getContext('2d'), img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const n = fbm(x / S, y / S, 4, 6, 351) * 0.5 + 0.5, o = (y * S + x) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = n * 255; img.data[o + 3] = 255; }
  g.putImageData(img, 0, 0);
  T.tex.noise = new THREE.CanvasTexture(c); T.tex.noise.wrapS = T.tex.noise.wrapT = THREE.RepeatWrapping;
}

export function setTerrainData(msg) {
  T.HM = msg.HM; T.DM = msg.DM; T.sites = msg.sites;
  T.hmTex = new THREE.DataTexture(T.HM, HN, HN, THREE.RGBAFormat, THREE.FloatType);
  T.dmTex = new THREE.DataTexture(T.DM, DN, DN, THREE.RGBAFormat, THREE.FloatType);
  [T.hmTex, T.dmTex].forEach((t) => { t.magFilter = t.minFilter = THREE.NearestFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = false; t.needsUpdate = true; });
}

// ---------------- clipmap shader ----------------
const F = (v) => v.toFixed(1);
const VERT_PARS = `
uniform sampler2D tHeight; uniform sampler2D tDetail;
uniform float uSpacing; uniform vec2 uCenter; uniform vec2 uMorph;
varying vec3 vTW; varying vec3 vTN; varying float vForest; varying float vFeat;
vec4 hmS(vec2 w){ vec2 p = w / ${F(TEX)} - 0.5; vec2 i = floor(p); vec2 f = p - i;
  vec4 a = texture2D(tHeight, (i + vec2(0.5, 0.5)) / ${F(HN)}); vec4 b = texture2D(tHeight, (i + vec2(1.5, 0.5)) / ${F(HN)});
  vec4 c = texture2D(tHeight, (i + vec2(0.5, 1.5)) / ${F(HN)}); vec4 d = texture2D(tHeight, (i + vec2(1.5, 1.5)) / ${F(HN)});
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
float dtS(vec2 w){ vec2 p = w / ${F(DTEX)} - 0.5; vec2 i = floor(p); vec2 f = p - i;
  float a = texture2D(tDetail, (i + vec2(0.5, 0.5)) / ${F(DN)}).r; float b = texture2D(tDetail, (i + vec2(1.5, 0.5)) / ${F(DN)}).r;
  float c = texture2D(tDetail, (i + vec2(0.5, 1.5)) / ${F(DN)}).r; float d = texture2D(tDetail, (i + vec2(1.5, 1.5)) / ${F(DN)}).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }
float tH(vec2 w, out vec4 s){ s = hmS(w); return s.r + dtS(w) * s.g; }
`;
const VERT_NORMAL = `
vec2 wp = uCenter + position.xz * uSpacing;
vec2 dcam = abs(wp - cameraPosition.xz);
float mk = clamp((max(dcam.x, dcam.y) - uMorph.x) / (uMorph.y - uMorph.x), 0.0, 1.0);
wp -= mod(position.xz, 2.0) * uSpacing * mk;
vec4 s0, s1;
float th = tH(wp, s0);
float e = max(uSpacing, 4.0);
float hx = tH(wp + vec2(e, 0.0), s1) - tH(wp - vec2(e, 0.0), s1);
float hz = tH(wp + vec2(0.0, e), s1) - tH(wp - vec2(0.0, e), s1);
vec3 objectNormal = normalize(vec3(-hx, 2.0 * e, -hz));
vTN = objectNormal; vTW = vec3(wp.x, th, wp.y); vForest = s0.b; vFeat = s0.a;
`;
const FRAG_PARS = `
uniform sampler2D tGrass, tGrassN, tRock, tRockN, tSnow, tSand, tDirt, tNoise;
uniform vec2 uInnerCenter; uniform float uInnerHalf; uniform float uWet;
varying vec3 vTW; varying vec3 vTN; varying float vForest; varying float vFeat;
vec3 triS(sampler2D t, vec3 p, vec3 n, float s){ vec3 w = pow(abs(n), vec3(4.0)); w /= (w.x + w.y + w.z);
  return texture2D(t, p.zy * s).rgb * w.x + texture2D(t, p.xz * s).rgb * w.y + texture2D(t, p.xy * s).rgb * w.z; }
vec3 lin3(vec3 c){ return c; }  // sRGB textures are decoded to linear by the GPU
float tBump; float tRough;
`;
const FRAG_MAP = `
if (uInnerHalf > 0.0 && all(lessThan(abs(vTW.xz - uInnerCenter), vec2(uInnerHalf)))) discard;
vec3 tN = normalize(vTN);
float slope = 1.0 - tN.y;
vec2 wuv = vTW.xz;
float camD = length(vTW - cameraPosition);
float macro = texture2D(tNoise, wuv * 0.00021).r;
float macro2 = texture2D(tNoise, wuv * 0.0017 + 0.37).r;
float farK = smoothstep(250.0, 2500.0, camD);
// grass: photo texture at two scales, rotated to break tiling
vec2 r1 = vec2(wuv.x * 0.8 - wuv.y * 0.6, wuv.x * 0.6 + wuv.y * 0.8);
vec3 gA = lin3(texture2D(tGrass, wuv * 0.022).rgb);
vec3 gB = lin3(texture2D(tGrass, r1 * 0.0041).rgb);
vec3 grass = mix(gA * 0.6 + gB * 0.4, gB, farK) * mix(0.82, 1.18, macro2) * vec3(0.78, 1.0, 0.62);
grass = mix(grass, grass * vec3(1.35, 1.12, 0.8), smoothstep(0.55, 0.8, macro) * 0.6);
vec3 forestFloor = lin3(texture2D(tDirt, wuv * 0.05).rgb) * vec3(0.55, 0.62, 0.45);
vec3 forestC = mix(forestFloor * 0.6, grass * vec3(0.38, 0.55, 0.36), 0.6 + farK * 0.4);
vec3 rock = lin3(triS(tRock, vTW, tN, 0.018)) * 0.6 + lin3(triS(tRock, vTW, tN, 0.0031)) * 0.4;
rock *= mix(0.8, 1.15, macro2);
vec3 dirt = lin3(texture2D(tDirt, wuv * 0.03).rgb);
vec3 snow = lin3(texture2D(tSnow, wuv * 0.012).rgb) * 1.05;
vec3 sand = lin3(texture2D(tSand, wuv * 0.02).rgb);
float h = vTW.y;
vec3 col = grass;
{
  vec2 fr = vec2(wuv.x * 0.94 + wuv.y * 0.34, -wuv.x * 0.34 + wuv.y * 0.94) / vec2(260.0, 170.0);
  vec2 fc = floor(fr); vec2 ff = fract(fr);
  float rnd = fract(sin(dot(fc, vec2(127.1, 311.7))) * 43758.5453);
  float rnd2 = fract(sin(dot(fc, vec2(269.5, 183.3))) * 43758.5453);
  vec3 tint = rnd < 0.3 ? vec3(1.35, 1.15, 0.55) : rnd < 0.55 ? vec3(0.85, 1.15, 0.7) : rnd < 0.75 ? vec3(1.15, 0.85, 0.7) : vec3(0.75, 1.0, 0.75);
  vec3 crop = mix(grass, dirt, rnd < 0.2 ? 0.7 : 0.0) * tint * mix(0.85, 1.15, rnd2);
  float rows = 0.9 + 0.1 * sin((rnd2 > 0.5 ? ff.x : ff.y) * 160.0);
  float edge = mix(0.55, 1.0, smoothstep(0.0, 0.012, ff.x) * smoothstep(1.0, 0.988, ff.x) * smoothstep(0.0, 0.018, ff.y) * smoothstep(1.0, 0.982, ff.y));
  float farm = (1.0 - smoothstep(150.0, 260.0, h)) * smoothstep(8.0, 20.0, h) * (1.0 - smoothstep(0.025, 0.06, slope)) * smoothstep(0.35, 0.5, macro) * (1.0 - vForest) * (1.0 - vFeat);
  col = mix(col, mix(grass * 0.8, crop * rows, edge), farm * 0.55);
}
col = mix(col, forestC, smoothstep(0.12, 0.55, vForest));
col = mix(col, dirt, smoothstep(0.6, 0.85, macro2) * 0.45 * (1.0 - vForest));
col = mix(col, sand, 1.0 - smoothstep(2.0, 10.0, h + (macro2 - 0.5) * 5.0));
float rockW = smoothstep(0.17, 0.36, slope + (macro2 - 0.5) * 0.14);
rockW = max(rockW, smoothstep(1350.0, 2000.0, h + (macro - 0.5) * 420.0) * 0.8);
col = mix(col, rock, rockW);
float snowW = smoothstep(1850.0, 2250.0, h + (macro - 0.5) * 520.0) * (1.0 - smoothstep(0.3, 0.6, slope));
col = mix(col, snow, snowW);
col *= mix(0.45, 1.0, smoothstep(-8.0, 0.5, h));
col *= mix(1.0, 0.72, uWet * (1.0 - snowW));
diffuseColor.rgb = col;
tRough = mix(mix(0.96, 0.85, rockW), 0.6, snowW) * mix(1.0, 0.55, uWet);
tBump = (0.7 + rockW * 0.8) * (1.0 - snowW * 0.6) * (1.0 - farK * 0.5);
`;
const FRAG_NORMAL = `
{
  vec3 nA = texture2D(tGrassN, vTW.xz * 0.022).xyz * 2.0 - 1.0;
  vec3 nB = triS(tRockN, vTW, normalize(vTN), 0.018) * 2.0 - 1.0;
  vec3 dn = mix(nA, nB, smoothstep(0.17, 0.36, 1.0 - normalize(vTN).y));
  vec3 vT = normalize((viewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
  vec3 vB = normalize((viewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
  normal = normalize(normal + (vT * dn.x - vB * dn.y) * tBump);
}
`;
function makeTerrainMaterial(spacing) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 });
  const t = T.tex;
  const U = {
    tHeight: { value: T.hmTex }, tDetail: { value: T.dmTex }, uSpacing: { value: spacing },
    uCenter: { value: new THREE.Vector2() }, uMorph: { value: new THREE.Vector2() },
    uInnerCenter: { value: new THREE.Vector2() }, uInnerHalf: { value: 0 }, uWet: T.wet,
    tGrass: { value: t.grass_diff }, tGrassN: { value: t.grass_nor }, tRock: { value: t.rock_diff }, tRockN: { value: t.rock_nor },
    tSnow: { value: t.snow_diff }, tSand: { value: t.sand_diff }, tDirt: { value: t.dirt_diff }, tNoise: { value: t.noise }
  };
  mat.userData.U = U;
  mat.onBeforeCompile = function terrainPatch(sh) {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_PARS)
      .replace('#include <beginnormal_vertex>', VERT_NORMAL)
      .replace('#include <begin_vertex>', 'vec3 transformed = vTW;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <map_fragment>', FRAG_MAP)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;')
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL);
  };
  return lit(mat);
}
function gridGeometry(G) {
  const n = G + 1, pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), idx = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const o = (j * n + i) * 3; pos[o] = i - G / 2; pos[o + 2] = j - G / 2; nor[o + 1] = 1; }
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
  return g;
}
T.wet = { value: 0 };
export function buildTerrain(G) {
  T.levels.forEach((l) => { scene.remove(l.mesh); l.mesh.material.dispose(); });
  if (T.geo) T.geo.dispose();
  T.levels = []; T.geo = gridGeometry(G);
  const BASE = 4, count = Math.ceil(Math.log2(40000 / (G / 2 * BASE))) + 1;
  for (let L = 0; L < count; L++) {
    const s = BASE * Math.pow(2, L), half = G / 2 * s;
    const mat = makeTerrainMaterial(s);
    mat.userData.U.uMorph.value.set(half * 0.68, half * 0.88);
    const mesh = new THREE.Mesh(T.geo, mat);
    mesh.frustumCulled = false; mesh.receiveShadow = true;
    scene.add(mesh);
    T.levels.push({ mesh, s, half, U: mat.userData.U });
  }
}
export function updateTerrain(cx, cz) {
  for (let L = 0; L < T.levels.length; L++) {
    const lv = T.levels[L], s2 = lv.s * 2;
    lv.U.uCenter.value.set(Math.round(cx / s2) * s2, Math.round(cz / s2) * s2);
    if (L > 0) { const inner = T.levels[L - 1]; lv.U.uInnerCenter.value.copy(inner.U.uCenter.value); lv.U.uInnerHalf.value = inner.half * 0.97; }
  }
}

// ---------------- water (planar reflections) ----------------
export function buildWater(res, sunDir) {
  if (T.water) { scene.remove(T.water); T.water.geometry.dispose(); T.water.material.dispose(); }
  const g = new THREE.PlaneGeometry(400000, 400000);
  const wn = T.tex.waternormals;
  T.water = new Water(g, {
    textureWidth: res, textureHeight: res, waterNormals: wn, sunDirection: sunDir.clone(), sunColor: 0xffffff,
    waterColor: 0x032a3a, distortionScale: 2.6, fog: true, alpha: 1.0
  });
  T.water.rotation.x = -Math.PI / 2;
  T.water.material.uniforms.size.value = 3.2;
  T.water.frustumCulled = false;
  // Reflection is the most expensive pass: refresh it every 2nd frame, skip shadow re-rendering
  // and leave small/costly objects (forests, particles, traffic) out of the mirrored view.
  const reflect = T.water.onBeforeRender;
  let frameN = 0;
  T.water.onBeforeRender = function (r, sc, cam) {
    if ((frameN++ & 1) === 1) return;
    const hidden = [];
    sc.traverse((o) => { if (o.visible && (o.isInstancedMesh || o.isSprite || o.isPoints || o.isLineSegments) ) { o.visible = false; hidden.push(o); } });
    const sm = r.shadowMap.enabled; r.shadowMap.enabled = false;
    reflect.call(this, r, sc, cam);
    r.shadowMap.enabled = sm;
    hidden.forEach((o) => (o.visible = true));
  };
  scene.add(T.water);
  return T.water;
}
export function updateWater(dt, cx, cz, sunDir, sunColor) {
  if (!T.water) return;
  const u = T.water.material.uniforms;
  u.time.value += dt * 0.6;
  u.sunDirection.value.copy(sunDir);
  if (sunColor) u.sunColor.value.copy(sunColor);
  T.water.position.set(Math.round(cx / 1000) * 1000, 0, Math.round(cz / 1000) * 1000);
}
export { clamp };
