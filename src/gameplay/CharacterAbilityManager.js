/**
 * Version 1.4: Character Special Abilities Manager.
 *
 * Every playable character has a unique signature ability granted automatically
 * when equipped. Abilities are character-specific (NOT collectible power-ups).
 *
 * Architecture:
 *   - CHARACTER_ABILITIES config (GameConfig.js) defines per-character ability
 *   - CharacterAbilityManager holds runtime state (cooldown, duration, active)
 *   - Effect handlers execute gameplay logic using existing physics/collision
 *   - Integration via Game.js _update() lifecycle (deltaTime-based)
 *
 * Safety rules:
 *   - No ability stacks with itself
 *   - No ability bypasses its own cooldown
 *   - Abilities disabled during Rocket Mode
 *   - All effects use existing PlayerController/game physics
 *   - Shared GLB materials are never modified globally
 */
import * as THREE from "three";
import { CHARACTER_ABILITIES } from "../core/GameConfig.js";

export class CharacterAbilityManager {
  constructor(
    player,
    particles,
    audio,
    haptics,
    collectibleManager,
    scoreManager,
    cameraManager,
    characterManager,
  ) {
    this.player = player;
    this.particles = particles;
    this.audio = audio;
    this.haptics = haptics;
    this.collectibles = collectibleManager;
    this.scoreManager = scoreManager;
    this.cameraManager = cameraManager;
    this.characterManager = characterManager;

    // Runtime state
    this.active = false;
    this.abilityId = null;
    this.config = null;
    this.cooldownTimeLeft = 0;
    this.durationTimeLeft = 0;

    // Statistics (run-based, not persisted)
    this.activations = 0;
    this.totalActiveTime = 0;

    // Per-ability effect state (prevents double-application)
    this._effectState = new Map();

    // Bound effect handlers
    this._effectHandlers = new Map();
    this._registerEffectHandlers();

    // Rocket mode flag (set by Game.js)
    this._rocketModeActive = false;
  }

  // ── Configuration ──────────────────────────────────────────────────────────

  /**
   * Get the ability config for the currently equipped character.
   */
  getCurrentConfig() {
    const equippedId = this.characterManager.getEquippedId();
    return CHARACTER_ABILITIES[equippedId] || null;
  }

  /**
   * Refresh config when character changes. Call after equip/unequip.
   */
  refreshConfig() {
    const cfg = this.getCurrentConfig();
    this.config = cfg;
    // Clear active ability state when switching characters
    this.active = false;
    this.abilityId = null;
    this.durationTimeLeft = 0;
    this._effectState.clear();
    return cfg;
  }

  /**
   * Check if ability can be activated right now.
   */
  canActivate() {
    if (!this.config) return false;
    if (this.active) return false;
    if (this.cooldownTimeLeft > 0) return false;
    if (this._rocketModeActive && !this.config.rocketSafe) return false;
    return true;
  }

  getConfigDisplay() {
    if (!this.config) return null;
    return {
      id: this.config.abilityId,
      name: this.config.name,
      icon: this.config.icon,
      cooldown: this.config.cooldown,
      duration: this.config.duration,
      active: this.active,
      cooldownTimeLeft: Math.max(0, this.cooldownTimeLeft),
      durationTimeLeft: Math.max(0, this.durationTimeLeft),
    };
  }

  // ── Effect Handler Registration ────────────────────────────────────────────

  _registerEffectHandlers() {
    // Dash-type abilities
    this._effectHandlers.set("peck_boost", this._effectPeckBoost.bind(this));
    this._effectHandlers.set("quick_step", this._effectQuickStep.bind(this));

    // Gravity-type abilities
    this._effectHandlers.set("ice_slide", this._effectIceSlide.bind(this));
    this._effectHandlers.set("zero_g", this._effectZeroG.bind(this));

    // Jump-type abilities
    this._effectHandlers.set("leap_frog", this._effectLeapFrog.bind(this));
    this._effectHandlers.set("bunny_hop", this._effectBunnyHop.bind(this));

    // Invulnerability-type abilities
    this._effectHandlers.set("ninja_reflex", this._effectNinjaReflex.bind(this));
    this._effectHandlers.set("bamboo_shield", this._effectBambooShield.bind(this));

    // Obstacle-type abilities
    this._effectHandlers.set("emp_pulse", this._effectEmpPulse.bind(this));
    this._effectHandlers.set("fire_breath", this._effectFireBreath.bind(this));
    this._effectHandlers.set("tiger_roar", this._effectTigerRoar.bind(this));
    this._effectHandlers.set("dinosaur_tail_sweep", this._effectDinosaurTailSweep.bind(this));

    // Reward-type abilities
    this._effectHandlers.set("magic_shower", this._effectMagicShower.bind(this));

    // Magnet-type abilities
    this._effectHandlers.set("gravity_well", this._effectGravityWell.bind(this));
    this._effectHandlers.set("pack_hunt", this._effectPackHunt.bind(this));

    // Speed-type abilities
    this._effectHandlers.set("adrenaline", this._effectAdrenaline.bind(this));
  }

  // ── Activation ─────────────────────────────────────────────────────────────

  /**
   * Attempt to activate the equipped character's ability.
   * Returns true if activation succeeded.
   */
  activate() {
    if (!this.canActivate()) return false;

    this.active = true;
    this.abilityId = this.config.abilityId;
    this.durationTimeLeft = this.config.duration;
    this.cooldownTimeLeft = this.config.cooldown;
    this.activations += 1;

    // Execute effect
    const handler = this._effectHandlers.get(this.abilityId);
    if (handler) {
      try {
        handler();
      } catch (err) {
        console.warn("Ability effect error:", err);
        this.active = false;
        this.abilityId = null;
        this.durationTimeLeft = 0;
        return false;
      }
    }

    // Audio/visual feedback
    this.audio.power();
    this.haptics.tap(20);
    this.cameraManager.triggerShake(0.25);

    return true;
  }

  /**
   * Called each game frame (deltaTime-based).
   * Updates cooldown and duration timers, expires active effects.
   */
  update(dt) {
    // Update cooldown
    if (this.cooldownTimeLeft > 0) {
      this.cooldownTimeLeft = Math.max(0, this.cooldownTimeLeft - dt);
    }

    // Update active duration
    if (this.active && this.durationTimeLeft > 0) {
      this.durationTimeLeft = Math.max(0, this.durationTimeLeft - dt);
      this.totalActiveTime += dt;

      if (this.durationTimeLeft <= 0) {
        this._expire();
      }
    }
  }

  /**
   * Expire an active ability effect. Restores state, cleans up.
   */
  _expire() {
    this.active = false;
    this.abilityId = null;
    this.durationTimeLeft = 0;

    // Restore player state modified by effects
    this._restorePlayerState();

    // Clear per-ability effect state
    this._effectState.clear();
  }

  /**
   * Restore player controller state to defaults after ability expires.
   */
  _restorePlayerState() {
    if (this.player._abilityGravityScale !== undefined) {
      this.player._abilityGravityScale = 1;
    }
    if (this.player._abilitySpeedMult !== undefined) {
      this.player._abilitySpeedMult = 1;
    }
    if (this.player._abilityJumpV !== undefined) {
      delete this.player._abilityJumpV;
    }
    if (this.player._abilityDoubleJumpV !== undefined) {
      delete this.player._abilityDoubleJumpV;
    }
    if (this.player._abilityInvulnUntil !== undefined) {
      delete this.player._abilityInvulnUntil;
    }
    if (this.player._bambooShieldHits !== undefined) {
      delete this.player._bambooShieldHits;
      if (this.player._bambooShieldMesh) {
        this.player._bambooShieldMesh.visible = false;
      }
    }
    if (this.player._abilityGhostActive !== undefined) {
      this.player._abilityGhostActive = false;
      this.player.removeGhostEffect();
    }
  }

  /**
   * Clear all ability state. Called on Game Over, menu return, restart.
   */
  clear() {
    this.active = false;
    this.abilityId = null;
    this.config = null;
    this.cooldownTimeLeft = 0;
    this.durationTimeLeft = 0;
    this._effectState.clear();
    this._restorePlayerState();
  }

  /**
   * Set Rocket Mode active state. Abilities disabled during Rocket Mode.
   */
  setRocketMode(active) {
    this._rocketModeActive = active;
    if (active && this.active) {
      this._expire();
    }
  }

  // ── Query methods for Game.js obstacle/coin integration ────────────────────

  /**
   * Magnet attraction for abilities (applied in Game.js update loop).
   * Returns true if any coin was attracted this frame.
   */
  applyMagnetAttraction(dt, playerCenter) {
    const state = this._effectState.get("magnet");
    if (!state) return false;

    const now = performance.now();
    if (state.endTime && now >= state.endTime) {
      this._effectState.delete("magnet");
      return false;
    }

    let attracted = false;
    const r = state.radius;

    for (const c of this.collectibles.coins) {
      if (c.got || c.x < -16) continue;
      const dx = playerCenter.x - c.x;
      const dy = playerCenter.y - c.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < r * r && distSq > 0.01) {
        const dist = Math.sqrt(distSq);
        const pull = state.pullForce || 8;
        c.x += (dx / dist) * pull * dt;
        c.y += (dy / dist) * pull * dt;
        c.mesh.position.set(c.x, c.y, 0);
        attracted = true;
      }
    }
    return attracted;
  }

  /**
   * Check if an obstacle should be disabled (EMP pulse).
   * Called from Game.js obstacle update.
   */
  isObstacleDisabled(obstacleId) {
    const state = this._effectState.get("empDisabled");
    if (!state) return false;
    return state.disabledIds.has(obstacleId);
  }

  /**
   * Check if an obstacle should be stunned (Tiger roar).
   */
  isObstacleStunned(obstacleId) {
    const state = this._effectState.get("stunned");
    if (!state) return false;
    return state.stunnedIds.has(obstacleId);
  }

  /**
   * Check if an obstacle was swept by tail sweep (Dinosaur).
   */
  isObstacleSwept(obstacleId) {
    const state = this._effectState.get("swept");
    if (!state) return false;
    return state.sweptIds.has(obstacleId);
  }

  /**
   * Get bonus coins intent (Unicorn magic shower).
   * Returns { count, radius, x, y } or null.
   */
  takeBonusCoinsIntent() {
    const intent = this._bonusCoinsIntent;
    if (!intent) return null;
    const now = performance.now();
    if (now >= intent.expireTime) {
      this._bonusCoinsIntent = null;
      return null;
    }
    this._bonusCoinsIntent = null;
    return intent;
  }

  /**
   * Get EMP pulse state (Robot).
   * Returns { radius, expireTime } or null.
   */
  getEmpState() {
    const state = this._effectState.get("empDisabled");
    if (!state) return null;
    const now = performance.now();
    if (now >= state.expireTime) {
      this._effectState.delete("empDisabled");
      return null;
    }
    return { radius: state.radius, expireTime: state.expireTime };
  }

  /**
   * Get Tiger Roar state.
   * Returns { radius, expireTime } or null.
   */
  getRoarState() {
    const state = this._effectState.get("stunned");
    if (!state) return null;
    const now = performance.now();
    if (now >= state.expireTime) {
      this._effectState.delete("stunned");
      return null;
    }
    return { radius: state.radius, expireTime: state.expireTime };
  }

  /**
   * Get Fire Breath destroyed state (Dragon).
   * Returns { range, width, frontOnly, expireTime } or null.
   */
  getDestroyedState() {
    const state = this._effectState.get("destroyed");
    if (!state) return null;
    const now = performance.now();
    if (now >= state.expireTime) {
      this._effectState.delete("destroyed");
      return null;
    }
    return {
      range: state.range,
      width: state.width,
      frontOnly: state.frontOnly,
      expireTime: state.expireTime,
    };
  }

  /**
   * Get tail sweep intent (Dinosaur).
   * Returns { range, expireTime } or null.
   */
  takeSweptObstacles() {
    const intent = this._sweptObstaclesIntent;
    if (!intent) return null;
    const now = performance.now();
    if (now >= intent.expireTime) {
      this._sweptObstaclesIntent = null;
      return null;
    }
    this._sweptObstaclesIntent = null;
    return intent;
  }

  clearSweepState() {
    this._sweptObstaclesIntent = null;
  }

  // ── Effect Implementations ────────────────────────────────────────────────

  // A. Dash abilities ---------------------------------------------------------

  _effectPeckBoost() {
    const p = this.config.params;
    this.player.vy = Math.max(this.player.vy, p.dashSpeed);
    this.player.jumps = 2;
    this._effectState.set("magnet", {
      radius: p.magnetRadius,
      endTime: performance.now() + this.config.duration * 1000,
    });
    this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#ffd93b", 14, 6);
    this._applyVisualOverlay("#ffd93b", 0.5);
  }

  _effectQuickStep() {
    const p = this.config.params;
    this.player.vy = Math.max(this.player.vy, p.dashSpeed);
    this.player.jumps = 2;
    this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#fb923c", 12, 5);
    this._applyVisualOverlay("#fb923c", 0.4);
  }

  // B. Gravity abilities ------------------------------------------------------

  _effectIceSlide() {
    const p = this.config.params;
    this.player._abilityGravityScale = p.gravityScale;
    this.particles.burst(this.player.x, this.player.y + 0.6, 0, p.trailColor, 12, 5);
    this._applyVisualOverlay(p.trailColor, 0.5);
  }

  _effectZeroG() {
    const p = this.config.params;
    this.player._abilityGravityScale = p.gravityScale;
    this.player._abilityMaxFallV = p.maxFallV;
    this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#60a5fa", 16, 6);
    this._applyVisualOverlay("#60a5fa", 0.6);
  }

  // C. Jump abilities ---------------------------------------------------------

  _effectLeapFrog() {
    const p = this.config.params;
    this.player.vy = p.jumpV;
    this.player.jumps = 0;
    this.player.onGround = false;
    this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#5ecb5e", 16, 6);
    this._applyVisualOverlay("#5ecb5e", 0.5);
  }

  _effectBunnyHop() {
    const p = this.config.params;
    this.player._abilityJumpV = p.jumpV;
    this.player._abilityDoubleJumpV = p.doubleJumpV;
    this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#f472b6", 14, 5);
    this._applyVisualOverlay("#f472b6", 0.4);
  }

  // D. Invulnerability abilities ---------------------------------------------

  _effectNinjaReflex() {
    const p = this.config.params;
    this.player._abilitySpeedMult = p.speedMult;
    this.player._abilityInvulnUntil = performance.now() + p.invuln * 1000;
    this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#f6a26b", 16, 6);
    this._applyVisualOverlay("#f6a26b", 0.5);
  }

  _effectBambooShield() {
    const p = this.config.params;
    this.player._bambooShieldHits = p.hits;
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.98, 16, 12),
      new THREE.MeshStandardMaterial({
        color: p.color,
        emissive: p.color,
        emissiveIntensity: 0.6,
        transparent: true,
        opacity: 0.4,
      }),
    );
    mesh.position.y = 0.72;
    this.player.group.add(mesh);
    this.player._bambooShieldMesh = mesh;
    this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#e2e8f0", 14, 6);
  }

  // E. Obstacle abilities -----------------------------------------------------

  _effectEmpPulse() {
    const p = this.config.params;
    const now = performance.now();
    this._effectState.set("empDisabled", {
      radius: p.radius,
      expireTime: now + p.disableSec * 1000,
    });
    this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#38bdf8", 18, 7);
    this._applyVisualOverlay("#38bdf8", 0.6);
  }

  _effectFireBreath() {
    const p = this.config.params;
    const now = performance.now();
    this._effectState.set("destroyed", {
      range: p.range,
      width: p.width,
      frontOnly: true,
      expireTime: now + 0.1,
    });
    this.particles.burst(this.player.x + 4, this.player.y + 0.6, 0, "#f97316", 20, 8);
    this._applyVisualOverlay("#f97316", 0.5);
  }

  _effectTigerRoar() {
    const p = this.config.params;
    const now = performance.now();
    this._effectState.set("stunned", {
      radius: p.radius,
      expireTime: now + p.stunSec * 1000,
    });
    this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#f97316", 16, 6);
    this._applyVisualOverlay("#f97316", 0.5);
  }

  _effectDinosaurTailSweep() {
    const p = this.config.params;
    const now = performance.now();
    this._sweptObstaclesIntent = {
      range: p.range,
      expireTime: now + 0.1,
    };
    this.particles.burst(this.player.x - 4, this.player.y + 0.6, 0, "#22c55e", 18, 7);
    this._applyVisualOverlay("#22c55e", 0.4);
  }

  // F. Reward abilities -------------------------------------------------------

  _effectMagicShower() {
    const p = this.config.params;
    this._bonusCoinsIntent = {
      count: p.coinCount,
      radius: p.radius,
      x: this.player.x,
      y: this.player.y,
      expireTime: performance.now() + 0.1,
    };
    this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#e79bff", 16, 7);
    this._applyVisualOverlay("#e79bff", 0.6);
  }

  // G. Magnet abilities -------------------------------------------------------

  _effectGravityWell() {
    const p = this.config.params;
    this._effectState.set("magnet", {
      radius: p.radius,
      pullForce: p.pullForce,
      endTime: performance.now() + this.config.duration * 1000,
    });
    this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#a855f7", 16, 6);
    this._applyVisualOverlay("#a855f7", 0.5);
  }

  _effectPackHunt() {
    const p = this.config.params;
    this.player._abilitySpeedMult = p.speedMult;
    this._effectState.set("magnet", {
      radius: p.magnetRadius,
      endTime: performance.now() + this.config.duration * 1000,
    });
    this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#94a3b8", 14, 6);
    this._applyVisualOverlay("#94a3b8", 0.4);
  }

  // H. Speed abilities --------------------------------------------------------

  _effectAdrenaline() {
    const p = this.config.params;
    this.player._abilitySpeedMult = p.speedMult;
    this.player._abilityJumpV = p.jumpV;
    this.particles.burst(this.player.x, this.player.y + 0.6, 0, "#ff7849", 16, 6);
    this._applyVisualOverlay("#ff7849", 0.5);
  }

  // ── Helper Methods ─────────────────────────────────────────────────────────

  /**
   * Apply a temporary visual overlay to the player (cloned materials, safe).
   */
  _applyVisualOverlay(color, opacity) {
    const cloneMap = new Map();
    const traverse = (obj) => {
      if (obj.isMesh && obj.material) {
        if (!cloneMap.has(obj)) {
          cloneMap.set(obj, obj.material);
        }
        const orig = cloneMap.get(obj);
        const clone = orig.clone();
        clone.transparent = true;
        clone.opacity = opacity;
        clone.emissive = new THREE.Color(color);
        clone.emissiveIntensity = 0.8;
        obj.material = clone;
      }
      obj.children.forEach(traverse);
    };
    traverse(this.player.group);
    this._effectState.set("overlay", { map: cloneMap, color });
  }

  /**
   * Restore visual overlay materials.
   */
  _restoreVisualOverlay() {
    const state = this._effectState.get("overlay");
    if (!state) return;
    const restore = (obj) => {
      if (obj.isMesh && state.map.has(obj)) {
        obj.material = state.map.get(obj);
        state.map.delete(obj);
      }
      obj.children.forEach(restore);
    };
    restore(this.player.group);
  }
}
