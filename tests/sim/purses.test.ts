import { describe, expect, it } from 'vitest';
import { CUSTOMER_NPC_COUNT, LOCAL_PLAYER_ID } from '../../src/sim/config';
import {
  createPurses, liftPocket, POCKET_BOUNDS, pocketToLift, purseEmpty, purseFor, type PocketArea,
} from '../../src/sim/crime';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { CustomerPurse, GameState } from '../../src/sim/types';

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

const purse = (cash: number, tickets: number, coin: 'cash' | 'tickets' = 'cash'): CustomerPurse =>
  ({ cash, tickets, cashLeft: cash, ticketsLeft: tickets, coin });

/** A running shift whose first customers carry the given purses. */
function shift(...purses: CustomerPurse[]): GameState {
  const base = createInitialState(() => 0.5);
  return { ...base, phase: 'shift', tickets: 1000, purses: [...purses, ...base.purses.slice(purses.length)] };
}

const lift = (state: GameState, percent = 50, area: PocketArea = 'casino', npcId = 'customer_0', witnessed?: boolean) =>
  dispatch(state, { type: 'PICKPOCKET_RESOLVE', playerId, npcId, area, percent, witnessed });

const cash = (state: GameState) => state.players[playerId].cashCents;

describe('createPurses', () => {
  it('rolls one purse per customer inside POCKET_BOUNDS', () => {
    expect(CUSTOMER_NPC_COUNT).toBe(30);
    expect(POCKET_BOUNDS).toEqual({ cash: [200, 800], tickets: [80, 300] });
    const coins = new Set<string>();
    for (let seed = 1; seed <= 100; seed++) {
      let draws = 0;
      const rng = seeded(seed);
      const purses = createPurses(() => (++draws, rng()));
      expect(draws).toBe(3 * CUSTOMER_NPC_COUNT);
      expect(purses).toHaveLength(CUSTOMER_NPC_COUNT);
      for (const p of purses) {
        for (const kind of ['cash', 'tickets'] as const) {
          const [min, max] = POCKET_BOUNDS[kind];
          expect(Number.isInteger(p[kind])).toBe(true);
          expect(p[kind]).toBeGreaterThanOrEqual(min);
          expect(p[kind]).toBeLessThanOrEqual(max);
        }
        expect(p.cashLeft).toBe(p.cash);
        expect(p.ticketsLeft).toBe(p.tickets);
        coins.add(p.coin);
      }
    }
    expect([...coins].sort()).toEqual(['cash', 'tickets']);
  });

  it('draws cash, then tickets, then the coin flip, customer by customer', () => {
    const script = [0, 0.999999, 0.4, 0.999999, 0, 0.6];
    const purses = createPurses(() => script.shift() ?? 0.5);
    expect(purses.slice(0, 2)).toEqual([
      { cash: 200, tickets: 300, cashLeft: 200, ticketsLeft: 300, coin: 'cash' },
      { cash: 800, tickets: 80, cashLeft: 800, ticketsLeft: 80, coin: 'tickets' },
    ]);
  });

  function expectPursesDrawnLast(build: (rng: () => number) => GameState) {
    const values: number[] = [];
    const source = seeded(9);
    const state = build(() => (values.push(source()), values[values.length - 1]));
    const tail = values.slice(-3 * CUSTOMER_NPC_COUNT);
    expect(state.purses).toEqual(createPurses(() => tail.shift()!));
  }

  it('is drawn after every other roll', () => {
    expectPursesDrawnLast((rng) => createInitialState(rng));
    const report = { ...createInitialState(seeded(1)), phase: 'report' as const };
    expectPursesDrawnLast((rng) => dispatch(report, { type: 'NEXT_SHIFT' }, rng));
    expectPursesDrawnLast((rng) => dispatch(report, { type: 'START_RUN' }, rng));
  });
});

describe('purseFor', () => {
  it('maps customer_i to purse i and nothing else', () => {
    const state = createInitialState(seeded(3));
    expect(purseFor(state, 'customer_0')).toBe(state.purses[0]);
    expect(purseFor(state, 'customer_29')).toBe(state.purses[29]);
    for (const id of ['customer_30', 'customer_01', 'customer_-1', 'customer_', 'guard_0', '', 'customer_1.5']) {
      expect(purseFor(state, id)).toBeNull();
    }
  });
});

describe('liftPocket', () => {
  it('the area rule picks the pocket, and the coin is fixed per customer', () => {
    for (const coin of ['cash', 'tickets'] as const) {
      const p = purse(400, 100, coin);
      expect(liftPocket(p, 'arcade')).toBe('tickets');
      expect(liftPocket(p, 'casino')).toBe('cash');
      expect(liftPocket(p, 'bar')).toBe(coin);
      expect(liftPocket(p, 'restroom')).toBe(coin);
    }
    // The coin is part of the purse: repeat lifts away from the floors keep hitting the same pocket.
    let state = shift(purse(800, 300, 'tickets'));
    for (let i = 0; i < 3; i++) state = lift(state, 25, 'bar');
    expect(state.purses[0]).toEqual({ cash: 800, tickets: 300, cashLeft: 800, ticketsLeft: 75, coin: 'tickets' });
  });

  it('an empty pocket falls back to the other; both empty refuses', () => {
    const noCash = { ...purse(400, 100), cashLeft: 0 };
    expect(liftPocket(noCash, 'casino')).toBe('tickets');
    const noTickets = { ...purse(400, 100), ticketsLeft: 0 };
    expect(liftPocket(noTickets, 'arcade')).toBe('cash');
    const empty = { ...purse(400, 100), cashLeft: 0, ticketsLeft: 0 };
    expect(purseEmpty(empty)).toBe(true);
    expect(purseEmpty(noCash)).toBe(false);
    expect(purseEmpty(noTickets)).toBe(false);
    for (const area of ['arcade', 'casino', 'bar', 'restroom'] as const) expect(liftPocket(empty, area)).toBeNull();

    // Through dispatch: the casino lift drains the cash, then takes tickets, then is refused.
    let state = shift(purse(400, 100));
    state = lift(lift(state));
    expect(state.purses[0]).toMatchObject({ cashLeft: 0, ticketsLeft: 100 });
    const tickets = state.tickets;
    state = lift(lift(state));
    expect(state.tickets).toBe(tickets + 100);
    expect(purseEmpty(state.purses[0])).toBe(true);
    expect(lift(state)).toBe(state);
    expect(lift(state, 0)).toBe(state);
    expect(lift(state, 25, 'arcade', 'customer_0', true)).toBe(state);
  });

  it('pocketToLift shows what is left in the pocket the lift would take from', () => {
    const p = { ...purse(400, 100, 'tickets'), cashLeft: 150 };
    expect(pocketToLift(p, 'casino')).toEqual({ kind: 'cash', amount: 150 });
    expect(pocketToLift(p, 'bar')).toEqual({ kind: 'tickets', amount: 100 });
    expect(pocketToLift({ ...p, ticketsLeft: 0 }, 'arcade')).toEqual({ kind: 'cash', amount: 150 });
    expect(pocketToLift({ ...p, cashLeft: 0, ticketsLeft: 0 }, 'arcade')).toBeNull();
  });
});

describe('repeat pickpocketing', () => {
  it('the same customer can be lifted again and again', () => {
    let state = shift(purse(400, 300));
    const start = cash(state);
    for (let i = 1; i <= 2; i++) {
      state = lift(state);
      expect(cash(state)).toBe(start + 200 * i);
      expect(state.players[playerId].crime.stolenCashCents).toBe(200 * i);
    }
    for (let i = 1; i <= 2; i++) {
      state = lift(state, 50, 'arcade');
      expect(state.tickets).toBe(1000 + 150 * i);
      expect(state.players[playerId].crime.stolenTickets).toBe(150 * i);
    }
    expect(purseEmpty(state.purses[0])).toBe(true);
    // Another customer's purse is untouched.
    expect(state.purses[1]).toEqual(shift().purses[1]);
  });

  it('each lift takes its percent of the starting amount, capped at what is left', () => {
    let state = shift(purse(450, 90));
    const start = cash(state);
    const taken: number[] = [];
    for (let i = 0; i < 5; i++) {
      const before = cash(state);
      state = lift(state, 25);
      taken.push(cash(state) - before);
    }
    // 25% of 450 is 112; the fifth lift finds only 2 left.
    expect(taken).toEqual([112, 112, 112, 112, 2]);
    expect(cash(state)).toBe(start + 450);
    expect(state.purses[0]).toMatchObject({ cash: 450, cashLeft: 0, ticketsLeft: 90 });
    state = lift(state, 50);
    expect(state.tickets).toBe(1000 + 45);
    state = lift(state, 50);
    state = lift(state, 25);
    expect(state.tickets).toBe(1000 + 90);
    expect(purseEmpty(state.purses[0])).toBe(true);
  });

  it('purses are re-rolled by NEXT_SHIFT and START_RUN', () => {
    let state = shift(purse(400, 100));
    state = lift(lift(lift(state)));
    const report = { ...state, phase: 'report' as const };
    const rng = seeded(42);
    const next = dispatch(report, { type: 'NEXT_SHIFT' }, rng);
    expect(next.purses).toHaveLength(CUSTOMER_NPC_COUNT);
    expect(next.purses).not.toEqual(report.purses);
    for (const p of next.purses) expect(p).toMatchObject({ cashLeft: p.cash, ticketsLeft: p.tickets });
    const run = dispatch(state, { type: 'START_RUN' }, seeded(7));
    expect(run.purses).toEqual(createInitialState(seeded(7)).purses);
  });

  it('witness, wanted and busted rules are unchanged', () => {
    const state = shift(purse(400, 100), purse(600, 200));
    const seen = lift(state, 25, 'casino', 'customer_1', true);
    expect(cash(seen)).toBe(cash(state) + 150);
    expect(seen.players[playerId].wardrobe.wantedOutfitsThisShift).toEqual(['default']);
    const clean = lift(state, 25);
    expect(clean.players[playerId].wardrobe.wantedOutfitsThisShift).toEqual([]);

    // A miss pays nothing, burns the outfit and leaves the purse, so the customer can be tried again.
    const missed = lift(state, 0);
    expect(cash(missed)).toBe(cash(state));
    expect(missed.purses[0]).toEqual(state.purses[0]);
    expect(missed.players[playerId].wardrobe.wantedOutfitsThisShift).toEqual(['default']);
    expect(cash(lift(missed))).toBe(cash(state) + 200);

    for (const percent of [10, 100, -25, 49.9, NaN]) expect(lift(state, percent)).toBe(state);
    for (const npcId of ['customer_30', 'guard_0', '']) expect(lift(state, 50, 'casino', npcId)).toBe(state);
    expect(lift(state, 50, 'lobby' as PocketArea)).toBe(state);
    expect(lift({ ...state, phase: 'pre_shift' })).toEqual({ ...state, phase: 'pre_shift' });
    const activeMachine = { machineId: 'snake' as const, paidCents: 0, wasFree: true, isDoubleTrouble: false };
    const busy = { ...state, players: { [playerId]: { ...state.players[playerId], activeMachine } } };
    expect(lift(busy)).toBe(busy);
  });

  it('a shakedown still takes stolen loot', () => {
    let state = shift(purse(400, 100));
    const startCash = cash(state);
    state = lift(state, 50, 'casino', 'customer_0', true);
    state = lift(state, 50, 'arcade');
    expect(cash(state)).toBe(startCash + 200);
    expect(state.tickets).toBe(1050);
    const caught = dispatch(state, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    expect(cash(caught)).toBe(startCash);
    expect(caught.tickets).toBe(1000);
    expect(caught.players[playerId].crime).toMatchObject({ stolenCashCents: 0, stolenTickets: 0 });
    // What was lifted stays lifted: the purse does not refill.
    expect(caught.purses[0]).toEqual(state.purses[0]);
  });
});
