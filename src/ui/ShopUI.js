import { CHARACTER_CATEGORIES, getCharacterById } from "../characters/CharacterCatalog.js";
import { CharacterPreviewRenderer, ThumbnailGenerator } from "../characters/CharacterPreviewRenderer.js";

/**
 * 3D Character Marketplace UI with category tabs, live animated 3D preview showcase,
 * real GLB-rendered card thumbnails, and safe buy/equip actions.
 */
export class ShopUI {
  constructor({ storage, characterManager, characterLoader, audio, haptics, onAfterChange, onReward }) {
    this.storage = storage;
    this.characterManager = characterManager;
    this.characterLoader = characterLoader;
    this.audio = audio;
    this.haptics = haptics;
    this.onAfterChange = onAfterChange;
    this.onReward = onReward;

    this.activeCategory = "All";
    this.selectedId = this.characterManager.getEquippedId();

    this.previewCanvas = document.getElementById("shopPreviewCanvas");
    this.previewRenderer = this.previewCanvas
      ? new CharacterPreviewRenderer(this.previewCanvas, this.characterLoader)
      : null;
    this.thumbGen = new ThumbnailGenerator(this.characterLoader);

    this.coinsEl = document.getElementById("shopCoins");
    this.tabsEl = document.getElementById("shopCategoryTabs");
    this.gridEl = document.getElementById("skinGrid");
    this.detailNameEl = document.getElementById("shopDetailName");
    this.detailMetaEl = document.getElementById("shopDetailMeta");
    this.detailDescEl = document.getElementById("shopDetailDesc");
    this.detailBtnEl = document.getElementById("shopDetailAction");
  }

  open() {
    this.selectedId = this.characterManager.getEquippedId();
    this.renderCategories();
    this.renderGrid();
    this.selectCharacter(this.selectedId);
    this.previewRenderer?.start();
  }

  close() {
    this.previewRenderer?.stop();
  }

  renderCategories() {
    if (!this.tabsEl) return;
    this.tabsEl.innerHTML = "";
    for (const cat of CHARACTER_CATEGORIES) {
      const btn = document.createElement("button");
      btn.className = "cat-pill" + (cat === this.activeCategory ? " active" : "");
      btn.textContent = cat;
      btn.onclick = () => {
        this.audio.click();
        this.activeCategory = cat;
        this.renderCategories();
        this.renderGrid();
      };
      this.tabsEl.appendChild(btn);
    }
  }

  async selectCharacter(id) {
    this.selectedId = id;
    const meta = getCharacterById(id);
    const owned = this.characterManager.isOwned(id);
    const equipped = this.characterManager.getEquippedId() === id;

    if (this.detailNameEl) this.detailNameEl.textContent = meta.name;
    if (this.detailMetaEl) {
      this.detailMetaEl.innerHTML = `<span class="rarity-badge rarity-${meta.rarity.toLowerCase()}">${meta.rarity}</span> · <span>${meta.category}</span>`;
    }
    if (this.detailDescEl) this.detailDescEl.textContent = meta.description;

    if (this.detailBtnEl) {
      this.detailBtnEl.disabled = false;
      this.detailBtnEl.style.opacity = "1";
      if (equipped) {
        this.detailBtnEl.className = "btn btn-good";
        this.detailBtnEl.textContent = "✓ Equipped";
        this.detailBtnEl.onclick = null;
      } else if (owned) {
        this.detailBtnEl.className = "btn btn-primary";
        this.detailBtnEl.textContent = "Equip Character";
        this.detailBtnEl.onclick = () => this.handleEquip(id);
      } else {
        const canAfford = this.storage.data.coins >= meta.price;
        this.detailBtnEl.className = "btn btn-primary";
        this.detailBtnEl.textContent = `Buy 🪙 ${meta.price}`;
        this.detailBtnEl.disabled = !canAfford;
        this.detailBtnEl.style.opacity = canAfford ? "1" : "0.55";
        this.detailBtnEl.onclick = () => this.handleBuy(id);
      }
    }

    this.gridEl?.querySelectorAll(".skin-card").forEach((el) => {
      el.classList.toggle("selected", el.dataset.id === id);
    });

    await this.previewRenderer?.setCharacter(id);
  }

  handleEquip(id) {
    const res = this.characterManager.equipCharacter(id);
    if (!res.ok) return;
    this.audio.click();
    this.haptics.tap(14);
    this.renderGrid();
    this.selectCharacter(id);
    this.onAfterChange?.();
  }

  handleBuy(id) {
    const res = this.characterManager.buyCharacter(id);
    if (!res.ok) {
      this.onAfterChange?.(res.reason);
      return;
    }
    this.audio.unlock();
    this.haptics.tap(25);
    this.renderGrid();
    this.selectCharacter(id);
    this.onAfterChange?.();
    this.onReward?.("🎉", `Unlocked ${res.meta.name}!`);
  }

  renderGrid() {
    if (this.coinsEl) this.coinsEl.textContent = String(this.storage.data.coins);
    if (!this.gridEl) return;

    this.gridEl.innerHTML = "";
    const items = this.characterManager.getCatalogWithState(this.activeCategory);

    for (const item of items) {
      const card = document.createElement("div");
      card.dataset.id = item.id;
      card.className =
        "skin-card" +
        (item.equipped ? " equipped" : "") +
        (!item.owned ? " locked" : "") +
        (item.id === this.selectedId ? " selected" : "");

      const thumbWrap = document.createElement("div");
      thumbWrap.className = "skin-thumb-wrap";

      const img = document.createElement("img");
      img.className = "skin-thumb";
      img.alt = item.name;
      img.src = item.thumbnail;
      thumbWrap.appendChild(img);

      // Upgrade card thumbnail asynchronously with live 3D GLB snapshot
      this.thumbGen.getThumbnailUrl(item.id).then((url) => {
        if (url && img.isConnected) img.src = url;
      });

      const badge = document.createElement("span");
      badge.className = `rarity-badge rarity-${item.rarity.toLowerCase()}`;
      badge.textContent = item.rarity;
      thumbWrap.appendChild(badge);

      if (!item.owned) {
        const lock = document.createElement("div");
        lock.className = "lock-overlay";
        lock.textContent = "🔒";
        thumbWrap.appendChild(lock);
      } else if (item.equipped) {
        const eq = document.createElement("div");
        eq.className = "equipped-tag";
        eq.textContent = "✓";
        thumbWrap.appendChild(eq);
      }

      const nameDiv = document.createElement("div");
      nameDiv.className = "skin-name";
      nameDiv.textContent = item.name;

      const btn = document.createElement("button");
      btn.className = "btn " + (item.equipped ? "btn-good" : item.owned ? "btn-soft" : "btn-primary");
      if (item.equipped) {
        btn.textContent = "Equipped";
        btn.onclick = (e) => {
          e.stopPropagation();
          this.selectCharacter(item.id);
        };
      } else if (item.owned) {
        btn.textContent = "Equip";
        btn.onclick = (e) => {
          e.stopPropagation();
          this.handleEquip(item.id);
        };
      } else {
        const canAfford = this.storage.data.coins >= item.price;
        btn.textContent = `🪙 ${item.price}`;
        btn.disabled = !canAfford;
        btn.style.opacity = canAfford ? "1" : "0.5";
        btn.onclick = (e) => {
          e.stopPropagation();
          this.handleBuy(item.id);
        };
      }

      card.onclick = () => {
        this.audio.click();
        this.selectCharacter(item.id);
      };

      card.appendChild(thumbWrap);
      card.appendChild(nameDiv);
      card.appendChild(btn);
      this.gridEl.appendChild(card);
    }
  }
}

