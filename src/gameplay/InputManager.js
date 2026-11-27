/**
 * Handles desktop keyboard, pointer/touch jump, and rocket steer inputs.
 * Guarantees stuck-thrust prevention on pointerup, pointercancel, pointerleave,
 * window blur, and tab visibilitychange.
 *
 * Rocket steering inputs (active only during Rocket Mode):
 *   - Touch drag on game canvas (mobile/tablet) — PERSISTENT until released
 *   - Mouse wheel (desktop/laptop) — MOMENTARY, buffered with expiry timestamp
 *   - Keyboard ArrowUp/W (ascend), ArrowDown/S (descend) — PERSISTENT while key held
 *
 * Architecture: Three separate input sources are tracked independently and
 * OR'd together into the shared rocketInput object consumed by RocketMode:
 *
 *   rocketInput.ascend  = keyboardAscend || touchAscend || wheelAscend
 *   rocketInput.descend = keyboardDescend || touchDescend || wheelDescend
 *
 * Persistent sources (touch, keyboard) remain set until explicitly cleared
 * by keyup/pointerup. Momentary source (wheel) expires via timestamp.
 */
export class InputManager {
  constructor() {
    // Shared input object consumed by RocketMode — identity preserved
    this.rocketInput = { ascend: false, descend: false };

    // Per-source input state
    this.keyboardInput = { ascend: false, descend: false };
    this.touchInput = { ascend: false, descend: false };
    this.wheelInput = { ascend: false, descend: false, expiry: 0 };

    this._callbacks = {
      onJump: null,
      onPauseToggle: null,
    };
    this._bound = false;

    // Touch drag state for rocket steering
    this._touchStartY = 0;
    this._activePointerId = null;
    this._dragThreshold = 15; // pixels before steering engages

    // Wheel input buffering duration (milliseconds)
    this._wheelPulseDuration = 150;

    // Track whether rocket touch/wheel listeners are already attached
    this._rocketListenersAttached = false;

    // Bound handler references for add/removeEventListener
    this._handlers = {};
  }

  bind({
    gameCanvas,
    btnAscend,
    btnDescend,
    onJump,
    onPauseToggle,
    isPlaying,
    isPaused,
    isRocketMode,
  }) {
    if (this._bound) return;
    this._bound = true;
    this._callbacks.onJump = onJump;
    this._callbacks.onPauseToggle = onPauseToggle;

    const handleStagePress = (e) => {
      if (!isPlaying() || isRocketMode()) return;
      if (e.target && e.target.closest && e.target.closest("button")) return;
      e.preventDefault();
      this._callbacks.onJump?.();
    };

    gameCanvas.addEventListener("pointerdown", handleStagePress, { passive: false });

    // Rocket mobile/desktop pointer buttons (kept for backward compat; hidden in UI)
    const bindThrustButton = (btn, key) => {
      if (!btn) return;
      const start = (e) => {
        if (!isPlaying() || !isRocketMode()) return;
        e.preventDefault();
        e.stopPropagation();
        try {
          btn.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        this._setSourceInput("keyboard", key, true);
        this._commitRocketInput();
        btn.classList.add("pressed");
      };
      const stop = (e) => {
        if (e) e.stopPropagation();
        this._setSourceInput("keyboard", key, false);
        this._commitRocketInput();
        btn.classList.remove("pressed");
      };
      btn.addEventListener("pointerdown", start, { passive: false });
      btn.addEventListener("pointerup", stop);
      btn.addEventListener("pointercancel", stop);
      btn.addEventListener("pointerleave", stop);
      btn.addEventListener("lostpointercapture", stop);
    };

    bindThrustButton(btnAscend, "ascend");
    bindThrustButton(btnDescend, "descend");

    // ── Rocket touch drag handler definitions ──────────────────────────────
    this._handlers._onRocketTouchStart = (e) => {
      if (!isPlaying() || !isRocketMode()) return;
      if (e.target && e.target.closest && e.target.closest("button, select, input, textarea")) return;
      // Only one active steering pointer at a time
      if (this._activePointerId !== null) return;
      this._activePointerId = e.pointerId;
      this._touchStartY = e.clientY;
      e.preventDefault();
      try {
        gameCanvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };

    this._handlers._onRocketTouchMove = (e) => {
      if (!isPlaying() || !isRocketMode()) return;
      if (this._activePointerId === null || e.pointerId !== this._activePointerId) return;
      e.preventDefault();
      const deltaY = e.clientY - this._touchStartY;
      if (deltaY < -this._dragThreshold) {
        this._setSourceInput("touch", "ascend", true);
      } else if (deltaY > this._dragThreshold) {
        this._setSourceInput("touch", "descend", true);
      } else {
        this._setSourceInput("touch", "ascend", false);
        this._setSourceInput("touch", "descend", false);
      }
      this._commitRocketInput();
    };

    const endRocketTouch = (e) => {
      if (this._activePointerId === null || e.pointerId !== this._activePointerId) return;
      this._setSourceInput("touch", "ascend", false);
      this._setSourceInput("touch", "descend", false);
      this._commitRocketInput();
      this._activePointerId = null;
      try {
        gameCanvas.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };

    this._handlers._onRocketTouchEnd = endRocketTouch;
    this._handlers._onRocketTouchCancel = endRocketTouch;

    // ── Rocket mouse wheel handler definition ─────────────────────────────
    this._handlers._onWheel = (e) => {
      if (!isPlaying() || !isRocketMode()) return;
      // Ignore horizontal wheel and browser zoom (Ctrl/Cmd + wheel)
      if (e.ctrlKey || e.metaKey) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;

      e.preventDefault();

      // Clamp extreme deltas
      const delta = Math.max(-5, Math.min(5, e.deltaY));
      const now = performance.now();

      if (delta < 0) {
        // Wheel up → ascend
        this.wheelInput.ascend = true;
        this.wheelInput.descend = false;
      } else if (delta > 0) {
        // Wheel down → descend
        this.wheelInput.ascend = false;
        this.wheelInput.descend = true;
      }
      this.wheelInput.expiry = now + this._wheelPulseDuration;
      this._commitRocketInput();
    };

    // Keyboard controls
    window.addEventListener("keydown", (e) => {
      if (e.code === "Escape" || e.code === "KeyP") {
        if (isPlaying() || isPaused()) {
          e.preventDefault();
          this._callbacks.onPauseToggle?.();
        }
        return;
      }

      if (!isPlaying()) return;

      if (isRocketMode()) {
        if (e.code === "ArrowUp" || e.code === "KeyW") {
          e.preventDefault();
          this._setSourceInput("keyboard", "ascend", true);
          this._commitRocketInput();
        } else if (e.code === "ArrowDown" || e.code === "KeyS") {
          e.preventDefault();
          this._setSourceInput("keyboard", "descend", true);
          this._commitRocketInput();
        }
      } else if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
        if (!e.repeat) {
          e.preventDefault();
          this._callbacks.onJump?.();
        }
      } else if (e.code === "KeyE") {
        if (!e.repeat) {
          e.preventDefault();
          this._callbacks.onAbilityActivate?.();
        }
      }
    });

    window.addEventListener("keyup", (e) => {
      if (e.code === "ArrowUp" || e.code === "KeyW") {
        this._setSourceInput("keyboard", "ascend", false);
        this._commitRocketInput();
      } else if (e.code === "ArrowDown" || e.code === "KeyS") {
        this._setSourceInput("keyboard", "descend", false);
        this._commitRocketInput();
      }
    });

    const clearAll = () => {
      this.clearRocketInput();
    };
    window.addEventListener("blur", clearAll);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) clearAll();
    });
  }

  /**
   * Set a single source input flag.
   * @param {string} source - "keyboard" | "touch" | "wheel"
   * @param {string} key - "ascend" | "descend"
   * @param {boolean} value
   * @private
   */
  _setSourceInput(source, key, value) {
    if (source === "keyboard") {
      this.keyboardInput[key] = value;
    } else if (source === "touch") {
      this.touchInput[key] = value;
    } else if (source === "wheel") {
      this.wheelInput[key] = value;
    }
  }

  /**
   * OR all source inputs together into the shared rocketInput object.
   * Preserves object identity so RocketMode's reference stays valid.
   * @private
   */
  _commitRocketInput() {
    this.rocketInput.ascend =
      this.keyboardInput.ascend ||
      this.touchInput.ascend ||
      this.wheelInput.ascend;
    this.rocketInput.descend =
      this.keyboardInput.descend ||
      this.touchInput.descend ||
      this.wheelInput.descend;
  }

  /**
   * Called at the start of each game frame.
   * Only expires momentary wheel input. Persistent touch and keyboard
   * input are NOT cleared here — they remain until keyup/pointerup.
   */
  resetRocketInput() {
    const now = performance.now();
    if (now >= this.wheelInput.expiry) {
      this.wheelInput.ascend = false;
      this.wheelInput.descend = false;
      this._commitRocketInput();
    }
  }

  /**
   * Clear all input sources and rocket input. Called on lifecycle transitions.
   */
  clearRocketInput() {
    this.keyboardInput.ascend = false;
    this.keyboardInput.descend = false;
    this.touchInput.ascend = false;
    this.touchInput.descend = false;
    this.wheelInput.ascend = false;
    this.wheelInput.descend = false;
    this.wheelInput.expiry = 0;
    this._activePointerId = null;
    this._commitRocketInput();
  }

  /**
   * Enable rocket touch/wheel listeners. Called when Rocket Mode starts.
   * Idempotent — repeated calls do not duplicate listeners.
   */
  enableRocketControls(gameCanvas) {
    const canvas = gameCanvas;
    if (!canvas || this._rocketListenersAttached) return;

    canvas.addEventListener("pointerdown", this._handlers._onRocketTouchStart, { passive: false });
    canvas.addEventListener("pointermove", this._handlers._onRocketTouchMove, { passive: false });
    canvas.addEventListener("pointerup", this._handlers._onRocketTouchEnd);
    canvas.addEventListener("pointercancel", this._handlers._onRocketTouchCancel);
    canvas.addEventListener("lostpointercapture", this._handlers._onRocketTouchEnd);
    canvas.addEventListener("wheel", this._handlers._onWheel, { passive: false });

    this._rocketListenersAttached = true;
  }

  /**
   * Disable rocket touch/wheel listeners. Called when Rocket Mode ends,
   * the game is paused, or the state changes away from playing.
   * Idempotent — repeated calls are safe.
   */
  disableRocketControls(gameCanvas) {
    const canvas = gameCanvas;
    if (!canvas || !this._rocketListenersAttached) {
      // Still clear input state even if listeners weren't attached
      this.clearRocketInput();
      return;
    }

    canvas.removeEventListener("pointerdown", this._handlers._onRocketTouchStart);
    canvas.removeEventListener("pointermove", this._handlers._onRocketTouchMove);
    canvas.removeEventListener("pointerup", this._handlers._onRocketTouchEnd);
    canvas.removeEventListener("pointercancel", this._handlers._onRocketTouchCancel);
    canvas.removeEventListener("lostpointercapture", this._handlers._onRocketTouchEnd);
    canvas.removeEventListener("wheel", this._handlers._onWheel);

    this._rocketListenersAttached = false;
    this.clearRocketInput();
  }
}
