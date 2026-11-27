import { COIN_MULTIPLIER_CONFIG, COIN_COMBO_CONFIG } from "../core/GameConfig.js";

export class ScoreManager {
  constructor(storage) {
    this.storage = storage;
    this.score = 0;
    this.distance = 0;
    this.coins = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.level = 1;

    // Version 1.1 special collectible current-run counters
    this.runStarCrystals = 0;
    this.runSoulOrbs = 0;
    this.runAncientRelics = 0;
    this.runGhostModes = 0;

    // Version 1.3 coin multiplier state (run-based, not persisted across reloads)
    this.coinMultiplier = {
      active: false,
      type: 1, // 1, 2, or 3
      timeLeft: 0,
    };

    // Version 1.3 coin combo streak state (run-based, not persisted across reloads)
    this.coinCombo = {
      streak: 0,
      highestStreak: 0,
      timeLeft: 0,
      lastAwardedMilestone: 0, // highest streak milestone rewarded in this streak
      totalComboBonusCoins: 0,
    };

    // Version 1.3 coin run statistics for Game Over display
    this.coinRunStats = {
      baseCoins: 0,
      multiplierBonus: 0,
      comboBonus: 0,
      multiplierPickupsCollected: 0,
    };
  }

  reset() {
    this.score = 0;
    this.distance = 0;
    this.coins = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.level = 1;
    // Reset run counters but NOT persistent balances
    this.runStarCrystals = 0;
    this.runSoulOrbs = 0;
    this.runAncientRelics = 0;
    this.runGhostModes = 0;

    // Version 1.3 multiplier state resets on new run
    this.coinMultiplier.active = false;
    this.coinMultiplier.type = 1;
    this.coinMultiplier.timeLeft = 0;
    // Version 1.3 combo state resets on new run
    this.coinCombo.streak = 0;
    this.coinCombo.highestStreak = 0;
    this.coinCombo.timeLeft = 0;
    this.coinCombo.lastAwardedMilestone = 0;
    this.coinCombo.totalComboBonusCoins = 0;
    // Version 1.3 coin run statistics reset on new run
    this.coinRunStats.baseCoins = 0;
    this.coinRunStats.multiplierBonus = 0;
    this.coinRunStats.comboBonus = 0;
    this.coinRunStats.multiplierPickupsCollected = 0;
  }

  update(dt, speed) {
    this.distance += speed * dt * 1.15;
    this.score += speed * dt * 0.65;

    let comboDropped = false;
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0 && this.combo > 1) {
        this.combo = 1;
        comboDropped = true;
      }
    }

    // Version 1.3: Update multiplier timer
    if (this.coinMultiplier.active && this.coinMultiplier.timeLeft > 0) {
      this.coinMultiplier.timeLeft -= dt;
      if (this.coinMultiplier.timeLeft <= 0) {
        this.coinMultiplier.active = false;
        this.coinMultiplier.type = 1;
        this.coinMultiplier.timeLeft = 0;
      }
    }

    // Version 1.3: Update combo timer
    if (this.coinCombo.timeLeft > 0) {
      this.coinCombo.timeLeft -= dt;
      if (this.coinCombo.timeLeft <= 0) {
        // Combo streak expired
        this.coinCombo.streak = 0;
        this.coinCombo.lastAwardedMilestone = 0;
        this.coinCombo.timeLeft = 0;
      }
    }

    const nextLevel = 1 + Math.floor(this.distance / 250);
    const leveledUp = nextLevel > this.level;
    if (leveledUp) {
      this.level = nextLevel;
    }

    return { comboDropped, leveledUp, level: this.level };
  }

  addScore(amount) {
    this.score += amount;
  }

  /**
   * Centralized coin reward calculation.
   * Applies active multiplier to base coin value.
   * Returns { base, final, multiplier } for tracking.
   */
  addCoins(baseAmount) {
    const effectiveMultiplier = this.coinMultiplier.active ? this.coinMultiplier.type : 1;
    const finalCoins = Math.floor(baseAmount * effectiveMultiplier);
    const bonusFromMultiplier = finalCoins - baseAmount;

    this.coins += finalCoins;
    this.storage.data.coins += finalCoins;
    this.storage.data.totalCoins += finalCoins;

    // Track run statistics for Game Over
    this.coinRunStats.baseCoins += baseAmount;
    this.coinRunStats.multiplierBonus += bonusFromMultiplier;

    return { base: baseAmount, final: finalCoins, multiplier: effectiveMultiplier };
  }

  addStarCrystals(amount) {
    this.runStarCrystals += amount;
    this.storage.data.starCrystals += amount;
  }

  addSoulOrbs(amount) {
    this.runSoulOrbs += amount;
    this.storage.data.soulOrbs += amount;
  }

  addAncientRelics(amount) {
    this.runAncientRelics += amount;
    this.storage.data.ancientRelics += amount;
  }

  addGhostModes(amount) {
    this.runGhostModes += amount;
  }

  /**
   * Version 1.3: Activate a coin multiplier.
   * Stacking policy: higher multiplier replaces lower; same multiplier refreshes duration.
   * Maximum duration is capped at config maxDuration.
   */
  activateMultiplier(multiplierType, durationSeconds) {
    if (multiplierType <= 1) return; // no-op for 1X

    const config = multiplierType === 2
      ? COIN_MULTIPLIER_CONFIG.twoX
      : multiplierType === 3
        ? COIN_MULTIPLIER_CONFIG.threeX
        : null;

    if (!config) return;

    const maxDuration = config.maxDuration || durationSeconds;

    // Same multiplier: refresh duration (cap at maxDuration)
    if (this.coinMultiplier.active && this.coinMultiplier.type === multiplierType) {
      this.coinMultiplier.timeLeft = Math.min(
        this.coinMultiplier.timeLeft + durationSeconds,
        maxDuration
      );
      return;
    }

    // Different multiplier: higher replaces lower
    if (!this.coinMultiplier.active || multiplierType > this.coinMultiplier.type) {
      this.coinMultiplier.active = true;
      this.coinMultiplier.type = multiplierType;
      this.coinMultiplier.timeLeft = Math.min(durationSeconds, maxDuration);
    }
    // If 3X is active and 2X is collected: keep 3X (no downgrade)
  }

  /**
   * Version 1.3: Process a coin collection for combo streak.
   * Increments streak, refreshes timer, checks milestones.
   * Returns bonus coins awarded (0 if none).
   */
  processCoinCombo() {
    if (!COIN_COMBO_CONFIG.enabled) return 0;

    // Increment streak
    this.coinCombo.streak += 1;

    // Update highest streak
    if (this.coinCombo.streak > this.coinCombo.highestStreak) {
      this.coinCombo.highestStreak = this.coinCombo.streak;
    }

    // Refresh combo timer
    this.coinCombo.timeLeft = COIN_COMBO_CONFIG.comboWindow;

    // Check milestones (each milestone pays once per streak)
    let bonusCoins = 0;
    for (const milestone of COIN_COMBO_CONFIG.milestones) {
      if (
        this.coinCombo.streak >= milestone.streak &&
        this.coinCombo.lastAwardedMilestone < milestone.streak
      ) {
        this.coinCombo.lastAwardedMilestone = milestone.streak;
        bonusCoins += milestone.bonus;
        this.coinCombo.totalComboBonusCoins += milestone.bonus;
        this.coinRunStats.comboBonus += milestone.bonus;
      }
    }

    return bonusCoins;
  }

  /**
   * Version 1.3: Reset combo streak (called on timer expiry or game state change).
   */
  resetComboStreak() {
    this.coinCombo.streak = 0;
    this.coinCombo.timeLeft = 0;
    this.coinCombo.lastAwardedMilestone = 0;
  }

  bumpCombo() {
    this.combo += 1;
    this.comboTimer = 2.6;
    if (this.combo > this.storage.data.maxCombo) {
      this.storage.data.maxCombo = this.combo;
    }
    return this.combo;
  }

  resetCombo() {
    this.combo = 1;
    this.comboTimer = 0;
  }
}

