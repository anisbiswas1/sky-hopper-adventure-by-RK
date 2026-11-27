import * as THREE from "three";
import { QUALITY_PRESETS } from "../core/GameConfig.js";

/**
 * Manages the Three.js WebGLRenderer, DPR scaling, shadow quality, and safe disposal.
 */
export class ThreeRenderer {
  constructor(canvas, qualityKey = "high") {
    this.canvas = canvas;
    this.qualityKey = QUALITY_PRESETS[qualityKey] ? qualityKey : "high";
    this.renderer = null;
    this.webglAvailable = false;
    this._init();
  }

  _init() {
    const preset = QUALITY_PRESETS[this.qualityKey];
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: preset.antialias,
        powerPreference: "high-performance",
        alpha: false,
      });
      this.webglAvailable = true;
    } catch {
      this.webglAvailable = false;
      this.renderer = null;
      return;
    }

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = preset.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.resize(window.innerWidth, window.innerHeight);
  }

  setQuality(qualityKey) {
    if (!QUALITY_PRESETS[qualityKey]) return;
    this.qualityKey = qualityKey;
    if (!this.renderer) return;
    const preset = QUALITY_PRESETS[qualityKey];
    this.renderer.shadowMap.enabled = preset.shadows;
    this.resize(window.innerWidth, window.innerHeight);
  }

  resize(width, height) {
    if (!this.renderer) return;
    const preset = QUALITY_PRESETS[this.qualityKey];
    const dpr = Math.min(window.devicePixelRatio || 1, preset.maxDpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
  }

  render(scene, camera) {
    if (!this.renderer || !scene || !camera) return;
    this.renderer.render(scene, camera);
  }

  dispose() {
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
  }
}

