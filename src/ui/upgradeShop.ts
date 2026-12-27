import { UPGRADES } from '../sim/config';
import { ownedTickets } from '../sim/savings';
import type { GameState, PlayerId, UpgradeId } from '../sim/types';

const UPGRADE_ORDER: readonly UpgradeId[] = [
  'ticket_printer',
  'deep_pockets',
  'loyalty_card',
  'piggy_bank',
  'spare_change',
  'double_trouble',
  'sticky_fingers',
];

/** What the player owns, split once some of it is in the locker. */
function balanceText(state: GameState, playerId: PlayerId): string {
  const owned = ownedTickets(state, playerId);
  const stored = owned - state.tickets;
  const total = `Tickets: ${owned.toLocaleString()}`;
  return stored > 0
    ? `${total} (${state.tickets.toLocaleString()} on you, ${stored.toLocaleString()} in your locker)`
    : total;
}

function formatOrdinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function formatNextLevelSummary(upgradeId: UpgradeId, level: number): string {
  const isMaxed = level >= UPGRADES[upgradeId].maxLevel;
  switch (upgradeId) {
    case 'sticky_fingers': {
      const { zoneScaleByLevel, markerSpeedScaleByLevel } = UPGRADES.sticky_fingers;
      const fmt = (l: number) =>
        `Grab zones +${Math.round((zoneScaleByLevel[l] - 1) * 100)}%, marker −${Math.round((1 - markerSpeedScaleByLevel[l]) * 100)}%`;
      if (isMaxed) return `${fmt(level)} (Maxed)`;
      return level === 0 ? `Next (Lv 1): ${fmt(1)}` : `${fmt(level)} → ${fmt(level + 1)}`;
    }
    case 'ticket_printer': {
      const per = UPGRADES.ticket_printer.bonusPerLevel;
      const curr = Math.round(level * per * 100);
      if (isMaxed) return `Current: +${curr}% arcade tickets (Maxed)`;
      const next = Math.round((level + 1) * per * 100);
      return level === 0
        ? `Next (Lv 1): +${next}% arcade tickets`
        : `Current: +${curr}% → Next (Lv ${level + 1}): +${next}% tickets`;
    }
    case 'deep_pockets': {
      const per = UPGRADES.deep_pockets.jobPayBonusPerLevel;
      const curr = Math.round(level * per * 100);
      if (isMaxed) return `Current: +${curr}% job pay (Maxed)`;
      const next = Math.round((level + 1) * per * 100);
      return level === 0
        ? `Next (Lv 1): +${next}% job pay`
        : `Current: +${curr}% → Next (Lv ${level + 1}): +${next}% job pay`;
    }
    case 'loyalty_card': {
      const arr = UPGRADES.loyalty_card.everyNthPlayByLevel;
      if (isMaxed) {
        return `Current: Every ${formatOrdinal(arr[level])} play free (Maxed)`;
      }
      if (level === 0) {
        return `Next (Lv 1): Every ${formatOrdinal(arr[1])} play free`;
      }
      return `Current: Every ${formatOrdinal(arr[level])} → Next (Lv ${level + 1}): Every ${formatOrdinal(arr[level + 1])} free`;
    }
    case 'piggy_bank': {
      const arr = UPGRADES.piggy_bank.carryoverRatesByLevel;
      const curr = Math.round(arr[level] * 100);
      if (isMaxed) return `Current: ${curr}% cash carryover (Maxed)`;
      const next = Math.round(arr[level + 1] * 100);
      return `Current: ${curr}% → Next (Lv ${level + 1}): ${next}% carryover`;
    }
    case 'spare_change': {
      const arr = UPGRADES.spare_change.refundChanceByLevel;
      const curr = Math.round(arr[level] * 100);
      if (isMaxed) return `Current: ${curr}% refund chance (Maxed)`;
      const next = Math.round(arr[level + 1] * 100);
      return level === 0
        ? `Next (Lv 1): ${next}% refund chance`
        : `Current: ${curr}% → Next (Lv ${level + 1}): ${next}% refund`;
    }
    case 'double_trouble': {
      const arr = UPGRADES.double_trouble.doublePlaysPerShiftByLevel;
      const curr = arr[level];
      if (isMaxed) {
        return `Current: First ${curr} plays/shift pay 2x (Maxed)`;
      }
      const next = arr[level + 1];
      return level === 0
        ? `Next (Lv 1): First ${next} ${next === 1 ? 'play' : 'plays'}/shift pays 2x`
        : `Current: First ${curr} → Next (Lv ${level + 1}): First ${next} plays pay 2x`;
    }
  }
}

interface UpgradeCardRefs {
  levelText: HTMLSpanElement;
  pips: HTMLSpanElement[];
  effectSummary: HTMLParagraphElement;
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

      const effectSummary = doc.createElement('p');
      effectSummary.className = 'shop-card-effect';
      effectSummary.textContent = formatNextLevelSummary(upgradeId, 0);

      const buyButton = doc.createElement('button');
      buyButton.type = 'button';
      buyButton.className = 'ptw-btn ptw-btn--primary shop-buy-btn';
      buyButton.textContent = `Buy — ${cfg.costs[0].toLocaleString()} 🎟️`;
      buyButton.addEventListener('click', () => {
        this.onBuy?.(upgradeId);
      });

      card.append(cardTop, pipsRow, desc, effectSummary, buyButton);
      grid.appendChild(card);

      this.cardRefs.set(upgradeId, {
        levelText,
        pips,
        effectSummary,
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

  open(state: GameState, playerId: PlayerId): void {
    if (!this.overlay) return;
    this.openState = true;
    this.update(state, playerId);
    this.overlay.classList.remove('is-hidden');
  }

  update(state: GameState, playerId: PlayerId): void {
    if (!this.overlay) return;

    if (this.balanceValueEl) {
      this.balanceValueEl.textContent = balanceText(state, playerId);
    }

    const owned = ownedTickets(state, playerId);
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

      refs.effectSummary.textContent = formatNextLevelSummary(upgradeId, level);
      refs.effectSummary.classList.toggle('shop-card-effect--maxed', isMaxed);

      if (isMaxed) {
        refs.buyButton.textContent = 'MAXED';
        refs.buyButton.disabled = true;
      } else {
        const nextCost = cfg.costs[level];
        refs.buyButton.textContent = `Buy — ${nextCost.toLocaleString()} 🎟️`;
        refs.buyButton.disabled = owned < nextCost;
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
