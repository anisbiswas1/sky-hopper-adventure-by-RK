import { CFG } from "../core/GameConfig.js";
import { RocketFlightController } from "./RocketFlightController.js";

/**
 * Orchestrates the 30-second Rocket Bonus Mode:
 * - Velocity-based Ascend/Descend flight physics
 * - Energy crystal collection & bonus score
 * - Clean isolation from normal-mode obstacles
 * - Safe return to normal mode at 0 seconds
 */
export class RocketMode {
  constructor() {
    this.active = false;
    this.timeLeft = 0;
    this.energyCollected = 0;
    this.bonusScore = 0;
    this.flight = new RocketFlightController(CFG.rocketPhysics);
  }

  start() {
    if (this.active) return false;
    this.active = true;
    this.timeLeft = CFG.rocketDuration;
    this.energyCollected = 0;
    this.bonusScore = 0;
    this.flight.reset(3.2);
    return true;
  }

  update(dt, playerController, collectibleManager, scoreManager, particles, audio, input, callbacks) {
    if (!this.active) return;

    this.timeLeft = Math.max(0, this.timeLeft - dt);

    const step = this.flight.update(dt, playerController.y, input);
    playerController.updateRocket(dt, step.y, step.velocityY, step.thrustDir, callbacks.hasShield());

    const moveDist = callbacks.speed * dt;
    const playerCenter = playerController.getCollisionCenter();
    const playerPrevCenter = playerController.getPrevCollisionCenter();

    collectibleManager.updateRocket(dt, moveDist, playerCenter, playerPrevCenter, (soul) => {
      this.energyCollected += 1;
      const pts = 50 * scoreManager.combo;
      this.bonusScore += pts;
      scoreManager.addScore(pts);
      scoreManager.addCoins(CFG.soulValue);
      audio.rocketEnergy();
      particles.burst(soul.x, soul.y, 0, "#c084fc", 12, 5.5);
      callbacks.onEnergyCollected?.(soul, pts, this.energyCollected, this.bonusScore);
    });

    callbacks.onTimerUpdate?.(this.timeLeft, CFG.rocketDuration, this.energyCollected, this.bonusScore);

    if (this.timeLeft <= 0) {
      this.end(playerController, collectibleManager, callbacks);
    }
  }

  end(playerController, collectibleManager, callbacks) {
    if (!this.active) return;
    this.active = false;
    this.timeLeft = 0;
    collectibleManager.clearRocketSouls();
    // Safe smooth descent back toward normal mode (no teleporting into obstacles)
    playerController.vy = Math.min(0, playerController.vy);
    playerController.jumps = 1;
    playerController.invuln = Math.max(playerController.invuln, 1.5);
    callbacks.onEnd?.(this.energyCollected, this.bonusScore);
  }
}

