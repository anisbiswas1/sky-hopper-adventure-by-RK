import { CharacterAnimationController, ANIM_STATES } from "./CharacterAnimationController.js";

export class CharacterLoader {
  constructor(assetManager) {
    this.assetManager = assetManager;
  }

  async load(characterId) {
    const instance = await this.assetManager.loadCharacterInstance(characterId);
    const animController = new CharacterAnimationController(
      instance.scene,
      instance.animations,
      instance.meta.animations
    );
    animController.setState(ANIM_STATES.IDLE, { fadeDuration: 0 });
    return {
      ...instance,
      animController,
    };
  }
}

