// Procedural horror soundscape and effects (Web Audio, no files needed).
export class Sfx {
  ctx: AudioContext | null = null;
  master!: GainNode;
  noiseBuf!: AudioBuffer;
  hbGain!: GainNode; chaseGain!: GainNode; windGain!: GainNode;
  hbT = 0; hbRate = 0; chase = 0;
  started = false;

  start() {
    if (this.started) { void this.ctx?.resume(); return; }
    this.started = true;
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx(); this.ctx = ctx;
    this.master = ctx.createGain(); this.master.gain.value = 0.8; this.master.connect(ctx.destination);
    const len = ctx.sampleRate * 2; this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // wind
    const wind = ctx.createBufferSource(); wind.buffer = this.noiseBuf; wind.loop = true;
    const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 380; wf.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0.06;
    wind.connect(wf).connect(this.windGain).connect(this.master); wind.start();
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07; const lg = ctx.createGain(); lg.gain.value = 180; lfo.connect(lg).connect(wf.frequency); lfo.start();
    // low drone
    for (const f of [55, 82.4]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160;
      const g = ctx.createGain(); g.gain.value = 0.018; o.connect(lp).connect(g).connect(this.master); o.start();
    }
    // heartbeat + chase layers
    this.hbGain = ctx.createGain(); this.hbGain.gain.value = 0; this.hbGain.connect(this.master);
    this.chaseGain = ctx.createGain(); this.chaseGain.gain.value = 0; this.chaseGain.connect(this.master);
    const co = ctx.createOscillator(); co.type = 'sawtooth'; co.frequency.value = 46;
    const co2 = ctx.createOscillator(); co2.type = 'square'; co2.frequency.value = 92.5;
    const cf = ctx.createBiquadFilter(); cf.type = 'lowpass'; cf.frequency.value = 300;
    const trem = ctx.createGain(); trem.gain.value = 0.5;
    const tl = ctx.createOscillator(); tl.frequency.value = 4; const tlg = ctx.createGain(); tlg.gain.value = 0.5; tl.connect(tlg).connect(trem.gain); tl.start();
    co.connect(cf); co2.connect(cf); cf.connect(trem).connect(this.chaseGain); co.start(); co2.start();
  }

  get t() { return this.ctx ? this.ctx.currentTime : 0; }

  private env(g: GainNode, a: number, peak: number, dcy: number, at = this.t) {
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + a); g.gain.exponentialRampToValueAtTime(0.0001, at + a + dcy);
  }
  private noise(freq: number, q: number, peak: number, a: number, dcy: number, type: BiquadFilterType = 'bandpass', vol = 1) {
    if (!this.ctx) return;
    const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); this.env(g, a, Math.max(0.0002, peak * vol), dcy);
    s.connect(f).connect(g).connect(this.master); s.start(this.t, Math.random()); s.stop(this.t + a + dcy + 0.05);
  }
  private tone(freq: number, type: OscillatorType, peak: number, a: number, dcy: number, slideTo?: number, vol = 1) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, this.t + a + dcy);
    const g = this.ctx.createGain(); this.env(g, a, Math.max(0.0002, peak * vol), dcy);
    o.connect(g).connect(this.master); o.start(); o.stop(this.t + a + dcy + 0.05);
  }

  step(vol: number, heavy = false) { this.noise(heavy ? 300 : 900, 1.2, 0.12, 0.005, heavy ? 0.16 : 0.08, 'bandpass', vol); if (heavy) this.tone(60, 'sine', 0.15 * vol, 0.005, 0.15, 40); }
  swing(vol = 1) { this.noise(1400, 0.8, 0.18, 0.04, 0.18, 'bandpass', vol); }
  hit(vol = 1) { this.noise(500, 0.7, 0.5, 0.003, 0.18, 'lowpass', vol); this.tone(110, 'triangle', 0.4 * vol, 0.003, 0.2, 50); }
  hurt(vol = 1) { this.tone(420, 'sawtooth', 0.12 * vol, 0.01, 0.25, 220); this.noise(2000, 1, 0.1, 0.01, 0.2, 'bandpass', vol); }
  chain(vol = 1) { for (let i = 0; i < 5; i++) setTimeout(() => this.tone(2400 + Math.random() * 1800, 'square', 0.04 * vol, 0.001, 0.05), i * 40); this.noise(5000, 2, 0.08, 0.005, 0.25, 'highpass', vol); }
  fire(vol = 1) { this.noise(700, 0.5, 0.4, 0.05, 0.9, 'lowpass', vol); this.tone(90, 'sawtooth', 0.12 * vol, 0.05, 0.6, 40); }
  gun(vol = 1) { this.noise(1200, 0.4, 1.0, 0.002, 0.45, 'lowpass', vol); this.tone(70, 'sine', 0.8 * vol, 0.002, 0.3, 30); }
  flare(vol = 1) { this.noise(3000, 0.5, 0.3, 0.01, 1.0, 'bandpass', vol); this.tone(900, 'sine', 0.1 * vol, 0.01, 0.8, 200); }
  rip(vol = 1) { for (let i = 0; i < 6; i++) setTimeout(() => this.noise(1800 + i * 300, 3, 0.25, 0.005, 0.07, 'bandpass', vol), i * 45); this.tone(55, 'sawtooth', 0.25 * vol, 0.02, 0.9, 35); }
  roar(vol = 1) { this.tone(80, 'sawtooth', 0.35 * vol, 0.1, 1.2, 50); this.noise(400, 0.6, 0.3, 0.1, 1.1, 'lowpass', vol); }
  locker(vol = 1) { this.tone(180, 'square', 0.12 * vol, 0.003, 0.25, 120); this.noise(2500, 4, 0.15, 0.003, 0.2, 'bandpass', vol); }
  pickup() { this.tone(660, 'triangle', 0.12, 0.005, 0.1); setTimeout(() => this.tone(990, 'triangle', 0.1, 0.005, 0.12), 70); }
  radio(vol = 1) { this.noise(2200, 0.4, 0.12, 0.01, 0.25, 'bandpass', vol); if (Math.random() < 0.4) this.tone(1200 + Math.random() * 600, 'sine', 0.04 * vol, 0.005, 0.1); }
  installed() { [523, 659, 784].forEach((f, i) => setTimeout(() => this.tone(f, 'triangle', 0.15, 0.01, 0.3), i * 110)); }
  gate() { this.tone(140, 'sawtooth', 0.15, 0.2, 1.6, 90); this.noise(600, 3, 0.1, 0.2, 1.4); }
  trap() { this.noise(800, 1, 0.5, 0.003, 0.3, 'lowpass'); this.tone(300, 'square', 0.2, 0.003, 0.5, 80); [392, 370, 349].forEach((f, i) => setTimeout(() => this.tone(f, 'sine', 0.12, 0.01, 0.4), 200 + i * 150)); }
  stinger() { this.tone(110, 'sawtooth', 0.3, 0.01, 1.4, 104); this.tone(116.5, 'sawtooth', 0.25, 0.01, 1.4, 110); this.noise(3000, 0.6, 0.2, 0.01, 0.8, 'highpass'); }
  ui() { this.tone(880, 'sine', 0.05, 0.003, 0.06); }
  win() { [392, 494, 587, 784].forEach((f, i) => setTimeout(() => this.tone(f, 'triangle', 0.18, 0.02, 0.6), i * 180)); }
  lose() { [220, 207, 196, 147].forEach((f, i) => setTimeout(() => this.tone(f, 'sawtooth', 0.12, 0.02, 0.9), i * 260)); }

  /** terror 0..1: heartbeat speed/volume; chase 0..1: chase layer. */
  update(dt: number, terror: number, chase: number) {
    if (!this.ctx) return;
    this.chase += (chase - this.chase) * Math.min(1, dt * 2);
    this.chaseGain.gain.setTargetAtTime(this.chase * 0.07, this.t, 0.1);
    if (terror > 0.02) {
      this.hbT -= dt;
      if (this.hbT <= 0) {
        this.hbT = 1.1 - terror * 0.6;
        const v = 0.15 + terror * 0.55;
        this.tone(55, 'sine', v, 0.01, 0.16, 38); setTimeout(() => this.tone(50, 'sine', v * 0.7, 0.01, 0.18, 35), 190);
      }
    }
  }
}

// ------------------------------------------------------------------ voices
export class Voice {
  ttsOn = true;
  voices: SpeechSynthesisVoice[] = [];
  rec: { start(): void; stop(): void; abort(): void; onresult: ((e: unknown) => void) | null; onerror: ((e: unknown) => void) | null; onend: (() => void) | null; lang: string; interimResults: boolean; continuous: boolean } | null = null;
  listening = false;
  micSupported: boolean;
  onText: ((t: string, final: boolean) => void) | null = null;
  onState: ((s: string) => void) | null = null;
  private finalText = '';

  constructor() {
    const w = window as unknown as { SpeechRecognition?: new () => Voice['rec']; webkitSpeechRecognition?: new () => Voice['rec'] };
    const SR = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    this.micSupported = !!SR;
    if (SR) {
      try {
        const r = new SR()!;
        r.lang = 'en-US'; r.interimResults = true; r.continuous = true;
        r.onresult = (ev: unknown) => {
          const e = ev as { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> };
          let interim = '';
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const res = e.results[i];
            if (res.isFinal) this.finalText += res[0].transcript; else interim += res[0].transcript;
          }
          this.onText?.((this.finalText + interim).trim(), false);
        };
        r.onerror = (ev: unknown) => {
          const err = (ev as { error?: string }).error ?? 'error';
          this.listening = false;
          this.onState?.(err === 'not-allowed' || err === 'service-not-allowed' ? 'blocked' : err === 'no-speech' ? 'nospeech' : err === 'network' ? 'network' : 'error');
        };
        r.onend = () => {
          if (this.listening) { this.listening = false; }
          this.onText?.(this.finalText.trim(), true);
          this.onState?.('idle');
        };
        this.rec = r;
      } catch { this.micSupported = false; }
    }
    if ('speechSynthesis' in window) {
      const load = () => { this.voices = speechSynthesis.getVoices().filter(v => v.lang.startsWith('en')); };
      load(); speechSynthesis.onvoiceschanged = load;
    }
  }

  /** Push-to-talk: listens only while held. */
  startListening() {
    if (!this.rec || this.listening) return;
    this.finalText = '';
    try { this.rec.start(); this.listening = true; this.onState?.('listening'); } catch { this.onState?.('error'); }
  }
  stopListening() {
    if (!this.rec || !this.listening) return;
    this.listening = false;
    try { this.rec.stop(); } catch { /* already stopped */ }
  }

  speak(text: string, v: { pitch: number; rate: number; female: boolean }, fear: number, vol = 1) {
    if (!this.ttsOn || !('speechSynthesis' in window)) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      const pool = this.voices.filter(x => /female|woman|samantha|victoria|karen|zira|susan|moira|tessa|fiona|serena|google uk english female|google us english/i.test(x.name) === v.female);
      const list = pool.length ? pool : this.voices;
      if (list.length) u.voice = list[(Math.round(v.pitch * 100) + (v.female ? 1 : 0)) % list.length];
      u.pitch = Math.max(0.1, Math.min(2, v.pitch + fear * 0.15)); u.rate = Math.max(0.5, Math.min(1.6, v.rate + fear * 0.2)); u.volume = Math.max(0, Math.min(1, vol));
      if (speechSynthesis.speaking && speechSynthesis.pending) speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch { /* speech unavailable */ }
  }
  hush() { try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch { /* ignore */ } }
}
