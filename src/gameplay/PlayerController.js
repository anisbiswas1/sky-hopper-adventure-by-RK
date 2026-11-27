import * as THREE from "three";
import { CFG } from "../core/GameConfig.js";
import { ANIM_STATES } from "../characters/CharacterAnimationController.js";

/**
 * Controls the 3D player entity, normal jump/double-jump physics,
 * shield bubble, rocket jet flame, ground shadow, and animation states.
 */
export class PlayerController {
  constructor(scene, characterManager, particles, audio, haptics) {
    this.scene = scene;
    this.characterManager = characterManager;
    this.particles = particles;
    this.audio = audio;
    this.haptics = haptics;

    this.group = new THREE.Group();
    this.group.position.set(CFG.playerX, CFG.groundY, 0);
    this.group.add(this.characterManager.activeGroup);
    this.scene.add(this.group);

    this.x = CFG.playerX;
    this.y = CFG.groundY;
    this.z = 0;
    this.prevX = CFG.playerX;
    this.prevY = CFG.groundY;
    this.prevZ = 0;
    this.vy = 0;
    this.radius = CFG.playerRadius;
    this.jumps = 0;
    this.onGround = true;
    this.airborneCleared = false;
    this.invuln = 0;
    this.squash = 1;
    this.stretch = 1;
    this.landCooldown = 0;

    // Version 1.2: Ghost mode visual effect state
    this._ghostActive = false;
    this._originalMaterials = new Map();

    this._buildEffects();
  }

  _buildEffects() {
    // Ground contact shadow
    const shadowGeo = new THREE.CircleGeometry(0.65, 24);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    this.shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    this.shadowMesh.rotation.x = -Math.PI * 0.5;
    this.shadowMesh.position.set(this.x, 0.03, 0);
    this.scene.add(this.shadowMesh);

    // Shield bubble
    const shieldGeo = new THREE.SphereGeometry(0.98, 20, 16);
    const shieldMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.3,
      roughness: 0.1,
      metalness: 0.1,
    });
    this.shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
    this.shieldMesh.position.y = 0.72;
    this.shieldMesh.visible = false;
    this.group.add(this.shieldMesh);

    // Rocket jet flame cone
    const flameGeo = new THREE.ConeGeometry(0.24, 0.9, 10);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xff9f43,
      transparent: true,
      opacity: 0.9,
    });
    this.flameMesh = new THREE.Mesh(flameGeo, flameMat);
    this.flameMesh.rotation.z = Math.PI * 0.5;
    this.flameMesh.position.set(-0.68, 0.45, 0);
    this.flameMesh.visible = false;
    this.group.add(this.flameMesh);
  }

  reset() {
    this.x = CFG.playerX;
    this.y = CFG.groundY;
    this.z = 0;
    this.prevX = CFG.playerX;
    this.prevY = CFG.groundY;
    this.prevZ = 0;
    this.vy = 0;
    this.jumps = 0;
    this.onGround = true;
    this.airborneCleared = false;
    this.invuln = 0;
    this.squash = 1;
    this.stretch = 1;
    this.landCooldown = 0;

    // Clear ghost mode visual effect
    this.removeGhostEffect();

    this.group.position.set(this.x, this.y, 0);
    this.group.scale.set(1, 1, 1);
    this.group.rotation.set(0, 0, 0);
    this.group.visible = true;
    this.shieldMesh.visible = false;
    this.flameMesh.visible = false;
    this.characterManager.setAnimationState(ANIM_STATES.IDLE, { fadeDuration: 0.1 });
  }

  jump(accentColor = "#ffd93b") {
    if (this.jumps === 0) {
      this.vy = CFG.jumpV;
      this.jumps = 1;
      this.onGround = false;
      this.airborneCleared = false;
      this.squash = 0.78;
      this.stretch = 1.28;
      this.audio.jump();
      this.haptics.tap(10);
      this.particles.burst(this.x, this.y + 0.2, 0, "#ffffff", 7, 4.2);
      this.characterManager.setAnimationState(ANIM_STATES.JUMP_START, { fadeDuration: 0.06, forceRestart: true });
      return true;
    }
    if (this.jumps === 1) {
      // Double jump works automatically while airborne
      this.vy = CFG.doubleJumpV;
      this.jumps = 2;
      this.squash = 0.78;
      this.stretch = 1.26;
      this.audio.doubleJump();
      this.haptics.tap(12);
      this.particles.burst(this.x, this.y + 0.6, 0, accentColor, 12, 5.2);
      this.characterManager.setAnimationState(ANIM_STATES.DOUBLE_JUMP, { fadeDuration: 0.06, forceRestart: true });
      return true;
    }
    return false;
  }

  updateNormal(dt, speed, hasShield, onPerfectLanding) {
    if (this.invuln > 0) this.invuln = Math.max(0, this.invuln - dt);
    if (this.landCooldown > 0) this.landCooldown = Math.max(0, this.landCooldown - dt);

    // Store previous position before physics update (for swept collision)
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;

    this.vy -= CFG.gravity * dt;
    this.y += this.vy * dt;

    if (this.y <= CFG.groundY) {
      if (!this.onGround) {
        if (this.airborneCleared) {
          onPerfectLanding?.();
          this.airborneCleared = false;
        }
      this.onGround = true;
      this.jumps = 0;
      this.squash = 1.24;
        this.stretch = 0.78;
        this.landCooldown = 0.16;
        this.audio.land();
        this.particles.burst(this.x, 0.08, 0, "#e2e8f0", 5, 3.0);
        this.characterManager.setAnimationState(ANIM_STATES.LAND, { fadeDuration: 0.06, forceRestart: true });
      }
      this.y = CFG.groundY;
      this.vy = 0;
    }

    // Animation state machine
    if (this.onGround && this.landCooldown <= 0) {
      const runRate = 0.85 + speed * 0.045;
      this.characterManager.setAnimationState(ANIM_STATES.RUN, { fadeDuration: 0.12, timeScale: runRate });
    } else if (!this.onGround) {
      if (this.jumps === 2) {
        this.characterManager.setAnimationState(ANIM_STATES.DOUBLE_JUMP, { fadeDuration: 0.08 });
      } else if (this.vy > 1.2) {
        this.characterManager.setAnimationState(ANIM_STATES.JUMP_UP, { fadeDuration: 0.1 });
      } else if (this.vy < -1.5) {
        this.characterManager.setAnimationState(ANIM_STATES.FALL, { fadeDuration: 0.12 });
      }
    }

    this._syncVisuals(dt, hasShield, false, 0);
  }

  updateRocket(dt, nextY, velocityY, thrustDir, hasShield) {
    // Store previous position before physics update (for swept collision)
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;

    this.y = nextY;
    this.vy = velocityY;
    this.onGround = false;
    this.jumps = 0;

    if (thrustDir > 0) {
      this.characterManager.setAnimationState(ANIM_STATES.ROCKET_ASCEND, { fadeDuration: 0.1 });
      this.audio.rocketThrust();
      if (Math.random() < 0.65) {
        this.particles.spawn(this.x - 0.7, this.y + 0.45, 0, {
          color: Math.random() < 0.5 ? "#ff9f43" : "#fde047",
          vx: -6 - Math.random() * 3,
          vy: (Math.random() - 0.5) * 1.5,
          grav: 0,
          life: 0.25,
          size: 0.9,
        });
      }
    } else if (thrustDir < 0) {
      this.characterManager.setAnimationState(ANIM_STATES.ROCKET_DESCEND, { fadeDuration: 0.1 });
    } else {
      this.characterManager.setAnimationState(ANIM_STATES.ROCKET_HOVER, { fadeDuration: 0.15 });
    }

    this._syncVisuals(dt, hasShield, true, thrustDir);
  }

  _syncVisuals(dt, hasShield, isRocket, thrustDir) {
    this.squash += (1 - this.squash) * Math.min(1, dt * 12);
    this.stretch += (1 - this.stretch) * Math.min(1, dt * 12);

    this.group.position.set(this.x, this.y, 0);
    this.group.scale.set(this.squash, this.stretch, this.squash);

    // Subtle pitch tilt in rocket mode or jump
    const targetTilt = isRocket
      ? THREE.MathUtils.clamp(this.vy * 0.035, -0.35, 0.35)
      : THREE.MathUtils.clamp(this.vy * 0.015, -0.22, 0.22);
    this.group.rotation.z += (targetTilt - this.group.rotation.z) * Math.min(1, dt * 10);

    // Invulnerability blink
    if (this.invuln > 0) {
      this.group.visible = Math.floor(this.invuln * 14) % 2 === 0;
    } else {
      this.group.visible = true;
    }

    // Shield bubble
    this.shieldMesh.visible = hasShield;
    if (hasShield) {
      this.shieldMesh.rotation.y += dt * 1.8;
    }

    // Rocket flame
    this.flameMesh.visible = isRocket;
    if (isRocket) {
      const pulse = (thrustDir > 0 ? 1.35 : 0.75) + Math.sin(performance.now() * 0.03) * 0.2;
      this.flameMesh.scale.set(pulse, pulse, pulse);
    }

    // Ground shadow scales with height
    const heightFrac = THREE.MathUtils.clamp(1 - this.y / 8, 0.22, 1);
    this.shadowMesh.position.set(this.x, 0.03, 0);
    this.shadowMesh.scale.setScalar(heightFrac);
    this.shadowMesh.material.opacity = 0.35 * heightFrac;

    this.characterManager.updateAnimation(dt);
  }

  getCollisionCenter() {
    return {
      x: this.x,
      y: this.y + 0.65,
      z: 0,
      r: this.radius * 0.82,
    };
  }

  // ── Version 1.2: Ghost Mode visual effect ─────────────────────────────────

  /**
   * Apply a translucent spectral visual effect to the player character.
   * Uses cloned materials so shared GLB materials are never modified globally.
   */
  applyGhostEffect() {
    if (this._ghostActive) return;
    this._ghostActive = true;

    const ghostColor = 0xc084fc;
    const ghostEmissive = 0x9333ea;

    const traverseAndClone = (obj) => {
      if (obj.isMesh && obj.material) {
        if (!this._originalMaterials.has(obj)) {
          this._originalMaterials.set(obj, obj.material);
        }
        const orig = this._originalMaterials.get(obj);
        const clone = orig.clone();
        clone.transparent = true;
        clone.opacity = 0.45;
        clone.emissive = new THREE.Color(ghostEmissive);
        clone.emissiveIntensity = 0.8;
        clone.depthWrite = false;
        obj.material = clone;
      }
      obj.children.forEach(traverseAndClone);
    };
    traverseAndClone(this.group);
  }

  /**
   * Restore the player character's original material appearance.
   */
  removeGhostEffect() {
    if (!this._ghostActive) return;
    this._ghostActive = false;

    const restore = (obj) => {
      if (obj.isMesh && this._originalMaterials.has(obj)) {
        obj.material = this._originalMaterials.get(obj);
        this._originalMaterials.delete(obj);
      }
      obj.children.forEach(restore);
    };
    restore(this.group);
  }

  getPrevCollisionCenter() {
    return {
      x: this.prevX,
      y: this.prevY + 0.65,
      z: this.prevZ,
      r: this.radius * 0.82,
    };
  }
}

