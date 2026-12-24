import { describe, expect, it, vi } from 'vitest';
import { ALL_MACHINE_IDS, LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import type { GameState, MachineId, ShiftReport } from '../../src/sim/types';
import { HudView } from '../../src/ui/hud';
import { ShiftReportModal } from '../../src/ui/shiftReport';
import { UpgradeShopModal } from '../../src/ui/upgradeShop';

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
  scope = '';
  colSpan = 1;
  attributes: Record<string, string> = {};
  children: MockElement[] = [];
  listeners: Record<string, Array<(e: unknown) => void>> = {};
  parentElement: MockElement | null = null;
  ownerDocument: MockDocument;
  replaceChildrenCalls = 0;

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

  replaceChildren(...nodes: MockElement[]): void {
    this.replaceChildrenCalls++;
    this.children = [];
    this.append(...nodes);
  }

  addEventListener(type: string, cb: (e: unknown) => void): void {
    this.listeners[type] = this.listeners[type] ?? [];
    this.listeners[type].push(cb);
  }

  click(): void {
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

function emptyMachineCounts(): Record<MachineId, number> {
  return {
    snake: 0,
    brick_breaker: 0,
    space_shooter: 0,
    whack_a_mole: 0,
    stack_attack: 0,
    laser_dodge: 0,
    pong_blitz: 0,
    asteroids: 0,
    flappy_neon: 0,
    pac_maze: 0,
    crossy_lane: 0,
    missile_command: 0,
    reaction_rush: 0,
    dino_runner: 0,
    memory_matrix: 0,
    target_gallery: 0,
    rhythm_beat: 0,
    pinball_blitz: 0,
    air_hockey: 0,
    centipede_zap: 0,
  };
}

describe('HudView', () => {
  it('renders multi-event pills with category classes, Jackpot target machine, formatted tickets, and signature guard', () => {
    const { container } = createContainer();
    const hud = new HudView();
    hud.mount(container as unknown as HTMLElement);

    const state: GameState = {
      ...createInitialState(),
      phase: 'shift',
      tickets: 1250,
      quota: 1500,
      activeEvents: ['jackpot_night', 'corporate_greed', 'high_stakes'],
      jackpotMachineId: 'snake',
    };

    hud.update(state, LOCAL_PLAYER_ID, null, false);

    const ticketsEl = container.findOne((el) =>
      el.classList.contains('hud-tickets-value'),
    );
    expect(ticketsEl?.textContent).toBe('1,250 / 1,500');

    const eventsRow = container.findOne((el) =>
      el.classList.contains('hud-events-row'),
    );
    expect(eventsRow).toBeDefined();
    expect(eventsRow?.classList.contains('is-hidden')).toBe(false);
    expect(eventsRow?.children).toHaveLength(3);
    expect(eventsRow?.replaceChildrenCalls).toBe(1);

    const pills = eventsRow!.children;
    expect(pills[0].classList.contains('hud-event-pill--positive')).toBe(true);
    expect(pills[0].textContent).toContain('Jackpot Night (Snake)');
    expect(pills[0].textContent).toContain('2.5x Tickets');

    expect(pills[1].classList.contains('hud-event-pill--negative')).toBe(true);
    expect(pills[1].textContent).toContain('Corporate Greed');

    expect(pills[2].classList.contains('hud-event-pill--wildcard')).toBe(true);
    expect(pills[2].textContent).toContain('High Stakes');

    // Signature guard: identical events + jackpotMachineId does not rebuild pills
    hud.update(
      { ...state, timeRemainingSeconds: state.timeRemainingSeconds - 1 },
      LOCAL_PLAYER_ID,
      null,
      false,
    );
    expect(eventsRow?.replaceChildrenCalls).toBe(1);

    // Changing jackpotMachineId triggers rebuild
    hud.update(
      { ...state, jackpotMachineId: 'laser_dodge' },
      LOCAL_PLAYER_ID,
      null,
      false,
    );
    expect(eventsRow?.replaceChildrenCalls).toBe(2);
    expect(eventsRow?.children[0].textContent).toContain(
      'Jackpot Night (Laser Dodge)',
    );

    // Clearing events hides the row
    hud.update(
      { ...state, activeEvents: [], jackpotMachineId: null },
      LOCAL_PLAYER_ID,
      null,
      false,
    );
    expect(eventsRow?.classList.contains('is-hidden')).toBe(true);
    expect(eventsRow?.children).toHaveLength(0);
  });

  it('supports cashOverrideCents and showCrosshair options without spoiling spin outcomes or showing crosshair outside walking', () => {
    const { container } = createContainer();
    const hud = new HudView();
    hud.mount(container as unknown as HTMLElement);

    const state = createInitialState();
    state.players[LOCAL_PLAYER_ID].cashCents = 2400;

    const cashEl = container.findOne((el) =>
      el.classList.contains('hud-cash-value'),
    );
    const crosshairEl = container.findOne((el) =>
      el.classList.contains('hud-crosshair'),
    );

    // Seated / spinning: hide crosshair and display pre-payout cash override
    hud.update(state, LOCAL_PLAYER_ID, null, false, {
      showCrosshair: false,
      cashOverrideCents: 900,
    });
    expect(cashEl?.textContent).toBe('$9.00');
    expect(crosshairEl?.classList.contains('is-hidden')).toBe(true);
    expect(crosshairEl?.classList.contains('hud-crosshair--active')).toBe(false);

    // Walking: show crosshair and real cash balance
    hud.update(state, LOCAL_PLAYER_ID, '[E] Play Snake', true, {
      showCrosshair: true,
    });
    expect(cashEl?.textContent).toBe('$24.00');
    expect(crosshairEl?.classList.contains('is-hidden')).toBe(false);
    expect(crosshairEl?.classList.contains('hud-crosshair--active')).toBe(true);
  });
});

describe('UpgradeShopModal', () => {
  it('formats ticket balances and aggressive upgrade costs with toLocaleString and shows pips + next-level summary', () => {
    const { container } = createContainer();
    const shop = new UpgradeShopModal();
    const onBuy = vi.fn();
    shop.mount(container as unknown as HTMLElement, onBuy, vi.fn());

    const state = createInitialState();
    state.tickets = 3000;
    state.upgrades.ticket_printer = 2; // next cost = 2,600
    state.upgrades.deep_pockets = 5; // maxed

    shop.open(state);

    const balance = container.findOne((el) =>
      el.classList.contains('shop-balance'),
    );
    expect(balance?.textContent).toContain('3,000');

    const cards = container.findAll((el) => el.classList.contains('shop-card'));
    expect(cards).toHaveLength(7);
    const stickyEffect = cards[6].findOne(el => el.classList.contains('shop-card-effect'));
    expect(stickyEffect?.textContent).toContain('10%');
    expect(stickyEffect?.textContent).toContain('25%');

    const printerCard = cards[0];
    const printerButton = printerCard.findOne((el) =>
      el.classList.contains('shop-buy-btn'),
    );
    expect(printerButton?.textContent).toBe('Buy — 2,600 🎟️');
    expect(printerButton?.disabled).toBe(false);

    const printerEffect = printerCard.findOne((el) =>
      el.classList.contains('shop-card-effect'),
    );
    expect(printerEffect?.textContent).toContain('+30%');
    expect(printerEffect?.textContent).toContain('+45%');

    const printerFilledPips = printerCard.findAll((el) =>
      el.classList.contains('shop-pip--filled'),
    );
    expect(printerFilledPips).toHaveLength(2);

    const deepPocketsCard = cards[1];
    expect(deepPocketsCard.classList.contains('shop-card--maxed')).toBe(true);
    const deepPocketsBtn = deepPocketsCard.findOne((el) =>
      el.classList.contains('shop-buy-btn'),
    );
    expect(deepPocketsBtn?.textContent).toBe('MAXED');
    expect(deepPocketsBtn?.disabled).toBe(true);
  });
});

describe('ShiftReportModal', () => {
  it('renders 7-machine dynamic breakdown, casino P&L breakdown, and prominent merit raise callout', () => {
    const { container } = createContainer();
    const modal = new ShiftReportModal();
    modal.mount(container as unknown as HTMLElement, vi.fn(), vi.fn());

    const machinePlays = emptyMachineCounts();
    machinePlays.snake = 1;
    machinePlays.space_shooter = 2;
    machinePlays.pong_blitz = 3;
    const machineTickets = emptyMachineCounts();
    machineTickets.snake = 120;
    machineTickets.space_shooter = 420;
    machineTickets.pong_blitz = 1180;

    const report: ShiftReport = {
      shift: 3,
      quota: 1100,
      quotaMet: true,
      ticketsBeforeDeduction: 1600,
      excessTicketsBanked: 500,
      cashCarriedOverCents: 650,
      timeRemainingSeconds: 145,
      ticketsEarned: 1600,
      machinePlays,
      machineTickets,
      casinoNetCents: 350,
      blackjackNetCents: 500,
      rouletteNetCents: -200,
      slotsNetCents: 50,
      freePlaysTriggered: 1,
      refundsTriggered: 2,
      title: 'Paddle Prodigy',
      remark: 'Test remark.',
      meritRaiseNote:
        'Congratulations on your Competency-Based Merit Raise! (+$1.00 daily budget)',
    };

    modal.showReport(report);

    const callout = container.findOne((el) =>
      el.classList.contains('report-merit-callout'),
    );
    expect(callout?.textContent).toContain(report.meritRaiseNote);

    const machineRows = container.findAll((el) =>
      el.classList.contains('report-machine-row'),
    );
    expect(machineRows).toHaveLength(3);
    expect(machineRows[0].textContent).toContain('Snake:');
    expect(machineRows[0].textContent).toContain('1 play · 120 🎟️');
    expect(machineRows[1].textContent).toContain('Space Shooter:');
    expect(machineRows[1].textContent).toContain('2 plays · 420 🎟️');
    expect(machineRows[2].textContent).toContain('Pong Blitz:');
    expect(machineRows[2].textContent).toContain('3 plays · 1,180 🎟️');

    // Unplayed machines are omitted
    for (const id of ALL_MACHINE_IDS) {
      if (id !== 'snake' && id !== 'space_shooter' && id !== 'pong_blitz') {
        expect(container.textContent).not.toContain(id);
      }
    }

    const subRows = container.findAll((el) =>
      el.classList.contains('report-sub-row'),
    );
    expect(subRows).toHaveLength(3);
    expect(container.textContent).toContain('Lucky Lounge Casino Net P&L');
    expect(container.textContent).toContain('+$3.50');
    expect(container.textContent).toContain('+$5.00');
    expect(container.textContent).toContain('-$2.00');
    expect(container.textContent).toContain('+$0.50');
  });

  it('shows "No arcade machines played" and omits casino sub-rows when zero', () => {
    const { container } = createContainer();
    const modal = new ShiftReportModal();
    modal.mount(container as unknown as HTMLElement, vi.fn(), vi.fn());

    const report: ShiftReport = {
      shift: 1,
      quota: 500,
      quotaMet: true,
      ticketsBeforeDeduction: 500,
      excessTicketsBanked: 0,
      cashCarriedOverCents: 200,
      timeRemainingSeconds: 60,
      ticketsEarned: 0,
      machinePlays: emptyMachineCounts(),
      machineTickets: emptyMachineCounts(),
      casinoNetCents: 0,
      blackjackNetCents: 0,
      rouletteNetCents: 0,
      slotsNetCents: 0,
      freePlaysTriggered: 0,
      refundsTriggered: 0,
      title: 'Adequate Cog',
      remark: 'Test remark.',
      meritRaiseNote: 'Merit note.',
    };

    modal.showReport(report);
    expect(container.textContent).toContain('No arcade machines played');
    expect(
      container.findAll((el) => el.classList.contains('report-sub-row')),
    ).toHaveLength(0);
  });

  it('shows struggling-arcade termination copy and formatted stats on showFired', () => {
    const { container } = createContainer();
    const modal = new ShiftReportModal();
    modal.mount(container as unknown as HTMLElement, vi.fn(), vi.fn());

    const state = createInitialState();
    state.shift = 4;
    state.tickets = 950;
    state.quota = 1100;
    state.totalTicketsEarned = 3450;
    state.totalCashGambledCents = 1850;
    state.players[LOCAL_PLAYER_ID].shiftStats.ticketsEarned = 950;

    modal.showFired(state, LOCAL_PLAYER_ID);

    expect(container.textContent).toContain('NOTICE OF IMMEDIATE TERMINATION');
    expect(container.textContent).toContain('Everyone Wins Tons of Tickets');
    expect(container.textContent).toContain('landlord');
    expect(container.textContent).toContain('3'); // shifts survived
    expect(container.textContent).toContain('950 / 1,100');
    expect(container.textContent).toContain('3,450');
    expect(container.textContent).toContain('$18.50');
  });
});
