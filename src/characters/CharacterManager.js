import * as THREE from "three";
import { CHARACTER_CATALOG, getCharacterById, isValidCharacterId } from "./CharacterCatalog.js";

/**
 * Manages character ownership, purchasing, equipping, and live 3D model swapping.
 */
export class CharacterManager {
  constructor(storage, characterLoader) {
    this.storage = storage;
    this.loader = characterLoader;
    this.activeGroup = new THREE.Group();
    this.current = null;
    this._equipToken = 0;
    this._listeners = new Set();
  }

  onChange(cb) {
    this._listeners.add(cb);
    return () => this._listeners.delete(cb);
  }

  _emitChange() {
    for (const cb of this._listeners) {
      try {
        cb(this.getEquippedId());
      } catch {
        // ignore listener errors
      }
    }
  }

  getEquippedId() {
    const id = this.storage.data.skin;
    if (isValidCharacterId(id) && this.isOwned(id)) {
      return id;
    }
    return "chick";
  }

  isOwned(id) {
    return this.storage.data.owned.includes(id);
  }

  getCatalogWithState(category = "All") {
    const equippedId = this.getEquippedId();
    return CHARACTER_CATALOG
      .filter((c) => category === "All" || c.category === category)
      .map((c) => ({
        ...c,
        owned: this.isOwned(c.id),
        equipped: c.id === equippedId,
      }));
  }

  buyCharacter(id) {
    if (!isValidCharacterId(id)) {
      return { ok: false, reason: "Invalid character" };
    }
    const meta = getCharacterById(id);
    if (this.isOwned(id)) {
      return { ok: false, reason: "Already owned" };
    }
    if (this.storage.data.coins < meta.price) {
      return { ok: false, reason: "Not enough coins" };
    }
    this.storage.data.coins -= meta.price;
    this.storage.data.owned.push(id);
    this.storage.data.skin = id;
    this.storage.save();
    this._emitChange();
    return { ok: true, meta };
  }

  equipCharacter(id) {
    if (!isValidCharacterId(id) || !this.isOwned(id)) {
      return { ok: false, reason: "Character not owned" };
    }
    this.storage.data.skin = id;
    this.storage.save();
    this._emitChange();
    return { ok: true, meta: getCharacterById(id) };
  }

  async preloadRemainingCharacters() {
    const equipped = this.getEquippedId();
    const ids = CHARACTER_CATALOG.map((c) => c.id).filter((id) => id !== equipped);
    // Fire‑and‑forget loading; ignore errors to avoid blocking startup
    ids.forEach((id) => {
      this.loader.load(id).catch((err) => {
        console.warn(`Background load failed for character ${id}:`, err);
      });
    });
  }

  async loadEquippedIntoPlayer() {
    const id = this.getEquippedId();
    const token = ++this._equipToken;
    const loaded = await this.loader.load(id);

    // Ignore stale async loads if another equip happened while loading
    if (token !== this._equipToken) {
      loaded.animController.dispose();
      return null;
    }

    if (this.current) {
      this.activeGroup.remove(this.current.scene);
      this.current.animController.dispose();
    }

    this.current = loaded;
    // Face +X (direction of travel in side-scrolling 2.5D/3D)
    this.current.scene.rotation.y = Math.PI * 0.5;
    this.activeGroup.add(this.current.scene);
    return this.current;
  }

  updateAnimation(dt) {
    if (this.current?.animController) {
      this.current.animController.update(dt);
    }
  }

  setAnimationState(state, opts) {
    if (this.current?.animController) {
      this.current.animController.setState(state, opts);
    }
  }
}

