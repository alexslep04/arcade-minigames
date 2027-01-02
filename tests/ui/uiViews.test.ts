import { describe, expect, it, vi } from 'vitest';
import { ALL_MACHINE_IDS, LOCAL_PLAYER_ID, UPGRADES } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { NO_CONTRABAND } from '../../src/sim/contraband';
import { buildShiftReport } from '../../src/sim/report';
import { openBays } from '../../src/sim/shelves';
import type { GameState, MachineId, ShiftReport } from '../../src/sim/types';
import type { BuffChip } from '../../src/ui/buffChips';
import { HudView } from '../../src/ui/hud';
import { contrabandReportLines, ShiftReportModal, ticketCarryRow } from '../../src/ui/shiftReport';
import { UpgradeShopModal } from '../../src/ui/upgradeShop';
import { PauseMenuModal, type PauseMenuCallbacks } from '../../src/ui/pauseMenu';
import { DEFAULT_KEY_BINDINGS } from '../../src/ui/keybinds';

import { createContainer } from './mockDom';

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
    skee_roll: 0,
    hoop_shot: 0,
    neon_drift: 0,
    wire_runner: 0,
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

describe('HudView objective', () => {
  it('renders the objective text and arrow rotation, hides on null, skips identical writes and never touches innerHTML', () => {
    const { container } = createContainer();
    const proto = Object.getPrototypeOf(container) as object;
    Object.defineProperty(proto, 'innerHTML', {
      configurable: true,
      get() { throw new Error('innerHTML read'); },
      set() { throw new Error('innerHTML write'); },
    });
    try {
      const hud = new HudView();
      hud.mount(container as unknown as HTMLElement);
      const state = createInitialState();
      const line = container.findOne((el) => el.classList.contains('hud-objective'))!;
      const arrow = container.findOne((el) => el.classList.contains('hud-objective-arrow'))!;
      const text = container.findOne((el) => el.classList.contains('hud-objective-text'))!;
      expect(line).toBeDefined();
      expect(line.classList.contains('is-hidden')).toBe(true);
      // The objective sits in the top-centre block, under the shift row.
      const topCenter = container.findOne((el) => el.classList.contains('hud-top-center'))!;
      expect(topCenter.children.indexOf(line)).toBeGreaterThan(0);

      // Count DOM writes on the text and the arrow transform.
      let textWrites = 0;
      let transformWrites = 0;
      let transform = '';
      const textDesc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(text), 'textContent')!;
      Object.defineProperty(text, 'textContent', {
        configurable: true,
        get() { return textDesc.get!.call(this); },
        set(v: string) { textWrites++; textDesc.set!.call(this, v); },
      });
      Object.defineProperty(arrow.style, 'transform', {
        configurable: true,
        get() { return transform; },
        set(v: string) { transformWrites++; transform = v; },
      });

      const objective = { text: 'Walk to Snake — Security is watching', bearingRad: 0.5 };
      hud.update(state, LOCAL_PLAYER_ID, null, false, { objective });
      expect(line.classList.contains('is-hidden')).toBe(false);
      expect(text.textContent).toBe('Walk to Snake — Security is watching');
      expect((arrow.style as unknown as { transform: string }).transform).toBe('rotate(0.5rad)');
      expect(arrow.classList.contains('is-hidden')).toBe(false);
      expect(textWrites).toBe(1);
      expect(transformWrites).toBe(1);

      // Identical (or sub-rounding) objective: no DOM writes.
      hud.update(state, LOCAL_PLAYER_ID, null, false, { objective: { ...objective } });
      hud.update(state, LOCAL_PLAYER_ID, null, false, { objective: { ...objective, bearingRad: 0.5001 } });
      expect(textWrites).toBe(1);
      expect(transformWrites).toBe(1);

      // A new bearing rewrites only the arrow.
      hud.update(state, LOCAL_PLAYER_ID, null, false, { objective: { ...objective, bearingRad: -1.25 } });
      expect((arrow.style as unknown as { transform: string }).transform).toBe('rotate(-1.25rad)');
      expect(textWrites).toBe(1);
      expect(transformWrites).toBe(2);

      // No bearing: the arrow hides, the text stays.
      hud.update(state, LOCAL_PLAYER_ID, null, false, { objective: { ...objective, bearingRad: null } });
      expect(arrow.classList.contains('is-hidden')).toBe(true);
      expect(line.classList.contains('is-hidden')).toBe(false);

      hud.update(state, LOCAL_PLAYER_ID, null, false, { objective: null });
      expect(line.classList.contains('is-hidden')).toBe(true);
      hud.update(state, LOCAL_PLAYER_ID, null, false, {});
      expect(line.classList.contains('is-hidden')).toBe(true);
      hud.unmount();
    } finally {
      delete (proto as { innerHTML?: unknown }).innerHTML;
    }
  });
});

describe('HudView jobs tracker', () => {
  it('renders Jobs N/4, skips identical writes and hides on null', () => {
    const { container } = createContainer();
    const hud = new HudView();
    hud.mount(container as unknown as HTMLElement);
    const state = createInitialState(() => 0.5);
    const draw = (jobs: { done: number; total: number } | null) =>
      hud.update(state, LOCAL_PLAYER_ID, null, false, { jobs });
    const tracker = container.findOne((el) => el.classList.contains('hud-jobs'))!;
    expect(tracker.classList.contains('is-hidden')).toBe(true);

    let writes = 0;
    let text = '';
    Object.defineProperty(tracker, 'textContent', {
      get: () => text,
      set: (value: string) => { writes++; text = value; },
    });
    draw({ done: 1, total: 4 });
    expect(tracker.textContent).toBe('Jobs 1/4');
    expect(tracker.classList.contains('is-hidden')).toBe(false);
    draw({ done: 1, total: 4 });
    expect(writes).toBe(1);
    draw(null);
    expect(tracker.classList.contains('is-hidden')).toBe(true);
    expect(tracker.textContent).toBe('');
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

    shop.open(state, LOCAL_PLAYER_ID);

    const balance = container.findOne((el) =>
      el.classList.contains('shop-balance'),
    );
    expect(balance?.textContent).toContain('3,000');

    const cards = container.findAll((el) => el.classList.contains('shop-card'));
    expect(cards).toHaveLength(7);
    const stickyEffect = cards[6].findOne(el => el.classList.contains('shop-card-effect'));
    expect(stickyEffect?.textContent).toBe('Next (Lv 1): Grab zones +25%, marker −15%');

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

  it('shows carried and stored tickets, and lets both together buy', () => {
    const { container } = createContainer();
    const shop = new UpgradeShopModal();
    shop.mount(container as unknown as HTMLElement, vi.fn(), vi.fn());
    const base = createInitialState();
    const me = base.players[LOCAL_PLAYER_ID];
    const cost = UPGRADES.ticket_printer.costs[0];
    const owning = (carried: number, stored: number): GameState => ({
      ...base,
      tickets: carried,
      players: { [LOCAL_PLAYER_ID]: { ...me, locker: { ...me.locker, tickets: stored } } },
    });
    const balance = () => container.findOne((el) => el.classList.contains('shop-balance'))!.children[1].textContent;
    const buy = () => container.findOne((el) => el.classList.contains('shop-buy-btn'))!;

    shop.open(owning(300, 950), LOCAL_PLAYER_ID);
    expect(balance()).toBe(`Tickets: ${(1250).toLocaleString()} (300 on you, 950 in your locker)`);
    shop.update(owning(300, 0), LOCAL_PLAYER_ID);
    expect(balance()).toBe('Tickets: 300');

    shop.update(owning(1, cost - 1), LOCAL_PLAYER_ID);
    expect(buy().disabled).toBe(false);
    shop.update(owning(1, cost - 2), LOCAL_PLAYER_ID);
    expect(buy().disabled).toBe(true);
  });
});

it.each([
  [0, 'Next (Lv 1): +20% job pay'],
  [1, 'Current: +20% → Next (Lv 2): +40% job pay'],
  [5, 'Current: +100% job pay (Maxed)'],
])('summarises Overtime Pay at level %i', (level, summary) => {
  const { container } = createContainer();
  const shop = new UpgradeShopModal();
  shop.mount(container as unknown as HTMLElement, vi.fn(), vi.fn());
  const state = createInitialState();
  state.upgrades.deep_pockets = level;
  shop.open(state, LOCAL_PLAYER_ID);
  const card = container.findAll((el) => el.classList.contains('shop-card'))[1];
  expect(card.textContent).toContain('Overtime Pay');
  expect(card.textContent).toContain('+20% job pay per level.');
  expect(card.findOne(el => el.classList.contains('shop-card-effect'))?.textContent).toBe(summary);
});

it.each([
  [1, 'Grab zones +25%, marker −15% → Grab zones +50%, marker −30%'],
  [2, 'Grab zones +50%, marker −30% (Maxed)'],
])('summarises Sticky Fingers at level %i', (level, summary) => {
  const { container } = createContainer();
  const shop = new UpgradeShopModal();
  shop.mount(container as unknown as HTMLElement, vi.fn(), vi.fn());
  const state = createInitialState();
  state.upgrades.sticky_fingers = level;
  shop.open(state, LOCAL_PLAYER_ID);
  const cards = container.findAll((el) => el.classList.contains('shop-card'));
  expect(cards[6].findOne(el => el.classList.contains('shop-card-effect'))?.textContent).toBe(summary);
});

describe('ShiftReportModal', () => {
  it('renders 7-machine dynamic breakdown, casino P&L breakdown, and prominent HR callout', () => {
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
      excessTickets: 500,
      ticketsCarriedOver: 250,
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
      jobsCompleted: 0,
      equipmentFineCents: 0, unreturnedTools: [],
      lockerCashCents: 0, lockerTickets: 0, lockerCounterfeits: 0, counterfeitsCarriedOver: 0,
      contraband: { skimmerTaken: false, clippersTaken: false, keysTaken: 0, penaltyNextShift: false },
      title: 'Paddle Prodigy',
      remark: 'Test remark.',
      hrNote:
        'Congratulations on your Mandatory Productivity Adjustment! Next shift base quota: 1,700 tickets.',
    };

    modal.showReport(report);

    const callout = container.findOne((el) =>
      el.classList.contains('report-hr-callout'),
    );
    expect(callout?.textContent).toContain(report.hrNote);
    expect(callout?.textContent).toContain('HR PRODUCTIVITY NOTICE');
    expect(callout?.textContent).not.toMatch(/raise|budget/i);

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
      excessTickets: 0,
      ticketsCarriedOver: 0,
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
      jobsCompleted: 0,
      equipmentFineCents: 0, unreturnedTools: [],
      lockerCashCents: 0, lockerTickets: 0, lockerCounterfeits: 0, counterfeitsCarriedOver: 0,
      contraband: { skimmerTaken: false, clippersTaken: false, keysTaken: 0, penaltyNextShift: false },
      title: 'Adequate Cog',
      remark: 'Test remark.',
      hrNote: 'HR note.',
    };

    modal.showReport(report);
    expect(container.textContent).toContain('No arcade machines played');
    expect(
      container.findAll((el) => el.classList.contains('report-sub-row')),
    ).toHaveLength(0);
  });

  it('the report shows the carry row', () => {
    const { container } = createContainer();
    const modal = new ShiftReportModal();
    modal.mount(container as unknown as HTMLElement, vi.fn(), vi.fn());
    const report = buildShiftReport(createInitialState(() => 0.5), LOCAL_PLAYER_ID, true, 0, 150);

    modal.showReport(report);

    const row = container.findAll((el) => el.tagName === 'TR')
      .find((tr) => tr.children[0]?.textContent === 'Tickets carried over:');
    expect(row?.children[0].tagName).toBe('TH');
    expect(row?.children[1].tagName).toBe('TD');
    expect(row?.children[1].textContent).toBe('75 (half of your extra 150)');
    expect(container.textContent).not.toContain('Excess Tickets Banked');
    expect(ticketCarryRow({ ...report, excessTickets: 3001, ticketsCarriedOver: 1500 }).value)
      .toBe(`${(1500).toLocaleString()} (half of your extra ${(3001).toLocaleString()})`);
  });

  it('the report lists the locker savings and the kept counterfeits, only when there are any', () => {
    const { container } = createContainer();
    const modal = new ShiftReportModal();
    modal.mount(container as unknown as HTMLElement, vi.fn(), vi.fn());
    const report = buildShiftReport(createInitialState(() => 0.5), LOCAL_PLAYER_ID, true, 0, 0);
    const value = (label: string) => container.findAll((el) => el.tagName === 'TR')
      .find((tr) => tr.children[0]?.textContent === label)?.children[1].textContent;

    modal.showReport(report);
    expect(value('In Your Locker')).toBeUndefined();
    expect(value('Counterfeits Carried Over')).toBeUndefined();

    modal.showReport({
      ...report, lockerCashCents: 2050, lockerTickets: 1900, lockerCounterfeits: 400, counterfeitsCarriedOver: 150,
    });
    expect(value('In Your Locker'))
      .toBe(`$20.50 · ${(1900).toLocaleString()} tickets · 400 counterfeits`);
    expect(value('Counterfeits Carried Over')).toBe('150 (half of those you carried)');

    modal.showReport({ ...report, lockerTickets: 1 });
    expect(value('In Your Locker')).toBe('1 ticket');
  });

  it('the shift report has no coin line', () => {
    const { container } = createContainer();
    const modal = new ShiftReportModal();
    modal.mount(container as unknown as HTMLElement, vi.fn(), vi.fn());
    const report: ShiftReport = {
      shift: 1, quota: 500, quotaMet: true, ticketsBeforeDeduction: 500, excessTickets: 0, ticketsCarriedOver: 0,
      cashCarriedOverCents: 0, timeRemainingSeconds: 0, ticketsEarned: 0,
      machinePlays: emptyMachineCounts(), machineTickets: emptyMachineCounts(),
      casinoNetCents: 0, blackjackNetCents: 0, rouletteNetCents: 0, slotsNetCents: 0,
      freePlaysTriggered: 0, refundsTriggered: 0, title: 'T', remark: 'R', hrNote: 'N',
      jobsCompleted: 3,
      equipmentFineCents: 0, unreturnedTools: [],
      lockerCashCents: 0, lockerTickets: 0, lockerCounterfeits: 0, counterfeitsCarriedOver: 0,
      contraband: { skimmerTaken: false, clippersTaken: false, keysTaken: 0, penaltyNextShift: false },
    };
    modal.showReport(report);
    expect(container.textContent).toContain('Arcade Jobs3 done');
    expect(container.textContent).not.toContain('coins');
    expect(container.textContent).not.toContain('not returned');
    // A stale report that still carries the old coin field shows no coin line.
    modal.showReport({ ...report, jobCashForfeitedCents: 200 } as ShiftReport);
    expect(container.textContent).not.toContain('coins');

    modal.showReport({ ...report, equipmentFineCents: 100, unreturnedTools: ['mop'] });
    expect(container.textContent).toContain("Mop not returned: \u2212$1.00 from your cash next shift");
  });

  it('the report says when the quota was waived', () => {
    const { container } = createContainer();
    const modal = new ShiftReportModal();
    modal.mount(container as unknown as HTMLElement, vi.fn(), vi.fn());
    const start = createInitialState(() => 0.5);
    const deed: GameState = { ...start, phase: 'shift', tickets: 300, heist: { ...start.heist, deed: 'hands' } };
    const { lastReport } = dispatch(deed, { type: 'HEIST_ESCAPE', playerId: LOCAL_PLAYER_ID });
    modal.showReport(lastReport!);
    expect(container.textContent).toContain('Quota waived');
    expect(container.textContent).toContain('QUOTA WAIVED');
    expect(container.textContent).not.toMatch(/quota met/i);
    expect(container.textContent).toContain('150 (half of your 300)');

    const { lastReport: usual } = dispatch({ ...deed, tickets: 700 }, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    modal.showReport(usual!);
    expect(container.textContent).toContain('QUOTA MET');
    expect(container.textContent).not.toMatch(/waived/i);
  });

  it('the report shows each contraband line', () => {
    const { container } = createContainer();
    const modal = new ShiftReportModal();
    modal.mount(container as unknown as HTMLElement, vi.fn(), vi.fn());
    const report: ShiftReport = {
      shift: 2, quota: 500, quotaMet: true, ticketsBeforeDeduction: 500, excessTickets: 0, ticketsCarriedOver: 0,
      cashCarriedOverCents: 0, timeRemainingSeconds: 0, ticketsEarned: 0,
      machinePlays: emptyMachineCounts(), machineTickets: emptyMachineCounts(),
      casinoNetCents: 0, blackjackNetCents: 0, rouletteNetCents: 0, slotsNetCents: 0,
      freePlaysTriggered: 0, refundsTriggered: 0, title: 'T', remark: 'R', hrNote: 'N',
      jobsCompleted: 0, equipmentFineCents: 0, unreturnedTools: [],
      lockerCashCents: 0, lockerTickets: 0, lockerCounterfeits: 0, counterfeitsCarriedOver: 0,
      contraband: { skimmerTaken: false, clippersTaken: false, keysTaken: 0, penaltyNextShift: false },
    };
    const SKIMMER = 'Security confiscated the Skimmer. It was in your hands or on a storage shelf.';
    const NEXT = 'Next shift: a guard tails you.';
    const lines = () => container.findAll((el) => el.classList.contains('report-contraband'))
      .map((el) => el.textContent);

    modal.showReport(report);
    expect(lines()).toEqual([]);
    expect(container.textContent).not.toContain('Security confiscated');

    modal.showReport({ ...report, contraband: { skimmerTaken: true, clippersTaken: false, keysTaken: 2, penaltyNextShift: true } });
    expect(lines()).toEqual([SKIMMER, 'Security confiscated 2 security keycards.', NEXT]);

    modal.showReport({ ...report, contraband: { skimmerTaken: false, clippersTaken: false, keysTaken: 1, penaltyNextShift: false } });
    expect(lines()).toEqual(['Security confiscated 1 security keycard.']);

    // Caught earlier in the shift with nothing left to take: only the penalty.
    modal.showReport({ ...report, contraband: { skimmerTaken: false, clippersTaken: false, keysTaken: 0, penaltyNextShift: true } });
    expect(lines()).toEqual([NEXT]);
  });

  it('the report names the clippers taken', () => {
    const taken = { ...NO_CONTRABAND, clippersTaken: true, penaltyNextShift: true };
    const CLIPPERS = 'Security confiscated the Wire Clippers. They were in your hands or on a storage shelf.';
    expect(contrabandReportLines(taken, true))
      .toEqual([CLIPPERS, 'Next shift: a guard tails you.']);
    expect(contrabandReportLines(taken, false)).toEqual([CLIPPERS]);
  });

  it('the report is true for contraband left on the storage shelves, and names both (V9)', () => {
    let state: GameState = { ...createInitialState(() => 0.5), phase: 'shift' };
    const bays = [...openBays(state.shelves.seed)];
    for (const [i, tool] of (['skimmer', 'wireClippers'] as const).entries()) {
      state = dispatch(state, { type: 'TAKE_TOOL', playerId: LOCAL_PLAYER_ID, tool });
      state = dispatch(state, { type: 'SHELF_PUT', playerId: LOCAL_PLAYER_ID, bay: bays[i] });
    }
    expect(state.players[LOCAL_PLAYER_ID].staff.heldTool).toBeNull();
    const ended = dispatch({ ...state, tickets: state.quota }, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    const lines = contrabandReportLines(ended.lastReport!.contraband, true);
    expect(lines).toEqual([
      'Security confiscated the Skimmer. It was in your hands or on a storage shelf.',
      'Security confiscated the Wire Clippers. They were in your hands or on a storage shelf.',
      'Next shift: a guard tails you.',
    ]);
  });

  it('a fired report names what was confiscated but never a next shift', () => {
    const { container } = createContainer();
    const modal = new ShiftReportModal();
    modal.mount(container as unknown as HTMLElement, vi.fn(), vi.fn());
    const state = dispatch(
      { ...createInitialState(() => 0.5), phase: 'shift' },
      { type: 'TAKE_TOOL', playerId: LOCAL_PLAYER_ID, tool: 'skimmer' },
    );
    const me = state.players[LOCAL_PLAYER_ID];
    // Out of cash below quota: the clock-out ends the run.
    state.players[LOCAL_PLAYER_ID] = { ...me, cashCents: 0, pockets: { ...me.pockets, securityKeys: [{ shift: 1 }] } };
    const fired = dispatch(state, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
    expect(fired.phase).toBe('fired');
    expect(fired.lastReport?.contraband).toEqual({ skimmerTaken: true, clippersTaken: false, keysTaken: 1, penaltyNextShift: true });

    modal.showFired(fired, LOCAL_PLAYER_ID);
    expect(container.textContent).toContain('Security confiscated the Skimmer. It was in your hands or on a storage shelf.');
    expect(container.textContent).toContain('Security confiscated 1 security keycard.');
    expect(container.textContent).not.toContain('Next shift');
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

  it('tells an owner who missed the quota that the arcade closes, not that a boss fired him', () => {
    const { container } = createContainer();
    const modal = new ShiftReportModal();
    const onNewRun = vi.fn();
    modal.mount(container as unknown as HTMLElement, vi.fn(), onNewRun);
    const base = createInitialState(() => 0.5);
    const me = base.players[LOCAL_PLAYER_ID];
    const text = (name: string) => container.findOne((el) => el.classList.contains(name))!.textContent;
    const panel = () => container.findOne((el) => el.classList.contains('report-panel'))!;

    for (const owner of ['bought', 'stolen'] as const) {
      const fired = dispatch({
        ...base,
        phase: 'shift',
        deed: { ...base.deed, owner },
        players: { [LOCAL_PLAYER_ID]: { ...me, cashCents: 0 } },
      }, { type: 'CLOCK_OUT', playerId: LOCAL_PLAYER_ID });
      expect(fired.phase).toBe('fired');
      modal.showFired(fired, LOCAL_PLAYER_ID);
      expect(text('report-hr-callout-title')).toBe('CLOSING MEMO');
      expect(text('report-hr-callout-body')).toBe(
        'The arcade missed its quota, so it is closing. There is no boss left to blame. ' +
        'Please switch off the neon on your way out.',
      );
      expect([text('report-heading'), text('report-stamp')]).toEqual(['NOTICE OF IMMEDIATE CLOSURE', 'CLOSED']);
      expect(panel().attributes['aria-label']).toBe('Notice of Immediate Closure');
      expect(container.textContent).not.toMatch(/management|landlord|immediate termination/i);
      const buttons = container.findAll((el) => el.tagName === 'BUTTON');
      expect(buttons.map((el) => el.textContent)).toEqual(['Start New Run']);
    }

    // The next run on the same screen, with nobody owning it, is a firing again.
    modal.showFired(base, LOCAL_PLAYER_ID);
    expect([text('report-hr-callout-title'), text('report-heading'), text('report-stamp')])
      .toEqual(['MANAGEMENT TERMINATION MEMO', 'NOTICE OF IMMEDIATE TERMINATION', 'TERMINATED']);
  });
});

describe('PauseMenuModal Controls (keybinds) section', () => {
  type El = ReturnType<ReturnType<typeof createContainer>['doc']['createElement']>;

  function setupPause() {
    const { doc, container } = createContainer();
    const view = new EventTarget();
    Object.assign(doc, { defaultView: view });
    const callbacks: PauseMenuCallbacks = {
      onResume: vi.fn(),
      onRestart: vi.fn(),
      onSaveRun: vi.fn(),
      onReturnHome: vi.fn(),
      onSensitivityChange: vi.fn(),
      onVolumeChange: vi.fn(),
      onRebind: vi.fn(),
      onResetKeybinds: vi.fn(),
    };
    const menu = new PauseMenuModal();
    menu.mount(container as unknown as HTMLElement, callbacks);
    menu.open(1, 0.5, DEFAULT_KEY_BINDINGS);
    const rows = () => container.findAll((el: El) => el.classList.contains('pause-keybind-row'));
    const rowFor = (label: string) => rows().find((r: El) => r.children[0]?.textContent === label)!;
    const buttonFor = (label: string) => rowFor(label).findOne((el: El) => el.tagName === 'BUTTON')!;
    const key = (code: string) => {
      const event = Object.assign(new Event('keydown', { cancelable: true }), { code, key: code === 'Escape' ? 'Escape' : code });
      view.dispatchEvent(event);
      return event;
    };
    return { container, view, callbacks, menu, rows, rowFor, buttonFor, key };
  }

  it('lists 11 rebindable action rows and 1 fixed, disabled Esc row', () => {
    const { rows, buttonFor } = setupPause();
    const all = rows();
    expect(all).toHaveLength(12);
    const fixed = all.filter((r: El) => r.classList.contains('is-fixed'));
    expect(fixed).toHaveLength(1);
    expect(fixed[0].textContent).toContain('Pause / Back');
    expect(fixed[0].textContent).toContain('Esc (fixed)');
    expect(fixed[0].findOne((el: El) => el.tagName === 'BUTTON')!.disabled).toBe(true);
    expect(buttonFor('Interact').textContent).toBe('E');
    expect(buttonFor('Sprint').textContent).toBe('Shift');
    expect(buttonFor('Jump').textContent).toBe('Space');
    expect(buttonFor('Inventory').textContent).toBe('I');
    expect(buttonFor('Work (Repair / Unjam / Mop / Plunge)').textContent).toBe('F');
    expect(buttonFor('Skim').textContent).toBe('G');
    expect(buttonFor('Change Disguise').textContent).toBe('C');
  });

  it('captures a key after clicking a row, calls onRebind and stops the event', () => {
    const { view, callbacks, menu, buttonFor, key } = setupPause();
    const button = buttonFor('Interact');
    button.click();
    // Node's EventTarget has no capture phase: register the observer after capture starts.
    const later = vi.fn();
    view.addEventListener('keydown', later);
    expect(menu.isCapturingKey()).toBe(true);
    expect(button.textContent).toBe('Press a key… (Esc to cancel)');
    expect(button.classList.contains('is-capturing')).toBe(true);

    const event = key('KeyF');
    expect(callbacks.onRebind).toHaveBeenCalledWith('interact', 'KeyF');
    expect(event.defaultPrevented).toBe(true);
    expect(later).not.toHaveBeenCalled();
    expect(menu.isCapturingKey()).toBe(false);
    expect(button.classList.contains('is-capturing')).toBe(false);

    menu.setKeyBindings({ ...DEFAULT_KEY_BINDINGS, interact: 'KeyF' });
    expect(buttonFor('Interact').textContent).toBe('F');

    // After capture ends, keys pass through untouched.
    key('KeyG');
    expect(later).toHaveBeenCalledTimes(1);
    expect(callbacks.onRebind).toHaveBeenCalledTimes(1);
  });

  it('Esc during capture cancels without calling onRebind or resuming', () => {
    const { view, callbacks, menu, buttonFor, key } = setupPause();
    buttonFor('Jump').click();
    const later = vi.fn();
    view.addEventListener('keydown', later);
    const event = key('Escape');
    expect(event.defaultPrevented).toBe(true);
    expect(later).not.toHaveBeenCalled();
    expect(callbacks.onRebind).not.toHaveBeenCalled();
    expect(callbacks.onResume).not.toHaveBeenCalled();
    expect(menu.isCapturingKey()).toBe(false);
    expect(buttonFor('Jump').textContent).toBe('Space');
    expect(menu.isOpen()).toBe(true);
  });

  it('close() and unmount() cancel the capture and remove the listener', () => {
    const { callbacks, menu, buttonFor, key } = setupPause();
    buttonFor('Interact').click();
    menu.close();
    expect(menu.isCapturingKey()).toBe(false);
    key('KeyF');
    expect(callbacks.onRebind).not.toHaveBeenCalled();

    menu.open(1, 0.5, DEFAULT_KEY_BINDINGS);
    buttonFor('Interact').click();
    menu.unmount();
    expect(menu.isCapturingKey()).toBe(false);
    key('KeyF');
    expect(callbacks.onRebind).not.toHaveBeenCalled();
  });

  it('Reset to Defaults calls onResetKeybinds', () => {
    const { container, callbacks } = setupPause();
    const reset = container.findOne((el: El) => el.tagName === 'BUTTON' && el.textContent === 'Reset to Defaults')!;
    reset.click();
    expect(callbacks.onResetKeybinds).toHaveBeenCalledTimes(1);
  });

  it('builds and drives the Controls section without any innerHTML access', () => {
    const { container } = createContainer();
    const proto = Object.getPrototypeOf(container) as object;
    Object.defineProperty(proto, 'innerHTML', {
      configurable: true,
      get() { throw new Error('innerHTML read'); },
      set() { throw new Error('innerHTML write'); },
    });
    try {
      const { menu, buttonFor, key } = setupPause();
      buttonFor('Move Forward').click();
      key('ArrowUp');
      menu.setKeyBindings({ ...DEFAULT_KEY_BINDINGS, moveForward: 'ArrowUp' });
      expect(buttonFor('Move Forward').textContent).toBe('↑');
      menu.close();
      menu.unmount();
    } finally {
      delete (proto as { innerHTML?: unknown }).innerHTML;
    }
  });
});

describe('HudView buff chips', () => {
  it('the HUD rebuilds the buff row only when a chip text changes', () => {
    const { container } = createContainer();
    const hud = new HudView();
    hud.mount(container as unknown as HTMLElement);
    const state = createInitialState();
    const row = container.findOne((el) => el.classList.contains('hud-buffs-row'))!;
    const show = (...chips: BuffChip[]) => hud.update(state, LOCAL_PLAYER_ID, null, false, { buffChips: chips });
    const grape = (seconds: number): BuffChip => ({ id: 'soda', text: `🥤 GLOW GRAPE · ${seconds}s` });
    hud.update(state, LOCAL_PLAYER_ID, null);
    expect(row.classList.contains('is-hidden')).toBe(true);

    const calls = row.replaceChildrenCalls;
    for (let i = 0; i < 60; i++) show({ id: 'cold-brew', text: '🧊 COLD BREW (holds 15% faster)' }, grape(43));
    expect(row.replaceChildrenCalls).toBe(calls + 1);
    expect(row.classList.contains('is-hidden')).toBe(false);
    expect(row.children.map((pill) => [pill.className, pill.textContent])).toEqual([
      ['hud-buff-pill hud-buff-pill--cold-brew', '🧊 COLD BREW (holds 15% faster)'],
      ['hud-buff-pill hud-buff-pill--soda', '🥤 GLOW GRAPE · 43s'],
    ]);
    show({ id: 'cold-brew', text: '🧊 COLD BREW (holds 15% faster)' }, grape(42));
    expect(row.replaceChildrenCalls).toBe(calls + 2);
    show();
    expect(row.children).toHaveLength(0);
    expect(row.classList.contains('is-hidden')).toBe(true);
    hud.unmount();
  });
});

describe('HudView toolbar', () => {
  function mounted() {
    const { container } = createContainer();
    const hud = new HudView();
    hud.mount(container as unknown as HTMLElement);
    const state = createInitialState();
    state.players[LOCAL_PLAYER_ID].cashCents = 1250;
    state.tickets = 340;
    state.quota = 500;
    const byClass = (name: string) => container.findOne((el) => el.classList.contains(name))!;
    return { container, hud, state, byClass };
  }

  it('replaces the top-left cash and ticket pills', () => {
    const { container, hud, state, byClass } = mounted();
    hud.update(state, LOCAL_PLAYER_ID, null);
    const bar = byClass('hud-toolbar');
    expect(bar.children).toHaveLength(3);
    expect(bar.children.map((segment) => segment.textContent)).toEqual([
      'CASH$12.50', '🎟️ TICKETS340 / 500', 'HOLDINGNothing',
    ]);
    for (const value of ['$12.50', '340 / 500']) {
      expect(container.findAll((el) => el.textContent === value)).toHaveLength(1);
    }
    expect(byClass('hud-top-left').textContent).not.toMatch(/CASH|TICKETS/);
    hud.unmount();
  });

  it('adds fakes beside the tickets while some are carried, and takes them away again', () => {
    const { hud, state, byClass } = mounted();
    const { pockets } = state.players[LOCAL_PLAYER_ID];
    const segments = () => byClass('hud-toolbar').children.map((segment) => segment.textContent);
    pockets.counterfeits = 500;
    hud.update(state, LOCAL_PLAYER_ID, null);
    expect(segments()).toEqual(['CASH$12.50', '🎟️ TICKETS340 / 500', 'Fakes500', 'HOLDINGNothing']);
    pockets.counterfeits = 0;
    hud.update(state, LOCAL_PLAYER_ID, null);
    expect(segments()).toEqual(['CASH$12.50', '🎟️ TICKETS340 / 500', 'HOLDINGNothing']);
    hud.unmount();
  });

  it('highlights the tickets segment once the quota is met', () => {
    const { hud, state, byClass } = mounted();
    hud.update(state, LOCAL_PLAYER_ID, null);
    expect(byClass('hud-tickets').classList.contains('hud-tickets--met')).toBe(false);
    hud.update({ ...state, tickets: 500 }, LOCAL_PLAYER_ID, null);
    expect(byClass('hud-tickets').classList.contains('hud-tickets--met')).toBe(true);
    hud.unmount();
  });

  it('writes the DOM only when a value changes', () => {
    const { hud, state, byClass } = mounted();
    const writes: string[] = [];
    for (const name of ['hud-cash-value', 'hud-tickets-value', 'hud-held-value']) {
      let text = byClass(name).textContent;
      Object.defineProperty(byClass(name), 'textContent', {
        get: () => text,
        set: (value: string) => { text = value; writes.push(value); },
      });
    }
    hud.update(state, LOCAL_PLAYER_ID, null);
    writes.length = 0;
    hud.update({ ...state }, LOCAL_PLAYER_ID, null);
    expect(writes).toEqual([]);
    hud.update({ ...state, tickets: 341 }, LOCAL_PLAYER_ID, null);
    expect(writes).toEqual(['341 / 500']);
    hud.unmount();
  });

  it('moves to the top left for casino views and back again', () => {
    const { hud, state, byClass } = mounted();
    const classes = () => byClass('hud-toolbar').classList;
    hud.update(state, LOCAL_PLAYER_ID, null, false, { toolbarPosition: 'top-left' });
    expect(classes().contains('hud-toolbar--casino')).toBe(true);
    expect(classes().contains('is-hidden')).toBe(false);
    hud.update(state, LOCAL_PLAYER_ID, null);
    expect(classes().contains('hud-toolbar--casino')).toBe(false);
    hud.unmount();
  });

  it('keeps writing the values, masked cash included, in the casino position', () => {
    const { hud, state, byClass } = mounted();
    const options = { toolbarPosition: 'top-left' as const, cashOverrideCents: 900 };
    hud.update(state, LOCAL_PLAYER_ID, null, false, options);
    expect(byClass('hud-cash-value').textContent).toBe('$9.00');
    expect(byClass('hud-tickets-value').textContent).toBe('340 / 500');
    expect(byClass('hud-held-value').textContent).toBe('Nothing');
    hud.update({ ...state, tickets: 360 }, LOCAL_PLAYER_ID, null, false, { toolbarPosition: 'top-left' });
    expect(byClass('hud-cash-value').textContent).toBe('$12.50');
    expect(byClass('hud-tickets-value').textContent).toBe('360 / 500');
    hud.unmount();
  });
});
