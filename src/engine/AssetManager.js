import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
// Helper to resolve asset URLs with Vite base path
const resolveAssetUrl = (url) => {
  // If URL is absolute (starts with http or /) return as‑is
  if (/^(?:[a-z]+:)?\/\//i.test(url) || url.startsWith('/')) return url;
  // Otherwise prepend Vite's base URL (import.meta.env.BASE_URL) which always ends with a slash
  const base = import.meta.env.BASE_URL || '';
  return `${base}${url}`;
};
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { getCharacterById } from "../characters/CharacterCatalog.js";

/**
 * Lazy-loads and caches GLB character models, deduplicates concurrent requests,
 * and clones rigged hierarchies via SkeletonUtils so gameplay & shop share GPU buffers.
 */
export class AssetManager {
  constructor() {
    this.loader = new GLTFLoader();
    this.cache = new Map();
    this.inFlight = new Map();
  }

  async loadGLTF(url) {
    const resolvedUrl = resolveAssetUrl(url);
    if (this.cache.has(resolvedUrl)) {
      return this.cache.get(resolvedUrl);
    }
    if (this.inFlight.has(resolvedUrl)) {
      return this.inFlight.get(resolvedUrl);
    }

    // Timeout after 10 seconds to avoid hanging loads
    const timeoutMs = 10000;
    const timeout = new Promise((_, reject) => {
      setTimeout(() => reject(new Error(`GLTF load timeout for ${resolvedUrl}`)), timeoutMs);
    });

    const load = new Promise((resolve, reject) => {
      this.loader.load(
        resolvedUrl,
        (gltf) => {
          gltf.scene.traverse((obj) => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
            }
          });
          this.cache.set(resolvedUrl, gltf);
          this.inFlight.delete(resolvedUrl);
          resolve(gltf);
        },
        undefined,
        (err) => {
          this.inFlight.delete(resolvedUrl);
          reject(err);
        }
      );
    });

    const promise = Promise.race([load, timeout]);
    this.inFlight.set(resolvedUrl, promise);
    return promise;
  }

  async loadCharacterInstance(characterId) {
    const meta = getCharacterById(characterId);
    let gltf = null;
    let usedMeta = meta;

    try {
      gltf = await this.loadGLTF(meta.model);
    } catch (err) {
      console.warn(`Failed to load model for "${meta.id}" (${meta.model}), falling back to chick:`, err);
      if (meta.id !== "chick") {
        usedMeta = getCharacterById("chick");
        gltf = await this.loadGLTF(usedMeta.model);
      } else {
        throw err;
      }
    }

    const clonedScene = SkeletonUtils.clone(gltf.scene);
    clonedScene.scale.setScalar(usedMeta.scale || 1);
    clonedScene.position.y = usedMeta.yOffset || 0;

    return {
      scene: clonedScene,
      animations: gltf.animations || [],
      meta: usedMeta,
      requestedId: characterId,
      usedFallback: usedMeta.id !== meta.id,
    };
  }

  preloadCharacter(characterId) {
    const meta = getCharacterById(characterId);
    return this.loadGLTF(meta.model).catch(() => null);
  }

  disposeObject(root) {
    if (!root) return;
    root.traverse((obj) => {
      if (obj.isMesh) {
        // Geometries and materials may be shared from cached GLTF; only dispose cloned unique materials if any
        if (obj.userData?.uniqueMaterial && obj.material) {
          obj.material.dispose();
        }
      }
    });
  }

  clearCache() {
    for (const gltf of this.cache.values()) {
      gltf.scene.traverse((obj) => {
        if (obj.isMesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material?.dispose();
          }
        }
      });
    }
    this.cache.clear();
  }
}

