import * as THREE from "three";
import { QUALITY_PRESETS } from "../core/GameConfig.js";

/**
 * Pooled 3D particle manager using pre-allocated meshes (zero per-frame allocations).
 */
export class ParticleManager {
  constructor(scene, qualityKey = "high") {
    this.scene = scene;
    this.pool = [];
    this.active = [];
    this.maxParticles = 140;
    this.multiplier = (QUALITY_PRESETS[qualityKey] || QUALITY_PRESETS.high).particlesMultiplier;

    this._geo = new THREE.OctahedronGeometry(0.11, 0);
    for (let i = 0; i < this.maxParticles; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this._geo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.pool.push({
        mesh,
        vx: 0,
        vy: 0,
        vz: 0,
        grav: 0,
        life: 0,
        maxLife: 1,
        scale: 1,
      });
    }
  }

  setQuality(qualityKey) {
    this.multiplier = (QUALITY_PRESETS[qualityKey] || QUALITY_PRESETS.high).particlesMultiplier;
  }

  spawn(x, y, z, opts = {}) {
    const p = this.pool.pop();
    if (!p) return;
    p.mesh.material.color.set(opts.color || 0xffffff);
    p.mesh.material.opacity = 1;
    p.scale = opts.size || 1;
    p.mesh.scale.setScalar(p.scale);
    p.mesh.visible = true;

    p.vx = opts.vx || 0;
    p.vy = opts.vy || 0;
    p.vz = opts.vz || 0;
    p.grav = opts.grav ?? -16;
    p.life = p.maxLife = opts.life || 0.55;
    this.active.push(p);
  }

  burst(x, y, z, color, count = 10, speed = 5.5) {
    const scaledCount = Math.max(1, Math.round(count * this.multiplier));
    for (let i = 0; i < scaledCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.5) * Math.PI;
      const spd = speed * (0.4 + Math.random() * 0.7);
      this.spawn(x, y, z, {
        color,
        vx: Math.cos(theta) * Math.cos(phi) * spd,
        vy: Math.sin(theta) * spd + 2.0,
        vz: Math.sin(phi) * spd * 0.5,
        grav: -18,
        life: 0.35 + Math.random() * 0.35,
        size: 0.6 + Math.random() * 0.8,
      });
    }
  }

  update(dt) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const p = this.active[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        this.active.splice(i, 1);
        this.pool.push(p);
        continue;
      }
      p.vy += p.grav * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.rotation.x += 5 * dt;
      p.mesh.rotation.y += 6 * dt;
      const frac = Math.max(0, p.life / p.maxLife);
      p.mesh.material.opacity = frac;
      p.mesh.scale.setScalar(p.scale * frac);
    }
  }

  clear() {
    while (this.active.length) {
      const p = this.active.pop();
      p.mesh.visible = false;
      this.pool.push(p);
    }
  }

  dispose() {
    this.clear();
    this._geo.dispose();
    for (const p of this.pool) {
      this.scene.remove(p.mesh);
      p.mesh.material.dispose();
    }
    this.pool.length = 0;
  }
}

