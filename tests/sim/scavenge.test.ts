import { describe, expect, it } from 'vitest';
import {
  ACTIVE_SPOTS_PER_SHIFT,
  CASH_FIND_CENTS,
  FIND_WEIGHTS,
  LOCAL_PLAYER_ID,
  SCAVENGE_SPOT_ZONES,
  TICKET_FIND_RANGE,
  TOTAL_ARCADE_CABINET_SLOTS,
  WALLET_CASH_CENTS,
  WALLET_RETURN_TICKETS,
} from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { createCabinetRecords } from '../../src/sim/records';
import { createPockets, generateScavenge } from '../../src/sim/scavenge';
import type { Action, Find, GameState, PlayerState, ScavengeZone, Wallet } from '../../src/sim/types';

const playerId = LOCAL_PLAYER_ID;

/** mulberry32 */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SHIFTS = Array.from({ length: 500 }, (_, seed) => generateScavenge(seeded(seed), 1));
const ALL_FINDS = SHIFTS.flatMap((s) => s.spots.map((spot) => spot.find));

const me = (state: GameState): PlayerState => state.players[playerId];

function withMe(state: GameState, patch: Partial<PlayerState>): GameState {
  return { ...state, players: { ...state.players, [playerId]: { ...me(state), ...patch } } };
}

/** A shift whose spots 0.. hold exactly `finds`. */
function shiftWith(finds: Find[], wallets: Wallet[] = []): GameState {
  const base = createInitialState(seeded(1));
  return withMe(
    {
      ...base,
      phase: 'shift',
      scavenge: { spots: finds.map((find, spot) => ({ spot, find, found: false })) },
    },
    { pockets: { wallets, plushies: 0, securityKeys: [], radios: 0, counterfeits: 0 } },
  );
}

const search = (state: GameState, spot: number) =>
  dispatch(state, { type: 'SEARCH_SPOT', playerId, spot });

const WALLETS: Wallet[] = [
  { id: 'wallet_1_0', cashCents: 450 },
  { id: 'wallet_1_1', cashCents: 900 },
];

describe('generateScavenge', () => {
  it('has 25 candidate spots by zone', () => {
    const zones: ScavengeZone[] = ['lobby', 'hall', 'west', 'snack', 'bar', 'restroom', 'casino'];
    const counts = [4, 4, 4, 3, 4, 3, 2];
    // The casino restroom's (V4E) comes last.
    expect(SCAVENGE_SPOT_ZONES).toEqual([...zones.flatMap((z, i) => Array(counts[i]).fill(z)), 'restroom']);
  });

  it('activates 8 distinct spots covering all 7 zones', () => {
    for (const { spots } of SHIFTS) {
      expect(spots).toHaveLength(ACTIVE_SPOTS_PER_SHIFT);
      expect(new Set(spots.map((s) => s.spot)).size).toBe(ACTIVE_SPOTS_PER_SHIFT);
      expect(new Set(spots.map((s) => SCAVENGE_SPOT_ZONES[s.spot])).size).toBe(7);
      expect(spots.every((s) => !s.found)).toBe(true);
    }
  });

  it('places 1 or 2 wallets, and both counts occur', () => {
    const counts = SHIFTS.map((s) => s.spots.filter((spot) => spot.find.kind === 'wallet').length);
    expect(new Set(counts)).toEqual(new Set([1, 2]));
    const two = counts.filter((c) => c === 2).length / counts.length;
    expect(Math.abs(two - 0.5)).toBeLessThan(0.07);
  });

  it('keeps every find inside its range', () => {
    const inside = (value: number, [min, max]: readonly [number, number]) => {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(min);
      expect(value).toBeLessThanOrEqual(max);
    };
    for (const find of ALL_FINDS) {
      if (find.kind === 'cash') inside(find.cents, CASH_FIND_CENTS);
      else if (find.kind === 'tickets') inside(find.tickets, TICKET_FIND_RANGE);
      else inside(find.cashCents, WALLET_CASH_CENTS);
    }
    expect([CASH_FIND_CENTS, TICKET_FIND_RANGE, WALLET_CASH_CENTS])
      .toEqual([[50, 150], [50, 300], [400, 1000]]);
  });

  it('ordinary finds are $0.50 to $1.50 or 50 to 300 tickets', () => {
    const finds = Array.from({ length: 2000 }, (_, seed) => generateScavenge(seeded(seed), 1))
      .flatMap((s) => s.spots.map((spot) => spot.find))
      .filter((f) => f.kind !== 'wallet');
    const cash = finds.flatMap((f) => (f.kind === 'cash' ? [f.cents] : []));
    const tickets = finds.flatMap((f) => (f.kind === 'tickets' ? [f.tickets] : []));
    expect(cash.length + tickets.length).toBe(finds.length);
    for (const [values, min, max] of [[cash, 50, 150], [tickets, 50, 300]] as const) {
      expect(values.every(Number.isInteger)).toBe(true);
      const slack = (max - min) * 0.05;
      const lowest = Math.min(...values);
      const highest = Math.max(...values);
      expect(lowest).toBeGreaterThanOrEqual(min);
      expect(lowest).toBeLessThanOrEqual(min + slack);
      expect(highest).toBeLessThanOrEqual(max);
      expect(highest).toBeGreaterThanOrEqual(max - slack);
    }
  });

  it('still draws two values per ordinary find', () => {
    for (let seed = 0; seed < 200; seed++) {
      const rng = seeded(seed);
      let draws = 0;
      const { spots } = generateScavenge(() => (draws++, rng()), 1);
      const wallets = spots.filter((s) => s.find.kind === 'wallet').length;
      // One per active spot, one per wallet's place and one for the second-wallet chance, then the finds.
      const placing = ACTIVE_SPOTS_PER_SHIFT + wallets + 1;
      expect(draws).toBe(placing + wallets + 2 * (spots.length - wallets));
    }
  });

  it('rolls ordinary finds at 60:35', () => {
    expect(FIND_WEIGHTS).toEqual({ cash: 60, tickets: 35 });
    const ordinary = ALL_FINDS.filter((f) => f.kind !== 'wallet');
    for (const [kind, weight] of Object.entries(FIND_WEIGHTS)) {
      const share = ordinary.filter((f) => f.kind === kind).length / ordinary.length;
      expect(Math.abs(share - weight / 95)).toBeLessThan(0.03);
    }
  });

  it('wallet ids stay unique across shifts', () => {
    const rng = seeded(7);
    const ids = [1, 2, 3, 4].flatMap((shift) => {
      const found = generateScavenge(rng, shift).spots.flatMap((s) =>
        s.find.kind === 'wallet' ? [s.find.walletId] : []);
      expect([...found].sort()).toEqual(found.map((_, n) => `wallet_${shift}_${n}`).sort());
      return found;
    });
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('searching', () => {
  it('cash finds add clean cash', () => {
    const start = shiftWith([{ kind: 'cash', cents: 85 }, { kind: 'cash', cents: 150 }]);
    const next = search(search(start, 0), 1);
    expect(me(next).cashCents).toBe(me(start).cashCents + 235);
    expect(me(next).crime.stolenCashCents).toBe(0);
    expect(next.tickets).toBe(start.tickets);
  });

  it('tickets count toward quota and as earned', () => {
    const start = shiftWith([{ kind: 'tickets', tickets: 40 }]);
    const next = search(start, 0);
    expect(next.tickets).toBe(start.tickets + 40);
    expect(next.totalTicketsEarned).toBe(start.totalTicketsEarned + 40);
    expect(me(next).shiftStats.ticketsEarned).toBe(40);
    expect(me(next).crime.stolenTickets).toBe(0);
  });

  it('a wallet goes to pockets and changes no cash', () => {
    const start = shiftWith([{ kind: 'wallet', walletId: 'wallet_1_0', cashCents: 450 }]);
    const next = search(start, 0);
    expect(me(next).pockets.wallets).toEqual([{ id: 'wallet_1_0', cashCents: 450 }]);
    expect(me(next).cashCents).toBe(me(start).cashCents);
    expect(next.tickets).toBe(start.tickets);
  });

  it('a spot pays once, and an inactive spot pays nothing', () => {
    const next = search(shiftWith([{ kind: 'cash', cents: 85 }]), 0);
    expect(next.scavenge.spots[0].found).toBe(true);
    expect(search(next, 0)).toBe(next);
    expect(search(next, 5)).toBe(next);
  });
});

describe('wallets', () => {
  it('returning a wallet pays 100 earned tickets and removes only that wallet', () => {
    expect(WALLET_RETURN_TICKETS).toBe(100);
    const start = shiftWith([], WALLETS);
    const next = dispatch(start, { type: 'RETURN_WALLET', playerId, walletId: 'wallet_1_0' });
    expect(next.tickets).toBe(start.tickets + 100);
    expect(next.totalTicketsEarned).toBe(start.totalTicketsEarned + 100);
    expect(me(next).shiftStats.ticketsEarned).toBe(100);
    expect(me(next).pockets.wallets).toEqual([WALLETS[1]]);
    expect(me(next).cashCents).toBe(me(start).cashCents);
  });

  it('emptying a wallet pays its cash as stolen loot', () => {
    const start = shiftWith([], WALLETS);
    const next = dispatch(start, { type: 'EMPTY_WALLET', playerId, walletId: 'wallet_1_1' });
    expect(me(next).cashCents).toBe(me(start).cashCents + 900);
    expect(me(next).crime.stolenCashCents).toBe(900);
    expect(me(next).pockets.wallets).toEqual([WALLETS[0]]);
  });

  it('all three actions do nothing outside a shift, during a shakedown, or with an unknown id', () => {
    const start = shiftWith([{ kind: 'cash', cents: 85 }], WALLETS);
    const actions: Action[] = [
      { type: 'SEARCH_SPOT', playerId, spot: 0 },
      { type: 'RETURN_WALLET', playerId, walletId: 'wallet_1_0' },
      { type: 'EMPTY_WALLET', playerId, walletId: 'wallet_1_0' },
    ];
    const shaken = withMe(start, { crime: { ...me(start).crime, shakedownActive: true } });
    const blocked: GameState[] = [
      { ...start, phase: 'pre_shift' },
      { ...start, phase: 'report' },
      { ...start, phase: 'fired' },
      shaken,
    ];
    for (const action of actions) {
      for (const state of blocked) expect(dispatch(state, action)).toBe(state);
      const stranger = { ...action, playerId: 'nobody' } as Action;
      expect(dispatch(start, stranger)).toBe(start);
    }
    const unknown: Action[] = [
      { type: 'SEARCH_SPOT', playerId, spot: 23 },
      { type: 'RETURN_WALLET', playerId, walletId: 'wallet_9_9' },
      { type: 'EMPTY_WALLET', playerId, walletId: 'wallet_9_9' },
    ];
    for (const action of unknown) expect(dispatch(start, action)).toBe(start);
  });

  it('a shakedown takes wallets and emptied cash but leaves plushies and found cash', () => {
    const start = shiftWith([{ kind: 'cash', cents: 150 }], WALLETS);
    const stocked = withMe(start, {
      pockets: { wallets: WALLETS, plushies: 2, securityKeys: [], radios: 0, counterfeits: 0 },
      wardrobe: { ...me(start).wardrobe, wantedOutfitsThisShift: [me(start).wardrobe.equipped] },
    });
    const emptied = dispatch(search(stocked, 0), { type: 'EMPTY_WALLET', playerId, walletId: 'wallet_1_1' });
    const next = dispatch(emptied, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    expect(me(next).pockets).toEqual({ wallets: [], plushies: 2, securityKeys: [], radios: 0, counterfeits: 0 });
    expect(me(next).cashCents).toBe(me(start).cashCents + 150);
  });

  it('pockets persist through NEXT_SHIFT and reset on START_RUN', () => {
    const pockets = { wallets: WALLETS, plushies: 1, securityKeys: [], radios: 0, counterfeits: 0 };
    const report = withMe({ ...shiftWith([]), phase: 'report' }, { pockets });
    const next = dispatch(report, { type: 'NEXT_SHIFT' }, seeded(3));
    expect(me(next).pockets).toEqual(pockets);
    expect(next.scavenge.spots).toHaveLength(ACTIVE_SPOTS_PER_SHIFT);
    const ids = next.scavenge.spots.flatMap((s) => (s.find.kind === 'wallet' ? [s.find.walletId] : []));
    expect(ids).toContain('wallet_2_0');
    expect(me(dispatch(next, { type: 'START_RUN' }, seeded(4))).pockets).toEqual(createPockets());
    expect(createPockets()).toEqual({ wallets: [], plushies: 0, securityKeys: [], radios: 0, counterfeits: 0 });
  });
});

describe('seeded runs', () => {
  const job = (n: number, type: string, target: number) =>
    ({ id: `job_${n}`, type, target, status: 'open', progress: 0 });

  function pinned(state: GameState) {
    const { cabinets } = state;
    return {
      jobs: state.jobs,
      slots: state.machineSlotAssignment.join(' '),
      records: state.cabinetRecords,
      coinBoxCents: cabinets.coinBoxCents,
      hopperTickets: cabinets.hopperTickets,
      hopperPulledTickets: cabinets.hopperPulledTickets,
      boostRunsLeft: cabinets.boostRunsLeft,
      broken: cabinets.broken.flatMap((b, slot) => (b ? [slot] : [])),
      nextBreakdownAtSeconds: cabinets.nextBreakdownAtSeconds,
      dailyChallenge: state.dailyChallenge,
    };
  }

  const untouched = {
    coinBoxCents: Array(TOTAL_ARCADE_CABINET_SLOTS).fill(200),
    hopperTickets: Array(TOTAL_ARCADE_CABINET_SLOTS).fill(120),
    hopperPulledTickets: Array(TOTAL_ARCADE_CABINET_SLOTS).fill(0),
    boostRunsLeft: Array(TOTAL_ARCADE_CABINET_SLOTS).fill(0),
  };

  // Values recorded at 00c6d1d, before scavenging existed. `jobs` and `broken` were
  // re-recorded in V3C2 when the coin box job left the generator. V4A Task 6 re-recorded
  // `slots` and every roll after it for the 48-slot shuffle, which draws 4 more values.
  // V4B Task 2 re-recorded `jobs` and `broken` for the nine-type job pool (same draws).
  // V4C Task 5 re-recorded `slots` and `dailyChallenge` for 24 games (same draws); records follow the slots.
  // V7 Task 12 re-recorded `jobs.list` alone, for the twelve-type job pool (same draws).
  // V9 Task 2 re-recorded `slots` and the two cabinet targets for 50 slots (same draws).
  it('leaves the existing seeded rolls unchanged', () => {
    const first = createInitialState(seeded(1234));
    expect(pinned(first)).toEqual({
      ...untouched,
      records: createCabinetRecords(first.machineSlotAssignment),
      jobs: {
        list: [job(0, 'clean_spill', 8), job(1, 'take_trash', 3), job(2, 'clean_spill', 6), job(3, 'restock_stockroom', 0)],
        bonusAwarded: false,
        previousRepairSlots: [],
      },
      slots: 'dino_runner pong_blitz missile_command whack_a_mole space_shooter laser_dodge pinball_blitz neon_drift stack_attack neon_drift memory_matrix air_hockey brick_breaker pac_maze hoop_shot skee_roll crossy_lane snake snake hoop_shot pac_maze target_gallery dino_runner reaction_rush stack_attack whack_a_mole space_shooter snake rhythm_beat rhythm_beat pong_blitz skee_roll asteroids asteroids crossy_lane air_hockey flappy_neon reaction_rush whack_a_mole wire_runner pinball_blitz missile_command wire_runner centipede_zap memory_matrix brick_breaker laser_dodge centipede_zap target_gallery flappy_neon',
      broken: [],
      nextBreakdownAtSeconds: 554.4286411022767,
      dailyChallenge: { machineId: 'asteroids', targetScore: 90, awarded: false },
    });

    const second = dispatch({ ...first, phase: 'report' }, { type: 'NEXT_SHIFT' }, seeded(5678));
    expect(second.activeEvents).toEqual(['jackpot_night']);
    expect(pinned(second)).toEqual({
      ...untouched,
      records: createCabinetRecords(second.machineSlotAssignment),
      jobs: {
        list: [job(0, 'unclog_toilet', 1), job(1, 'load_ticket_rolls', 42), job(2, 'load_ticket_rolls', 9), job(3, 'refill_soap', 1)],
        bonusAwarded: false,
        previousRepairSlots: [],
      },
      slots: 'wire_runner skee_roll brick_breaker reaction_rush whack_a_mole space_shooter rhythm_beat memory_matrix neon_drift skee_roll centipede_zap brick_breaker neon_drift laser_dodge target_gallery stack_attack memory_matrix whack_a_mole snake pac_maze snake skee_roll missile_command dino_runner hoop_shot target_gallery crossy_lane missile_command pac_maze crossy_lane hoop_shot stack_attack pong_blitz air_hockey flappy_neon space_shooter reaction_rush pinball_blitz dino_runner flappy_neon pong_blitz asteroids air_hockey pinball_blitz wire_runner laser_dodge rhythm_beat asteroids centipede_zap crossy_lane',
      broken: [],
      nextBreakdownAtSeconds: 562.8836108185351,
      dailyChallenge: { machineId: 'space_shooter', targetScore: 90, awarded: false },
    });
  });
});
