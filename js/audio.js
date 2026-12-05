// Звуковой движок: всё синтезируется в браузере (Web Audio), без файлов.
// Мягкие тембры (калимба, колокольчики, тёплые пэды) + общая реверберация.

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const PENTA = [0, 2, 4, 7, 9];

// Аккорды фоновой музыки: [бас, ноты пэда]
const PROG_A = [
  [48, [60, 64, 67, 71]], // Cmaj7
  [45, [57, 60, 64, 67]], // Am7
  [41, [57, 60, 64, 65]], // Fmaj7
  [43, [59, 62, 64, 67]], // G6
];
const PROG_B = [
  [41, [57, 60, 64, 65]], // Fmaj7
  [40, [55, 59, 62, 64]], // Em7
  [38, [57, 60, 62, 65]], // Dm7
  [43, [59, 62, 65, 67]], // G7
];

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.musicVol = 0.5;
    this.sfxVol = 0.8;
    this.streak = 0;
    this.lastBoard = 0;
    this.ambience = 'birds';
  }

  start() {
    if (this.ctx) {
      if (this.ctx.state !== 'running') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = (this.ctx = new AC());

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 14; comp.ratio.value = 3;
    comp.attack.value = 0.01; comp.release.value = 0.3;
    comp.connect(ctx.destination);

    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(comp);

    // реверберация «комната-сад»
    this.verb = ctx.createConvolver();
    this.verb.buffer = this._impulse(3.2, 2.4);
    const verbTone = ctx.createBiquadFilter();
    verbTone.type = 'lowpass'; verbTone.frequency.value = 5200;
    this.verb.connect(verbTone);
    verbTone.connect(this.master);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.sfxVol;
    this.sfxBus.connect(this.master);
    const sfxSend = ctx.createGain(); sfxSend.gain.value = 0.32;
    this.sfxBus.connect(sfxSend); sfxSend.connect(this.verb);

    // «сухая» шина для чпоков: почти без эха — звук плотный и сочный
    this.sfxDry = ctx.createGain();
    this.sfxDry.gain.value = this.sfxVol;
    this.sfxDry.connect(this.master);
    const drySend = ctx.createGain(); drySend.gain.value = 0.07;
    this.sfxDry.connect(drySend); drySend.connect(this.verb);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicVol * 0.9;
    this.musicBus.connect(this.master);
    const musSend = ctx.createGain(); musSend.gain.value = 0.55;
    this.musicBus.connect(musSend); musSend.connect(this.verb);

    this.ambBus = ctx.createGain();
    this.ambBus.gain.value = this.musicVol * 0.9;
    this.ambBus.connect(this.master);
    const ambSend = ctx.createGain(); ambSend.gain.value = 0.4;
    this.ambBus.connect(ambSend); ambSend.connect(this.verb);

    // белый шум для шорохов
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend(); else this.ctx.resume();
    });

    this.startMusic();
    this._ambLoop();
    this._water();
  }

  get now() { return this.ctx.currentTime; }
  get ok() { return !!this.ctx; }

  setMusicVol(v) {
    this.musicVol = v;
    if (!this.ctx) return;
    this.musicBus.gain.setTargetAtTime(v * 0.9, this.now, 0.1);
    this.ambBus.gain.setTargetAtTime(v * 0.9, this.now, 0.1);
  }
  setSfxVol(v) {
    this.sfxVol = v;
    if (!this.ctx) return;
    this.sfxBus.gain.setTargetAtTime(v, this.now, 0.05);
    this.sfxDry.gain.setTargetAtTime(v, this.now, 0.05);
  }
  setAmbience(kind) { this.ambience = kind; }

  _impulse(seconds, decay) {
    const ctx = this.ctx, rate = ctx.sampleRate, n = Math.floor(rate * seconds);
    const buf = ctx.createBuffer(2, n, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
    }
    return buf;
  }

  // ---------- примитивы ----------
  _out(dest, pan) {
    const g = this.ctx.createGain();
    if (pan) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p); p.connect(dest);
    } else g.connect(dest);
    return g;
  }

  _tone(type, freq, t, attack, peak, decay, dest, freqEnd, endTime) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + (endTime || attack + decay));
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + attack + decay + 0.05);
    return o;
  }

  _noise(t, dur, type, freq, q, peak, attack, dest, freqEnd) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  // калимба: чистый тон + короткий «звон язычка»
  kalimba(freq, t, vol = 0.22, dest = this.sfxBus, pan = 0) {
    const out = this._out(dest, pan);
    this._tone('sine', freq, t, 0.002, vol, 1.5, out);
    this._tone('sine', freq * 2.01, t, 0.003, vol * 0.13, 0.4, out);
    this._tone('sine', freq * 5.95, t, 0.001, vol * 0.16, 0.08, out);
  }

  // колокольчик
  bell(freq, t, vol = 0.12, dest = this.sfxBus, pan = 0) {
    const out = this._out(dest, pan);
    this._tone('sine', freq, t, 0.002, vol, 2.2, out);
    this._tone('sine', freq * 2.76, t, 0.002, vol * 0.3, 0.9, out);
    this._tone('sine', freq * 5.4, t, 0.001, vol * 0.1, 0.3, out);
  }

  // «чпок»: пузырёк — быстрый взлёт высоты + щелчок + мягкий удар снизу
  pop(f, t, vol = 0.3, pan = 0, dest = this.sfxDry) {
    const ctx = this.ctx;
    const out = this._out(dest, pan);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f * 0.5, t);
    o.frequency.exponentialRampToValueAtTime(f * 1.4, t + 0.03);
    o.frequency.exponentialRampToValueAtTime(f * 1.15, t + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(vol * 0.25, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + 0.14);
    // щелчок губ
    this._noise(t, 0.018, 'bandpass', 2600 + f, 1.4, vol * 0.45, 0.001, out);
    // упругий низ
    this._tone('sine', f * 0.42, t, 0.002, vol * 0.45, 0.06, out, f * 0.28, 0.05);
  }

  // ---------- игровые звуки ----------
  click() {
    if (!this.ok) return;
    const t = this.now;
    this._tone('sine', 1100, t, 0.002, 0.08, 0.05, this.sfxBus, 900);
    this._tone('triangle', 2200, t, 0.001, 0.025, 0.03, this.sfxBus);
  }

  tap() {
    if (!this.ok) return;
    const t = this.now;
    this.pop(520, t, 0.3);
    this.engine(t, 0.7);
  }

  engine(t, dur = 0.7, vol = 0.08) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(46, t);
    o.frequency.exponentialRampToValueAtTime(78, t + dur * 0.7);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 280; f.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + dur + 0.05);
  }

  bump() {
    if (!this.ok) return;
    const t = this.now;
    this._tone('sine', 210, t, 0.002, 0.3, 0.18, this.sfxBus, 105, 0.12);
    this._noise(t, 0.05, 'bandpass', 900, 1.2, 0.1, 0.002, this.sfxBus);
  }

  brake() {
    if (!this.ok) return;
    const t = this.now;
    this._noise(t, 0.45, 'highpass', 3200, 0.7, 0.045, 0.03, this.sfxBus);
    this._tone('sine', 95, t, 0.005, 0.1, 0.14, this.sfxBus);
  }

  board() {
    if (!this.ok) return;
    const t = this.now;
    if (t - this.lastBoard > 1.4) this.streak = 0;
    this.lastBoard = t;
    const i = this.streak++;
    const step = i % 10;
    // серия посадок поднимается «лесенкой» чпоков
    const midi = 67 + Math.floor(step / 5) * 12 + PENTA[step % 5];
    const f = mtof(midi) * (0.98 + Math.random() * 0.04);
    this.pop(f, t, 0.32, (Math.random() - 0.5) * 0.5);
  }

  full() {
    if (!this.ok) return;
    const t = this.now;
    [72, 76, 79, 84].forEach((m, i) => this.pop(mtof(m), t + i * 0.07, 0.26, -0.3 + i * 0.2));
    this.horn(t + 0.4);
  }

  vip() {
    if (!this.ok) return;
    const t = this.now;
    this.pop(mtof(84), t, 0.25);
    this.pop(mtof(91), t + 0.07, 0.22);
    this.bell(mtof(103), t + 0.12, 0.04);
  }

  combo(n) {
    if (!this.ok) return;
    const t = this.now;
    const base = 72 + Math.min(n, 5) * 2;
    [0, 4, 7, 12, 16].forEach((d, i) => this.pop(mtof(base + d), t + i * 0.05, 0.22, -0.4 + i * 0.2));
  }

  land() {
    if (!this.ok) return;
    const t = this.now;
    this._tone('sine', 140, t, 0.003, 0.18, 0.12, this.sfxDry, 70, 0.1);
    this._noise(t, 0.06, 'lowpass', 600, 1, 0.05, 0.003, this.sfxDry);
  }

  // лёд: стеклянный «динь», треск и звон
  iceTick() {
    if (!this.ok) return;
    const t = this.now;
    this._tone('sine', 2093, t, 0.001, 0.07, 0.25, this.sfxBus);
    this._tone('sine', 3136, t + 0.03, 0.001, 0.04, 0.2, this.sfxBus);
  }
  iceClink() {
    if (!this.ok) return;
    const t = this.now;
    this._noise(t, 0.04, 'highpass', 5000, 1, 0.08, 0.001, this.sfxDry);
    this._tone('sine', 2637, t, 0.001, 0.08, 0.18, this.sfxBus);
    this._tone('sine', 1760, t + 0.05, 0.001, 0.05, 0.2, this.sfxBus);
  }
  iceCrack() {
    if (!this.ok) return;
    const t = this.now;
    for (let i = 0; i < 6; i++) this._noise(t + i * 0.035 + Math.random() * 0.02, 0.05, 'bandpass', 2500 + Math.random() * 3000, 2, 0.1, 0.001, this.sfxDry);
    [96, 100, 103, 108].forEach((m, i) => this._tone('sine', mtof(m), t + 0.1 + i * 0.05, 0.001, 0.05, 0.35, this.sfxBus));
    this.pop(mtof(79), t + 0.05, 0.2);
  }
  lockClank() {
    if (!this.ok) return;
    const t = this.now;
    this._tone('square', 180, t, 0.002, 0.05, 0.08, this.sfxDry, 120);
    this._noise(t, 0.08, 'bandpass', 3200, 6, 0.12, 0.001, this.sfxDry);
    this._tone('sine', 1250, t + 0.02, 0.001, 0.05, 0.15, this.sfxBus);
  }
  keyFly() {
    if (!this.ok) return;
    const t = this.now;
    this._noise(t, 0.8, 'bandpass', 800, 3, 0.04, 0.2, this.sfxBus, 3000);
    [72, 76, 79, 84].forEach((m, i) => this.pop(mtof(m + 12), t + 0.12 + i * 0.12, 0.12));
  }

  // кошачье мурчание
  purr() {
    if (!this.ok) return;
    const ctx = this.ctx, t = this.now, dur = 1.8;
    const s = ctx.createBufferSource();
    s.buffer = this.noise; s.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 260; f.Q.value = 3;
    const am = ctx.createGain();
    am.gain.value = 0;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 24;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.5;
    lfo.connect(lfoGain); lfoGain.connect(am.gain);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.5, t + 0.25);
    env.gain.setValueAtTime(0.5, t + dur - 0.5);
    env.gain.linearRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(am); am.connect(env); env.connect(this.sfxDry);
    s.start(t); lfo.start(t);
    s.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
  }

  // тихое «мррп»
  meow() {
    if (!this.ok) return;
    const ctx = this.ctx, t = this.now;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(420, t);
    o.frequency.linearRampToValueAtTime(700, t + 0.12);
    o.frequency.linearRampToValueAtTime(520, t + 0.3);
    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass'; f1.Q.value = 4;
    f1.frequency.setValueAtTime(900, t);
    f1.frequency.linearRampToValueAtTime(1500, t + 0.12);
    f1.frequency.linearRampToValueAtTime(1000, t + 0.3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    o.connect(f1); f1.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + 0.36);
  }

  peep() {
    if (!this.ok) return;
    this.pop(mtof(88 + Math.floor(Math.random() * 5)), this.now, 0.16);
  }

  horn(t) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 1300; f.Q.value = 0.8;
    f.connect(this.sfxBus);
    for (const off of [0, 0.17]) {
      this._tone('square', 392, t + off, 0.012, 0.035, 0.11, f);
      this._tone('square', 494, t + off, 0.012, 0.03, 0.11, f);
    }
  }

  depart() {
    if (!this.ok) return;
    const t = this.now;
    this._noise(t, 1.0, 'bandpass', 300, 1.5, 0.05, 0.25, this.sfxBus, 1400);
    this.engine(t, 1.2, 0.07);
  }

  noSpace() {
    if (!this.ok) return;
    const t = this.now;
    this._tone('triangle', 330, t, 0.01, 0.16, 0.14, this.sfxBus);
    this._tone('triangle', 262, t + 0.16, 0.01, 0.16, 0.2, this.sfxBus);
  }

  reveal() {
    if (!this.ok) return;
    const t = this.now;
    this.pop(mtof(79), t, 0.22);
    this.pop(mtof(86), t + 0.08, 0.2);
  }

  fly() {
    if (!this.ok) return;
    const t = this.now;
    this._noise(t, 1.1, 'bandpass', 500, 2, 0.06, 0.3, this.sfxBus, 2400);
    [72, 76, 79, 84, 88].forEach((m, i) => this.bell(mtof(m + 12), t + 0.1 + i * 0.12, 0.05, this.sfxBus, -0.4 + i * 0.2));
    // мягкий «вертолётный» пульс
    for (let i = 0; i < 9; i++) this._noise(t + i * 0.1, 0.07, 'lowpass', 400, 1, 0.05, 0.01, this.sfxBus);
  }

  shuffle() {
    if (!this.ok) return;
    const t = this.now;
    for (let i = 0; i < 7; i++) this._tone('sine', 700 + i * 90, t + i * 0.05, 0.002, 0.09, 0.06, this.sfxBus);
    this.bell(mtof(96), t + 0.4, 0.06);
  }

  unlock() {
    if (!this.ok) return;
    const t = this.now;
    this._tone('triangle', 1400, t, 0.002, 0.08, 0.06, this.sfxBus);
    this._tone('triangle', 1900, t + 0.07, 0.002, 0.08, 0.08, this.sfxBus);
    [79, 84, 88].forEach((m, i) => this.bell(mtof(m), t + 0.15 + i * 0.09, 0.07));
  }

  coin() {
    if (!this.ok) return;
    const t = this.now;
    this.pop(mtof(88), t, 0.18);
    this.bell(mtof(100), t + 0.03, 0.035);
  }

  levelStart() {
    if (!this.ok) return;
    const t = this.now;
    this.kalimba(mtof(79), t, 0.14);
    this.kalimba(mtof(84), t + 0.16, 0.14);
  }

  win() {
    if (!this.ok) return;
    const t = this.now;
    // тёплый аккорд
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 1800;
    f.connect(this.sfxBus);
    [60, 64, 67, 71, 74].forEach((m) => {
      this._tone('triangle', mtof(m), t, 0.35, 0.05, 3.0, f);
      this._tone('sine', mtof(m + 12), t, 0.5, 0.02, 2.6, f);
    });
    // каскад колокольчиков
    const seq = [72, 74, 76, 79, 81, 84, 86, 88, 91, 96];
    seq.forEach((m, i) => this.bell(mtof(m + 12), t + 0.15 + i * 0.085, 0.07, this.sfxBus, -0.6 + i * 0.13));
  }

  lose() {
    if (!this.ok) return;
    const t = this.now;
    [79, 76, 74, 72].forEach((m, i) => this.kalimba(mtof(m), t + i * 0.3, 0.15));
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 1000;
    f.connect(this.sfxBus);
    [57, 60, 64].forEach((m) => this._tone('triangle', mtof(m), t + 0.9, 0.5, 0.04, 2.2, f));
  }

  // Вибрация. Android — navigator.vibrate (короткие импульсы телефоны часто «глотают»,
  // поэтому делаем их длиннее). iPhone не умеет vibrate, но на iOS 18+ даёт
  // тактильный отклик при переключении системного свитча — используем его.
  vibrate(ms) {
    if (!this.vib) return;
    if (typeof navigator.vibrate === 'function') {
      const p = Array.isArray(ms) ? ms.map((v, i) => (i % 2 === 0 ? Math.max(28, v * 1.6) : v)) : Math.max(30, ms * 2);
      try { navigator.vibrate(p); } catch (e) {}
      return;
    }
    const pulses = Array.isArray(ms) ? Math.ceil(ms.length / 2) : 1;
    // первый «тик» — синхронно, прямо внутри жеста пользователя
    this._iosTick();
    for (let i = 1; i < pulses; i++) setTimeout(() => this._iosTick(), i * 90);
  }
  // Свежий скрытый свитч на каждый тик (как в библиотеке ios-haptics):
  // клик по label переключает <input switch>, и iOS отвечает тактильным откликом.
  _iosTick() {
    const now = performance.now();
    if (now - (this._lastTick || 0) < 40) return;
    this._lastTick = now;
    try {
      const l = document.createElement('label');
      l.setAttribute('aria-hidden', 'true');
      l.style.display = 'none';
      const i = document.createElement('input');
      i.type = 'checkbox';
      i.setAttribute('switch', '');
      l.appendChild(i);
      document.head.appendChild(l);
      l.click();
      document.head.removeChild(l);
    } catch (e) {}
  }

  // ---------- фоновая музыка (генеративный lo-fi эмбиент) ----------
  startMusic() {
    const bpm = 66;
    this.beatDur = 60 / bpm;
    this.beat = 0;
    this.nextT = this.now + 0.4;
    this.musicTimer = setInterval(() => this._sched(), 120);
    this._sched();
  }

  _sched() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    while (this.nextT < this.now + 0.6) {
      this._beat(this.beat, this.nextT);
      this.nextT += this.beatDur;
      this.beat++;
    }
  }

  _beat(b, t) {
    const bd = this.beatDur;
    const cycle = Math.floor(b / 32);
    const prog = cycle % 2 === 0 ? PROG_A : PROG_B;
    const [bass, pad] = prog[Math.floor(b / 8) % 4];
    const inChord = b % 8;

    if (inChord === 0) this._pad(pad, t, bd * 8);
    if (inChord === 0) this._bass(bass, t, 0.13);
    if (inChord === 4) this._bass(bass + (Math.random() < 0.5 ? 7 : 0), t, 0.08);
    if (inChord === 6 && Math.random() < 0.4) this._bass(bass + 12, t + bd * 0.5, 0.05);

    // мягкая «бочка» и шелест — еле слышный ритм
    if (inChord % 4 === 0) this._tone('sine', 70, t, 0.005, 0.07, 0.25, this.musicBus, 45);
    if (Math.random() < 0.75) this._noise(t + bd * 0.5, 0.06, 'highpass', 7000, 0.7, 0.012, 0.005, this.musicBus);

    // капли калимбы
    for (const half of [0, 0.5]) {
      if (Math.random() < 0.3) {
        const pool = pad.map((m) => m + 12).concat(pad.map((m) => m + 24));
        const m = pool[Math.floor(Math.random() * pool.length)];
        this.kalimba(mtof(m), t + half * bd, 0.05 + Math.random() * 0.04, this.musicBus, (Math.random() - 0.5) * 0.8);
      }
    }
  }

  _pad(notes, t, dur) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 850; f.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + 1.8);
    g.gain.setValueAtTime(1, t + dur - 0.3);
    g.gain.linearRampToValueAtTime(0, t + dur + 1.6);
    f.connect(g); g.connect(this.musicBus);
    for (const m of notes) {
      for (const det of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.value = mtof(m);
        o.detune.value = det;
        const og = ctx.createGain();
        og.gain.value = 0.022;
        o.connect(og); og.connect(f);
        o.start(t); o.stop(t + dur + 1.7);
      }
    }
  }

  _bass(m, t, vol) {
    const ctx = this.ctx;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 400;
    f.connect(this.musicBus);
    this._tone('sine', mtof(m), t, 0.02, vol, 1.8, f);
    this._tone('triangle', mtof(m), t, 0.02, vol * 0.25, 0.8, f);
  }

  // ---------- окружение: птички днём, сверчки вечером ----------
  _ambLoop() {
    const next = 5 + Math.random() * 10;
    setTimeout(() => {
      if (this.ctx && this.ctx.state === 'running') {
        if (this.ambience === 'birds') this._bird();
        else if (this.ambience === 'crickets') this._crickets();
      }
      this._ambLoop();
    }, next * 1000);
  }

  // тихое журчание фонтанчика: шум через полосовой фильтр + редкие «бульки»
  _water() {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noise; s.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.6;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
    const g = ctx.createGain(); g.gain.value = 0.011;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.23;
    const lg = ctx.createGain(); lg.gain.value = 0.004;
    lfo.connect(lg); lg.connect(g.gain); lfo.start();
    s.connect(bp); bp.connect(lp); lp.connect(g); g.connect(this._out(this.ambBus, 0.35));
    s.start();
    const plips = () => {
      if (this.ctx.state === 'running') this._plip(this.now, 0.012 + Math.random() * 0.01, 0.2 + Math.random() * 0.4, this.ambBus);
      setTimeout(plips, 500 + Math.random() * 1600);
    };
    plips();
  }
  _plip(t, vol, pan, dest) {
    const f = 700 + Math.random() * 900;
    this._tone('sine', f, t, 0.004, vol, 0.07, this._out(dest, pan), f * 2.1);
  }
  // плеск, когда нажимаешь на фонтан
  splash() {
    if (!this.ok) return;
    const t = this.now;
    this._noise(t, 0.5, 'lowpass', 2600, 0.7, 0.07, 0.01, this.sfxBus, 700);
    for (let i = 0; i < 7; i++) this._plip(t + 0.04 + i * 0.05 + Math.random() * 0.03, 0.05, Math.random() - 0.5, this.sfxDry);
  }
  // колокольчик над дверью цветочного ларька
  chime() {
    if (!this.ok) return;
    const t = this.now;
    [1568, 1976, 2349, 2637].forEach((f, i) => this.bell(f, t + i * 0.07, 0.07, this.sfxBus, (i - 1.5) * 0.3));
  }

  _bird() {
    const t = this.now;
    const pan = Math.random() * 1.6 - 0.8;
    const out = this._out(this.ambBus, pan);
    const n = 2 + Math.floor(Math.random() * 3);
    const base = 2600 + Math.random() * 1200;
    for (let i = 0; i < n; i++) {
      const s = t + i * (0.11 + Math.random() * 0.05);
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(base, s);
      o.frequency.exponentialRampToValueAtTime(base * 1.45, s + 0.05);
      o.frequency.exponentialRampToValueAtTime(base * 1.05, s + 0.09);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, s);
      g.gain.linearRampToValueAtTime(0.022, s + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, s + 0.1);
      o.connect(g); g.connect(out);
      o.start(s); o.stop(s + 0.12);
    }
  }

  _crickets() {
    const t = this.now;
    const out = this._out(this.ambBus, Math.random() * 1.4 - 0.7);
    for (let k = 0; k < 3; k++) {
      for (let i = 0; i < 4; i++) {
        const s = t + k * 0.5 + i * 0.045;
        this._tone('sine', 4400, s, 0.005, 0.008, 0.03, out);
      }
    }
  }
}
