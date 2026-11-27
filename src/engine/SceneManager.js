import * as THREE from "three";

export class SceneManager {
  constructor() {
    this.scene = new THREE.Scene();
    this.bgColor = new THREE.Color("#2a3f8f");
    this.fogColor = new THREE.Color("#2a3f8f");
    this.scene.background = this.bgColor;
    this.scene.fog = new THREE.FogExp2(this.fogColor, 0.012);
  }

  setThemeColors(skyHex, fogHex, fogDensity = 0.012) {
    this.bgColor.set(skyHex);
    this.fogColor.set(fogHex || skyHex);
    this.scene.background = this.bgColor;
    if (this.scene.fog) {
      this.scene.fog.color.copy(this.fogColor);
      this.scene.fog.density = fogDensity;
    }
  }

  lerpThemeColors(targetSkyHex, targetFogHex, alpha) {
    this.bgColor.lerp(new THREE.Color(targetSkyHex), alpha);
    this.fogColor.lerp(new THREE.Color(targetFogHex || targetSkyHex), alpha);
    if (this.scene.fog) {
      this.scene.fog.color.copy(this.fogColor);
    }
  }
}

