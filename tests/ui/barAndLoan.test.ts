import { describe, expect, it, vi } from 'vitest';
import { DRINKS, LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import { BarModal } from '../../src/ui/barModal';
import { LoanSharkModal } from '../../src/ui/loanSharkModal';

class MockClassList {
  private readonly set = new Set<string>();

  constructor(private readonly owner: MockElement) {}

  syncFromString(value: string): void {
    this.set.clear();
    for (const token of value.split(/\s+/)) {
      if (token.length > 0) this.set.add(token);
    }
  }

  add(...tokens: string[]): void {
    for (const t of tokens) this.set.add(t);
    this.owner._classNameRaw = [...this.set].join(' ');
  }

  remove(...tokens: string[]): void {
    for (const t of tokens) this.set.delete(t);
    this.owner._classNameRaw = [...this.set].join(' ');
  }

  toggle(token: string, force?: boolean): boolean {
    const shouldAdd = force === undefined ? !this.set.has(token) : force;
    if (shouldAdd) this.set.add(token);
    else this.set.delete(token);
    this.owner._classNameRaw = [...this.set].join(' ');
    return shouldAdd;
  }

  contains(token: string): boolean {
    return this.set.has(token);
  }
}

class MockElement {
  tagName: string;
  _classNameRaw = '';
  classList: MockClassList;
  _textContent = '';
  type = '';
  disabled = false;
  attributes: Record<string, string> = {};
  children: MockElement[] = [];
  listeners: Record<string, Array<(e: unknown) => void>> = {};
  parentElement: MockElement | null = null;
  ownerDocument: MockDocument;

  constructor(tag: string, doc: MockDocument) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.classList = new MockClassList(this);
  }

  get className(): string {
    return this._classNameRaw;
  }

  set className(value: string) {
    this._classNameRaw = value;
    this.classList.syncFromString(value);
  }

  get textContent(): string {
    if (this.children.length === 0) {
      return this._textContent;
    }
    return (
      this._textContent + this.children.map((c) => c.textContent).join('')
    );
  }

  set textContent(value: string) {
    this._textContent = value;
    this.children = [];
  }

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }

  append(...nodes: MockElement[]): void {
    for (const node of nodes) {
      node.parentElement = this;
      this.children.push(node);
    }
  }

  appendChild(node: MockElement): MockElement {
    node.parentElement = this;
    this.children.push(node);
    return node;
  }

  addEventListener(type: string, cb: (e: unknown) => void): void {
    this.listeners[type] = this.listeners[type] ?? [];
    this.listeners[type].push(cb);
  }

  click(): void {
    if (this.disabled) return;
    for (const cb of this.listeners['click'] ?? []) {
      cb({ target: this });
    }
  }

  remove(): void {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter(
        (c) => c !== this,
      );
      this.parentElement = null;
    }
  }

  findAll(predicate: (el: MockElement) => boolean): MockElement[] {
    const out: MockElement[] = [];
    if (predicate(this)) out.push(this);
    for (const child of this.children) {
      out.push(...child.findAll(predicate));
    }
    return out;
  }

  findOne(predicate: (el: MockElement) => boolean): MockElement | undefined {
    return this.findAll(predicate)[0];
  }
}

class MockDocument {
  createElement(tag: string): MockElement {
    return new MockElement(tag, this);
  }
}

function createContainer(): { doc: MockDocument; container: MockElement } {
  const doc = new MockDocument();
  const container = doc.createElement('div');
  return { doc, container };
}

function makeShiftState(overrides?: Partial<GameState>): GameState {
  const base = createInitialState();
  return {
    ...base,
    phase: 'shift',
    ...overrides,
  };
}

describe('BarModal', () => {
  it('mounts, opens, renders Cash-only bar copy & all 7 drinks, and closes cleanly', () => {
    const { container } = createContainer();
    const modal = new BarModal();
    const onBuy = vi.fn();
    const onClose = vi.fn();

    modal.mount(container as unknown as HTMLElement, onBuy, onClose);
    expect(modal.isOpen()).toBe(false);

    const state = makeShiftState();
    state.players[LOCAL_PLAYER_ID].cashCents = 550;

    modal.open(state, LOCAL_PLAYER_ID);
    expect(modal.isOpen()).toBe(true);

    const overlay = container.findOne((el) =>
      el.classList.contains('ptw-modal-overlay'),
    );
    expect(overlay?.classList.contains('is-hidden')).toBe(false);

    expect(container.textContent).toContain('THE TOKEN TAP — ARCADE BAR');
    expect(container.textContent).toContain('Cash: $5.50');

    // The original drinks listed with exact descriptions and cash-only pricing
    expect(container.textContent).toContain('Corporate Espresso');
    expect(container.textContent).toContain('$2.00');
    expect(container.textContent).toContain(DRINKS.espresso.description);

    expect(container.textContent).toContain('Liquid Luck Beer');
    expect(container.textContent).toContain('$3.00');
    expect(container.textContent).toContain(DRINKS.liquid_luck.description);

    expect(container.textContent).toContain('House Tap Water');
    expect(container.textContent).toContain('Free');
    expect(container.textContent).toContain(DRINKS.tap_water.description);

    const cards = container.findAll((el) =>
      el.classList.contains('bar-modal-card'),
    );
    expect(cards).toHaveLength(7);

    // Click each drink button
    const buyButtons = container.findAll((el) =>
      el.classList.contains('bar-modal-buy-btn'),
    );
    expect(buyButtons).toHaveLength(7);
    expect(buyButtons.every((b) => !b.disabled)).toBe(true);

    buyButtons[0].click();
    buyButtons[1].click();
    buyButtons[6].click();
    expect(onBuy).toHaveBeenNthCalledWith(1, 'espresso');
    expect(onBuy).toHaveBeenNthCalledWith(2, 'liquid_luck');
    expect(onBuy).toHaveBeenNthCalledWith(3, 'tap_water');

    // Close button invokes onClose
    const closeBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'Close (Esc)',
    );
    expect(closeBtn).toBeDefined();
    closeBtn!.click();
    expect(onClose).toHaveBeenCalledTimes(1);

    // Backdrop click also invokes onClose when open
    overlay!.click();
    expect(onClose).toHaveBeenCalledTimes(2);

    modal.close();
    expect(modal.isOpen()).toBe(false);
    expect(overlay?.classList.contains('is-hidden')).toBe(true);

    modal.unmount();
    expect(container.children).toHaveLength(0);
  });

  it('disables limited buff drinks once bought (PURCHASED) or when cash is insufficient, while keeping House Tap Water orderable during shift', () => {
    const { container } = createContainer();
    const modal = new BarModal();
    const onBuy = vi.fn();
    modal.mount(container as unknown as HTMLElement, onBuy, vi.fn());

    const state = makeShiftState();
    state.players[LOCAL_PLAYER_ID].cashCents = 250; // enough for espresso ($2) not liquid_luck ($3)
    state.players[LOCAL_PLAYER_ID].barBuffs.boughtDrinksThisShift = [
      'espresso',
    ];
    state.players[LOCAL_PLAYER_ID].barBuffs.espressoActive = true;

    modal.open(state, LOCAL_PLAYER_ID);

    const cards = container.findAll((el) =>
      el.classList.contains('bar-modal-card'),
    );
    const espressoBtn = cards[0].findOne((el) =>
      el.classList.contains('bar-modal-buy-btn'),
    )!;
    const luckBtn = cards[1].findOne((el) =>
      el.classList.contains('bar-modal-buy-btn'),
    )!;
    const waterBtn = cards[6].findOne((el) =>
      el.classList.contains('bar-modal-buy-btn'),
    )!;

    expect(espressoBtn.textContent).toBe('PURCHASED');
    expect(espressoBtn.disabled).toBe(true);

    expect(luckBtn.disabled).toBe(true);
    expect(luckBtn.textContent).not.toBe('PURCHASED');

    expect(waterBtn.disabled).toBe(false);
    waterBtn.click();
    expect(onBuy).toHaveBeenCalledWith('tap_water');

    // During pre_shift, even tap water is disabled
    const preShift = createInitialState();
    preShift.phase = 'pre_shift';
    preShift.players[LOCAL_PLAYER_ID].cashCents = 1000;
    modal.update(preShift, LOCAL_PLAYER_ID);

    expect(espressoBtn.disabled).toBe(true);
    expect(luckBtn.disabled).toBe(true);
    expect(waterBtn.disabled).toBe(true);
  });

  it('lists the new drinks before tap water and disables one already bought', () => {
    const { container } = createContainer();
    const modal = new BarModal();
    const onBuy = vi.fn();
    modal.mount(container as unknown as HTMLElement, onBuy, vi.fn());

    const state = makeShiftState({ timeRemainingSeconds: 600 });
    const player = state.players[LOCAL_PLAYER_ID];
    player.cashCents = 1000;
    player.barBuffs.boughtDrinksThisShift = ['double_shot', 'lounge_lizard', 'high_roller'];
    player.barBuffs.loungeLizardEndsAtSeconds = 420;
    player.barBuffs.highRollerBetsLeft = 2;
    modal.open(state, LOCAL_PLAYER_ID);

    const byClass = (name: string): MockElement[] =>
      container.findAll((el) => el.classList.contains(name));
    expect(byClass('bar-modal-card-name').map((el) => el.textContent)).toEqual([
      'Corporate Espresso',
      'Liquid Luck Beer',
      'Double Shot',
      'Cold Brew',
      'Lounge Lizard',
      'High Roller',
      'House Tap Water',
    ]);
    const buttons = byClass('bar-modal-buy-btn');
    expect(buttons.map((b) => b.disabled)).toEqual([false, false, true, false, true, true, false]);
    expect(buttons[2].textContent).toBe('PURCHASED');
    buttons[3].click();
    expect(onBuy).toHaveBeenCalledWith('cold_brew');

    const statuses = (): string[] => byClass('bar-modal-card-status').map((el) => el.textContent);
    expect([statuses()[2], statuses()[4], statuses()[5]]).toEqual([
      'Active this shift',
      'Active this shift',
      '2 bonus bets left',
    ]);
    // Once they have run out, the limit still holds but nothing is called active.
    player.barBuffs.highRollerBetsLeft = 0;
    state.timeRemainingSeconds = 420;
    modal.update(state, LOCAL_PLAYER_ID);
    expect([statuses()[4], statuses()[5]]).toEqual(['Used this shift', 'Used this shift']);
  });
});

describe('LoanSharkModal', () => {
  it('renders title, Cash/Debt readouts, terms note, and Borrow presets when debt is zero during shift', () => {
    const { container } = createContainer();
    const modal = new LoanSharkModal();
    const onBorrow = vi.fn();
    const onRepay = vi.fn();
    const onClose = vi.fn();

    modal.mount(
      container as unknown as HTMLElement,
      onBorrow,
      onRepay,
      onClose,
    );

    const state = makeShiftState();
    state.players[LOCAL_PLAYER_ID].cashCents = 300;
    modal.open(state, LOCAL_PLAYER_ID);

    expect(modal.isOpen()).toBe(true);
    expect(container.textContent).toContain("FRANK'S VIP LOANS — CASH ONLY");
    expect(container.textContent).toContain('Cash: $3.00');
    expect(container.textContent).toContain('Current Debt: $0.00');
    expect(container.textContent).toContain(
      'Repay 2x by next shift. Unpaid debt compounds +50% per shift; 2+ shifts overdue: Frank takes half your cash each shift, locker included.',
    );

    const borrowButtons = container.findAll((el) =>
      el.classList.contains('loan-modal-borrow-btn'),
    );
    expect(borrowButtons).toHaveLength(3);
    expect(borrowButtons[0].textContent).toBe('$5.00 → Owe $10.00');
    expect(borrowButtons[1].textContent).toBe('$10.00 → Owe $20.00');
    expect(borrowButtons[2].textContent).toBe('$15.00 → Owe $30.00');
    expect(borrowButtons.every((b) => !b.disabled)).toBe(true);

    borrowButtons[0].click();
    borrowButtons[1].click();
    borrowButtons[2].click();
    expect(onBorrow).toHaveBeenNthCalledWith(1, 500);
    expect(onBorrow).toHaveBeenNthCalledWith(2, 1000);
    expect(onBorrow).toHaveBeenNthCalledWith(3, 1500);

    // Repay section hidden & repay buttons disabled when debt === 0
    const repaySection = container.findOne((el) =>
      el.classList.contains('loan-modal-repay-section'),
    );
    expect(repaySection?.classList.contains('is-hidden')).toBe(true);
    const repayButtons = container.findAll((el) =>
      el.classList.contains('loan-modal-repay-btn'),
    );
    expect(repayButtons.every((b) => b.disabled)).toBe(true);

    const closeBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'Close (Esc)',
    );
    closeBtn!.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('disables Borrow buttons during pre_shift with availability hint', () => {
    const { container } = createContainer();
    const modal = new LoanSharkModal();
    modal.mount(
      container as unknown as HTMLElement,
      vi.fn(),
      vi.fn(),
      vi.fn(),
    );

    const state = createInitialState();
    state.phase = 'pre_shift';
    modal.open(state, LOCAL_PLAYER_ID);

    expect(container.textContent).toContain('Loans available once shift starts');
    const borrowButtons = container.findAll((el) =>
      el.classList.contains('loan-modal-borrow-btn'),
    );
    expect(borrowButtons.every((b) => b.disabled)).toBe(true);
  });

  it('before a shift, says locker cash cannot be used here, only when there is some', () => {
    const { container } = createContainer();
    const modal = new LoanSharkModal();
    modal.mount(container as unknown as HTMLElement, vi.fn(), vi.fn(), vi.fn());
    const hint = () => container.findOne((el) => el.classList.contains('loan-modal-locker-hint'))!;
    const state = createInitialState();
    modal.open(state, LOCAL_PLAYER_ID);
    expect([hint().textContent, hint().classList.contains('is-hidden')]).toEqual(['', true]);
    state.players[LOCAL_PLAYER_ID].locker.cashCents = 2050;
    modal.update(state, LOCAL_PLAYER_ID);
    expect(hint().textContent).toBe("The $20.50 in your locker can't be used here.");
    expect(hint().classList.contains('is-hidden')).toBe(false);
    modal.update({ ...state, phase: 'shift' }, LOCAL_PLAYER_ID);
    expect(hint().classList.contains('is-hidden')).toBe(true);
  });

  it('displays overdue debt status badges, disables borrow, and handles partial/full/all-cash repayments', () => {
    const { container } = createContainer();
    const modal = new LoanSharkModal();
    const onBorrow = vi.fn();
    const onRepay = vi.fn();
    modal.mount(
      container as unknown as HTMLElement,
      onBorrow,
      onRepay,
      vi.fn(),
    );

    // Case 1: overdueShifts === 0, cash = $8.00, debt = $10.00
    const state = makeShiftState();
    state.players[LOCAL_PLAYER_ID].cashCents = 800;
    state.players[LOCAL_PLAYER_ID].loan = {
      debtCents: 1000,
      overdueShifts: 0,
      borrowedThisShift: true,
      lastGarnishedCents: 0,
    };
    modal.open(state, LOCAL_PLAYER_ID);

    const statusBadge = container.findOne((el) =>
      el.classList.contains('loan-modal-status-badge'),
    );
    expect(statusBadge?.classList.contains('is-hidden')).toBe(false);
    expect(statusBadge?.textContent).toBe('DUE NEXT SHIFT');
    expect(container.textContent).toContain('Pay off existing debt first');
    expect(container.textContent).toContain('Current Debt: $10.00');

    const borrowButtons = container.findAll((el) =>
      el.classList.contains('loan-modal-borrow-btn'),
    );
    expect(borrowButtons.every((b) => b.disabled)).toBe(true);

    const repaySection = container.findOne((el) =>
      el.classList.contains('loan-modal-repay-section'),
    );
    expect(repaySection?.classList.contains('is-hidden')).toBe(false);

    const payFiveBtn = container.findOne((el) =>
      el.classList.contains('loan-modal-repay-five'),
    )!;
    const payFullBtn = container.findOne((el) =>
      el.classList.contains('loan-modal-repay-full'),
    )!;
    const payAllBtn = container.findOne((el) =>
      el.classList.contains('loan-modal-repay-all'),
    )!;

    expect(payFiveBtn.textContent).toBe('Pay $5.00');
    expect(payFiveBtn.disabled).toBe(false);
    expect(payFullBtn.textContent).toBe('Pay Full Debt ($10.00)');
    expect(payFullBtn.disabled).toBe(true);
    expect(payAllBtn.textContent).toBe('Pay All Cash ($8.00)');
    expect(payAllBtn.classList.contains('is-hidden')).toBe(false);
    expect(payAllBtn.disabled).toBe(false);

    payFiveBtn.click();
    payAllBtn.click();
    expect(onRepay).toHaveBeenNthCalledWith(1, 500);
    expect(onRepay).toHaveBeenNthCalledWith(2, 800);

    // Case 2: overdueShifts === 1, cash = $15.00, debt = $10.00
    state.players[LOCAL_PLAYER_ID].cashCents = 1500;
    state.players[LOCAL_PLAYER_ID].loan.overdueShifts = 1;
    modal.update(state, LOCAL_PLAYER_ID);

    expect(statusBadge?.textContent).toBe('DUE NOW');
    expect(payFiveBtn.disabled).toBe(false);
    expect(payFullBtn.disabled).toBe(false);
    expect(payAllBtn.classList.contains('is-hidden')).toBe(true);
    expect(payAllBtn.disabled).toBe(true);

    payFullBtn.click();
    expect(onRepay).toHaveBeenNthCalledWith(3, 1000);

    // Case 3: overdueShifts >= 2, cash = $6.00, debt = $5.00 (Pay $5.00 disabled when debt <= 500)
    state.players[LOCAL_PLAYER_ID].cashCents = 600;
    state.players[LOCAL_PLAYER_ID].loan.debtCents = 500;
    state.players[LOCAL_PLAYER_ID].loan.overdueShifts = 2;
    modal.update(state, LOCAL_PLAYER_ID);

    expect(statusBadge?.textContent).toBe('OVERDUE — FRANK TAKES HALF YOUR CASH, LOCKER INCLUDED');
    expect(payFiveBtn.disabled).toBe(true);
    expect(payFullBtn.textContent).toBe('Pay Full Debt ($5.00)');
    expect(payFullBtn.disabled).toBe(false);

    // Case 4: cash = $0.00, debt = $5.00 -> Pay All Cash hidden/disabled
    state.players[LOCAL_PLAYER_ID].cashCents = 0;
    modal.update(state, LOCAL_PLAYER_ID);
    expect(payFiveBtn.disabled).toBe(true);
    expect(payFullBtn.disabled).toBe(true);
    expect(payAllBtn.classList.contains('is-hidden')).toBe(true);
    expect(payAllBtn.disabled).toBe(true);
  });
});
