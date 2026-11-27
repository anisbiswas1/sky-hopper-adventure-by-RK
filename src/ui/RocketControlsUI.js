/**
 * Manages the Rocket Mode HUD bar (timer, energy, bonus).
 * The old ASCEND/DESCEND buttons are no longer shown —
 * steering is now via touch drag or mouse wheel.
 */
export class RocketControlsUI {
  constructor() {
    this.barEl = document.getElementById("rocketBar");
    this.fillEl = document.getElementById("rocketFill");
    this.timerEl = document.getElementById("rocketTimerText");
    this.energyEl = document.getElementById("rocketEnergyText");
    this.bonusEl = document.getElementById("rocketBonusText");
    this.hintEl = document.getElementById("rocketHint");
  }

  show(durationSec) {
    // Show only the HUD bar (timer/energy/bonus), NOT the old control buttons
    this.barEl?.classList.remove("hidden");
    this.update(durationSec, durationSec, 0, 0);
    this._showHint();
  }

  _showHint() {
    if (this.hintEl) {
      this.hintEl.classList.remove("hidden");
      // Auto-hide hint after 4 seconds
      clearTimeout(this._hintTimer);
      this._hintTimer = setTimeout(() => {
        this.hintEl.classList.add("hidden");
      }, 4000);
    }
  }

  update(timeLeft, durationSec, energy, bonusScore) {
    const frac = Math.max(0, Math.min(1, timeLeft / Math.max(1, durationSec)));
    if (this.fillEl) this.fillEl.style.width = `${frac * 100}%`;
    if (this.timerEl) this.timerEl.textContent = `${Math.ceil(timeLeft)}s`;
    if (this.energyEl) this.energyEl.textContent = `⚡ ${energy}`;
    if (this.bonusEl) this.bonusEl.textContent = `+${bonusScore}`;
  }

  hide() {
    this.barEl?.classList.add("hidden");
    this.hintEl?.classList.add("hidden");
    clearTimeout(this._hintTimer);
  }
}
