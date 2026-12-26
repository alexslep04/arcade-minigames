import { DRINKS } from '../sim/config';
import { loungeLizardSecondsLeft } from '../sim/buffs';
import type { DrinkId, GameState, PlayerId } from '../sim/types';

const DRINK_ORDER: readonly DrinkId[] = [
  'espresso',
  'liquid_luck',
  'double_shot',
  'cold_brew',
  'lounge_lizard',
  'high_roller',
  'tap_water',
];

function formatCash(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

interface DrinkCardRefs {
  card: HTMLDivElement;
  statusEl: HTMLParagraphElement;
  buyButton: HTMLButtonElement;
}

/**
 * Cash-only sit-down bar modal ("The Token Tap").
 */
export class BarModal {
  private overlay: HTMLDivElement | null = null;
  private cashValueEl: HTMLSpanElement | null = null;
  private phaseHintEl: HTMLParagraphElement | null = null;
  private cardRefs = new Map<DrinkId, DrinkCardRefs>();
  private openState = false;
  private onBuy: ((drinkId: DrinkId) => void) | null = null;
  private onClose: (() => void) | null = null;

  mount(
    container: HTMLElement,
    onBuy: (drinkId: DrinkId) => void,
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
    panel.className = 'ptw-modal-panel bar-modal-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', 'The Token Tap Arcade Bar');

    const header = doc.createElement('div');
    header.className = 'bar-modal-header';

    const titleWrap = doc.createElement('div');
    titleWrap.className = 'bar-modal-title-wrap';
    const title = doc.createElement('h2');
    title.className = 'bar-modal-title';
    title.textContent = 'THE TOKEN TAP — ARCADE BAR';
    const subtitle = doc.createElement('p');
    subtitle.className = 'bar-modal-subtitle';
    subtitle.textContent =
      'Cash-only refreshments for overworked floor attendants.';
    titleWrap.append(title, subtitle);

    const balanceBadge = doc.createElement('div');
    balanceBadge.className = 'bar-modal-balance';
    const cashValueEl = doc.createElement('span');
    cashValueEl.className = 'bar-modal-balance-value';
    cashValueEl.textContent = 'Cash: $0.00';
    balanceBadge.appendChild(cashValueEl);

    header.append(titleWrap, balanceBadge);

    const phaseHintEl = doc.createElement('p');
    phaseHintEl.className = 'bar-modal-hint is-hidden';
    phaseHintEl.textContent = 'Bar service opens once your shift starts.';

    const grid = doc.createElement('div');
    grid.className = 'bar-modal-grid';

    for (const drinkId of DRINK_ORDER) {
      const drink = DRINKS[drinkId];

      const card = doc.createElement('div');
      card.className = 'bar-modal-card';

      const cardTop = doc.createElement('div');
      cardTop.className = 'bar-modal-card-top';

      const nameEl = doc.createElement('h3');
      nameEl.className = 'bar-modal-card-name';
      nameEl.textContent = drink.name;

      const priceEl = doc.createElement('span');
      priceEl.className =
        drink.costCents === 0
          ? 'bar-modal-card-price bar-modal-card-price--free'
          : 'bar-modal-card-price';
      priceEl.textContent =
        drink.costCents === 0 ? 'Free' : formatCash(drink.costCents);

      cardTop.append(nameEl, priceEl);

      const descEl = doc.createElement('p');
      descEl.className = 'bar-modal-card-desc';
      descEl.textContent = drink.description;

      const statusEl = doc.createElement('p');
      statusEl.className = 'bar-modal-card-status';
      statusEl.textContent =
        drink.limitPerShift === null ? 'Unlimited · Cash only' : 'Limit 1 / shift';

      const buyButton = doc.createElement('button');
      buyButton.type = 'button';
      buyButton.className = 'ptw-btn ptw-btn--primary bar-modal-buy-btn';
      buyButton.textContent =
        drink.costCents === 0
          ? 'Order — Free'
          : `Order — ${formatCash(drink.costCents)}`;
      buyButton.addEventListener('click', () => {
        this.onBuy?.(drinkId);
      });

      card.append(cardTop, descEl, statusEl, buyButton);
      grid.appendChild(card);

      this.cardRefs.set(drinkId, {
        card,
        statusEl,
        buyButton,
      });
    }

    const footer = doc.createElement('div');
    footer.className = 'bar-modal-footer';

    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ptw-btn ptw-btn--secondary bar-modal-close-btn';
    closeBtn.textContent = 'Close (Esc)';
    closeBtn.addEventListener('click', () => {
      this.onClose?.();
    });

    footer.appendChild(closeBtn);
    panel.append(header, phaseHintEl, grid, footer);
    overlay.appendChild(panel);
    container.appendChild(overlay);

    this.overlay = overlay;
    this.cashValueEl = cashValueEl;
    this.phaseHintEl = phaseHintEl;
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

    const player = state.players[playerId];
    const cashCents = player ? player.cashCents : 0;
    const bought = player ? player.barBuffs.boughtDrinksThisShift : [];
    const inShift = state.phase === 'shift';

    if (this.cashValueEl) {
      this.cashValueEl.textContent = `Cash: ${formatCash(cashCents)}`;
    }
    if (this.phaseHintEl) {
      this.phaseHintEl.classList.toggle('is-hidden', inShift);
    }

    for (const drinkId of DRINK_ORDER) {
      const refs = this.cardRefs.get(drinkId);
      if (!refs) continue;

      const drink = DRINKS[drinkId];
      const isPurchased =
        drink.limitPerShift === 1 && bought.includes(drinkId);
      const canAfford = cashCents >= drink.costCents;

      refs.card.classList.toggle('bar-modal-card--purchased', isPurchased);

      if (isPurchased) {
        if (drinkId === 'liquid_luck' && player) {
          const left = player.barBuffs.liquidLuckPlaysRemaining;
          refs.statusEl.textContent =
            left > 0 ? `${left} bonus plays left` : 'Used this shift';
        } else if (drinkId === 'high_roller' && player) {
          const left = player.barBuffs.highRollerBetsLeft;
          refs.statusEl.textContent =
            left > 0 ? `${left} bonus bets left` : 'Used this shift';
        } else if (
          drinkId === 'lounge_lizard' &&
          player &&
          loungeLizardSecondsLeft(player, state.timeRemainingSeconds) === null
        ) {
          refs.statusEl.textContent = 'Used this shift';
        } else {
          refs.statusEl.textContent = 'Active this shift';
        }
        refs.buyButton.textContent = 'PURCHASED';
        refs.buyButton.disabled = true;
      } else {
        refs.statusEl.textContent =
          drink.limitPerShift === null
            ? 'Always available during shift'
            : canAfford
              ? 'Limit 1 per shift'
              : `Requires ${formatCash(drink.costCents)} cash`;
        refs.buyButton.textContent =
          drink.costCents === 0
            ? 'Order — Free'
            : `Order — ${formatCash(drink.costCents)}`;
        refs.buyButton.disabled = !inShift || !canAfford;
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
    this.cashValueEl = null;
    this.phaseHintEl = null;
    this.cardRefs.clear();
    this.openState = false;
    this.onBuy = null;
    this.onClose = null;
  }
}
