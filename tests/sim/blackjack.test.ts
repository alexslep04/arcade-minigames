import { describe, expect, it } from 'vitest';
import {
  cancelActiveBlackjackHand,
  createShoe,
  doubleDownBlackjack,
  evaluateHand,
  getAllInBetCents,
  hitBlackjack,
  placeBlackjackBet,
  standBlackjack,
} from '../../src/sim/blackjack';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { Card, GameState, Rank, Suit } from '../../src/sim/types';
import { withCash } from './testHelpers';

function card(rank: Rank, suit: Suit = 'spades'): Card {
  return { suit, rank };
}

function createShiftState(overrides?: {
  cashCents?: number;
  tickets?: number;
  shoe?: Card[];
}): GameState {
  let state = withCash(createInitialState(), 1000);
  state = dispatch(state, { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
  const player = state.players[LOCAL_PLAYER_ID];
  // Pad rigged shoe to >= 100 cards so dealing 2+ hands never drops below RESHUFFLE_CARD_COUNT (78)
  const baseShoe = overrides?.shoe
    ? [
        ...overrides.shoe,
        ...Array.from({ length: Math.max(0, 100 - overrides.shoe.length) }, () =>
          card('2', 'clubs'),
        ),
      ]
    : player.blackjack.shoe;

  return {
    ...state,
    tickets: overrides?.tickets ?? state.tickets,
    players: {
      ...state.players,
      [LOCAL_PLAYER_ID]: {
        ...player,
        cashCents: overrides?.cashCents ?? player.cashCents,
        blackjack: {
          ...player.blackjack,
          shoe: baseShoe,
        },
      },
    },
  };
}

describe('createShoe & auto-reshuffle', () => {
  it('returns 312 cards by default (6 decks of 52)', () => {
    const shoe = createShoe();
    expect(shoe).toHaveLength(312);

    const acesOfSpades = shoe.filter(
      (c) => c.suit === 'spades' && c.rank === 'A',
    );
    expect(acesOfSpades).toHaveLength(6);
  });

  it('auto-reshuffles to a fresh 6-deck shoe when fewer than 78 cards remain before dealing', () => {
    let state = createShiftState();
    const shortShoe = Array.from({ length: 77 }, () => card('5', 'hearts'));
    state = {
      ...state,
      players: {
        ...state.players,
        [LOCAL_PLAYER_ID]: {
          ...state.players[LOCAL_PLAYER_ID],
          blackjack: {
            ...state.players[LOCAL_PLAYER_ID].blackjack,
            shoe: shortShoe,
          },
        },
      },
    };

    const next = placeBlackjackBet(state, LOCAL_PLAYER_ID, 100, () => 0.5);
    // 312 fresh cards minus 4 dealt cards = 308
    expect(next.players[LOCAL_PLAYER_ID].blackjack.shoe).toHaveLength(308);
  });

  it('does not reshuffle when 78 cards remain before dealing', () => {
    let state = createShiftState();
    const exactShoe = Array.from({ length: 78 }, () => card('5', 'hearts'));
    state = {
      ...state,
      players: {
        ...state.players,
        [LOCAL_PLAYER_ID]: {
          ...state.players[LOCAL_PLAYER_ID],
          blackjack: {
            ...state.players[LOCAL_PLAYER_ID].blackjack,
            shoe: exactShoe,
          },
        },
      },
    };

    const next = placeBlackjackBet(state, LOCAL_PLAYER_ID, 100, () => 0.5);
    expect(next.players[LOCAL_PLAYER_ID].blackjack.shoe).toHaveLength(74);
  });
});

describe('evaluateHand', () => {
  it('evaluates A+K as natural blackjack (21, soft, isBlackjack)', () => {
    expect(evaluateHand([card('A'), card('K')])).toEqual({
      total: 21,
      soft: true,
      isBust: false,
      isBlackjack: true,
    });
  });

  it('evaluates A+A+9 as soft 21 without blackjack', () => {
    expect(evaluateHand([card('A'), card('A', 'hearts'), card('9')])).toEqual({
      total: 21,
      soft: true,
      isBust: false,
      isBlackjack: false,
    });
  });

  it('evaluates A+A+A+9 as hard 12 (not soft, not bust)', () => {
    expect(
      evaluateHand([
        card('A'),
        card('A', 'hearts'),
        card('A', 'diamonds'),
        card('9'),
      ]),
    ).toEqual({
      total: 12,
      soft: false,
      isBust: false,
      isBlackjack: false,
    });
  });

  it('evaluates 10+7+5 as bust 22', () => {
    expect(evaluateHand([card('10'), card('7'), card('5')])).toEqual({
      total: 22,
      soft: false,
      isBust: true,
      isBlackjack: false,
    });
  });
});

describe('getAllInBetCents', () => {
  it('floors cash to nearest 50 cents and returns 0 when below minimum bet', () => {
    expect(getAllInBetCents(575)).toBe(550);
    expect(getAllInBetCents(50)).toBe(0);
    expect(getAllInBetCents(99)).toBe(0);
    expect(getAllInBetCents(100)).toBe(100);
  });
});

describe('Natural Blackjack payouts and resolution', () => {
  it('pays 3:2 on $1.00 bet (returns 250, +150 profit)', () => {
    // Deal order: player, dealer, player, dealer
    const state = createShiftState({
      cashCents: 1000,
      tickets: 120,
      shoe: [card('A'), card('9'), card('K'), card('7')],
    });

    const next = dispatch(state, {
      type: 'BJ_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      amountCents: 100,
    });
    const player = next.players[LOCAL_PLAYER_ID];

    expect(player.blackjack.phase).toBe('resolved');
    expect(player.blackjack.outcome).toBe('blackjack');
    expect(player.blackjack.payoutCents).toBe(250);
    expect(player.cashCents).toBe(1150);
    expect(player.shiftStats.blackjackHandsPlayed).toBe(1);
    expect(player.shiftStats.blackjackNetCents).toBe(150);
    expect(player.shiftStats.casinoNetCents).toBe(150);
    expect(player.shiftStats.cashSpentCents).toBe(100);
    expect(next.totalCashGambledCents).toBe(100);
    expect(next.tickets).toBe(120);
  });

  it('rounds 3:2 natural blackjack profit to nearest 50 cents on $1.50 bet (returns 400, +250 profit)', () => {
    const state = createShiftState({
      cashCents: 1000,
      shoe: [card('A'), card('8'), card('Q'), card('9')],
    });

    const next = dispatch(state, {
      type: 'BJ_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      amountCents: 150,
    });
    const player = next.players[LOCAL_PLAYER_ID];

    expect(player.blackjack.outcome).toBe('blackjack');
    expect(player.blackjack.payoutCents).toBe(400);
    expect(player.cashCents).toBe(1250);
    expect(player.shiftStats.blackjackNetCents).toBe(250);
  });

  it('pushes when both player and dealer have natural blackjack', () => {
    const state = createShiftState({
      cashCents: 1000,
      shoe: [card('A'), card('A', 'hearts'), card('K'), card('Q')],
    });

    const next = dispatch(state, {
      type: 'BJ_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      amountCents: 200,
    });
    const player = next.players[LOCAL_PLAYER_ID];

    expect(player.blackjack.phase).toBe('resolved');
    expect(player.blackjack.outcome).toBe('push');
    expect(player.blackjack.payoutCents).toBe(200);
    expect(player.cashCents).toBe(1000);
    expect(player.shiftStats.blackjackHandsPlayed).toBe(1);
    expect(player.shiftStats.blackjackNetCents).toBe(0);
  });

  it('loses immediately when dealer has natural blackjack and player does not', () => {
    const state = createShiftState({
      cashCents: 1000,
      shoe: [card('10'), card('A'), card('9'), card('J')],
    });

    const next = dispatch(state, {
      type: 'BJ_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      amountCents: 200,
    });
    const player = next.players[LOCAL_PLAYER_ID];

    expect(player.blackjack.phase).toBe('resolved');
    expect(player.blackjack.outcome).toBe('lose');
    expect(player.blackjack.payoutCents).toBe(0);
    expect(player.cashCents).toBe(800);
    expect(player.shiftStats.blackjackHandsPlayed).toBe(1);
    expect(player.shiftStats.blackjackNetCents).toBe(-200);
  });
});

describe('Hit and Stand gameplay', () => {
  it('dealer stands on all 17s including soft 17 (A+6)', () => {
    // Player gets 10+8=18, Dealer gets A+6=soft 17, next card in shoe is 3 (must NOT be drawn)
    const state = createShiftState({
      cashCents: 1000,
      tickets: 50,
      shoe: [card('10'), card('A'), card('8'), card('6'), card('3')],
    });

    let next = dispatch(state, {
      type: 'BJ_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      amountCents: 200,
    });
    expect(next.players[LOCAL_PLAYER_ID].blackjack.phase).toBe('player_turn');

    next = dispatch(next, { type: 'BJ_STAND', playerId: LOCAL_PLAYER_ID });
    const player = next.players[LOCAL_PLAYER_ID];

    expect(player.blackjack.phase).toBe('resolved');
    expect(player.blackjack.dealerHand).toHaveLength(2);
    expect(player.blackjack.outcome).toBe('win');
    expect(player.blackjack.payoutCents).toBe(400);
    expect(player.cashCents).toBe(1200);
    expect(player.shiftStats.blackjackHandsPlayed).toBe(1);
    expect(player.shiftStats.blackjackNetCents).toBe(200);
    expect(next.tickets).toBe(50);
  });

  it('resolves as loss immediately when player hits and busts', () => {
    // Player: 10+6=16, Dealer: 7+9=16, Hit card: 8 -> 24 bust
    const state = createShiftState({
      cashCents: 1000,
      shoe: [card('10'), card('7'), card('6'), card('9'), card('8')],
    });

    let next = dispatch(state, {
      type: 'BJ_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      amountCents: 150,
    });
    next = dispatch(next, { type: 'BJ_HIT', playerId: LOCAL_PLAYER_ID });
    const player = next.players[LOCAL_PLAYER_ID];

    expect(player.blackjack.phase).toBe('resolved');
    expect(player.blackjack.outcome).toBe('lose');
    expect(player.blackjack.payoutCents).toBe(0);
    expect(player.cashCents).toBe(850);
    expect(player.shiftStats.blackjackHandsPlayed).toBe(1);
    expect(player.shiftStats.blackjackNetCents).toBe(-150);
  });

  it('handles dealer drawing to bust and push via standBlackjack', () => {
    // Dealer bust: Player 10+8=18, Dealer 10+6=16, Dealer draws 10 -> 26 bust
    const bustState = createShiftState({
      cashCents: 1000,
      shoe: [card('10'), card('10', 'hearts'), card('8'), card('6'), card('K')],
    });
    let next = placeBlackjackBet(bustState, LOCAL_PLAYER_ID, 150);
    next = standBlackjack(next, LOCAL_PLAYER_ID);
    expect(next.players[LOCAL_PLAYER_ID].blackjack.outcome).toBe('win');
    expect(next.players[LOCAL_PLAYER_ID].cashCents).toBe(1150);
    expect(next.players[LOCAL_PLAYER_ID].shiftStats.blackjackNetCents).toBe(150);

    // Push: Player 10+9=19, Dealer 10+9=19
    const pushState = createShiftState({
      cashCents: 1000,
      shoe: [card('10'), card('10', 'hearts'), card('9'), card('9', 'hearts')],
    });
    let pushNext = placeBlackjackBet(pushState, LOCAL_PLAYER_ID, 200);
    pushNext = standBlackjack(pushNext, LOCAL_PLAYER_ID);
    expect(pushNext.players[LOCAL_PLAYER_ID].blackjack.outcome).toBe('push');
    expect(pushNext.players[LOCAL_PLAYER_ID].blackjack.payoutCents).toBe(200);
    expect(pushNext.players[LOCAL_PLAYER_ID].cashCents).toBe(1000);
    expect(pushNext.players[LOCAL_PLAYER_ID].shiftStats.blackjackNetCents).toBe(0);
  });
});

describe('Double Down', () => {
  it('doubles bet, draws 1 card, and auto-resolves dealer turn', () => {
    // Player: 5+6=11, Dealer: 9+6=15, Double card: 10 -> 21, Dealer draw: 5 -> 20
    const state = createShiftState({
      cashCents: 1000,
      shoe: [
        card('5'),
        card('9'),
        card('6'),
        card('6', 'hearts'),
        card('10'),
        card('5', 'hearts'),
      ],
    });

    let next = dispatch(state, {
      type: 'BJ_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      amountCents: 200,
    });
    next = dispatch(next, {
      type: 'BJ_DOUBLE_DOWN',
      playerId: LOCAL_PLAYER_ID,
    });
    const player = next.players[LOCAL_PLAYER_ID];

    expect(player.blackjack.phase).toBe('resolved');
    expect(player.blackjack.betCents).toBe(400);
    expect(player.blackjack.playerHand).toHaveLength(3);
    expect(player.blackjack.dealerHand).toHaveLength(3);
    expect(player.blackjack.outcome).toBe('win');
    expect(player.blackjack.payoutCents).toBe(800);
    expect(player.cashCents).toBe(1400);
    expect(player.shiftStats.blackjackHandsPlayed).toBe(1);
    expect(player.shiftStats.blackjackNetCents).toBe(400);
    expect(player.shiftStats.cashSpentCents).toBe(400);
    expect(next.totalCashGambledCents).toBe(400);
  });

  it('rejects double down when playerHand has more than 2 cards', () => {
    const state = createShiftState({
      cashCents: 1000,
      shoe: [card('5'), card('9'), card('4'), card('8'), card('2'), card('10')],
    });

    let next = dispatch(state, {
      type: 'BJ_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      amountCents: 200,
    });
    next = hitBlackjack(next, LOCAL_PLAYER_ID);
    const afterDouble = doubleDownBlackjack(next, LOCAL_PLAYER_ID);

    expect(afterDouble).toBe(next);
  });

  it('rejects double down when player has insufficient cash', () => {
    const state = createShiftState({
      cashCents: 300,
      shoe: [card('5'), card('9'), card('6'), card('8'), card('10')],
    });

    const next = dispatch(state, {
      type: 'BJ_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      amountCents: 200,
    });
    // Remaining cash is 100 < 200 bet
    const afterDouble = dispatch(next, {
      type: 'BJ_DOUBLE_DOWN',
      playerId: LOCAL_PLAYER_ID,
    });

    expect(afterDouble).toBe(next);
  });
});

describe('Cancel active hand & TICK_TIMER expiry refund', () => {
  it('BJ_CANCEL_ACTIVE_HAND refunds wager and resets hand to betting', () => {
    const state = createShiftState({
      cashCents: 1000,
      shoe: [card('8'), card('9'), card('4'), card('7')],
    });

    let next = dispatch(state, {
      type: 'BJ_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      amountCents: 300,
    });
    expect(next.players[LOCAL_PLAYER_ID].cashCents).toBe(700);

    next = dispatch(next, {
      type: 'BJ_CANCEL_ACTIVE_HAND',
      playerId: LOCAL_PLAYER_ID,
    });
    const player = next.players[LOCAL_PLAYER_ID];

    expect(player.cashCents).toBe(1000);
    expect(player.blackjack.phase).toBe('betting');
    expect(player.blackjack.betCents).toBe(0);
    expect(player.blackjack.playerHand).toEqual([]);
    expect(player.blackjack.dealerHand).toEqual([]);
    expect(player.blackjack.outcome).toBeNull();
    expect(player.blackjack.payoutCents).toBe(0);
    // Calling cancel again when not in player_turn is a no-op
    expect(cancelActiveBlackjackHand(next, LOCAL_PLAYER_ID)).toBe(next);
  });

  it('TICK_TIMER hitting 0 mid-hand refunds active wager before evaluating shift quota', () => {
    // Quota met (500 tickets) with 1000 cash -> bet 400 (cash drops to 600) -> timer hits 0
    // Refund restores cash to 1000 before 50% carryover -> carried cash should be 500 (not 300)
    const state = createShiftState({
      cashCents: 1000,
      tickets: 500,
      shoe: [card('8'), card('9'), card('4'), card('7')],
    });

    const midHand = dispatch(state, {
      type: 'BJ_PLACE_BET',
      playerId: LOCAL_PLAYER_ID,
      amountCents: 400,
    });
    expect(midHand.players[LOCAL_PLAYER_ID].blackjack.phase).toBe('player_turn');
    expect(midHand.players[LOCAL_PLAYER_ID].cashCents).toBe(600);

    const expired = dispatch(midHand, {
      type: 'TICK_TIMER',
      deltaSeconds: midHand.timeRemainingSeconds,
    });

    expect(expired.phase).toBe('report');
    expect(expired.players[LOCAL_PLAYER_ID].cashCents).toBe(500);
    expect(expired.lastReport?.cashCarriedOverCents).toBe(500);
    expect(expired.players[LOCAL_PLAYER_ID].blackjack.phase).toBe('betting');
    expect(expired.players[LOCAL_PLAYER_ID].blackjack.betCents).toBe(0);
  });
});

describe('Guards and invalid actions', () => {
  it('rejects bets outside shift, below min, non-50 increments, or exceeding cash', () => {
    const preShift = withCash(createInitialState(), 1000);
    expect(
      placeBlackjackBet(preShift, LOCAL_PLAYER_ID, 100),
    ).toBe(preShift);

    const shiftState = createShiftState({ cashCents: 300 });
    expect(placeBlackjackBet(shiftState, LOCAL_PLAYER_ID, 50)).toBe(shiftState);
    expect(placeBlackjackBet(shiftState, LOCAL_PLAYER_ID, 125)).toBe(shiftState);
    expect(placeBlackjackBet(shiftState, LOCAL_PLAYER_ID, 350)).toBe(shiftState);
  });

  it('rejects blackjack actions while player has an active arcade machine', () => {
    const state = createShiftState({ cashCents: 1000 });
    const playingArcade = dispatch(state, {
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId: 'snake',
    });

    expect(
      dispatch(playingArcade, {
        type: 'BJ_PLACE_BET',
        playerId: LOCAL_PLAYER_ID,
        amountCents: 100,
      }),
    ).toBe(playingArcade);
  });

  it('allows placing a new bet immediately from resolved phase', () => {
    const state = createShiftState({
      cashCents: 1000,
      shoe: [
        card('A'),
        card('9'),
        card('K'),
        card('7'),
        card('5'),
        card('8'),
        card('6'),
        card('9'),
      ],
    });

    const first = dispatch(
      state,
      {
        type: 'BJ_PLACE_BET',
        playerId: LOCAL_PLAYER_ID,
        amountCents: 100,
      },
      () => 0.5,
    );
    expect(first.players[LOCAL_PLAYER_ID].blackjack.phase).toBe('resolved');

    const second = dispatch(
      first,
      {
        type: 'BJ_PLACE_BET',
        playerId: LOCAL_PLAYER_ID,
        amountCents: 200,
      },
      () => 0.5,
    );
    expect(second.players[LOCAL_PLAYER_ID].blackjack.phase).toBe('player_turn');
    expect(second.players[LOCAL_PLAYER_ID].blackjack.betCents).toBe(200);
  });
});
