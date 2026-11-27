import * as THREE from "three";

/**
 * 2.5D/3D side-scrolling arcade camera with smooth follow, rocket-mode framing,
 * responsive portrait/landscape FOV adjustment, and impact shake.
 */
export class CameraManager {
  constructor(width, height) {
    this.camera = new THREE.PerspectiveCamera(46, width / Math.max(1, height), 0.1, 160);
    this.basePos = new THREE.Vector3(1.5, 3.6, 14.5);
    this.baseTarget = new THREE.Vector3(1.5, 2.2, 0);
    this.shakeIntensity = 0;
    this.rocketBlend = 0;
    this.resize(width, height);
  }

  resize(width, height) {
    const aspect = width / Math.max(1, height);
    this.camera.aspect = aspect;
    // Widen FOV slightly in portrait mode so upcoming obstacles remain visible
    this.camera.fov = aspect < 0.85 ? 58 : aspect < 1.2 ? 50 : 45;
    this.basePos.z = aspect < 0.85 ? 16.8 : 14.2;
    this.camera.updateProjectionMatrix();
  }

  triggerShake(amount) {
    this.shakeIntensity = Math.max(this.shakeIntensity, amount);
  }

  update(dt, playerY, isRocketMode) {
    const targetBlend = isRocketMode ? 1 : 0;
    this.rocketBlend += (targetBlend - this.rocketBlend) * Math.min(1, dt * 4);

    const desiredY = 3.2 + Math.max(0, playerY - 1.5) * 0.32 + this.rocketBlend * 0.9;
    const desiredZ = this.basePos.z + this.rocketBlend * 2.2;
    const desiredX = 1.6 + this.rocketBlend * 0.5;

    this.camera.position.x += (desiredX - this.camera.position.x) * Math.min(1, dt * 6);
    this.camera.position.y += (desiredY - this.camera.position.y) * Math.min(1, dt * 6);
    this.camera.position.z += (desiredZ - this.camera.position.z) * Math.min(1, dt * 5);

    if (this.shakeIntensity > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 1.8);
    } else {
      this.shakeIntensity = 0;
    }

    const lookY = 2.0 + Math.max(0, playerY - 1.5) * 0.25 + this.rocketBlend * 1.1;
    this.baseTarget.set(1.8, lookY, 0);
    this.camera.lookAt(this.baseTarget);
  }
}

