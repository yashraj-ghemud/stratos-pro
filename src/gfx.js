// Renderer, scene, camera, cascaded shadow maps and post-processing.
import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const isMobile = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
export const QUALITY = {
  low:    { pr: 0.85, grid: 64,  shadow: 1024, cascades: 2, trees: 6000,  clouds: 8, water: 256,  bloom: false, far: 1800 },
  medium: { pr: 1.0,  grid: 96,  shadow: 2048, cascades: 3, trees: 12000, clouds: 12, water: 384,  bloom: true,  far: 2600 },
  high:   { pr: 1.25, grid: 128, shadow: 2048, cascades: 3, trees: 20000, clouds: 16, water: 512, bloom: true,  far: 3600 }
};
let qName = localStorage.getItem('stratos_pro_q') || (isMobile ? 'low' : 'high');
if (!QUALITY[qName]) qName = 'medium';
export const gfx = { qName, Q: QUALITY[qName], isMobile };

export const renderer = new THREE.WebGLRenderer({ antialias: false, logarithmicDepthBuffer: true, powerPreference: 'high-performance', stencil: false });
// Total-pixel budget: high-DPI laptop screens (e.g. 2866×1632) would otherwise render 6+ MP with MSAA
// and exhaust integrated-GPU memory → "context lost" = black 3D view. Cap the internal resolution.
const MAX_PIXELS = { low: 0.95e6, medium: 1.25e6, high: 1.6e6 };
export function pixelRatioFor(q) {
  const css = window.innerWidth * window.innerHeight;
  return Math.max(0.6, Math.min(window.devicePixelRatio || 1, QUALITY[q].pr, Math.sqrt(MAX_PIXELS[q] / css)));
}
renderer.setPixelRatio(pixelRatioFor(qName));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.55;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.getElementById('view').appendChild(renderer.domElement);
export const MAX_ANISO = Math.min(8, renderer.capabilities.getMaxAnisotropy());

export const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x9fb3c8, 0.00004);
export const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.08, 800000);

// ---------- cascaded shadow maps (sun) ----------
export const csm = new CSM({
  maxFar: gfx.Q.far, cascades: gfx.Q.cascades, mode: 'practical', parent: scene, shadowMapSize: gfx.Q.shadow,
  lightDirection: new THREE.Vector3(-1, -1, -1).normalize(), camera: camera, lightIntensity: 3.0, lightMargin: 400, shadowBias: -0.0002
});
csm.fade = true;
csm.lights.forEach((l) => { l.shadow.normalBias = 0.6; });
const litSet = new WeakSet();
/** Registers a lit material with the cascaded shadow system (keeps any custom onBeforeCompile). */
export function lit(mat) {
  if (!mat || litSet.has(mat) || !(mat.isMeshStandardMaterial || mat.isMeshPhongMaterial || mat.isMeshLambertMaterial)) return mat;
  litSet.add(mat);
  const own = mat.onBeforeCompile;
  csm.setupMaterial(mat);
  const csmHook = mat.onBeforeCompile;
  mat.onBeforeCompile = function (sh, r) { csmHook.call(this, sh, r); if (own && own.toString() !== THREE.Material.prototype.onBeforeCompile.toString()) own.call(this, sh, r); };
  const key = mat.customProgramCacheKey ? mat.customProgramCacheKey.call(mat) : '';
  mat.customProgramCacheKey = () => 'csm|' + key + '|' + (own ? own.toString() : '');
  return mat;
}
export function litTree(obj) {
  obj.traverse((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(lit); });
  return obj;
}

// ---------- post-processing ----------
const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: gfx.qName === 'high' ? 4 : 2 });
export const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(pixelRatioFor(qName));
composer.setSize(window.innerWidth, window.innerHeight);
composer.addPass(new RenderPass(scene, camera));
// HDR sanitizer: any NaN/Inf pixel (sun glint, additive afterburner, specular spikes) would be smeared over the whole
// frame by the bloom blur and show up as a black flash — clean and clamp the HDR image before bloom sees it.
export const sanitize = new ShaderPass({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
void main(){
  vec4 c = texture2D(tDiffuse, vUv);
  // bit-level NaN/Inf test: exponent bits all set (the D3D compiler strips isnan()/isinf())
  uvec3 b = floatBitsToUint(c.rgb) & uvec3(0x7f800000u);
  if (any(equal(b, uvec3(0x7f800000u)))) c = vec4(0.0, 0.0, 0.0, 1.0);
  c.rgb = clamp(c.rgb, vec3(0.0), vec3(48.0));
  gl_FragColor = vec4(c.rgb, 1.0);
}`
});
composer.addPass(sanitize);
export const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.28, 0.5, 1.15);
bloom.enabled = gfx.Q.bloom;
composer.addPass(bloom);
composer.addPass(new OutputPass());
const smaa = new SMAAPass();
composer.addPass(smaa);

export function setQuality(name) {
  gfx.qName = name; gfx.Q = QUALITY[name]; localStorage.setItem('stratos_pro_q', name);
  const pr = pixelRatioFor(name);
  renderer.setPixelRatio(pr); composer.setPixelRatio(pr);
  renderer.setSize(window.innerWidth, window.innerHeight); composer.setSize(window.innerWidth, window.innerHeight);
  bloom.enabled = gfx.Q.bloom;
}
window.addEventListener('resize', () => {
  const pr = pixelRatioFor(gfx.qName); renderer.setPixelRatio(pr); composer.setPixelRatio(pr);
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight); composer.setSize(window.innerWidth, window.innerHeight);
  csm.updateFrustums();
});
export function render() { composer.render(); }
