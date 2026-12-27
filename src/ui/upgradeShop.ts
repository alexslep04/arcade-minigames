import { DEED_PAYMENTS, UPGRADES } from '../sim/config';
import { ownedCounterfeits, ownedTickets } from '../sim/savings';
import type { GameState, PlayerId, UpgradeId } from '../sim/types';
import { buildDeedView, deedPaidText, type DeedView } from './deedModel';
import {
  balanceText, buildUpgradePayment, startingUpgradePayment, type UpgradeOutcome, upgradeOutcomeText,
  type UpgradePayment, upgradeRiskText,
} from './upgradePaymentModel';

const UPGRADE_ORDER: readonly UpgradeId[] = [
  'ticket_printer',
  'deep_pockets',
  'loyalty_card',
  'piggy_bank',
  'spare_change',
  'double_trouble',
  'sticky_fingers',
];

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

interface PaymentRefs {
  root: HTMLDivElement;
  title: HTMLHeadingElement;
  slider: HTMLInputElement;
  amounts: HTMLParagraphElement;
  risk: HTMLParagraphElement;
}

interface DeedRefs {
  root: HTMLElement;
  paid: HTMLSpanElement;
  rows: { root: HTMLLIElement; status: HTMLSpanElement; perk: HTMLParagraphElement }[];
  actions: HTMLDivElement;
  payButton: HTMLButtonElement;
  quota: HTMLSpanElement;
  refusal: HTMLSpanElement;
  cash: HTMLParagraphElement;
  boss: HTMLDivElement;
  bossLines: HTMLParagraphElement[];
  won: HTMLParagraphElement;
}

const DEED_STATUS_LABELS: Record<DeedView['rows'][number]['status'], string> = {
  paid: 'Paid',
  next: 'Next',
  later: 'Later',
};

export class UpgradeShopModal {
  private overlay: HTMLDivElement | null = null;
  private balanceValueEl: HTMLSpanElement | null = null;
  private fakesEl: HTMLDivElement | null = null;
  private noticeEl: HTMLParagraphElement | null = null;
  private gridEl: HTMLDivElement | null = null;
  private footerEl: HTMLDivElement | null = null;
  private panelEl: HTMLDivElement | null = null;
  private paymentRefs: PaymentRefs | null = null;
  private deedRefs: DeedRefs | null = null;
  /** What was last shown; the payment step pays from it. */
  private shown: { state: GameState; playerId: PlayerId } | null = null;
  /** The open payment step, if any. */
  private paying: { upgradeId: UpgradeId; fakes: number } | null = null;
  /** The button or slider that took the last press that counted. */
  private lastPressed: HTMLElement | null = null;
  private cardRefs = new Map<UpgradeId, UpgradeCardRefs>();
  private openState = false;
  private onBuy: ((id: UpgradeId, counterfeits: number) => void) | null = null;
  private onClose: (() => void) | null = null;
  private onStep: (() => void) | null = null;
  private onPayDeed: (() => void) | null = null;

  /**
   * `onBuy` answers with `showOutcome`, `onPayDeed` with `showDeedPaid`; `onStep` hears the payment
   * step open and close at a button.
   */
  mount(
    container: HTMLElement,
    onBuy: (id: UpgradeId, counterfeits: number) => void,
    onClose: () => void,
    onStep: () => void = () => {},
    onPayDeed: () => void = () => {},
  ): void {
    this.unmount();

    this.onBuy = onBuy;
    this.onClose = onClose;
    this.onStep = onStep;
    this.onPayDeed = onPayDeed;

    const doc = container.ownerDocument;

    const overlay = doc.createElement('div');
    overlay.className = 'ptw-modal-overlay is-hidden';
    // A slider drag let go over the backdrop is no click on the backdrop.
    let pressedInside = false;
    overlay.addEventListener('pointerdown', (event) => {
      pressedInside = event.target !== overlay;
    });
    overlay.addEventListener('click', (event) => {
      // Nor is the second click of a double click, left there as the window shrank to the payment step.
      if (event.target === overlay && !pressedInside && !(event.detail > 1) && this.openState) {
        this.onClose?.();
      }
    });

    const panel = doc.createElement('div');
    panel.className = 'ptw-modal-panel shop-panel';
    panel.setAttribute('role', 'dialog');
    panel.tabIndex = -1;
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', 'Prize Counter Team Upgrades');
    // A held key presses once: its repeats would press whatever has the focus next.
    panel.addEventListener('keydown', (event) => {
      if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
    });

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

    const fakesBadge = doc.createElement('div');
    fakesBadge.className = 'shop-fakes is-hidden';

    const balances = doc.createElement('div');
    balances.className = 'shop-balances';
    balances.append(balanceBadge, fakesBadge);
    header.append(titleWrap, balances);

    // What the last purchase came to; above the part that scrolls, so it is always in view.
    const notice = doc.createElement('p');
    notice.className = 'shop-notice';
    notice.setAttribute('role', 'status');

    // Grid of upgrades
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
      this.onPress(buyButton, () => this.pressBuy(upgradeId));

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
    this.onPress(closeBtn, () => this.onClose?.());

    footer.appendChild(closeBtn);

    const deed = this.createDeedSection(doc);
    const payment = this.createPaymentStep(doc);
    const body = doc.createElement('div');
    body.className = 'shop-body';
    body.append(deed.root, grid, payment.root);
    panel.append(header, notice, body, footer);
    overlay.appendChild(panel);
    container.appendChild(overlay);

    this.overlay = overlay;
    this.balanceValueEl = balanceValue;
    this.fakesEl = fakesBadge;
    this.noticeEl = notice;
    this.gridEl = grid;
    this.footerEl = footer;
    this.panelEl = panel;
    this.paymentRefs = payment;
    this.deedRefs = deed;
    this.openState = false;
  }

  /** Buying the arcade in four payments. Built once and kept, so the focus and the scroll position survive paying. */
  private createDeedSection(doc: Document): DeedRefs {
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => {
      const node = doc.createElement(tag);
      node.className = className;
      node.textContent = text;
      return node;
    };
    const root = el('section', 'shop-deed');
    root.setAttribute('aria-label', 'Buy the Arcade');

    const top = el('div', 'shop-card-top');
    const paid = el('span', 'shop-deed-paid');
    top.append(el('h3', 'shop-deed-title', 'Buy the Arcade'), paid);

    const list = el('ol', 'shop-deed-rows');
    const rows = Array.from({ length: DEED_PAYMENTS }, (_, i) => {
      const row = el('li', 'shop-deed-row');
      const status = el('span', 'shop-deed-status');
      const perk = el('p', 'shop-deed-perk');
      row.append(el('span', 'shop-deed-payment', `Payment ${i + 1}`), status, perk);
      list.append(row);
      return { root: row, status, perk };
    });

    const actions = el('div', 'shop-deed-actions');
    const payButton = el('button', 'ptw-btn ptw-btn--primary shop-deed-pay');
    payButton.type = 'button';
    payButton.setAttribute('aria-describedby', 'ptw-deed-quota ptw-deed-refusal');
    this.onPress(payButton, () => {
      const { shown } = this;
      if (shown && buildDeedView(shown.state, shown.playerId).button?.refusal === null) this.onPayDeed?.();
    });
    const quota = el('span', 'shop-deed-quota');
    quota.id = 'ptw-deed-quota';
    const refusal = el('span', 'shop-deed-refusal');
    refusal.id = 'ptw-deed-refusal';
    actions.append(payButton, quota, refusal);

    const cash = el('p', 'shop-deed-cash');
    const boss = el('div', 'shop-deed-boss is-hidden');
    const bossLines = [el('p', 'shop-deed-boss-line'), el('p', 'shop-deed-boss-line')];
    boss.append(...bossLines);
    const won = el('p', 'shop-deed-won is-hidden');

    root.append(top, list, won, boss, actions, cash);
    return { root, paid, rows, actions, payButton, quota, refusal, cash, boss, bossLines, won };
  }

  private showDeed(view: DeedView): void {
    const refs = this.deedRefs;
    if (!refs) return;
    refs.paid.textContent = view.paid ?? '';
    refs.cash.textContent = view.cash;
    view.rows.forEach(({ perk, status }, i) => {
      const row = refs.rows[i];
      row.perk.textContent = perk;
      row.status.textContent = view.won ? 'On' : DEED_STATUS_LABELS[status];
      row.root.classList.toggle('shop-deed-row--on', view.won !== null || status === 'paid');
      row.root.classList.toggle('shop-deed-row--next', status === 'next');
    });
    refs.won.textContent = view.won ?? '';
    refs.won.classList.toggle('is-hidden', view.won === null);
    refs.bossLines.forEach((line, i) => {
      line.textContent = view.boss?.[i] ?? '';
      line.classList.toggle('is-hidden', line.textContent === '');
    });
    refs.boss.classList.toggle('is-hidden', view.boss === null);

    const { button } = view;
    if (button) {
      refs.payButton.textContent = button.label;
      // Not `disabled`, which would drop the focus right after paying.
      refs.payButton.setAttribute('aria-disabled', String(button.refusal !== null));
      refs.quota.textContent = button.quota;
      refs.refusal.textContent = button.refusal ?? '';
    } else if (refs.payButton.ownerDocument.activeElement === refs.payButton) {
      this.panelEl?.focus({ preventScroll: true });
    }
    refs.actions.classList.toggle('is-hidden', button === null);
  }

  /** After a deed payment, with what it brought. `state` is the one after. */
  showDeedPaid(state: GameState, playerId: PlayerId): void {
    this.update(state, playerId);
    if (this.noticeEl) {
      this.noticeEl.textContent = deedPaidText(state);
      this.noticeEl.classList.remove('shop-notice--bad');
    }
    // The payment that wins comes back from the ending screen, whose button had the focus.
    if (state.deed.owner !== null) this.panelEl?.focus({ preventScroll: true });
  }

  /** The step that asks how many of the tickets are fake. Built once and kept, so a drag and the focus survive. */
  private createPaymentStep(doc: Document): PaymentRefs {
    const root = doc.createElement('div');
    root.className = 'shop-payment is-hidden';

    const title = doc.createElement('h3');
    title.className = 'shop-card-name';

    const label = doc.createElement('label');
    label.className = 'shop-payment-label';
    label.htmlFor = 'ptw-shop-fakes';
    label.textContent = 'Counterfeit tickets to use';

    const slider = doc.createElement('input');
    slider.id = 'ptw-shop-fakes';
    slider.type = 'range';
    slider.className = 'shop-payment-slider';
    slider.step = '1';
    slider.addEventListener('mousedown', (event) => {
      // Refused, the press neither moves the slider nor takes the focus.
      if (!this.takesPress(slider, event)) event.preventDefault();
    });
    slider.addEventListener('input', () => this.showPayment(Number(slider.value)));

    const amounts = doc.createElement('p');
    amounts.className = 'shop-payment-amounts';
    const risk = doc.createElement('p');
    risk.className = 'shop-payment-risk';
    const hint = doc.createElement('p');
    hint.className = 'shop-card-desc';
    hint.textContent =
      'If you are caught, you lose the fakes, keep your real tickets, and a guard follows you all shift.';

    const actions = doc.createElement('div');
    actions.className = 'shop-payment-actions';
    const back = doc.createElement('button');
    back.type = 'button';
    back.className = 'ptw-btn ptw-btn--secondary';
    back.textContent = 'Back';
    this.onPress(back, () => {
      if (this.leavePayment()) this.onStep?.();
    });
    const pay = doc.createElement('button');
    pay.type = 'button';
    pay.className = 'ptw-btn ptw-btn--primary';
    pay.textContent = 'Pay';
    this.onPress(pay, () => {
      if (this.paying) this.onBuy?.(this.paying.upgradeId, this.paying.fakes);
    });
    actions.append(back, pay);

    root.append(title, label, slider, amounts, risk, hint, actions);
    return { root, title, slider, amounts, risk };
  }

  /**
   * The later presses of a double click count only on the control that took the first: the payment
   * step opens and closes under the pointer, and nothing there may be pressed unasked.
   */
  private takesPress(control: HTMLElement, event: MouseEvent): boolean {
    if (event.detail > 1 && this.lastPressed !== control) return false;
    this.lastPressed = control;
    return true;
  }

  private onPress(button: HTMLButtonElement, act: () => void): void {
    button.addEventListener('click', (event) => {
      if (this.takesPress(button, event)) act();
    });
  }

  /** Buys at once, or asks how many of the tickets are fake when there are any. */
  private pressBuy(upgradeId: UpgradeId): void {
    if (!this.shown) return;
    const { state, playerId } = this.shown;
    if (ownedCounterfeits(state.players[playerId]) === 0) {
      this.onBuy?.(upgradeId, 0);
      return;
    }
    const refs = this.paymentRefs;
    const start = startingUpgradePayment(state, playerId, upgradeId);
    if (!refs || !start.affordable) return;
    this.paying = { upgradeId, fakes: start.fakes };
    if (this.noticeEl) this.noticeEl.textContent = '';
    refs.title.textContent =
      `${UPGRADES[upgradeId].name}, level ${state.upgrades[upgradeId] + 1} — ${start.cost.toLocaleString()} 🎟️`;
    // The limits first: a slider clamps its value to them.
    refs.slider.min = String(start.minFakes);
    refs.slider.max = String(start.maxFakes);
    refs.slider.value = String(start.fakes);
    this.describePayment(start);
    this.showStep(true);
    refs.slider.focus();
    this.onStep?.();
  }

  private showPayment(fakes: number): void {
    if (!this.paying || !this.shown) return;
    const { state, playerId } = this.shown;
    const payment = buildUpgradePayment(state, playerId, this.paying.upgradeId, fakes);
    this.paying.fakes = payment.fakes;
    this.describePayment(payment);
  }

  private describePayment(payment: UpgradePayment): void {
    const refs = this.paymentRefs;
    if (!refs) return;
    const amounts = `${payment.fakes.toLocaleString()} counterfeit + ${payment.real.toLocaleString()} real`;
    const risk = upgradeRiskText(payment);
    refs.amounts.textContent = amounts;
    refs.risk.textContent = risk;
    refs.risk.classList.toggle('shop-payment-risk--real', payment.riskPercent > 0);
    refs.slider.setAttribute('aria-valuetext', `${amounts}. ${risk}`);
  }

  /** The payment step takes the place of the deed, the upgrades and Close. */
  private showStep(paying: boolean): void {
    this.paymentRefs?.root.classList.toggle('is-hidden', !paying);
    this.deedRefs?.root.classList.toggle('is-hidden', paying);
    this.gridEl?.classList.toggle('is-hidden', paying);
    this.footerEl?.classList.toggle('is-hidden', paying);
  }

  /** Back to the upgrades. False when no payment step was open. */
  leavePayment(): boolean {
    if (!this.paying) return false;
    const { upgradeId } = this.paying;
    this.paying = null;
    this.showStep(false);
    this.cardRefs.get(upgradeId)?.buyButton.focus();
    return true;
  }

  /** After a purchase: back to the upgrades, with what came of it. `state` is the one after. */
  showOutcome(state: GameState, playerId: PlayerId, upgradeId: UpgradeId, outcome: UpgradeOutcome): void {
    this.update(state, playerId);
    if (this.leavePayment()) {
      // Not on Buy, which pays at once when no fakes are left, nor on Close, which would hide the message.
      this.panelEl?.focus({ preventScroll: true });
    }
    if (this.noticeEl) {
      this.noticeEl.textContent = upgradeOutcomeText(state, upgradeId, outcome);
      this.noticeEl.classList.toggle('shop-notice--bad', outcome !== 'bought');
    }
  }

  open(state: GameState, playerId: PlayerId): void {
    if (!this.overlay) return;
    this.openState = true;
    this.update(state, playerId);
    this.overlay.classList.remove('is-hidden');
  }

  update(state: GameState, playerId: PlayerId): void {
    if (!this.overlay) return;

    this.shown = { state, playerId };
    this.showDeed(buildDeedView(state, playerId));
    if (this.balanceValueEl) {
      this.balanceValueEl.textContent = balanceText('Tickets', ownedTickets(state, playerId), state.tickets);
    }
    if (this.fakesEl) {
      const player = state.players[playerId];
      const fakes = ownedCounterfeits(player);
      this.fakesEl.textContent = balanceText('Counterfeits', fakes, player.pockets.counterfeits);
      this.fakesEl.classList.toggle('is-hidden', fakes === 0);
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

      refs.effectSummary.textContent = formatNextLevelSummary(upgradeId, level);
      refs.effectSummary.classList.toggle('shop-card-effect--maxed', isMaxed);

      if (isMaxed) {
        refs.buyButton.textContent = 'MAXED';
        refs.buyButton.disabled = true;
      } else {
        const nextCost = cfg.costs[level];
        refs.buyButton.textContent = `Buy — ${nextCost.toLocaleString()} 🎟️`;
        refs.buyButton.disabled = !buildUpgradePayment(state, playerId, upgradeId, 0).affordable;
      }
    }
  }

  close(): void {
    this.openState = false;
    this.paying = null;
    this.lastPressed = null;
    this.showStep(false);
    if (this.noticeEl) this.noticeEl.textContent = '';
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
    this.fakesEl = null;
    this.noticeEl = null;
    this.gridEl = null;
    this.footerEl = null;
    this.panelEl = null;
    this.paymentRefs = null;
    this.deedRefs = null;
    this.shown = null;
    this.paying = null;
    this.lastPressed = null;
    this.cardRefs.clear();
    this.openState = false;
    this.onBuy = null;
    this.onClose = null;
    this.onStep = null;
    this.onPayDeed = null;
  }
}
