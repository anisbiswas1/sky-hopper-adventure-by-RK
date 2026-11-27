/**
 * Procedural Web Audio API sound & music engine with overlap throttling.
 */
export class AudioManager {
  constructor(storage) {
    this.storage = storage;
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.musicTimer = null;
    this.rocketHumNode = null;
    this.rocketHumGain = null;
    this.step = 0;
    this._lastPlayed = new Map();
    // Pre-allocated noise buffer for rocket thrust (avoids per-call buffer allocation)
    this._noiseBuffer = null;
  }

  init() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.58;
      this.master.connect(this.ctx.destination);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.16;
      this.musicGain.connect(this.master);

      // Pre-allocate a short noise buffer for rocket thrust sounds
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * 0.1));
      this._noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this._noiseBuffer.getChannelData(0);
      for (let i = 0; i < d.length; i++) {
        d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      }
    } catch {
      this.ctx = null;
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  _canPlay(key, minIntervalMs = 45) {
    if (!this.ctx || !this.storage.data.settings.sfx) return false;
    const now = performance.now();
    const prev = this._lastPlayed.get(key) || 0;
    if (now - prev < minIntervalMs) return false;
    this._lastPlayed.set(key, now);
    return true;
  }

  tone(freq, dur, type = "sine", vol = 0.25, slideTo = null) {
    if (!this.ctx || !this.storage.data.settings.sfx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
    // Disconnect nodes after they stop to allow GC
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
  }

  noise(dur, vol = 0.25) {
    if (!this.ctx || !this.storage.data.settings.sfx) return;
    const t = this.ctx.currentTime;
    // Reuse pre-allocated buffer instead of creating a new one each call
    const buf = this._noiseBuffer;
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    const f = this.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 1200;
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + dur);
    src.onended = () => {
      src.disconnect();
      f.disconnect();
      g.disconnect();
    };
  }

  click() {
    if (!this._canPlay("click", 40)) return;
    this.tone(320, 0.05, "square", 0.1, 220);
  }

  jump() {
    if (!this._canPlay("jump", 60)) return;
    this.tone(420, 0.16, "sine", 0.24, 740);
  }

  doubleJump() {
    if (!this._canPlay("doubleJump", 60)) return;
    this.tone(620, 0.18, "triangle", 0.25, 1020);
  }

  land() {
    if (!this._canPlay("land", 80)) return;
    this.tone(190, 0.08, "sine", 0.16, 110);
  }

  coin() {
    if (!this._canPlay("coin", 35)) return;
    this.tone(880, 0.07, "square", 0.15, 1320);
    this.tone(1320, 0.09, "square", 0.12);
  }

  power() {
    if (!this._canPlay("power", 100)) return;
    this.tone(520, 0.12, "sawtooth", 0.16, 1040);
    this.tone(1040, 0.14, "sine", 0.16);
  }

  shield() {
    if (!this._canPlay("shield", 120)) return;
    this.tone(440, 0.15, "triangle", 0.2, 880);
  }

  rocketActivate() {
    if (!this._canPlay("rocketAct", 200)) return;
    this.noise(0.3, 0.28);
    [330, 495, 660, 990].forEach((f, i) => {
      setTimeout(() => this.tone(f, 0.16, "sawtooth", 0.15), i * 60);
    });
  }

  rocketThrust() {
    if (!this._canPlay("rocketThrust", 110)) return;
    this.noise(0.09, 0.1);
    this.tone(140, 0.09, "triangle", 0.08, 190);
  }

  rocketEnergy() {
    if (!this._canPlay("rocketEnergy", 40)) return;
    this.tone(740, 0.09, "triangle", 0.18, 1480);
  }

  perfect() {
    if (!this._canPlay("perfect", 120)) return;
    this.tone(660, 0.08, "triangle", 0.2, 990);
    this.tone(990, 0.12, "triangle", 0.18, 1480);
  }

  hit() {
    if (!this._canPlay("hit", 120)) return;
    this.noise(0.24, 0.36);
    this.tone(160, 0.28, "sawtooth", 0.26, 55);
  }

  over() {
    if (!this._canPlay("over", 300)) return;
    [523, 415, 349, 262].forEach((f, i) => {
      setTimeout(() => this.tone(f, 0.28, "triangle", 0.22), i * 130);
    });
  }

  levelUp() {
    if (!this._canPlay("levelUp", 250)) return;
    [523, 659, 784, 1046].forEach((f, i) => {
      setTimeout(() => this.tone(f, 0.16, "square", 0.15), i * 85);
    });
  }

  unlock() {
    if (!this._canPlay("unlock", 200)) return;
    [523, 659, 784, 1046, 1318].forEach((f, i) => {
      setTimeout(() => this.tone(f, 0.18, "triangle", 0.2), i * 80);
    });
  }

  reward() {
    if (!this._canPlay("reward", 150)) return;
    [659, 784, 988, 1318].forEach((f, i) => {
      setTimeout(() => this.tone(f, 0.18, "triangle", 0.2), i * 100);
    });
  }

  startMusic() {
    if (!this.ctx || !this.storage.data.settings.music || this.musicTimer) return;
    const scale = [261.6, 329.6, 392.0, 523.3, 392.0, 329.6];
    const bass = [130.8, 130.8, 174.6, 196.0];
    this.step = 0;
    const beat = () => {
      if (!this.storage.data.settings.music || !this.ctx) return;
      const f = scale[this.step % scale.length];
      this._mnote(f, 0.34, "triangle", 0.45);
      if (this.step % 2 === 0) {
        this._mnote(bass[(this.step / 2) % bass.length], 0.38, "sine", 0.55);
      }
      this.step++;
    };
    beat();
    this.musicTimer = setInterval(beat, 300);
  }

  _mnote(freq, dur, type, vol) {
    if (!this.ctx || !this.musicGain) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol * 0.2, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this.musicGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  stopMusic() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }
}

