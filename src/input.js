// Keyboard, mouse-stick, gamepad and touch input.
import { clamp } from './util.js';
import { jet, ctrl } from './aircraft/flight.js';

export const keys = new Set();
export const input = { mouseStick: false, mx: 0, my: 0, fire: false, touch: { id: null, x: 0, y: 0, cx: 0, cy: 0, brake: false, fire: false }, padPrev: [], thrHold: 0 };
const handlers = {};
export function onKey(code, fn) { handlers[code] = fn; }
window.addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'F1', 'F2', 'F3'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.repeat) return;
  const fn = handlers[e.code]; if (fn) fn(e);
  const any = handlers['*']; if (any) any(e);
});
window.addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'KeyR') input.thrHold = 0; });
window.addEventListener('blur', () => keys.clear());
window.addEventListener('mousemove', (e) => {
  if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) input.msArmed = true;
  input.mx = clamp((e.clientX / window.innerWidth - 0.5) * 2.6, -1, 1);
  input.my = clamp((e.clientY / window.innerHeight - 0.5) * 2.6, -1, 1);
});
const kd = (...c) => c.some((k) => keys.has(k));

export function readInputs(dt) {
  let p = 0, r = 0, y = 0;
  if (kd('KeyS', 'ArrowDown')) p += 1;
  if (kd('KeyW', 'ArrowUp')) p -= 1;
  if (kd('KeyA', 'ArrowLeft')) r -= 1;
  if (kd('KeyD', 'ArrowRight')) r += 1;
  if (kd('KeyQ')) y -= 1;
  if (kd('KeyE')) y += 1;
  if (ctrl.invert) p = -p;
  const sp = 3.2;
  ctrl.pitch += clamp(p - ctrl.pitch, -dt * 2.4, dt * (p === 0 ? 3.0 : 1.9));
  ctrl.roll += clamp(r - ctrl.roll, -dt * sp * 1.4, dt * sp * 1.4);
  ctrl.yaw += clamp(y - ctrl.yaw, -dt * sp, dt * sp);
  if (input.mouseStick && input.msArmed && !p && !r) {           // mouse as a centre-sprung stick (only after it has moved in flight)
    const dz = (v) => Math.abs(v) < 0.1 ? 0 : (v - Math.sign(v) * 0.1) / 0.9;
    ctrl.roll = dz(input.mx); ctrl.pitch = dz(input.my) * (ctrl.invert ? -1 : 1);
  }
  const T = input.touch;
  if (T.id !== null) { ctrl.pitch = T.y * (ctrl.invert ? -1 : 1); ctrl.roll = T.x; }
  if (kd('KeyR')) {
    if (jet.throttle < 1) jet.throttle = Math.min(1, jet.throttle + dt * 0.45);
    else { input.thrHold += dt; if (input.thrHold > 0.35) jet.throttle = Math.min(1.1, jet.throttle + dt * 0.25); }
  }
  if (kd('KeyF')) jet.throttle = Math.max(0, jet.throttle - dt * 0.5);
  if (kd('BracketLeft', 'Comma')) jet.trim = clamp(jet.trim - dt * 0.15, -0.5, 0.5);
  if (kd('BracketRight', 'Period')) jet.trim = clamp(jet.trim + dt * 0.15, -0.5, 0.5);
  jet.brakes = kd('Space') || T.brake;
  input.fire = kd('KeyX') || T.fire || (input.mouseStick && input.mouseDown);
  // gamepad
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = pads && Array.from(pads).find((x) => x && x.connected);
  if (gp) {
    const dz = (v) => Math.abs(v) < 0.08 ? 0 : v;
    const ax = dz(gp.axes[0] || 0), ay = dz(gp.axes[1] || 0), rx = dz(gp.axes[2] || 0);
    if (ax || ay) { ctrl.roll = ax; ctrl.pitch = ay * (ctrl.invert ? -1 : 1); }
    if (rx) ctrl.yaw = rx;
    const rt = gp.buttons[7] ? gp.buttons[7].value : 0, lt = gp.buttons[6] ? gp.buttons[6].value : 0;
    if (rt > 0.05) jet.throttle = clamp(jet.throttle + rt * dt * 0.5, 0, 1.1);
    if (lt > 0.05) jet.throttle = clamp(jet.throttle - lt * dt * 0.6, 0, 1.1);
    const pressed = (i) => gp.buttons[i] && gp.buttons[i].pressed && !input.padPrev[i];
    const map = { 0: 'KeyG', 2: 'KeyV', 3: 'KeyC', 9: 'KeyP', 4: 'KeyH', 5: 'KeyK' };
    for (const b in map) if (pressed(+b) && handlers[map[b]]) handlers[map[b]]({ code: map[b] });
    if (gp.buttons[1] && gp.buttons[1].pressed) jet.brakes = true;
    if (gp.buttons[12] && gp.buttons[12].pressed) input.fire = true;
    input.padPrev = gp.buttons.map((b) => b.pressed);
  }
}
window.addEventListener('mousedown', (e) => { if (e.button === 0) input.mouseDown = true; });
window.addEventListener('mouseup', (e) => { if (e.button === 0) input.mouseDown = false; });
