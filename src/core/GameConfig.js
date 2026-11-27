/**
 * Central game configuration, quality presets, and progression tables.
 */

// ─── Four selectable game-speed / difficulty modes ───────────────────────────
// Each mode's multipliers are applied on top of CFG base values:
//   effectiveBaseSpeed   = CFG.baseSpeed  * baseSpeedMult
//   effectiveSpeedGrowth = CFG.speedGrowth* accelerationMult
//   effectiveMaxSpeed    = CFG.maxSpeed   * maxSpeedMult
//   obstacle spawn rate  *= obstacleDensityMult
//   coin spawn rate      *= coinSpawnMult
export const GAME_SPEED_MODES = {
  slow: {
    label: "SLOW",
    key: "slow",
    baseSpeedMult: 0.70,
    accelerationMult: 0.60,
    maxSpeedMult: 0.80,
    obstacleDensityMult: 0.75,
    coinSpawnMult: 1.15,
    color: "#4f8cff",          // calm blue
    description: "Relaxed · Forgiving · Great for beginners",
  },
  medium: {
    label: "MEDIUM",
    key: "medium",
    baseSpeedMult: 0.90,
    accelerationMult: 0.80,
    maxSpeedMult: 1.00,
    obstacleDensityMult: 0.90,
    coinSpawnMult: 1.05,
    color: "#35d6a4",          // balanced cyan
    description: "Balanced · Moderate challenge",
  },
  high: {
    label: "HIGH",
    key: "high",
    baseSpeedMult: 1.00,
    accelerationMult: 1.00,
    maxSpeedMult: 1.00,
    obstacleDensityMult: 1.00,
    coinSpawnMult: 1.00,
    color: "#ffcf3f",          // gold
    description: "Default · Classic Sky Hopper experience",
  },
  ultraHigh: {
    label: "ULTRA HIGH",
    key: "ultraHigh",
    baseSpeedMult: 1.30,
    accelerationMult: 1.45,
    maxSpeedMult: 1.30,
    obstacleDensityMult: 1.15,
    coinSpawnMult: 0.95,
    color: "#ff5470",          // red-neon
    description: "Blazing fast · Expert only",
  },
};

export const DEFAULT_DIFFICULTY = "high";
export const DIFFICULTY_STORAGE_KEY = "skyHopper.settings.v1";

export const CFG = {
  // Normal mode 3D world units (1 unit ~= 1 meter)
  gravity: 34,
  jumpV: 14.5,
  doubleJumpV: 13.2,
  baseSpeed: 10.5,
  speedGrowth: 0.16,
  maxSpeed: 24,
  groundY: 0,
  playerX: -3.2,
  playerRadius: 0.65,
  pickupRadius: 0.70,          // ← wider pickup sphere radius for reliable collection
  lives: 3,
  coinValue: 1,
  magnetRadius: 5.5,
  powerDuration: 7,
  keysAppearAtLife: 1,
  keysForLife: 3,

  // Rocket mode (30 seconds, velocity-based flight physics)
  rocketDuration: 30,
  soulValue: 5,
  rocketPhysics: {
    gravity: -11.5, // gentle downward pull when no thrust
    ascendAcceleration: 36,
    descendAcceleration: 30,
    dragFactor: 0.92, // per-60Hz-frame damping (converted to exp(-k*dt))
    maxVelocityY: 11.5,
    minY: 0.9,
    maxY: 7.4,
  },
};

export const QUALITY_PRESETS = {
  low: {
    label: "Low",
    maxDpr: 1.0,
    shadows: false,
    shadowMapSize: 512,
    particlesMultiplier: 0.45,
    antialias: false,
    fogDensity: 0.018,
  },
  medium: {
    label: "Medium",
    maxDpr: 1.5,
    shadows: true,
    shadowMapSize: 1024,
    particlesMultiplier: 0.75,
    antialias: true,
    fogDensity: 0.014,
  },
  high: {
    label: "High",
    maxDpr: 2.0,
    shadows: true,
    shadowMapSize: 2048,
    particlesMultiplier: 1.0,
    antialias: true,
    fogDensity: 0.012,
  },
  ultra: {
    label: "Ultra",
    maxDpr: 2.5,
    shadows: true,
    shadowMapSize: 2048,
    particlesMultiplier: 1.35,
    antialias: true,
    fogDensity: 0.01,
  },
};

export const ACHIEVEMENTS = [
  { id: "first", ico: "🐣", name: "First Hop", desc: "Play your first game", test: (d) => d.totalGames >= 1 },
  { id: "score100", ico: "⭐", name: "Getting Good", desc: "Score 100 in one run", test: (d) => d.best >= 100 },
  { id: "score500", ico: "🌟", name: "Sky Master", desc: "Score 500 in one run", test: (d) => d.best >= 500 },
  { id: "coin100", ico: "🪙", name: "Coin Collector", desc: "Collect 100 coins total", test: (d) => d.totalCoins >= 100 },
  { id: "coin500", ico: "💰", name: "Rich Hopper", desc: "Collect 500 coins total", test: (d) => d.totalCoins >= 500 },
  { id: "combo10", ico: "🔥", name: "Combo King", desc: "Reach a x10 combo", test: (d) => d.maxCombo >= 10 },
  { id: "games10", ico: "🎮", name: "Dedicated", desc: "Play 10 games", test: (d) => d.totalGames >= 10 },
  { id: "skins3", ico: "🎨", name: "Fashionista", desc: "Own 3 characters", test: (d) => d.owned.length >= 3 },
  { id: "skins8", ico: "👑", name: "Collector", desc: "Own 8 characters", test: (d) => d.owned.length >= 8 },
];

export const DAILY_REWARDS = [20, 30, 40, 60, 80, 100, 150, 200];

export const SPIN_PRIZES = [
  { e: "🪙", v: 30, label: "+30 Coins" },
  { e: "⭐", v: 15, label: "+15 Bonus Coins" },
  { e: "🪙", v: 80, label: "+80 Coins" },
  { e: "💎", v: 100, label: "+100 Gem Coins" },
  { e: "🪙", v: 50, label: "+50 Coins" },
  { e: "🛡️", v: 25, label: "+25 Shield Bonus" },
  { e: "🪙", v: 120, label: "+120 Coins" },
  { e: "🪙", v: 200, label: "+200 Jackpot!" },
];

// ─── Special Collectibles Configuration (Version 1.1) ─────────────────────────
// Three new persistent collectible currencies that never affect normal coin balance.
export const SPECIAL_COLLECTIBLES_CONFIG = {
  starCrystal: {
    id: "star_crystal",
    label: "Star Crystal",
    rarity: "rare",
    emoji: "✨",
    color: 0x38bdf8,
    emissive: 0x0284c7,
    maxActive: 2,
    baseSpawnChance: 0.08,       // ~8% per coin run spawn check
    spawnIntervalMin: 4,         // seconds between spawn checks
    spawnIntervalMax: 9,
    value: 1,
  },
  soulOrb: {
    id: "soul_orb",
    label: "Soul Orb",
    rarity: "very_rare",
    emoji: "🔮",
    color: 0xc084fc,
    emissive: 0x9333ea,
    maxActive: 1,
    baseSpawnChance: 0.15,       // higher during Rocket Mode
    spawnIntervalMin: 6,         // seconds between spawn checks
    spawnIntervalMax: 12,
    value: 1,
    rocketOnly: false,           // primarily Rocket Mode but can appear rarely in normal
  },
  ancientRelic: {
    id: "ancient_relic",
    label: "Ancient Relic",
    rarity: "legendary",
    emoji: "🏺",
    color: 0xfbbf24,
    emissive: 0xca8a04,
    maxActive: 1,
    baseSpawnChance: 0.02,       // ~2% — extremely rare
    spawnIntervalMin: 15,        // seconds between spawn checks
    spawnIntervalMax: 30,
    value: 1,
  },
};

// Persistent collectible balance keys (added to StorageManager schema)
export const COLLECTIBLE_BALANCE_KEYS = ["starCrystals", "soulOrbs", "ancientRelics"];

// ─── Version 1.2: Ability Power-up Configuration ──────────────────────────────
// New ability pickups: Ghost Mode.
// These are power-up type pickups (not persistent currencies).
export const ABILITY_CONFIG = {
  ghostMode: {
    id: "ghost_mode",
    label: "Ghost Mode",
    rarity: "very_rare",
    emoji: "👻",
    color: 0xc084fc,
    emissive: 0x9333ea,
    maxActive: 1,
    baseSpawnChance: 0.04,
    spawnIntervalMin: 12,
    spawnIntervalMax: 25,
    value: 1,
    duration: 5, // seconds
    rocketOnly: false,
  },
};

// ─── Version 1.3: Coin Multiplier & Combo Configuration ──────────────────────
// Centralized configuration for coin multipliers and combo streak system.
export const COIN_MULTIPLIER_CONFIG = {
  enabled: true,
  twoX: {
    enabled: true,
    id: "coin_multiplier_2x",
    label: "2X COIN MULTIPLIER",
    rarity: "rare",
    multiplier: 2,
    emoji: "2X",
    color: 0xffd700,
    emissive: 0xff8c00,
    duration: 10, // seconds
    maxDuration: 12, // seconds cap for refresh stacking
    baseSpawnChance: 0.08,
    spawnIntervalMin: 6,
    spawnIntervalMax: 12,
  },
  threeX: {
    enabled: true,
    id: "coin_multiplier_3x",
    label: "3X COIN MULTIPLIER",
    rarity: "very_rare",
    multiplier: 3,
    emoji: "3X",
    color: 0x8a2be2,
    emissive: 0xffd700,
    duration: 8, // seconds
    maxDuration: 12, // seconds cap for refresh stacking
    baseSpawnChance: 0.02,
    spawnIntervalMin: 15,
    spawnIntervalMax: 25,
  },
};

export const COIN_COMBO_CONFIG = {
  enabled: true,
  comboWindow: 2.5, // seconds before streak resets
  milestones: [
    { streak: 5, bonus: 2 },
    { streak: 10, bonus: 5 },
    { streak: 20, bonus: 10 },
    { streak: 30, bonus: 20 },
  ],
};

// Persistent coin multiplier run-state keys (temporary, not saved across reloads)
export const COIN_MULTIPLIER_KEYS = ["coinMultiplierActive", "coinMultiplierType", "coinMultiplierTimeLeft"];
export const COIN_COMBO_KEYS = ["coinComboStreak", "coinComboHighest", "coinComboBonusCoins"];

// ─── Version 1.4: Character Special Abilities Configuration ────────────────────
// Every playable character gets a unique signature ability.
// Abilities are character-specific (NOT collectible power-ups) and are granted
// automatically when the character is equipped.
//
// Stacking policy: an ability cannot be reactivated while active or on cooldown.
// Abilities are disabled during Rocket Mode unless explicitly marked rocketSafe.
export const CHARACTER_ABILITIES = {
  penguin: {
    id: "penguin",
    abilityId: "ice_slide",
    name: "Ice Slide",
    icon: "🐧",
    category: "gravity",
    cooldown: 18,
    duration: 3,
    description: "Reduced gravity + ice trail",
    rocketSafe: false,
    params: { gravityScale: 0.4, trailColor: "#4fc3f7" },
  },
  frog: {
    id: "frog",
    abilityId: "leap_frog",
    name: "Leap Frog",
    icon: "🐸",
    category: "jump",
    cooldown: 20,
    duration: 0,
    description: "Super jump that resets airborne state",
    rocketSafe: false,
    params: { jumpV: 24 },
  },
  cat: {
    id: "cat",
    abilityId: "ninja_reflex",
    name: "Ninja Reflex",
    icon: "🐱",
    category: "invuln",
    cooldown: 20,
    duration: 2,
    description: "Short invulnerability + speed burst",
    rocketSafe: false,
    params: { speedMult: 1.5, invuln: 2 },
  },
  robot: {
    id: "robot",
    abilityId: "emp_pulse",
    name: "EMP Pulse",
    icon: "🤖",
    category: "obstacle",
    cooldown: 25,
    duration: 1,
    description: "Disable nearby moving obstacles briefly",
    rocketSafe: false,
    params: { radius: 6, disableSec: 1.5 },
  },
  unicorn: {
    id: "unicorn",
    abilityId: "magic_shower",
    name: "Magic Shower",
    icon: "🦄",
    category: "reward",
    cooldown: 22,
    duration: 0,
    description: "Spawn bonus coins around player",
    rocketSafe: false,
    params: { coinCount: 8, radius: 4 },
  },
  dragon: {
    id: "dragon",
    abilityId: "fire_breath",
    name: "Fire Breath",
    icon: "🐉",
    category: "obstacle",
    cooldown: 20,
    duration: 0,
    description: "Destroy obstacles in front",
    rocketSafe: false,
    params: { range: 8, width: 3 },
  },
  alien: {
    id: "alien",
    abilityId: "gravity_well",
    name: "Gravity Well",
    icon: "👽",
    category: "magnet",
    cooldown: 20,
    duration: 3,
    description: "Pull coins toward player",
    rocketSafe: false,
    params: { radius: 8, pullForce: 12 },
  },
  "human-adventurer": {
    id: "human-adventurer",
    abilityId: "adrenaline",
    name: "Adrenaline Rush",
    icon: "🧗",
    category: "speed",
    cooldown: 18,
    duration: 3,
    description: "Speed boost + jump boost",
    rocketSafe: false,
    params: { speedMult: 1.4, jumpV: 18 },
  },
  astronaut: {
    id: "astronaut",
    abilityId: "zero_g",
    name: "Zero-G Glide",
    icon: "👨‍🚀",
    category: "gravity",
    cooldown: 22,
    duration: 4,
    description: "Reduced fall speed + controlled float",
    rocketSafe: false,
    params: { gravityScale: 0.25, maxFallV: 4 },
  },
  panda: {
    id: "panda",
    abilityId: "bamboo_shield",
    name: "Bamboo Shield",
    icon: "🐼",
    category: "protect",
    cooldown: 25,
    duration: 2,
    description: "Temporary obstacle immunity (1 hit)",
    rocketSafe: false,
    params: { hits: 1, color: "#e2e8f0" },
  },
  fox: {
    id: "fox",
    abilityId: "quick_step",
    name: "Quick Step",
    icon: "🦊",
    category: "dash",
    cooldown: 15,
    duration: 0,
    description: "Rapid forward dash",
    rocketSafe: false,
    params: { dashSpeed: 16 },
  },
  tiger: {
    id: "tiger",
    abilityId: "roar",
    name: "Tiger Roar",
    icon: "🐯",
    category: "obstacle",
    cooldown: 22,
    duration: 2,
    description: "Stun nearby obstacles",
    rocketSafe: false,
    params: { radius: 7, stunSec: 2 },
  },
  rabbit: {
    id: "rabbit",
    abilityId: "bunny_hop",
    name: "Bunny Hop",
    icon: "🐰",
    category: "jump",
    cooldown: 18,
    duration: 3,
    description: "Extra jump height + faster double jump recharge",
    rocketSafe: false,
    params: { jumpV: 18, doubleJumpV: 16 },
  },
  wolf: {
    id: "wolf",
    abilityId: "pack_hunt",
    name: "Pack Hunt",
    icon: "🐺",
    category: "magnet",
    cooldown: 20,
    duration: 3,
    description: "Speed trail + coin magnet",
    rocketSafe: false,
    params: { speedMult: 1.3, magnetRadius: 7 },
  },
  dinosaur: {
    id: "dinosaur",
    abilityId: "tail_sweep",
    name: "Tail Sweep",
    icon: "🦖",
    category: "obstacle",
    cooldown: 25,
    duration: 0,
    description: "Clear obstacles behind player",
    rocketSafe: false,
    params: { range: 6 },
  },
};

// Ability activation key (desktop)
export const ABILITY_ACTIVATION_KEY = "KeyE";

// Mobile ability button styling hints
export const ABILITY_UI = {
  buttonSize: 56,
  cooldownColor: "rgba(255,255,255,0.35)",
  activeColor: "rgba(255,255,255,0.9)",
  readyColor: "rgba(255,255,255,1)",
};

