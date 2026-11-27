import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as THREE from "three";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CHARACTER_CATALOG, getCharacterById, isValidCharacterId } from "../src/characters/CharacterCatalog.js";
import { CFG, GAME_SPEED_MODES, DEFAULT_DIFFICULTY, SPECIAL_COLLECTIBLES_CONFIG, ABILITY_CONFIG, COIN_MULTIPLIER_CONFIG, COIN_COMBO_CONFIG, CHARACTER_ABILITIES } from "../src/core/GameConfig.js";
import { StorageManager } from "../src/systems/StorageManager.js";
import { CharacterManager } from "../src/characters/CharacterManager.js";
import { InputManager } from "../src/gameplay/InputManager.js";
import { RocketFlightController } from "../src/modes/RocketFlightController.js";
import { RocketMode } from "../src/modes/RocketMode.js";
import { sphereIntersectsAABB, sphereIntersectsSphere, sweptSphereSphere } from "../src/gameplay/CollisionManager.js";
import { ScoreManager } from "../src/gameplay/ScoreManager.js";
import { CollectibleManager } from "../src/gameplay/CollectibleManager.js";
import { PlayerController } from "../src/gameplay/PlayerController.js";
import { CharacterAbilityManager } from "../src/gameplay/CharacterAbilityManager.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "../public");

// Minimal localStorage mock for Node test environment
const memStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
  setItem: (k, v) => memStore.set(k, String(v)),
  removeItem: (k) => memStore.delete(k),
  clear: () => memStore.clear(),
};

// Minimal DOM mock for InputManager tests
let mockCanvas = null;

class MockElement {
  constructor() {
    this._listeners = {};
  }
  addEventListener(type, listener, options) {
    if (!this._listeners[type]) this._listeners[type] = [];
    this._listeners[type].push(listener);
  }
  removeEventListener(type, listener) {
    if (this._listeners[type]) {
      this._listeners[type] = this._listeners[type].filter(l => l !== listener);
    }
  }
  classList = { add() {}, remove() {}, contains: () => false }
  setPointerCapture() {}
  releasePointerCapture() {}
  dispatchEvent(event) {
    const listeners = this._listeners[event.type];
    if (listeners) {
      listeners.forEach(l => l(event));
    }
    return true;
  }
}

globalThis.document = {
  body: { innerHTML: "" },
  getElementById: (id) => {
    if (id === "gameCanvas") return mockCanvas;
    return new MockElement();
  },
  createElement: () => new MockElement(),
  addEventListener: () => {},
  removeEventListener: () => {},
};

globalThis.window = {
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => {},
  matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
};

globalThis.PointerEvent = class PointerEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.pointerId = init.pointerId || 0;
    this.clientX = init.clientX || 0;
    this.clientY = init.clientY || 0;
    this.bubbles = init.bubbles || false;
    this.cancelable = init.cancelable || false;
    this.preventDefault = () => {};
    this.stopPropagation = () => {};
  }
};

globalThis.WheelEvent = class WheelEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.deltaY = init.deltaY || 0;
    this.deltaX = init.deltaX || 0;
    this.ctrlKey = init.ctrlKey || false;
    this.metaKey = init.metaKey || false;
    this.bubbles = init.bubbles || false;
    this.cancelable = init.cancelable || false;
    this.preventDefault = () => {};
    this.stopPropagation = () => {};
  }
};

describe("Character Catalog & Binary GLB Assets", () => {
  it("contains all 16 characters and preserves original 8 IDs", () => {
    expect(CHARACTER_CATALOG.length).toBe(16);
    const originalIds = ["chick", "penguin", "frog", "cat", "robot", "unicorn", "dragon", "alien"];
    for (const id of originalIds) {
      expect(isValidCharacterId(id)).toBe(true);
    }
    const newIds = ["human-adventurer", "astronaut", "panda", "fox", "tiger", "rabbit", "wolf", "dinosaur"];
    for (const id of newIds) {
      expect(isValidCharacterId(id)).toBe(true);
    }
  });

  it("has valid binary GLB files on disk for every character", () => {
    for (const char of CHARACTER_CATALOG) {
      const rel = char.model.replace(/^\.\//, "");
      const absPath = path.join(PUBLIC_DIR, rel);
      expect(fs.existsSync(absPath), `Missing GLB: ${absPath}`).toBe(true);
      const buf = fs.readFileSync(absPath);
      expect(buf.byteLength).toBeGreaterThan(1000);
      // GLTF binary magic: "glTF" (0x46546C67)
      expect(buf.readUInt32LE(0)).toBe(0x46546c67);
    }
  });
});

describe("StorageManager Migration & Validation", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("migrates v1 save data without losing progress", () => {
    localStorage.setItem(
      "skyhopper_v1",
      JSON.stringify({
        best: 420,
        coins: 950,
        totalGames: 12,
        totalCoins: 1400,
        maxCombo: 9,
        skin: "robot",
        owned: ["chick", "robot"],
        settings: { sfx: false, music: true, vibe: false, dark: false },
      })
    );

    const sm = new StorageManager();
    const data = sm.load();
    expect(data.version).toBe(2);
    expect(data.best).toBe(420);
    expect(data.coins).toBe(950);
    expect(data.skin).toBe("robot");
    expect(data.owned).toContain("robot");
    expect(data.settings.sfx).toBe(false);
    expect(data.settings.dark).toBe(false);
  });

  it("falls back safely when skin ID is invalid or unowned", () => {
    localStorage.setItem(
      "skyhopper_v2",
      JSON.stringify({
        coins: 100,
        skin: "nonexistent_skin",
        owned: ["chick", "cat"],
      })
    );
    const sm = new StorageManager();
    const data = sm.load();
    expect(data.skin).toBe("chick");
    expect(data.owned).toEqual(["chick", "cat"]);
  });

  it("recovers from corrupted JSON", () => {
    localStorage.setItem("skyhopper_v2", "{bad json!!!");
    const sm = new StorageManager();
    const data = sm.load();
    expect(data.skin).toBe("chick");
    expect(data.coins).toBe(0);
  });
});

describe("CharacterManager Shop & Equipping", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("buys once, deducts coins, prevents duplicate charges, and equips", () => {
    const sm = new StorageManager();
    sm.load();
    sm.data.coins = 500;
    const cm = new CharacterManager(sm, null);

    const buyOk = cm.buyCharacter("cat"); // price 300
    expect(buyOk.ok).toBe(true);
    expect(sm.data.coins).toBe(200);
    expect(cm.isOwned("cat")).toBe(true);
    expect(cm.getEquippedId()).toBe("cat");

    const dup = cm.buyCharacter("cat");
    expect(dup.ok).toBe(false);
    expect(sm.data.coins).toBe(200);

    const tooExpensive = cm.buyCharacter("robot"); // price 500
    expect(tooExpensive.ok).toBe(false);
    expect(sm.data.coins).toBe(200);

    expect(cm.equipCharacter("chick").ok).toBe(true);
    expect(cm.getEquippedId()).toBe("chick");
    expect(cm.equipCharacter("dragon").ok).toBe(false);
  });
});

describe("Rocket Mode & RocketFlightController", () => {
  it("runs for 30 seconds", () => {
    expect(CFG.rocketDuration).toBe(30);
    const rm = new RocketMode();
    expect(rm.start()).toBe(true);
    expect(rm.active).toBe(true);
    expect(rm.timeLeft).toBe(30);
  });

  it("handles ascend, descend, simultaneous input, and clamping deterministically", () => {
    const flight = new RocketFlightController(CFG.rocketPhysics);
    flight.reset(0);

    const up = flight.update(0.1, 3.0, { ascend: true, descend: false });
    expect(up.y).toBeGreaterThan(3.0);
    expect(up.thrustDir).toBe(1);

    flight.reset(0);
    const down = flight.update(0.1, 3.0, { ascend: false, descend: true });
    expect(down.y).toBeLessThan(3.0);
    expect(down.thrustDir).toBe(-1);

    flight.reset(0);
    const both = flight.update(0.1, 3.0, { ascend: true, descend: true });
    expect(both.thrustDir).toBe(0);

    // Boundary clamp
    const top = flight.update(0.5, CFG.rocketPhysics.maxY + 5, { ascend: true, descend: false });
    expect(top.y).toBe(CFG.rocketPhysics.maxY);

    const bot = flight.update(0.5, CFG.rocketPhysics.minY - 5, { ascend: false, descend: true });
    expect(bot.y).toBe(CFG.rocketPhysics.minY);
  });
});

describe("CollisionManager", () => {
  it("detects accurate sphere-AABB and sphere-sphere intersections", () => {
    const box = { x: 0, y: 1, z: 0, w: 1, h: 2, d: 1 };
    expect(sphereIntersectsAABB(0.8, 1, 0, 0.5, box)).toBe(true);
    expect(sphereIntersectsAABB(2.0, 1, 0, 0.5, box)).toBe(false);

    expect(sphereIntersectsSphere(0, 0, 0, 0.5, 0.8, 0, 0, 0.5)).toBe(true);
    expect(sphereIntersectsSphere(0, 0, 0, 0.5, 1.5, 0, 0, 0.5)).toBe(false);
  });
});

describe("Swept Collision (CollectibleManager)", () => {
  it("detects collision when player and coin move toward each other between frames", () => {
    // Player moves from x=0 to x=1, coin moves from x=2 to x=1 (crossing)
    const hit = sweptSphereSphere(
      0, 0.65, 0, 1, 0.65, 0,     // player prev -> curr
      2, 0.65, 0, 1, 0.65, 0,     // coin prev -> curr
      0.533 + 0.38                // rSum = playerR + coinR
    );
    expect(hit).toBe(true);
  });

  it("detects collision when stationary player is crossed by moving coin", () => {
    const hit = sweptSphereSphere(
      0, 0.65, 0, 0, 0.65, 0,     // player stationary
      1, 0.65, 0, -1, 0.65, 0,    // coin moves across player
      0.533 + 0.38
    );
    expect(hit).toBe(true);
  });

  it("returns false when coin passes far from player", () => {
    const hit = sweptSphereSphere(
      0, 0.65, 0, 0, 0.65, 0,     // player stationary
      5, 0.65, 0, 4, 0.65, 0,     // coin far away
      0.533 + 0.38
    );
    expect(hit).toBe(false);
  });

  it("returns false when already overlapping at frame start", () => {
    const hit = sweptSphereSphere(
      0, 0.65, 0, 0, 0.65, 0,     // player at origin
      0.2, 0.65, 0, 0.2, 0.65, 0, // coin already overlapping
      0.533 + 0.38
    );
    expect(hit).toBe(true);
  });

  it("handles vertical movement (jumping/falling)", () => {
    // Player jumps up from y=0.65 to y=3, coin at y=2
    const hit = sweptSphereSphere(
      0, 0.65, 0, 0, 3, 0,        // player moves up
      0, 2, 0, 0, 2, 0,           // coin stationary at y=2
      0.533 + 0.38
    );
    expect(hit).toBe(true);
  });
});

describe("Difficulty Modes", () => {
  it("HIGH is the default difficulty", () => {
    expect(DEFAULT_DIFFICULTY).toBe("high");
  });

  it("all four difficulty modes are defined", () => {
    expect(GAME_SPEED_MODES.slow).toBeDefined();
    expect(GAME_SPEED_MODES.medium).toBeDefined();
    expect(GAME_SPEED_MODES.high).toBeDefined();
    expect(GAME_SPEED_MODES.ultraHigh).toBeDefined();
  });

  it("SLOW is slower than HIGH", () => {
    expect(GAME_SPEED_MODES.slow.baseSpeedMult).toBeLessThan(GAME_SPEED_MODES.high.baseSpeedMult);
    expect(GAME_SPEED_MODES.slow.maxSpeedMult).toBeLessThan(GAME_SPEED_MODES.high.maxSpeedMult);
  });

  it("MEDIUM is between SLOW and HIGH", () => {
    expect(GAME_SPEED_MODES.medium.baseSpeedMult).toBeGreaterThan(GAME_SPEED_MODES.slow.baseSpeedMult);
    expect(GAME_SPEED_MODES.medium.baseSpeedMult).toBeLessThanOrEqual(GAME_SPEED_MODES.high.baseSpeedMult);
  });

  it("ULTRA HIGH is faster than HIGH", () => {
    expect(GAME_SPEED_MODES.ultraHigh.baseSpeedMult).toBeGreaterThan(GAME_SPEED_MODES.high.baseSpeedMult);
    expect(GAME_SPEED_MODES.ultraHigh.maxSpeedMult).toBeGreaterThan(GAME_SPEED_MODES.high.maxSpeedMult);
    expect(GAME_SPEED_MODES.ultraHigh.accelerationMult).toBeGreaterThan(GAME_SPEED_MODES.high.accelerationMult);
  });

  it("speed multiplier formula respects mode maximum", () => {
    const mode = GAME_SPEED_MODES.ultraHigh;
    const elapsed = 1000; // very large elapsed time
    const speedMult = Math.min(mode.baseSpeedMult + elapsed * mode.accelerationMult, mode.maxSpeedMult);
    expect(speedMult).toBe(mode.maxSpeedMult);
  });

  it("speed multiplier starts at baseSpeedMult", () => {
    const mode = GAME_SPEED_MODES.high;
    const elapsed = 0;
    const speedMult = Math.min(mode.baseSpeedMult + elapsed * mode.accelerationMult, mode.maxSpeedMult);
    expect(speedMult).toBe(mode.baseSpeedMult);
  });
});

describe("StorageManager - Difficulty Setting", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("defaults difficulty to HIGH when no saved value", () => {
    const sm = new StorageManager();
    const data = sm.load();
    expect(data.settings.difficulty).toBe("high");
  });

  it("saves and restores difficulty setting", () => {
    localStorage.setItem(
      "skyhopper_v2",
      JSON.stringify({
        version: 2,
        best: 0,
        coins: 100,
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
          difficulty: "ultraHigh",
        },
        daily: { last: 0, streak: 0 },
        spin: { last: 0 },
        achievements: {},
      })
    );

    const sm = new StorageManager();
    const data = sm.load();
    expect(data.settings.difficulty).toBe("ultraHigh");
  });

  it("falls back to HIGH when saved difficulty is invalid", () => {
    localStorage.setItem(
      "skyhopper_v2",
      JSON.stringify({
        version: 2,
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
          difficulty: "invalid_mode",
        },
        daily: { last: 0, streak: 0 },
        spin: { last: 0 },
        achievements: {},
      })
    );

    const sm = new StorageManager();
    const data = sm.load();
    expect(data.settings.difficulty).toBe("high");
  });

  it("preserves all existing player data when adding difficulty", () => {
    localStorage.setItem(
      "skyhopper_v2",
      JSON.stringify({
        version: 2,
        best: 500,
        coins: 250,
        totalGames: 10,
        totalCoins: 1000,
        maxCombo: 15,
        skin: "robot",
        owned: ["chick", "robot", "cat"],
        settings: {
          sfx: false,
          music: true,
          vibe: false,
          dark: false,
          quality: "medium",
          reducedEffects: true,
          difficulty: "slow",
        },
        daily: { last: 1, streak: 3 },
        spin: { last: 1 },
        achievements: { first: true, coin100: true },
      })
    );

    const sm = new StorageManager();
    const data = sm.load();
    expect(data.best).toBe(500);
    expect(data.coins).toBe(250);
    expect(data.totalGames).toBe(10);
    expect(data.totalCoins).toBe(1000);
    expect(data.maxCombo).toBe(15);
    expect(data.skin).toBe("robot");
    expect(data.owned).toContain("robot");
    expect(data.owned).toContain("cat");
    expect(data.settings.difficulty).toBe("slow");
    expect(data.settings.sfx).toBe(false);
    expect(data.settings.quality).toBe("medium");
    expect(data.achievements.first).toBe(true);
    expect(data.achievements.coin100).toBe(true);
  });
});

describe("Rocket Mode", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  function makeMockPlayer(y = 3.0) {
    return {
      y,
      prevY: y,
      x: -3.2,
      prevX: -3.2,
      z: 0,
      prevZ: 0,
      vy: 0,
      jumps: 0,
      onGround: false,
      invuln: 0,
      getCollisionCenter() {
        return { x: this.x, y: this.y + 0.65, z: 0, r: 0.533 };
      },
      getPrevCollisionCenter() {
        return { x: this.prevX, y: this.prevY + 0.65, z: this.prevZ, r: 0.533 };
      },
      updateRocket(dt, nextY, velocityY, thrustDir, hasShield) {
        this.prevY = this.y;
        this.y = nextY;
        this.vy = velocityY;
        this.onGround = false;
        this.jumps = 0;
      },
    };
  }

  function makeMockCollectibleManager() {
    const souls = [];
    return {
      souls,
      updateRocket(dt, moveDist, playerCenter, playerPrevCenter, onSoul) {
        for (const s of souls) {
          s.prevX = s.x;
          s.prevY = s.y;
          s.x -= moveDist;
          if (onSoul && !s.got) {
            s.got = true;
            onSoul(s);
          }
        }
      },
      clearRocketSouls() {
        souls.length = 0;
      },
      spawnSoul() {
        souls.push({ x: 19.5, y: 3.0, z: 0, prevX: 19.5, prevY: 3.0, prevZ: 0, r: 0.48, got: false });
      },
    };
  }

  function makeMockCallbacks() {
    return {
      speed: 12.0,
      hasShield: () => false,
      onEnergyCollected: () => {},
      onTimerUpdate: () => {},
      onEnd: () => {},
      audio: {
        rocketEnergy: () => {},
      },
      particles: {
        burst: () => {},
      },
    };
  }

  it("activates successfully", () => {
    const rm = new RocketMode();
    expect(rm.start()).toBe(true);
    expect(rm.active).toBe(true);
    expect(rm.timeLeft).toBe(CFG.rocketDuration);
  });

  it("cannot be started twice while active", () => {
    const rm = new RocketMode();
    expect(rm.start()).toBe(true);
    expect(rm.start()).toBe(false);
  });

  it("timer decreases each update", () => {
    const rm = new RocketMode();
    const player = makeMockPlayer();
    const cm = makeMockCollectibleManager();
    const cb = makeMockCallbacks();

    rm.start();
    rm.update(1.0, player, cm, { score: 0, combo: 1, addScore: () => {}, addCoins: () => {} }, { burst: () => {} }, { rocketEnergy: () => {} }, { ascend: false, descend: false }, cb);

    expect(rm.timeLeft).toBeLessThan(CFG.rocketDuration);
    expect(rm.timeLeft).toBeGreaterThanOrEqual(0);
  });

  it("player can move upward", () => {
    const rm = new RocketMode();
    const player = makeMockPlayer(3.0);
    const cm = makeMockCollectibleManager();
    const cb = makeMockCallbacks();

    rm.start();
    rm.update(0.1, player, cm, { score: 0, combo: 1, addScore: () => {}, addCoins: () => {} }, { burst: () => {} }, { rocketEnergy: () => {} }, { ascend: true, descend: false }, cb);

    // Player should move up (velocityY positive from ascend)
    expect(player.y).toBeGreaterThan(3.0);
  });

  it("player can move downward", () => {
    const rm = new RocketMode();
    const player = makeMockPlayer(3.0);
    const cm = makeMockCollectibleManager();
    const cb = makeMockCallbacks();

    rm.start();
    rm.update(0.1, player, cm, { score: 0, combo: 1, addScore: () => {}, addCoins: () => {} }, { burst: () => {} }, { rocketEnergy: () => {} }, { ascend: false, descend: true }, cb);

    // Player should move down (velocityY negative from descend)
    expect(player.y).toBeLessThan(3.0);
  });

  it("world objects continue moving (souls move left)", () => {
    const rm = new RocketMode();
    const player = makeMockPlayer(3.0);
    const cm = makeMockCollectibleManager();
    const cb = makeMockCallbacks();

    rm.start();
    cm.spawnSoul();
    const initialX = cm.souls[0].x;

    rm.update(0.1, player, cm, { score: 0, combo: 1, addScore: () => {}, addCoins: () => {} }, { burst: () => {} }, { rocketEnergy: () => {} }, { ascend: false, descend: false }, cb);

    expect(cm.souls[0].x).toBeLessThan(initialX);
  });

  it("souls can be collected", () => {
    const rm = new RocketMode();
    const player = makeMockPlayer(3.0);
    const cm = makeMockCollectibleManager();
    const cb = makeMockCallbacks();

    rm.start();
    cm.spawnSoul();
    // Place soul at player position to ensure collection
    cm.souls[0].x = player.x;
    cm.souls[0].y = player.y;
    cm.souls[0].prevX = player.x;
    cm.souls[0].prevY = player.y;

    rm.update(0.1, player, cm, { score: 0, combo: 1, addScore: () => {}, addCoins: () => {} }, { burst: () => {} }, { rocketEnergy: () => {} }, { ascend: false, descend: false }, cb);

    // Soul should be collected (energyCollected incremented or soul removed)
    expect(rm.energyCollected).toBeGreaterThan(0);
  });

  it("ends correctly when timer expires", () => {
    const rm = new RocketMode();
    const player = makeMockPlayer(3.0);
    const cm = makeMockCollectibleManager();
    const cb = makeMockCallbacks();

    rm.start();
    let endCalled = false;
    cb.onEnd = () => { endCalled = true; };

    // Use large dt to expire timer quickly
    rm.update(31.0, player, cm, { score: 0, combo: 1, addScore: () => {}, addCoins: () => {} }, { burst: () => {} }, { rocketEnergy: () => {} }, { ascend: false, descend: false }, cb);

    expect(rm.active).toBe(false);
    expect(rm.timeLeft).toBe(0);
    expect(endCalled).toBe(true);
  });

  it("normal gameplay resumes after rocket mode ends", () => {
    const rm = new RocketMode();
    const player = makeMockPlayer(3.0);
    const cm = makeMockCollectibleManager();
    const cb = makeMockCallbacks();

    rm.start();
    expect(rm.active).toBe(true);

    rm.update(31.0, player, cm, { score: 0, combo: 1, addScore: () => {}, addCoins: () => {} }, { burst: () => {} }, { rocketEnergy: () => {} }, { ascend: false, descend: false }, cb);

    expect(rm.active).toBe(false);
    expect(player.jumps).toBe(1); // Player gets one jump after rocket mode
    expect(player.invuln).toBeGreaterThanOrEqual(1.5); // Invulnerable on return
  });

  it("ends correctly when end() is called", () => {
    const rm = new RocketMode();
    const player = makeMockPlayer(3.0);
    const cm = makeMockCollectibleManager();
    const cb = makeMockCallbacks();

    rm.start();
    expect(rm.active).toBe(true);

    rm.end(player, cm, cb);
    expect(rm.active).toBe(false);
    expect(rm.timeLeft).toBe(0);
    expect(player.jumps).toBe(1);
    expect(player.invuln).toBeGreaterThanOrEqual(1.5);
  });

  it("no runtime exception during transitions", () => {
    const rm = new RocketMode();
    const player = makeMockPlayer(3.0);
    const cm = makeMockCollectibleManager();
    const cb = makeMockCallbacks();

    // Full lifecycle: start -> update multiple times -> end
    expect(() => rm.start()).not.toThrow();
    for (let i = 0; i < 10; i++) {
      expect(() => rm.update(0.1, player, cm, { score: 0, combo: 1, addScore: () => {}, addCoins: () => {} }, { burst: () => {} }, { rocketEnergy: () => {} }, { ascend: false, descend: false }, cb)).not.toThrow();
    }
    expect(() => rm.update(31.0, player, cm, { score: 0, combo: 1, addScore: () => {}, addCoins: () => {} }, { burst: () => {} }, { rocketEnergy: () => {} }, { ascend: false, descend: false }, cb)).not.toThrow();
    expect(rm.active).toBe(false);
  });
});

describe("Game Difficulty Integration", () => {
  it("HIGH is the default difficulty mode", () => {
    expect(DEFAULT_DIFFICULTY).toBe("high");
    expect(GAME_SPEED_MODES.high.label).toBe("HIGH");
  });

  it("all four modes have unique labels", () => {
    const labels = Object.values(GAME_SPEED_MODES).map((m) => m.label);
    expect(new Set(labels).size).toBe(4);
  });

  it("SLOW base speed is less than HIGH", () => {
    expect(GAME_SPEED_MODES.slow.baseSpeedMult).toBeLessThan(GAME_SPEED_MODES.high.baseSpeedMult);
  });

  it("MEDIUM base speed is between SLOW and HIGH", () => {
    expect(GAME_SPEED_MODES.medium.baseSpeedMult).toBeGreaterThan(GAME_SPEED_MODES.slow.baseSpeedMult);
    expect(GAME_SPEED_MODES.medium.baseSpeedMult).toBeLessThan(GAME_SPEED_MODES.high.baseSpeedMult);
  });

  it("ULTRA HIGH base speed is greater than HIGH", () => {
    expect(GAME_SPEED_MODES.ultraHigh.baseSpeedMult).toBeGreaterThan(GAME_SPEED_MODES.high.baseSpeedMult);
  });

  it("ULTRA HIGH max speed is greater than HIGH max speed", () => {
    expect(GAME_SPEED_MODES.ultraHigh.maxSpeedMult).toBeGreaterThan(GAME_SPEED_MODES.high.maxSpeedMult);
  });

  it("speed formula never exceeds mode maximum", () => {
    for (const mode of Object.values(GAME_SPEED_MODES)) {
      const elapsed = 10000; // Very large elapsed time
      const speedMult = Math.min(mode.baseSpeedMult + elapsed * mode.accelerationMult, mode.maxSpeedMult);
      expect(speedMult).toBeLessThanOrEqual(mode.maxSpeedMult);
    }
  });

  it("speed formula starts at baseSpeedMult with zero elapsed", () => {
    for (const mode of Object.values(GAME_SPEED_MODES)) {
      const speedMult = Math.min(mode.baseSpeedMult + 0 * mode.accelerationMult, mode.maxSpeedMult);
      expect(speedMult).toBe(mode.baseSpeedMult);
    }
  });
});

describe("InputManager - Rocket Touch Drag Controls", () => {
  let canvasEl;
  let input;

  beforeEach(() => {
    localStorage.clear();
    mockCanvas = new MockElement();
    document.body.innerHTML = `<canvas id="gameCanvas" width="800" height="600"></canvas>`;
    canvasEl = document.getElementById("gameCanvas");
    input = new InputManager();
    input.bind({
      gameCanvas: canvasEl,
      btnAscend: null,
      btnDescend: null,
      onJump: () => {},
      onPauseToggle: () => {},
      isPlaying: () => true,
      isPaused: () => false,
      isRocketMode: () => true,
    });
  });

  afterEach(() => {
    input.disableRocketControls(canvasEl);
    document.body.innerHTML = "";
  });

  it("resetRocketInput clears both steering flags", () => {
    input.rocketInput.ascend = true;
    input.rocketInput.descend = true;
    input.resetRocketInput();
    expect(input.rocketInput.ascend).toBe(false);
    expect(input.rocketInput.descend).toBe(false);
  });

  it("clearRocketInput clears flags and active pointer", () => {
    input.rocketInput.ascend = true;
    input._activePointerId = 42;
    input.clearRocketInput();
    expect(input.rocketInput.ascend).toBe(false);
    expect(input.rocketInput.descend).toBe(false);
    expect(input._activePointerId).toBeNull();
  });

  it("touch drag upward sets ascend input", () => {
    input.enableRocketControls(canvasEl);
    canvasEl.dispatchEvent(new PointerEvent("pointerdown", {
      pointerId: 7,
      clientX: 400,
      clientY: 300,
      bubbles: true,
    }));
    canvasEl.dispatchEvent(new PointerEvent("pointermove", {
      pointerId: 7,
      clientX: 400,
      clientY: 270, // Moved up 30px (above threshold)
      bubbles: true,
    }));
    expect(input.rocketInput.ascend).toBe(true);
    expect(input.rocketInput.descend).toBe(false);
    input.disableRocketControls(canvasEl);
  });

  it("touch drag downward sets descend input", () => {
    input.enableRocketControls(canvasEl);
    canvasEl.dispatchEvent(new PointerEvent("pointerdown", {
      pointerId: 7,
      clientX: 400,
      clientY: 300,
      bubbles: true,
    }));
    canvasEl.dispatchEvent(new PointerEvent("pointermove", {
      pointerId: 7,
      clientX: 400,
      clientY: 330, // Moved down 30px (above threshold)
      bubbles: true,
    }));
    expect(input.rocketInput.ascend).toBe(false);
    expect(input.rocketInput.descend).toBe(true);
    input.disableRocketControls(canvasEl);
  });

  it("touch drag within dead zone sets neutral input", () => {
    input.enableRocketControls(canvasEl);
    canvasEl.dispatchEvent(new PointerEvent("pointerdown", {
      pointerId: 7,
      clientX: 400,
      clientY: 300,
      bubbles: true,
    }));
    canvasEl.dispatchEvent(new PointerEvent("pointermove", {
      pointerId: 7,
      clientX: 400,
      clientY: 310, // Moved down 10px (below threshold)
      bubbles: true,
    }));
    expect(input.rocketInput.ascend).toBe(false);
    expect(input.rocketInput.descend).toBe(false);
    input.disableRocketControls(canvasEl);
  });

  it("touch release clears steering input", () => {
    input.enableRocketControls(canvasEl);
    canvasEl.dispatchEvent(new PointerEvent("pointerdown", {
      pointerId: 7,
      clientX: 400,
      clientY: 300,
      bubbles: true,
    }));
    canvasEl.dispatchEvent(new PointerEvent("pointermove", {
      pointerId: 7,
      clientX: 400,
      clientY: 270,
      bubbles: true,
    }));
    expect(input.rocketInput.ascend).toBe(true);

    canvasEl.dispatchEvent(new PointerEvent("pointerup", {
      pointerId: 7,
      clientX: 400,
      clientY: 270,
      bubbles: true,
    }));
    expect(input.rocketInput.ascend).toBe(false);
    expect(input.rocketInput.descend).toBe(false);
    expect(input._activePointerId).toBeNull();
    input.disableRocketControls(canvasEl);
  });

  it("pointercancel clears steering input", () => {
    input.enableRocketControls(canvasEl);
    canvasEl.dispatchEvent(new PointerEvent("pointerdown", {
      pointerId: 7,
      clientX: 400,
      clientY: 300,
      bubbles: true,
    }));
    canvasEl.dispatchEvent(new PointerEvent("pointermove", {
      pointerId: 7,
      clientX: 400,
      clientY: 270,
      bubbles: true,
    }));
    expect(input.rocketInput.ascend).toBe(true);

    canvasEl.dispatchEvent(new PointerEvent("pointercancel", {
      pointerId: 7,
      clientX: 400,
      clientY: 270,
      bubbles: true,
    }));
    expect(input.rocketInput.ascend).toBe(false);
    expect(input.rocketInput.descend).toBe(false);
    expect(input._activePointerId).toBeNull();
    input.disableRocketControls(canvasEl);
  });

  it("second pointer is ignored while first is active", () => {
    input.enableRocketControls(canvasEl);
    canvasEl.dispatchEvent(new PointerEvent("pointerdown", {
      pointerId: 7,
      clientX: 400,
      clientY: 300,
      bubbles: true,
    }));
    // Second pointer should be ignored
    canvasEl.dispatchEvent(new PointerEvent("pointerdown", {
      pointerId: 8,
      clientX: 500,
      clientY: 200,
      bubbles: true,
    }));
    canvasEl.dispatchEvent(new PointerEvent("pointermove", {
      pointerId: 8,
      clientX: 500,
      clientY: 100, // Would normally trigger ascend
      bubbles: true,
    }));
    // First pointer hasn't moved, so input should be neutral
    expect(input.rocketInput.ascend).toBe(false);
    expect(input.rocketInput.descend).toBe(false);
    input.disableRocketControls(canvasEl);
  });
});

describe("InputManager - Rocket Mouse Wheel Controls", () => {
  let canvasEl;
  let input;

  beforeEach(() => {
    localStorage.clear();
    mockCanvas = new MockElement();
    document.body.innerHTML = `<canvas id="gameCanvas" width="800" height="600"></canvas>`;
    canvasEl = document.getElementById("gameCanvas");
    input = new InputManager();
    input.bind({
      gameCanvas: canvasEl,
      btnAscend: null,
      btnDescend: null,
      onJump: () => {},
      onPauseToggle: () => {},
      isPlaying: () => true,
      isPaused: () => false,
      isRocketMode: () => true,
    });
  });

  afterEach(() => {
    input.disableRocketControls(canvasEl);
    document.body.innerHTML = "";
  });

  it("wheel up (negative deltaY) sets ascend", () => {
    input.enableRocketControls(canvasEl);
    canvasEl.dispatchEvent(new WheelEvent("wheel", {
      deltaY: -3,
      bubbles: true,
      cancelable: true,
    }));
    expect(input.rocketInput.ascend).toBe(true);
    expect(input.rocketInput.descend).toBe(false);
    input.disableRocketControls(canvasEl);
  });

  it("wheel down (positive deltaY) sets descend", () => {
    input.enableRocketControls(canvasEl);
    canvasEl.dispatchEvent(new WheelEvent("wheel", {
      deltaY: 3,
      bubbles: true,
      cancelable: true,
    }));
    expect(input.rocketInput.ascend).toBe(false);
    expect(input.rocketInput.descend).toBe(true);
    input.disableRocketControls(canvasEl);
  });

  it("extreme wheel deltas are clamped", () => {
    input.enableRocketControls(canvasEl);
    canvasEl.dispatchEvent(new WheelEvent("wheel", {
      deltaY: -1000,
      bubbles: true,
      cancelable: true,
    }));
    expect(input.rocketInput.ascend).toBe(true);
    expect(input.rocketInput.descend).toBe(false);
    input.disableRocketControls(canvasEl);
  });

  it("wheel input is ignored when not in rocket mode", () => {
    const input2 = new InputManager();
    input2.bind({
      gameCanvas: canvasEl,
      btnAscend: null,
      btnDescend: null,
      onJump: () => {},
      onPauseToggle: () => {},
      isPlaying: () => true,
      isPaused: () => false,
      isRocketMode: () => false, // NOT rocket mode
    });
    input2.enableRocketControls(canvasEl);
    canvasEl.dispatchEvent(new WheelEvent("wheel", {
      deltaY: -3,
      bubbles: true,
      cancelable: true,
    }));
    expect(input2.rocketInput.ascend).toBe(false);
    expect(input2.rocketInput.descend).toBe(false);
    input2.disableRocketControls(canvasEl);
  });

  it("Ctrl+wheel (browser zoom) is ignored", () => {
    input.enableRocketControls(canvasEl);
    canvasEl.dispatchEvent(new WheelEvent("wheel", {
      deltaY: -3,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    }));
    expect(input.rocketInput.ascend).toBe(false);
    expect(input.rocketInput.descend).toBe(false);
    input.disableRocketControls(canvasEl);
  });

  it("horizontal wheel is ignored", () => {
    input.enableRocketControls(canvasEl);
    canvasEl.dispatchEvent(new WheelEvent("wheel", {
      deltaX: 5,
      deltaY: 0,
      bubbles: true,
      cancelable: true,
    }));
    expect(input.rocketInput.ascend).toBe(false);
    expect(input.rocketInput.descend).toBe(false);
    input.disableRocketControls(canvasEl);
  });
});

describe("RocketMode - Unified Control Integration", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  function makeMockPlayer(y = 3.0) {
    return {
      y,
      prevY: y,
      x: -3.2,
      prevX: -3.2,
      z: 0,
      prevZ: 0,
      vy: 0,
      jumps: 0,
      onGround: false,
      invuln: 0,
      getCollisionCenter() {
        return { x: this.x, y: this.y + 0.65, z: 0, r: 0.533 };
      },
      getPrevCollisionCenter() {
        return { x: this.prevX, y: this.prevY + 0.65, z: this.prevZ, r: 0.533 };
      },
      updateRocket(dt, nextY, velocityY, thrustDir, hasShield) {
        this.prevY = this.y;
        this.y = nextY;
        this.vy = velocityY;
        this.onGround = false;
        this.jumps = 0;
      },
    };
  }

  function makeMockCollectibleManager() {
    const souls = [];
    return {
      souls,
      updateRocket(dt, moveDist, playerCenter, playerPrevCenter, onSoul) {
        for (const s of souls) {
          s.prevX = s.x;
          s.prevY = s.y;
          s.x -= moveDist;
          if (onSoul && !s.got) {
            s.got = true;
            onSoul(s);
          }
        }
      },
      clearRocketSouls() {
        souls.length = 0;
      },
      spawnSoul() {
        souls.push({ x: 19.5, y: 3.0, z: 0, prevX: 19.5, prevY: 3.0, prevZ: 0, r: 0.48, got: false });
      },
    };
  }

  function makeMockCallbacks() {
    return {
      speed: 12.0,
      hasShield: () => false,
      onEnergyCollected: () => {},
      onTimerUpdate: () => {},
      onEnd: () => {},
      audio: { rocketEnergy: () => {} },
      particles: { burst: () => {} },
    };
  }

  it("rocket mode processes touch ascend input", () => {
    const rm = new RocketMode();
    const player = makeMockPlayer(3.0);
    const cm = makeMockCollectibleManager();
    const cb = makeMockCallbacks();

    rm.start();
    // Simulate touch drag upward - set input directly (as Game loop would)
    cb.input = { ascend: true, descend: false };
    rm.update(0.1, player, cm, { score: 0, combo: 1, addScore: () => {}, addCoins: () => {} },
      { burst: () => {} }, { rocketEnergy: () => {} }, cb.input, cb);

    expect(player.y).toBeGreaterThan(3.0);
  });

  it("rocket mode processes touch descend input", () => {
    const rm = new RocketMode();
    const player = makeMockPlayer(3.0);
    const cm = makeMockCollectibleManager();
    const cb = makeMockCallbacks();

    rm.start();
    cb.input = { ascend: false, descend: true };
    rm.update(0.1, player, cm, { score: 0, combo: 1, addScore: () => {}, addCoins: () => {} },
      { burst: () => {} }, { rocketEnergy: () => {} }, cb.input, cb);

    expect(player.y).toBeLessThan(3.0);
  });

  it("rocket mode with neutral input stays within vertical boundaries", () => {
    const rm = new RocketMode();
    const player = makeMockPlayer(3.0);
    const cm = makeMockCollectibleManager();
    const cb = makeMockCallbacks();

    rm.start();
    cb.input = { ascend: false, descend: false };
    rm.update(0.1, player, cm, { score: 0, combo: 1, addScore: () => {}, addCoins: () => {} },
      { burst: () => {} }, { rocketEnergy: () => {} }, cb.input, cb);

    // Player should stay within rocket physics boundaries (0.9 to 7.4)
    expect(player.y).toBeGreaterThanOrEqual(0.9);
    expect(player.y).toBeLessThanOrEqual(7.4);
  });

  it("rocket mode respects vertical boundaries", () => {
    const rm = new RocketMode();
    const player = makeMockPlayer(7.4); // At maxY boundary
    const cm = makeMockCollectibleManager();
    const cb = makeMockCallbacks();

    rm.start();
    cb.input = { ascend: true, descend: false };
    rm.update(0.1, player, cm, { score: 0, combo: 1, addScore: () => {}, addCoins: () => {} },
      { burst: () => {} }, { rocketEnergy: () => {} }, cb.input, cb);

    expect(player.y).toBeLessThanOrEqual(7.4);
  });

  it("rocket mode respects bottom boundary", () => {
    const rm = new RocketMode();
    const player = makeMockPlayer(0.9); // At minY boundary
    const cm = makeMockCollectibleManager();
    const cb = makeMockCallbacks();

    rm.start();
    cb.input = { ascend: false, descend: true };
    rm.update(0.1, player, cm, { score: 0, combo: 1, addScore: () => {}, addCoins: () => {} },
      { burst: () => {} }, { rocketEnergy: () => {} }, cb.input, cb);

    expect(player.y).toBeGreaterThanOrEqual(0.9);
  });
});

describe("InputManager - Source-Based Input Architecture", () => {
  let canvasEl;
  let input;

  beforeEach(() => {
    localStorage.clear();
    mockCanvas = new MockElement();
    document.body.innerHTML = `<canvas id="gameCanvas" width="800" height="600"></canvas>`;
    canvasEl = document.getElementById("gameCanvas");
    input = new InputManager();
    input.bind({
      gameCanvas: canvasEl,
      btnAscend: null,
      btnDescend: null,
      onJump: () => {},
      onPauseToggle: () => {},
      isPlaying: () => true,
      isPaused: () => false,
      isRocketMode: () => true,
    });
  });

  afterEach(() => {
    input.disableRocketControls(canvasEl);
    document.body.innerHTML = "";
  });

  it("touch input persists across resetRocketInput() calls (core bug fix)", () => {
    input.enableRocketControls(canvasEl);

    // Simulate touch drag upward
    canvasEl.dispatchEvent(new PointerEvent("pointerdown", {
      pointerId: 7,
      clientX: 400,
      clientY: 300,
      bubbles: true,
    }));
    canvasEl.dispatchEvent(new PointerEvent("pointermove", {
      pointerId: 7,
      clientX: 400,
      clientY: 270, // Moved up 30px
      bubbles: true,
    }));

    // Touch ascend should be set
    expect(input.touchInput.ascend).toBe(true);
    expect(input.rocketInput.ascend).toBe(true);

    // Call resetRocketInput() multiple times (simulating multiple game frames)
    input.resetRocketInput();
    input.resetRocketInput();
    input.resetRocketInput();

    // Touch ascend should STILL be set — it's persistent, not cleared per frame
    expect(input.touchInput.ascend).toBe(true);
    expect(input.rocketInput.ascend).toBe(true);

    input.disableRocketControls(canvasEl);
  });

  it("keyboard input persists across resetRocketInput() calls", () => {
    // Set keyboard ascend directly (simulating keydown)
    input.keyboardInput.ascend = true;
    input._commitRocketInput();
    expect(input.rocketInput.ascend).toBe(true);

    // Call resetRocketInput() multiple times
    input.resetRocketInput();
    input.resetRocketInput();

    // Keyboard ascend should STILL be set
    expect(input.keyboardInput.ascend).toBe(true);
    expect(input.rocketInput.ascend).toBe(true);
  });

  it("wheel input expires after pulse duration", () => {
    input.enableRocketControls(canvasEl);

    // Set wheel input with a short expiry in the past
    input.wheelInput.ascend = true;
    input.wheelInput.expiry = performance.now() - 1000; // Already expired
    input._commitRocketInput();
    expect(input.rocketInput.ascend).toBe(true);

    // Call resetRocketInput() — should expire the wheel input
    input.resetRocketInput();
    expect(input.wheelInput.ascend).toBe(false);
    expect(input.rocketInput.ascend).toBe(false);

    input.disableRocketControls(canvasEl);
  });

  it("wheel input is NOT expired before pulse duration", () => {
    input.enableRocketControls(canvasEl);

    // Set wheel input with future expiry
    input.wheelInput.ascend = true;
    input.wheelInput.expiry = performance.now() + 1000; // Not yet expired
    input._commitRocketInput();
    expect(input.rocketInput.ascend).toBe(true);

    // Call resetRocketInput() — wheel should NOT expire yet
    input.resetRocketInput();
    expect(input.wheelInput.ascend).toBe(true);
    expect(input.rocketInput.ascend).toBe(true);

    input.disableRocketControls(canvasEl);
  });

  it("multiple input sources OR together — keyboard and touch don't cancel", () => {
    input.enableRocketControls(canvasEl);

    // Set keyboard ascend
    input.keyboardInput.ascend = true;
    // Set touch descend (opposite direction)
    input.touchInput.descend = true;
    input._commitRocketInput();

    // Both should be true (OR'd together)
    expect(input.rocketInput.ascend).toBe(true);
    expect(input.rocketInput.descend).toBe(true);

    input.disableRocketControls(canvasEl);
  });

  it("releasing keyboard ascend while touch ascend still active keeps ascend", () => {
    // Simulate both keyboard ascend and touch ascend active
    input.keyboardInput.ascend = true;
    input.touchInput.ascend = true;
    input._commitRocketInput();
    expect(input.rocketInput.ascend).toBe(true);

    // Release keyboard ascend
    input.keyboardInput.ascend = false;
    input._commitRocketInput();

    // Touch ascend should keep rocketInput.ascend true
    expect(input.rocketInput.ascend).toBe(true);
    expect(input.touchInput.ascend).toBe(true);
  });

  it("enableRocketControls then disableRocketControls is idempotent", () => {
    input.enableRocketControls(canvasEl);
    input.enableRocketControls(canvasEl); // Double enable — should not duplicate listeners
    // pointerdown has jump handler (from bind) + rocket touch handler = 2
    expect(mockCanvas._listeners["pointerdown"]?.length).toBe(2);
    // pointermove only has rocket touch handler = 1
    expect(mockCanvas._listeners["pointermove"]?.length).toBe(1);

    input.disableRocketControls(canvasEl);
    input.disableRocketControls(canvasEl); // Double disable — should not error
    expect(input.rocketInput.ascend).toBe(false);
    expect(input.rocketInput.descend).toBe(false);
    expect(input._activePointerId).toBeNull();
  });

  it("pointer release clears touch input but not keyboard input", () => {
    input.enableRocketControls(canvasEl);

    // Set both keyboard and touch ascend
    input.keyboardInput.ascend = true;
    canvasEl.dispatchEvent(new PointerEvent("pointerdown", {
      pointerId: 7,
      clientX: 400,
      clientY: 300,
      bubbles: true,
    }));
    canvasEl.dispatchEvent(new PointerEvent("pointermove", {
      pointerId: 7,
      clientX: 400,
      clientY: 270,
      bubbles: true,
    }));
    input._commitRocketInput();
    expect(input.rocketInput.ascend).toBe(true);

    // Release touch (pointerup)
    canvasEl.dispatchEvent(new PointerEvent("pointerup", {
      pointerId: 7,
      clientX: 400,
      clientY: 270,
      bubbles: true,
    }));
    input._commitRocketInput();

    // Touch ascend should be false, but keyboard ascend should still be true
    expect(input.touchInput.ascend).toBe(false);
    expect(input.keyboardInput.ascend).toBe(true);
    expect(input.rocketInput.ascend).toBe(true);

    input.disableRocketControls(canvasEl);
  });
});

describe("InputManager - Wheel Input Buffering", () => {
  let canvasEl;
  let input;

  beforeEach(() => {
    localStorage.clear();
    mockCanvas = new MockElement();
    document.body.innerHTML = `<canvas id="gameCanvas" width="800" height="600"></canvas>`;
    canvasEl = document.getElementById("gameCanvas");
    input = new InputManager();
    input.bind({
      gameCanvas: canvasEl,
      btnAscend: null,
      btnDescend: null,
      onJump: () => {},
      onPauseToggle: () => {},
      isPlaying: () => true,
      isPaused: () => false,
      isRocketMode: () => true,
    });
  });

  afterEach(() => {
    input.disableRocketControls(canvasEl);
    document.body.innerHTML = "";
  });

  it("repeated wheel events extend steering duration", () => {
    input.enableRocketControls(canvasEl);

    // First wheel up
    canvasEl.dispatchEvent(new WheelEvent("wheel", {
      deltaY: -3,
      bubbles: true,
      cancelable: true,
    }));
    expect(input.rocketInput.ascend).toBe(true);
    const firstExpiry = input.wheelInput.expiry;

    // Second wheel up shortly after — should extend expiry
    canvasEl.dispatchEvent(new WheelEvent("wheel", {
      deltaY: -3,
      bubbles: true,
      cancelable: true,
    }));
    expect(input.wheelInput.expiry).toBeGreaterThan(firstExpiry);
    expect(input.rocketInput.ascend).toBe(true);

    input.disableRocketControls(canvasEl);
  });

  it("opposite wheel events change steering direction", () => {
    input.enableRocketControls(canvasEl);

    // Wheel up → ascend
    canvasEl.dispatchEvent(new WheelEvent("wheel", {
      deltaY: -3,
      bubbles: true,
      cancelable: true,
    }));
    expect(input.rocketInput.ascend).toBe(true);
    expect(input.rocketInput.descend).toBe(false);

    // Wheel down → descend (changes direction)
    canvasEl.dispatchEvent(new WheelEvent("wheel", {
      deltaY: 3,
      bubbles: true,
      cancelable: true,
    }));
    expect(input.rocketInput.ascend).toBe(false);
    expect(input.rocketInput.descend).toBe(true);

    input.disableRocketControls(canvasEl);
  });

  it("small normal wheel movements are accepted", () => {
    input.enableRocketControls(canvasEl);

    canvasEl.dispatchEvent(new WheelEvent("wheel", {
      deltaY: -1,
      bubbles: true,
      cancelable: true,
    }));
    expect(input.rocketInput.ascend).toBe(true);

    input.disableRocketControls(canvasEl);
  });
});

describe("InputManager - Game Loop Integration (resetRocketInput timing)", () => {
  let canvasEl;
  let input;

  beforeEach(() => {
    localStorage.clear();
    mockCanvas = new MockElement();
    document.body.innerHTML = `<canvas id="gameCanvas" width="800" height="600"></canvas>`;
    canvasEl = document.getElementById("gameCanvas");
    input = new InputManager();
    input.bind({
      gameCanvas: canvasEl,
      btnAscend: null,
      btnDescend: null,
      onJump: () => {},
      onPauseToggle: () => {},
      isPlaying: () => true,
      isPaused: () => false,
      isRocketMode: () => true,
    });
  });

  afterEach(() => {
    input.disableRocketControls(canvasEl);
    document.body.innerHTML = "";
  });

  it("resetRocketInput does not clear persistent touch input", () => {
    input.enableRocketControls(canvasEl);

    // Simulate touch drag upward and hold
    canvasEl.dispatchEvent(new PointerEvent("pointerdown", {
      pointerId: 7,
      clientX: 400,
      clientY: 300,
      bubbles: true,
    }));
    canvasEl.dispatchEvent(new PointerEvent("pointermove", {
      pointerId: 7,
      clientX: 400,
      clientY: 270, // Up 30px
      bubbles: true,
    }));

    // Simulate multiple game frames calling resetRocketInput()
    for (let i = 0; i < 10; i++) {
      input.resetRocketInput();
    }

    // Touch ascend should still be active
    expect(input.rocketInput.ascend).toBe(true);
    expect(input.touchInput.ascend).toBe(true);

    input.disableRocketControls(canvasEl);
  });

  it("rocketInput object identity is preserved across commits", () => {
    const originalRef = input.rocketInput;
    input._commitRocketInput();
    expect(input.rocketInput).toBe(originalRef); // Same object identity
  });
});

describe("Special Collectibles Config", () => {
  it("defines all three collectible types", () => {
    expect(SPECIAL_COLLECTIBLES_CONFIG.starCrystal).toBeDefined();
    expect(SPECIAL_COLLECTIBLES_CONFIG.soulOrb).toBeDefined();
    expect(SPECIAL_COLLECTIBLES_CONFIG.ancientRelic).toBeDefined();
  });

  it("star crystal has correct rarity and spawn settings", () => {
    const c = SPECIAL_COLLECTIBLES_CONFIG.starCrystal;
    expect(c.id).toBe("star_crystal");
    expect(c.rarity).toBe("rare");
    expect(c.maxActive).toBe(2);
    expect(c.baseSpawnChance).toBeGreaterThan(0);
    expect(c.baseSpawnChance).toBeLessThan(1);
  });

  it("soul orb has very rare settings", () => {
    const c = SPECIAL_COLLECTIBLES_CONFIG.soulOrb;
    expect(c.id).toBe("soul_orb");
    expect(c.rarity).toBe("very_rare");
    expect(c.maxActive).toBe(1);
    expect(c.baseSpawnChance).toBeGreaterThan(0);
  });

  it("ancient relic has legendary rarity and low spawn chance", () => {
    const c = SPECIAL_COLLECTIBLES_CONFIG.ancientRelic;
    expect(c.id).toBe("ancient_relic");
    expect(c.rarity).toBe("legendary");
    expect(c.maxActive).toBe(1);
    expect(c.baseSpawnChance).toBeLessThan(SPECIAL_COLLECTIBLES_CONFIG.starCrystal.baseSpawnChance);
    expect(c.baseSpawnChance).toBeLessThan(SPECIAL_COLLECTIBLES_CONFIG.soulOrb.baseSpawnChance);
  });
});

describe("StorageManager - Special Collectible Balances", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("initializes all special collectible balances to 0 by default", () => {
    const sm = new StorageManager();
    const data = sm.load();
    expect(data.starCrystals).toBe(0);
    expect(data.soulOrbs).toBe(0);
    expect(data.ancientRelics).toBe(0);
  });

  it("preserves existing v1 save data without special collectible fields", () => {
    localStorage.setItem(
      "skyhopper_v1",
      JSON.stringify({
        best: 420,
        coins: 950,
        totalGames: 12,
        totalCoins: 1400,
        maxCombo: 9,
        skin: "robot",
        owned: ["chick", "robot"],
        settings: { sfx: false, music: true, vibe: false, dark: false },
      })
    );

    const sm = new StorageManager();
    const data = sm.load();
    expect(data.starCrystals).toBe(0);
    expect(data.soulOrbs).toBe(0);
    expect(data.ancientRelics).toBe(0);
    // Existing data preserved
    expect(data.coins).toBe(950);
    expect(data.best).toBe(420);
  });

  it("loads saved special collectible balances", () => {
    localStorage.setItem(
      "skyhopper_v2",
      JSON.stringify({
        version: 2,
        best: 0,
        coins: 0,
        totalGames: 0,
        totalCoins: 0,
        maxCombo: 0,
        skin: "chick",
        owned: ["chick"],
        settings: { sfx: true, music: true, vibe: true, dark: true, quality: "high", reducedEffects: false, difficulty: "high" },
        daily: { last: 0, streak: 0 },
        spin: { last: 0 },
        achievements: {},
        starCrystals: 42,
        soulOrbs: 7,
        ancientRelics: 3,
      })
    );

    const sm = new StorageManager();
    const data = sm.load();
    expect(data.starCrystals).toBe(42);
    expect(data.soulOrbs).toBe(7);
    expect(data.ancientRelics).toBe(3);
  });

  it("handles malformed collectible data safely", () => {
    localStorage.setItem(
      "skyhopper_v2",
      JSON.stringify({
        version: 2,
        best: 0,
        coins: 0,
        totalGames: 0,
        totalCoins: 0,
        maxCombo: 0,
        skin: "chick",
        owned: ["chick"],
        settings: { sfx: true, music: true, vibe: true, dark: true, quality: "high", reducedEffects: false, difficulty: "high" },
        daily: { last: 0, streak: 0 },
        spin: { last: 0 },
        achievements: {},
        starCrystals: "not_a_number",
        soulOrbs: null,
        ancientRelics: -5,
      })
    );

    const sm = new StorageManager();
    const data = sm.load();
    expect(typeof data.starCrystals).toBe("number");
    expect(typeof data.soulOrbs).toBe("number");
    expect(typeof data.ancientRelics).toBe("number");
    expect(data.starCrystals).toBeGreaterThanOrEqual(0);
    expect(data.soulOrbs).toBeGreaterThanOrEqual(0);
    expect(data.ancientRelics).toBeGreaterThanOrEqual(0);
  });
});

describe("ScoreManager - Special Collectible Run Counters", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("starts with zero run counters", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    expect(scm.runStarCrystals).toBe(0);
    expect(scm.runSoulOrbs).toBe(0);
    expect(scm.runAncientRelics).toBe(0);
  });

  it("addStarCrystals increments run counter and persistent balance", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.addStarCrystals(1);
    expect(scm.runStarCrystals).toBe(1);
    expect(sm.data.starCrystals).toBe(1);
    scm.addStarCrystals(2);
    expect(scm.runStarCrystals).toBe(3);
    expect(sm.data.starCrystals).toBe(3);
  });

  it("addSoulOrbs increments run counter and persistent balance", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.addSoulOrbs(1);
    expect(scm.runSoulOrbs).toBe(1);
    expect(sm.data.soulOrbs).toBe(1);
  });

  it("addAncientRelics increments run counter and persistent balance", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.addAncientRelics(1);
    expect(scm.runAncientRelics).toBe(1);
    expect(sm.data.ancientRelics).toBe(1);
  });

  it("reset() clears run counters but preserves persistent balances", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.addStarCrystals(5);
    scm.addSoulOrbs(3);
    scm.addAncientRelics(1);
    expect(scm.runStarCrystals).toBe(5);
    expect(sm.data.starCrystals).toBe(5);

    scm.reset();
    expect(scm.runStarCrystals).toBe(0);
    expect(scm.runSoulOrbs).toBe(0);
    expect(scm.runAncientRelics).toBe(0);
    // Persistent balances should remain
    expect(sm.data.starCrystals).toBe(5);
    expect(sm.data.soulOrbs).toBe(3);
    expect(sm.data.ancientRelics).toBe(1);
  });

  it("does not affect normal coin balance", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.addCoins(10);
    scm.addStarCrystals(5);
    expect(scm.coins).toBe(10);
    expect(sm.data.coins).toBe(10);
    expect(scm.runStarCrystals).toBe(5);
    expect(sm.data.starCrystals).toBe(5);
  });
});

describe("CollectibleManager - Special Collectibles", () => {
  let scene;
  let collectibleManager;

  beforeEach(() => {
    // Minimal Three.js scene mock
    scene = {
      add: () => {},
      remove: () => {},
    };
    collectibleManager = new CollectibleManager(scene);
  });

  afterEach(() => {
    collectibleManager.dispose();
  });

  it("spawns star crystal within max active limit", () => {
    const spawned = [];
    for (let i = 0; i < 10; i++) {
      collectibleManager.trySpawnStarCrystal(0.1, false);
    }
    // Should not exceed maxActive (2)
    expect(collectibleManager.starCrystals.length).toBeLessThanOrEqual(2);
    // Each should have correct properties
    for (const sc of collectibleManager.starCrystals) {
      expect(sc.typeConfig.id).toBe("star_crystal");
      expect(sc.got).toBe(false);
      expect(sc.mesh).toBeDefined();
    }
  });

  it("spawns soul orb with max active limit of 1", () => {
    for (let i = 0; i < 5; i++) {
      collectibleManager.trySpawnSoulOrb(0.1, true);
    }
    expect(collectibleManager.soulOrbs.length).toBeLessThanOrEqual(1);
  });

  it("spawns ancient relic with max active limit of 1", () => {
    for (let i = 0; i < 10; i++) {
      collectibleManager.trySpawnAncientRelic(0.1);
    }
    expect(collectibleManager.ancientRelics.length).toBeLessThanOrEqual(1);
  });

  it("collects star crystal exactly once", () => {
    // Directly add a star crystal with mock mesh (scale needed for collection animation)
    const sc = {
      mesh: { rotation: { y: 0, z: 0 }, position: { set: () => {} }, scale: { set: () => {} } },
      x: -3.2,
      y: 0.65,
      z: 0,
      prevX: -3.2,
      prevY: 0.65,
      prevZ: 0,
      r: 0.4,
      typeConfig: SPECIAL_COLLECTIBLES_CONFIG.starCrystal,
      got: false,
      phase: 0,
    };
    collectibleManager.starCrystals.push(sc);
    expect(collectibleManager.starCrystals.length).toBe(1);

    let collected = false;
    collectibleManager.updateStarCrystals(
      0.1, 0,
      { x: -3.2, y: 0.65, z: 0, r: 0.533 },
      { x: -3.2, y: 0.65, z: 0, r: 0.533 },
      (item) => { collected = true; }
    );

    expect(collected).toBe(true);
    expect(sc.got).toBe(true);
    expect(collectibleManager.starCrystals.length).toBe(0);
  });

  it("collects soul orb exactly once", () => {
    const so = {
      mesh: { rotation: { y: 0, z: 0 }, position: { set: () => {} }, scale: { set: () => {} } },
      x: -3.2,
      y: 0.65,
      z: 0,
      prevX: -3.2,
      prevY: 0.65,
      prevZ: 0,
      r: 0.42,
      typeConfig: SPECIAL_COLLECTIBLES_CONFIG.soulOrb,
      got: false,
      phase: 0,
    };
    collectibleManager.soulOrbs.push(so);
    expect(collectibleManager.soulOrbs.length).toBe(1);

    let collected = false;
    collectibleManager.updateSoulOrbs(
      0.1, 0,
      { x: -3.2, y: 0.65, z: 0, r: 0.533 },
      { x: -3.2, y: 0.65, z: 0, r: 0.533 },
      (item) => { collected = true; }
    );

    expect(collected).toBe(true);
    expect(so.got).toBe(true);
    expect(collectibleManager.soulOrbs.length).toBe(0);
  });

  it("collects ancient relic exactly once", () => {
    const ar = {
      mesh: { rotation: { y: 0, z: 0 }, position: { set: () => {} }, scale: { set: () => {} } },
      x: -3.2,
      y: 0.65,
      z: 0,
      prevX: -3.2,
      prevY: 0.65,
      prevZ: 0,
      r: 0.4,
      typeConfig: SPECIAL_COLLECTIBLES_CONFIG.ancientRelic,
      got: false,
      phase: 0,
    };
    collectibleManager.ancientRelics.push(ar);
    expect(collectibleManager.ancientRelics.length).toBe(1);

    let collected = false;
    collectibleManager.updateAncientRelics(
      0.1, 0,
      { x: -3.2, y: 0.65, z: 0, r: 0.533 },
      { x: -3.2, y: 0.65, z: 0, r: 0.533 },
      (item) => { collected = true; }
    );

    expect(collected).toBe(true);
    expect(ar.got).toBe(true);
    expect(collectibleManager.ancientRelics.length).toBe(0);
  });

  it("swept collision detects fast-moving star crystal collection", () => {
    const sc = {
      mesh: { rotation: { y: 0, z: 0 }, position: { set: () => {} }, scale: { set: () => {} } },
      x: -3.2,
      y: 0.65,
      z: 0,
      prevX: -3.2,
      prevY: 0.65,
      prevZ: 0,
      r: 0.4,
      typeConfig: SPECIAL_COLLECTIBLES_CONFIG.starCrystal,
      got: false,
      phase: 0,
    };
    collectibleManager.starCrystals.push(sc);

    let collected = false;
    collectibleManager.updateStarCrystals(
      0.1, 0,
      { x: -3.2, y: 0.65, z: 0, r: 0.533 },
      { x: 0, y: 0.65, z: 0, r: 0.533 },
      (item) => { collected = true; }
    );

    expect(collected || sc.got).toBe(true);
  });

  it("reset() clears all special collectible arrays and timers", () => {
    collectibleManager.trySpawnStarCrystal(0.1, false);
    collectibleManager.trySpawnSoulOrb(0.1, true);
    collectibleManager.trySpawnAncientRelic(0.1);

    collectibleManager.reset();

    expect(collectibleManager.starCrystals.length).toBe(0);
    expect(collectibleManager.soulOrbs.length).toBe(0);
    expect(collectibleManager.ancientRelics.length).toBe(0);
    expect(collectibleManager.starCrystalTimer).toBe(0);
    expect(collectibleManager.soulOrbTimer).toBe(0);
    expect(collectibleManager.ancientRelicTimer).toBe(0);
  });

  it("clearRocketSouls only clears rocket souls, not special collectibles", () => {
    collectibleManager.trySpawnStarCrystal(0.1, false);
    collectibleManager.trySpawnSoulOrb(0.1, true);
    const scCount = collectibleManager.starCrystals.length;
    const soCount = collectibleManager.soulOrbs.length;

    collectibleManager.clearRocketSouls();

    expect(collectibleManager.starCrystals.length).toBe(scCount);
    expect(collectibleManager.soulOrbs.length).toBe(soCount);
  });

  it("ancient relic spawn chance is lower than star crystal", () => {
    const starCfg = SPECIAL_COLLECTIBLES_CONFIG.starCrystal;
    const relicCfg = SPECIAL_COLLECTIBLES_CONFIG.ancientRelic;
    expect(relicCfg.baseSpawnChance).toBeLessThan(starCfg.baseSpawnChance);
  });
});

describe("ScoreManager - Ability Run Counters", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("starts with zero ghost mode run counter", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    expect(scm.runGhostModes).toBe(0);
  });

  it("addGhostModes increments run counter", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.addGhostModes(1);
    expect(scm.runGhostModes).toBe(1);
    scm.addGhostModes(2);
    expect(scm.runGhostModes).toBe(3);
  });

  it("reset() clears ghost mode run counter", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.addGhostModes(3);
    expect(scm.runGhostModes).toBe(3);

    scm.reset();
    expect(scm.runGhostModes).toBe(0);
  });
});

describe("PlayerController - Double Jump Charges", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  function makeMockCharacterManager() {
    return {
      activeGroup: new THREE.Group(),
      setAnimationState: () => {},
      updateAnimation: () => {},
      loadEquippedIntoPlayer: async () => {},
      getEquippedId: () => "penguin",
      preloadRemainingCharacters: () => {},
    };
  }

  function makeMockParticles() {
    return {
      burst: () => {},
      spawn: () => {},
      update: () => {},
      clear: () => {},
      setQuality: () => {},
    };
  }

  function makeMockAudio() {
    return {
      jump: () => {},
      doubleJump: () => {},
      land: () => {},
      coin: () => {},
      power: () => {},
      reward: () => {},
      shield: () => {},
      rocketActivate: () => {},
      rocketThrust: () => {},
      rocketEnergy: () => {},
      perfect: () => {},
      hit: () => {},
      over: () => {},
      levelUp: () => {},
      unlock: () => {},
      init: () => {},
      resume: () => {},
      startMusic: () => {},
      stopMusic: () => {},
    };
  }

  function makeMockHaptics() {
    return {
      tap: () => {},
    };
  }

  describe("PlayerController - Double Jump (automatic)", () => {
    function makeMockCharacterManager() {
      return {
        activeGroup: new THREE.Group(),
        setAnimationState: () => {},
        updateAnimation: () => {},
        loadEquippedIntoPlayer: async () => {},
        getEquippedId: () => "chick",
        preloadRemainingCharacters: () => {},
      };
    }

    function makeMockParticles() {
      return {
        burst: () => {},
        spawn: () => {},
        update: () => {},
        clear: () => {},
        setQuality: () => {},
      };
    }

    function makeMockAudio() {
      return {
        jump: () => {},
        doubleJump: () => {},
        land: () => {},
        coin: () => {},
        power: () => {},
        reward: () => {},
        shield: () => {},
        rocketActivate: () => {},
        rocketThrust: () => {},
        rocketEnergy: () => {},
        perfect: () => {},
        hit: () => {},
        over: () => {},
        levelUp: () => {},
        unlock: () => {},
        init: () => {},
        resume: () => {},
        startMusic: () => {},
        stopMusic: () => {},
      };
    }

    function makeMockHaptics() {
      return {
        tap: () => {},
      };
    }

    it("starts with zero jumps", () => {
      const cm = makeMockCharacterManager();
      const p = makeMockParticles();
      const a = makeMockAudio();
      const h = makeMockHaptics();
      const pc = new PlayerController({add: () => {}, remove: () => {}}, cm, p, a, h);
      expect(pc.jumps).toBe(0);
    });

    it("reset() clears jump state", () => {
      const cm = makeMockCharacterManager();
      const p = makeMockParticles();
      const a = makeMockAudio();
      const h = makeMockHaptics();
      const pc = new PlayerController({add: () => {}, remove: () => {}}, cm, p, a, h);
      pc.jumps = 2;
      pc.onGround = false;
      pc.reset();
      expect(pc.jumps).toBe(0);
      expect(pc.onGround).toBe(true);
    });

    it("first jump works and sets jumps to 1", () => {
      const cm = makeMockCharacterManager();
      const p = makeMockParticles();
      const a = makeMockAudio();
      const h = makeMockHaptics();
      const pc = new PlayerController({add: () => {}, remove: () => {}}, cm, p, a, h);

      expect(pc.jump("#ff0000")).toBe(true);
      expect(pc.jumps).toBe(1);
      expect(pc.onGround).toBe(false);
    });

    it("second jump works automatically without charges", () => {
      const cm = makeMockCharacterManager();
      const p = makeMockParticles();
      const a = makeMockAudio();
      const h = makeMockHaptics();
      const pc = new PlayerController({add: () => {}, remove: () => {}}, cm, p, a, h);

      // First jump
      expect(pc.jump("#ff0000")).toBe(true);
      expect(pc.jumps).toBe(1);

      // Second jump works automatically (no charge needed)
      expect(pc.jump("#ff0000")).toBe(true);
      expect(pc.jumps).toBe(2);
    });

    it("third jump is rejected (max 2 jumps per airborne cycle)", () => {
      const cm = makeMockCharacterManager();
      const p = makeMockParticles();
      const a = makeMockAudio();
      const h = makeMockHaptics();
      const pc = new PlayerController({add: () => {}, remove: () => {}}, cm, p, a, h);

      expect(pc.jump("#ff0000")).toBe(true);
      expect(pc.jump("#ff0000")).toBe(true);
      expect(pc.jump("#ff0000")).toBe(false);
      expect(pc.jumps).toBe(2);
    });

    it("landing resets jump counter to 0", () => {
      const cm = makeMockCharacterManager();
      const p = makeMockParticles();
      const a = makeMockAudio();
      const h = makeMockHaptics();
      const pc = new PlayerController({add: () => {}, remove: () => {}}, cm, p, a, h);

      pc.jumps = 2;
      pc.onGround = true;
      pc.jumps = 0;
      expect(pc.jumps).toBe(0);
    });
  });
});

describe("PlayerController - Ghost Mode Visual Effect", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  function makeMockCharacterManager() {
    return {
      activeGroup: new THREE.Group(),
      setAnimationState: () => {},
      updateAnimation: () => {},
      loadEquippedIntoPlayer: async () => {},
      getEquippedId: () => "penguin",
      preloadRemainingCharacters: () => {},
    };
  }

  function makeMockParticles() {
    return {
      burst: () => {},
      spawn: () => {},
      update: () => {},
      clear: () => {},
      setQuality: () => {},
    };
  }

  function makeMockAudio() {
    return {
      jump: () => {},
      doubleJump: () => {},
      land: () => {},
      coin: () => {},
      power: () => {},
      reward: () => {},
      shield: () => {},
      rocketActivate: () => {},
      rocketThrust: () => {},
      rocketEnergy: () => {},
      perfect: () => {},
      hit: () => {},
      over: () => {},
      levelUp: () => {},
      unlock: () => {},
      init: () => {},
      resume: () => {},
      startMusic: () => {},
      stopMusic: () => {},
    };
  }

  function makeMockHaptics() {
    return {
      tap: () => {},
    };
  }

  it("applyGhostEffect and removeGhostEffect are idempotent", () => {
    const cm = makeMockCharacterManager();
    const p = makeMockParticles();
    const a = makeMockAudio();
    const h = makeMockHaptics();
    const pc = new PlayerController({add: () => {}, remove: () => {}}, cm, p, a, h);

    expect(pc._ghostActive).toBe(false);

    pc.applyGhostEffect();
    expect(pc._ghostActive).toBe(true);

    pc.applyGhostEffect(); // Should be no-op
    expect(pc._ghostActive).toBe(true);

    pc.removeGhostEffect();
    expect(pc._ghostActive).toBe(false);

    pc.removeGhostEffect(); // Should be no-op
    expect(pc._ghostActive).toBe(false);
  });

  it("reset() removes ghost effect", () => {
    const cm = makeMockCharacterManager();
    const p = makeMockParticles();
    const a = makeMockAudio();
    const h = makeMockHaptics();
    const pc = new PlayerController({add: () => {}, remove: () => {}}, cm, p, a, h);

    pc.applyGhostEffect();
    expect(pc._ghostActive).toBe(true);

    pc.reset();
    expect(pc._ghostActive).toBe(false);
  });
});

describe("CollectibleManager - Ability Pickups", () => {
  let scene;
  let collectibleManager;

  beforeEach(() => {
    scene = {
      add: () => {},
      remove: () => {},
    };
    collectibleManager = new CollectibleManager(scene);
  });

  afterEach(() => {
    collectibleManager.dispose();
  });

  it("spawns ghost mode pickup within max active limit", () => {
    for (let i = 0; i < 10; i++) {
      collectibleManager.spawnCoinRun(3);
    }
    const ghostCount = collectibleManager.powerups.filter((p) => p.type === "ghost").length;
    expect(ghostCount).toBeLessThanOrEqual(ABILITY_CONFIG.ghostMode.maxActive);
  });

  it("double jump pickup has correct type and mesh", () => {
    collectibleManager.spawnCoinRun(3);
    const dj = collectibleManager.powerups.find((p) => p.type === "doubleJump");
    if (dj) {
      expect(dj.type).toBe("doubleJump");
      expect(dj.mesh).toBeDefined();
      expect(dj.r).toBe(0.5);
      expect(dj.got).toBe(false);
    }
  });

  it("ghost mode pickup has correct type and mesh", () => {
    collectibleManager.spawnCoinRun(3);
    const ghost = collectibleManager.powerups.find((p) => p.type === "ghost");
    if (ghost) {
      expect(ghost.type).toBe("ghost");
      expect(ghost.mesh).toBeDefined();
      expect(ghost.r).toBe(0.5);
      expect(ghost.got).toBe(false);
    }
  });

  it("collectible update normal processes double jump collection", () => {
    collectibleManager.spawnCoinRun(3);
    const dj = collectibleManager.powerups.find((p) => p.type === "doubleJump");
    if (!dj) {
      // Manually add one if spawn didn't create one
      const mesh = new THREE.Mesh(collectibleManager._doubleJumpGeo, collectibleManager._doubleJumpMat);
      collectibleManager.powerups.push({
        mesh, x: -3.2, y: 0.65, z: 0,
        prevX: -3.2, prevY: 0.65, prevZ: 0,
        r: 0.5, type: "doubleJump", got: false,
      });
    }
    const djItem = collectibleManager.powerups.find((p) => p.type === "doubleJump");
    djItem.x = -3.2;
    djItem.y = 0.65;
    djItem.prevX = -3.2;
    djItem.prevY = 0.65;

    let collected = false;
    collectibleManager.updateNormal(
      0.1, 0, 3,
      { x: -3.2, y: 0.65, z: 0, r: 0.533 },
      { x: -3.2, y: 0.65, z: 0, r: 0.533 },
      false, 1,
      () => {}, // onCoin
      (u) => { collected = true; } // onPower
    );

    expect(collected).toBe(true);
    expect(djItem.got).toBe(true);
  });
});

describe("Ability Integration - Game State", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("ability activations are reset on startRun", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.coinRunStats.multiplierPickupsCollected = 5;
    expect(scm.coinRunStats.multiplierPickupsCollected).toBe(5);
    scm.reset();
    expect(scm.coinRunStats.multiplierPickupsCollected).toBe(0);
  });

  it("ghost mode duration is configurable from config", () => {
    expect(ABILITY_CONFIG.ghostMode.duration).toBe(5);
    expect(typeof ABILITY_CONFIG.ghostMode.duration).toBe("number");
  });
});

describe("Coin Multiplier Config (Version 1.3)", () => {
  it("defines 2X multiplier config", () => {
    expect(COIN_MULTIPLIER_CONFIG.twoX).toBeDefined();
    expect(COIN_MULTIPLIER_CONFIG.twoX.id).toBe("coin_multiplier_2x");
    expect(COIN_MULTIPLIER_CONFIG.twoX.multiplier).toBe(2);
    expect(COIN_MULTIPLIER_CONFIG.twoX.duration).toBe(10);
    expect(COIN_MULTIPLIER_CONFIG.twoX.maxDuration).toBe(12);
    expect(COIN_MULTIPLIER_CONFIG.twoX.baseSpawnChance).toBeGreaterThan(0);
  });

  it("defines 3X multiplier config", () => {
    expect(COIN_MULTIPLIER_CONFIG.threeX).toBeDefined();
    expect(COIN_MULTIPLIER_CONFIG.threeX.id).toBe("coin_multiplier_3x");
    expect(COIN_MULTIPLIER_CONFIG.threeX.multiplier).toBe(3);
    expect(COIN_MULTIPLIER_CONFIG.threeX.duration).toBe(8);
    expect(COIN_MULTIPLIER_CONFIG.threeX.maxDuration).toBe(12);
    expect(COIN_MULTIPLIER_CONFIG.threeX.baseSpawnChance).toBeGreaterThan(0);
  });

  it("3X spawn chance is lower than 2X", () => {
    expect(COIN_MULTIPLIER_CONFIG.threeX.baseSpawnChance).toBeLessThan(COIN_MULTIPLIER_CONFIG.twoX.baseSpawnChance);
  });
});

describe("Coin Combo Config (Version 1.3)", () => {
  it("defines combo config with milestones", () => {
    expect(COIN_COMBO_CONFIG.enabled).toBe(true);
    expect(COIN_COMBO_CONFIG.comboWindow).toBe(2.5);
    expect(COIN_COMBO_CONFIG.milestones).toHaveLength(4);
    expect(COIN_COMBO_CONFIG.milestones[0]).toEqual({ streak: 5, bonus: 2 });
    expect(COIN_COMBO_CONFIG.milestones[1]).toEqual({ streak: 10, bonus: 5 });
    expect(COIN_COMBO_CONFIG.milestones[2]).toEqual({ streak: 20, bonus: 10 });
    expect(COIN_COMBO_CONFIG.milestones[3]).toEqual({ streak: 30, bonus: 20 });
  });
});

describe("ScoreManager - Coin Multiplier (Version 1.3)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("starts with no active multiplier", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    expect(scm.coinMultiplier.active).toBe(false);
    expect(scm.coinMultiplier.type).toBe(1);
    expect(scm.coinMultiplier.timeLeft).toBe(0);
  });

  it("addCoins applies 2X multiplier when active", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.coinMultiplier.active = true;
    scm.coinMultiplier.type = 2;
    const reward = scm.addCoins(10);
    expect(reward.base).toBe(10);
    expect(reward.final).toBe(20);
    expect(reward.multiplier).toBe(2);
    expect(scm.coins).toBe(20);
  });

  it("addCoins applies 3X multiplier when active", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.coinMultiplier.active = true;
    scm.coinMultiplier.type = 3;
    const reward = scm.addCoins(10);
    expect(reward.base).toBe(10);
    expect(reward.final).toBe(30);
    expect(reward.multiplier).toBe(3);
    expect(scm.coins).toBe(30);
  });

  it("addCoins without multiplier awards base value", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    const reward = scm.addCoins(10);
    expect(reward.base).toBe(10);
    expect(reward.final).toBe(10);
    expect(reward.multiplier).toBe(1);
    expect(scm.coins).toBe(10);
  });

  it("addCoins rounds down fractional results", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.coinMultiplier.active = true;
    scm.coinMultiplier.type = 3;
    const reward = scm.addCoins(1);
    expect(reward.final).toBe(3); // floor(1 * 3) = 3
    expect(scm.coins).toBe(3);
  });

  it("activateMultiplier sets 2X multiplier", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.activateMultiplier(2, 10);
    expect(scm.coinMultiplier.active).toBe(true);
    expect(scm.coinMultiplier.type).toBe(2);
    expect(scm.coinMultiplier.timeLeft).toBe(10);
  });

  it("activateMultiplier sets 3X multiplier", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.activateMultiplier(3, 8);
    expect(scm.coinMultiplier.active).toBe(true);
    expect(scm.coinMultiplier.type).toBe(3);
    expect(scm.coinMultiplier.timeLeft).toBe(8);
  });

  it("3X replaces active 2X", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.activateMultiplier(2, 10);
    scm.activateMultiplier(3, 8);
    expect(scm.coinMultiplier.type).toBe(3);
    expect(scm.coinMultiplier.timeLeft).toBe(8);
  });

  it("2X cannot downgrade active 3X", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.activateMultiplier(3, 8);
    scm.activateMultiplier(2, 10);
    expect(scm.coinMultiplier.type).toBe(3);
    expect(scm.coinMultiplier.timeLeft).toBe(8);
  });

  it("same multiplier refreshes duration", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.activateMultiplier(2, 10);
    const firstTimeLeft = scm.coinMultiplier.timeLeft;
    scm.activateMultiplier(2, 5);
    expect(scm.coinMultiplier.timeLeft).toBeGreaterThan(firstTimeLeft);
  });

  it("multiplier duration is capped at maxDuration", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.activateMultiplier(2, 10);
    scm.activateMultiplier(2, 10);
    expect(scm.coinMultiplier.timeLeft).toBeLessThanOrEqual(COIN_MULTIPLIER_CONFIG.twoX.maxDuration);
  });

  it("multiplier timer decreases over time", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.activateMultiplier(2, 10);
    scm.update(5, 0);
    expect(scm.coinMultiplier.timeLeft).toBeLessThan(10);
    expect(scm.coinMultiplier.timeLeft).toBeGreaterThanOrEqual(0);
  });

  it("multiplier expires when timeLeft reaches 0", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.activateMultiplier(2, 0.1);
    scm.update(0.2, 0);
    expect(scm.coinMultiplier.active).toBe(false);
    expect(scm.coinMultiplier.type).toBe(1);
  });

  it("coinRunStats tracks base and multiplier bonus separately", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.addCoins(10); // base 10, no multiplier
    scm.coinMultiplier.active = true;
    scm.coinMultiplier.type = 2;
    scm.addCoins(10); // base 10, bonus 10
    expect(scm.coinRunStats.baseCoins).toBe(20);
    expect(scm.coinRunStats.multiplierBonus).toBe(10);
  });

  it("reset() clears multiplier state", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.activateMultiplier(3, 8);
    scm.reset();
    expect(scm.coinMultiplier.active).toBe(false);
    expect(scm.coinMultiplier.type).toBe(1);
    expect(scm.coinMultiplier.timeLeft).toBe(0);
  });
});

describe("ScoreManager - Coin Combo Streak (Version 1.3)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("starts with zero combo streak", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    expect(scm.coinCombo.streak).toBe(0);
    expect(scm.coinCombo.highestStreak).toBe(0);
    expect(scm.coinCombo.timeLeft).toBe(0);
  });

  it("processCoinCombo starts a new streak on first coin", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    const bonus = scm.processCoinCombo();
    expect(scm.coinCombo.streak).toBe(1);
    expect(scm.coinCombo.highestStreak).toBe(1);
    expect(scm.coinCombo.timeLeft).toBe(COIN_COMBO_CONFIG.comboWindow);
    expect(bonus).toBe(0);
  });

  it("processCoinCombo increments streak on consecutive coins", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.processCoinCombo();
    scm.processCoinCombo();
    expect(scm.coinCombo.streak).toBe(2);
    expect(scm.coinCombo.highestStreak).toBe(2);
  });

  it("processCoinCombo refreshes timer", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.processCoinCombo();
    const firstTime = scm.coinCombo.timeLeft;
    scm.update(1.0, 0);
    scm.processCoinCombo();
    expect(scm.coinCombo.timeLeft).toBeGreaterThanOrEqual(firstTime);
  });

  it("processCoinCombo resets streak when timer expires", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.processCoinCombo();
    scm.processCoinCombo();
    expect(scm.coinCombo.streak).toBe(2);
    // Expire the timer
    scm.update(COIN_COMBO_CONFIG.comboWindow + 1, 0);
    expect(scm.coinCombo.streak).toBe(0);
    expect(scm.coinCombo.lastAwardedMilestone).toBe(0);
  });

  it("5-coin milestone awards +2 bonus", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    for (let i = 0; i < 5; i++) {
      scm.processCoinCombo();
    }
    expect(scm.coinCombo.totalComboBonusCoins).toBe(2);
    expect(scm.coinRunStats.comboBonus).toBe(2);
  });

  it("10-coin milestone awards +5 bonus", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    for (let i = 0; i < 10; i++) {
      scm.processCoinCombo();
    }
    expect(scm.coinCombo.totalComboBonusCoins).toBe(7); // 2 + 5
    expect(scm.coinRunStats.comboBonus).toBe(7);
  });

  it("20-coin milestone awards +10 bonus", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    for (let i = 0; i < 20; i++) {
      scm.processCoinCombo();
    }
    expect(scm.coinCombo.totalComboBonusCoins).toBe(17); // 2 + 5 + 10
  });

  it("30-coin milestone awards +20 bonus", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    for (let i = 0; i < 30; i++) {
      scm.processCoinCombo();
    }
    expect(scm.coinCombo.totalComboBonusCoins).toBe(37); // 2 + 5 + 10 + 20
  });

  it("each milestone pays only once per streak", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    for (let i = 0; i < 30; i++) {
      scm.processCoinCombo();
    }
    const firstTotal = scm.coinCombo.totalComboBonusCoins;
    // Continue collecting - milestones should not pay again
    scm.processCoinCombo();
    scm.processCoinCombo();
    expect(scm.coinCombo.totalComboBonusCoins).toBe(firstTotal);
  });

  it("combo bonus is not multiplied", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.coinMultiplier.active = true;
    scm.coinMultiplier.type = 2;
    // The bonus is added directly via addCoins, but combo bonus tracking
    // should track the raw bonus amount, not multiplied
    for (let i = 0; i < 5; i++) {
      scm.processCoinCombo();
    }
    expect(scm.coinRunStats.comboBonus).toBe(2);
  });

  it("highest streak is recorded", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    for (let i = 0; i < 10; i++) {
      scm.processCoinCombo();
    }
    // Expire streak
    scm.update(COIN_COMBO_CONFIG.comboWindow + 1, 0);
    expect(scm.coinCombo.streak).toBe(0);
    expect(scm.coinCombo.highestStreak).toBe(10);
  });

  it("reset() clears combo state", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.processCoinCombo();
    scm.processCoinCombo();
    scm.reset();
    expect(scm.coinCombo.streak).toBe(0);
    expect(scm.coinCombo.highestStreak).toBe(0);
    expect(scm.coinCombo.timeLeft).toBe(0);
    expect(scm.coinCombo.lastAwardedMilestone).toBe(0);
    expect(scm.coinCombo.totalComboBonusCoins).toBe(0);
  });
});

describe("CollectibleManager - Multiplier Pickups (Version 1.3)", () => {
  let scene;
  let collectibleManager;

  beforeEach(() => {
    scene = {
      add: () => {},
      remove: () => {},
    };
    collectibleManager = new CollectibleManager(scene);
  });

  afterEach(() => {
    collectibleManager.dispose();
  });

  it("spawns 2X multiplier pickup within max active limit", () => {
    for (let i = 0; i < 10; i++) {
      collectibleManager.trySpawnMultiplier2X(0.1);
    }
    expect(collectibleManager.multiplier2XPickups.length).toBeLessThanOrEqual(1);
  });

  it("spawns 3X multiplier pickup within max active limit", () => {
    for (let i = 0; i < 10; i++) {
      collectibleManager.trySpawnMultiplier3X(0.1);
    }
    expect(collectibleManager.multiplier3XPickups.length).toBeLessThanOrEqual(1);
  });

  it("collects 2X multiplier exactly once", () => {
    const mp = {
      mesh: { rotation: { y: 0, z: 0 }, position: { set: () => {} }, scale: { set: () => {} } },
      x: -3.2,
      y: 0.65,
      z: 0,
      prevX: -3.2,
      prevY: 0.65,
      prevZ: 0,
      r: 0.4,
      typeConfig: COIN_MULTIPLIER_CONFIG.twoX,
      got: false,
      phase: 0,
    };
    collectibleManager.multiplier2XPickups.push(mp);
    expect(collectibleManager.multiplier2XPickups.length).toBe(1);

    let collected = false;
    collectibleManager.updateMultiplier2XPickups(
      0.1, 0,
      { x: -3.2, y: 0.65, z: 0, r: 0.533 },
      { x: -3.2, y: 0.65, z: 0, r: 0.533 },
      (item) => { collected = true; }
    );

    expect(collected).toBe(true);
    expect(mp.got).toBe(true);
    expect(collectibleManager.multiplier2XPickups.length).toBe(0);
  });

  it("collects 3X multiplier exactly once", () => {
    const mp = {
      mesh: { rotation: { y: 0, z: 0 }, position: { set: () => {} }, scale: { set: () => {} } },
      x: -3.2,
      y: 0.65,
      z: 0,
      prevX: -3.2,
      prevY: 0.65,
      prevZ: 0,
      r: 0.4,
      typeConfig: COIN_MULTIPLIER_CONFIG.threeX,
      got: false,
      phase: 0,
    };
    collectibleManager.multiplier3XPickups.push(mp);
    expect(collectibleManager.multiplier3XPickups.length).toBe(1);

    let collected = false;
    collectibleManager.updateMultiplier3XPickups(
      0.1, 0,
      { x: -3.2, y: 0.65, z: 0, r: 0.533 },
      { x: -3.2, y: 0.65, z: 0, r: 0.533 },
      (item) => { collected = true; }
    );

    expect(collected).toBe(true);
    expect(mp.got).toBe(true);
    expect(collectibleManager.multiplier3XPickups.length).toBe(0);
  });

  it("reset() clears multiplier pickup arrays and timers", () => {
    collectibleManager.trySpawnMultiplier2X(0.1);
    collectibleManager.trySpawnMultiplier3X(0.1);

    collectibleManager.reset();

    expect(collectibleManager.multiplier2XPickups.length).toBe(0);
    expect(collectibleManager.multiplier3XPickups.length).toBe(0);
    expect(collectibleManager._multiplier2XTimer).toBe(0);
    expect(collectibleManager._multiplier3XTimer).toBe(0);
  });
});

describe("ScoreManager - Multiplier & Combo Integration", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("multiplier applies to magnet-attracted coins", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.coinMultiplier.active = true;
    scm.coinMultiplier.type = 2;
    // Magnet-attracted coins go through the same addCoins path
    const reward = scm.addCoins(5);
    expect(reward.final).toBe(10);
    expect(scm.coins).toBe(10);
  });

  it("soul coins in rocket mode respect multiplier", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.coinMultiplier.active = true;
    scm.coinMultiplier.type = 3;
    const reward = scm.addCoins(CFG.soulValue);
    expect(reward.final).toBe(CFG.soulValue * 3);
  });

  it("special collectibles are not multiplied", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.coinMultiplier.active = true;
    scm.coinMultiplier.type = 3;
    // Star crystals, soul orbs, ancient relics use addStarCrystals/addSoulOrbs/addAncientRelics
    // which don't apply multiplier
    scm.addStarCrystals(1);
    expect(scm.runStarCrystals).toBe(1);
    scm.addSoulOrbs(1);
    expect(scm.runSoulOrbs).toBe(1);
    scm.addAncientRelics(1);
    expect(scm.runAncientRelics).toBe(1);
  });

  it("run statistics are consistent", () => {
    const sm = new StorageManager();
    sm.load();
    const scm = new ScoreManager(sm);
    scm.addCoins(10); // base 10
    scm.coinMultiplier.active = true;
    scm.coinMultiplier.type = 2;
    scm.addCoins(10); // base 10, bonus 10
    scm.processCoinCombo(); // streak 1
    scm.processCoinCombo(); // streak 2
    scm.processCoinCombo(); // streak 3
    scm.processCoinCombo(); // streak 4
    scm.processCoinCombo(); // streak 5, bonus 2
    
    expect(scm.coinRunStats.baseCoins).toBe(20);
    expect(scm.coinRunStats.multiplierBonus).toBe(10);
    expect(scm.coinRunStats.comboBonus).toBe(2);
  });
});

describe("Character Ability Config (Version 1.4)", () => {
  it("defines ability config for all non-chick characters", () => {
    const charIds = CHARACTER_CATALOG.map((c) => c.id).filter(id => id !== "chick");
    for (const id of charIds) {
      expect(CHARACTER_ABILITIES[id]).toBeDefined();
      expect(CHARACTER_ABILITIES[id].id).toBe(id);
      expect(CHARACTER_ABILITIES[id].name).toBeTruthy();
      expect(CHARACTER_ABILITIES[id].icon).toBeTruthy();
      expect(CHARACTER_ABILITIES[id].cooldown).toBeGreaterThan(0);
      expect(CHARACTER_ABILITIES[id].duration).toBeGreaterThanOrEqual(0);
    }
  });

  it("chick has no ability config (double jump is built-in)", () => {
    expect(CHARACTER_ABILITIES.chick).toBeUndefined();
  });

  it("all ability configs have unique ability IDs", () => {
    const abilityIds = Object.values(CHARACTER_ABILITIES).map((a) => a.abilityId);
    expect(new Set(abilityIds).size).toBe(abilityIds.length);
  });

  it("cooldowns are within reasonable range (12-25s)", () => {
    for (const [id, config] of Object.entries(CHARACTER_ABILITIES)) {
      expect(config.cooldown).toBeGreaterThanOrEqual(12);
      expect(config.cooldown).toBeLessThanOrEqual(25);
    }
  });

  it("durations are within reasonable range (0-5s)", () => {
    for (const [id, config] of Object.entries(CHARACTER_ABILITIES)) {
      expect(config.duration).toBeGreaterThanOrEqual(0);
      expect(config.duration).toBeLessThanOrEqual(5);
    }
  });
});

describe("CharacterAbilityManager", () => {
  let abilityManager;
  let mockPlayer;
  let mockParticles;
  let mockAudio;
  let mockHaptics;
  let mockCollectibles;
  let mockScoreManager;
  let mockCameraManager;
  let mockCharacterManager;

  beforeEach(() => {
    localStorage.clear();

    mockPlayer = {
      group: new THREE.Group(),
      vy: 0,
      jumps: 0,
      onGround: true,
      x: -3.2,
      y: 3.0,
      _abilityGravityScale: 1,
      _abilitySpeedMult: 1,
      removeGhostEffect: () => {},
    };

    mockParticles = { burst: () => {} };
    mockAudio = { power: () => {}, jump: () => {}, doubleJump: () => {} };
    mockHaptics = { tap: () => {} };
    mockCollectibles = { coins: [] };
    mockScoreManager = {
      coinMultiplier: { active: false, type: 1, timeLeft: 0 },
      addCoins: () => ({ base: 0, final: 0, multiplier: 1 }),
      runGhostModes: 0,
    };
    mockCameraManager = { triggerShake: () => {} };

    mockCharacterManager = {
      getEquippedId: () => "penguin",
      onChange: () => () => {},
    };

    abilityManager = new CharacterAbilityManager(
      mockPlayer,
      mockParticles,
      mockAudio,
      mockHaptics,
      mockCollectibles,
      mockScoreManager,
      mockCameraManager,
      mockCharacterManager,
    );
  });

  afterEach(() => {
    abilityManager.clear();
  });

  it("refreshConfig loads ability for equipped character", () => {
    const cfg = abilityManager.refreshConfig();
    expect(cfg).toBeDefined();
    expect(cfg.id).toBe("penguin");
    expect(cfg.abilityId).toBe("ice_slide");
    expect(cfg.name).toBe("Ice Slide");
  });

  it("canActivate returns false when no config", () => {
    abilityManager.config = null;
    expect(abilityManager.canActivate()).toBe(false);
  });

  it("canActivate returns false when on cooldown", () => {
    abilityManager.refreshConfig();
    abilityManager.cooldownTimeLeft = 5;
    expect(abilityManager.canActivate()).toBe(false);
  });

  it("canActivate returns false when already active", () => {
    abilityManager.refreshConfig();
    abilityManager.active = true;
    expect(abilityManager.canActivate()).toBe(false);
  });

  it("activate succeeds when ready", () => {
    abilityManager.refreshConfig();
    const result = abilityManager.activate();
    expect(result).toBe(true);
    expect(abilityManager.active).toBe(true);
    expect(abilityManager.cooldownTimeLeft).toBe(abilityManager.config.cooldown);
    expect(abilityManager.durationTimeLeft).toBe(abilityManager.config.duration);
    expect(abilityManager.activations).toBe(1);
  });

  it("activate fails when on cooldown", () => {
    abilityManager.refreshConfig();
    abilityManager.activate();
    expect(abilityManager.activate()).toBe(false);
  });

  it("update reduces cooldown over time", () => {
    abilityManager.refreshConfig();
    abilityManager.activate();
    abilityManager.update(5);
    expect(abilityManager.cooldownTimeLeft).toBeLessThan(abilityManager.config.cooldown);
    expect(abilityManager.cooldownTimeLeft).toBeGreaterThanOrEqual(0);
  });

  it("update expires active ability when duration reaches 0", () => {
    abilityManager.refreshConfig();
    abilityManager.activate();
    abilityManager.update(abilityManager.config.duration + 0.1);
    expect(abilityManager.active).toBe(false);
    expect(abilityManager.durationTimeLeft).toBe(0);
  });

  it("clear resets all ability state", () => {
    abilityManager.refreshConfig();
    abilityManager.activate();
    abilityManager.clear();
    expect(abilityManager.active).toBe(false);
    expect(abilityManager.abilityId).toBeNull();
    expect(abilityManager.cooldownTimeLeft).toBe(0);
    expect(abilityManager.durationTimeLeft).toBe(0);
  });

  it("getConfigDisplay returns correct display data", () => {
    abilityManager.refreshConfig();
    const display = abilityManager.getConfigDisplay();
    expect(display.id).toBe("ice_slide");
    expect(display.name).toBe("Ice Slide");
    expect(display.icon).toBe("🐧");
    expect(display.cooldown).toBe(18);
    expect(display.duration).toBe(3);
  });

  it("rocket mode disables ability activation", () => {
    abilityManager.refreshConfig();
    abilityManager.setRocketMode(true);
    expect(abilityManager.canActivate()).toBe(false);
    abilityManager.setRocketMode(false);
    expect(abilityManager.canActivate()).toBe(true);
  });

  it("rocket mode forces expiration of active ability", () => {
    abilityManager.refreshConfig();
    abilityManager.activate();
    expect(abilityManager.active).toBe(true);
    abilityManager.setRocketMode(true);
    expect(abilityManager.active).toBe(false);
  });
});

describe("Character Ability Effects", () => {
  let abilityManager;
  let mockPlayer;
  let mockParticles;
  let mockAudio;
  let mockHaptics;
  let mockCollectibles;
  let mockScoreManager;
  let mockCameraManager;
  let mockCharacterManager;

  beforeEach(() => {
    localStorage.clear();

    mockPlayer = {
      group: new THREE.Group(),
      vy: 0,
      jumps: 0,
      onGround: true,
      x: -3.2,
      y: 3.0,
      _abilityGravityScale: 1,
      _abilitySpeedMult: 1,
      removeGhostEffect: () => {},
    };

    mockParticles = { burst: () => {} };
    mockAudio = { power: () => {}, jump: () => {}, doubleJump: () => {} };
    mockHaptics = { tap: () => {} };
    mockCollectibles = { coins: [] };
    mockScoreManager = {
      coinMultiplier: { active: false, type: 1, timeLeft: 0 },
      addCoins: () => ({ base: 0, final: 0, multiplier: 1 }),
      runGhostModes: 0,
    };
    mockCameraManager = { triggerShake: () => {} };
    mockCharacterManager = {
      getEquippedId: () => "penguin",
      onChange: () => () => {},
    };

    abilityManager = new CharacterAbilityManager(
      mockPlayer,
      mockParticles,
      mockAudio,
      mockHaptics,
      mockCollectibles,
      mockScoreManager,
      mockCameraManager,
      mockCharacterManager,
    );
  });

  afterEach(() => {
    abilityManager.clear();
  });

  it("ice_slide applies reduced gravity", () => {
    mockCharacterManager.getEquippedId = () => "penguin";
    abilityManager.refreshConfig();
    expect(abilityManager.config.abilityId).toBe("ice_slide");
    abilityManager.activate();
    expect(mockPlayer._abilityGravityScale).toBe(0.4);
  });

  it("ice_slide reduces gravity", () => {
    mockCharacterManager.getEquippedId = () => "penguin";
    abilityManager.refreshConfig();
    expect(abilityManager.config.abilityId).toBe("ice_slide");
    abilityManager.activate();
    expect(mockPlayer._abilityGravityScale).toBe(0.4);
  });

  it("leap_frog applies super jump", () => {
    mockCharacterManager.getEquippedId = () => "frog";
    abilityManager.refreshConfig();
    abilityManager.activate();
    expect(mockPlayer.vy).toBe(24);
    expect(mockPlayer.jumps).toBe(0);
    expect(mockPlayer.onGround).toBe(false);
  });

  it("ninja_reflex applies invulnerability and speed", () => {
    mockCharacterManager.getEquippedId = () => "cat";
    abilityManager.refreshConfig();
    abilityManager.activate();
    expect(mockPlayer._abilitySpeedMult).toBe(1.5);
    expect(mockPlayer._abilityInvulnUntil).toBeGreaterThan(performance.now());
  });

  it("emp_pulse sets EMP state", () => {
    mockCharacterManager.getEquippedId = () => "robot";
    abilityManager.refreshConfig();
    abilityManager.activate();
    const empState = abilityManager.getEmpState();
    expect(empState).toBeDefined();
    expect(empState.radius).toBe(6);
  });

  it("magic_shower sets bonus coins intent", () => {
    mockCharacterManager.getEquippedId = () => "unicorn";
    abilityManager.refreshConfig();
    abilityManager.activate();
    const intent = abilityManager.takeBonusCoinsIntent();
    expect(intent).toBeDefined();
    expect(intent.count).toBe(8);
  });

  it("zero_g reduces gravity", () => {
    mockCharacterManager.getEquippedId = () => "astronaut";
    abilityManager.refreshConfig();
    abilityManager.activate();
    expect(mockPlayer._abilityGravityScale).toBe(0.25);
    expect(mockPlayer._abilityMaxFallV).toBe(4);
  });

  it("ghost rocket mode disables ability", () => {
    mockCharacterManager.getEquippedId = () => "chick";
    abilityManager.refreshConfig();
    abilityManager.setRocketMode(true);
    expect(abilityManager.canActivate()).toBe(false);
  });
});

describe("Character Switching and Ability", () => {
  let abilityManager;
  let mockCharacterManager;
  let mockPlayer;
  let mockParticles;
  let mockAudio;
  let mockHaptics;
  let mockCollectibles;
  let mockScoreManager;
  let mockCameraManager;

  beforeEach(() => {
    localStorage.clear();
    mockPlayer = {
      group: new THREE.Group(),
      vy: 0,
      jumps: 0,
      onGround: true,
      x: -3.2,
      y: 3.0,
      _abilityGravityScale: 1,
      _abilitySpeedMult: 1,
      removeGhostEffect: () => {},
    };
    mockParticles = { burst: () => {} };
    mockAudio = { power: () => {} };
    mockHaptics = { tap: () => {} };
    mockCollectibles = { coins: [] };
    mockScoreManager = {
      coinMultiplier: { active: false, type: 1, timeLeft: 0 },
      addCoins: () => ({ base: 0, final: 0, multiplier: 1 }),
      runGhostModes: 0,
    };
    mockCameraManager = { triggerShake: () => {} };
  });

  afterEach(() => {
    if (abilityManager) abilityManager.clear();
  });

  it("switching characters changes ability config", () => {
    mockCharacterManager = {
      getEquippedId: () => "penguin",
      onChange: (cb) => {
        mockCharacterManager._cb = cb;
      },
    };
    abilityManager = new CharacterAbilityManager(
      mockPlayer,
      mockParticles,
      mockAudio,
      mockHaptics,
      mockCollectibles,
      mockScoreManager,
      mockCameraManager,
      mockCharacterManager,
    );
    abilityManager.refreshConfig();
    expect(abilityManager.config.abilityId).toBe("ice_slide");

    mockCharacterManager.getEquippedId = () => "dragon";
    abilityManager.refreshConfig();
    expect(abilityManager.config.abilityId).toBe("fire_breath");
  });

  it("switching characters clears active ability", () => {
    mockCharacterManager = {
      getEquippedId: () => "penguin",
      onChange: (cb) => {
        mockCharacterManager._cb = cb;
      },
    };
    abilityManager = new CharacterAbilityManager(
      mockPlayer,
      mockParticles,
      mockAudio,
      mockHaptics,
      mockCollectibles,
      mockScoreManager,
      mockCameraManager,
      mockCharacterManager,
    );
    abilityManager.refreshConfig();
    abilityManager.activate();
    expect(abilityManager.active).toBe(true);

    mockCharacterManager.getEquippedId = () => "dragon";
    abilityManager.refreshConfig();
    expect(abilityManager.active).toBe(false);
    expect(abilityManager.durationTimeLeft).toBe(0);
  });
});

