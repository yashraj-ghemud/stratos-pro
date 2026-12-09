// Shared math + periodic noise helpers (used on the main thread and in the terrain worker)
export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function ihash(x, y, s) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return h >>> 0;
}
function grad(h, x, y) {
  switch (h & 7) {
    case 0: return x + y; case 1: return x - y; case 2: return -x + y; case 3: return -x - y;
    case 4: return x * 1.4142; case 5: return -x * 1.4142; case 6: return y * 1.4142; default: return -y * 1.4142;
  }
}
/** periodic gradient noise, period px × py lattice cells, roughly [-1, 1] */
export function pnoise(x, y, px, py, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const x0 = ((xi % px) + px) % px, y0 = ((yi % py) + py) % py, x1 = (x0 + 1) % px, y1 = (y0 + 1) % py;
  const n00 = grad(ihash(x0, y0, s), xf, yf), n10 = grad(ihash(x1, y0, s), xf - 1, yf);
  const n01 = grad(ihash(x0, y1, s), xf, yf - 1), n11 = grad(ihash(x1, y1, s), xf - 1, yf - 1);
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10), v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  return (n00 + (n10 - n00) * u + (n01 - n00 + (n11 - n01 - n10 + n00) * u) * v) * 0.72;
}
export function fbm(u, v, f0, oct, seed) {
  let s = 0, a = 1, n = 0, f = f0;
  for (let o = 0; o < oct; o++) { s += a * pnoise(u * f, v * f, f, f, seed + o * 31); n += a; a *= 0.5; f *= 2; }
  return s / n;
}
export function ridged(u, v, f0, oct, seed) {
  let s = 0, a = 0.5, w = 1, f = f0;
  for (let o = 0; o < oct; o++) {
    let n = 1 - Math.abs(pnoise(u * f, v * f, f, f, seed + o * 31));
    n *= n; n *= w; w = clamp(n * 2, 0, 1);
    s += n * a; a *= 0.5; f *= 2;
  }
  return s;
}
export function mulberry32(a) {
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
export function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; }
export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
