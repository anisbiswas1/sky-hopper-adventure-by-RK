import * as THREE from "three";
import { CFG, QUALITY_PRESETS, SPIN_PRIZES, GAME_SPEED_MODES } from "../core/GameConfig.js";
import { CharacterPreviewRenderer } from "../characters/CharacterPreviewRenderer.js";
import { ShopUI } from "./ShopUI.js";
import { RocketControlsUI } from "./RocketControlsUI.js";

/**
 * Coordinates all screens, HUD, Menu 3D character showcase, Shop, Spin Wheel,
 * Daily Rewards, Achievements, Settings, and 3D-to-2D score popups.
 */
export class UIManager {
  constructor(game) {
    this.game = game;
    this.screens = {};
    this.rocketUI = new RocketControlsUI();
    this.menuPreview = null;
    this.shopUI = null;
    this._toastTimer = null;
    this._projVec = new THREE.Vector3();
    // Version 1.1: notification queue for collectible popups
    this._notifications = [];
    this._lastHudStarCrystals = null;
    this._lastHudSoulOrbs = null;
    this._lastHudAncientRelics = null;
  }

  init() {
    [
      "loadingScreen", "menuScreen", "gameScreen", "pauseScreen", "overScreen",
      "shopScreen", "spinScreen", "dailyScreen", "achieveScreen", "howScreen", "settingsScreen",
    ].forEach((id) => {
      this.screens[id] = document.getElementById(id);
    });

    const menuCanvas = document.getElementById("menuPreviewCanvas");
    if (menuCanvas) {
      this.menuPreview = new CharacterPreviewRenderer(menuCanvas, this.game.characterLoader);
      this.menuPreview.setCharacter(this.game.characterManager.getEquippedId());
    }

    // Difficulty mode dropdown selector elements
    this._modeDropdown = document.getElementById("modeDropdown");
    this._modeDropdownBtn = document.getElementById("modeDropdownBtn");
    this._modeDropdownList = document.getElementById("modeDropdownList");
    this._modeDropdownLabel = document.getElementById("modeDropdownLabel");
    this._modeDesc = document.getElementById("modeDesc");
    this._hudModeLabel = document.getElementById("hudModeLabel");
    this._hudSpeedMult = document.getElementById("hudSpeedMult");

    // Version 1.1: Special collectible HUD elements
    this._hudStarCrystals = document.getElementById("hudStarCrystals");
    this._hudSoulOrbs = document.getElementById("hudSoulOrbs");
    this._hudAncientRelics = document.getElementById("hudAncientRelics");
    // Version 1.3: Multiplier & Combo HUD elements
    this._hudMultiplier = document.getElementById("hudMultiplier");
    this._hudCombo = document.getElementById("hudCombo");
    this._lastHudMultiplierType = null;
    this._lastHudMultiplierTime = null;
    this._lastHudComboStreak = null;
    this._notificationLayer = document.getElementById("popupLayer");

    if (this._modeDropdownBtn && this._modeDropdownList) {
      const modeOptions = this._modeDropdownList.querySelectorAll(".mode-dropdown-option");
      const modeMap = {};

      modeOptions.forEach((opt) => {
        const modeKey = opt.getAttribute("data-mode");
        if (modeKey) modeMap[modeKey] = opt;
        opt.onclick = (e) => {
          e.stopPropagation();
          this.game.audio.init();
          this.game.audio.resume();
          this.game.audio.click();
          this.game.setDifficulty(modeKey);
          this._closeDropdown();
          this._updateModeUI();
        };
      });

      // Toggle dropdown on button click
      this._modeDropdownBtn.onclick = (e) => {
        e.stopPropagation();
        const expanded = this._modeDropdown.getAttribute("aria-expanded") === "true";
        if (expanded) {
          this._closeDropdown();
        } else {
          this._openDropdown();
        }
      };

      // Close dropdown when clicking outside
      document.addEventListener("click", (e) => {
        if (this._modeDropdown && !this._modeDropdown.contains(e.target)) {
          this._closeDropdown();
        }
      });

      // Close dropdown on Escape
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          this._closeDropdown();
        }
      });
    }

    this.shopUI = new ShopUI({
      storage: this.game.storage,
      characterManager: this.game.characterManager,
      characterLoader: this.game.characterLoader,
      audio: this.game.audio,
      haptics: this.game.haptics,
      onAfterChange: (msg) => {
        if (msg) this.toast(msg);
        this.refreshMenu();
        this.checkAchievements();
        const equippedId = this.game.characterManager.getEquippedId();
        this.menuPreview?.setCharacter(equippedId);
        this.game.characterManager.loadEquippedIntoPlayer();
      },
      onReward: (emoji, text) => this.reward(emoji, text),
    });

    this.bindStatic();
    this.refreshMenu();
    this.renderAchievements();
    this.renderDaily();
    this.applySettingsToUI();
  }

  show(id) {
    Object.values(this.screens).forEach((s) => s?.classList.remove("active"));
    if (this.screens[id]) this.screens[id].classList.add("active");

    if (id === "menuScreen") {
      this.menuPreview?.start();
    } else {
      this.menuPreview?.stop();
    }

    if (id === "shopScreen") {
      this.shopUI?.open();
    } else {
      this.shopUI?.close();
    }
  }

  refreshMenu() {
    const bestEl = document.getElementById("menuBest");
    const coinsEl = document.getElementById("menuCoins");
    if (bestEl) bestEl.textContent = String(Math.floor(this.game.storage.data.best));
    if (coinsEl) coinsEl.textContent = `🪙 ${this.game.storage.data.coins}`;
  }

  updateHUD(scoreMgr) {
    const d = document.getElementById("hudDistance");
    const s = document.getElementById("hudScore");
    const c = document.getElementById("hudCoins");
    if (d) d.textContent = `${Math.floor(scoreMgr.distance)}m`;
    if (s) s.textContent = String(Math.floor(scoreMgr.score));
    if (c) c.textContent = String(scoreMgr.coins);

    // Update speed multiplier in HUD (throttled: only when meaningfully changed)
    const speedMult = this.game.speed / CFG.baseSpeed;
    if (this._hudSpeedMult) {
      const rounded = Math.round(speedMult * 100) / 100;
      if (this._lastHudSpeedMult !== rounded) {
        this._hudSpeedMult.textContent = `${rounded.toFixed(2)}x`;
        this._lastHudSpeedMult = rounded;
      }
    }

    // Version 1.1: Special collectible counters (throttled updates)
    if (this._hudStarCrystals) {
      const val = scoreMgr.runStarCrystals;
      if (this._lastHudStarCrystals !== val) {
        this._hudStarCrystals.textContent = String(val);
        this._lastHudStarCrystals = val;
      }
    }
    if (this._hudSoulOrbs) {
      const val = scoreMgr.runSoulOrbs;
      if (this._lastHudSoulOrbs !== val) {
        this._hudSoulOrbs.textContent = String(val);
        this._lastHudSoulOrbs = val;
      }
    }
    if (this._hudAncientRelics) {
      const val = scoreMgr.runAncientRelics;
      if (this._lastHudAncientRelics !== val) {
        this._hudAncientRelics.textContent = String(val);
        this._lastHudAncientRelics = val;
      }
    }

    // Version 1.2: Ability counters
    if (this._hudGhostMode) {
      // Show ghost mode charges collected or active duration
      const val = this.game.ghostMode.active
        ? Math.ceil(this.game.ghostMode.timeLeft)
        : scoreMgr.runGhostModes;
      if (this._lastHudGhostMode !== val) {
        this._hudGhostMode.textContent = String(val);
        this._lastHudGhostMode = val;
        // Style ghost mode HUD differently when active
        if (this.game.ghostMode.active) {
          this._hudGhostMode.style.color = "#c084fc";
          this._hudGhostMode.style.textShadow = "0 0 8px #c084fc";
        } else {
          this._hudGhostMode.style.color = "";
          this._hudGhostMode.style.textShadow = "";
        }
      }
    }

    // Version 1.3: Multiplier HUD indicator
    if (this._hudMultiplier) {
      const mult = scoreMgr.coinMultiplier;
      if (mult.active) {
        const color = mult.type === 2 ? "#ffd700" : "#8a2be2";
        const label = mult.type === 2 ? "2X" : "3X";
        const timeLeft = Math.ceil(mult.timeLeft);
        if (this._lastHudMultiplierType !== mult.type || this._lastHudMultiplierTime !== timeLeft) {
          this._hudMultiplier.textContent = `🪙 x${label}`;
          this._hudMultiplier.style.color = color;
          this._hudMultiplier.style.fontWeight = "900";
          this._hudMultiplier.style.textShadow = `0 0 8px ${color}`;
          this._hudMultiplier.title = `${label} MULTIPLIER - ${timeLeft}s`;
          this._lastHudMultiplierType = mult.type;
          this._lastHudMultiplierTime = timeLeft;
        }
      } else {
        if (this._lastHudMultiplierType !== null) {
          this._hudMultiplier.textContent = "🪙 x1";
          this._hudMultiplier.style.color = "";
          this._hudMultiplier.style.fontWeight = "";
          this._hudMultiplier.style.textShadow = "";
          this._hudMultiplier.title = "";
          this._lastHudMultiplierType = null;
          this._lastHudMultiplierTime = null;
        }
      }
    }

    // Version 1.3: Combo HUD indicator
    if (this._hudCombo) {
      const streak = scoreMgr.coinCombo.streak;
      const timeLeft = Math.ceil(scoreMgr.coinCombo.timeLeft);
      if (streak > 0) {
        if (this._lastHudComboStreak !== streak) {
          this._hudCombo.textContent = `COMBO x${streak}`;
          this._hudCombo.style.color = "#ffd700";
          this._hudCombo.style.fontWeight = "900";
          this._hudCombo.style.textShadow = `0 0 8px #ffd700`;
          this._hudCombo.title = `Combo time remaining: ${timeLeft}s`;
          this._lastHudComboStreak = streak;
        }
      } else {
        if (this._lastHudComboStreak !== 0) {
          this._hudCombo.textContent = "COMBO x1";
          this._hudCombo.style.color = "";
          this._hudCombo.style.fontWeight = "";
          this._hudCombo.style.textShadow = "";
          this._hudCombo.title = "";
          this._lastHudComboStreak = 0;
        }
      }
    }

    // Process notification queue
    this._processNotifications();
  }

  // ── Version 1.1: Collection Notification System ──────────────────────────

  /**
   * Show a floating collectible collection notification.
   * @param {string} text - Notification text (e.g. "+1 STAR CRYSTAL")
   * @param {number} wx - World X position
   * @param {number} wy - World Y position
   * @param {string} color - CSS color string
   */
  showCollectibleNotification(text, wx, wy, wz = 0, color = "#ffffff") {
    const layer = this._notificationLayer;
    if (!layer) return;

    // Project 3D world position to 2D screen
    this._projVec.set(wx, wy, wz).project(this.game.cameraManager.camera);
    const sx = (this._projVec.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-this._projVec.y * 0.5 + 0.5) * window.innerHeight;

    const el = document.createElement("div");
    el.className = "collectible-notification";
    el.textContent = text;
    el.style.left = `${Math.max(12, Math.min(window.innerWidth - 120, sx))}px`;
    el.style.top = `${Math.max(48, Math.min(window.innerHeight - 80, sy))}px`;
    el.style.color = color;
    el.style.fontWeight = "900";
    el.style.fontSize = "14px";
    el.style.textShadow = "0 2px 4px rgba(0,0,0,0.8)";
    el.style.transition = "all 0.8s ease-out";
    el.style.opacity = "1";
    el.style.transform = "translateY(0)";
    el.style.pointerEvents = "none";
    el.style.zIndex = "60";

    layer.appendChild(el);

    // Animate upward and fade out
    requestAnimationFrame(() => {
      el.style.transform = "translateY(-40px)";
      el.style.opacity = "0";
    });

    setTimeout(() => {
      el.remove();
    }, 800);
  }

  _processNotifications() {
    // Notifications are handled via CSS transitions and setTimeout in showCollectibleNotification
    // This method is reserved for future DOM-batched notification processing
  }

  buildLives(lives) {
    const bar = document.getElementById("livesBar");
    if (!bar) return;
    bar.innerHTML = "";
    for (let i = 0; i < CFG.lives; i++) {
      const span = document.createElement("span");
      span.className = "life" + (i >= lives ? " lost" : "");
      span.textContent = i < lives ? "❤️" : "🤍";
      bar.appendChild(span);
    }
  }

  updateCombo(combo) {
    const b = document.getElementById("comboBadge");
    if (!b) return;
    b.textContent = `Combo x${combo}`;
    if (combo > 1) {
      b.classList.add("show", "bump");
      setTimeout(() => b.classList.remove("bump"), 280);
    } else {
      b.classList.remove("show");
    }
  }

  showPower(type) {
    const bar = document.getElementById("powerBar");
    const fill = document.getElementById("powerFill");
    if (!bar || !fill) return;
    bar.classList.remove("hidden");
    fill.style.background =
      type === "shield"
        ? "linear-gradient(90deg,#4fd1ff,#7c4dff)"
        : type === "magnet"
          ? "linear-gradient(90deg,#ffcf3f,#ff8a5c)"
          : "linear-gradient(90deg,#35d6a4,#4fd1ff)";
  }

  updatePower(frac) {
    const fill = document.getElementById("powerFill");
    const bar = document.getElementById("powerBar");
    if (fill) fill.style.width = `${Math.max(0, Math.min(1, frac)) * 100}%`;
    if (frac <= 0 && bar) bar.classList.add("hidden");
  }

  hidePower() {
    document.getElementById("powerBar")?.classList.add("hidden");
    const fill = document.getElementById("powerFill");
    if (fill) fill.style.width = "100%";
  }

  updateKeys(keys, lives) {
    const bar = document.getElementById("keysBar");
    if (!bar) return;
    if (keys > 0 && lives <= CFG.keysAppearAtLife) {
      bar.textContent = `🔑 ${keys}/${CFG.keysForLife}`;
      bar.classList.remove("hidden");
    } else {
      bar.classList.add("hidden");
    }
  }

  popScoreWorld(txt, wx, wy, wz = 0) {
    const layer = document.getElementById("popupLayer");
    if (!layer) return;
    this._projVec.set(wx, wy, wz).project(this.game.cameraManager.camera);
    const sx = (this._projVec.x * 0.5 + 0.5) * window.innerWidth;
    const sy = (-this._projVec.y * 0.5 + 0.5) * window.innerHeight;

    const el = document.createElement("div");
    el.className = "score-pop";
    el.textContent = txt;
    el.style.left = `${Math.max(12, Math.min(window.innerWidth - 90, sx))}px`;
    el.style.top = `${Math.max(48, Math.min(window.innerHeight - 60, sy))}px`;
    layer.appendChild(el);
    setTimeout(() => el.remove(), 880);
  }

  toast(msg) {
    const t = document.getElementById("toast");
    if (!t) return;
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.remove("show"), 1700);
  }

  reward(emoji, text) {
    const e = document.getElementById("rewardEmoji");
    const t = document.getElementById("rewardText");
    if (e) e.textContent = emoji;
    if (t) t.textContent = text;
    document.getElementById("rewardPopup")?.classList.remove("hidden");
    this.game.audio.reward();
    this.game.haptics.tap(25);
  }

  hideReward() {
    document.getElementById("rewardPopup")?.classList.add("hidden");
  }

  checkAchievements() {
    const unlocked = this.game.achievements.check();
    if (unlocked.length > 0) {
      this.renderAchievements();
      this.toast(`🏆 Unlocked: ${unlocked[0].name}!`);
    }
  }

  renderAchievements() {
    const list = document.getElementById("achieveList");
    if (!list) return;
    list.innerHTML = "";
    for (const a of this.game.achievements.getAll()) {
      const el = document.createElement("div");
      el.className = "achieve-item" + (a.unlocked ? "" : " locked");
      el.innerHTML =
        `<div class="ico">${a.ico}</div>` +
        `<div class="meta"><b>${a.name}</b><small>${a.desc}</small></div>` +
        `<div class="done">${a.unlocked ? "✓" : "🔒"}</div>`;
      list.appendChild(el);
    }
  }

  renderDaily() {
    const status = this.game.rewards.getDailyStatus();
    const grid = document.getElementById("dailyGrid");
    if (!grid) return;
    grid.innerHTML = "";

    for (let i = 0; i < status.rewards.length; i++) {
      const cell = document.createElement("div");
      const claimed = i < Math.min(status.streak, status.rewards.length);
      const nextDay = Math.min(status.streak, status.rewards.length - 1);
      const isToday = i === (status.claimedToday ? Math.max(0, status.streak - 1) : nextDay);
      cell.className = "daily-cell" + (claimed ? " claimed" : "") + (isToday ? " today" : "");
      cell.innerHTML = `Day ${i + 1}<b>🪙${status.rewards[i]}</b>`;
      grid.appendChild(cell);
    }

    const btn = document.getElementById("btnClaimDaily");
    const msg = document.getElementById("dailyMsg");
    if (btn && msg) {
      if (status.claimedToday) {
        btn.disabled = true;
        btn.textContent = "Claimed ✓";
        msg.textContent = "Come back tomorrow!";
      } else {
        btn.disabled = false;
        btn.textContent = `Claim Day ${status.streak + 1}`;
        msg.textContent = `Day ${status.streak + 1} reward waiting!`;
      }
    }
  }

  drawWheel() {
    const cv = document.getElementById("wheelCanvas");
    if (!cv) return;
    const ctx = cv.getContext("2d");
    const cols = ["#4f8cff", "#7c4dff", "#35d6a4", "#ff5470", "#ffcf3f", "#4fd1ff", "#9b6bff", "#ff8a5c"];
    const n = SPIN_PRIZES.length;
    const seg = (Math.PI * 2) / n;
    const R = 140;
    for (let i = 0; i < n; i++) {
      ctx.beginPath();
      ctx.moveTo(R, R);
      ctx.arc(R, R, R, i * seg, (i + 1) * seg);
      ctx.closePath();
      ctx.fillStyle = cols[i % cols.length];
      ctx.fill();
      ctx.save();
      ctx.translate(R, R);
      ctx.rotate(i * seg + seg / 2);
      ctx.font = "24px serif";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(SPIN_PRIZES[i].e, R - 16, 0);
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(R, R, 24, 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();
  }

  spinWheel() {
    const res = this.game.rewards.startSpin();
    if (!res.ok) {
      this.toast(res.reason);
      return;
    }
    const seg = 360 / res.count;
    const offset = (270 - (res.idx * seg + seg / 2) + 360) % 360;
    const rot = 360 * 5 + offset;
    const cv = document.getElementById("wheelCanvas");
    const btn = document.getElementById("btnDoSpin");
    if (!cv || !btn) return;

    cv.style.transition = "none";
    cv.style.transform = "rotate(0deg)";
    void cv.offsetWidth;
    cv.style.transition = "transform 4s cubic-bezier(.15,.9,.25,1)";
    cv.style.transform = `rotate(${rot}deg)`;
    btn.disabled = true;

    setTimeout(() => {
      this.game.rewards.awardSpinPrize(res.prize);
      this.refreshMenu();
      this.shopUI?.renderGrid();
      this.reward(res.prize.e, res.prize.label);
      btn.disabled = false;
    }, 4100);
  }

  applySettingsToUI() {
    const s = this.game.storage.data.settings;
    document.getElementById("tglSfx")?.setAttribute("aria-pressed", String(s.sfx));
    document.getElementById("tglMusic")?.setAttribute("aria-pressed", String(s.music));
    document.getElementById("tglVibe")?.setAttribute("aria-pressed", String(s.vibe));
    document.getElementById("tglTheme")?.setAttribute("aria-pressed", String(s.dark));
    document.getElementById("tglReduced")?.setAttribute("aria-pressed", String(s.reducedEffects));
    document.documentElement.setAttribute("data-theme", s.dark ? "dark" : "light");

    const qSel = document.getElementById("selQuality");
    if (qSel && QUALITY_PRESETS[s.quality]) qSel.value = s.quality;

    const fs = !!(document.fullscreenElement || document.webkitFullscreenElement);
    document.getElementById("tglFull")?.setAttribute("aria-pressed", String(fs));

    // Restore saved difficulty UI state
    const savedDiff = s.difficulty;
    if (savedDiff && GAME_SPEED_MODES[savedDiff]) {
      this.game.setDifficulty(savedDiff);
    }
    this._updateModeUI();
  }

  _updateModeUI() {
    const diff = this.game.difficulty;
    const mode = GAME_SPEED_MODES[diff] || GAME_SPEED_MODES.high;

    // Update dropdown label
    if (this._modeDropdownLabel) {
      this._modeDropdownLabel.textContent = mode.label;
    }

    // Update dropdown option states
    if (this._modeDropdownList) {
      const options = this._modeDropdownList.querySelectorAll(".mode-dropdown-option");
      options.forEach((opt) => {
        const selected = opt.getAttribute("data-mode") === diff;
        opt.setAttribute("aria-selected", String(selected));
        const check = opt.querySelector(".mode-option-check");
        if (check) {
          check.textContent = selected ? "✓" : "";
        }
      });
    }

    // Update description
    if (this._modeDesc) {
      this._modeDesc.textContent = mode.description;
    }

    // Update HUD mode label
    if (this._hudModeLabel) {
      this._hudModeLabel.textContent = `MODE: ${mode.label}`;
    }
  }

  _openDropdown() {
    if (!this._modeDropdown || !this._modeDropdownList) return;
    this._modeDropdown.setAttribute("aria-expanded", "true");
    this._modeDropdownList.hidden = false;
  }

  // ── Version 1.4: Mobile Ability Button UI ──────────────────────────────

  _updateAbilityButtonUI() {
    const btn = document.getElementById("btnAbility");
    const container = document.getElementById("abilityBtnContainer");
    const icon = document.getElementById("abilityIcon");
    const label = document.getElementById("abilityLabel");
    const cd = document.getElementById("abilityCd");
    if (!btn || !container) return;

    const cfg = this.game.abilityManager.getConfigDisplay();
    if (!cfg) {
      container.classList.add("hidden");
      return;
    }

    container.classList.remove("hidden");
    icon.textContent = cfg.icon;
    label.textContent = cfg.name;

    const now = performance.now();
    const active = cfg.active;
    const cdLeft = Math.max(0, cfg.cooldownTimeLeft);

    if (active) {
      btn.disabled = true;
      const timeLeft = Math.max(0, cfg.durationTimeLeft);
      cd.textContent = `${Math.ceil(timeLeft)}s`;
      btn.style.background = "rgba(76, 201, 240, 0.9)";
    } else if (cdLeft > 0) {
      btn.disabled = true;
      cd.textContent = `${Math.ceil(cdLeft)}s`;
      btn.style.background = "rgba(15, 23, 42, 0.8)";
    } else {
      btn.disabled = false;
      cd.textContent = "READY";
      btn.style.background = "rgba(15, 23, 42, 0.8)";
    }
  }

  _closeDropdown() {
    if (!this._modeDropdown || !this._modeDropdownList) return;
    this._modeDropdown.setAttribute("aria-expanded", "false");
    this._modeDropdownList.hidden = true;
  }

  bindStatic() {
    document.querySelectorAll("[data-sfx]").forEach((b) => {
      b.addEventListener("click", () => {
        this.game.audio.init();
        this.game.audio.resume();
        this.game.audio.click();
      });
    });

    document.querySelectorAll("[data-close]").forEach((b) => {
      b.addEventListener("click", () => this.show("menuScreen"));
    });

    document.getElementById("btnPlay").onclick = () => this.game.startRun();
    document.getElementById("btnShop").onclick = () => this.show("shopScreen");
    document.getElementById("btnSpin").onclick = () => {
      this.drawWheel();
      this.show("spinScreen");
    };
    document.getElementById("btnDaily").onclick = () => {
      this.renderDaily();
      this.show("dailyScreen");
    };
    document.getElementById("btnAchieve").onclick = () => {
      this.renderAchievements();
      this.show("achieveScreen");
    };
    document.getElementById("btnHow").onclick = () => this.show("howScreen");
    document.getElementById("btnSettings").onclick = () => {
      this.applySettingsToUI();
      this.show("settingsScreen");
    };

    document.getElementById("rewardOk").onclick = () => this.hideReward();

    document.getElementById("btnPause").onclick = () => this.game.pause();
    document.getElementById("btnResume").onclick = () => this.game.resume();
    document.getElementById("btnRestartPause").onclick = () => this.game.startRun();
    document.getElementById("btnQuit").onclick = () => this.game.toMenu();

    document.getElementById("btnRetry").onclick = () => this.game.startRun();
    document.getElementById("btnHome").onclick = () => this.game.toMenu();

    document.getElementById("btnDoSpin").onclick = () => this.spinWheel();
    document.getElementById("btnClaimDaily").onclick = () => {
      const res = this.game.rewards.claimDaily();
      if (res) {
        this.refreshMenu();
        this.shopUI?.renderGrid();
        this.renderDaily();
        this.reward("🪙", `+${res.amount} Daily Coins!`);
      }
    };

    const toggle = (id, key, cb) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.onclick = () => {
        const next = el.getAttribute("aria-pressed") !== "true";
        el.setAttribute("aria-pressed", String(next));
        this.game.storage.data.settings[key] = next;
        this.game.storage.save();
        cb?.(next);
      };
    };

    toggle("tglSfx", "sfx");
    toggle("tglMusic", "music", (v) => {
      if (v) {
        this.game.audio.resume();
        this.game.audio.startMusic();
      } else {
        this.game.audio.stopMusic();
      }
    });
    toggle("tglVibe", "vibe");
    toggle("tglTheme", "dark", (v) => {
      document.documentElement.setAttribute("data-theme", v ? "dark" : "light");
    });
    toggle("tglReduced", "reducedEffects", (v) => {
      this.game.applyQuality(v ? "low" : this.game.storage.data.settings.quality);
    });

    const qSel = document.getElementById("selQuality");
    if (qSel) {
      qSel.onchange = (e) => {
        const q = e.target.value;
        this.game.storage.data.settings.quality = q;
        this.game.storage.save();
        this.game.applyQuality(q);
      };
    }

    const tglFull = document.getElementById("tglFull");
    if (tglFull) {
      tglFull.onclick = () => {
        const next = tglFull.getAttribute("aria-pressed") !== "true";
        tglFull.setAttribute("aria-pressed", String(next));
        if (next) {
          const el = document.documentElement;
          (el.requestFullscreen || el.webkitRequestFullscreen || (() => {})).call(el);
        } else {
          (document.exitFullscreen || document.webkitExitFullscreen || (() => {})).call(document);
        }
      };
    }

    document.getElementById("btnReset").onclick = () => {
      this.game.storage.reset();
      this.applySettingsToUI();
      this.refreshMenu();
      this.shopUI?.renderGrid();
      this.renderAchievements();
      this.renderDaily();
      this.menuPreview?.setCharacter(this.game.characterManager.getEquippedId());
      this.game.characterManager.loadEquippedIntoPlayer();
      this.toast("All saved data reset");
    };
  }
}

