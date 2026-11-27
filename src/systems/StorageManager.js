import { CHARACTER_CATALOG, isValidCharacterId } from "../characters/CharacterCatalog.js";
import { GAME_SPEED_MODES } from "../core/GameConfig.js";

const STORAGE_KEY_V1 = "skyhopper_v1";
const STORAGE_KEY_V2 = "skyhopper_v2";
const CURRENT_SCHEMA_VERSION = 2;

const GAME_SPEED_MODES_KEYS = Object.keys(GAME_SPEED_MODES);

// Special collectible balance keys added in Version 1.1
const COLLECTIBLE_BALANCE_KEYS = ["starCrystals", "soulOrbs", "ancientRelics"];

export function createDefaultData() {
  return {
    version: CURRENT_SCHEMA_VERSION,
    best: 0,
    coins: 0,
    totalGames: 0,
    totalCoins: 0,
    maxCombo: 0,
    skin: "chick",
    owned: ["chick"],
    settings: {
      sfx: true,
      music: true,
      vibe: true,
      dark: true,
      quality: "high",
      reducedEffects: false,
      difficulty: "high",
    },
    daily: { last: 0, streak: 0 },
    spin: { last: 0 },
    achievements: {},
    starCrystals: 0,
    soulOrbs: 0,
    ancientRelics: 0,
  };
}

function sanitizeNumber(val, fallback = 0, min = 0) {
  return typeof val === "number" && Number.isFinite(val) && val >= min ? val : fallback;
}

/**
 * Versioned storage manager with automatic migration from skyhopper_v1.
 */
export class StorageManager {
  constructor() {
    this.data = createDefaultData();
  }

  load() {
    try {
      const rawV2 = localStorage.getItem(STORAGE_KEY_V2);
      const rawV1 = localStorage.getItem(STORAGE_KEY_V1);
      let parsed = null;

      if (rawV2) {
        parsed = JSON.parse(rawV2);
      } else if (rawV1) {
        // Migrate v1 save without losing any progress
        parsed = JSON.parse(rawV1);
      }

      if (parsed && typeof parsed === "object") {
        this.data = this._migrateAndValidate(parsed);
        // Persist migrated v2 format immediately if coming from v1
        if (!rawV2 && rawV1) {
          this.save();
        }
      } else {
        this.data = createDefaultData();
      }
    } catch {
      this.data = createDefaultData();
    }
    return this.data;
  }

  _migrateAndValidate(parsed) {
    const defaults = createDefaultData();
    const defaultOwned = CHARACTER_CATALOG.filter((c) => c.unlockedByDefault).map((c) => c.id);

    const ownedRaw = Array.isArray(parsed.owned) ? parsed.owned : defaults.owned;
    const validOwnedSet = new Set(defaultOwned);
    for (const id of ownedRaw) {
      if (typeof id === "string" && isValidCharacterId(id)) {
        validOwnedSet.add(id);
      }
    }

    let selectedSkin = typeof parsed.skin === "string" && isValidCharacterId(parsed.skin)
      ? parsed.skin
      : defaults.skin;
    if (!validOwnedSet.has(selectedSkin)) {
      selectedSkin = defaults.skin;
    }

    const s = parsed.settings && typeof parsed.settings === "object" ? parsed.settings : {};
    const validQualities = ["low", "medium", "high", "ultra"];

    return {
      version: CURRENT_SCHEMA_VERSION,
      best: sanitizeNumber(parsed.best, 0, 0),
      coins: Math.floor(sanitizeNumber(parsed.coins, 0, 0)),
      totalGames: Math.floor(sanitizeNumber(parsed.totalGames, 0, 0)),
      totalCoins: Math.floor(sanitizeNumber(parsed.totalCoins, 0, 0)),
      maxCombo: Math.floor(sanitizeNumber(parsed.maxCombo, 0, 0)),
      skin: selectedSkin,
      owned: Array.from(validOwnedSet),
    settings: {
      sfx: typeof s.sfx === "boolean" ? s.sfx : defaults.settings.sfx,
      music: typeof s.music === "boolean" ? s.music : defaults.settings.music,
      vibe: typeof s.vibe === "boolean" ? s.vibe : defaults.settings.vibe,
      dark: typeof s.dark === "boolean" ? s.dark : defaults.settings.dark,
      quality: validQualities.includes(s.quality) ? s.quality : defaults.settings.quality,
      reducedEffects: typeof s.reducedEffects === "boolean" ? s.reducedEffects : defaults.settings.reducedEffects,
      difficulty: typeof s.difficulty === "string" && GAME_SPEED_MODES_KEYS.includes(s.difficulty)
        ? s.difficulty
        : defaults.settings.difficulty,
    },
      daily: {
        last: sanitizeNumber(parsed.daily?.last, 0, 0),
        streak: Math.floor(sanitizeNumber(parsed.daily?.streak, 0, 0)),
      },
      spin: {
        last: sanitizeNumber(parsed.spin?.last, 0, 0),
      },
      achievements: parsed.achievements && typeof parsed.achievements === "object"
        ? { ...parsed.achievements }
        : {},
      starCrystals: sanitizeNumber(parsed.starCrystals, 0, 0),
      soulOrbs: sanitizeNumber(parsed.soulOrbs, 0, 0),
      ancientRelics: sanitizeNumber(parsed.ancientRelics, 0, 0),
    };
  }

  save() {
    try {
      const payload = JSON.stringify(this.data);
      localStorage.setItem(STORAGE_KEY_V2, payload);
      // Keep v1 key in sync for basic fields in case user downgrades
      localStorage.setItem(STORAGE_KEY_V1, payload);
    } catch {
      // Storage full or disabled
    }
  }

  reset() {
    try {
      localStorage.removeItem(STORAGE_KEY_V2);
      localStorage.removeItem(STORAGE_KEY_V1);
    } catch {
      // Ignore
    }
    this.data = createDefaultData();
    this.save();
  }
}

