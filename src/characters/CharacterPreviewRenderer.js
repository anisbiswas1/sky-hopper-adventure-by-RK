import * as THREE from "three";
import { ANIM_STATES } from "./CharacterAnimationController.js";

/**
 * Renders live animated 3D character previews (Main Menu & Shop Showcase)
 * AND generates consistent 512x512 studio thumbnails from real GLB models
 * using a single shared offscreen WebGLRenderer to avoid WebGL context limits.
 */
export class CharacterPreviewRenderer {
  constructor(canvas, characterLoader) {
    this.canvas = canvas;
    this.characterLoader = characterLoader;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 40);
    this.camera.position.set(0, 1.15, 3.25);
    this.camera.lookAt(0, 0.72, 0);

    this.renderer = null;
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.15;
    } catch {
      this.renderer = null;
    }

    this._setupStudio();
    this.current = null;
    this._loadToken = 0;
    this.rotationY = 0.4;
    this.active = false;
    this._raf = 0;
    this._last = performance.now();
    this._dragging = false;
    this._lastX = 0;
    this._bindDrag();
  }

  _setupStudio() {
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.3);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff7ed, 2.0);
    key.position.set(3, 5, 4);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x60a5fa, 1.1);
    rim.position.set(-3, 3, -3);
    this.scene.add(rim);

    // Subtle glowing pedestal disc
    const discGeo = new THREE.CylinderGeometry(0.85, 0.95, 0.1, 32);
    const discMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.35,
      metalness: 0.6,
    });
    this.pedestal = new THREE.Mesh(discGeo, discMat);
    this.pedestal.position.y = -0.05;
    this.scene.add(this.pedestal);

    const ringGeo = new THREE.RingGeometry(0.82, 0.88, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x4f8cff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.8,
    });
    this.ring = new THREE.Mesh(ringGeo, ringMat);
    this.ring.rotation.x = -Math.PI * 0.5;
    this.ring.position.y = 0.01;
    this.scene.add(this.ring);
  }

  _bindDrag() {
    this.canvas.addEventListener("pointerdown", (e) => {
      this._dragging = true;
      this._lastX = e.clientX;
    });
    window.addEventListener("pointermove", (e) => {
      if (!this._dragging) return;
      const dx = e.clientX - this._lastX;
      this._lastX = e.clientX;
      this.rotationY += dx * 0.012;
    });
    window.addEventListener("pointerup", () => {
      this._dragging = false;
    });
  }

  resize() {
    if (!this.renderer || !this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(120, Math.floor(rect.width));
    const h = Math.max(120, Math.floor(rect.height));
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  async setCharacter(characterId) {
    const token = ++this._loadToken;
    try {
      const loaded = await this.characterLoader.load(characterId);
      if (token !== this._loadToken) {
        loaded.animController.dispose();
        return;
      }
      if (this.current) {
        this.scene.remove(this.current.scene);
        this.current.animController.dispose();
      }
      this.current = loaded;
      this.current.animController.setState(ANIM_STATES.IDLE, { fadeDuration: 0 });
      this.ring.material.color.set(loaded.meta.accentColor || "#4f8cff");
      this.scene.add(this.current.scene);
    } catch (err) {
      console.warn("Preview load failed:", err);
    }
  }

  start() {
    if (this.active || !this.renderer) return;
    this.active = true;
    this.resize();
    this._last = performance.now();
    const tick = (t) => {
      if (!this.active) return;
      const dt = Math.min(0.05, (t - this._last) / 1000);
      this._last = t;
      if (!this._dragging) {
        this.rotationY += dt * 0.75;
      }
      if (this.current) {
        this.current.scene.rotation.y = this.rotationY;
        this.current.animController.update(dt);
      }
      this.renderer.render(this.scene, this.camera);
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  stop() {
    this.active = false;
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = 0;
    }
  }

  dispose() {
    this.stop();
    if (this.current) {
      this.scene.remove(this.current.scene);
      this.current.animController.dispose();
      this.current = null;
    }
    this.renderer?.dispose();
  }
}

/**
 * Generates and caches 512x512 studio snapshots from real GLB models
 * using a single shared offscreen WebGLRenderer.
 */
export class ThumbnailGenerator {
  constructor(characterLoader) {
    this.characterLoader = characterLoader;
    this.cache = new Map();
    this._renderer = null;
    this._scene = null;
    this._camera = null;
  }

  _ensureRenderer() {
    if (this._renderer) return true;
    try {
      this._renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
      });
      this._renderer.setSize(512, 512);
      this._renderer.outputColorSpace = THREE.SRGBColorSpace;
      this._renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this._renderer.toneMappingExposure = 1.15;

      this._scene = new THREE.Scene();
      const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.35);
      this._scene.add(hemi);
      const key = new THREE.DirectionalLight(0xffffff, 2.0);
      key.position.set(2.5, 4.5, 4);
      this._scene.add(key);

      this._camera = new THREE.PerspectiveCamera(35, 1, 0.1, 30);
      this._camera.position.set(0.6, 1.1, 3.0);
      this._camera.lookAt(0, 0.72, 0);
      return true;
    } catch {
      return false;
    }
  }

  async getThumbnailUrl(characterId) {
    if (this.cache.has(characterId)) return this.cache.get(characterId);
    if (!this._ensureRenderer()) return null;

    try {
      const loaded = await this.characterLoader.load(characterId);
      loaded.scene.rotation.y = 0.35;
      loaded.animController.update(0.02);
      this._scene.add(loaded.scene);
      this._renderer.render(this._scene, this._camera);
      const dataUrl = this._renderer.domElement.toDataURL("image/webp", 0.9);
      this._scene.remove(loaded.scene);
      loaded.animController.dispose();
      this.cache.set(characterId, dataUrl);
      return dataUrl;
    } catch {
      return null;
    }
  }

  dispose() {
    this._renderer?.dispose();
    this._renderer = null;
  }
}

