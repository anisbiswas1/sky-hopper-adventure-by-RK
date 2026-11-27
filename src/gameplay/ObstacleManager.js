import * as THREE from "three";
import { sphereIntersectsAABB } from "./CollisionManager.js";

/**
 * Spawns and updates 3D obstacles (ground blocks, floating drones, rotating saws,
 * and oscillating hazards) with shared geometries/materials and matching collision AABBs.
 */
export class ObstacleManager {
  constructor(scene) {
    this.scene = scene;
    this.obstacles = [];
    this.spawnTimer = 1.0;

    // Shared geometries & materials
    this._boxGeo = new THREE.BoxGeometry(1, 1, 1);
    this._spikeGeo = new THREE.ConeGeometry(0.42, 0.9, 6);
    this._octGeo = new THREE.OctahedronGeometry(0.55, 0);
    this._eyeGeo = new THREE.SphereGeometry(0.11, 8, 8);

    this._bodyMat = new THREE.MeshStandardMaterial({
      color: 0xff4f6d,
      roughness: 0.4,
      metalness: 0.15,
    });
    this._droneMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0x9f1239,
      emissiveIntensity: 0.35,
      roughness: 0.35,
      metalness: 0.4,
    });
    this._eyeWhite = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this._eyePupil = new THREE.MeshBasicMaterial({ color: 0x111827 });
  }

  reset() {
    for (const o of this.obstacles) {
      this.scene.remove(o.mesh);
    }
    this.obstacles.length = 0;
    this.spawnTimer = 0.9;
  }

  setThemeColor(hex) {
    this._bodyMat.color.set(hex);
  }

  spawn(distance) {
    const roll = Math.random();
    let kind = "ground";
    if (distance > 180 && roll < 0.22) kind = "rotating";
    else if (distance > 90 && roll < 0.45) kind = "moving";
    else if (roll < 0.72) kind = "floating";

    const w = 0.85 + Math.random() * 0.45;
    const h = kind === "ground" ? 1.0 + Math.random() * 0.75 : 0.85 + Math.random() * 0.35;
    const d = 0.95;

    const group = new THREE.Group();
    let y = h * 0.5;

    if (kind === "ground") {
      const mesh = new THREE.Mesh(this._boxGeo, this._bodyMat);
      mesh.scale.set(w, h, d);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);

      // Cute angry eyes
      for (const zOff of [-0.18, 0.18]) {
        const ew = new THREE.Mesh(this._eyeGeo, this._eyeWhite);
        ew.position.set(-w * 0.48, h * 0.12, zOff);
        group.add(ew);
        const ep = new THREE.Mesh(this._eyeGeo, this._eyePupil);
        ep.scale.setScalar(0.5);
        ep.position.set(-w * 0.53, h * 0.12, zOff);
        group.add(ep);
      }
    } else if (kind === "floating" || kind === "moving") {
      y = 2.0 + Math.random() * 1.65;
      const mesh = new THREE.Mesh(this._boxGeo, this._droneMat);
      mesh.scale.set(w, h, d);
      mesh.castShadow = true;
      group.add(mesh);
    } else {
      // Rotating hazard crystal
      y = 1.6 + Math.random() * 1.8;
      const mesh = new THREE.Mesh(this._octGeo, this._droneMat);
      mesh.scale.set(w * 0.95, h * 0.95, d * 0.95);
      mesh.castShadow = true;
      group.add(mesh);
    }

    const x = 19.5;
    group.position.set(x, y, 0);
    this.scene.add(group);

    this.obstacles.push({
      mesh: group,
      kind,
      x,
      y,
      baseY: y,
      z: 0,
      w,
      h,
      d,
      passed: false,
      phase: Math.random() * Math.PI * 2,
    });
  }

  update(dt, moveDist, distance, playerCenter, onPass, onHit, densityMultiplier = 1) {
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      const tooClose = this.obstacles.some((o) => o.x > 13.5);
      if (!tooClose) {
        this.spawn(distance);
        const minInt = Math.max(0.72, 1.35 - distance / 3200);
        // Higher density = shorter spawn interval
        const adjustedMin = minInt / Math.max(0.1, densityMultiplier);
        this.spawnTimer = adjustedMin + Math.random() * 0.45;
      } else {
        this.spawnTimer = 0.25;
      }
    }

    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const o = this.obstacles[i];
      o.x -= moveDist;
      o.phase += dt * 3.5;

      if (o.kind === "moving") {
        o.y = o.baseY + Math.sin(o.phase) * 0.75;
      } else if (o.kind === "rotating") {
        o.mesh.rotation.z += dt * 3.6;
        o.mesh.rotation.x += dt * 1.4;
      }

      o.mesh.position.set(o.x, o.y, 0);

      if (!o.passed && o.x + o.w * 0.5 < playerCenter.x) {
        o.passed = true;
        onPass?.(o);
      }

      if (sphereIntersectsAABB(playerCenter.x, playerCenter.y, playerCenter.z, playerCenter.r, o)) {
        onHit?.(o);
      }

      if (o.x < -16) {
        this.scene.remove(o.mesh);
        this.obstacles.splice(i, 1);
      }
    }
  }

  dispose() {
    this.reset();
    this._boxGeo.dispose();
    this._spikeGeo.dispose();
    this._octGeo.dispose();
    this._eyeGeo.dispose();
    this._bodyMat.dispose();
    this._droneMat.dispose();
    this._eyeWhite.dispose();
    this._eyePupil.dispose();
  }
}

