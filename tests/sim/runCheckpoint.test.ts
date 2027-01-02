import { describe, expect, it } from 'vitest';
import { ALL_MACHINE_IDS, LOCAL_PLAYER_ID as P, SHIFT_DURATION_SECONDS, TOTAL_ARCADE_CABINET_SLOTS } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { canSaveRun, makeCheckpoint, readCheckpoint, restoreRun, type RunCheckpoint } from '../../src/sim/runCheckpoint';
import { openBays } from '../../src/sim/shelves';
import type { Action, GameState, PlayerState } from '../../src/sim/types';
import { playRun, seeded } from './playRuns';
import { withCash, withTool } from './testHelpers';

const act = (s: GameState, ...actions: Action[]) => actions.reduce((state, action) => dispatch(state, action, seeded(7)), s);
const me = (s: GameState) => s.players[P];
const withMe = (s: GameState, change: Partial<PlayerState>): GameState => ({ ...s, players: { ...s.players, [P]: { ...me(s), ...change } } });
const stored = (s: GameState): unknown => JSON.parse(JSON.stringify(makeCheckpoint(s)));
/** As a player gets it back: through storage. */
const reload = (s: GameState): GameState => restoreRun(readCheckpoint(stored(s))!);

const DAY_ONE = createInitialState(seeded(1));
const START: Action = { type: 'START_SHIFT', playerId: P };
const SHIFT = withCash(act(DAY_ONE, START), 5000);
const passed = (s: GameState): GameState => act({ ...s, tickets: s.quota + 101 }, { type: 'CLOCK_OUT', playerId: P });
const REPORT = passed(act(SHIFT, { type: 'TICK_TIMER', deltaSeconds: 100.25 }));
const DAY_TWO = act(REPORT, { type: 'NEXT_SHIFT' });
const FIRED = act(SHIFT, { type: 'CLOCK_OUT', playerId: P });

describe('a day checkpoint', () => {
  it.each([['day one', DAY_ONE], ['a settled report', REPORT], ['a prepared later day', DAY_TWO]])('%s comes back from storage as it was', (_, s) => {
    expect(canSaveRun(s)).toBe(true);
    expect(makeCheckpoint(s)).toMatchObject({ version: 1, day: s.shift, phase: s.phase });
    expect(readCheckpoint(stored(s))).toStrictEqual(makeCheckpoint(s));
    expect(reload(s)).toStrictEqual(s);
  });

  it('a live, paused or lost run cannot be saved', () => {
    expect([SHIFT.phase, FIRED.phase, FIRED.lastReport?.quotaMet]).toEqual(['shift', 'fired', false]);
    // A shift at its first moment is its prepared day in all but name; this one has begun.
    for (const s of [act(SHIFT, { type: 'TICK_TIMER', deltaSeconds: 1 }), FIRED]) {
      expect([canSaveRun(s), makeCheckpoint(s)]).toEqual([false, null]);
      expect(readCheckpoint({ version: 1, day: s.shift, phase: s.phase, state: s })).toBeNull();
      // Nor by calling it something else.
      for (const phase of ['pre_shift', 'report'] as const) {
        expect(makeCheckpoint({ ...s, phase }), `${s.phase} as ${phase}`).toBeNull();
      }
    }
  });

  it('a broken state cannot be saved, and does not throw', () => {
    const broken = [
      null, {}, { ...REPORT, players: null }, { ...REPORT, players: { [P]: null } }, { ...REPORT, players: { [P]: { ...me(REPORT), baccarat: null } } },
    ] as unknown as GameState[];
    for (const s of broken) expect([canSaveRun(s), makeCheckpoint(s)]).toEqual([false, null]);
  });

  it('a prepared day has its clock stopped and all its cabinets; only START_SHIFT starts it', () => {
    const s = reload(DAY_TWO);
    expect([s.timeRemainingSeconds, s.machineSlotAssignment.length]).toEqual([SHIFT_DURATION_SECONDS, 50]);
    expect(s.machineSlotAssignment).toEqual(DAY_TWO.machineSlotAssignment);
    expect(act(s, { type: 'TICK_TIMER', deltaSeconds: 5 })).toBe(s);
    expect(act(s, START)).toStrictEqual(act(DAY_TWO, START));
  });

  it('a loaded report goes on exactly once, and settles nothing again', () => {
    const s = reload(REPORT);
    expect(s).toStrictEqual(REPORT);
    for (const again of [{ type: 'CLOCK_OUT', playerId: P }, { type: 'TICK_TIMER', deltaSeconds: 900 }, START] as Action[]) expect(act(s, again)).toBe(s);
    const next = act(s, { type: 'NEXT_SHIFT' });
    expect(next).toStrictEqual(DAY_TWO);
    expect(act(next, { type: 'NEXT_SHIFT' })).toBe(next);
  });

  it('every copy is fresh: no change reaches the checkpoint, its source or another copy', () => {
    const source = structuredClone(REPORT);
    const checkpoint = makeCheckpoint(source)!;
    const read = readCheckpoint(checkpoint)!;
    const before = JSON.stringify(checkpoint);
    const scribble = (s: GameState) => {
      s.tickets = 9; s.machineSlotAssignment[0] = 'snake'; s.cabinets.broken.fill(true); s.lastReport!.contraband.keysTaken = 5;
      me(s).locker.wallets.push({ id: 'x', cashCents: 1 }); me(s).baccarat.shoe.length = 0; s.shelves.stored = {}; s.purses[0].cash = 0;
    };
    scribble(source);
    scribble(restoreRun(checkpoint));
    scribble(restoreRun(read));
    expect([JSON.stringify(checkpoint), JSON.stringify(read)]).toEqual([before, before]);
    expect(restoreRun(checkpoint)).toStrictEqual(REPORT);
    scribble(read.state as GameState);
    expect(JSON.stringify(checkpoint)).toBe(before);
  });
});

describe('what a shift leaves on the tables', () => {
  it('a hand left at clock-out is not saved, and the next day is the same', () => {
    let s = SHIFT;
    for (let seed = 1; me(s).blackjack.phase !== 'player_turn'; seed++) {
      s = dispatch(SHIFT, { type: 'BJ_PLACE_BET', playerId: P, amountCents: 100 }, seeded(seed));
    }
    s = act(s, { type: 'BAR_BUY_DRINK', playerId: P, drinkId: 'lounge_lizard' });
    const report = passed(s);
    expect(me(report).blackjack.phase).toBe('player_turn');
    const loaded = reload(report);
    expect(me(loaded).blackjack).toEqual({
      phase: 'betting', shoe: me(report).blackjack.shoe, playerHand: [], dealerHand: [], betCents: 0, outcome: null, payoutCents: 0,
    });
    expect(me(loaded).barBuffs.loungeLizardEndsAtSeconds).toBeNull();
    expect(act(loaded, { type: 'NEXT_SHIFT' })).toStrictEqual(act(report, { type: 'NEXT_SHIFT' }));
  });

  it('a prepared day never has one', () => {
    const bj = { ...me(DAY_TWO).blackjack, betCents: 100, phase: 'player_turn' as const };
    expect(makeCheckpoint(withMe(DAY_TWO, { blackjack: bj }))).toBeNull();
  });
});

describe('every state a run can rest in', () => {
  /** What the runs below must have met at least once, or they prove too little. */
  const SIGHTS: Record<string, (s: GameState) => boolean> = {
    'day ten': (s) => s.shift >= 10,
    upgrades: (s) => Object.values(s.upgrades).some((level) => level >= 2),
    debt: (s) => me(s).loan.debtCents > 0,
    'Frank at the door': (s) => me(s).loan.lastGarnishedCents > 0,
    'locker savings': (s) => me(s).locker.cashCents > 0 && me(s).locker.tickets > 0 && me(s).locker.counterfeits > 0,
    'locker wallets and keys': (s) => me(s).locker.wallets.length > 0 && me(s).locker.securityKeys.length > 0,
    'locker outfits': (s) => me(s).locker.disguises.length > 0,
    'an outfit worn': (s) => me(s).wardrobe.equipped !== 'default',
    'a stashed contraband tool': (s) => me(s).locker.tool !== null,
    'a tool fine': (s) => me(s).nextShiftDeductionCents > 0,
    'contraband taken': (s) => s.phase === 'report' && s.lastReport!.contraband.skimmerTaken,
    'a penalty to come': (s) => me(s).penalty.pendingNextShift,
    'a penalty now': (s) => s.phase === 'pre_shift' && me(s).penalty.activeThisShift,
    thefts: (s) => s.security.guardsLifted.length > 0 && s.security.safeCracked && me(s).crime.stolenCashCents > 0,
    'wallets in evidence': (s) => s.security.evidence.wallets.length > 0,
    'a wanted outfit': (s) => me(s).wardrobe.wantedOutfitsThisShift.length > 0,
    tips: (s) => (me(s).tips?.length ?? 0) > 2,
    'no tips': (s) => !('tips' in me(s)),
    'a second board': (s) => (s.jobs.board ?? 0) >= 1,
    'a job half done': (s) => s.jobs.list.some((job) => job.status === 'open' && job.progress > 0),
    'the power job, open': (s) => s.jobs.list.some((job) => job.type === 'restore_power' && job.status === 'open'),
    'the power job, done': (s) => s.jobs.list.some((job) => job.type === 'restore_power' && job.status === 'done'),
    'three events': (s) => s.activeEvents.length === 3,
    jackpot: (s) => s.jackpotMachineId !== null,
    'a hand left over': (s) => me(s).blackjack.phase === 'player_turn',
    'a bet refunded': (s) => s.phase === 'report' && me(s).casinoWar.shoe.length > 0,
    'the bell': (s) => s.phase === 'report' && s.timeRemainingSeconds === 0,
    'a payment today': (s) => s.deed.paidThisBreak && s.deed.payments < 4,
    'the arcade bought': (s) => s.deed.owner === 'bought',
    'the deed walked out with': (s) => s.heist.deed === 'gone',
    'the arcade stolen, a later day': (s) => s.deed.owner === 'stolen' && s.phase === 'pre_shift',
    'a dial open': (s) => s.heist.dialsOpen === 1 || s.heist.dialsOpen === 2,
    'the vault sealed': (s) => s.heist.sealed,
    "the vault's code": (s) => s.heist.code !== null,
  };

  it('is accepted, comes back whole, and goes on as the original does', { timeout: 120_000 }, () => {
    const unseen = new Set(Object.keys(SIGHTS));
    let count = 0;
    const check = (s: GameState, label: string) => {
      count++;
      for (const name of unseen) if (SIGHTS[name](s)) unseen.delete(name);
      const made = makeCheckpoint(s);
      if (!made) throw new Error(`refused: ${label} day ${s.shift} ${s.phase}\n${JSON.stringify({ ...s, purses: 0 })}`);
      const json = JSON.stringify(made);
      const loaded = restoreRun(readCheckpoint(JSON.parse(json))!);
      expect(loaded, label).toStrictEqual(restoreRun(made));
      if (s.phase === 'pre_shift') expect(loaded, label).toStrictEqual(s);
      else {
        // Only the tables and the drinks may differ.
        const { blackjack, baccarat, roulette, highLowDice, moneyWheel, casinoWar, plinko, threeCardMonte, scratchOff, lastSlotsResult, barBuffs } = me(loaded);
        expect(withMe(s, {
          blackjack, baccarat, roulette, highLowDice, moneyWheel, casinoWar, plinko, threeCardMonte, scratchOff, lastSlotsResult, barBuffs,
        }), label).toStrictEqual(loaded);
      }
      const on: Action = s.phase === 'report' ? { type: 'NEXT_SHIFT' } : START;
      const [original, continued] = [s, loaded].map((from) => dispatch(from, on, seeded(count)));
      expect(original).not.toBe(s);
      expect(continued, label).toStrictEqual(original);
    };
    for (let seed = 1; seed <= 45; seed++) playRun(seed, 14, seed % 3 !== 0, (s) => check(s, `seed ${seed}`));
    expect([...unseen]).toEqual([]);
    expect(count).toBeGreaterThan(1000);
  });
});

describe('untrusted data', () => {
  it('anything else is null and never an error', () => {
    let deep: unknown = {};
    for (let i = 0; i < 50_000; i++) deep = [deep];
    const loop: Record<string, unknown> = { version: 1 };
    loop.state = loop;
    const throwing = { get version(): number { throw new Error('no'); } };
    for (const value of [
      null, undefined, 0, NaN, 'x', true, [], {}, [1], deep, loop, throwing, new Map(), new Set([1]), () => 1, Symbol('x'), 10n, new Date(),
      JSON.parse('{"__proto__":{"version":1,"day":1,"phase":"pre_shift"}}'),
      { version: 1, day: 1, phase: 'pre_shift', state: deep }, { version: 1, day: 1, phase: 'pre_shift', state: null },
    ]) expect(readCheckpoint(value)).toBeNull();
  });

  it('only version 1, with the day and phase of its state', () => {
    const good = makeCheckpoint(REPORT)!;
    expect(readCheckpoint(good)).not.toBeNull();
    for (const change of [{ version: 2 }, { version: '1' }, { day: 2 }, { day: '1' }, { phase: 'pre_shift' }, { phase: 'shift' }]) {
      expect(readCheckpoint({ ...good, ...change }), JSON.stringify(change)).toBeNull();
    }
  });

  it('an unknown field is dropped wherever it is, and the prototype is never touched', () => {
    const plain = stored(REPORT) as RunCheckpoint;
    const noisy = JSON.parse(JSON.stringify(plain).replaceAll(/\{(?=")/g, '{"extra":{"a":[1]},"__proto__":{"polluted":true},"constructor":1,'));
    const read = readCheckpoint(noisy);
    // Shelves are keyed by bay, so there a strange key is no stray field.
    expect(JSON.stringify(noisy)).toContain('"stored":{}');
    // Nobody but the local player may be in a run.
    expect(read).toBeNull();
    noisy.state.players = { [P]: noisy.state.players[P] };
    expect(readCheckpoint(noisy)).toStrictEqual(makeCheckpoint(REPORT));
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('every field is needed and has its own type', { timeout: 60_000 }, () => {
    const OPTIONAL = new Set(['tips', 'tipsSold', 'board', 'doneOnEarlierBoards', 'quotaWaived']);
    for (const source of [REPORT, DAY_TWO]) {
      const data = stored(source) as { state: GameState };
      // Three cards stand for the whole shoe.
      for (const table of [me(data.state).blackjack, me(data.state).baccarat]) table.shoe.length = Math.min(3, table.shoe.length);
      expect(readCheckpoint(data)).not.toBeNull();
      const accepted: string[] = [];
      /** Wrong nearly everywhere, but not there: free text, the two clocks, a past loss, the empty shelves. */
      const isFine = (at: string, value: unknown, bad: unknown): boolean =>
        (typeof bad === 'string' && /\.(title|remark|hrNote)$/.test(at))
        || (bad === 0.5 && /(timeRemainingSeconds|nextBreakdownAtSeconds)$/.test(at))
        || (bad === -1e300 && /lastReport\.\w+NetCents$/.test(at))
        || (at.endsWith('.stored') && JSON.stringify(bad) === JSON.stringify(value) && !(bad instanceof Map || bad instanceof Set));
      const visit = (node: Record<string, unknown>, path: string) => {
        for (const key of Object.keys(node)) {
          const value = node[key];
          const at = `${path}.${key}`;
          const wrong = [undefined, {}, [[]], NaN, Infinity, -1e300, 0.5, 'nonsense', '__proto__', new Map(), new Set()]
            .filter((bad) => !isFine(at, value, bad));
          for (const bad of wrong) {
            node[key] = bad;
            if (readCheckpoint(data) !== null) accepted.push(`${at} = ${String(bad)}`);
          }
          delete node[key];
          if (!OPTIONAL.has(key) && !Array.isArray(node) && readCheckpoint(data) !== null) accepted.push(`${at} missing`);
          node[key] = value;
          if (typeof value === 'object' && value !== null) visit(value as Record<string, unknown>, at);
        }
      };
      visit(data as unknown as Record<string, unknown>, '');
      expect(accepted).toEqual([]);
      expect(readCheckpoint(data)).not.toBeNull();
    }
  });
});

describe('a state that does not hold together is refused', () => {
  const refuse = (cases: Record<string, GameState>) => {
    for (const [name, s] of Object.entries(cases)) {
      expect(makeCheckpoint(s), name).toBeNull();
      expect(readCheckpoint(JSON.parse(JSON.stringify({ version: 1, day: s.shift, phase: s.phase, state: s }))), name).toBeNull();
    }
  };
  const report = (s: GameState, change: Partial<NonNullable<GameState['lastReport']>>): GameState => ({ ...s, lastReport: { ...s.lastReport!, ...change } });

  it('the cabinets', () => {
    const slots = DAY_TWO.machineSlotAssignment;
    const same = (s: GameState, key: 'coinBoxCents' | 'hopperTickets' | 'hopperPulledTickets' | 'broken' | 'boostRunsLeft', n: number): GameState =>
      ({ ...s, cabinets: { ...s.cabinets, [key]: n < 0 ? s.cabinets[key].slice(0, n) : [...s.cabinets[key], s.cabinets[key][0]] } });
    const cases: Record<string, GameState> = {
      '48 slots': { ...DAY_TWO, machineSlotAssignment: slots.slice(0, 48) },
      '49 records': { ...DAY_TWO, cabinetRecords: DAY_TWO.cabinetRecords.slice(1) },
      'one game on every cabinet': { ...DAY_TWO, machineSlotAssignment: slots.map(() => 'snake' as const) },
      'a game with one cabinet': { ...DAY_TWO, machineSlotAssignment: slots.map((id, i) => (i === slots.indexOf('snake') ? 'asteroids' : id)) },
      'a breakdown that never stops coming': { ...DAY_TWO, cabinets: { ...DAY_TWO.cabinets, nextBreakdownAtSeconds: 1e300 } },
      'a random breakdown before the shift': { ...DAY_TWO, cabinets: { ...DAY_TWO.cabinets, broken: slots.map(() => true) } },
    };
    for (const key of ['coinBoxCents', 'hopperTickets', 'hopperPulledTickets', 'broken', 'boostRunsLeft'] as const) {
      cases[`short ${key}`] = same(DAY_TWO, key, -1);
      cases[`long ${key}`] = same(DAY_TWO, key, 1);
    }
    expect(slots).toHaveLength(TOTAL_ARCADE_CABINET_SLOTS);
    expect(new Set(slots).size).toBe(ALL_MACHINE_IDS.length);
    refuse(cases);
  });

  it('a tool or an item in two places, or out at all', () => {
    const wallet = { id: 'wallet_1_0', cashCents: 500 };
    const bay = [...openBays(DAY_TWO.shelves.seed)][0];
    const mop = { item: { kind: 'tool', tool: 'mop' } as const, playerId: P };
    const { pockets, locker, wardrobe } = me(DAY_TWO);
    refuse({
      'a tool in hand': withMe(DAY_TWO, { staff: { heldTool: 'mop', overrideCards: 0 } }),
      'a fined tool in the locker': withMe(DAY_TWO, { locker: { ...locker, tool: 'mop' } }),
      'the Skimmer confiscated and in the locker': report(withMe(REPORT, { locker: { ...me(REPORT).locker, tool: 'skimmer' } }), {
        contraband: { ...REPORT.lastReport!.contraband, skimmerTaken: true },
      }),
      'a tool on a shelf': { ...DAY_TWO, shelves: { ...DAY_TWO.shelves, stored: { [bay]: mop } } },
      "another day's shelves": { ...DAY_TWO, shelves: REPORT.shelves },
      'one wallet twice': withMe(DAY_TWO, { pockets: { ...pockets, wallets: [wallet] }, locker: { ...locker, wallets: [wallet] } }),
      'a wallet from tomorrow': withMe(DAY_TWO, { pockets: { ...pockets, wallets: [{ ...wallet, id: 'wallet_2_0' }] } }),
      'a keycard in the pocket': withMe(DAY_TWO, { pockets: { ...pockets, securityKeys: [{ shift: 1 }] } }),
      'a keycard from tomorrow': withMe(DAY_TWO, { locker: { ...locker, securityKeys: [{ shift: 2 }] } }),
      'an outfit not owned': withMe(DAY_TWO, { wardrobe: { ...wardrobe, equipped: 'chef_hat' } }),
      'a worn outfit in the locker': withMe(DAY_TWO, {
        wardrobe: { ...wardrobe, unlocked: ['default', 'chef_hat'], equipped: 'chef_hat' }, locker: { ...locker, disguises: ['chef_hat'] },
      }),
      'a stored outfit not owned': withMe(DAY_TWO, { locker: { ...locker, disguises: ['chef_hat'] } }),
      'three outfits carried': withMe(DAY_TWO, { wardrobe: { ...wardrobe, unlocked: ['default', 'chef_hat', 'trench_coat', 'neon_shades'] } }),
      'an outfit twice': withMe(DAY_TWO, { wardrobe: { ...wardrobe, unlocked: ['default', 'chef_hat', 'chef_hat'] } }),
    });
    expect(canSaveRun(withMe(DAY_TWO, { locker: { ...locker, wallets: [wallet], securityKeys: [{ shift: 1 }], tool: 'skimmer' } }))).toBe(true);
    const workerCard = withMe(DAY_TWO, { locker: { ...locker, securityKeys: [{ shift: 1, maintenance: true }] } });
    expect(canSaveRun(workerCard)).toBe(true);
  });

  it('a report that is not the one of this shift', () => {
    refuse({
      'no report': { ...REPORT, lastReport: null },
      'a later day without a report': { ...DAY_TWO, lastReport: null },
      'day one with a report': { ...DAY_ONE, lastReport: REPORT.lastReport },
      'of another day': report(REPORT, { shift: 2 }),
      'of this day, before its shift': report(DAY_TWO, { shift: 2 }),
      failed: report(REPORT, { quotaMet: false }),
      'short of quota': report(REPORT, { ticketsBeforeDeduction: REPORT.quota - 1, excessTickets: -1 }),
      'another quota': report(REPORT, { quota: REPORT.quota + 50 }),
      'waived for nothing': report(REPORT, { quotaWaived: true, excessTickets: REPORT.lastReport!.ticketsBeforeDeduction }),
      'another carryover': { ...REPORT, tickets: REPORT.tickets + 1 },
      'other cash': withCash(REPORT, me(REPORT).cashCents + 1),
      'another clock': { ...REPORT, timeRemainingSeconds: 1 },
      'other savings': withMe(REPORT, { locker: { ...me(REPORT).locker, tickets: 1 } }),
      'another fine': withMe(REPORT, { nextShiftDeductionCents: 100 }),
      'an unnamed penalty': withMe(REPORT, { penalty: { pendingNextShift: true, activeThisShift: false } }),
      'other earnings': withMe(REPORT, { shiftStats: { ...me(REPORT).shiftStats, ticketsEarned: 3 } }),
      'other jobs': report(REPORT, { jobsCompleted: 3 }),
    });
  });

  it('a live shift under a boundary phase', () => {
    const play = act(SHIFT, { type: 'PAY_MACHINE_ENTRY', playerId: P, machineId: 'snake' });
    const { crime } = me(DAY_TWO);
    refuse({
      'a game being played': withMe(REPORT, { activeMachine: me(play).activeMachine }),
      'a started clock': { ...DAY_TWO, timeRemainingSeconds: 700 },
      'a claw paid': withMe(REPORT, { wardrobe: { ...me(REPORT).wardrobe, clawPaid: true } }),
      'a shakedown': withMe(REPORT, { crime: { ...crime, shakedownActive: true } }),
      'an alarm': withMe(REPORT, { crime: { ...crime, alarmOutfit: 'default' } }),
      'loot before the shift': withMe(DAY_TWO, { crime: { ...crime, stolenTickets: 3 } }),
      'an outage': { ...REPORT, power: { ...REPORT.power, outage: true } },
      'the deed in hand': { ...REPORT, heist: { ...REPORT.heist, deed: 'hands', dialsOpen: 3 } },
      'a job done before the shift': { ...DAY_TWO, jobs: { ...DAY_TWO.jobs, list: DAY_TWO.jobs.list.map((j, i) => (i ? j : { ...j, status: 'done' })) } },
      'a find found before the shift': { ...DAY_TWO, scavenge: { spots: DAY_TWO.scavenge.spots.map((spot) => ({ ...spot, found: true })) } },
      'a mop in hand': withMe(withTool(SHIFT, P, 'mop'), {}) && { ...withTool(SHIFT, P, 'mop'), phase: 'pre_shift' },
    });
  });

  it('the run', () => {
    const { deed, jobs } = DAY_TWO;
    const job = (change: Partial<(typeof jobs.list)[number]>): GameState =>
      ({ ...DAY_TWO, jobs: { ...jobs, list: jobs.list.map((j, i) => (i ? j : { ...j, ...change })) } });
    refuse({
      'day 0': { ...DAY_ONE, shift: 0 },
      // Its quota would take for ever to work out.
      'day 1e15': { ...DAY_TWO, shift: 1e15, deed: { ...deed, quotaStep: 1e15 }, lastReport: { ...DAY_TWO.lastReport!, shift: 1e15 - 1 } },
      'a quota step ahead of the day': { ...DAY_TWO, deed: { ...deed, quotaStep: 3 } },
      'more payments than breaks': { ...DAY_TWO, deed: { ...deed, payments: 2 } },
      'bought with one payment': { ...DAY_TWO, deed: { ...deed, payments: 1, owner: 'bought' } },
      'stolen before the heist': { ...DAY_TWO, deed: { ...deed, owner: 'stolen' } },
      'a sealed vault that never opened': { ...REPORT, heist: { ...REPORT.heist, sealed: true } },
      'the same event twice': { ...DAY_TWO, activeEvents: ['inflation', 'inflation'], jackpotMachineId: null },
      'two events that never meet': { ...DAY_TWO, activeEvents: ['inflation', 'happy_hour'], jackpotMachineId: null },
      'a jackpot without its event': { ...DAY_TWO, activeEvents: ['inflation'], jackpotMachineId: 'snake' },
      'an upgrade past its top level': { ...DAY_TWO, upgrades: { ...DAY_TWO.upgrades, piggy_bank: 3 } },
      'three jobs': { ...DAY_TWO, jobs: { ...jobs, list: jobs.list.slice(1) } },
      'a job nobody can reach': job({ target: 99 }),
      'a job of another board': job({ id: 'job_7' }),
      'half a dollar cent': { ...withCash(DAY_TWO, 0.5) },
      'negative tickets': { ...DAY_TWO, tickets: -1 },
      'another name': withMe(DAY_TWO, { id: 'somebody' }),
      'two players': { ...DAY_TWO, players: { ...DAY_TWO.players, two: { ...me(DAY_TWO), id: 'two' } } },
      'no player': { ...DAY_TWO, players: {} },
    });
  });

  describe('one thing off in a real state', () => {
    /** The first state like that in real runs. */
    const met = (isIt: (s: GameState) => boolean): GameState => {
      for (let seed = 1; seed < 100; seed++) {
        let hit: GameState | undefined;
        playRun(seed, 10, true, (s) => { if (!hit && isIt(s)) hit = s; });
        if (hit) return hit;
      }
      throw new Error('never met');
    };
    const ESCAPED = met((s) => s.heist.deed === 'gone');
    const DIALS = met((s) => s.heist.dialsOpen === 2);
    const POWER = met((s) => s.jobs.list.some((job) => job.type === 'restore_power' && job.status === 'open'));
    const BOARD_TWO = met((s) => s.jobs.board === 1);
    const walletSpots = (s: GameState) => s.scavenge.spots.filter(({ find }) => find.kind === 'wallet');
    const TWO_WALLETS = met((s) => s.phase === 'pre_shift' && s.shift > 1 && walletSpots(s).length === 2);
    const REPAIR = met((s) => s.phase === 'pre_shift' && s.shift > 1 && s.jobs.list[0].type === 'repair');
    const WITH_LAST = { ...me(DAY_TWO).locker, tool: 'wireClippers' as const };

    it.each<[string, GameState, (s: GameState) => void]>([
      ['a payment today but none made', DAY_TWO, (s) => { s.deed.paidThisBreak = true; }],
      ['no quota step without an escape', REPORT, (s) => { s.deed = { ...s.deed, payments: 0, quotaStep: 0 }; }],
      ['an escape still on a quota step', ESCAPED, (s) => { s.deed.quotaStep = 1; }],
      ['an escape that stole nothing', ESCAPED, (s) => { s.deed.owner = null; }],
      ['an escape past a shut dial', ESCAPED, (s) => { s.heist.dialsOpen = 2; }],
      ['a sealed vault with open dials', DIALS, (s) => { s.heist.sealed = true; }],
      ['more progress than the job has', REPORT, (s) => { s.jobs.list[0].progress = 9; }],
      ['a power job without a cut', POWER, (s) => { s.power.powerCut = false; }],
      ['two jobs on one spot', met((s) => s.phase === 'pre_shift' && s.jobs.list.every(({ type }) => type !== 'repair')), (s) => { s.jobs.list.forEach((job) => Object.assign(job, { type: 'take_trash', target: 0 })); }],
      ['two loads in one pair of hands', REPORT, (s) => {
        s.jobs.list.forEach((job, target) => Object.assign(job, { type: 'take_trash', target, progress: target < 2 ? 1 : 0, status: 'open' }));
      }],
      ['a repair on a working cabinet', REPAIR, (s) => { s.cabinets.broken[s.jobs.list[0].target] = false; }],
      ['a board paid before it is done', REPORT, (s) => { s.jobs.bonusAwarded = true; }],
      ['a second board with other counts', BOARD_TWO, (s) => { s.jobs.doneOnEarlierBoards! -= 1; s.lastReport!.jobsCompleted -= 1; }],
      ['counts of no earlier board', REPORT, (s) => { s.jobs.doneOnEarlierBoards = 0; }],
      ['one wallet in two spots', TWO_WALLETS, (s) => { for (const { find } of walletSpots(s)) Object.assign(find, { walletId: `wallet_${s.shift}_0` }); }],
      ['a hidden wallet of another day', TWO_WALLETS, (s) => { Object.assign(walletSpots(s)[0].find, { walletId: 'wallet_1_7' }); }],
      ['a pocketed wallet of a later day', DAY_TWO, (s) => { me(s).pockets.wallets = [{ id: 'wallet_3_0', cashCents: 1 }]; }],
      ['two finds in one spot', DAY_TWO, (s) => { s.scavenge.spots[1].spot = s.scavenge.spots[0].spot; }],
      ['the clippers confiscated and in the locker', DAY_TWO, (s) => { s.lastReport!.contraband.clippersTaken = true; me(s).locker = WITH_LAST; }],
      ['no uniform', DAY_TWO, (s) => { me(s).wardrobe = { ...me(s).wardrobe, unlocked: ['chef_hat'], equipped: 'chef_hat' }; }],
      ['an outfit twice at Dez', DAY_TWO, (s) => { s.fence.stock[1] = s.fence.stock[0]; }],
      ['a sealed vault before the shift', met((s) => s.phase === 'pre_shift' && s.deed.payments === 3 && !s.deed.owner), (s) => { s.heist.sealed = true; }],
      ['a cracked safe before the shift', DAY_TWO, (s) => { s.security.safeCracked = true; }],
      ['a cut before the shift', DAY_TWO, (s) => { s.power.camerasCut = true; }],
      ['a play before the shift', DAY_TWO, (s) => { s.teamArcadePlaysThisShift = 1; }],
      ['a game played before the shift', DAY_TWO, (s) => { s.teamMachinePlaysThisShift.snake = 1; }],
      ['the challenge won before the shift', DAY_TWO, (s) => { s.dailyChallenge.awarded = true; }],
      ['a deal before the shift', DAY_TWO, (s) => { s.fence.counterfeitsSold = 500; }],
      ['a tip before the shift', DAY_TWO, (s) => { s.fence.tipsSold = 1; }],
      ['a pocket picked before the shift', DAY_TWO, (s) => { s.purses[4].cashLeft -= 1; }],
      ['a second board before the shift', DAY_TWO, (s) => {
        Object.assign(s.jobs, { board: 1, doneOnEarlierBoards: 4 }); s.jobs.list.forEach((job, i) => { job.id = `job_${4 + i}`; });
      }],
      ['a boost before the shift', DAY_TWO, (s) => { s.cabinets.boostRunsLeft[3] = 1; }],
      ['a wanted outfit before the shift', DAY_TWO, (s) => { me(s).wardrobe.wantedOutfitsThisShift = ['default']; }],
      ['a fine still due', DAY_TWO, (s) => { me(s).nextShiftDeductionCents = 100; }],
      ['a penalty still due', DAY_TWO, (s) => { me(s).penalty.pendingNextShift = true; }],
      ['a loan of a shift to come', DAY_TWO, (s) => { me(s).loan.borrowedThisShift = true; }],
      ['an escape that owed its quota', ESCAPED, (s) => { delete s.lastReport!.quotaWaived; }],
      ['another excess', REPORT, (s) => { s.lastReport!.excessTickets += 1; }],
      ['other counterfeits', REPORT, (s) => { me(s).pockets.counterfeits = 5; }],
      ['other locker cash', REPORT, (s) => { me(s).locker.cashCents = 5; }],
      ['other locker counterfeits', REPORT, (s) => { me(s).locker.counterfeits = 5; }],
      ['a job too many', REPORT, (s) => { s.lastReport!.jobsCompleted = 1; s.runTotals.jobsDone = 1; }],
      ['a run with fewer jobs than its last shift', BOARD_TWO, (s) => { s.runTotals.jobsDone = 1; }],
      ['a catch the run knows nothing of', REPORT, (s) => { me(s).crime.arrestsThisShift = 1; }],
    ])('%s', (_, real, spoil) => {
      expect(canSaveRun(real)).toBe(true);
      const s = structuredClone(real);
      spoil(s);
      refuse({ spoiled: s });
    });
  });

  it('minus zero becomes zero, with or without storage', () => {
    const s = { ...DAY_TWO, totalCashGambledCents: -0 };
    expect(Object.is(restoreRun(makeCheckpoint(s)!).totalCashGambledCents, 0)).toBe(true);
    expect(readCheckpoint(stored(s))).toStrictEqual(makeCheckpoint(s));
  });
});
