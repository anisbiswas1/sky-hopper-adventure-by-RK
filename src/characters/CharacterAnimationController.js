import * as THREE from "three";

export const ANIM_STATES = {
  IDLE: "IDLE",
  RUN: "RUN",
  JUMP_START: "JUMP_START",
  JUMP_UP: "JUMP_UP",
  FALL: "FALL",
  LAND: "LAND",
  DOUBLE_JUMP: "DOUBLE_JUMP",
  HIT: "HIT",
  VICTORY: "VICTORY",
  ROCKET_ASCEND: "ROCKET_ASCEND",
  ROCKET_HOVER: "ROCKET_HOVER",
  ROCKET_DESCEND: "ROCKET_DESCEND",
};

const STATE_TO_MAP_KEY = {
  [ANIM_STATES.IDLE]: "idle",
  [ANIM_STATES.RUN]: "run",
  [ANIM_STATES.JUMP_START]: "jumpStart",
  [ANIM_STATES.JUMP_UP]: "jumpUp",
  [ANIM_STATES.FALL]: "fall",
  [ANIM_STATES.LAND]: "land",
  [ANIM_STATES.DOUBLE_JUMP]: "doubleJump",
  [ANIM_STATES.HIT]: "hit",
  [ANIM_STATES.VICTORY]: "victory",
  [ANIM_STATES.ROCKET_ASCEND]: "rocketAscend",
  [ANIM_STATES.ROCKET_HOVER]: "rocketHover",
  [ANIM_STATES.ROCKET_DESCEND]: "rocketDescend",
};

const FALLBACK_CHAINS = {
  [ANIM_STATES.IDLE]: [],
  [ANIM_STATES.RUN]: [ANIM_STATES.IDLE],
  [ANIM_STATES.JUMP_START]: [ANIM_STATES.JUMP_UP, ANIM_STATES.IDLE],
  [ANIM_STATES.JUMP_UP]: [ANIM_STATES.IDLE],
  [ANIM_STATES.FALL]: [ANIM_STATES.JUMP_UP, ANIM_STATES.IDLE],
  [ANIM_STATES.LAND]: [ANIM_STATES.RUN, ANIM_STATES.IDLE],
  [ANIM_STATES.DOUBLE_JUMP]: [ANIM_STATES.JUMP_UP, ANIM_STATES.IDLE],
  [ANIM_STATES.HIT]: [ANIM_STATES.IDLE],
  [ANIM_STATES.VICTORY]: [ANIM_STATES.IDLE],
  [ANIM_STATES.ROCKET_ASCEND]: [ANIM_STATES.ROCKET_HOVER, ANIM_STATES.JUMP_UP, ANIM_STATES.IDLE],
  [ANIM_STATES.ROCKET_HOVER]: [ANIM_STATES.IDLE],
  [ANIM_STATES.ROCKET_DESCEND]: [ANIM_STATES.ROCKET_HOVER, ANIM_STATES.FALL, ANIM_STATES.IDLE],
};

const ONE_SHOT_STATES = new Set([
  ANIM_STATES.JUMP_START,
  ANIM_STATES.LAND,
  ANIM_STATES.DOUBLE_JUMP,
  ANIM_STATES.HIT,
]);

/**
 * Reusable AnimationMixer controller supporting heterogeneous character skeletons,
 * per-character clip mappings, smooth crossfading, and graceful fallbacks.
 */
export class CharacterAnimationController {
  constructor(root, clips = [], animMap = {}) {
    this.root = root;
    this.mixer = new THREE.AnimationMixer(root);
    this.actions = new Map();
    this.currentState = null;
    this.currentAction = null;
    this._bindClips(clips, animMap);
  }

  _bindClips(clips, animMap) {
    const clipByName = new Map();
    for (const clip of clips) {
      if (clip && clip.name) {
        clipByName.set(clip.name.toLowerCase(), clip);
      }
    }

    for (const [state, mapKey] of Object.entries(STATE_TO_MAP_KEY)) {
      const configuredName = animMap[mapKey];
      let clip = null;
      if (configuredName) {
        clip = clipByName.get(configuredName.toLowerCase()) || null;
      }
      if (!clip) {
        clip = clipByName.get(mapKey.toLowerCase()) || clipByName.get(state.toLowerCase()) || null;
      }
      if (clip) {
        const action = this.mixer.clipAction(clip);
        if (ONE_SHOT_STATES.has(state)) {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        } else {
          action.setLoop(THREE.LoopRepeat, Infinity);
        }
        this.actions.set(state, action);
      }
    }
  }

  _resolveAction(state) {
    if (this.actions.has(state)) return this.actions.get(state);
    const chain = FALLBACK_CHAINS[state] || [ANIM_STATES.IDLE];
    for (const fb of chain) {
      if (this.actions.has(fb)) return this.actions.get(fb);
    }
    const first = this.actions.values().next();
    return first.done ? null : first.value;
  }

  setState(state, { fadeDuration = 0.14, timeScale = 1, forceRestart = false } = {}) {
    try {
      if (this.currentState === state && !forceRestart) {
        if (this.currentAction) {
          this.currentAction.timeScale = timeScale;
        }
        return;
      }

      const nextAction = this._resolveAction(state);
      if (!nextAction) return;

      this.currentState = state;
      if (nextAction === this.currentAction && !forceRestart) {
        nextAction.timeScale = timeScale;
        return;
      }

      nextAction.reset();
      nextAction.enabled = true;
      nextAction.setEffectiveTimeScale(timeScale);
      nextAction.setEffectiveWeight(1);
      nextAction.play();

      if (this.currentAction && this.currentAction !== nextAction) {
        this.currentAction.crossFadeTo(nextAction, fadeDuration, true);
      }
      this.currentAction = nextAction;
    } catch (err) {
      // Never allow animation errors to break the game loop
      console.warn("Animation transition error:", err);
    }
  }

  update(dt) {
    try {
      this.mixer.update(dt);
    } catch {
      // Ignore stray mixer error
    }
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.actions.clear();
    this.currentAction = null;
  }
}

