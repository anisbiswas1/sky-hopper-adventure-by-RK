import { DAILY_REWARDS, SPIN_PRIZES } from "../core/GameConfig.js";

export class RewardManager {
  constructor(storage) {
    this.storage = storage;
  }

  todayKey() {
    return Math.floor(Date.now() / 86400000);
  }

  getDailyStatus() {
    const today = this.todayKey();
    const last = this.storage.data.daily.last || 0;
    const savedStreak = this.storage.data.daily.streak || 0;
    const streak = (last === today || last === today - 1) ? savedStreak : 0;
    const claimedToday = last === today;
    return {
      today,
      streak,
      claimedToday,
      rewards: DAILY_REWARDS,
    };
  }

  claimDaily() {
    const { today, claimedToday } = this.getDailyStatus();
    if (claimedToday) return null;
    const savedStreak = this.storage.data.daily.streak || 0;
    const streak = this.storage.data.daily.last === today - 1 ? savedStreak : 0;
    const amount = DAILY_REWARDS[Math.min(streak, DAILY_REWARDS.length - 1)];
    this.storage.data.daily = { last: today, streak: streak + 1 };
    this.storage.data.coins += amount;
    this.storage.data.totalCoins += amount;
    this.storage.save();
    return { amount, day: streak + 1 };
  }

  canFreeSpin() {
    return this.storage.data.spin.last !== this.todayKey();
  }

  startSpin() {
    const today = this.todayKey();
    const free = this.storage.data.spin.last !== today;
    if (free) {
      this.storage.data.spin.last = today;
    } else {
      if (this.storage.data.coins < 50) {
        return { ok: false, reason: "Need 50 🪙" };
      }
      this.storage.data.coins -= 50;
    }
    this.storage.save();

    const idx = Math.floor(Math.random() * SPIN_PRIZES.length);
    const prize = SPIN_PRIZES[idx];
    return { ok: true, idx, prize, count: SPIN_PRIZES.length };
  }

  awardSpinPrize(prize) {
    if (prize.v > 0) {
      this.storage.data.coins += prize.v;
      this.storage.data.totalCoins += prize.v;
      this.storage.save();
    }
  }
}

