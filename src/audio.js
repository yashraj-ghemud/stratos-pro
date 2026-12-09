// Synthesised engine / wind / rolling / gun audio + spoken callouts (Web Speech API).
export const Snd = {
  ctx: null, master: null, muted: localStorage.getItem('stratos_pro_mute') === '1',
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.7;
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 18000;
    this.lp.connect(this.master); this.master.connect(c.destination);
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.997 * b0 + w * 0.03; b1 = 0.985 * b1 + w * 0.08; b2 = 0.9 * b2 + w * 0.3; d[i] = (b0 + b1 + b2 + w * 0.08) * 0.6; }
    this.noise = buf;
    const src = (type, f, q, dest) => {
      const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = 0.8 + Math.random() * 0.4;
      const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q || 0.7;
      const g = c.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(dest || this.lp); s.start();
      return { f: fl, g };
    };
    this.roar = src('lowpass', 600, 0.6); this.jetN = src('bandpass', 1200, 0.8); this.ab = src('lowpass', 200, 0.9);
    this.wind = src('highpass', 900, 0.5); this.roll = src('lowpass', 300, 0.7); this.rain = src('highpass', 3000, 0.4, this.master);
    this.buffet = src('lowpass', 90, 1.2);
    this.whine = c.createOscillator(); this.whine.type = 'sawtooth';
    this.whineF = c.createBiquadFilter(); this.whineF.type = 'bandpass'; this.whineF.Q.value = 6;
    this.whineG = c.createGain(); this.whineG.gain.value = 0;
    this.whine.connect(this.whineF); this.whineF.connect(this.whineG); this.whineG.connect(this.lp); this.whine.start();
  },
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); },
  setMuted(m) { this.muted = m; localStorage.setItem('stratos_pro_mute', m ? '1' : '0'); if (this.master) this.master.gain.value = m ? 0 : 0.7; },
  update(s) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, k = 0.08, on = s.paused ? 0 : 1, rpm = s.rpm, ck = s.cockpit;
    this.roar.g.gain.setTargetAtTime(on * (rpm > 0.05 ? 0.1 + rpm * 0.5 : 0) * (ck ? 0.55 : 1), t, k);
    this.roar.f.frequency.setTargetAtTime(220 + rpm * 900, t, k);
    this.jetN.g.gain.setTargetAtTime(on * rpm * rpm * 0.22, t, k); this.jetN.f.frequency.setTargetAtTime(600 + rpm * 2300, t, k);
    this.ab.g.gain.setTargetAtTime(on * s.ab * 0.95, t, 0.15);
    this.wind.g.gain.setTargetAtTime(on * Math.min(s.speed / 300, 1) * 0.35 * (ck ? (s.canopy ? 2.2 : 1.1) : 0.7), t, k);
    this.wind.f.frequency.setTargetAtTime(450 + s.speed * 4, t, k);
    this.whine.frequency.setTargetAtTime(500 + rpm * 2700, t, k); this.whineF.frequency.setTargetAtTime(700 + rpm * 2700, t, k);
    this.whineG.gain.setTargetAtTime(on * (rpm > 0.02 ? 0.012 + rpm * 0.03 : 0), t, k);
    this.roll.g.gain.setTargetAtTime(on * (s.onGround ? Math.min(s.gs / 60, 1) * 0.35 : 0), t, k);
    this.rain.g.gain.setTargetAtTime(on * s.rain * (ck ? 0.12 : 0.06), t, 0.3);
    this.buffet.g.gain.setTargetAtTime(on * s.buffet * 0.8, t, 0.05);
    this.lp.frequency.setTargetAtTime(ck ? 2600 : 18000, t, 0.2);
  },
  burst(f, d, v, type, when) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + (when || 0), o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type || 'square'; o.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.setValueAtTime(0, t + d);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + d + 0.02);
  },
  noiseHit(v, f, dur, type) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, s = this.ctx.createBufferSource(); s.buffer = this.noise;
    const fl = this.ctx.createBiquadFilter(); fl.type = type || 'lowpass'; fl.frequency.value = f;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(this.master); s.start(t); s.stop(t + dur + 0.05);
  },
  thud() { this.noiseHit(0.5, 300, 0.35); },
  screech() { this.noiseHit(0.45, 2200, 0.5, 'bandpass'); },
  gun() { this.noiseHit(0.22, 900, 0.07, 'bandpass'); },
  boom() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, s = this.ctx.createBufferSource(); s.buffer = this.noise;
    const fl = this.ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.setValueAtTime(1500, t); fl.frequency.exponentialRampToValueAtTime(50, t + 2.5);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(1.2, t); g.gain.exponentialRampToValueAtTime(0.001, t + 3);
    s.connect(fl); fl.connect(g); g.connect(this.master); s.start(t); s.stop(t + 3.1);
  },
  thunder() { this.noiseHit(0.9, 160, 3.5); },
  chime() { this.burst(880, 0.08, 0.06); this.burst(1320, 0.12, 0.06, 'square', 0.09); },
  caution() { this.burst(1000, 0.12, 0.05); this.burst(1000, 0.12, 0.05, 'square', 0.25); }
};

// ---------- voice ----------
let voice = null, lastSaid = {}, queueBusy = 0;
function pickVoice() {
  const vs = window.speechSynthesis ? speechSynthesis.getVoices() : [];
  voice = vs.find((v) => /en[-_](US|GB)/i.test(v.lang) && /female|zira|samantha|aria|jenny|libby|sonia/i.test(v.name)) || vs.find((v) => /^en/i.test(v.lang)) || null;
}
if (window.speechSynthesis) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
/** Speak a callout; `key` de-duplicates within `gap` seconds; `atc` uses a radio-ish lower voice. */
export function say(text, key, gap, atc) {
  if (!window.speechSynthesis || Snd.muted) return;
  const now = performance.now() / 1000;
  key = key || text;
  if (lastSaid[key] && now - lastSaid[key] < (gap || 6)) return;
  if (!atc && speechSynthesis.speaking && now - queueBusy < 1.2) return;
  lastSaid[key] = now; queueBusy = now;
  const u = new SpeechSynthesisUtterance(text);
  if (voice) u.voice = voice;
  u.rate = atc ? 1.12 : 1.05; u.pitch = atc ? 0.8 : 1.0; u.volume = 0.9;
  if (!atc) speechSynthesis.cancel();
  speechSynthesis.speak(u);
}
