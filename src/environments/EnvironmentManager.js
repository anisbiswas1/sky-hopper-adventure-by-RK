import * as THREE from "three";
import { ENVIRONMENT_THEMES, getThemeForDistance } from "./EnvironmentCatalog.js";

/**
 * Manages the 3D ground track, scrolling stripes, mountains, clouds,
 * space starfield, and smooth environment theme transitions.
 */
export class EnvironmentManager {
  constructor(sceneManager, lightingManager) {
    this.sceneManager = sceneManager;
    this.lighting = lightingManager;
    this.scene = sceneManager.scene;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.currentTheme = ENVIRONMENT_THEMES[0];
    this.clouds = [];
    this.mountains = [];
    this.stripes = [];
    this.starsGroup = new THREE.Group();
    this.starsGroup.visible = false;
    this.scene.add(this.starsGroup);

    this._buildGround();
    this._buildScenery();
    this._buildStars();
    this.applyThemeImmediate(this.currentTheme);
  }

  _buildGround() {
    const groundGeo = new THREE.BoxGeometry(110, 4, 14);
    this.groundMat = new THREE.MeshStandardMaterial({
      color: this.currentTheme.ground,
      roughness: 0.8,
      metalness: 0.05,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, this.groundMat);
    this.groundMesh.position.set(10, -2.0, 0);
    this.groundMesh.receiveShadow = true;
    this.group.add(this.groundMesh);

    const rimGeo = new THREE.BoxGeometry(110, 0.22, 4.6);
    this.rimMat = new THREE.MeshStandardMaterial({
      color: this.currentTheme.groundAccent,
      roughness: 0.55,
      metalness: 0.1,
    });
    this.rimMesh = new THREE.Mesh(rimGeo, this.rimMat);
    this.rimMesh.position.set(10, -0.02, 0);
    this.rimMesh.receiveShadow = true;
    this.group.add(this.rimMesh);

    // Scrolling track markers for speed perception
    const stripeGeo = new THREE.BoxGeometry(1.4, 0.06, 0.5);
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.28,
      roughness: 0.7,
    });
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(stripeGeo, stripeMat);
      m.position.set(-20 + i * 3.8, 0.04, 1.5);
      this.group.add(m);
      this.stripes.push(m);
    }
  }

  _buildScenery() {
    // Low-poly stylized 3D mountains in background
    this.mountainMat = new THREE.MeshStandardMaterial({
      color: this.currentTheme.mountain,
      roughness: 0.9,
      flatShading: true,
    });

    for (let i = 0; i < 10; i++) {
      const h = 4 + (i % 3) * 2.4;
      const r = 3.2 + (i % 2) * 1.6;
      const geo = new THREE.ConeGeometry(r, h, 5);
      const m = new THREE.Mesh(geo, this.mountainMat);
      m.position.set(-24 + i * 7.5, h * 0.45 - 0.5, -12 - (i % 2) * 4);
      this.group.add(m);
      this.mountains.push({ mesh: m, speedFactor: 0.25 });
    }

    // Fluffy 3D cloud clusters
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      transparent: true,
      opacity: 0.88,
    });
    const puffGeo = new THREE.SphereGeometry(0.9, 10, 8);
    for (let i = 0; i < 7; i++) {
      const c = new THREE.Group();
      for (let j = 0; j < 3; j++) {
        const puff = new THREE.Mesh(puffGeo, cloudMat);
        puff.position.set((j - 1) * 0.95, j === 1 ? 0.35 : 0, 0);
        puff.scale.setScalar(j === 1 ? 1.15 : 0.85);
        c.add(puff);
      }
      c.position.set(-22 + i * 8.5, 6.2 + (i % 3) * 1.4, -8 - (i % 2) * 3);
      this.group.add(c);
      this.clouds.push({ group: c, speed: 0.8 + (i % 3) * 0.4 });
    }
  }

  _buildStars() {
    const starGeo = new THREE.OctahedronGeometry(0.14, 0);
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (let i = 0; i < 70; i++) {
      const s = new THREE.Mesh(starGeo, starMat);
      s.position.set(
        (Math.random() - 0.5) * 56,
        0.5 + Math.random() * 14,
        -4 - Math.random() * 18
      );
      s.scale.setScalar(0.5 + Math.random() * 1.1);
      this.starsGroup.add(s);
    }
  }

  applyThemeImmediate(theme) {
    this.currentTheme = theme;
    this.sceneManager.setThemeColors(theme.sky, theme.fog);
    this.lighting.applyTheme(theme.hemiSky, theme.hemiGround, theme.dirColor);
    this.groundMat.color.set(theme.ground);
    this.rimMat.color.set(theme.groundAccent);
    this.mountainMat.color.set(theme.mountain);
  }

  update(dt, worldSpeed, distance, isRocketMode) {
    const targetTheme = isRocketMode
      ? ENVIRONMENT_THEMES[ENVIRONMENT_THEMES.length - 1]
      : getThemeForDistance(distance);

    if (targetTheme.id !== this.currentTheme.id) {
      this.currentTheme = targetTheme;
      this.lighting.applyTheme(
        targetTheme.hemiSky,
        targetTheme.hemiGround,
        targetTheme.dirColor
      );
    }

    const lerpAlpha = Math.min(1, dt * 2.5);
    this.sceneManager.lerpThemeColors(targetTheme.sky, targetTheme.fog, lerpAlpha);
    this.groundMat.color.lerp(new THREE.Color(targetTheme.ground), lerpAlpha);
    this.rimMat.color.lerp(new THREE.Color(targetTheme.groundAccent), lerpAlpha);
    this.mountainMat.color.lerp(new THREE.Color(targetTheme.mountain), lerpAlpha);

    // Scroll ground stripes
    for (const s of this.stripes) {
      s.position.x -= worldSpeed * dt;
      if (s.position.x < -22) s.position.x += 18 * 3.8;
    }

    // Parallax mountains
    for (const m of this.mountains) {
      m.mesh.position.x -= worldSpeed * m.speedFactor * dt;
      if (m.mesh.position.x < -30) m.mesh.position.x += 75;
    }

    // Clouds
    for (const c of this.clouds) {
      c.group.position.x -= (c.speed + worldSpeed * 0.08) * dt;
      if (c.group.position.x < -28) {
        c.group.position.x = 32;
      }
    }

    // Space dimension starfield
    this.starsGroup.visible = isRocketMode || targetTheme.id === "space-dimension";
    if (this.starsGroup.visible) {
      for (const s of this.starsGroup.children) {
        s.position.x -= (worldSpeed * 0.55 + 2) * dt;
        if (s.position.x < -28) s.position.x = 28;
      }
    }
  }
}

