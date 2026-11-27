/* ============================================================
   SKY HOPPER ADVENTURE — script.js
   Vanilla JS · Canvas · WebAudio · No libraries · Offline
   ------------------------------------------------------------
   Architecture:
     1. Utils & DOM helpers
     2. Storage (localStorage wrapper)
     3. Audio engine (procedural SFX + music)
     4. Game data (skins, achievements, config)
     5. Particle system (pooled)
     6. Game world (player, obstacles, coins, powerups, parallax)
     7. Game loop (fixed-timestep-ish, delta capped)
     8. UI / screen manager & all menus
     9. Boot
   ============================================================ */
(function () {
  "use strict";

  /* ========================================================
     1. UTILS & DOM HELPERS
     ======================================================== */
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);
  const randInt = (a, b) => Math.floor(rand(a, b + 1));
  const choice = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const now = () => performance.now();

  /* ========================================================
     2. STORAGE — safe localStorage wrapper
     ======================================================== */
  const createDefaultData = () => ({
    best: 0,
    coins: 0,
    totalGames: 0,
    totalCoins: 0,
    maxCombo: 0,
    skin: "chick",
    owned: ["chick"],
    settings: { sfx: true, music: true, vibe: true, dark: true },
    daily: { last: 0, streak: 0 },
    spin: { last: 0 },
    achievements: {},
  });

  const Store = {
    key: "skyhopper_v1",
    data: createDefaultData(),
    load() {
      try {
        const raw = localStorage.getItem(this.key);
        if (raw) {
          const saved = JSON.parse(raw);
          const defaults = createDefaultData();
          const parsed = saved && typeof saved === "object" ? saved : {};
          this.data = {
            ...defaults,
            ...parsed,
            settings: { ...defaults.settings, ...(parsed.settings && typeof parsed.settings === "object" ? parsed.settings : {}) },
            daily: { ...defaults.daily, ...(parsed.daily && typeof parsed.daily === "object" ? parsed.daily : {}) },
            spin: { ...defaults.spin, ...(parsed.spin && typeof parsed.spin === "object" ? parsed.spin : {}) },
            owned: Array.isArray(parsed.owned) ? parsed.owned : defaults.owned,
            achievements: parsed.achievements && typeof parsed.achievements === "object" ? parsed.achievements : defaults.achievements,
          };
        } else {
          this.data = createDefaultData();
        }
      } catch (e) {
        this.data = createDefaultData();
      }
      return this.data;
    },
    save() {
      try { localStorage.setItem(this.key, JSON.stringify(this.data)); }
      catch (e) { /* storage full / disabled — ignore */ }
    },
    reset() {
      try { localStorage.removeItem(this.key); } catch (e) { }
      this.data = createDefaultData();
    },
  };

  /* ========================================================
     3. AUDIO ENGINE — all sound generated procedurally
     ======================================================== */
  const Audio = {
    ctx: null,
    master: null,
    musicGain: null,
    musicTimer: null,
    step: 0,
    init() {
      if (this.ctx) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.6;
        this.master.connect(this.ctx.destination);
        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = 0.18;
        this.musicGain.connect(this.master);
      } catch (e) { this.ctx = null; }
    },
    // Must be called from a user gesture on mobile
    resume() { if (this.ctx && this.ctx.state === "suspended") this.ctx.resume(); },

    // Generic tone helper
    tone(freq, dur, type = "sine", vol = 0.3, slideTo = null) {
      if (!this.ctx || !Store.data.settings.sfx) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); g.connect(this.master);
      osc.start(t); osc.stop(t + dur + 0.02);
    },
    noise(dur, vol = 0.3) {
      if (!this.ctx || !Store.data.settings.sfx) return;
      const t = this.ctx.currentTime;
      const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * dur, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      const src = this.ctx.createBufferSource(); src.buffer = buf;
      const g = this.ctx.createGain(); g.gain.value = vol;
      const f = this.ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 1200;
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t);
    },

    // Named SFX
    jump() { this.tone(420, 0.18, "sine", 0.25, 720); },
    doubleJump() { this.tone(620, 0.18, "triangle", 0.25, 980); },
    coin() { this.tone(880, 0.08, "square", 0.2, 1320); this.tone(1320, 0.1, "square", 0.15); },
    power() { this.tone(520, 0.12, "sawtooth", 0.2, 1040); this.tone(1040, 0.14, "sine", 0.18); },
    land() { this.tone(200, 0.09, "sine", 0.18, 120); },
    perfect() { this.tone(660, 0.08, "triangle", 0.22, 990); this.tone(990, 0.12, "triangle", 0.2, 1480); },
    hit() { this.noise(0.25, 0.4); this.tone(160, 0.3, "sawtooth", 0.3, 60); },
    over() { [523, 415, 349, 262].forEach((f, i) => setTimeout(() => this.tone(f, 0.3, "triangle", 0.25), i * 140)); },
    levelUp() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.18, "square", 0.2), i * 90)); },
    click() { this.tone(300, 0.05, "square", 0.12, 200); },
    reward() { [659, 784, 988, 1318].forEach((f, i) => setTimeout(() => this.tone(f, 0.2, "triangle", 0.22), i * 110)); },

    // Simple looping background music (arpeggio)
    startMusic() {
      if (!this.ctx || !Store.data.settings.music || this.musicTimer) return;
      const scale = [261.6, 329.6, 392.0, 523.3, 392.0, 329.6];
      const bass = [130.8, 130.8, 174.6, 196.0];
      this.step = 0;
      const beat = () => {
        if (!Store.data.settings.music) return;
        const t = this.ctx.currentTime;
        const f = scale[this.step % scale.length];
        this._mnote(f, 0.35, "triangle", 0.5);
        if (this.step % 2 === 0) this._mnote(bass[(this.step / 2) % bass.length], 0.4, "sine", 0.6);
        this.step++;
      };
      beat();
      this.musicTimer = setInterval(beat, 300);
    },
    _mnote(freq, dur, type, vol) {
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type; osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol * 0.2, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); g.connect(this.musicGain);
      osc.start(t); osc.stop(t + dur + 0.02);
    },
    stopMusic() { if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; } },
  };

  /* ========================================================
     4. GAME DATA
     ======================================================== */
  const SKINS = [
    { id: "chick", name: "Chick", emoji: "🐣", price: 0, color: "#ffd93b", feature: "beak" },
    { id: "penguin", name: "Penguin", emoji: "🐧", price: 150, color: "#3a3f52", feature: "beak" },
    { id: "frog", name: "Frog", emoji: "🐸", price: 200, color: "#5ecb5e", feature: "none" },
    { id: "cat", name: "Cat", emoji: "🐱", price: 300, color: "#f6a26b", feature: "ears" },
    { id: "robot", name: "Robot", emoji: "🤖", price: 500, color: "#9fb3c8", feature: "antenna" },
    { id: "unicorn", name: "Unicorn", emoji: "🦄", price: 800, color: "#e79bff", feature: "horn" },
    { id: "dragon", name: "Dragon", emoji: "🐉", price: 1200, color: "#43d17a", feature: "horns" },
    { id: "alien", name: "Alien", emoji: "👽", price: 2000, color: "#7c4dff", feature: "antenna" },
  ];

  const ACHIEVEMENTS = [
    { id: "first", ico: "🐣", name: "First Hop", desc: "Play your first game", test: (d) => d.totalGames >= 1 },
    { id: "score100", ico: "⭐", name: "Getting Good", desc: "Score 100 in one run", test: (d) => d.best >= 100 },
    { id: "score500", ico: "🌟", name: "Sky Master", desc: "Score 500 in one run", test: (d) => d.best >= 500 },
    { id: "coin100", ico: "🪙", name: "Coin Collector", desc: "Collect 100 coins total", test: (d) => d.totalCoins >= 100 },
    { id: "coin500", ico: "💰", name: "Rich Hopper", desc: "Collect 500 coins total", test: (d) => d.totalCoins >= 500 },
    { id: "combo10", ico: "🔥", name: "Combo King", desc: "Reach a x10 combo", test: (d) => d.maxCombo >= 10 },
    { id: "games10", ico: "🎮", name: "Dedicated", desc: "Play 10 games", test: (d) => d.totalGames >= 10 },
    { id: "skins3", ico: "🎨", name: "Fashionista", desc: "Own 3 skins", test: (d) => d.owned.length >= 3 },
  ];

  // Central tunable config
  const CFG = {
    gravity: 2400,
    jumpV: 820,
    doubleJumpV: 760,
    baseSpeed: 300,
    speedGrowth: 5.5,     // px/s added per second
    maxSpeed: 720,
    groundH: 90,          // ground height from bottom (logical)
    lives: 3,
    coinValue: 1,
    magnetRadius: 150,
    powerDuration: 6,     // seconds
    keysAppearAtLife: 1,   // keys start spawning when lives <= this
    keysForLife: 3,        // collect this many keys -> +1 life
    rocketDuration: 15,    // seconds in the bonus dimension
    soulValue: 5,          // coins granted per soul
  };

  /* ========================================================
     5. PARTICLE SYSTEM (object pool — no GC churn)
     ======================================================== */
  const Particles = {
    pool: [],
    active: [],
    max: 220,
    init() {
      for (let i = 0; i < this.max; i++) {
        this.pool.push({ x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 3, color: "#fff", grav: 0, spin: 0, rot: 0, shape: "circle" });
      }
    },
    spawn(x, y, opts) {
      const p = this.pool.pop();
      if (!p) return;
      p.x = x; p.y = y;
      p.vx = opts.vx || 0; p.vy = opts.vy || 0;
      p.life = p.max = opts.life || 0.6;
      p.size = opts.size || 3;
      p.color = opts.color || "#fff";
      p.grav = opts.grav || 0;
      p.spin = opts.spin || 0; p.rot = 0;
      p.shape = opts.shape || "circle";
      this.active.push(p);
    },
    burst(x, y, color, count, spd = 260, shape = "circle") {
      for (let i = 0; i < count; i++) {
        const a = rand(0, Math.PI * 2), s = rand(spd * 0.3, spd);
        this.spawn(x, y, {
          vx: Math.cos(a) * s, vy: Math.sin(a) * s,
          life: rand(0.4, 0.9), size: rand(2, 5), color,
          grav: 900, spin: rand(-10, 10), shape,
        });
      }
    },
    update(dt) {
      for (let i = this.active.length - 1; i >= 0; i--) {
        const p = this.active[i];
        p.life -= dt;
        if (p.life <= 0) { this.active.splice(i, 1); this.pool.push(p); continue; }
        p.vy += p.grav * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.rot += p.spin * dt;
      }
    },
    draw(ctx) {
      for (const p of this.active) {
        const a = clamp(p.life / p.max, 0, 1);
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        if (p.shape === "square") {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.fillRect(-p.size, -p.size, p.size * 2, p.size * 2); ctx.restore();
        } else if (p.shape === "star") {
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.beginPath();
          for (let k = 0; k < 5; k++) {
            const ang = (k / 5) * Math.PI * 2 - Math.PI / 2;
            ctx.lineTo(Math.cos(ang) * p.size * 1.6, Math.sin(ang) * p.size * 1.6);
            const ang2 = ang + Math.PI / 5;
            ctx.lineTo(Math.cos(ang2) * p.size * 0.7, Math.sin(ang2) * p.size * 0.7);
          }
          ctx.closePath(); ctx.fill(); ctx.restore();
        } else {
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    },
    clear() { while (this.active.length) this.pool.push(this.active.pop()); },
  };

  /* ========================================================
     6. GAME WORLD
     ======================================================== */
  const Game = {
    // canvas / sizing
    canvas: null, ctx: null,
    W: 0, H: 0, dpr: 1, ground: 0,

    // runtime state
    state: "menu",           // menu | countdown | playing | paused | over
    mode: "normal",          // normal | rocket
    running: false,
    lastTime: 0,
    speed: CFG.baseSpeed,
    distance: 0,
    score: 0,
    coins: 0,
    lives: CFG.lives,
    combo: 1,
    comboTimer: 0,
    level: 1,
    shake: 0,
    invuln: 0,               // seconds of invulnerability after hit
    // keys for comeback
    keys: 0,
    rocketTime: 0,
    souls: 0,
    soulTimer: 0,
    // powerups
    power: { type: null, time: 0 },
    // spawns
    spawnTimer: 0,
    coinTimer: 0,
    // entities
    player: null,
    obstacles: [],
    coinsArr: [],
    powerups: [],
    soulsArr: [],
    clouds: [],
    mountains: [],
    // perfect landing tracking
    airborneCleared: false,

    /* -------- init / resize -------- */
    init() {
      this.canvas = $("#gameCanvas");
      this.ctx = this.canvas.getContext("2d");
      this.resize();
      window.addEventListener("resize", () => this.resize());
      window.addEventListener("orientationchange", () => setTimeout(() => this.resize(), 200));
    },
    resize() {
      // Cap DPR at 2 for performance on low-end devices
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth, h = window.innerHeight;
      this.W = w; this.H = h;
      this.canvas.width = Math.floor(w * this.dpr);
      this.canvas.height = Math.floor(h * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.ground = h - CFG.groundH;
      if (this.player) this.player.r = this.playerRadius();
    },
    playerRadius() { return clamp(Math.min(this.W, this.H) * 0.045, 18, 34); },

    /* -------- background setup -------- */
    buildBackground() {
      this.clouds = [];
      for (let i = 0; i < 6; i++) {
        this.clouds.push({
          x: rand(0, this.W), y: rand(30, this.H * 0.5),
          s: rand(0.5, 1.3), spd: rand(12, 34),
        });
      }
      this.mountains = [];
      let mx = 0;
      while (mx < this.W + 300) {
        const w = rand(160, 300);
        this.mountains.push({ x: mx, w, h: rand(80, 190) });
        mx += w * 0.7;
      }
      // starfield — only drawn during the rocket bonus dimension
      this.stars = [];
      for (let i = 0; i < 50; i++) {
        this.stars.push({ x: rand(0, this.W), y: rand(0, this.H), r: rand(0.6, 2.2), spd: rand(20, 70) });
      }
    },

    /* -------- reset for a new run -------- */
    reset() {
      this.speed = CFG.baseSpeed;
      this.distance = 0; this.score = 0; this.coins = 0;
      this.lives = CFG.lives; this.combo = 1; this.comboTimer = 0;
      this.level = 1; this.shake = 0; this.invuln = 0;
      this.keys = 0; this.mode = "normal"; this.rocketTime = 0; this.souls = 0; this.soulTimer = 1;
      this.power = { type: null, time: 0 };
      this.spawnTimer = 0.8; this.coinTimer = 0.6;
      this.obstacles.length = 0; this.coinsArr.length = 0; this.powerups.length = 0; this.soulsArr.length = 0;
      this.airborneCleared = false;
      Particles.clear();
      this.buildBackground();
      const r = this.playerRadius();
      this.player = {
        x: this.W * 0.26, y: this.ground - r,
        vy: 0, r, jumps: 0, onGround: true,
        squash: 1, stretch: 1, rot: 0, trail: 0, anim: 0,
      };
      UI.buildLives();
      UI.updateKeys();
      UI.updateHUD();
    },

    /* -------- input: jump -------- */
    jump() {
      if (this.state !== "playing") return;
      const p = this.player;
      if (this.mode === "rocket") {
        p.vy = -540;
        p.stretch = 1.2;
        p.squash = 0.85;
        Audio.jump();
        Particles.burst(p.x, p.y + p.r * 0.6, "#ff9f43", 6, 160);
        return;
      }
      if (p.jumps === 0) {
        p.vy = -CFG.jumpV; p.jumps = 1; p.onGround = false;
        this.airborneCleared = false;
        Audio.jump();
        Haptics.tap(10);
        Particles.burst(p.x, p.y + p.r, "#ffffff", 8, 160);
      } else if (p.jumps === 1) {
        p.vy = -CFG.doubleJumpV; p.jumps = 2;
        Audio.doubleJump();
        Haptics.tap(12);
        // spin flourish on double jump
        Particles.burst(p.x, p.y, this.skinColor(), 12, 220, "star");
      }
      // juicy stretch on jump
      p.stretch = 1.35; p.squash = 0.7;
    },
    skinColor() {
      const s = SKINS.find((k) => k.id === Store.data.skin);
      return s ? s.color : "#ffd93b";
    },
    skinEmoji() {
      const s = SKINS.find((k) => k.id === Store.data.skin);
      return s ? s.emoji : "🐣";
    },
    skinInfo() {
      const s = SKINS.find((k) => k.id === Store.data.skin);
      return s || SKINS[0];
    },

    /* -------- spawn helpers -------- */
    spawnObstacle() {
      const gap = this.player.r * 2;
      const flying = Math.random() < 0.35;
      const h = flying ? rand(30, 46) : rand(36, 70);
      const w = rand(28, 46);
      let y;
      if (flying) {
        // floating obstacle at jump height
        y = this.ground - rand(80, 150) - h;
      } else {
        y = this.ground - h;
      }
      this.obstacles.push({ x: this.W + 40, y, w, h, flying, passed: false, wob: rand(0, 6.28) });
    },
    spawnCoinRun() {
      const count = randInt(3, 6);
      const arc = Math.random() < 0.5;
      const baseY = this.ground - rand(50, 160);
      for (let i = 0; i < count; i++) {
        const y = arc ? baseY - Math.sin((i / (count - 1)) * Math.PI) * 70 : baseY;
        this.coinsArr.push({ x: this.W + 40 + i * 42, y, r: 12, got: false, spin: rand(0, 6.28) });
      }
      // occasionally spawn a powerup
      if (Math.random() < 0.16) {
        let type;
        const roll = Math.random();
        if (this.lives <= CFG.keysAppearAtLife && roll < 0.28) type = "key";
        else if (roll < 0.33) type = "rocket";
        else type = choice(["shield", "magnet", "slow"]);
        this.powerups.push({
          x: this.W + 40 + count * 44, y: this.ground - rand(70, 150),
          r: 16, type, spin: 0, got: false,
        });
      }
    },

    /* -------- collision -------- */
    hitTest(px, py, pr, ox, oy, ow, oh) {
      const cx = clamp(px, ox, ox + ow);
      const cy = clamp(py, oy, oy + oh);
      const dx = px - cx, dy = py - cy;
      return dx * dx + dy * dy < pr * pr;
    },

    /* -------- update world -------- */
    update(dt) {
      // background always animates
      for (const c of this.clouds) {
        c.x -= c.spd * dt;
        if (c.x < -120) { c.x = this.W + 120; c.y = rand(30, this.H * 0.5); }
      }

      // === ROCKET MODE ===
      if (this.state === "playing" && this.mode === "rocket") {
        const p = this.player;
        this.rocketTime -= dt;
        UI.updateRocket(this.rocketTime / CFG.rocketDuration);
        // Move the starfield with delta time so animation speed is frame-rate independent.
        for (const st of this.stars) {
          st.x -= st.spd * dt;
          if (st.x < -4) { st.x = this.W + 4; st.y = rand(0, this.H); }
        }
        // floaty physics (low gravity)
        p.vy += CFG.gravity * 0.22 * dt;
        p.y += p.vy * dt;
        // clamp to screen bounds (can't leave top/bottom)
        if (p.y < p.r + 40) { p.y = p.r + 40; p.vy *= 0.3; }
        if (p.y > this.ground - p.r) { p.y = this.ground - p.r; p.vy *= 0.5; }
        // spawn souls periodically
        this.soulTimer -= dt;
        if (this.soulTimer <= 0) { this.spawnSoul(); this.soulTimer = rand(0.5, 1.1); }
        // move everything (obstacles, coins, powerups/souls) for dodging + collecting
        const slow = this.power.type === "slow" ? 0.55 : 1;
        const move = this.speed * slow * dt;
        for (const o of this.obstacles) { o.x -= move; o.wob += dt * 4; }
        for (const c of this.coinsArr) { c.x -= move; c.spin += dt * 6; }
        for (const u of this.powerups) { u.x -= move; u.spin += dt * 3; }
        for (const s of this.soulsArr) { s.x -= move; s.spin += dt * 5; }
        // move souls and collect
        for (const s of this.soulsArr) {
          if (s.got) continue;
          const dx = p.x - s.x, dy = p.y - s.y;
          if (dx * dx + dy * dy < (p.r + s.r) * (p.r + s.r)) {
            s.got = true;
            this.souls += 1;
            Store.data.coins += CFG.soulValue; Store.data.totalCoins += CFG.soulValue;
            this.addScore(50 * this.combo, s.x, s.y, "✨ +" + (50 * this.combo));
            Audio.reward();
            Particles.burst(s.x, s.y, "#b388ff", 12, 280, "star");
          }
        }
        this.soulsArr = this.soulsArr.filter((s) => !s.got && s.x > -30);
        Particles.update(dt);
        if (this.rocketTime <= 0) { this.endRocket(); return; }
        return; // skip normal update this frame
      }

      if (this.state !== "playing") { Particles.update(dt); return; }

      // === NORMAL MODE ===
      const p = this.player;

      // increase speed & distance
      this.speed = Math.min(CFG.maxSpeed, this.speed + CFG.speedGrowth * dt);
      this.distance += (this.speed * dt) / 10; // 10px ~= 1m
      this.score += this.speed * dt * 0.02;

      // combo decay
      if (this.comboTimer > 0) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0 && this.combo > 1) { this.combo = 1; UI.updateCombo(); }
      }

      // level up by distance
      const lvl = 1 + Math.floor(this.distance / 250);
      if (lvl > this.level) { this.level = lvl; Audio.levelUp(); Haptics.tap(20); UI.toast("Level " + lvl + "! 🚀"); }

      // powerup timer
      if (this.power.type) {
        this.power.time -= dt;
        UI.updatePower(this.power.time / CFG.powerDuration);
        if (this.power.time <= 0) this.power = { type: null, time: 0 };
      }
      if (this.invuln > 0) this.invuln -= dt;

      // player physics
      p.vy += CFG.gravity * dt;
      p.y += p.vy * dt;
      const floor = this.ground - p.r;
      if (p.y >= floor) {
        if (!p.onGround && this.airborneCleared && this.combo < 30) {
          // PERFECT LANDING — cleared an obstacle while airborne, landed clean
          this.awardPerfect();
          this.airborneCleared = false; // fire only once per clean landing
        }
        p.y = floor; p.vy = 0;
        if (!p.onGround) { p.onGround = true; p.jumps = 0; p.squash = 1.3; p.stretch = 0.75; Audio.land(); }
      }
      // squash/stretch easing
      p.squash = lerp(p.squash, 1, dt * 12);
      p.stretch = lerp(p.stretch, 1, dt * 12);
      p.rot = lerp(p.rot, clamp(p.vy / 1400, -0.4, 0.4), dt * 8);
      // run-cycle phase (only while grounded & playing; frozen mid-stride when airborne)
      if (this.state === "playing" && p.onGround) p.anim += dt * (7 + this.speed / 110);
      // trail when airborne
      if (!p.onGround && Math.random() < 0.5) {
        Particles.spawn(p.x - p.r * 0.6, p.y, { vx: -40, vy: rand(-10, 10), life: 0.4, size: rand(2, 4), color: "rgba(255,255,255,.7)", grav: 0 });
      }

      const slow = this.power.type === "slow" ? 0.55 : 1;
      const move = this.speed * slow * dt;

      // spawn logic
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        // ensure spacing: don't spawn if an obstacle is too close to the right edge
        const near = this.obstacles.some((o) => o.x > this.W - 120);
        if (!near) {
          this.spawnObstacle();
          const interval = clamp(1.4 - this.distance / 4000, 0.7, 1.4);
          this.spawnTimer = interval + rand(0, 0.4);
        } else this.spawnTimer = 0.3;
      }
      this.coinTimer -= dt;
      if (this.coinTimer <= 0) { this.spawnCoinRun(); this.coinTimer = rand(1.6, 2.6); }

      // move obstacles
      for (const o of this.obstacles) {
        o.x -= move; o.wob += dt * 4;
        if (!o.passed && o.x + o.w < p.x) {
          o.passed = true; this.airborneCleared = true;
          this.addScore(5 * this.combo, p.x, p.y - p.r, "+" + (5 * this.combo));
        }
        if (this.hitTest(p.x, p.y, p.r * 0.8, o.x, o.y, o.w, o.h)) this.takeHit(o);
      }
      this.obstacles = this.obstacles.filter((o) => o.x + o.w > -20);

      // move coins
      for (const c of this.coinsArr) {
        c.x -= move; c.spin += dt * 6;
        const rad = this.power.type === "magnet" ? CFG.magnetRadius : 40;
        const dx = p.x - c.x, dy = p.y - c.y;
        if (this.power.type === "magnet" && dx * dx + dy * dy < rad * rad) {
          c.x += (dx) * dt * 8; c.y += (dy) * dt * 8;
        }
        if (!c.got && dx * dx + dy * dy < (p.r + c.r) * (p.r + c.r)) this.collectCoin(c);
      }
      this.coinsArr = this.coinsArr.filter((c) => !c.got && c.x > -30);

      // move powerups
      for (const u of this.powerups) {
        u.x -= move; u.spin += dt * 3;
        const dx = p.x - u.x, dy = p.y - u.y;
        if (!u.got && dx * dx + dy * dy < (p.r + u.r) * (p.r + u.r)) this.collectPower(u);
      }
      this.powerups = this.powerups.filter((u) => !u.got && u.x > -30);

      Particles.update(dt);
      if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 60);
      UI.updateHUD();
    },

    awardPerfect() {
      const bonus = 25 * this.combo;
      this.addScore(bonus, this.player.x, this.player.y - this.player.r - 20, "PERFECT! +" + bonus);
      Audio.perfect(); Haptics.tap(18);
      Particles.burst(this.player.x, this.player.y, "#ffcf3f", 16, 320, "star");
    },

    addScore(v, x, y, txt) {
      this.score += v;
      UI.popScore(txt, x, y);
    },

    collectCoin(c) {
      c.got = true;
      this.coins += CFG.coinValue;
      Store.data.coins += CFG.coinValue; Store.data.totalCoins += CFG.coinValue;
      this.bumpCombo();
      this.addScore(10 * this.combo, c.x, c.y, "+" + 10 * this.combo);
      Audio.coin();
      Particles.burst(c.x, c.y, "#ffcf3f", 6, 180, "star");
    },

    collectPower(u) {
      u.got = true;
      if (u.type === "key") {
        this.keys += 1;
        Audio.coin();
        UI.popScore("🔑", u.x, u.y);
        Particles.burst(u.x, u.y, "#ffd93b", 10, 200, "star");
        if (this.keys >= CFG.keysForLife) {
          this.keys = 0; this.lives += 1;
          UI.buildLives(); UI.updateKeys();
          UI.popScore("+1 ❤️", this.player.x, this.player.y - this.player.r);
          UI.toast("🔑 Extra Life!"); Audio.reward(); Haptics.tap(30);
        } else {
          UI.updateKeys();
        }
        return;
      }
      if (u.type === "rocket") { this.startRocket(); return; }
      this.power = { type: u.type, time: CFG.powerDuration };
      this.bumpCombo();
      Audio.power(); Haptics.tap(16);
      const label = u.type === "shield" ? "🛡️ Shield!" : u.type === "magnet" ? "✨ Magnet!" : "⚡ Slow-Mo!";
      UI.popScore(label, u.x, u.y);
      Particles.burst(u.x, u.y, "#35d6a4", 14, 260, "star");
      UI.showPower(u.type);
    },

    startRocket() {
      this.mode = "rocket"; this.rocketTime = CFG.rocketDuration;
      this.player.vy = -500; this.player.jumps = 0;
      Audio.power(); Haptics.tap(20);
      Particles.burst(this.player.x, this.player.y, "#ff9f43", 18, 300, "star");
      UI.toast("🚀 Bonus Dimension!"); UI.showRocket(this.rocketTime);
    },

    endRocket() {
      this.mode = "normal"; this.soulsArr.length = 0;
      const p = this.player;
      p.y = this.ground - p.r; p.vy = 0; p.onGround = true; p.jumps = 0;
      UI.hideRocket();
      UI.toast("🏁 Back to the adventure!");
    },

    spawnSoul() {
      this.soulsArr.push({ x: this.W + 40, y: rand(60, this.H - 120), r: 13, got: false, spin: rand(0, 6.28) });
    },

    bumpCombo() {
      this.combo += 1;
      this.comboTimer = 2.5;
      if (this.combo > Store.data.maxCombo) Store.data.maxCombo = this.combo;
      UI.updateCombo();
    },

    takeHit(o) {
      if (this.invuln > 0) return;
      if (this.power.type === "shield") {
        this.power = { type: null, time: 0 };
        this.invuln = 1.2;
        Audio.hit(); Haptics.tap(30); this.shake = 14;
        Particles.burst(this.player.x, this.player.y, "#4fd1ff", 20, 300);
        UI.popScore("Shield! 🛡️", this.player.x, this.player.y - this.player.r);
        return;
      }
      this.lives -= 1;
      this.invuln = 1.4;
      this.combo = 1;
      Audio.hit(); Haptics.tap(40); this.shake = 18;
      Particles.burst(this.player.x, this.player.y, this.skinColor(), 22, 320, "circle");
      UI.popScore("-1 Life", this.player.x, this.player.y - this.player.r);
      UI.buildLives();
      UI.updateCombo();
      if (this.lives <= 0) Flow.gameOver();
    },

    /* -------- DRAW -------- */
    draw() {
      const ctx = this.ctx;
      ctx.save();
      if (this.shake > 0) ctx.translate(rand(-this.shake, this.shake), rand(-this.shake, this.shake));

      // sky
      const g = ctx.createLinearGradient(0, 0, 0, this.H);
      const light = document.documentElement.getAttribute("data-theme") === "light";
      if (light) { g.addColorStop(0, "#bfe3ff"); g.addColorStop(1, "#eaf7ff"); }
      else { g.addColorStop(0, "#2a3f8f"); g.addColorStop(0.6, "#4f8cff"); g.addColorStop(1, "#7c4dff"); }
      ctx.fillStyle = g; ctx.fillRect(-30, -30, this.W + 60, this.H + 60);

      // sun glow
      ctx.fillStyle = light ? "rgba(255,221,87,.5)" : "rgba(255,255,255,.12)";
      ctx.beginPath(); ctx.arc(this.W * 0.8, this.H * 0.2, this.W * 0.16, 0, 6.29); ctx.fill();

      // rocket bonus dimension: dark space overlay + scrolling starfield
      if (this.mode === "rocket" && this.stars) {
        ctx.fillStyle = "rgba(10,8,30,.62)";
        ctx.fillRect(-30, -30, this.W + 60, this.H + 60);
        for (const st of this.stars) {
          ctx.globalAlpha = 0.5 + Math.sin((this.rocketTime + st.y) * 3) * 0.3;
          ctx.fillStyle = "#fff";
          ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, 6.29); ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = "rgba(124,77,255,.10)";
        ctx.fillRect(-30, -30, this.W + 60, this.H + 60);
      }

      // mountains
      ctx.fillStyle = light ? "rgba(120,150,210,.45)" : "rgba(20,30,80,.5)";
      for (const m of this.mountains) {
        ctx.beginPath();
        ctx.moveTo(m.x, this.ground);
        ctx.lineTo(m.x + m.w / 2, this.ground - m.h);
        ctx.lineTo(m.x + m.w, this.ground);
        ctx.closePath(); ctx.fill();
      }
      // clouds
      for (const c of this.clouds) {
        ctx.fillStyle = light ? "rgba(255,255,255,.85)" : "rgba(255,255,255,.7)";
        this.drawCloud(ctx, c.x, c.y, 30 * c.s);
      }

      // ground
      const gg = ctx.createLinearGradient(0, this.ground, 0, this.H);
      gg.addColorStop(0, light ? "#7ec850" : "#2bd47a");
      gg.addColorStop(1, light ? "#5aa838" : "#16a85c");
      ctx.fillStyle = gg;
      ctx.fillRect(-30, this.ground, this.W + 60, this.H - this.ground + 30);
      // ground top line
      ctx.fillStyle = light ? "#aef27a" : "#7ef0b0";
      ctx.fillRect(-30, this.ground, this.W + 60, 5);
      // scrolling dashes
      ctx.fillStyle = "rgba(0,0,0,.12)";
      const off = (this.distance * 6) % 60;
      for (let x = -off; x < this.W; x += 60) ctx.fillRect(x, this.ground + 30, 30, 6);

      // obstacles
      for (const o of this.obstacles) {
        const grad = ctx.createLinearGradient(o.x, o.y, o.x, o.y + o.h);
        grad.addColorStop(0, light ? "#ff7a92" : "#ff5470");
        grad.addColorStop(1, light ? "#ff3b5c" : "#c61f44");
        this.roundRect(ctx, o.x, o.y, o.w, o.h, 8); ctx.fillStyle = grad; ctx.fill();
        // eyes
        ctx.fillStyle = "#fff";
        ctx.beginPath(); ctx.arc(o.x + o.w * 0.35, o.y + o.h * 0.4, o.h * 0.12, 0, 6.29); ctx.fill();
        ctx.beginPath(); ctx.arc(o.x + o.w * 0.65, o.y + o.h * 0.4, o.h * 0.12, 0, 6.29); ctx.fill();
        ctx.fillStyle = "#222";
        ctx.beginPath(); ctx.arc(o.x + o.w * 0.35, o.y + o.h * 0.4, o.h * 0.05, 0, 6.29); ctx.fill();
        ctx.beginPath(); ctx.arc(o.x + o.w * 0.65, o.y + o.h * 0.4, o.h * 0.05, 0, 6.29); ctx.fill();
      }

      // coins
      for (const c of this.coinsArr) {
        const wob = Math.cos(c.spin) * c.r * 0.5 + c.r;
        ctx.save(); ctx.translate(c.x, c.y);
        ctx.fillStyle = "#ffcf3f";
        ctx.beginPath(); ctx.ellipse(0, 0, Math.max(3, wob), c.r, 0, 0, 6.29); ctx.fill();
        ctx.fillStyle = "#ffe98a";
        ctx.beginPath(); ctx.ellipse(-wob * 0.2, -c.r * 0.2, Math.max(1.5, wob * 0.3), c.r * 0.4, 0, 0, 6.29); ctx.fill();
        ctx.restore();
      }

      // powerups
      for (const u of this.powerups) {
        ctx.save(); ctx.translate(u.x, u.y);
        // glow (color varies by type)
        const glow = u.type === "key" ? "rgba(255,217,59,.35)" : u.type === "rocket" ? "rgba(255,159,67,.35)" : "rgba(53,214,164,.3)";
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(0, 0, u.r + 6 + Math.sin(u.spin) * 2, 0, 6.29); ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.beginPath(); ctx.arc(0, 0, u.r, 0, 6.29); ctx.fill();
        ctx.font = (u.r * 1.4) + "px serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        const ic = u.type === "shield" ? "🛡️" : u.type === "magnet" ? "✨" : u.type === "slow" ? "⚡" : u.type === "key" ? "🔑" : "🚀";
        ctx.fillText(ic, 0, 1);
        ctx.restore();
      }

      // souls (only in rocket bonus dimension) — glowing purple stars
      for (const s of this.soulsArr) {
        ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.spin);
        ctx.fillStyle = "rgba(179,136,255,.3)";
        ctx.beginPath(); ctx.arc(0, 0, s.r + 6, 0, 6.29); ctx.fill();
        ctx.fillStyle = "#b388ff";
        ctx.beginPath();
        for (let k = 0; k < 5; k++) {
          const ang = (k / 5) * Math.PI * 2 - Math.PI / 2;
          ctx.lineTo(Math.cos(ang) * s.r, Math.sin(ang) * s.r);
          const ang2 = ang + Math.PI / 5;
          ctx.lineTo(Math.cos(ang2) * s.r * 0.45, Math.sin(ang2) * s.r * 0.45);
        }
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#e9dbff";
        ctx.beginPath(); ctx.arc(0, 0, s.r * 0.28, 0, 6.29); ctx.fill();
        ctx.restore();
      }

      // player
      if (this.player) {
        const p = this.player;
        const blink = this.invuln > 0 && Math.floor(this.invuln * 12) % 2 === 0;
        if (!blink) {
          ctx.save();
          ctx.translate(p.x, p.y);
          // shadow
          const sh = clamp(1 - (this.ground - p.y) / 260, 0.3, 1);
          ctx.fillStyle = "rgba(0,0,0," + (0.25 * sh) + ")";
          ctx.beginPath(); ctx.ellipse(0, this.ground - p.y, p.r * sh, p.r * 0.35 * sh, 0, 0, 6.29); ctx.fill();
          ctx.rotate(p.rot);
          ctx.scale(p.stretch, p.squash);
          // shield ring
          if (this.power.type === "shield") {
            ctx.strokeStyle = "#4fd1ff"; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.arc(0, 0, p.r + 8, 0, 6.29); ctx.stroke();
          }
          // rocket flame (when in bonus dimension)
          if (this.mode === "rocket") {
            ctx.fillStyle = "rgba(255,159,67," + (0.6 + Math.sin(now() * 20) * 0.2) + ")";
            ctx.beginPath();
            ctx.moveTo(-p.r * 0.9, -p.r * 0.12);
            ctx.lineTo(-p.r * 0.9, p.r * 0.18);
            ctx.lineTo(-p.r * 0.5, 0);
            ctx.closePath();
            ctx.fill();
            Particles.spawn(p.x - p.r * 0.9, p.y + 4, { vx: -80, vy: 0, life: 0.15, size: 2, color: "rgba(255,159,67,.8)", grav: 200, shape: "triangle" });
          }
          this.drawCharacter(ctx, p, this.skinInfo());
          ctx.restore();
        }
      }

      Particles.draw(ctx);
      // slow-mo tint
      if (this.power.type === "slow") { ctx.fillStyle = "rgba(79,209,255,.08)"; ctx.fillRect(-30, -30, this.W + 60, this.H + 60); }

      ctx.restore();
    },
    roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    },
    drawCloud(ctx, x, y, r) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 6.29);
      ctx.arc(x + r, y + r * 0.2, r * 0.8, 0, 6.29);
      ctx.arc(x - r, y + r * 0.2, r * 0.8, 0, 6.29);
      ctx.arc(x + r * 0.4, y - r * 0.5, r * 0.7, 0, 6.29);
      ctx.fill();
    },

    /* -------- animated stick-figure player -------- */
    // Local space has its origin at the player's center (p.x, p.y); feet sit at y = r
    // so they land exactly on the shadow drawn just before this call.
    drawCharacter(ctx, p, skin) {
      const r = p.r;
      const headR = 0.42 * r;
      const headY = -1.0 * r;
      const shoulderY = -0.55 * r;
      const hipY = 0.05 * r;
      const footY = r;

      // Build the pose as a list of line segments (hip→foot, shoulder→hand, hip→shoulder)
      const segs = [];
      let shoulderX;
      const hipX = 0;
      if (p.onGround) {
        // run cycle: legs & arms swing; feet lift on the forward half of the stride
        const sw = Math.sin(p.anim) * 0.7;
        shoulderX = 0.12 * r;
        const a1 = Math.sin(p.anim + Math.PI), a2 = Math.sin(p.anim);
        segs.push([hipX, hipY, hipX + Math.sin(sw) * 0.6 * r, footY - Math.max(0, Math.cos(sw)) * 0.25 * r]);
        segs.push([hipX, hipY, hipX + Math.sin(sw + Math.PI) * 0.6 * r, footY - Math.max(0, Math.cos(sw + Math.PI)) * 0.25 * r]);
        segs.push([shoulderX, shoulderY, shoulderX + a1 * 0.5 * r, shoulderY + r * 0.55 - Math.max(0, Math.cos(p.anim + Math.PI)) * 0.12 * r]);
        segs.push([shoulderX, shoulderY, shoulderX + a2 * 0.5 * r, shoulderY + r * 0.55 - Math.max(0, Math.cos(p.anim)) * 0.12 * r]);
        segs.push([hipX, hipY, shoulderX, shoulderY]);
      } else {
        // airborne: tucked knees + arms raised for a clean leap silhouette
        shoulderX = 0.05 * r;
        segs.push([hipX, hipY, -0.35 * r, footY - 0.35 * r]);
        segs.push([hipX, hipY, 0.42 * r, footY - 0.15 * r]);
        segs.push([shoulderX, shoulderY, -0.35 * r, shoulderY - 0.5 * r]);
        segs.push([shoulderX, shoulderY, 0.42 * r, shoulderY - 0.45 * r]);
        segs.push([hipX, hipY, shoulderX, shoulderY]);
      }

      // two-pass stroke: dark halo for contrast on any background, then the skin color
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      const strokeSegs = (color, w) => {
        ctx.strokeStyle = color; ctx.lineWidth = w;
        for (const s of segs) { ctx.beginPath(); ctx.moveTo(s[0], s[1]); ctx.lineTo(s[2], s[3]); ctx.stroke(); }
      };
      strokeSegs("rgba(0,0,0,0.32)", r * 0.22);
      strokeSegs(skin.color, r * 0.14);

      // head
      const hx = shoulderX, hy = headY;
      ctx.fillStyle = skin.color;
      ctx.beginPath(); ctx.arc(hx, hy, headR, 0, 6.29); ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.28)"; ctx.lineWidth = r * 0.05;
      ctx.beginPath(); ctx.arc(hx, hy, headR, 0, 6.29); ctx.stroke();

      // face (looking right, the direction of travel)
      const ink = "rgba(10,12,20,0.88)";
      ctx.fillStyle = ink;
      ctx.beginPath(); ctx.arc(hx + 0.12 * r, hy - 0.02 * r, r * 0.055, 0, 6.29); ctx.fill();
      ctx.beginPath(); ctx.arc(hx + 0.28 * r, hy - 0.02 * r, r * 0.055, 0, 6.29); ctx.fill();
      ctx.strokeStyle = ink; ctx.lineWidth = r * 0.04;
      ctx.beginPath(); ctx.arc(hx + 0.18 * r, hy + 0.08 * r, r * 0.12, 0.15, Math.PI - 0.15); ctx.stroke();

      // per-skin head feature
      const top = hy - headR;
      switch (skin.feature) {
        case "band": // ninja
          ctx.strokeStyle = ink; ctx.lineWidth = r * 0.1;
          ctx.beginPath(); ctx.moveTo(hx - headR, hy - 0.18 * r); ctx.lineTo(hx + headR, hy - 0.18 * r); ctx.stroke();
          ctx.lineWidth = r * 0.07;
          ctx.beginPath(); ctx.moveTo(hx - headR * 0.7, hy - 0.18 * r); ctx.lineTo(hx - headR * 1.5, hy + 0.05 * r); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(hx - headR * 0.7, hy - 0.18 * r); ctx.lineTo(hx - headR * 1.4, hy + 0.22 * r); ctx.stroke();
          ctx.strokeStyle = "rgba(0,0,0,0.35)"; ctx.lineWidth = r * 0.06;
          ctx.beginPath(); ctx.moveTo(hx - headR * 0.2, hy + 0.14 * r); ctx.lineTo(hx + headR * 0.55, hy + 0.14 * r); ctx.stroke();
          break;
        case "ears": // cat
          ctx.fillStyle = skin.color;
          ctx.beginPath(); ctx.moveTo(hx - headR * 0.55, top + 0.06 * r); ctx.lineTo(hx - headR * 0.15, top - 0.38 * r); ctx.lineTo(hx + headR * 0.05, top + 0.06 * r); ctx.fill();
          ctx.beginPath(); ctx.moveTo(hx + headR * 0.55, top + 0.06 * r); ctx.lineTo(hx + headR * 0.15, top - 0.38 * r); ctx.lineTo(hx - headR * 0.05, top + 0.06 * r); ctx.fill();
          break;
        case "antenna": // robot / alien
          ctx.strokeStyle = skin.color; ctx.lineWidth = r * 0.07;
          ctx.beginPath(); ctx.moveTo(hx, top); ctx.lineTo(hx, top - 0.4 * r); ctx.stroke();
          ctx.fillStyle = ink;
          ctx.beginPath(); ctx.arc(hx, top - 0.45 * r, r * 0.07, 0, 6.29); ctx.fill();
          break;
        case "horn": // unicorn (single)
          ctx.fillStyle = skin.color;
          ctx.beginPath(); ctx.moveTo(hx - 0.12 * r, top); ctx.lineTo(hx, top - 0.5 * r); ctx.lineTo(hx + 0.12 * r, top); ctx.fill();
          break;
        case "horns": // dragon (double)
          ctx.fillStyle = skin.color;
          ctx.beginPath(); ctx.moveTo(hx - 0.3 * r, top + 0.02 * r); ctx.lineTo(hx - 0.45 * r, top - 0.4 * r); ctx.lineTo(hx - 0.12 * r, top); ctx.fill();
          ctx.beginPath(); ctx.moveTo(hx + 0.3 * r, top + 0.02 * r); ctx.lineTo(hx + 0.45 * r, top - 0.4 * r); ctx.lineTo(hx + 0.12 * r, top); ctx.fill();
          break;
        case "beak": // chick / penguin / frog
          ctx.fillStyle = ink;
          ctx.beginPath(); ctx.moveTo(hx + headR * 0.6, hy + 0.02 * r); ctx.lineTo(hx + headR * 1.2, hy + 0.1 * r); ctx.lineTo(hx + headR * 0.6, hy + 0.2 * r); ctx.fill();
          break;
        // "none": plain round head
      }
    },

    /* -------- main loop -------- */
    loop(t) {
      let dt = (t - this.lastTime) / 1000;
      this.lastTime = t;
      if (dt > 0.05) dt = 0.05;          // cap big frames (tab switch)
      if (this.running) {
        try {
          this.update(dt);
          this.draw();
        } catch (e) {
          // Never let a stray error permanently kill the game loop,
          // otherwise the game freezes and can't be restarted.
          console.error("Game loop error:", e);
        }
      }
      requestAnimationFrame(this.loop.bind(this));
    },
  };

  /* ========================================================
     7. HAPTICS (mobile vibration)
     ======================================================== */
  const Haptics = {
    tap(ms) {
      if (Store.data.settings.vibe && navigator.vibrate) {
        try { navigator.vibrate(ms); } catch (e) { }
      }
    },
  };

  /* ========================================================
     8. UI — screen manager, HUD, menus
     ======================================================== */
  const UI = {
    screens: {},
    init() {
      ["loadingScreen", "menuScreen", "gameScreen", "pauseScreen", "overScreen",
        "shopScreen", "spinScreen", "dailyScreen", "achieveScreen", "howScreen", "settingsScreen"]
        .forEach((id) => (this.screens[id] = $("#" + id)));

      this.refreshMenu();
      this.bindStatic();
      this.renderShop();
      this.renderAchievements();
      this.renderDaily();
      this.applySettingsToUI();
    },

    show(id) {
      Object.values(this.screens).forEach((s) => s.classList.remove("active"));
      if (this.screens[id]) this.screens[id].classList.add("active");
    },

    /* ---------- MENU ---------- */
    refreshMenu() {
      $("#menuBest").textContent = Math.floor(Store.data.best);
      $("#menuCoins").textContent = "🪙 " + Store.data.coins;
    },

    /* ---------- HUD ---------- */
    updateHUD() {
      $("#hudDistance").textContent = Math.floor(Game.distance) + "m";
      $("#hudScore").textContent = Math.floor(Game.score);
      $("#hudCoins").textContent = Game.coins;
    },
    buildLives() {
      const bar = $("#livesBar"); bar.innerHTML = "";
      for (let i = 0; i < CFG.lives; i++) {
        const s = document.createElement("span");
        s.className = "life" + (i >= Game.lives ? " lost" : "");
        s.textContent = i < Game.lives ? "❤️" : "🤍";
        bar.appendChild(s);
      }
    },
    updateCombo() {
      const b = $("#comboBadge");
      b.textContent = "Combo x" + Game.combo;
      if (Game.combo > 1) { b.classList.add("show", "bump"); setTimeout(() => b.classList.remove("bump"), 300); }
      else b.classList.remove("show");
    },
    showPower(type) {
      const bar = $("#powerBar");
      bar.classList.remove("hidden");
      $("#powerFill").style.background = type === "shield" ? "linear-gradient(90deg,#4fd1ff,#7c4dff)"
        : type === "magnet" ? "linear-gradient(90deg,#ffcf3f,#ff8a5c)" : "linear-gradient(90deg,#35d6a4,#4fd1ff)";
    },
    updatePower(frac) {
      $("#powerFill").style.width = clamp(frac, 0, 1) * 100 + "%";
      if (frac <= 0) $("#powerBar").classList.add("hidden");
    },
    hidePower() { $("#powerBar").classList.add("hidden"); $("#powerFill").style.width = "100%"; },

    updateKeys() {
      const bar = $("#keysBar");
      if (!bar) return;
      if (Game.keys > 0 && Game.lives <= CFG.keysAppearAtLife) {
        bar.textContent = "🔑 " + Game.keys + "/" + CFG.keysForLife;
        bar.classList.remove("hidden");
      } else {
        bar.classList.add("hidden");
      }
    },
    showRocket() {
      const bar = $("#rocketBar");
      if (bar) bar.classList.remove("hidden");
      const fill = $("#rocketFill");
      if (fill) fill.style.width = "100%";
    },
    updateRocket(frac) {
      const fill = $("#rocketFill");
      if (fill) fill.style.width = clamp(frac, 0, 1) * 100 + "%";
    },
    hideRocket() {
      const bar = $("#rocketBar");
      if (bar) bar.classList.add("hidden");
    },

    popScore(txt, x, y) {
      const el = document.createElement("div");
      el.className = "score-pop"; el.textContent = txt;
      el.style.left = clamp(x, 10, window.innerWidth - 80) + "px";
      el.style.top = clamp(y, 40, window.innerHeight - 40) + "px";
      $("#popupLayer").appendChild(el);
      setTimeout(() => el.remove(), 900);
    },

    toast(msg) {
      const t = $("#toast");
      t.textContent = msg; t.classList.add("show");
      clearTimeout(this._tt); this._tt = setTimeout(() => t.classList.remove("show"), 1600);
    },

    /* ---------- reward popup ---------- */
    reward(emoji, text) {
      $("#rewardEmoji").textContent = emoji;
      $("#rewardText").textContent = text;
      $("#rewardPopup").classList.remove("hidden");
      Audio.reward(); Haptics.tap(30);
    },
    hideReward() { $("#rewardPopup").classList.add("hidden"); },

    /* ---------- SHOP ---------- */
    renderShop() {
      $("#shopCoins").textContent = Store.data.coins;
      const grid = $("#skinGrid"); grid.innerHTML = "";
      SKINS.forEach((s) => {
        const owned = Store.data.owned.includes(s.id);
        const equipped = Store.data.skin === s.id;
        const card = document.createElement("div");
        card.className = "skin-card" + (equipped ? " equipped" : "") + (!owned ? " locked" : "");

        // Render a mini stick-figure preview canvas for this skin
        const cvs = document.createElement("canvas");
        cvs.className = "skin-preview"; cvs.width = 48; cvs.height = 48; cvs.dataset.sfx = "true";
        const ctx = cvs.getContext("2d");
        const r = 12; // small radius for preview
        const p = { x: 0, y: 0, r, onGround: true, anim: 0.5 }; // fixed mid-stride pose
        ctx.save();
        ctx.translate(26, 34); // position the character in the canvas
        this.skinInfoPreview(ctx, p, s);
        ctx.restore();

        const nameDiv = document.createElement("div");
        nameDiv.className = "skin-name"; nameDiv.textContent = s.name;

        const lock = document.createElement("div");
        lock.className = "lock-overlay"; lock.textContent = "🔒";

        card.appendChild(cvs);
        card.appendChild(nameDiv);
        if (!owned) card.appendChild(lock);

        const btn = document.createElement("button");
        btn.className = "btn " + (equipped ? "btn-primary" : "btn-soft");
        btn.dataset.sfx = true;
        if (equipped) { btn.textContent = "✓ Used"; }
        else if (owned) { btn.textContent = "Use"; btn.onclick = () => { Store.data.skin = s.id; Store.save(); this.renderShop(); Audio.click(); }; }
        else {
          btn.textContent = "🪙 " + s.price;
          btn.disabled = Store.data.coins < s.price;
          btn.style.opacity = btn.disabled ? 0.5 : 1;
          btn.onclick = () => this.buySkin(s);
        }
        card.appendChild(btn);
        grid.appendChild(card);
      });
    },

    // Mini version of drawCharacter for shop preview (no shadow, no shield, no invuln blink)
    skinInfoPreview(ctx, p, skin) {
      const r = p.r;
      const headR = 0.42 * r;
      const headY = -1.0 * r;
      const shoulderY = -0.55 * r;
      const hipY = 0.05 * r;
      const footY = r;
      const segs = [];
      const shoulderX = 0.12 * r;
      const sw = 0.35; // gentle mid-stride
      segs.push([0, hipY, 0 + Math.sin(sw) * 0.5 * r, footY - Math.max(0, Math.cos(sw)) * 0.2 * r]);
      segs.push([0, hipY, 0 + Math.sin(sw + Math.PI) * 0.5 * r, footY - Math.max(0, Math.cos(sw + Math.PI)) * 0.2 * r]);
      segs.push([shoulderX, shoulderY, shoulderX + Math.sin(sw + Math.PI) * 0.35 * r, shoulderY + r * 0.5 - Math.max(0, Math.cos(sw + Math.PI)) * 0.08 * r]);
      segs.push([shoulderX, shoulderY, shoulderX + Math.sin(sw) * 0.35 * r, shoulderY + r * 0.5 - Math.max(0, Math.cos(sw)) * 0.08 * r]);
      segs.push([0, hipY, shoulderX, shoulderY]);
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      const ink = "rgba(10,12,20,0.88)";
      segs.forEach(sg => { ctx.strokeStyle = skin.color; ctx.lineWidth = r * 0.1; ctx.beginPath(); ctx.moveTo(sg[0], sg[1]); ctx.lineTo(sg[2], sg[3]); ctx.stroke(); });
      const hx = shoulderX, hy = headY;
      ctx.fillStyle = skin.color; ctx.beginPath(); ctx.arc(hx, hy, headR, 0, 6.29); ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.28)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(hx, hy, headR, 0, 6.29); ctx.stroke();
      ctx.fillStyle = ink;
      ctx.beginPath(); ctx.arc(hx + 0.12 * r, hy - 0.02 * r, r * 0.055, 0, 6.29); ctx.fill();
      ctx.beginPath(); ctx.arc(hx + 0.28 * r, hy - 0.02 * r, r * 0.055, 0, 6.29); ctx.fill();
      ctx.strokeStyle = ink; ctx.lineWidth = r * 0.04;
      ctx.beginPath(); ctx.arc(hx + 0.18 * r, hy + 0.08 * r, r * 0.12, 0.15, Math.PI - 0.15); ctx.stroke();
      // mini features
      const top = hy - headR;
      switch (skin.feature) {
        case "band":
          ctx.strokeStyle = ink; ctx.lineWidth = r * 0.08;
          ctx.beginPath(); ctx.moveTo(hx - headR, hy - 0.15 * r); ctx.lineTo(hx + headR, hy - 0.15 * r); ctx.stroke();
          break;
        case "ears":
          ctx.fillStyle = skin.color;
          ctx.beginPath(); ctx.moveTo(hx - headR * 0.5, top + 0.04 * r); ctx.lineTo(hx - headR * 0.1, top - 0.3 * r); ctx.lineTo(hx + headR * 0.05, top + 0.04 * r); ctx.fill();
          ctx.beginPath(); ctx.moveTo(hx + headR * 0.5, top + 0.04 * r); ctx.lineTo(hx + headR * 0.1, top - 0.3 * r); ctx.lineTo(hx - headR * 0.05, top + 0.04 * r); ctx.fill();
          break;
        case "antenna":
          ctx.strokeStyle = skin.color; ctx.lineWidth = r * 0.05;
          ctx.beginPath(); ctx.moveTo(hx, top); ctx.lineTo(hx, top - 0.3 * r); ctx.stroke();
          ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(hx, top - 0.35 * r, r * 0.05, 0, 6.29); ctx.fill();
          break;
        case "horn":
          ctx.fillStyle = skin.color;
          ctx.beginPath(); ctx.moveTo(hx - 0.1 * r, top); ctx.lineTo(hx, top - 0.35 * r); ctx.lineTo(hx + 0.1 * r, top); ctx.fill();
          break;
        case "horns":
          ctx.fillStyle = skin.color;
          ctx.beginPath(); ctx.moveTo(hx - 0.25 * r, top + 0.02 * r); ctx.lineTo(hx - 0.38 * r, top - 0.3 * r); ctx.lineTo(hx - 0.1 * r, top); ctx.fill();
          ctx.beginPath(); ctx.moveTo(hx + 0.25 * r, top + 0.02 * r); ctx.lineTo(hx + 0.38 * r, top - 0.3 * r); ctx.lineTo(hx + 0.1 * r, top); ctx.fill();
          break;
        case "beak":
          ctx.fillStyle = ink;
          ctx.beginPath(); ctx.moveTo(hx + headR * 0.6, hy + 0.02 * r); ctx.lineTo(hx + headR * 1.1, hy + 0.08 * r); ctx.lineTo(hx + headR * 0.6, hy + 0.16 * r); ctx.fill();
          break;
      }
    },
    buySkin(s) {
      if (Store.data.coins < s.price) { this.toast("Not enough coins"); return; }
      Store.data.coins -= s.price;
      Store.data.owned.push(s.id);
      Store.data.skin = s.id;
      Store.save(); Audio.reward(); Haptics.tap(25);
      this.renderShop(); this.refreshMenu(); this.checkAchievements();
      this.reward(s.emoji, "Unlocked " + s.name + "!");
    },

    /* ---------- ACHIEVEMENTS ---------- */
    renderAchievements() {
      const list = $("#achieveList"); list.innerHTML = "";
      ACHIEVEMENTS.forEach((a) => {
        const done = !!Store.data.achievements[a.id];
        const el = document.createElement("div");
        el.className = "achieve-item" + (done ? "" : " locked");
        el.innerHTML =
          '<div class="ico">' + a.ico + "</div>" +
          '<div class="meta"><b>' + a.name + "</b><small>" + a.desc + "</small></div>" +
          '<div class="done">' + (done ? "✓" : "🔒") + "</div>";
        list.appendChild(el);
      });
    },
    checkAchievements() {
      let changed = false;
      ACHIEVEMENTS.forEach((a) => {
        if (!Store.data.achievements[a.id] && a.test(Store.data)) {
          Store.data.achievements[a.id] = true; changed = true;
        }
      });
      if (changed) { this.renderAchievements(); Store.save(); this.toast("🏆 Achievement unlocked!"); }
    },

    /* ---------- DAILY REWARD ---------- */
    renderDaily() {
      const today = Math.floor(Date.now() / 86400000);
      const last = Store.data.daily.last;
      const savedStreak = Store.data.daily.streak || 0;
      const streak = (last === today || last === today - 1) ? savedStreak : 0;
      const grid = $("#dailyGrid"); grid.innerHTML = "";
      const rewards = [20, 30, 40, 60, 80, 100, 150, 200];
      for (let i = 0; i < 8; i++) {
        const cell = document.createElement("div");
        const claimed = i < Math.min(streak, rewards.length);
        const nextDay = Math.min(streak, rewards.length - 1);
        cell.className = "daily-cell" + (claimed ? " claimed" : "")
          + (i === (last === today ? Math.max(0, streak - 1) : nextDay) ? " today" : "");
        cell.innerHTML = "Day " + (i + 1) + "<b>🪙" + rewards[i] + "</b>";
        grid.appendChild(cell);
      }
      const btn = $("#btnClaimDaily");
      if (last === today) { btn.disabled = true; btn.textContent = "Claimed ✓"; $("#dailyMsg").textContent = "Come back tomorrow!"; }
      else { btn.disabled = false; btn.textContent = "Claim Day " + (streak + 1); $("#dailyMsg").textContent = "Day " + (streak + 1) + " reward waiting!"; }
    },
    claimDaily() {
      const today = Math.floor(Date.now() / 86400000);
      if (Store.data.daily.last === today) return;
      const savedStreak = Store.data.daily.streak || 0;
      const streak = Store.data.daily.last === today - 1 ? savedStreak : 0;
      const rewards = [20, 30, 40, 60, 80, 100, 150, 200];
      const amt = rewards[Math.min(streak, rewards.length - 1)];
      Store.data.daily = { last: today, streak: streak + 1 };
      Store.data.coins += amt; Store.save();
      this.refreshMenu(); this.renderShop(); this.renderDaily();
      this.reward("🪙", "+" + amt + " Daily Coins!");
    },

    /* ---------- LUCKY SPIN ---------- */
    spinWheel() {
      const today = Math.floor(Date.now() / 86400000);
      const freeUsed = Store.data.spin.last === today;
      if (!freeUsed) {
        Store.data.spin.last = today;
      } else {
        if (Store.data.coins < 50) { this.toast("Need 50 🪙"); return; }
        Store.data.coins -= 50;
      }
      Store.save();
      const prizes = [
        { e: "🪙", v: 30 }, { e: "⭐", v: 0 }, { e: "🪙", v: 80 }, { e: "💎", v: 0 },
        { e: "🪙", v: 50 }, { e: "🛡️", v: 0 }, { e: "🪙", v: 120 }, { e: "🪙", v: 200 },
      ];
      const idx = randInt(0, prizes.length - 1);
      const seg = 360 / prizes.length;
      // Align the selected segment's center with the pointer at the top (270 degrees).
      const offset = (270 - (idx * seg + seg / 2) + 360) % 360;
      const rot = 360 * 5 + offset;
      const cv = $("#wheelCanvas");
      cv.style.transition = "none"; cv.style.transform = "rotate(0deg)";
      // force reflow
      void cv.offsetWidth;
      cv.style.transition = "transform 4s cubic-bezier(.15,.9,.25,1)";
      cv.style.transform = "rotate(" + rot + "deg)";
      $("#btnDoSpin").disabled = true;
      setTimeout(() => {
        const p = prizes[idx];
        if (p.v > 0) {
          Store.data.coins += p.v; this.refreshMenu(); this.renderShop();
          this.reward(p.e, "+" + p.v + " Coins!");
        } else {
          this.reward(p.e, "Nice spin!");
        }
        $("#btnDoSpin").disabled = false;
        Store.save();
      }, 4100);
    },
    drawWheel() {
      const cv = $("#wheelCanvas"); if (!cv) return;
      const ctx = cv.getContext("2d");
      const prizes = ["🪙", "⭐", "🪙", "💎", "🪙", "🛡️", "🪙", "🪙"];
      const cols = ["#4f8cff", "#7c4dff", "#35d6a4", "#ff5470", "#ffcf3f", "#4fd1ff", "#9b6bff", "#ff8a5c"];
      const n = prizes.length, seg = (Math.PI * 2) / n, R = 140, cx = 140, cy = 140;
      for (let i = 0; i < n; i++) {
        ctx.beginPath(); ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, R, i * seg, (i + 1) * seg); ctx.closePath();
        ctx.fillStyle = cols[i]; ctx.fill();
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(i * seg + seg / 2);
        ctx.font = "26px serif"; ctx.textAlign = "right"; ctx.textBaseline = "middle";
        ctx.fillText(prizes[i], R - 14, 0); ctx.restore();
      }
      ctx.beginPath(); ctx.arc(cx, cy, 26, 0, 6.29); ctx.fillStyle = "#fff"; ctx.fill();
    },

    /* ---------- SETTINGS ---------- */
    applySettingsToUI() {
      const s = Store.data.settings;
      $("#tglSfx").setAttribute("aria-pressed", s.sfx);
      $("#tglMusic").setAttribute("aria-pressed", s.music);
      $("#tglVibe").setAttribute("aria-pressed", s.vibe);
      $("#tglTheme").setAttribute("aria-pressed", s.dark);
      document.documentElement.setAttribute("data-theme", s.dark ? "dark" : "light");
      // fullscreen toggle reflects actual state
      const fs = !!(document.fullscreenElement || document.webkitFullscreenElement);
      $("#tglFull").setAttribute("aria-pressed", fs);
    },
    toggleSetting(toggle, key, onChange) {
      const v = toggle.getAttribute("aria-pressed") !== "true";
      toggle.setAttribute("aria-pressed", v);
      Store.data.settings[key] = v; Store.save();
      Audio.click();
      if (onChange) onChange(v);
    },
    bindStatic() {
      // data-sfx buttons: play click on press
      $$("[data-sfx]").forEach((b) => b.addEventListener("click", () => Audio.click()));

      // generic close buttons on overlays
      $$("[data-close]").forEach((b) => b.addEventListener("click", () => this.show("menuScreen")));

      // MENU -> sub screens
      $("#btnPlay").onclick = () => Flow.start();
      $("#btnShop").onclick = () => { this.renderShop(); this.show("shopScreen"); };
      $("#btnSpin").onclick = () => { this.drawWheel(); this.show("spinScreen"); };
      $("#btnDaily").onclick = () => { this.renderDaily(); this.show("dailyScreen"); };
      $("#btnAchieve").onclick = () => { this.renderAchievements(); this.show("achieveScreen"); };
      $("#btnHow").onclick = () => this.show("howScreen");
      $("#btnSettings").onclick = () => { this.applySettingsToUI(); this.show("settingsScreen"); };

      // reward popup ok
      $("#rewardOk").onclick = () => this.hideReward();

      // PAUSE
      $("#btnPause").onclick = () => Flow.pause();
      $("#btnResume").onclick = () => Flow.resume();
      $("#btnRestartPause").onclick = () => { this.hidePower(); Flow.start(); };
      $("#btnQuit").onclick = () => Flow.toMenu();

      // GAME OVER
      $("#btnRetry").onclick = () => { this.hidePower(); Flow.start(); };
      $("#btnHome").onclick = () => Flow.toMenu();

      // SHOP handled in renderShop; SPIN
      $("#btnDoSpin").onclick = () => this.spinWheel();
      $("#btnClaimDaily").onclick = () => this.claimDaily();

      // SETTINGS toggles
      $("#tglSfx").onclick = (e) => this.toggleSetting(e.currentTarget, "sfx");
      $("#tglMusic").onclick = (e) => this.toggleSetting(e.currentTarget, "music", (v) => {
        if (v) { Audio.resume(); Audio.startMusic(); } else Audio.stopMusic();
      });
      $("#tglVibe").onclick = (e) => this.toggleSetting(e.currentTarget, "vibe");
      $("#tglTheme").onclick = (e) => this.toggleSetting(e.currentTarget, "dark", (v) => {
        document.documentElement.setAttribute("data-theme", v ? "dark" : "light");
      });
      $("#tglFull").onclick = (e) => {
        const v = e.currentTarget.getAttribute("aria-pressed") !== "true";
        e.currentTarget.setAttribute("aria-pressed", v);
        if (v) { const el = document.documentElement; (el.requestFullscreen || el.webkitRequestFullscreen || function () { }).call(el); }
        else { (document.exitFullscreen || document.webkitExitFullscreen || function () { }).call(document); }
        Store.save();
      };
      $("#btnReset").onclick = () => {
        Store.reset();
        this.applySettingsToUI(); this.refreshMenu(); this.renderShop(); this.renderAchievements(); this.renderDaily();
        this.toast("Data reset");
      };
    },
  };

  /* ========================================================
     9. FLOW — state transitions between screens
     ======================================================== */
  const Flow = {
    start() {
      Audio.init(); Audio.resume();
      if (Store.data.settings.music) Audio.startMusic();
      Game.reset();
      Game.state = "countdown";
      UI.show("gameScreen");
      UI.hidePower();
      $("#tapHint").classList.remove("hidden");
      this.countdown(3);
    },
    countdown(n) {
      const el = $("#countdown"); el.classList.remove("hidden");
      $("#countNum").textContent = n > 0 ? n : "GO!";
      Audio.click();
      if (n > 0) {
        setTimeout(() => this.countdown(n - 1), 700);
      } else {
        setTimeout(() => {
          el.classList.add("hidden");
          $("#tapHint").classList.add("hidden");
          Game.state = "playing";
          Game.lastTime = now();
        }, 500);
      }
    },
    pause() {
      if (Game.state !== "playing") return;
      Game.state = "paused";
      UI.show("pauseScreen");
    },
    resume() {
      if (Game.state !== "paused") return;
      Game.state = "playing";
      Game.lastTime = now();
      UI.show("gameScreen");
    },
    toMenu() {
      Game.state = "menu";
      Game.mode = "normal";
      Audio.stopMusic();
      UI.refreshMenu(); UI.renderShop();
      UI.hideRocket();
      UI.show("menuScreen");
    },
    gameOver() {
      Game.state = "over";
      Game.mode = "normal";
      Audio.over(); Audio.stopMusic();
      UI.hideRocket();
      Haptics.tap(50);
      const sc = Math.floor(Game.score);
      const isBest = sc > Store.data.best;
      if (isBest) Store.data.best = sc;
      Store.data.totalGames += 1;
      Store.save();
      UI.checkAchievements();

      $("#overScore").textContent = sc;
      $("#overBest").textContent = Store.data.best;
      $("#overDist").textContent = Math.floor(Game.distance) + "m";
      $("#overCoins").textContent = Game.coins;
      $("#newBestTag").classList.toggle("hidden", !isBest);
      setTimeout(() => UI.show("overScreen"), 350);
    },
  };

  /* ========================================================
     10. INPUT — touch, mouse, keyboard, swipe
     ======================================================== */
  function bindInput() {
    const target = $("#gameScreen");
    // touch: tap = jump
    target.addEventListener("touchstart", (e) => {
      if (Game.state !== "playing") return;
      e.preventDefault();
      Game.jump();
    }, { passive: false });

    // mouse
    target.addEventListener("mousedown", (e) => {
      if (Game.state === "playing") Game.jump();
    });

    // keyboard
    window.addEventListener("keydown", (e) => {
      if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
        if (Game.state === "playing") { e.preventDefault(); Game.jump(); }
      } else if (e.code === "Escape" || e.code === "KeyP") {
        if (Game.state === "playing") Flow.pause();
        else if (Game.state === "paused") Flow.resume();
      }
    });

    // pause when tab/window loses focus during play
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && Game.state === "playing") Flow.pause();
    });
  }

  /* ========================================================
     11. BOOT
     ======================================================== */
  function boot() {
    Store.load();
    document.documentElement.setAttribute("data-theme", Store.data.settings.dark ? "dark" : "light");
    Particles.init();
    Game.init();
    UI.init();
    bindInput();

    // fake loading progress for a premium feel
    let p = 0;
    const fill = $("#loaderFill"), txt = $("#loaderText");
    const phrases = ["Loading textures…", "Tuning physics…", "Spawning clouds…", "Almost ready!"];
    const iv = setInterval(() => {
      p += rand(8, 22);
      if (p >= 100) {
        p = 100; clearInterval(iv);
        fill.style.width = "100%"; txt.textContent = "Ready!";
        setTimeout(() => {
          $("#loadingScreen").classList.remove("active");
          UI.show("menuScreen");
        }, 400);
      } else {
        fill.style.width = p + "%";
        txt.textContent = phrases[Math.min(phrases.length - 1, Math.floor(p / 30))];
      }
    }, 160);

    // start render loop (always running; only updates when playing/menu animates bg)
    Game.running = true;
    Game.lastTime = now();
    requestAnimationFrame(Game.loop.bind(Game));

    // Register Service Worker for offline / PWA
    if ("serviceWorker" in navigator) {
      try { navigator.serviceWorker.register("./sw.js").catch(() => { }); } catch (e) { }
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();

