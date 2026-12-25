import { describe, expect, it, vi } from 'vitest';
import { mockSound } from '../minigames/sfxHarness';
import { BACCARAT_CONFIG, HIGH_LOW_DICE_CONFIG } from '../../src/sim/config';
import type { BaccaratState, HighLowDiceState } from '../../src/sim/types';
import { BaccaratView } from '../../src/minigames/baccaratView';
import { DiceView } from '../../src/minigames/diceView';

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
  style: Record<string, string> = {};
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

  get innerHTML(): string {
    throw new Error('innerHTML access is forbidden in safe-DOM views');
  }

  set innerHTML(_value: string) {
    throw new Error('innerHTML mutation is forbidden in safe-DOM views');
  }

  get visibleTextContent(): string {
    if (
      this.style.display === 'none' ||
      this.classList.contains('is-hidden')
    ) {
      return '';
    }
    if (this.children.length === 0) {
      return this._textContent;
    }
    return (
      this._textContent +
      this.children.map((c) => c.visibleTextContent).join(' ')
    );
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

function makeBaccaratState(overrides?: Partial<BaccaratState>): BaccaratState {
  return {
    phase: 'betting',
    shoe: [],
    playerHand: [],
    bankerHand: [],
    betTarget: null,
    betCents: 0,
    outcome: null,
    payoutCents: 0,
    playerTotal: 0,
    bankerTotal: 0,
    ...overrides,
  };
}

function makeDiceState(
  overrides?: Partial<HighLowDiceState>,
): HighLowDiceState {
  return {
    phase: 'betting',
    betTarget: null,
    betCents: 0,
    dice: null,
    total: null,
    won: null,
    payoutCents: 0,
    pendingBets: [],
    ...overrides,
  };
}

describe('BaccaratView', () => {
  it('renders Player/Banker/Tie buttons, Cash chip presets, disables unaffordable bets, and invokes callbacks', () => {
    const { container } = createContainer();
    const onBet = vi.fn();
    const onReset = vi.fn();
    const onExit = vi.fn();
    const view = new BaccaratView({ sound: mockSound(), onBet, onReset, onExit });

    view.mount(container as unknown as HTMLElement);
    view.update(makeBaccaratState(), 250); // $2.50: can afford $1 and $2, not $5

    expect(container.textContent).toContain('BACCARAT');
    expect(container.textContent).toContain('$2.50');
    expect(container.textContent).not.toMatch(/ticket/i);
    expect(container.textContent).not.toMatch(/quota/i);

    const playerBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'Player (1:1)',
    )!;
    const bankerBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'Banker (0.95:1)',
    )!;
    const tieBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'Tie (8:1)',
    )!;
    expect(playerBtn).toBeDefined();
    expect(bankerBtn).toBeDefined();
    expect(tieBtn).toBeDefined();

    // Verify all chip presets exist from BACCARAT_CONFIG.betPresetsCents
    const expectedLabels = BACCARAT_CONFIG.betPresetsCents.map(
      (c) => `$${(c / 100).toFixed(2)}`,
    );
    const chipButtons = expectedLabels.map((label) =>
      container.findOne(
        (el) => el.tagName === 'BUTTON' && el.textContent === label,
      ),
    );
    expect(chipButtons.every((b) => b !== undefined)).toBe(true);
    expect(chipButtons[0]!.disabled).toBe(false); // $1.00
    expect(chipButtons[1]!.disabled).toBe(false); // $2.00
    expect(chipButtons[2]!.disabled).toBe(true); // $5.00 unaffordable

    const dealBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'Deal',
    )!;
    expect(dealBtn).toBeDefined();
    expect(dealBtn.disabled).toBe(false);

    // Select Banker + $2.00 and click Deal
    bankerBtn.click();
    chipButtons[1]!.click();
    dealBtn.click();
    expect(onBet).toHaveBeenCalledTimes(1);
    expect(onBet).toHaveBeenCalledWith('banker', 200);

    // Drop cash below selected bet ($2.00) -> Deal must disable
    view.update(makeBaccaratState(), 150);
    expect(dealBtn.disabled).toBe(true);

    // Stand Up (Esc) calls onExit
    const standUpBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'Stand Up (Esc)',
    )!;
    expect(standUpBtn).toBeDefined();
    standUpBtn.click();
    expect(onExit).toHaveBeenCalledTimes(1);

    view.unmount();
    expect(container.children).toHaveLength(0);
  });

  it('displays resolved totals, outcome banners, Cash payout, disables Deal, and wires New Hand -> onReset', () => {
    const { container } = createContainer();
    const onBet = vi.fn();
    const onReset = vi.fn();
    const onExit = vi.fn();
    const view = new BaccaratView({ sound: mockSound(), onBet, onReset, onExit });

    view.mount(container as unknown as HTMLElement);

    // Player win
    view.update(
      makeBaccaratState({
        phase: 'resolved',
        betTarget: 'player',
        betCents: 200,
        outcome: 'player_win',
        payoutCents: 400,
        playerTotal: 8,
        bankerTotal: 5,
      }),
      700,
    );

    expect(container.visibleTextContent).toContain('Player: 8');
    expect(container.visibleTextContent).toContain('Banker: 5');
    expect(container.visibleTextContent).toContain('PLAYER WINS');
    expect(container.visibleTextContent).toContain('$2.00');

    const dealBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'Deal',
    )!;
    expect(dealBtn.disabled).toBe(true);

    const newHandBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'New Hand',
    )!;
    expect(newHandBtn).toBeDefined();
    expect(newHandBtn.disabled).toBe(false);
    newHandBtn.click();
    expect(onReset).toHaveBeenCalledTimes(1);

    // Tie — Push when betting on player
    view.update(
      makeBaccaratState({
        phase: 'resolved',
        betTarget: 'player',
        betCents: 100,
        outcome: 'tie',
        payoutCents: 100,
        playerTotal: 6,
        bankerTotal: 6,
      }),
      700,
    );
    expect(container.visibleTextContent).toContain('TIE — PUSH');

    // Tie Wins when betting on tie
    view.update(
      makeBaccaratState({
        phase: 'resolved',
        betTarget: 'tie',
        betCents: 100,
        outcome: 'tie',
        payoutCents: 900,
        playerTotal: 7,
        bankerTotal: 7,
      }),
      1500,
    );
    expect(container.visibleTextContent).toContain('TIE WINS!');
    expect(container.visibleTextContent).toContain('$8.00');

    // Banker win
    view.update(
      makeBaccaratState({
        phase: 'resolved',
        betTarget: 'banker',
        betCents: 500,
        outcome: 'banker_win',
        payoutCents: 950,
        playerTotal: 4,
        bankerTotal: 9,
      }),
      1950,
    );
    expect(container.visibleTextContent).toContain('BANKER WINS');
    expect(container.visibleTextContent).toContain('$4.50');
  });

  it('builds the entire Baccarat overlay with safe DOM (zero innerHTML access)', () => {
    const { container } = createContainer();
    const view = new BaccaratView({
      sound: mockSound(),
      onBet: vi.fn(),
      onReset: vi.fn(),
      onExit: vi.fn(),
    });
    // MockElement throws on any innerHTML read or write
    expect(() => {
      view.mount(container as unknown as HTMLElement);
      view.update(makeBaccaratState(), 500);
      view.update(
        makeBaccaratState({
          phase: 'resolved',
          betTarget: 'player',
          betCents: 100,
          outcome: 'player_win',
          payoutCents: 200,
          playerTotal: 9,
          bankerTotal: 4,
        }),
        600,
      );
      view.unmount();
    }).not.toThrow();
  });
});

describe('DiceView', () => {
  it('renders Under/Exact/Over 7 buttons, Cash chip presets, disables unaffordable bets, and invokes callbacks', () => {
    const { container } = createContainer();
    const onRoll = vi.fn();
    const onReset = vi.fn();
    const onExit = vi.fn();
    const view = new DiceView({ sound: mockSound(), onRoll, onReset, onExit });

    view.mount(container as unknown as HTMLElement);
    view.update(makeDiceState(), 200, false); // $2.00: can afford $0.50, $1.00, $2.00; not $5.00

    expect(container.textContent).toContain('HIGH-LOW DICE');
    expect(container.textContent).toContain('$2.00');
    expect(container.textContent).not.toMatch(/ticket/i);
    expect(container.textContent).not.toMatch(/quota/i);

    const underBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'Under 7 (1:1)',
    )!;
    const exactBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'Exact 7 (4:1)',
    )!;
    const overBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'Over 7 (1:1)',
    )!;
    expect(underBtn).toBeDefined();
    expect(exactBtn).toBeDefined();
    expect(overBtn).toBeDefined();

    const expectedLabels = HIGH_LOW_DICE_CONFIG.betPresetsCents.map(
      (c) => `$${(c / 100).toFixed(2)}`,
    );
    const chipButtons = expectedLabels.map((label) =>
      container.findOne(
        (el) => el.tagName === 'BUTTON' && el.textContent === label,
      ),
    );
    expect(chipButtons.every((b) => b !== undefined)).toBe(true);
    expect(chipButtons[0]!.disabled).toBe(false); // $0.50
    expect(chipButtons[1]!.disabled).toBe(false); // $1.00
    expect(chipButtons[2]!.disabled).toBe(false); // $2.00
    expect(chipButtons[3]!.disabled).toBe(true); // $5.00 unaffordable

    const rollBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'Roll Dice',
    )!;
    expect(rollBtn).toBeDefined();
    expect(rollBtn.disabled).toBe(false);

    // Select Exact 7 + $2.00 and click Roll Dice
    exactBtn.click();
    chipButtons[2]!.click();
    rollBtn.click();
    expect(onRoll).toHaveBeenCalledTimes(1);
    expect(onRoll).toHaveBeenCalledWith('exact_7', 200);

    // Drop cash below selected bet ($2.00) -> Roll Dice must disable
    view.update(makeDiceState(), 100, false);
    expect(rollBtn.disabled).toBe(true);

    // Stand Up (Esc) invokes onExit
    const standUpBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'Stand Up (Esc)',
    )!;
    expect(standUpBtn).toBeDefined();
    standUpBtn.click();
    expect(onExit).toHaveBeenCalledTimes(1);

    view.unmount();
    expect(container.children).toHaveLength(0);
  });

  it('Review Focus #2: hides rolled dice numbers and win/loss payout while rolling === true, and reveals them once rolling === false', () => {
    const { container } = createContainer();
    const onRoll = vi.fn();
    const onReset = vi.fn();
    const onExit = vi.fn();
    const view = new DiceView({ sound: mockSound(), onRoll, onReset, onExit });

    view.mount(container as unknown as HTMLElement);

    const resolvedWinState = makeDiceState({
      phase: 'resolved',
      betTarget: 'exact_7',
      betCents: 200,
      dice: [3, 4],
      total: 7,
      won: true,
      payoutCents: 1000,
    });

    // While rolling === true, even though state.phase === 'resolved' && state.dice !== null:
    view.update(resolvedWinState, 1200, true);

    const visibleWhileRolling = container.visibleTextContent;
    expect(visibleWhileRolling).toContain('Rolling dice...');
    expect(visibleWhileRolling).not.toContain('[3] + [4] = 7');
    expect(visibleWhileRolling).not.toContain('WIN');
    expect(visibleWhileRolling).not.toContain('$8.00');
    expect(visibleWhileRolling).not.toContain('$10.00');

    const rollBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'Roll Dice',
    )!;
    expect(rollBtn.disabled).toBe(true);

    const rollAgainBtn = container.findOne(
      (el) => el.tagName === 'BUTTON' && el.textContent === 'Roll Again',
    )!;
    expect(rollAgainBtn).toBeDefined();
    expect(rollAgainBtn.disabled).toBe(true);

    // Once rolling === false, reveal dice numbers and payout banner, enable Roll Again
    view.update(resolvedWinState, 1200, false);

    const visibleAfterRolling = container.visibleTextContent;
    expect(visibleAfterRolling).not.toContain('Rolling dice...');
    expect(visibleAfterRolling).toContain('[3] + [4] = 7');
    expect(visibleAfterRolling).toContain('WIN');
    expect(visibleAfterRolling).toContain('$8.00');
    expect(rollBtn.disabled).toBe(true);
    expect(rollAgainBtn.disabled).toBe(false);

    rollAgainBtn.click();
    expect(onReset).toHaveBeenCalledTimes(1);

    // Also verify losing resolved roll when rolling === false
    view.update(
      makeDiceState({
        phase: 'resolved',
        betTarget: 'under_7',
        betCents: 100,
        dice: [5, 6],
        total: 11,
        won: false,
        payoutCents: 0,
      }),
      1100,
      false,
    );
    const visibleLoss = container.visibleTextContent;
    expect(visibleLoss).toContain('[5] + [6] = 11');
    expect(visibleLoss).toContain('-$1.00');
  });

  it('builds the entire Dice overlay with safe DOM (zero innerHTML access)', () => {
    const { container } = createContainer();
    const view = new DiceView({
      sound: mockSound(),
      onRoll: vi.fn(),
      onReset: vi.fn(),
      onExit: vi.fn(),
    });
    // MockElement throws on any innerHTML read or write
    expect(() => {
      view.mount(container as unknown as HTMLElement);
      view.update(makeDiceState(), 500, false);
      view.update(
        makeDiceState({
          phase: 'resolved',
          betTarget: 'over_7',
          betCents: 100,
          dice: [5, 4],
          total: 9,
          won: true,
          payoutCents: 200,
        }),
        600,
        true,
      );
      view.update(
        makeDiceState({
          phase: 'resolved',
          betTarget: 'over_7',
          betCents: 100,
          dice: [5, 4],
          total: 9,
          won: true,
          payoutCents: 200,
        }),
        600,
        false,
      );
      view.unmount();
    }).not.toThrow();
  });
});
