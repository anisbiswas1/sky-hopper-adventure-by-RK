import { ACHIEVEMENTS } from "../core/GameConfig.js";

export class AchievementManager {
  constructor(storage, audio) {
    this.storage = storage;
    this.audio = audio;
  }

  check() {
    const newlyUnlocked = [];
    for (const ach of ACHIEVEMENTS) {
      if (!this.storage.data.achievements[ach.id] && ach.test(this.storage.data)) {
        this.storage.data.achievements[ach.id] = true;
        newlyUnlocked.push(ach);
      }
    }
    if (newlyUnlocked.length > 0) {
      this.storage.save();
      this.audio.unlock();
    }
    return newlyUnlocked;
  }

  getAll() {
    return ACHIEVEMENTS.map((a) => ({
      ...a,
      unlocked: !!this.storage.data.achievements[a.id],
    }));
  }
}

