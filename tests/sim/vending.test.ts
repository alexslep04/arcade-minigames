import { describe, expect, it } from 'vitest';
import {
  LOCAL_PLAYER_ID,
  SODA_BUFF_SECONDS,
  VENDING_MACHINE_COUNT,
  VENDING_PRICE_CENTS,
} from '../../src/sim/config';
import { activeSoda, sodaSecondsLeft } from '../../src/sim/buffs';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState, PlayerState, Rng, SodaId } from '../../src/sim/types';
import { isVendingSoldOut, rollSoda, SODA_IDS, soldOutMachines } from '../../src/sim/vending';

const playerId = LOCAL_PLAYER_ID;
const me = (state: GameState) => state.players[playerId];

/** A shift with 600 s left, $10.00 and no jobs, so every machine is stocked. */
function shift(player: Partial<PlayerState> = {}): GameState {
  const base = createInitialState(() => 0.5);
  return {
    ...base,
    phase: 'shift',
    timeRemainingSeconds: 600,
    jobs: { ...base.jobs, list: [] },
    players: { [playerId]: { ...me(base), cashCents: 1000, ...player } },
  };
}

function withSoldOut(state: GameState, machine: number, status: 'open' | 'done' = 'open'): GameState {
  return {
    ...state,
    jobs: {
      ...state.jobs,
      list: [{ id: 'job_0', type: 'restock_vending', target: machine, status, progress: 0 }],
    },
  };
}

const buy = (state: GameState, rng: Rng = () => 0, machine = 0) =>
  dispatch(state, { type: 'VEND_BUY', playerId, machine }, rng);
const rollFor = (soda: SodaId): Rng => () => (SODA_IDS.indexOf(soda) + 0.5) / SODA_IDS.length;
const tick = (state: GameState, deltaSeconds: number) =>
  dispatch(state, { type: 'TICK_TIMER', deltaSeconds }, () => 0.5);

describe('Deluxe sales', () => {
  const choose = (state: GameState, soda: SodaId) =>
    dispatch(state, { type: 'VEND_BUY', playerId, machine: 'deluxe', soda }, () => { throw Error('random draw'); });

  it('sells the selected effect for exactly $1, replacing any active soda without drawing a random one', () => {
    for (const soda of SODA_IDS) {
      const before = buy(shift({ cashCents: 150 }));
      const after = choose(before, soda);
      expect(me(after).cashCents).toBe(0);
      expect(me(after).shiftStats.cashSpentCents).toBe(150);
      expect(me(after).barBuffs.vending).toEqual({ soda, endsAtSeconds: 540 });
      expect(activeSoda(me(after), 541)).toBe(soda);
      expect(activeSoda(me(after), 539)).toBe(soda === 'lucky_lime' ? soda : null);
    }
  });

  it('refuses bad selections, short funds, closed shifts and power cuts', () => {
    const base = shift();
    expect(choose(base, 'bogus' as SodaId)).toBe(base);
    for (const state of [shift({ cashCents: 99 }), createInitialState(), { ...base, power: { ...base.power, outage: true } }]) {
      expect(choose(state, 'fizz_rush')).toBe(state);
    }
  });
});

describe('Fizz-O-Matic sales', () => {
  it('a sale costs 50¢ and draws exactly one value', () => {
    let calls = 0;
    const start = shift();
    const after = buy(start, () => {
      calls++;
      return 0;
    });
    expect(calls).toBe(1);
    expect(VENDING_PRICE_CENTS).toBe(50);
    expect(me(after).cashCents).toBe(950);
    expect(me(after).shiftStats.cashSpentCents).toBe(me(start).shiftStats.cashSpentCents + 50);
    expect(me(after).barBuffs.vending).toEqual({
      soda: 'fizz_rush',
      endsAtSeconds: 600 - SODA_BUFF_SECONDS,
    });
    expect(after.tickets).toBe(start.tickets);
  });

  it('rolls each soda with equal odds, in table order', () => {
    expect(SODA_IDS).toEqual([
      'fizz_rush', 'steady_cola', 'glow_grape', 'quick_ginger', 'endless_energy', 'lucky_lime',
    ]);
    SODA_IDS.forEach((soda, k) => expect(rollSoda(() => (k + 0.5) / 6)).toBe(soda));
    expect(rollSoda(() => 0)).toBe('fizz_rush');
    expect(rollSoda(() => 0.999999)).toBe('lucky_lime');
    expect(rollSoda(() => 1)).toBe('lucky_lime');
  });

  it('refuses a SOLD OUT machine, short cash, a machine play, a shakedown, a bad index and the pre-shift', () => {
    const refuses = (state: GameState, machine = 0) => {
      const noRoll = () => {
        throw new Error('a refused sale must not roll');
      };
      expect(buy(state, noRoll, machine)).toBe(state);
    };
    refuses(withSoldOut(shift(), 2), 2);
    refuses(shift({ cashCents: 49 }));
    refuses(dispatch(shift(), { type: 'PAY_MACHINE_ENTRY', playerId, machineId: 'snake' }));
    const wanted = dispatch(shift(), { type: 'MARK_OUTFIT_WANTED', playerId });
    const caught = dispatch(wanted, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    expect(me(caught).crime.shakedownActive).toBe(true);
    refuses(caught);
    for (const machine of [-1, VENDING_MACHINE_COUNT, 1.5, NaN]) refuses(shift(), machine);
    refuses({ ...shift(), phase: 'pre_shift' });
    refuses({ ...shift(), phase: 'report' });

    // The exact price and the last machine are fine.
    expect(me(buy(shift({ cashCents: 50 }), () => 0, VENDING_MACHINE_COUNT - 1)).cashCents).toBe(0);
  });

  it('only an open restock job makes its machine SOLD OUT', () => {
    const open = withSoldOut(shift(), 2);
    expect(soldOutMachines(open)).toEqual([false, false, true, false, false, false]);
    expect(isVendingSoldOut(open, 2)).toBe(true);
    expect(isVendingSoldOut(open, 1)).toBe(false);
    expect(me(buy(open, () => 0, 1)).cashCents).toBe(950);
    expect(isVendingSoldOut(withSoldOut(shift(), 2, 'done'), 2)).toBe(false);
  });

  it('a soda lasts 60 s of shift time', () => {
    let state = buy(shift());
    expect(sodaSecondsLeft(me(state), state.timeRemainingSeconds)).toBe(60);
    state = tick(state, 59.9);
    expect(activeSoda(me(state), state.timeRemainingSeconds)).toBe('fizz_rush');
    expect(sodaSecondsLeft(me(state), state.timeRemainingSeconds)).toBe(1);
    state = tick(state, 0.2);
    expect(activeSoda(me(state), state.timeRemainingSeconds)).toBeNull();
    expect(sodaSecondsLeft(me(state), state.timeRemainingSeconds)).toBeNull();
  });

  it('a new soda replaces the old one, Lucky Lime included', () => {
    let state = buy(shift(), rollFor('lucky_lime'));
    state = buy(tick(state, 10), rollFor('glow_grape'));
    expect(me(state).barBuffs.vending).toEqual({ soda: 'glow_grape', endsAtSeconds: 530 });
    state = buy(state, rollFor('lucky_lime'));
    expect(me(state).barBuffs.vending?.soda).toBe('lucky_lime');
  });

  it('buffs end with the shift', () => {
    const state = buy(shift(), rollFor('lucky_lime'));
    const next = dispatch({ ...state, phase: 'report' }, { type: 'NEXT_SHIFT' }, () => 0.5);
    expect(next.phase).toBe('pre_shift');
    expect(me(next).barBuffs.vending).toBeNull();
    expect(me(dispatch(state, { type: 'START_RUN' }, () => 0.5)).barBuffs.vending).toBeNull();
  });
});
