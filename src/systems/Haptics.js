export class Haptics {
  constructor(storage) {
    this.storage = storage;
  }

  tap(ms = 12) {
    if (this.storage.data.settings.vibe && navigator.vibrate) {
      try {
        navigator.vibrate(ms);
      } catch {
        // Ignore unsupported browsers
      }
    }
  }
}

