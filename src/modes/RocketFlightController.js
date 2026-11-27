import { CFG } from "../core/GameConfig.js";

/**
 * Velocity-based 3D flight controller for Rocket Bonus Mode.
 * Supports smooth acceleration, deceleration, drag, deterministic simultaneous
 * ascend+descend handling, and boundary clamping.
 */
export class RocketFlightController {
  constructor(config = CFG.rocketPhysics) {
    this.cfg = config;
    this.velocityY = 0;
  }

  reset(initialVelocityY = 2.5) {
    this.velocityY = initialVelocityY;
  }

  update(dt, positionY, input) {
    const {
      gravity,
      ascendAcceleration,
      descendAcceleration,
      dragFactor,
      maxVelocityY,
      minY,
      maxY,
    } = this.cfg;

    // Apply gentle gravity
    this.velocityY += gravity * dt;

    // Deterministic simultaneous input: ascend & descend cancel each other
    const thrustDir = (input.ascend ? 1 : 0) - (input.descend ? 1 : 0);
    if (thrustDir > 0) {
      this.velocityY += ascendAcceleration * dt;
    } else if (thrustDir < 0) {
      this.velocityY -= descendAcceleration * dt;
    }

    // Frame-rate independent exponential damping
    const damping = Math.pow(dragFactor, dt * 60);
    this.velocityY *= damping;

    // Clamp vertical speed
    if (this.velocityY > maxVelocityY) this.velocityY = maxVelocityY;
    if (this.velocityY < -maxVelocityY) this.velocityY = -maxVelocityY;

    let nextY = positionY + this.velocityY * dt;

    if (nextY >= maxY) {
      nextY = maxY;
      if (this.velocityY > 0) this.velocityY = 0;
    } else if (nextY <= minY) {
      nextY = minY;
      if (this.velocityY < 0) this.velocityY = 0;
    }

    return {
      y: nextY,
      velocityY: this.velocityY,
      thrustDir,
      isThrusting: thrustDir > 0,
    };
  }
}

