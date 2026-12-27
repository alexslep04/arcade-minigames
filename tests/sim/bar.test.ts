import { describe, it, expect } from 'vitest';
import { buyBarDrink, createInitialBarBuffs } from '../../src/sim/bar';
import { createInitialState, dispatch } from '../../src/sim/engine';
import {
  LIQUID_LUCK_PLAYS,
  LOCAL_PLAYER_ID,
} from '../../src/sim/config';
import type { DrinkId, GameState } from '../../src/sim/types';
import { withCash } from './testHelpers';

function shiftState(overrides: Partial<GameState> = {}): GameState {
  const base = withCash(createInitialState(), 1000);
  return { ...base, phase: 'shift', ...overrides };
}

describe('Bar sim (100% Cash-only)', () => {
  it('createInitialBarBuffs initializes clean shift buffs', () => {
    expect(createInitialBarBuffs()).toEqual({
      espressoActive: false,
      liquidLuckPlaysRemaining: 0,
      doubleShotActive: false,
      coldBrewActive: false,
      loungeLizardEndsAtSeconds: null,
      highRollerBetsLeft: 0,
      highRollerBonusCents: { roulette: 0, dice: 0, slots: 0 },
      boughtDrinksThisShift: [],
      vending: null,
    });
  });

  it('buys Corporate Espresso for $2.00 cash once per shift, sets espressoActive, and never touches tickets', () => {
    const start = shiftState({ tickets: 100 });
    const after = buyBarDrink(start, LOCAL_PLAYER_ID, 'espresso');

    expect(after.players[LOCAL_PLAYER_ID].cashCents).toBe(800);
    expect(after.players[LOCAL_PLAYER_ID].shiftStats.cashSpentCents).toBe(200);
    expect(after.players[LOCAL_PLAYER_ID].barBuffs.espressoActive).toBe(true);
    expect(after.players[LOCAL_PLAYER_ID].barBuffs.boughtDrinksThisShift).toContain(
      'espresso',
    );
    expect(after.tickets).toBe(100);

    // Second Espresso in the same shift is rejected (limitPerShift = 1)
    expect(buyBarDrink(after, LOCAL_PLAYER_ID, 'espresso')).toBe(after);
  });

  it('buys Liquid Luck Beer for $3.00 cash once per shift and sets liquidLuckPlaysRemaining = 3', () => {
    const start = shiftState({ tickets: 50 });
    const after = buyBarDrink(start, LOCAL_PLAYER_ID, 'liquid_luck');

    expect(after.players[LOCAL_PLAYER_ID].cashCents).toBe(700);
    expect(after.players[LOCAL_PLAYER_ID].shiftStats.cashSpentCents).toBe(300);
    expect(
      after.players[LOCAL_PLAYER_ID].barBuffs.liquidLuckPlaysRemaining,
    ).toBe(LIQUID_LUCK_PLAYS);
    expect(after.players[LOCAL_PLAYER_ID].barBuffs.boughtDrinksThisShift).toContain(
      'liquid_luck',
    );
    expect(after.tickets).toBe(50);

    // Second Liquid Luck in the same shift is rejected
    expect(buyBarDrink(after, LOCAL_PLAYER_ID, 'liquid_luck')).toBe(after);
  });

  it.each<[DrinkId, number, object]>([
    ['double_shot', 250, { doubleShotActive: true }],
    ['cold_brew', 150, { coldBrewActive: true }],
    ['lounge_lizard', 200, { loungeLizardEndsAtSeconds: 420 }],
    ['high_roller', 400, { highRollerBetsLeft: 5 }],
  ])('buys %s once per shift and sets only its own buff', (drinkId, costCents, buff) => {
    const action = { type: 'BAR_BUY_DRINK', playerId: LOCAL_PLAYER_ID, drinkId } as const;
    const start = shiftState({ timeRemainingSeconds: 600, tickets: 50 });
    const after = dispatch(start, action);
    const player = after.players[LOCAL_PLAYER_ID];

    expect(player.cashCents).toBe(1000 - costCents);
    expect(player.shiftStats.cashSpentCents).toBe(costCents);
    expect(player.barBuffs).toEqual({
      ...createInitialBarBuffs(),
      ...buff,
      boughtDrinksThisShift: [drinkId],
    });
    expect(after.tickets).toBe(50);
    expect(dispatch(after, action)).toBe(after);
  });

  it('a drink leaves the vending soda running', () => {
    const vending = { soda: 'fizz_rush', endsAtSeconds: 500 } as const;
    const start = shiftState();
    start.players[LOCAL_PLAYER_ID] = {
      ...start.players[LOCAL_PLAYER_ID],
      barBuffs: { ...createInitialBarBuffs(), vending },
    };
    const after = buyBarDrink(start, LOCAL_PLAYER_ID, 'espresso');
    expect(after.players[LOCAL_PLAYER_ID].barBuffs.espressoActive).toBe(true);
    expect(after.players[LOCAL_PLAYER_ID].barBuffs.vending).toEqual(vending);
  });

  it('allows unlimited House Tap Water for $0 with zero stat buffs', () => {
    let state = shiftState({ tickets: 75 });
    state = buyBarDrink(state, LOCAL_PLAYER_ID, 'tap_water');
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);
    expect(state.players[LOCAL_PLAYER_ID].barBuffs.espressoActive).toBe(false);
    expect(state.players[LOCAL_PLAYER_ID].barBuffs.liquidLuckPlaysRemaining).toBe(0);
    expect(state.tickets).toBe(75);

    // Can order again without limit
    const second = buyBarDrink(state, LOCAL_PLAYER_ID, 'tap_water');
    expect(second.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);
  });

  it('rejects drink purchase when insufficient cash, outside shift, or during an active session', () => {
    const preShift = withCash(createInitialState(), 1000);
    expect(buyBarDrink(preShift, LOCAL_PLAYER_ID, 'espresso')).toBe(preShift);

    const lowCash = shiftState();
    lowCash.players[LOCAL_PLAYER_ID] = {
      ...lowCash.players[LOCAL_PLAYER_ID],
      cashCents: 150,
    };
    expect(buyBarDrink(lowCash, LOCAL_PLAYER_ID, 'espresso')).toBe(lowCash);
    expect(buyBarDrink(lowCash, LOCAL_PLAYER_ID, 'liquid_luck')).toBe(lowCash);

    const inArcade = dispatch(shiftState(), {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
    });
    expect(buyBarDrink(inArcade, LOCAL_PLAYER_ID, 'espresso')).toBe(inArcade);
  });

  it('wires BAR_BUY_DRINK through engine dispatch', () => {
    let state = shiftState();
    state = dispatch(state, {
      type: 'BAR_BUY_DRINK',
      playerId: LOCAL_PLAYER_ID,
      drinkId: 'liquid_luck',
    });
    expect(state.players[LOCAL_PLAYER_ID].cashCents).toBe(700);
    expect(
      state.players[LOCAL_PLAYER_ID].barBuffs.liquidLuckPlaysRemaining,
    ).toBe(3);
  });
});
