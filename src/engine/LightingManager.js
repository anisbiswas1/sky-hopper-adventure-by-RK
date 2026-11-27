import * as THREE from "three";
import { QUALITY_PRESETS } from "../core/GameConfig.js";

export class LightingManager {
  constructor(scene, qualityKey = "high") {
    this.scene = scene;
    this.hemi = new THREE.HemisphereLight(0xcbe8ff, 0x2d4a3e, 1.05);
    this.scene.add(this.hemi);

    this.dir = new THREE.DirectionalLight(0xfff5e4, 1.75);
    this.dir.position.set(10, 18, 12);
    this.dir.castShadow = true;
    this.dir.shadow.camera.left = -16;
    this.dir.shadow.camera.right = 16;
    this.dir.shadow.camera.top = 14;
    this.dir.shadow.camera.bottom = -6;
    this.dir.shadow.camera.near = 1;
    this.dir.shadow.camera.far = 50;
    this.dir.shadow.bias = -0.0005;
    this.scene.add(this.dir);

    this.rim = new THREE.DirectionalLight(0x7c9eff, 0.55);
    this.rim.position.set(-8, 8, -10);
    this.scene.add(this.rim);

    this.setQuality(qualityKey);
  }

  setQuality(qualityKey) {
    const preset = QUALITY_PRESETS[qualityKey] || QUALITY_PRESETS.high;
    this.dir.castShadow = preset.shadows;
    if (this.dir.shadow.mapSize.width !== preset.shadowMapSize) {
      this.dir.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
      if (this.dir.shadow.map) {
        this.dir.shadow.map.dispose();
        this.dir.shadow.map = null;
      }
    }
  }

  applyTheme(hemiSky, hemiGround, dirColor, dirIntensity = 1.75) {
    this.hemi.color.set(hemiSky);
    this.hemi.groundColor.set(hemiGround);
    this.dir.color.set(dirColor);
    this.dir.intensity = dirIntensity;
  }
}

