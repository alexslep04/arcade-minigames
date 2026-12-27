import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID, UPGRADES } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { createLocker } from '../../src/sim/locker';
import {
  counterfeitRisk, extraTickets, lockerQuotaHint, ownedCashCents, ownedCounterfeits, ownedTickets, savingsReminder,
  spendCash, spendCounterfeits, spendTickets,
} from '../../src/sim/savings';
import type { GameState, PlayerState } from '../../src/sim/types';

const playerId = LOCAL_PLAYER_ID;
const me = (s: GameState): PlayerState => s.players[playerId];

interface Piles { cash?: number; tickets?: number; fakes?: number }

/** A first shift (quota 500) with these piles carried and stored. */
function holding(carried: Piles, stored: Piles = {}, phase: GameState['phase'] = 'shift'): GameState {
  const state = createInitialState(() => 0.5);
  const player = me(state);
  return {
    ...state,
    phase,
    tickets: carried.tickets ?? 0,
    players: {
      [playerId]: {
        ...player,
        cashCents: carried.cash ?? 0,
        pockets: { ...player.pockets, counterfeits: carried.fakes ?? 0 },
        locker: {
          ...player.locker,
          cashCents: stored.cash ?? 0, tickets: stored.tickets ?? 0, counterfeits: stored.fakes ?? 0,
        },
      },
    },
  };
}

const clockOut = (s: GameState) => dispatch(s, { type: 'CLOCK_OUT', playerId });
const nextShift = (s: GameState) => dispatch(s, { type: 'NEXT_SHIFT' }, () => 0.5);

describe('paying from what is owned', () => {
  it('counts what is carried and what is stored', () => {
    const s = holding({ cash: 300, tickets: 20, fakes: 5 }, { cash: 1000, tickets: 400, fakes: 50 });
    expect(ownedCashCents(me(s))).toBe(1300);
    expect(ownedTickets(s, playerId)).toBe(420);
    expect(ownedCounterfeits(me(s))).toBe(55);
  });

  it('spends what is carried first, then the locker', () => {
    const s = holding({ cash: 300, tickets: 20, fakes: 5 }, { cash: 1000, tickets: 400, fakes: 50 });
    expect(spendCash(me(s), 200)).toMatchObject({ cashCents: 100, locker: { cashCents: 1000 } });
    expect(spendCash(me(s), 450)).toMatchObject({ cashCents: 0, locker: { cashCents: 850, tickets: 400 } });
    const paid = spendTickets(s, playerId, 120)!;
    expect(paid.tickets).toBe(0);
    expect(me(paid).locker).toEqual({ ...me(s).locker, tickets: 300 });
    expect(spendCounterfeits(me(s), 55)).toMatchObject({ pockets: { counterfeits: 0 }, locker: { counterfeits: 0 } });
  });

  it('is null when both together fall short, or the amount is not a whole number from 0 up', () => {
    const s = holding({ cash: 300, tickets: 20, fakes: 5 }, { cash: 1000, tickets: 400, fakes: 50 });
    expect(spendCash(me(s), 1301)).toBeNull();
    expect(spendTickets(s, playerId, 421)).toBeNull();
    expect(spendTickets(s, 'nobody', 1)).toBeNull();
    expect(spendCounterfeits(me(s), 56)).toBeNull();
    for (const bad of [-1, 0.5, NaN, Infinity]) expect(spendCash(me(s), bad)).toBeNull();
    expect(spendCash(me(s), 0)).toEqual(me(s));
  });
});

describe('the risk of paying with counterfeits', () => {
  it('is safe to half, then climbs evenly to 75%', () => {
    expect([0, 500, 750, 1000].map((n) => counterfeitRisk(1000, n))).toEqual([0, 0, 0.375, 0.75]);
    expect(counterfeitRisk(1000, 501)).toBeGreaterThan(0);
  });
});

describe('the end of a shift', () => {
  it('halves only what is carried at shift end', () => {
    const ended = clockOut(holding(
      { tickets: 700, cash: 800, fakes: 301 }, { tickets: 900, cash: 2000, fakes: 400 },
    ));
    expect(ended.lastReport).toMatchObject({
      ticketsCarriedOver: 100, cashCarriedOverCents: 400, counterfeitsCarriedOver: 150,
      lockerCashCents: 2000, lockerTickets: 900, lockerCounterfeits: 400,
    });
    for (const next of [ended, nextShift(ended)]) {
      expect(next.tickets).toBe(100);
      expect(me(next)).toMatchObject({ cashCents: 400, pockets: { counterfeits: 150 } });
      expect(me(next).locker).toMatchObject({ cashCents: 2000, tickets: 900, counterfeits: 400 });
    }
  });

  it('locker tickets do not meet the quota until they are carried', () => {
    const short = holding({ tickets: 300 }, { tickets: 900 });
    expect(clockOut(short).phase).toBe('fired');
    expect(dispatch(short, { type: 'TICK_TIMER', deltaSeconds: 100000 }).phase).toBe('fired');
    const carried = dispatch(short, { type: 'LOCKER_TAKE', playerId, item: { kind: 'tickets', count: 200 } });
    const ended = clockOut(carried);
    expect(ended.phase).toBe('report');
    expect(ended.tickets).toBe(0);
    expect(me(ended).locker.tickets).toBe(700);
  });

  it('saved tickets pay a quota three shifts later', () => {
    let s = holding({ tickets: 5500 });
    s = dispatch(s, { type: 'LOCKER_STORE', playerId, item: { kind: 'tickets', count: extraTickets(s) } });
    expect(s.tickets).toBe(500);
    for (let i = 0; i < 3; i++) {
      s = nextShift(clockOut(s));
      s = dispatch(s, { type: 'START_SHIFT', playerId });
      expect(me(s).locker.tickets).toBe(5000);
      // The shifts between are earned; the last is paid with the savings alone.
      if (i < 2) s = { ...s, tickets: s.quota };
    }
    expect([s.shift, s.tickets]).toEqual([4, 0]);
    s = dispatch(s, { type: 'LOCKER_TAKE', playerId, item: { kind: 'tickets', count: s.quota } });
    const ended = clockOut(s);
    expect(ended.phase).toBe('report');
    expect(me(ended).locker.tickets).toBe(5000 - s.quota);
  });

  it('a run that ends, and a new run, leave the locker empty', () => {
    const rich = holding({ cash: 100, tickets: 10, fakes: 10 }, { cash: 2000, tickets: 900, fakes: 400 });
    const fired = dispatch(rich, { type: 'TICK_TIMER', deltaSeconds: 100000 });
    expect(fired.phase).toBe('fired');
    expect(me(fired).locker).toEqual(createLocker());
    expect(fired.lastReport).toMatchObject({
      lockerCashCents: 0, lockerTickets: 0, lockerCounterfeits: 0, counterfeitsCarriedOver: 0,
    });
    for (const s of [rich, fired]) {
      const fresh = dispatch(s, { type: 'START_RUN' }, () => 0.5);
      expect(me(fresh).locker).toEqual(createLocker());
      expect([fresh.tickets, me(fresh).cashCents, me(fresh).pockets.counterfeits]).toEqual([0, 0, 0]);
    }
  });
});

describe('what the end of the shift would cut', () => {
  it('extra tickets are the carried ones above quota', () => {
    expect(extraTickets(holding({ tickets: 700 }, { tickets: 900 }))).toBe(200);
    expect(extraTickets(holding({ tickets: 500 }))).toBe(0);
    expect(extraTickets(holding({ tickets: 100 }))).toBe(0);
  });

  it('says how many more tickets the locker has for the quota, only when they reach it', () => {
    const hint = (carried: number, stored: number) =>
      lockerQuotaHint(holding({ tickets: carried }, { tickets: stored }), playerId);
    expect(hint(300, 950)).toBe('200 more are in your locker. Carry them to make quota.');
    expect(hint(300, 200)).toBe('200 more are in your locker. Carry them to make quota.');
    expect(hint(499, 1)).toBe('1 more is in your locker. Carry it to make quota.');
    expect(hint(300, 199)).toBeNull();
    expect(hint(500, 950)).toBeNull();
    expect(lockerQuotaHint(holding({}), 'nobody')).toBeNull();
  });

  it('names carried cash, extra tickets and counterfeits, and only those', () => {
    const all = savingsReminder(holding({ cash: 850, tickets: 1700, fakes: 301 }), playerId);
    expect(all).toContain(`$8.50, ${(1200).toLocaleString()} extra tickets and 301 counterfeit tickets`);
    expect(all).toContain("Your locker keeps it safe from the shift's cut.");
    expect(savingsReminder(holding({ cash: 100, tickets: 500 }), playerId)).toContain('$1.00');
    expect(savingsReminder(holding({ tickets: 501 }), playerId)).toContain('1 extra ticket.');
    expect(savingsReminder(holding({ tickets: 500 }, { cash: 100, tickets: 5, fakes: 5 }), playerId)).toBeNull();
    expect(savingsReminder(holding({ cash: 100 }), 'nobody')).toBeNull();
  });

  it('below quota, says the run ends and takes the locker with it, whatever is carried', () => {
    const warning = 'Below quota: if the shift ends now you lose everything, your locker included.';
    expect(savingsReminder(holding({}), playerId)).toBe(warning);
    expect(savingsReminder(holding({ cash: 850, tickets: 499, fakes: 20 }, { cash: 900 }), playerId)).toBe(warning);
    expect(savingsReminder(holding({ tickets: 300 }, { tickets: 950 }), playerId))
      .toBe(`${warning} 200 more are in your locker. Carry them to make quota.`);
  });

  it('leaves cash out once the Piggy Bank keeps all of it', () => {
    const base = holding({ cash: 800, tickets: 500 });
    const withPiggy = (piggy_bank: number) => ({ ...base, upgrades: { ...base.upgrades, piggy_bank } });
    expect(savingsReminder(withPiggy(1), playerId)).toContain('$8.00');
    expect(savingsReminder(withPiggy(UPGRADES.piggy_bank.maxLevel), playerId)).toBeNull();
  });
});
