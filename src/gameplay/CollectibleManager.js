import * as THREE from "three";
import { CFG, SPECIAL_COLLECTIBLES_CONFIG, ABILITY_CONFIG, COIN_MULTIPLIER_CONFIG } from "../core/GameConfig.js";
import { sphereIntersectsSphere, sweptSphereSphere } from "./CollisionManager.js";

/**
 * Manages 3D Gold Coins, Rare Gems, Power-ups (Shield, Magnet, Slow-Mo, Key, Rocket),
 * Rocket-mode Energy Crystals, and Version 1.1 Special Collectibles:
 *   - Star Crystals (rare, normal gameplay)
 *   - Soul Orbs (very rare, primarily Rocket Mode)
 *   - Ancient Relics (legendary, extremely rare, both modes)
 */
export class CollectibleManager {
  constructor(scene) {
    this.scene = scene;
    this.coins = [];
    this.powerups = [];
    this.souls = [];

    // Version 1.1 special collectibles
    this.starCrystals = [];
    this.soulOrbs = [];
    this.ancientRelics = [];

    // Version 1.3 coin multiplier pickups
    this.multiplier2XPickups = [];
    this.multiplier3XPickups = [];

    this.coinTimer = 0.7;
    this.soulTimer = 0.6;

    // Special collectible timers
    this.starCrystalTimer = 0;
    this.soulOrbTimer = 0;
    this.ancientRelicTimer = 0;

    // Multiplier pickup timers
    this._multiplier2XTimer = 0;
    this._multiplier3XTimer = 0;

    // Reusable vector for swept-collision math (avoids per-frame allocations)
    this._tmpVec = new THREE.Vector3();

    // Shared geometries & materials
    this._coinGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.1, 16);
    this._coinGeo.rotateX(Math.PI * 0.5);
    this._coinMat = new THREE.MeshStandardMaterial({
      color: 0xffcf3f,
      emissive: 0xd97706,
      emissiveIntensity: 0.25,
      roughness: 0.25,
      metalness: 0.75,
    });

    this._gemGeo = new THREE.OctahedronGeometry(0.34, 0);
    this._gemMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.45,
      roughness: 0.15,
      metalness: 0.3,
    });

    this._powerGeo = new THREE.IcosahedronGeometry(0.42, 0);
    this._powerMats = {
      shield: new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.6, roughness: 0.2 }),
      magnet: new THREE.MeshStandardMaterial({ color: 0xfbbf24, emissive: 0xd97706, emissiveIntensity: 0.6, roughness: 0.2 }),
      slow: new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x059669, emissiveIntensity: 0.6, roughness: 0.2 }),
      key: new THREE.MeshStandardMaterial({ color: 0xfde047, emissive: 0xca8a04, emissiveIntensity: 0.8, roughness: 0.2 }),
      rocket: new THREE.MeshStandardMaterial({ color: 0xff7849, emissive: 0xea580c, emissiveIntensity: 0.8, roughness: 0.2 }),
    };

    this._soulGeo = new THREE.OctahedronGeometry(0.4, 0);
    this._soulMat = new THREE.MeshStandardMaterial({
      color: 0xc084fc,
      emissive: 0x9333ea,
      emissiveIntensity: 0.85,
      roughness: 0.15,
      metalness: 0.3,
    });

    // ── Version 1.1 Special Collectible geometries & materials ──────────────

    // Star Crystal: octahedron diamond shape, cyan/blue emissive
    this._starCrystalGeo = new THREE.OctahedronGeometry(0.36, 1);
    this._starCrystalMat = new THREE.MeshStandardMaterial({
      color: SPECIAL_COLLECTIBLES_CONFIG.starCrystal.color,
      emissive: SPECIAL_COLLECTIBLES_CONFIG.starCrystal.emissive,
      emissiveIntensity: 0.6,
      roughness: 0.15,
      metalness: 0.8,
    });

    // Soul Orb: translucent sphere with inner glow
    this._soulOrbGeo = new THREE.SphereGeometry(0.38, 16, 16);
    this._soulOrbMat = new THREE.MeshStandardMaterial({
      color: SPECIAL_COLLECTIBLES_CONFIG.soulOrb.color,
      emissive: SPECIAL_COLLECTIBLES_CONFIG.soulOrb.emissive,
      emissiveIntensity: 0.9,
      roughness: 0.1,
      metalness: 0.4,
      transparent: true,
      opacity: 0.85,
    });

    // Ancient Relic: intricate torus knot, golden/amber emissive
    this._ancientRelicGeo = new THREE.TorusKnotGeometry(0.3, 0.12, 100, 16);
    this._ancientRelicMat = new THREE.MeshStandardMaterial({
      color: SPECIAL_COLLECTIBLES_CONFIG.ancientRelic.color,
      emissive: SPECIAL_COLLECTIBLES_CONFIG.ancientRelic.emissive,
      emissiveIntensity: 0.8,
      roughness: 0.2,
      metalness: 0.9,
    });

    // ── Version 1.2 Ability Power-up geometries & materials ─────────────────

    // Ghost Mode: translucent spectral sphere with energy ring
    this._ghostModeGeo = new THREE.SphereGeometry(0.38, 16, 16);
    this._ghostModeMat = new THREE.MeshStandardMaterial({
      color: ABILITY_CONFIG.ghostMode.color,
      emissive: ABILITY_CONFIG.ghostMode.emissive,
      emissiveIntensity: 0.95,
      roughness: 0.1,
      metalness: 0.3,
      transparent: true,
      opacity: 0.8,
    });

    // ── Version 1.3: Coin Multiplier pickup geometries & materials ───────────

    // 2X Multiplier: golden energy capsule with "2X" symbol representation
    this._multiplier2XGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.5, 16);
    this._multiplier2XGeo.rotateX(Math.PI * 0.5);
    this._multiplier2XMat = new THREE.MeshStandardMaterial({
      color: COIN_MULTIPLIER_CONFIG.twoX.color,
      emissive: COIN_MULTIPLIER_CONFIG.twoX.emissive,
      emissiveIntensity: 0.7,
      roughness: 0.15,
      metalness: 0.8,
    });

    // 3X Multiplier: purple-and-gold energy capsule with "3X" symbol representation
    this._multiplier3XGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.5, 16);
    this._multiplier3XGeo.rotateX(Math.PI * 0.5);
    this._multiplier3XMat = new THREE.MeshStandardMaterial({
      color: COIN_MULTIPLIER_CONFIG.threeX.color,
      emissive: COIN_MULTIPLIER_CONFIG.threeX.emissive,
      emissiveIntensity: 0.85,
      roughness: 0.1,
      metalness: 0.9,
    });
  }

  reset() {
    for (const c of this.coins) this.scene.remove(c.mesh);
    for (const u of this.powerups) this.scene.remove(u.mesh);
    for (const s of this.souls) this.scene.remove(s.mesh);
    // Version 1.1 cleanup
    for (const s of this.starCrystals) this.scene.remove(s.mesh);
    for (const s of this.soulOrbs) this.scene.remove(s.mesh);
    for (const s of this.ancientRelics) this.scene.remove(s.mesh);

    this.coins.length = 0;
    this.powerups.length = 0;
    this.souls.length = 0;
    this.starCrystals.length = 0;
    this.soulOrbs.length = 0;
    this.ancientRelics.length = 0;
    // Version 1.3 cleanup
    this.multiplier2XPickups.length = 0;
    this.multiplier3XPickups.length = 0;

    this.coinTimer = 0.6;
    this.soulTimer = 0.5;
    this.starCrystalTimer = 0;
    this.soulOrbTimer = 0;
    this.ancientRelicTimer = 0;
    this._multiplier2XTimer = 0;
    this._multiplier3XTimer = 0;
  }

  clearRocketSouls() {
    for (const s of this.souls) this.scene.remove(s.mesh);
    this.souls.length = 0;
  }

  spawnCoinRun(lives) {
    const count = 3 + Math.floor(Math.random() * 4);
    const arc = Math.random() < 0.55;
    const baseY = 1.0 + Math.random() * 2.5;

    for (let i = 0; i < count; i++) {
      const isGem = i === count - 1 && Math.random() < 0.18;
      const y = arc ? baseY + Math.sin((i / (count - 1)) * Math.PI) * 1.8 : baseY;
      const x = 19.5 + i * 1.15;
      const mesh = new THREE.Mesh(
        isGem ? this._gemGeo : this._coinGeo,
        isGem ? this._gemMat : this._coinMat
      );
      mesh.position.set(x, y, 0);
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.coins.push({
        mesh,
        x,
        y,
        z: 0,
        prevX: x,
        prevY: y,
        prevZ: 0,
        r: 0.38,
        value: isGem ? 3 : CFG.coinValue,
        isGem,
        got: false,
      });
    }

    if (Math.random() < 0.2) {
      const roll = Math.random();
      let type;
      if (lives <= CFG.keysAppearAtLife && roll < 0.28) type = "key";
      else if (roll < 0.35) type = "rocket";
      else if (roll < 0.42) type = "ghost";
      else {
        const opts = ["shield", "magnet", "slow"];
        type = opts[Math.floor(Math.random() * opts.length)];
      }
      const x = 19.5 + count * 1.25;
      const y = 1.6 + Math.random() * 2.2;
      const mesh = new THREE.Mesh(
        type === "ghost" ? this._ghostModeGeo : this._powerGeo,
        type === "ghost" ? this._ghostModeMat : this._powerMats[type]
      );
      mesh.position.set(x, y, 0);
      this.scene.add(mesh);
      this.powerups.push({ mesh, x, y, z: 0, prevX: x, prevY: y, prevZ: 0, r: 0.5, type, got: false });
    }
  }

  spawnSoul() {
    const x = 19.5;
    const y = 1.2 + Math.random() * 5.8;
    const mesh = new THREE.Mesh(this._soulGeo, this._soulMat);
    mesh.position.set(x, y, 0);
    this.scene.add(mesh);
    this.souls.push({ mesh, x, y, z: 0, prevX: x, prevY: y, prevZ: 0, r: 0.48, got: false });
  }

  // ── Version 1.1 Special Collectible Spawn Methods ─────────────────────────

  _spawnSpecial(typeConfig, targetArray, meshGeo, meshMat, radius) {
    // Respect max active limit
    if (targetArray.length >= typeConfig.maxActive) return;

    const x = 19.5;
    const y = 1.0 + Math.random() * 5.5;
    const mesh = new THREE.Mesh(meshGeo, meshMat);
    mesh.position.set(x, y, 0);
    mesh.castShadow = true;
    this.scene.add(mesh);

    targetArray.push({
      mesh,
      x,
      y,
      z: 0,
      prevX: x,
      prevY: y,
      prevZ: 0,
      r: radius,
      typeConfig,
      got: false,
      phase: Math.random() * Math.PI * 2, // for bobbing animation
    });
  }

  trySpawnStarCrystal(dt, isRocketMode) {
    const cfg = SPECIAL_COLLECTIBLES_CONFIG.starCrystal;
    this.starCrystalTimer -= dt;
    if (this.starCrystalTimer <= 0 && !isRocketMode) {
      // Star crystals spawn primarily in normal mode
      if (Math.random() < cfg.baseSpawnChance) {
        this._spawnSpecial(cfg, this.starCrystals, this._starCrystalGeo, this._starCrystalMat, 0.4);
      }
      this.starCrystalTimer = cfg.spawnIntervalMin + Math.random() * (cfg.spawnIntervalMax - cfg.spawnIntervalMin);
    }
  }

  trySpawnSoulOrb(dt, isRocketMode) {
    const cfg = SPECIAL_COLLECTIBLES_CONFIG.soulOrb;
    this.soulOrbTimer -= dt;
    if (this.soulOrbTimer <= 0) {
      // Soul orbs have higher spawn chance during Rocket Mode
      const spawnChance = isRocketMode ? cfg.baseSpawnChance * 2.5 : cfg.baseSpawnChance * 0.2;
      if (Math.random() < spawnChance) {
        this._spawnSpecial(cfg, this.soulOrbs, this._soulOrbGeo, this._soulOrbMat, 0.42);
      }
      this.soulOrbTimer = cfg.spawnIntervalMin + Math.random() * (cfg.spawnIntervalMax - cfg.spawnIntervalMin);
    }
  }

  trySpawnAncientRelic(dt) {
    const cfg = SPECIAL_COLLECTIBLES_CONFIG.ancientRelic;
    this.ancientRelicTimer -= dt;
    if (this.ancientRelicTimer <= 0) {
      if (Math.random() < cfg.baseSpawnChance) {
        this._spawnSpecial(cfg, this.ancientRelics, this._ancientRelicGeo, this._ancientRelicMat, 0.4);
      }
      this.ancientRelicTimer = cfg.spawnIntervalMin + Math.random() * (cfg.spawnIntervalMax - cfg.spawnIntervalMin);
    }
  }

  // ── Version 1.3: Coin Multiplier Spawn Methods ─────────────────────────────

  trySpawnMultiplier2X(dt) {
    const cfg = COIN_MULTIPLIER_CONFIG.twoX;
    if (!cfg.enabled) return;
    this._multiplier2XTimer = (this._multiplier2XTimer || 0) - dt;
    if (this._multiplier2XTimer <= 0) {
      if (Math.random() < cfg.baseSpawnChance) {
        this._spawnSpecial(cfg, this.multiplier2XPickups, this._multiplier2XGeo, this._multiplier2XMat, 0.4);
      }
      this._multiplier2XTimer = cfg.spawnIntervalMin + Math.random() * (cfg.spawnIntervalMax - cfg.spawnIntervalMin);
    }
  }

  trySpawnMultiplier3X(dt) {
    const cfg = COIN_MULTIPLIER_CONFIG.threeX;
    if (!cfg.enabled) return;
    this._multiplier3XTimer = (this._multiplier3XTimer || 0) - dt;
    if (this._multiplier3XTimer <= 0) {
      if (Math.random() < cfg.baseSpawnChance) {
        this._spawnSpecial(cfg, this.multiplier3XPickups, this._multiplier3XGeo, this._multiplier3XMat, 0.4);
      }
      this._multiplier3XTimer = cfg.spawnIntervalMin + Math.random() * (cfg.spawnIntervalMax - cfg.spawnIntervalMin);
    }
  }

  // ── Version 1.1 Special Collectible Update Methods ────────────────────────

  /**
   * Generic update loop for a special collectible array.
   * Handles movement, bobbing animation, swept/discrete collision, and cleanup.
   */
  _updateSpecial(array, dt, moveDist, playerCenter, playerPrevCenter, onCollect) {
    const pickupR = CFG.pickupRadius;

    for (let i = array.length - 1; i >= 0; i--) {
      const item = array[i];

      // Store previous position before moving (for swept collision)
      item.prevX = item.x;
      item.prevY = item.y;
      item.prevZ = item.z;

      // Move toward player
      item.x -= moveDist;

      // Rotation animation
      item.mesh.rotation.y += dt * 3;
      item.mesh.rotation.z += dt * 2;

      // Gentle bobbing animation
      const time = performance.now() * 0.003;
      const bob = Math.sin(time + item.phase) * 0.12;
      item.mesh.position.set(item.x, item.y + bob, 0);

      // Skip if already collected
      if (item.got) continue;

      // Swept collision: player segment vs item segment
      let hit = false;
      const rSum = pickupR + item.r;
      if (playerPrevCenter) {
        hit = sweptSphereSphere(
          playerPrevCenter.x, playerPrevCenter.y, playerPrevCenter.z,
          playerCenter.x, playerCenter.y, playerCenter.z,
          item.prevX, item.prevY, item.prevZ,
          item.x, item.y, item.z,
          rSum
        );
      }

      // Fallback to discrete check
      if (!hit) {
        hit = sphereIntersectsSphere(
          playerCenter.x, playerCenter.y, playerCenter.z, playerCenter.r,
          item.x, item.y, item.z, item.r
        );
      }

      if (hit) {
        item.got = true;
        onCollect?.(item);
      }

      // Remove collected or off-screen items
      if (item.got || item.x < -16) {
        this.scene.remove(item.mesh);
        array.splice(i, 1);
      }
    }
  }

  updateStarCrystals(dt, moveDist, playerCenter, playerPrevCenter, onCollect) {
    this._updateSpecial(
      this.starCrystals, dt, moveDist, playerCenter, playerPrevCenter,
      (item) => {
        // Brief scale-up collection animation
        item.mesh.scale.set(1.5, 1.5, 1.5);
        onCollect?.(item);
      }
    );
  }

  updateSoulOrbs(dt, moveDist, playerCenter, playerPrevCenter, onCollect) {
    this._updateSpecial(
      this.soulOrbs, dt, moveDist, playerCenter, playerPrevCenter,
      (item) => {
        item.mesh.scale.set(1.5, 1.5, 1.5);
        onCollect?.(item);
      }
    );
  }

  updateAncientRelics(dt, moveDist, playerCenter, playerPrevCenter, onCollect) {
    this._updateSpecial(
      this.ancientRelics, dt, moveDist, playerCenter, playerPrevCenter,
      (item) => {
        item.mesh.scale.set(1.8, 1.8, 1.8);
        onCollect?.(item);
      }
    );
  }

  // ── Version 1.3: Coin Multiplier Update Methods ───────────────────────────

  updateMultiplier2XPickups(dt, moveDist, playerCenter, playerPrevCenter, onCollect) {
    this._updateSpecial(
      this.multiplier2XPickups, dt, moveDist, playerCenter, playerPrevCenter,
      (item) => {
        item.mesh.scale.set(1.5, 1.5, 1.5);
        onCollect?.(item);
      }
    );
  }

  updateMultiplier3XPickups(dt, moveDist, playerCenter, playerPrevCenter, onCollect) {
    this._updateSpecial(
      this.multiplier3XPickups, dt, moveDist, playerCenter, playerPrevCenter,
      (item) => {
        item.mesh.scale.set(1.8, 1.8, 1.8);
        onCollect?.(item);
      }
    );
  }

  // ── Version 1.4: Unicorn Magic Shower bonus coins ──────────────────────────

  spawnBonusCoins(count, radius, centerX, centerY) {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const offset = radius * Math.random() * 0.6;
      const x = centerX + Math.cos(angle) * offset;
      const y = centerY + Math.sin(angle) * offset;
      const mesh = new THREE.Mesh(this._coinGeo, this._coinMat);
      mesh.position.set(x, y, 0);
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.coins.push({
        mesh,
        x,
        y,
        z: 0,
        prevX: x,
        prevY: y,
        prevZ: 0,
        r: 0.38,
        value: CFG.coinValue,
        isGem: false,
        got: false,
      });
    }
  }

  // ── Existing methods preserved unchanged ──────────────────────────────────

  updateNormal(dt, moveDist, lives, playerCenter, playerPrevCenter, hasMagnet, coinSpawnMult, onCoin, onPower) {
    this.coinTimer -= dt;
    if (this.coinTimer <= 0) {
      this.spawnCoinRun(lives);
      const adjustedTimer = (1.5 + Math.random() * 1.1) / Math.max(0.1, coinSpawnMult);
      this.coinTimer = adjustedTimer;
    }

    const playerR = playerCenter.r;
    const pickupR = CFG.pickupRadius;

    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];

      c.prevX = c.x;
      c.prevY = c.y;
      c.prevZ = c.z;

      c.x -= moveDist;
      c.mesh.rotation.y += dt * 4.5;

      if (hasMagnet) {
        const dx = playerCenter.x - c.x;
        const dy = playerCenter.y - c.y;
        if (dx * dx + dy * dy < CFG.magnetRadius * CFG.magnetRadius) {
          c.x += dx * dt * 8;
          c.y += dy * dt * 8;
        }
      }

      c.mesh.position.set(c.x, c.y, 0);

      if (c.got) continue;

      let hit = false;
      if (playerPrevCenter) {
        const rSum = pickupR + c.r;
        hit = sweptSphereSphere(
          playerPrevCenter.x, playerPrevCenter.y, playerPrevCenter.z,
          playerCenter.x, playerCenter.y, playerCenter.z,
          c.prevX, c.prevY, c.prevZ,
          c.x, c.y, c.z,
          rSum
        );
      }

      if (!hit) {
        hit = sphereIntersectsSphere(
          playerCenter.x, playerCenter.y, playerCenter.z, playerR,
          c.x, c.y, c.z, c.r
        );
      }

      if (hit) {
        c.got = true;
        onCoin?.(c);
      }

      if (c.got || c.x < -16) {
        this.scene.remove(c.mesh);
        this.coins.splice(i, 1);
      }
    }

    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const u = this.powerups[i];

      u.prevX = u.x;
      u.prevY = u.y;
      u.prevZ = u.z;

      u.x -= moveDist;
      u.mesh.rotation.y += dt * 3;
      u.mesh.rotation.x += dt * 2;
      u.mesh.position.set(u.x, u.y + Math.sin(performance.now() * 0.005) * 0.15, 0);

      if (!u.got) {
        let hit = false;
        if (playerPrevCenter) {
          hit = sweptSphereSphere(
            playerPrevCenter.x, playerPrevCenter.y, playerPrevCenter.z,
            playerCenter.x, playerCenter.y, playerCenter.z,
            u.prevX, u.prevY, u.prevZ,
            u.x, u.y, u.z,
            pickupR + u.r
          );
        }
        if (!hit) {
          hit = sphereIntersectsSphere(
            playerCenter.x, playerCenter.y, playerCenter.z, playerR,
            u.x, u.y, u.z, u.r
          );
        }

        if (hit) {
          u.got = true;
          onPower?.(u);
        }
      }

      if (u.got || u.x < -16) {
        this.scene.remove(u.mesh);
        this.powerups.splice(i, 1);
      }
    }
  }

  updateRocket(dt, moveDist, playerCenter, playerPrevCenter, onSoul) {
    this.soulTimer -= dt;
    if (this.soulTimer <= 0) {
      this.spawnSoul();
      this.soulTimer = 0.42 + Math.random() * 0.48;
    }

    const pickupR = CFG.pickupRadius;
    const prevCenter = playerPrevCenter || playerCenter;

    for (let i = this.souls.length - 1; i >= 0; i--) {
      const s = this.souls[i];

      s.prevX = s.x;
      s.prevY = s.y;
      s.prevZ = s.z;

      s.x -= moveDist;
      s.mesh.rotation.y += dt * 4;
      s.mesh.rotation.z += dt * 2.5;
      s.mesh.position.set(s.x, s.y, 0);

      if (!s.got) {
        let hit = false;
        if (prevCenter) {
          hit = sweptSphereSphere(
            prevCenter.x, prevCenter.y, prevCenter.z,
            playerCenter.x, playerCenter.y, playerCenter.z,
            s.prevX, s.prevY, s.prevZ,
            s.x, s.y, s.z,
            pickupR + s.r
          );
        }
        if (!hit) {
          hit = sphereIntersectsSphere(
            playerCenter.x, playerCenter.y, playerCenter.z, playerCenter.r,
            s.x, s.y, s.z, s.r
          );
        }

        if (hit) {
          s.got = true;
          onSoul?.(s);
        }
      }

      if (s.got || s.x < -16) {
        this.scene.remove(s.mesh);
        this.souls.splice(i, 1);
      }
    }
  }

  dispose() {
    this.reset();
    this._coinGeo.dispose();
    this._coinMat.dispose();
    this._gemGeo.dispose();
    this._gemMat.dispose();
    this._powerGeo.dispose();
    Object.values(this._powerMats).forEach((m) => m.dispose());
    this._soulGeo.dispose();
    this._soulMat.dispose();
    // Version 1.1 disposal
    this._starCrystalGeo.dispose();
    this._starCrystalMat.dispose();
    this._soulOrbGeo.dispose();
    this._soulOrbMat.dispose();
    this._ancientRelicGeo.dispose();
    this._ancientRelicMat.dispose();
    // Version 1.2 disposal
    this._ghostModeGeo.dispose();
    this._ghostModeMat.dispose();
    // Version 1.3 disposal
    this._multiplier2XGeo.dispose();
    this._multiplier2XMat.dispose();
    this._multiplier3XGeo.dispose();
    this._multiplier3XMat.dispose();
  }
}