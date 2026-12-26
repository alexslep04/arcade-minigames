import { describe, expect, it } from 'vitest';
import {
  activeSoda,
  buffEffects,
  cashBeforeReveal,
  casinoSettlement,
  loungeLizardSecondsLeft,
  luckyLimePending,
  NEUTRAL_BUFFS,
  sodaSecondsLeft,
  type BuffEffects,
} from '../../src/sim/buffs';
import { GLINT_RANGE_METERS, LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { Action, BarBuffState, Card, GameState, Rank, SodaId } from '../../src/sim/types';

const playerId = LOCAL_PLAYER_ID;

function withVending(vending: BarBuffState['vending'], overrides: Partial<GameState> = {}): GameState {
  const base = createInitialState(() => 0.5);
  const player = base.players[playerId];
  return {
    ...base,
    phase: 'shift',
    timeRemainingSeconds: 600,
    players: { [playerId]: { ...player, barBuffs: { ...player.barBuffs, vending } } },
    ...overrides,
  };
}

describe('soda buffs', () => {
  it('buffEffects maps each soda to its effect and is neutral outside a shift', () => {
    const changes: Record<SodaId, Partial<BuffEffects>> = {
      fizz_rush: { sprintSpeedMultiplier: 1.2 },
      steady_cola: { pickpocketMarkerScale: 0.85 },
      glow_grape: { glintRangeMeters: 10 },
      quick_ginger: { holdRate: 1.25 },
      endless_energy: { staminaDrainFree: true },
      lucky_lime: {},
    };
    for (const soda of Object.keys(changes) as SodaId[]) {
      const vending = { soda, endsAtSeconds: 540 };
      expect(buffEffects(withVending(vending), playerId), soda)
        .toEqual({ ...NEUTRAL_BUFFS, ...changes[soda] });
      expect(buffEffects(withVending(vending, { phase: 'report' }), playerId), soda).toEqual(NEUTRAL_BUFFS);
      // Run out: the effect stops exactly at the end time.
      expect(buffEffects(withVending(vending, { timeRemainingSeconds: 540 }), playerId), soda)
        .toEqual(NEUTRAL_BUFFS);
    }
  });

  it('is neutral with no soda or no such player', () => {
    expect(NEUTRAL_BUFFS).toEqual({
      sprintSpeedMultiplier: 1,
      staminaDrainFree: false,
      staminaRegenMultiplier: 1,
      pickpocketMarkerScale: 1,
      glintRangeMeters: GLINT_RANGE_METERS,
      holdRate: 1,
      loungeLizard: false,
    });
    expect(buffEffects(withVending(null), playerId)).toEqual(NEUTRAL_BUFFS);
    expect(buffEffects(withVending(null), 'nobody' as typeof playerId)).toEqual(NEUTRAL_BUFFS);
  });

  it('Lucky Lime stays active with no countdown until it is used', () => {
    const lime = withVending({ soda: 'lucky_lime', endsAtSeconds: 540 }).players[playerId];
    expect(activeSoda(lime, 100)).toBe('lucky_lime');
    expect(sodaSecondsLeft(lime, 600)).toBeNull();
    expect(luckyLimePending(lime)).toBe(true);

    const cola = withVending({ soda: 'steady_cola', endsAtSeconds: 540 }).players[playerId];
    expect(luckyLimePending(cola)).toBe(false);
    const none = withVending(null).players[playerId];
    expect(luckyLimePending(none)).toBe(false);
    expect(activeSoda(none, 600)).toBeNull();
    expect(sodaSecondsLeft(none, 600)).toBeNull();
  });
});

/** A shift at 600 s with $100.00 and the given drink buffs. */
function withDrinks(buffs: Partial<BarBuffState>, overrides: Partial<GameState> = {}): GameState {
  const base = withVending(null, overrides);
  const player = base.players[playerId];
  return {
    ...base,
    players: {
      [playerId]: { ...player, cashCents: 10_000, barBuffs: { ...player.barBuffs, ...buffs } },
    },
  };
}

describe('bar drink buffs', () => {
  it('Double Shot doubles stamina recovery for the rest of the shift', () => {
    const state = withDrinks({ doubleShotActive: true });
    expect(buffEffects(state, playerId)).toEqual({ ...NEUTRAL_BUFFS, staminaRegenMultiplier: 2 });
    const next = dispatch({ ...state, phase: 'report' }, { type: 'NEXT_SHIFT' }, () => 0.5);
    expect(next.shift).toBe(state.shift + 1);
    expect(buffEffects({ ...next, phase: 'shift' }, playerId).staminaRegenMultiplier).toBe(1);
  });

  it('Cold Brew makes holds 15% faster and stacks with Quick Ginger', () => {
    const vending = { soda: 'quick_ginger', endsAtSeconds: 540 } as const;
    expect(buffEffects(withDrinks({ coldBrewActive: true }), playerId).holdRate).toBeCloseTo(1.15);
    expect(buffEffects(withDrinks({ coldBrewActive: true, vending }), playerId).holdRate)
      .toBeCloseTo(1.4375);
  });

  it('Lounge Lizard lasts 3 minutes of shift time', () => {
    const bought = dispatch(withDrinks({}), {
      type: 'BAR_BUY_DRINK',
      playerId,
      drinkId: 'lounge_lizard',
    });
    const at = (elapsed: number): [boolean, number | null] => {
      const state = { ...bought, timeRemainingSeconds: 600 - elapsed };
      return [
        buffEffects(state, playerId).loungeLizard,
        loungeLizardSecondsLeft(state.players[playerId], state.timeRemainingSeconds),
      ];
    };
    expect(at(0)).toEqual([true, 180]);
    expect(at(179.9)).toEqual([true, 1]);
    expect(at(180)).toEqual([false, null]);
    expect(at(180.1)).toEqual([false, null]);
    expect(loungeLizardSecondsLeft(withDrinks({}).players[playerId], 600)).toBeNull();
  });
});

const cards = (...ranks: Rank[]): Card[] => ranks.map((rank) => ({ suit: 'spades', rank }));
/** The given cards on top, and enough low cards under them that nothing reshuffles. */
const shoeOf = (...ranks: Rank[]): Card[] => [
  ...cards(...ranks),
  ...Array.from({ length: 200 }, (): Card => ({ suit: 'clubs', rank: '2' })),
];

type Play = [action: Action, rng?: () => number];

interface StagedBet {
  shoe?: { game: 'blackjack' | 'baccarat' | 'casinoWar'; cards: Card[] };
  /** Actions before the one that settles; none of them may use a High Roller bet. */
  setup?: Play[];
  settle: Play | ((state: GameState) => Action);
  stake: number;
  payout: number;
}

function play(state: GameState, [action, rng]: Play): GameState {
  const next = dispatch(state, action, rng);
  expect(next, `${action.type} was refused`).not.toBe(state);
  return next;
}

function sequence(...values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length];
}

function runBet(bet: StagedBet, highRollerBetsLeft: number) {
  let state = withDrinks({ highRollerBetsLeft });
  const player = state.players[playerId];
  if (bet.shoe) {
    const { game, cards: shoe } = bet.shoe;
    state = { ...state, players: { [playerId]: { ...player, [game]: { ...player[game], shoe } } } };
  }
  for (const step of bet.setup ?? []) {
    state = play(state, step);
    expect(state.players[playerId].barBuffs.highRollerBetsLeft).toBe(highRollerBetsLeft);
  }
  const settle: Play = typeof bet.settle === 'function' ? [bet.settle(state)] : bet.settle;
  const after = play(state, settle);
  return {
    player: after.players[playerId],
    settlement: casinoSettlement(state.players[playerId], after.players[playerId], settle[0]),
  };
}

const START_CASH = 10_000;
const reveal = (panelIndex: 0 | 1 | 2): Play => [{ type: 'SCRATCH_REVEAL', playerId, panelIndex }];
const slots = (amountCents: number, ...rolls: number[]): Play => [
  { type: 'SLOTS_SPIN', playerId, amountCents },
  sequence(...rolls),
];
const bjBet: Play = [{ type: 'BJ_PLACE_BET', playerId, amountCents: 100 }];

const WINNING_BETS: Record<string, StagedBet> = {
  blackjack: {
    shoe: { game: 'blackjack', cards: shoeOf('10', '10', '10', '7') },
    setup: [bjBet],
    settle: [{ type: 'BJ_STAND', playerId }],
    stake: 100,
    payout: 200,
  },
  'blackjack natural': {
    shoe: { game: 'blackjack', cards: shoeOf('A', '10', 'K', '7') },
    settle: bjBet,
    stake: 100,
    payout: 250,
  },
  'blackjack double down': {
    shoe: { game: 'blackjack', cards: shoeOf('6', '10', '5', '7', '10') },
    setup: [bjBet],
    settle: [{ type: 'BJ_DOUBLE_DOWN', playerId }],
    stake: 200,
    payout: 400,
  },
  roulette: {
    setup: [[{ type: 'ROULETTE_PLACE_BET', playerId, betType: 'red', amountCents: 100 }]],
    settle: [{ type: 'ROULETTE_SPIN', playerId }, () => 1.5 / 37],
    stake: 100,
    payout: 200,
  },
  slots: { settle: slots(100, 0.5), stake: 100, payout: 300 },
  baccarat: {
    shoe: { game: 'baccarat', cards: shoeOf('2', '9', '2', 'K') },
    settle: [{ type: 'BACCARAT_BET', playerId, target: 'banker', betCents: 500 }],
    stake: 500,
    payout: 950,
  },
  dice: {
    settle: [{ type: 'DICE_ROLL', playerId, target: 'over_7', betCents: 100 }, () => 0.99],
    stake: 100,
    payout: 200,
  },
  'dice felt': {
    // A hedge: the losing chip is part of the stake.
    setup: [
      [{ type: 'DICE_PLACE_BET', playerId, target: 'over_7', amountCents: 300 }],
      [{ type: 'DICE_PLACE_BET', playerId, target: 'exact_7', amountCents: 100 }],
    ],
    settle: [{ type: 'DICE_ROLL_BETS', playerId }, () => 0.99],
    stake: 400,
    payout: 600,
  },
  'money wheel': {
    settle: [{ type: 'MONEY_WHEEL_SPIN', playerId, tier: 2, betCents: 100 }, () => 1.5 / 24],
    stake: 100,
    payout: 300,
  },
  'casino war': {
    shoe: { game: 'casinoWar', cards: shoeOf('K', '2') },
    settle: [{ type: 'CASINO_WAR_BET', playerId, betCents: 100 }],
    stake: 100,
    payout: 200,
  },
  'casino war, gone to war': {
    shoe: { game: 'casinoWar', cards: shoeOf('K', 'K', 'A', '2') },
    setup: [[{ type: 'CASINO_WAR_BET', playerId, betCents: 100 }]],
    settle: [{ type: 'CASINO_WAR_GO_TO_WAR', playerId }],
    stake: 200,
    payout: 300,
  },
  plinko: {
    settle: [{ type: 'PLINKO_DROP', playerId, column: 2, betCents: 100 }, () => 0],
    stake: 100,
    payout: 1000,
  },
  monte: {
    setup: [[{ type: 'MONTE_START', playerId, betCents: 100 }, () => 0.5]],
    settle: (state) => ({
      type: 'MONTE_PICK',
      playerId,
      cupIndex: state.players[playerId].threeCardMonte.winningCup!,
    }),
    stake: 100,
    payout: 250,
  },
  'scratch-off': {
    setup: [
      [{ type: 'SCRATCH_BUY', playerId, tierId: 'employee_appreciation' }, () => 0.85],
      reveal(0),
      reveal(1),
    ],
    settle: reveal(2),
    stake: 100,
    payout: 200,
  },
};

const LOSING_BETS: Record<string, StagedBet> = {
  'a blackjack bust': {
    shoe: { game: 'blackjack', cards: shoeOf('10', '10', '10', '7', '10') },
    setup: [bjBet],
    settle: [{ type: 'BJ_HIT', playerId }],
    stake: 100,
    payout: 0,
  },
  'a casino war surrender': {
    shoe: { game: 'casinoWar', cards: shoeOf('K', 'K') },
    setup: [[{ type: 'CASINO_WAR_BET', playerId, betCents: 100 }]],
    settle: [{ type: 'CASINO_WAR_SURRENDER', playerId }],
    stake: 100,
    payout: 50,
  },
  'a slots loss': { settle: slots(100, 0, 0.5, 0.7), stake: 100, payout: 0 },
  'a slots push': { settle: slots(100, 0, 0, 0.5), stake: 100, payout: 100 },
};

describe('High Roller', () => {
  it.each(Object.entries(WINNING_BETS))(
    '%s: the recorded payout is the full return, stake included',
    (_name, bet) => {
      const { player, settlement } = runBet(bet, 0);
      expect(settlement).toEqual({ stakeCents: bet.stake, payoutCents: bet.payout });
      expect(player.cashCents).toBe(START_CASH - bet.stake + bet.payout);
      expect(player.shiftStats.casinoNetCents).toBe(bet.payout - bet.stake);
      expect(player.barBuffs.highRollerBetsLeft).toBe(0);
    },
  );

  it.each(Object.entries(WINNING_BETS))(
    '%s: a settled winning bet gets the High Roller bonus',
    (_name, bet) => {
      const { player } = runBet(bet, 5);
      const profit = bet.payout - bet.stake;
      expect(player.cashCents).toBe(START_CASH + profit + profit / 10);
      expect(player.shiftStats.casinoNetCents).toBe(profit + profit / 10);
      expect(player.barBuffs.highRollerBetsLeft).toBe(4);
      expect(player.crime.stolenCashCents).toBe(0);
    },
  );

  it.each(Object.entries(LOSING_BETS))('%s counts but pays no bonus', (_name, bet) => {
    const { player, settlement } = runBet(bet, 5);
    expect(settlement).toEqual({ stakeCents: bet.stake, payoutCents: bet.payout });
    expect(player.cashCents).toBe(START_CASH - bet.stake + bet.payout);
    expect(player.shiftStats.casinoNetCents).toBe(bet.payout - bet.stake);
    expect(player.barBuffs.highRollerBetsLeft).toBe(4);
  });

  it('pays 10% of the profit on a win, for the next five bets', () => {
    let state = dispatch(withDrinks({}), {
      type: 'BAR_BUY_DRINK',
      playerId,
      drinkId: 'high_roller',
    });
    const spin = (...rolls: number[]): [cash: number, net: number, betsLeft: number] => {
      const before = state.players[playerId];
      state = play(state, slots(100, ...rolls));
      const after = state.players[playerId];
      return [
        after.cashCents - before.cashCents,
        after.shiftStats.casinoNetCents - before.shiftStats.casinoNetCents,
        after.barBuffs.highRollerBetsLeft,
      ];
    };
    expect(spin(0.5)).toEqual([220, 220, 4]);
    expect(spin(0, 0.5, 0.7)).toEqual([-100, -100, 3]);
    expect(spin(0, 0, 0.5)).toEqual([0, 0, 2]);
    expect(spin(0.5)).toEqual([220, 220, 1]);
    expect(spin(0.5)).toEqual([220, 220, 0]);
    expect(spin(0.5)).toEqual([200, 200, 0]);
  });

  it('records the bonus of the last bet at each table that hides its result', () => {
    let state = withDrinks({ highRollerBetsLeft: 3 });
    const bonuses = () => state.players[playerId].barBuffs.highRollerBonusCents;
    state = play(state, slots(100, 0.5));
    expect(bonuses()).toEqual({ roulette: 0, dice: 0, slots: 20 });
    // Another table's bet leaves it alone; the table's own next bet replaces it.
    state = play(state, [{ type: 'DICE_ROLL', playerId, target: 'over_7', betCents: 100 }, () => 0.99]);
    const { payoutCents } = state.players[playerId].highLowDice;
    expect(payoutCents).toBeGreaterThan(100);
    expect(bonuses()).toEqual({ roulette: 0, dice: Math.floor((payoutCents - 100) / 10), slots: 20 });
    state = play(state, slots(100, 0, 0.5, 0.7));
    expect(bonuses().slots).toBe(0);
  });

  it('clears the recorded bonus once the bonus bets run out', () => {
    let state = play(withDrinks({ highRollerBetsLeft: 1 }), slots(100, 0.5));
    expect(state.players[playerId].barBuffs.highRollerBonusCents.slots).toBe(20);
    state = play(state, slots(100, 0.5));
    expect(state.players[playerId].barBuffs).toMatchObject({
      highRollerBetsLeft: 0, highRollerBonusCents: { slots: 0 },
    });
  });

  it('cashBeforeReveal hides the payout and the bonus of every table still animating', () => {
    let state = play(withDrinks({ highRollerBetsLeft: 5 }), slots(100, 0.5));
    expect(state.players[playerId].cashCents).toBe(START_CASH + 220);
    expect(cashBeforeReveal(state.players[playerId], ['slots'])).toBe(START_CASH - 100);
    expect(cashBeforeReveal(state.players[playerId], [])).toBe(START_CASH + 220);

    // The wheel is still spinning when the dice roll: neither win shows.
    state = play(state, [{ type: 'ROULETTE_PLACE_BET', playerId, betType: 'red', amountCents: 200 }]);
    const staked = state.players[playerId].cashCents;
    state = play(state, [{ type: 'ROULETTE_SPIN', playerId }, () => 1 / 37]);
    expect(state.players[playerId].cashCents).toBe(staked + 420);
    expect(cashBeforeReveal(state.players[playerId], ['roulette'])).toBe(staked);
    state = play(state, [{ type: 'DICE_PLACE_BET', playerId, target: 'over_7', amountCents: 100 }]);
    state = play(state, [{ type: 'DICE_ROLL_BETS', playerId }, () => 0.99]);
    const player = state.players[playerId];
    expect(player.barBuffs.highRollerBonusCents.dice).toBeGreaterThan(0);
    expect(cashBeforeReveal(player, ['roulette', 'dice'])).toBe(staked - 100);
  });

  it('a bet that does not settle, a refused action or a reset takes no High Roller bet', () => {
    const base = withDrinks({ highRollerBetsLeft: 5 });
    const player = base.players[playerId];
    const staged: GameState = {
      ...base,
      players: {
        [playerId]: { ...player, blackjack: { ...player.blackjack, shoe: shoeOf('10', '10', '5', '7') } },
      },
    };
    const kept = (state: GameState, ...plays: Play[]): GameState => {
      const after = plays.reduce((s, [action, rng]) => dispatch(s, action, rng), state);
      expect(after.players[playerId].barBuffs.highRollerBetsLeft).toBe(5);
      return after;
    };
    // The hand goes on, then the player walks away from it.
    kept(staged, bjBet, [{ type: 'BJ_HIT', playerId }], [{ type: 'BJ_CANCEL_ACTIVE_HAND', playerId }]);
    kept(
      base,
      [{ type: 'ROULETTE_PLACE_BET', playerId, betType: 'red', amountCents: 100 }],
      [{ type: 'ROULETTE_CLEAR_BETS', playerId }],
      [{ type: 'ROULETTE_SPIN', playerId }],
    );

    // A refused play on a table that still shows its last result, then the reset.
    const settled = play(base, [
      { type: 'DICE_ROLL', playerId, target: 'over_7', betCents: 100 },
      () => 0.99,
    ]);
    const refused = dispatch(settled, {
      type: 'DICE_ROLL',
      playerId,
      target: 'over_7',
      betCents: 1_000_000,
    });
    expect(refused).toBe(settled);
    const resets = [
      'BACCARAT_RESET',
      'DICE_RESET',
      'MONEY_WHEEL_RESET',
      'CASINO_WAR_RESET',
      'PLINKO_RESET',
      'MONTE_RESET',
      'SCRATCH_RESET',
    ] as const;
    const reset = resets.reduce((s, type) => dispatch(s, { type, playerId }), settled);
    expect(reset.players[playerId].barBuffs.highRollerBetsLeft).toBe(4);
  });
});
