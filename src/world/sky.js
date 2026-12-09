// Physically based sky, time of day, weather (clouds, overcast deck, rain, fog, wind) and image-based lighting.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { scene, renderer, csm, camera } from '../gfx.js';
import { clamp, lerp, smoothstep, TAU, DEG, canvas, fbm } from '../util.js';

export const WEATHER = {
  CLEAR:     { label: 'Clear',          cumulus: 0.5, deck: 0,   fog: 0.000032, wind: 6,  gust: 2,  turb: 0.25, rain: 0, turbid: 4,  dim: 0 },
  SCATTERED: { label: 'Scattered',      cumulus: 1.4, deck: 0,   fog: 0.000042, wind: 12, gust: 5,  turb: 0.55, rain: 0, turbid: 6,  dim: 0.05 },
  OVERCAST:  { label: 'Overcast',       cumulus: 0.4, deck: 1,   fog: 0.00007,  wind: 16, gust: 8,  turb: 0.8,  rain: 0, turbid: 10, dim: 0.45 },
  STORM:     { label: 'Storm + rain',   cumulus: 0.6, deck: 1,   fog: 0.00012,  wind: 26, gust: 14, turb: 1.5,  rain: 1, turbid: 14, dim: 0.62 },
  FOG:       { label: 'Low fog',        cumulus: 0.2, deck: 0,   fog: 0.00032,  wind: 3,  gust: 1,  turb: 0.1,  rain: 0, turbid: 8,  dim: 0.2 }
};
export const env = {
  hour: 8.5, weather: 'CLEAR', W: WEATHER.CLEAR, sunDir: new THREE.Vector3(), sunColor: new THREE.Color(), sunUp: 1,
  wind: new THREE.Vector3(), windDirDeg: 250, gustT: 0, gust: new THREE.Vector3(), deckAlt: 1900, night: 0, lightning: 0
};

const sky = new Sky();
sky.scale.setScalar(450000);
// r187's sky outputs physical radiance (~5 at the horizon); scale it into the same range as the scene lighting
sky.material.uniforms.skyScale = { value: 0.13 };
sky.material.fragmentShader = sky.material.fragmentShader
  .replace('uniform float time;', 'uniform float time; uniform float skyScale;')
  .replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( texColor * skyScale, 1.0 );');
scene.add(sky);
const hemi = new THREE.HemisphereLight(0xbcd2ff, 0x4a4234, 0.3);
scene.add(hemi);
const pmrem = new THREE.PMREMGenerator(renderer);
let envRT = null;

// ---------- stars ----------
const stars = (() => {
  const n = 3500, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * 2 - 1, a = Math.random() * TAU, r = Math.sqrt(1 - u * u);
    pos[i * 3] = Math.cos(a) * r * 300000; pos[i * 3 + 1] = Math.abs(u) * 300000; pos[i * 3 + 2] = Math.sin(a) * r * 300000;
    const b = 0.4 + Math.random() * 0.6; col[i * 3] = b; col[i * 3 + 1] = b; col[i * 3 + 2] = b * (0.9 + Math.random() * 0.2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, fog: false, depthWrite: false });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = -5; scene.add(p);
  return p;
})();

// ---------- cumulus clouds (lit sprite clusters) ----------
let cloudTex = null;
const clouds = [];
function makeCloudTex() {
  const S = 256, c = canvas(S), g = c.getContext('2d');
  for (let k = 0; k < 28; k++) {
    const x = S / 2 + (Math.random() - 0.5) * S * 0.5, y = S / 2 + (Math.random() - 0.5) * S * 0.3 - S * 0.04, r = S * (0.12 + Math.random() * 0.16);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.6)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  const img = g.getImageData(0, 0, S, S), d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4, n = fbm(x / S, y / S, 8, 4, 777) * 0.5 + 0.5, edge = Math.min(1, Math.hypot(x - S / 2, y - S / 2) / (S / 2));
    d[o + 3] = clamp(d[o + 3] * (0.5 + n * 1.0) * (1 - Math.pow(edge, 4)), 0, 255);
    const sh = 0.74 + 0.26 * (1 - y / S); d[o] = d[o + 1] = 255 * sh; d[o + 2] = 255 * Math.min(1, sh * 1.03);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function buildClouds(count) {
  if (!cloudTex) cloudTex = makeCloudTex();
  clouds.forEach((c) => { scene.remove(c); c.children.forEach((s) => s.material.dispose()); });
  clouds.length = 0;
  const n = Math.round(count * env.W.cumulus);
  for (let k = 0; k < n; k++) {
    const grp = new THREE.Group();
    const cnt = 8 + Math.floor(Math.random() * 6), alt = 1500 + Math.random() * 1600;
    for (let i = 0; i < cnt; i++) {
      const m = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, depthWrite: false, opacity: 0.92, fog: true, rotation: Math.random() * TAU });
      const s = new THREE.Sprite(m);
      s.position.set((Math.random() - 0.5) * 1000, (Math.random() - 0.3) * 180, (Math.random() - 0.5) * 700);
      s.scale.setScalar(280 + Math.random() * 420);
      s.userData.off = s.position.clone().normalize();
      grp.add(s);
    }
    grp.position.set((Math.random() - 0.5) * 44000, alt, (Math.random() - 0.5) * 44000);
    scene.add(grp); clouds.push(grp);
  }
  shadeClouds();
}
function shadeClouds() {
  const night = env.night, dim = env.W.dim;
  clouds.forEach((g) => g.children.forEach((s) => {
    const lit = clamp(0.62 + s.userData.off.dot(env.sunDir) * 0.35 + s.position.y / 500, 0.35, 1.15);
    const k = lit * lerp(1.7, 0.08, night) * (1 - dim * 0.5);
    s.material.color.setRGB(k * env.sunColor.r * 0.8 + k * 0.25, k * env.sunColor.g * 0.8 + k * 0.27, k * env.sunColor.b * 0.8 + k * 0.32);
  }));
}

// ---------- overcast deck (two noise layers) ----------
const deckMat = new THREE.ShaderMaterial({
  uniforms: { uTime: { value: 0 }, uSun: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uFog: { value: new THREE.Color() },
    uFogD: { value: 0.00005 }, uBright: { value: 1 }, uTop: { value: 0 } },
  vertexShader: `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vW;
void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
#include <logdepthbuf_vertex>
}`,
  fragmentShader: `#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uTime, uFogD, uBright, uTop; uniform vec3 uSun, uSunCol, uFog; varying vec3 vW;
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
float fb(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * n2(p); p *= 2.07; a *= 0.5; } return s; }
void main(){
#include <logdepthbuf_fragment>
  vec2 p = vW.xz * 0.00028 + vec2(uTime * 0.004, uTime * 0.002);
  float d = fb(p) * 1.25 - 0.15 + fb(p * 3.1 + 7.0) * 0.25;
  float a = smoothstep(0.25, 0.75, d);
  float fromAbove = step(vW.y, cameraPosition.y);
  vec3 lit = mix(vec3(0.42, 0.45, 0.5), vec3(1.0), fromAbove * 0.8 + (1.0 - fromAbove) * (0.15 + 0.35 * d)) * uBright;
  lit *= mix(vec3(1.0), uSunCol, 0.35);
  float dist = length(vW - cameraPosition);
  float f = 1.0 - exp(-pow(dist * uFogD * 0.8, 2.0));
  gl_FragColor = vec4(mix(lit, uFog, f), a * mix(0.97, 0.75, uTop));
}`,
  transparent: true, depthWrite: false, side: THREE.DoubleSide
});
const deck = new THREE.Group();
[0, 140].forEach((dy, i) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(120000, 120000, 1, 1).rotateX(-Math.PI / 2), deckMat); m.position.y = dy; m.renderOrder = 2 + i; m.frustumCulled = false; deck.add(m); });
deck.visible = false; scene.add(deck);

// ---------- rain ----------
const RAIN_N = 3000;
const rainPos = new Float32Array(RAIN_N * 6), rainSeed = new Float32Array(RAIN_N * 3);
for (let i = 0; i < RAIN_N; i++) { rainSeed[i * 3] = Math.random() * 120 - 60; rainSeed[i * 3 + 1] = Math.random() * 80 - 40; rainSeed[i * 3 + 2] = Math.random() * 120 - 60; }
const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3).setUsage(THREE.DynamicDrawUsage));
const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xaab4c0, transparent: true, opacity: 0.35, fog: true, depthWrite: false }));
rain.frustumCulled = false; rain.visible = false; scene.add(rain);
let rainFall = 0;

// ---------- lighting from sun / time ----------
function sunFromHour(h) {
  const t = (h - 6) / 12;                        // 0 at sunrise, 1 at sunset
  const elev = Math.sin(t * Math.PI) * 62 - (t < 0 || t > 1 ? 0 : 0);
  const e = (h < 6 || h > 18) ? -Math.sin(((h < 6 ? h + 24 : h) - 18) / 12 * Math.PI) * 35 : elev;
  const az = 90 + clamp(t, -0.5, 1.5) * 180;
  return { elev: e, az };
}
function sampleFog() {
  try {
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.FloatType });
    const cam = new THREE.PerspectiveCamera(20, 1, 1, 1e6), tmp = new THREE.Scene(); tmp.add(sky);
    const buf = new Float32Array(64), acc = [0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const a = k / 4 * TAU; cam.lookAt(Math.sin(a), 0.03, -Math.cos(a));
      renderer.setRenderTarget(rt); renderer.render(tmp, cam); renderer.readRenderTargetPixels(rt, 0, 0, 4, 4, buf);
      acc[0] += buf[0]; acc[1] += buf[1]; acc[2] += buf[2];
    }
    renderer.setRenderTarget(null); scene.add(sky); rt.dispose();
    return new THREE.Color(acc[0] / 4, acc[1] / 4, acc[2] / 4);
  } catch (e) { renderer.setRenderTarget(null); scene.add(sky); return null; }
}
export function applyEnvironment() {
  const W = env.W = WEATHER[env.weather];
  const { elev, az } = sunFromHour(env.hour);
  const u = sky.material.uniforms;
  u.cloudCoverage.value = W.deck ? 0.85 : env.weather === 'CLEAR' ? 0.12 : env.weather === 'FOG' ? 0.3 : 0.42; u.cloudDensity.value = W.deck ? 0.8 : 0.45;
  u.turbidity.value = W.turbid; u.rayleigh.value = lerp(1.6, 0.6, W.dim); u.mieCoefficient.value = lerp(0.005, 0.02, W.dim); u.mieDirectionalG.value = 0.8;
  env.sunDir.setFromSphericalCoords(1, (90 - elev) * DEG, az * DEG);
  u.sunPosition.value.copy(env.sunDir);
  env.sunUp = smoothstep(-4, 6, elev);
  env.night = 1 - smoothstep(-8, 2, elev);
  const warm = smoothstep(25, 2, elev);
  env.sunColor.setRGB(1, lerp(0.95, 0.66, warm), lerp(0.9, 0.42, warm));
  // light: sun by day, moon by night
  const moonDir = env.sunDir.clone().multiplyScalar(-1); moonDir.y = Math.abs(moonDir.y) + 0.35; moonDir.normalize();
  const useMoon = env.sunUp < 0.5;
  const ldir = (useMoon ? moonDir : env.sunDir).clone().multiplyScalar(-1);
  csm.lightDirection.copy(ldir);
  const I = useMoon ? 0.18 : lerp(0.4, 3.0, env.sunUp) * (1 - W.dim * 0.75);
  csm.lights.forEach((l) => { l.intensity = I; l.color.copy(useMoon ? new THREE.Color(0.55, 0.65, 1.0) : env.sunColor); });
  env.hemiBase = hemi.intensity = lerp(0.35, 0.06, env.night) + W.dim * 0.25;
  hemi.color.setRGB(lerp(0.74, 0.25, env.night), lerp(0.82, 0.3, env.night), lerp(1.0, 0.5, env.night));
  renderer.toneMappingExposure = lerp(0.55, 0.9, env.night) * lerp(1, 1.15, W.dim);
  stars.material.opacity = env.night * (1 - W.dim);
  // image based lighting
  const envScene = new THREE.Scene(); envScene.add(sky);
  if (envRT) envRT.dispose();
  envRT = pmrem.fromScene(envScene, 0.02);
  scene.add(sky);
  scene.environment = envRT.texture;
  scene.environmentIntensity = lerp(1, 0.35, env.night) * (1 - W.dim * 0.35);
  const fc = sampleFog();
  scene.fog.color.copy(fc || new THREE.Color(0.42, 0.52, 0.66));
  if (W.dim > 0) scene.fog.color.lerp(new THREE.Color(0.32, 0.34, 0.37).multiplyScalar(lerp(1, 0.05, env.night)), W.dim * 0.8);
  scene.fog.density = W.fog;
  // wind (direction it blows FROM, metres/second)
  const wr = env.windDirDeg * DEG, ws = W.wind * 0.5144;
  env.wind.set(-Math.sin(wr) * ws, 0, Math.cos(wr) * ws);
  deck.visible = !!W.deck; rain.visible = !!W.rain;
  deckMat.uniforms.uBright.value = lerp(1.0, 0.07, env.night) * lerp(1, 0.7, W.dim);
  deckMat.uniforms.uSunCol.value.copy(env.sunColor);
  deckMat.uniforms.uFog.value.copy(scene.fog.color);
  deckMat.uniforms.uFogD.value = W.fog;
  T_wetness.value = W.rain ? 1 : W.dim > 0.4 ? 0.3 : 0;
  shadeClouds();
}
export const T_wetness = { value: 0 };

const _rv = new THREE.Vector3();
export function updateSky(dt, cam, planeVel) {
  sky.position.set(0, 0, 0);
  sky.material.uniforms.time.value += dt;
  stars.position.copy(cam.position);
  for (const c of clouds) {
    c.position.addScaledVector(env.wind, dt);
    if (c.position.x - cam.position.x > 22000) c.position.x -= 44000; if (c.position.x - cam.position.x < -22000) c.position.x += 44000;
    if (c.position.z - cam.position.z > 22000) c.position.z -= 44000; if (c.position.z - cam.position.z < -22000) c.position.z += 44000;
  }
  // gusts
  env.gustT -= dt;
  if (env.gustT <= 0) { env.gustT = 1.5 + Math.random() * 4; const g = env.W.gust * 0.5144 * Math.random(); const a = Math.random() * TAU; env.gust.set(Math.cos(a) * g, (Math.random() - 0.5) * g * 0.3, Math.sin(a) * g); }
  // overcast deck: follow camera, white-out when inside
  if (deck.visible) {
    deck.position.set(Math.round(cam.position.x / 500) * 500, env.deckAlt, Math.round(cam.position.z / 500) * 500);
    deckMat.uniforms.uTime.value += dt;
    const inside = 1 - smoothstep(0, 120, Math.abs(cam.position.y - (env.deckAlt + 70)) - 70);
    scene.fog.density = lerp(env.W.fog, 0.006, inside);
    deckMat.uniforms.uTop.value = cam.position.y > env.deckAlt + 140 ? 1 : 0;
  }
  // rain streaks relative to the moving camera
  if (rain.visible) {
    rainFall += dt * 9.5;
    _rv.copy(planeVel || _rv.set(0, 0, 0)).multiplyScalar(-1).add(env.wind); _rv.y -= 9.5;
    const sl = 0.045, aboveDeck = cam.position.y > env.deckAlt;
    rain.material.opacity = aboveDeck ? 0 : 0.35;
    for (let i = 0; i < RAIN_N; i++) {
      const sx = rainSeed[i * 3], sy = rainSeed[i * 3 + 1], sz = rainSeed[i * 3 + 2];
      let y = ((sy - rainFall) % 80 + 120) % 80 - 40;
      const x = cam.position.x + ((sx - cam.position.x) % 120 + 180) % 120 - 60, z = cam.position.z + ((sz - cam.position.z) % 120 + 180) % 120 - 60;
      const yy = cam.position.y + y, o = i * 6;
      rainPos[o] = x; rainPos[o + 1] = yy; rainPos[o + 2] = z;
      rainPos[o + 3] = x + _rv.x * sl; rainPos[o + 4] = yy + _rv.y * sl; rainPos[o + 5] = z + _rv.z * sl;
    }
    rainGeo.attributes.position.needsUpdate = true;
    // lightning
    if (Math.random() < dt * 0.06) env.lightning = 1;
  }
  hemi.intensity = (env.hemiBase || 0.3) + env.lightning * 4;
  if (env.lightning > 0) env.lightning = Math.max(0, env.lightning - dt * 6);
}
export { stars };
