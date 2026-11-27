import { CFG, GAME_SPEED_MODES, DEFAULT_DIFFICULTY, SPECIAL_COLLECTIBLES_CONFIG, ABILITY_CONFIG, COIN_MULTIPLIER_CONFIG, COIN_COMBO_CONFIG } from "../core/GameConfig.js";
import { ThreeRenderer } from "../engine/ThreeRenderer.js";
import { SceneManager } from "../engine/SceneManager.js";
import { CameraManager } from "../engine/CameraManager.js";
import { LightingManager } from "../engine/LightingManager.js";
import { AssetManager } from "../engine/AssetManager.js";
import { CharacterLoader } from "../characters/CharacterLoader.js";
import { CharacterManager } from "../characters/CharacterManager.js";
import { ANIM_STATES } from "../characters/CharacterAnimationController.js";
import { EnvironmentManager } from "../environments/EnvironmentManager.js";
import { ParticleManager } from "../systems/ParticleManager.js";
import { StorageManager } from "../systems/StorageManager.js";
import { AudioManager } from "../systems/AudioManager.js";
import { Haptics } from "../systems/Haptics.js";
import { AchievementManager } from "../systems/AchievementManager.js";
import { RewardManager } from "../systems/RewardManager.js";
import { PlayerController } from "../gameplay/PlayerController.js";
import { ObstacleManager } from "../gameplay/ObstacleManager.js";
import { CollectibleManager } from "../gameplay/CollectibleManager.js";
import { ScoreManager } from "../gameplay/ScoreManager.js";
import { InputManager } from "../gameplay/InputManager.js";
import { CharacterAbilityManager } from "../gameplay/CharacterAbilityManager.js";
import { RocketMode } from "../modes/RocketMode.js";
import { UIManager } from "../ui/UIManager.js";
import { CHARACTER_CATALOG, getCharacterById } from "../characters/CharacterCatalog.js";

/**
 * Main 3D Game orchestrator: owns the Three.js scene, game loop, state machine,
 * gameplay systems, and UI coordination.
 */
export class Game {
  constructor() {
    this.storage = new StorageManager();
    this.storage.load();

    const savedDiff = this.storage.data.settings.difficulty;
    if (GAME_SPEED_MODES[savedDiff]) {
      this.difficulty = savedDiff;
    }

    this.audio = new AudioManager(this.storage);
    this.haptics = new Haptics(this.storage);
    this.achievements = new AchievementManager(this.storage, this.audio);
    this.rewards = new RewardManager(this.storage);

    this.state = "loading"; // loading | menu | countdown | playing | paused | over
    this.speed = CFG.baseSpeed;
    this.lives = CFG.lives;
    this.keys = 0;
    this.power = { type: null, time: 0 };

    this.ghostMode = { active: false, timeLeft: 0 };

    this.difficulty = DEFAULT_DIFFICULTY;
    this._difficultyElapsed = 0;

    this._raf = 0;
    this._lastTime = performance.now();
    this._countdownTimer = null;
  }

  async init() {
    const canvas = document.getElementById("gameCanvas");
    const q = this.storage.data.settings.reducedEffects ? "low" : this.storage.data.settings.quality;

    this.threeRenderer = new ThreeRenderer(canvas, q);
    if (!this.threeRenderer.webglAvailable) {
      this._showWebGLError();
      return;
    }

    this.sceneManager = new SceneManager();
    this.cameraManager = new CameraManager(window.innerWidth, window.innerHeight);
    this.lightingManager = new LightingManager(this.sceneManager.scene, q);
    this.assetManager = new AssetManager();
    this.characterLoader = new CharacterLoader(this.assetManager);
    this.characterManager = new CharacterManager(this.storage, this.characterLoader);

    this.environment = new EnvironmentManager(this.sceneManager, this.lightingManager);
    this.particles = new ParticleManager(this.sceneManager.scene, q);
    this.player = new PlayerController(
      this.sceneManager.scene,
      this.characterManager,
      this.particles,
      this.audio,
      this.haptics
    );
    this.obstacles = new ObstacleManager(this.sceneManager.scene);
    this.collectibles = new CollectibleManager(this.sceneManager.scene);
    this.scoreManager = new ScoreManager(this.storage);
    this.rocketMode = new RocketMode();
    this.input = new InputManager();
    this.abilityManager = new CharacterAbilityManager(
      this.player,
      this.particles,
      this.audio,
      this.haptics,
      this.collectibles,
      this.scoreManager,
      this.cameraManager,
      this.characterManager,
    );

    this.ui = new UIManager(this);
    this.ui.init();

    this.input.bind({
      gameCanvas: canvas,
      btnAscend: this.ui.rocketUI.btnAscend,
      btnDescend: this.ui.rocketUI.btnDescend,
      onJump: () => this.handleJump(),
      onAbilityActivate: () => this.handleAbilityActivate(),
      onPauseToggle: () => (this.state === "playing" ? this.pause() : this.resume()),
      isPlaying: () => this.state === "playing",
      isPaused: () => this.state === "paused",
      isRocketMode: () => this.rocketMode.active,
    });

    window.addEventListener("resize", () => this.onResize());
    window.addEventListener("orientationchange", () => setTimeout(() => this.onResize(), 200));
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && this.state === "playing") {
        this.pause();
      }
    });

    await this._bootSequence();
  }

  async _bootSequence() {
    const fill = document.getElementById("loaderFill");
    const txt = document.getElementById("loaderText");
    if (fill) fill.style.width = "35%";
    if (txt) txt.textContent = "Loading 3D character…";

    try {
      await this.characterManager.loadEquippedIntoPlayer();
    } catch (err) {
      console.error("Initial character load failed:", err);
      this.ui.toast("Character load error — using fallback");
    }

    this.abilityManager.refreshConfig();

    if (fill) fill.style.width = "100%";
    if (txt) txt.textContent = "Ready!";

    setTimeout(() => {
      this.state = "menu";
      this.ui.show("menuScreen");
      if (this.characterManager.preloadRemainingCharacters) {
        this.characterManager.preloadRemainingCharacters();
      }
      this._startLoop();
    }, 280);
  }

  _showWebGLError() {
    const txt = document.getElementById("loaderText");
    if (txt) {
      txt.textContent = "WebGL is unavailable in this browser. Please enable hardware acceleration or try a modern browser.";
    }
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.threeRenderer?.resize(w, h);
    this.cameraManager?.resize(w, h);
    this.ui?.menuPreview?.resize();
    this.ui?.shopUI?.previewRenderer?.resize();
  }

  applyQuality(qualityKey) {
    this.threeRenderer?.setQuality(qualityKey);
    this.lightingManager?.setQuality(qualityKey);
    this.particles?.setQuality(qualityKey);
  }

  handleJump() {
    if (this.state !== "playing" || this.rocketMode.active) return;
    const meta = getCharacterById(this.characterManager.getEquippedId());
    this.player.jump(meta.accentColor);
  }

  handleAbilityActivate() {
    if (this.state !== "playing" || this.rocketMode.active) return;
    const activated = this.abilityManager.activate();
    if (activated) {
      const cfg = this.abilityManager.getConfigDisplay();
      if (cfg) {
        this.ui.toast(`${cfg.icon} ${cfg.name} Activated!`);
      }
    }
  }

  startRun() {
    this.audio.init();
    this.audio.resume();
    if (this.storage.data.settings.music) this.audio.startMusic();

    clearTimeout(this._countdownTimer);

    const mode = this.getDifficultyMode();
    this.speed = CFG.baseSpeed * mode.baseSpeedMult;
    this._difficultyElapsed = 0;

    this.lives = CFG.lives;
    this.keys = 0;
    this.power = { type: null, time: 0 };
    this.ghostMode = { active: false, timeLeft: 0 };
    this.abilityManager.clear();
    this.abilityManager.refreshConfig();
    this.scoreManager.coinMultiplier.active = false;
    this.scoreManager.coinMultiplier.type = 1;
    this.scoreManager.coinMultiplier.timeLeft = 0;
    this.scoreManager.coinCombo.streak = 0;
    this.scoreManager.coinCombo.highestStreak = 0;
    this.scoreManager.coinCombo.timeLeft = 0;
    this.scoreManager.coinCombo.lastAwardedMilestone = 0;
    this.scoreManager.coinCombo.totalComboBonusCoins = 0;
    this.scoreManager.coinRunStats.baseCoins = 0;
    this.scoreManager.coinRunStats.multiplierBonus = 0;
    this.scoreManager.coinRunStats.comboBonus = 0;
    this.scoreManager.coinRunStats.multiplierPickupsCollected = 0;
    this.rocketMode.active = false;

    this.scoreManager.reset();
    this.player.reset();
    this.obstacles.reset();
    this.collectibles.reset();
    this.particles.clear();
    this.input.disableRocketControls(document.getElementById("gameCanvas"));

    this.ui.buildLives(this.lives);
    this.ui.updateKeys(this.keys, this.lives);
    this.ui.updateCombo(1);
    this.ui.hidePower();
    this.ui.rocketUI.hide();
    this.ui.updateHUD(this.scoreManager);

    this.state = "countdown";
    this.ui.show("gameScreen");
    document.getElementById("tapHint")?.classList.remove("hidden");
    this._runCountdown(3);
  }

  _runCountdown(n) {
    const el = document.getElementById("countdown");
    const num = document.getElementById("countNum");
    el?.classList.remove("hidden");
    if (num) num.textContent = n > 0 ? String(n) : "GO!";
    this.audio.click();

    if (n > 0) {
      this._countdownTimer = setTimeout(() => this._runCountdown(n - 1), 650);
    } else {
      this._countdownTimer = setTimeout(() => {
        el?.classList.add("hidden");
        document.getElementById("tapHint")?.classList.add("hidden");
        this.state = "playing";
        this._lastTime = performance.now();
      }, 450);
    }
  }

  pause() {
    if (this.state !== "playing") return;
    this.state = "paused";
    this.input.disableRocketControls(document.getElementById("gameCanvas"));
    this.ui.show("pauseScreen");
  }

  resume() {
    if (this.state !== "paused") return;
    this.state = "playing";
    this._lastTime = performance.now();
    this.ui.show("gameScreen");
    if (this.rocketMode.active) {
      this.input.enableRocketControls(document.getElementById("gameCanvas"));
    }
  }

  setDifficulty(modeKey) {
    const mode = GAME_SPEED_MODES[modeKey];
    if (!mode) {
      console.warn(`[Game] Unknown difficulty mode "${modeKey}", falling back to HIGH`);
      this.difficulty = DEFAULT_DIFFICULTY;
    } else {
      this.difficulty = modeKey;
    }
    this.storage.data.settings.difficulty = this.difficulty;
    this.storage.save();
    return this.difficulty;
  }

  getDifficultyMode() {
    return GAME_SPEED_MODES[this.difficulty] || GAME_SPEED_MODES[DEFAULT_DIFFICULTY];
  }

  toMenu() {
    clearTimeout(this._countdownTimer);
    this.state = "menu";
    this.rocketMode.active = false;
    this.ghostMode.active = false;
    this.ghostMode.timeLeft = 0;
    this.player.removeGhostEffect();
    this.abilityManager.clear();
    this.scoreManager.coinMultiplier.active = false;
    this.scoreManager.coinMultiplier.type = 1;
    this.scoreManager.coinMultiplier.timeLeft = 0;
    this.scoreManager.coinCombo.streak = 0;
    this.scoreManager.coinCombo.timeLeft = 0;
    this.scoreManager.coinCombo.lastAwardedMilestone = 0;
    this.audio.stopMusic();
    this.input.disableRocketControls(document.getElementById("gameCanvas"));
    this.ui.rocketUI.hide();
    this.ui.hidePower();
    this.ui.refreshMenu();
    this.ui.show("menuScreen");
  }

  gameOver() {
    this.state = "over";
    this.rocketMode.active = false;
    this.audio.over();
    this.audio.stopMusic();
    this.haptics.tap(50);
    this.input.disableRocketControls(document.getElementById("gameCanvas"));
    this.ui.rocketUI.hide();
    this.ui.hidePower();
    this.ghostMode.active = false;
    this.ghostMode.timeLeft = 0;
    this.player.removeGhostEffect();
    this.abilityManager.clear();

    const sc = Math.floor(this.scoreManager.score);
    const isBest = sc > this.storage.data.best;
    if (isBest) this.storage.data.best = sc;
    this.storage.data.totalGames += 1;
    this.storage.save();
    this.ui.checkAchievements();

    document.getElementById("overScore").textContent = String(sc);
    document.getElementById("overBest").textContent = String(this.storage.data.best);
    document.getElementById("overDist").textContent = `${Math.floor(this.scoreManager.distance)}m`;
    document.getElementById("overCoins").textContent = String(this.scoreManager.coins);

    document.getElementById("newBestTag")?.classList.toggle("hidden", !isBest);

    setTimeout(() => {
      if (this.state === "over") this.ui.show("overScreen");
    }, 350);
  }

  _startLoop() {
    this._lastTime = performance.now();
    const tick = (t) => {
      this._raf = requestAnimationFrame(tick);
      if (this.state === "over" || this.state === "menu" || this.state === "loading") {
        return;
      }
      if (document.hidden || this.state === "paused") {
        this.threeRenderer.render(this.sceneManager.scene, this.cameraManager.camera);
        return;
      }
      const dt = Math.min(0.05, (t - this._lastTime) / 1000);
      this._lastTime = t;

      try {
        this._update(dt);
        this.threeRenderer.render(this.sceneManager.scene, this.cameraManager.camera);
      } catch (err) {
        console.error("Game loop error:", err);
      }
    };
    this._raf = requestAnimationFrame(tick);
  }

  _update(dt) {
    if (this.state === "countdown") {
      this.environment.update(dt, this.speed * 0.4, this.scoreManager.distance, false);
      this.characterManager.updateAnimation(dt);
      this.cameraManager.update(dt, this.player.y, false);
      return;
    }

    if (this.state !== "playing") return;

    if (this.power.type) {
      this.power.time -= dt;
      this.ui.updatePower(this.power.time / CFG.powerDuration);
      if (this.power.time <= 0) {
        this.power = { type: null, time: 0 };
      }
    }

    if (this.ghostMode.active) {
      this.ghostMode.timeLeft -= dt;
      if (this.ghostMode.timeLeft <= 0) {
        this.ghostMode.active = false;
        this.ghostMode.timeLeft = 0;
        this.player.removeGhostEffect();
        this.ui.hidePower();
        this.ui.toast("👻 Ghost Mode expired");
      }
    }

    this.abilityManager.update(dt);
    if (this.abilityManager.active) {
      const cfg = this.abilityManager.getConfigDisplay();
      if (cfg && this.ui.updateAbilityHUD) {
        this.ui.updateAbilityHUD(cfg);
      }
    }
    this.ui._updateAbilityButtonUI();

    const mode = this.getDifficultyMode();
    this._difficultyElapsed += dt;
    const speedMult = Math.min(
      mode.baseSpeedMult + this._difficultyElapsed * mode.accelerationMult,
      mode.maxSpeedMult
    );
    this.speed = CFG.baseSpeed * speedMult;
    const slowMult = this.power.type === "slow" ? 0.55 : 1;
    const effectiveSpeed = this.speed * slowMult;

    const scoreRes = this.scoreManager.update(dt, effectiveSpeed);
    if (scoreRes.comboDropped) this.ui.updateCombo(1);
    if (scoreRes.leveledUp) {
      this.audio.levelUp();
      this.haptics.tap(18);
      this.ui.toast(`Level ${scoreRes.level}! 🚀`);
    }

    this.environment.update(dt, effectiveSpeed, this.scoreManager.distance, this.rocketMode.active);
    this.obstacles.setThemeColor(this.environment.currentTheme.obstacleColor);

    if (this.rocketMode.active) {
      this.collectibles.trySpawnStarCrystal(dt, true);
      this.collectibles.trySpawnSoulOrb(dt, true);
      this.collectibles.trySpawnAncientRelic(dt);
      this.collectibles.trySpawnMultiplier2X(dt);
      this.collectibles.trySpawnMultiplier3X(dt);

      this.input.resetRocketInput();

      this.rocketMode.update(
        dt,
        this.player,
        this.collectibles,
        this.scoreManager,
        this.particles,
        this.audio,
        this.input.rocketInput,
        {
          speed: effectiveSpeed * 1.15,
          hasShield: () => this.power.type === "shield",
          onEnergyCollected: (soul, pts) => {
            this.ui.popScoreWorld(`⚡ +${pts}`, soul.x, soul.y + 0.5, 0);
            const comboBonus = this.scoreManager.processCoinCombo();
            if (comboBonus > 0) {
              this.scoreManager.addCoins(comboBonus);
              this.audio.power();
              this.particles.burst(soul.x, soul.y + 0.5, 0, "#ffd700", 12, 6);
              this.ui.popScoreWorld(`COMBO x${this.scoreManager.coinCombo.streak}! +${comboBonus}`, soul.x, soul.y + 1.0, 0, "#ffd700");
              this.ui.toast(`COMBO x${this.scoreManager.coinCombo.streak}! +${comboBonus} COINS`);
            }
          },
          onTimerUpdate: (left, total, energy, bonus) => {
            this.ui.rocketUI.update(left, total, energy, bonus);
          },
          onEnd: () => {
            this.input.disableRocketControls(document.getElementById("gameCanvas"));
            this.ui.rocketUI.hide();
            this.ui.toast("🏁 Back to the adventure!");
          },
        }
      );

      const rCenter = this.player.getCollisionCenter();
      const rPrevCenter = this.player.getPrevCollisionCenter();

      this.collectibles.updateStarCrystals(
        dt, effectiveSpeed * dt, rCenter, rPrevCenter,
        (item) => {
          this.scoreManager.addStarCrystals(1);
          this.audio.coin();
          this.particles.burst(item.x, item.y, 0, "#38bdf8", 10, 5);
          this.ui.showCollectibleNotification("+1 STAR CRYSTAL", item.x, item.y + 0.5, 0, "#38bdf8");
        }
      );

      this.collectibles.updateSoulOrbs(
        dt, effectiveSpeed * dt, rCenter, rPrevCenter,
        (item) => {
          this.scoreManager.addSoulOrbs(1);
          this.audio.reward();
          this.particles.burst(item.x, item.y, 0, "#c084fc", 12, 6);
          this.ui.showCollectibleNotification("+1 SOUL ORB", item.x, item.y + 0.5, 0, "#c084fc");
        }
      );

      this.collectibles.updateAncientRelics(
        dt, effectiveSpeed * dt, rCenter, rPrevCenter,
        (item) => {
          this.scoreManager.addAncientRelics(1);
          this.audio.reward();
          this.particles.burst(item.x, item.y, 0, "#fbbf24", 16, 7);
          this.ui.showCollectibleNotification("★ LEGENDARY RELIC DISCOVERED! ★", item.x, item.y + 0.5, 0, "#fbbf24");
        }
      );

      this.collectibles.updateMultiplier2XPickups(
        dt, effectiveSpeed * dt, rCenter, rPrevCenter,
        (item) => {
          this.scoreManager.activateMultiplier(2, COIN_MULTIPLIER_CONFIG.twoX.duration);
          this.scoreManager.coinRunStats.multiplierPickupsCollected += 1;
          this.audio.power();
          this.particles.burst(item.x, item.y, 0, "#ffd700", 14, 6);
          this.ui.showCollectibleNotification("2X COIN MULTIPLIER ACTIVATED!", item.x, item.y + 0.5, 0, "#ffd700");
          this.ui.toast("2X COIN MULTIPLIER ACTIVATED!");
        }
      );

      this.collectibles.updateMultiplier3XPickups(
        dt, effectiveSpeed * dt, rCenter, rPrevCenter,
        (item) => {
          this.scoreManager.activateMultiplier(3, COIN_MULTIPLIER_CONFIG.threeX.duration);
          this.scoreManager.coinRunStats.multiplierPickupsCollected += 1;
          this.audio.reward();
          this.particles.burst(item.x, item.y, 0, "#8a2be2", 16, 7);
          this.ui.showCollectibleNotification("3X COIN MULTIPLIER ACTIVATED!", item.x, item.y + 0.5, 0, "#8a2be2");
          this.ui.toast("3X COIN MULTIPLIER ACTIVATED!");
        }
      );
    } else {
      const moveDist = effectiveSpeed * dt;

      this.collectibles.trySpawnStarCrystal(dt, false);
      this.collectibles.trySpawnSoulOrb(dt, false);
      this.collectibles.trySpawnAncientRelic(dt);
      this.collectibles.trySpawnMultiplier2X(dt);
      this.collectibles.trySpawnMultiplier3X(dt);

      const pPrevCenter = this.player.getPrevCollisionCenter();

      const sweptObstacles = this.abilityManager.takeSweptObstacles();
      if (sweptObstacles) {
        const { range, expireTime } = sweptObstacles;
        const now = performance.now();
        if (now < expireTime) {
          for (let i = this.obstacles.obstacles.length - 1; i >= 0; i--) {
            const o = this.obstacles.obstacles[i];
            const dx = o.x - this.player.x;
            if (dx < 0 && Math.abs(dx) < range && Math.abs(o.y - this.player.y) < 3) {
              this.scene.remove(o.mesh);
              this.obstacles.obstacles.splice(i, 1);
            }
          }
        }
        this.abilityManager.clearSweepState();
      }

      const destroyedState = this.abilityManager.getDestroyedState();
      if (destroyedState && performance.now() < destroyedState.expireTime) {
        const { range, width, frontOnly } = destroyedState;
        for (let i = this.obstacles.obstacles.length - 1; i >= 0; i--) {
          const o = this.obstacles.obstacles[i];
          const dx = o.x - this.player.x;
          if (frontOnly && dx <= 0) continue;
          if (dx < range && Math.abs(o.y - this.player.y) < width / 2) {
            this.scene.remove(o.mesh);
            this.obstacles.obstacles.splice(i, 1);
          }
        }
      }

      this.player.updateNormal(dt, effectiveSpeed, this.power.type === "shield", () => {
        const bonus = 25 * this.scoreManager.combo;
        this.scoreManager.addScore(bonus);
        this.audio.perfect();
        this.haptics.tap(16);
        this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#ffcf3f", 14, 6);
        this.ui.popScoreWorld(`PERFECT! +${bonus}`, this.player.x, this.player.y + 1.5, 0);
      });

      const pCenter = this.player.getCollisionCenter();

      this.obstacles.update(
        dt,
        moveDist,
        this.scoreManager.distance,
        pCenter,
        () => {
          this.player.airborneCleared = true;
          const pts = 5 * this.scoreManager.combo;
          this.scoreManager.addScore(pts);
          this.ui.popScoreWorld(`+${pts}`, this.player.x, this.player.y + 1.4, 0);
        },
        (o) => {
          const empState = this.abilityManager.getEmpState();
          if (empState && Math.abs(o.x - this.player.x) < empState.radius && Math.abs(o.y - this.player.y) < empState.radius) return;
          const roarState = this.abilityManager.getRoarState();
          if (roarState && Math.abs(o.x - this.player.x) < roarState.radius && Math.abs(o.y - this.player.y) < roarState.radius) return;
          if (!this.ghostMode.active) {
            this._handleHit();
          }
        },
        mode.obstacleDensityMult
      );

      this.abilityManager.applyMagnetAttraction(dt, pCenter);

      this.collectibles.updateNormal(
        dt,
        moveDist,
        this.lives,
        pCenter,
        pPrevCenter,
        this.power.type === "magnet",
        mode.coinSpawnMult,
        (c) => {
          const reward = this.scoreManager.addCoins(c.value);
          const combo = this.scoreManager.bumpCombo();
          const pts = (c.isGem ? 25 : 10) * combo;
          this.scoreManager.addScore(pts);
          this.audio.coin();
          this.particles.burst(c.x, c.y, 0, c.isGem ? "#38bdf8" : "#ffcf3f", 7, 4.5);
          this.ui.updateCombo(combo);
          this.ui.popScoreWorld(`+${pts}`, c.x, c.y + 0.4, 0);

          const comboBonus = this.scoreManager.processCoinCombo();
          if (comboBonus > 0) {
            this.scoreManager.addCoins(comboBonus);
            this.audio.power();
            this.particles.burst(c.x, c.y + 0.5, 0, "#ffd700", 12, 6);
            this.ui.popScoreWorld(`COMBO x${this.scoreManager.coinCombo.streak}! +${comboBonus}`, c.x, c.y + 1.0, 0, "#ffd700");
            this.ui.toast(`COMBO x${this.scoreManager.coinCombo.streak}! +${comboBonus} COINS`);
          }
        },
        (u) => this._handlePowerUp(u)
      );

      const bonusIntent = this.abilityManager.takeBonusCoinsIntent();
      if (bonusIntent) {
        this.collectibles.spawnBonusCoins(bonusIntent.count, bonusIntent.radius, bonusIntent.x, bonusIntent.y);
        this.audio.reward();
        this.particles.burst(bonusIntent.x, bonusIntent.y + 0.6, 0, "#e79bff", 12, 6);
        this.ui.toast("✨ Magic Shower! Bonus Coins!");
      }

      this.collectibles.updateStarCrystals(
        dt, moveDist, pCenter, pPrevCenter,
        (item) => {
          this.scoreManager.addStarCrystals(1);
          this.audio.coin();
          this.particles.burst(item.x, item.y, 0, "#38bdf8", 10, 5);
          this.ui.showCollectibleNotification("+1 STAR CRYSTAL", item.x, item.y + 0.5, 0, "#38bdf8");
        }
      );

      this.collectibles.updateSoulOrbs(
        dt, moveDist, pCenter, pPrevCenter,
        (item) => {
          this.scoreManager.addSoulOrbs(1);
          this.audio.reward();
          this.particles.burst(item.x, item.y, 0, "#c084fc", 12, 6);
          this.ui.showCollectibleNotification("+1 SOUL ORB", item.x, item.y + 0.5, 0, "#c084fc");
        }
      );

      this.collectibles.updateAncientRelics(
        dt, moveDist, pCenter, pPrevCenter,
        (item) => {
          this.scoreManager.addAncientRelics(1);
          this.audio.reward();
          this.particles.burst(item.x, item.y, 0, "#fbbf24", 16, 7);
          this.ui.showCollectibleNotification("★ LEGENDARY RELIC DISCOVERED! ★", item.x, item.y + 0.5, 0, "#fbbf24");
        }
      );

      this.collectibles.updateMultiplier2XPickups(
        dt, moveDist, pCenter, pPrevCenter,
        (item) => {
          this.scoreManager.activateMultiplier(2, COIN_MULTIPLIER_CONFIG.twoX.duration);
          this.scoreManager.coinRunStats.multiplierPickupsCollected += 1;
          this.audio.power();
          this.particles.burst(item.x, item.y, 0, "#ffd700", 14, 6);
          this.ui.showCollectibleNotification("2X COIN MULTIPLIER ACTIVATED!", item.x, item.y + 0.5, 0, "#ffd700");
          this.ui.toast("2X COIN MULTIPLIER ACTIVATED!");
        }
      );

      this.collectibles.updateMultiplier3XPickups(
        dt, moveDist, pCenter, pPrevCenter,
        (item) => {
          this.scoreManager.activateMultiplier(3, COIN_MULTIPLIER_CONFIG.threeX.duration);
          this.scoreManager.coinRunStats.multiplierPickupsCollected += 1;
          this.audio.reward();
          this.particles.burst(item.x, item.y, 0, "#8a2be2", 16, 7);
          this.ui.showCollectibleNotification("3X COIN MULTIPLIER ACTIVATED!", item.x, item.y + 0.5, 0, "#8a2be2");
          this.ui.toast("3X COIN MULTIPLIER ACTIVATED!");
        }
      );
    }

    this.particles.update(dt);
    this.cameraManager.update(dt, this.player.y, this.rocketMode.active);
    this.ui.updateHUD(this.scoreManager);
  }

  _handlePowerUp(u) {
    if (u.type === "key") {
      this.keys += 1;
      this.audio.coin();
      this.particles.burst(u.x, u.y, 0, "#fde047", 10, 5);
      if (this.keys >= CFG.keysForLife) {
        this.keys = 0;
        this.lives = Math.min(CFG.lives + 1, this.lives + 1);
        this.ui.buildLives(this.lives);
        this.ui.popScoreWorld("+1 ❤️", this.player.x, this.player.y + 1.6, 0);
        this.ui.toast("🔑 Extra Life!");
        this.audio.reward();
      } else {
        this.ui.popScoreWorld("🔑", u.x, u.y + 0.4, 0);
      }
      this.ui.updateKeys(this.keys, this.lives);
      return;
    }

    if (u.type === "rocket") {
      if (this.rocketMode.start()) {
        this.obstacles.reset();
        this.input.enableRocketControls(document.getElementById("gameCanvas"));
        this.audio.rocketActivate();
        this.haptics.tap(24);
        this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#ff9f43", 18, 6.5);
        this.ui.toast("🚀 30s Rocket Bonus Mode!");
        this.ui.rocketUI.show(CFG.rocketDuration);
      }
      return;
    }

    this.power = { type: u.type, time: CFG.powerDuration };
    const combo = this.scoreManager.bumpCombo();
    this.ui.updateCombo(combo);
    if (u.type === "shield") this.audio.shield();
    else this.audio.power();
    this.haptics.tap(16);
    const label = u.type === "shield" ? "🛡️ Shield!" : u.type === "magnet" ? "✨ Magnet!" : "⚡ Slow-Mo!";
    this.ui.popScoreWorld(label, u.x, u.y + 0.5, 0);
    this.particles.burst(u.x, u.y, 0, "#35d6a4", 14, 5.5);
    this.ui.showPower(u.type);
  }

  _handleHit() {
    if (this.player.invuln > 0) return;

    if (this.power.type === "shield") {
      this.power = { type: null, time: 0 };
      this.ui.hidePower();
      this.player.invuln = 1.25;
      this.audio.hit();
      this.haptics.tap(28);
      this.cameraManager.triggerShake(0.42);
      this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#38bdf8", 18, 6);
      this.ui.popScoreWorld("Shield! 🛡️", this.player.x, this.player.y + 1.5, 0);
      return;
    }

    this.lives -= 1;
    this.player.invuln = 1.45;
    this.scoreManager.resetCombo();
    this.characterManager.setAnimationState(ANIM_STATES.HIT, { fadeDuration: 0.05, forceRestart: true });
    this.audio.hit();
    this.haptics.tap(40);
    this.cameraManager.triggerShake(0.58);
    const meta = getCharacterById(this.characterManager.getEquippedId());
    this.particles.burst(this.player.x, this.player.y + 0.6, 0, meta.accentColor, 20, 6.5);
    this.ui.popScoreWorld("-1 Life", this.player.x, this.player.y + 1.5, 0);
    this.ui.buildLives(this.lives);
    this.ui.updateCombo(1);

    if (this.lives <= 0) {
      this.gameOver();
    }
  }
}