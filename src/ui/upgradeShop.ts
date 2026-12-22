import { UPGRADES } from '../sim/config';
import type { GameState, UpgradeId } from '../sim/types';

const UPGRADE_ORDER: readonly UpgradeId[] = [
  'ticket_printer',
  'deep_pockets',
  'loyalty_card',
  'piggy_bank',
  'spare_change',
  'double_trouble',
];

interface UpgradeCardRefs {
  levelText: HTMLSpanElement;
  pips: HTMLSpanElement[];
  buyButton: HTMLButtonElement;
  card: HTMLDivElement;
}

export class UpgradeShopModal {
  private overlay: HTMLDivElement | null = null;
  private balanceValueEl: HTMLSpanElement | null = null;
  private cardRefs = new Map<UpgradeId, UpgradeCardRefs>();
  private openState = false;
  private onBuy: ((id: UpgradeId) => void) | null = null;
  private onClose: (() => void) | null = null;

  mount(
    container: HTMLElement,
    onBuy: (id: UpgradeId) => void,
    onClose: () => void,
  ): void {
    this.unmount();

    this.onBuy = onBuy;
    this.onClose = onClose;

    const doc = container.ownerDocument;

    const overlay = doc.createElement('div');
    overlay.className = 'ptw-modal-overlay is-hidden';
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay && this.openState) {
        this.onClose?.();
      }
    });

    const panel = doc.createElement('div');
    panel.className = 'ptw-modal-panel shop-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', 'Prize Counter Team Upgrades');

    // Header
    const header = doc.createElement('div');
    header.className = 'shop-header';

    const titleWrap = doc.createElement('div');
    titleWrap.className = 'shop-title-wrap';
    const title = doc.createElement('h2');
    title.className = 'shop-title';
    title.textContent = 'PRIZE COUNTER — TEAM UPGRADES';
    const subtitle = doc.createElement('p');
    subtitle.className = 'shop-subtitle';
    subtitle.textContent =
      'Redeem banked tickets for permanent shift enhancements.';
    titleWrap.append(title, subtitle);

    const balanceBadge = doc.createElement('div');
    balanceBadge.className = 'shop-balance';
    const balanceIcon = doc.createElement('span');
    balanceIcon.textContent = '🎟️ ';
    const balanceValue = doc.createElement('span');
    balanceValue.textContent = 'Tickets: 0';
    balanceBadge.append(balanceIcon, balanceValue);

    header.append(titleWrap, balanceBadge);

    // Grid of 6 upgrades
    const grid = doc.createElement('div');
    grid.className = 'shop-grid';

    for (const upgradeId of UPGRADE_ORDER) {
      const cfg = UPGRADES[upgradeId];
      const card = doc.createElement('div');
      card.className = 'shop-card';

      const cardTop = doc.createElement('div');
      cardTop.className = 'shop-card-top';

      const nameEl = doc.createElement('h3');
      nameEl.className = 'shop-card-name';
      nameEl.textContent = cfg.name;

      const levelText = doc.createElement('span');
      levelText.className = 'shop-card-level';
      levelText.textContent = `Lv 0 / ${cfg.maxLevel}`;

      cardTop.append(nameEl, levelText);

      const pipsRow = doc.createElement('div');
      pipsRow.className = 'shop-pips';
      const pips: HTMLSpanElement[] = [];
      for (let i = 0; i < cfg.maxLevel; i++) {
        const pip = doc.createElement('span');
        pip.className = 'shop-pip';
        pipsRow.appendChild(pip);
        pips.push(pip);
      }

      const desc = doc.createElement('p');
      desc.className = 'shop-card-desc';
      desc.textContent = cfg.description;

      const buyButton = doc.createElement('button');
      buyButton.type = 'button';
      buyButton.className = 'ptw-btn ptw-btn--primary shop-buy-btn';
      buyButton.textContent = `Buy — ${cfg.costs[0]} Tickets`;
      buyButton.addEventListener('click', () => {
        this.onBuy?.(upgradeId);
      });

      card.append(cardTop, pipsRow, desc, buyButton);
      grid.appendChild(card);

      this.cardRefs.set(upgradeId, {
        levelText,
        pips,
        buyButton,
        card,
      });
    }

    // Footer
    const footer = doc.createElement('div');
    footer.className = 'shop-footer';

    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ptw-btn ptw-btn--secondary';
    closeBtn.textContent = 'Close (Esc)';
    closeBtn.addEventListener('click', () => {
      this.onClose?.();
    });

    footer.appendChild(closeBtn);
    panel.append(header, grid, footer);
    overlay.appendChild(panel);
    container.appendChild(overlay);

    this.overlay = overlay;
    this.balanceValueEl = balanceValue;
    this.openState = false;
  }

  open(state: GameState): void {
    if (!this.overlay) return;
    this.openState = true;
    this.update(state);
    this.overlay.classList.remove('is-hidden');
  }

  update(state: GameState): void {
    if (!this.overlay) return;

    if (this.balanceValueEl) {
      this.balanceValueEl.textContent = `Tickets: ${state.tickets}`;
    }

    for (const upgradeId of UPGRADE_ORDER) {
      const refs = this.cardRefs.get(upgradeId);
      if (!refs) continue;

      const cfg = UPGRADES[upgradeId];
      const level = state.upgrades[upgradeId];
      const isMaxed = level >= cfg.maxLevel;

      refs.levelText.textContent = `Lv ${level} / ${cfg.maxLevel}`;
      refs.card.classList.toggle('shop-card--maxed', isMaxed);

      for (let i = 0; i < refs.pips.length; i++) {
        refs.pips[i].classList.toggle('shop-pip--filled', i < level);
      }

      if (isMaxed) {
        refs.buyButton.textContent = 'MAXED';
        refs.buyButton.disabled = true;
      } else {
        const nextCost = cfg.costs[level];
        refs.buyButton.textContent = `Buy — ${nextCost} Tickets`;
        refs.buyButton.disabled = state.tickets < nextCost;
      }
    }
  }

  close(): void {
    this.openState = false;
    if (this.overlay) {
      this.overlay.classList.add('is-hidden');
    }
  }

  isOpen(): boolean {
    return this.openState;
  }

  unmount(): void {
    if (this.overlay) {
      this.overlay.remove();
    }
    this.overlay = null;
    this.balanceValueEl = null;
    this.cardRefs.clear();
    this.openState = false;
    this.onBuy = null;
    this.onClose = null;
  }
}
