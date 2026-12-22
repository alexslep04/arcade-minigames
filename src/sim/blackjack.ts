import {
  BLACKJACK_DECK_COUNT,
  BLACKJACK_RESHUFFLE_THRESHOLD,
  MIN_BLACKJACK_BET_CENTS,
} from './config';
import { floorToHalfDollar, roundToNearestHalfDollar } from './engine';
import type {
  BlackjackOutcome,
  Card,
  GameState,
  PlayerId,
  Rank,
  Suit,
} from './types';

const SUITS: readonly Suit[] = ['spades', 'hearts', 'diamonds', 'clubs'];
const RANKS: readonly Rank[] = [
  'A',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
];

const CARDS_PER_DECK = 52;
const RESHUFFLE_CARD_COUNT = Math.floor(
  BLACKJACK_DECK_COUNT * CARDS_PER_DECK * BLACKJACK_RESHUFFLE_THRESHOLD,
);

export interface HandEvaluation {
  total: number;
  soft: boolean;
  isBust: boolean;
  isBlackjack: boolean;
}

export function createShoe(
  decks: number = BLACKJACK_DECK_COUNT,
  rng: () => number = Math.random,
): Card[] {
  const deckCount = Math.max(1, Math.floor(decks));
  const cards: Card[] = [];

  for (let d = 0; d < deckCount; d++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        cards.push({ suit, rank });
      }
    }
  }

  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = cards[i];
    cards[i] = cards[j];
    cards[j] = tmp;
  }

  return cards;
}

export function getAllInBetCents(cashCents: number): number {
  const floored = floorToHalfDollar(cashCents);
  return floored < MIN_BLACKJACK_BET_CENTS ? 0 : floored;
}

function getCardBaseValue(rank: Rank): number {
  if (rank === 'A') {
    return 11;
  }
  if (rank === 'K' || rank === 'Q' || rank === 'J' || rank === '10') {
    return 10;
  }
  return Number(rank);
}

export function evaluateHand(cards: Card[]): HandEvaluation {
  let total = 0;
  let acesAsEleven = 0;

  for (const card of cards) {
    total += getCardBaseValue(card.rank);
    if (card.rank === 'A') {
      acesAsEleven += 1;
    }
  }

  while (total > 21 && acesAsEleven > 0) {
    total -= 10;
    acesAsEleven -= 1;
  }

  return {
    total,
    soft: acesAsEleven > 0,
    isBust: total > 21,
    isBlackjack: cards.length === 2 && total === 21,
  };
}

function drawCard(shoe: Card[], rng: () => number): { card: Card; shoe: Card[] } {
  const activeShoe =
    shoe.length > 0 ? shoe : createShoe(BLACKJACK_DECK_COUNT, rng);
  const [card, ...rest] = activeShoe;
  return { card, shoe: rest };
}

function resolveDealerTurn(
  initialShoe: Card[],
  playerHand: Card[],
  initialDealerHand: Card[],
  betCents: number,
  rng: () => number,
): {
  shoe: Card[];
  dealerHand: Card[];
  outcome: Exclude<BlackjackOutcome, null | 'blackjack'>;
  payoutCents: number;
  netDeltaCents: number;
} {
  let shoe = initialShoe;
  const dealerHand = [...initialDealerHand];

  // Dealer draws until total >= 17 (stands on ALL 17s, including soft 17).
  while (evaluateHand(dealerHand).total < 17) {
    const drawn = drawCard(shoe, rng);
    dealerHand.push(drawn.card);
    shoe = drawn.shoe;
  }

  const playerTotal = evaluateHand(playerHand).total;
  const dealerEval = evaluateHand(dealerHand);

  if (dealerEval.isBust || playerTotal > dealerEval.total) {
    return {
      shoe,
      dealerHand,
      outcome: 'win',
      payoutCents: betCents * 2,
      netDeltaCents: betCents,
    };
  }

  if (playerTotal === dealerEval.total) {
    return {
      shoe,
      dealerHand,
      outcome: 'push',
      payoutCents: betCents,
      netDeltaCents: 0,
    };
  }

  return {
    shoe,
    dealerHand,
    outcome: 'lose',
    payoutCents: 0,
    netDeltaCents: -betCents,
  };
}

export function placeBlackjackBet(
  state: GameState,
  playerId: PlayerId,
  amountCents: number,
  rng: () => number = Math.random,
): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (!player || player.activeMachine !== null) {
    return state;
  }
  if (player.blackjack.phase === 'player_turn') {
    return state;
  }
  if (
    !Number.isInteger(amountCents) ||
    amountCents < MIN_BLACKJACK_BET_CENTS ||
    amountCents % 50 !== 0 ||
    amountCents > player.cashCents
  ) {
    return state;
  }

  let shoe =
    player.blackjack.shoe.length < RESHUFFLE_CARD_COUNT
      ? createShoe(BLACKJACK_DECK_COUNT, rng)
      : [...player.blackjack.shoe];

  // Deal order: player, dealer, player, dealer
  const p1 = drawCard(shoe, rng);
  shoe = p1.shoe;
  const d1 = drawCard(shoe, rng);
  shoe = d1.shoe;
  const p2 = drawCard(shoe, rng);
  shoe = p2.shoe;
  const d2 = drawCard(shoe, rng);
  shoe = d2.shoe;

  const playerHand: Card[] = [p1.card, p2.card];
  const dealerHand: Card[] = [d1.card, d2.card];
  const cashAfterBet = player.cashCents - amountCents;

  const playerEval = evaluateHand(playerHand);
  const dealerEval = evaluateHand(dealerHand);

  const baseStats = {
    ...player.shiftStats,
    cashSpentCents: player.shiftStats.cashSpentCents + amountCents,
  };

  if (playerEval.isBlackjack || dealerEval.isBlackjack) {
    let outcome: BlackjackOutcome;
    let payoutCents: number;
    let netDeltaCents: number;

    if (playerEval.isBlackjack && dealerEval.isBlackjack) {
      outcome = 'push';
      payoutCents = amountCents;
      netDeltaCents = 0;
    } else if (playerEval.isBlackjack) {
      const profitCents = roundToNearestHalfDollar(amountCents * 1.5);
      outcome = 'blackjack';
      payoutCents = amountCents + profitCents;
      netDeltaCents = profitCents;
    } else {
      outcome = 'lose';
      payoutCents = 0;
      netDeltaCents = -amountCents;
    }

    return {
      ...state,
      totalCashGambledCents: state.totalCashGambledCents + amountCents,
      players: {
        ...state.players,
        [playerId]: {
          ...player,
          cashCents: cashAfterBet + payoutCents,
          blackjack: {
            phase: 'resolved',
            shoe,
            playerHand,
            dealerHand,
            betCents: amountCents,
            outcome,
            payoutCents,
          },
          shiftStats: {
            ...baseStats,
            blackjackHandsPlayed: baseStats.blackjackHandsPlayed + 1,
            blackjackNetCents: baseStats.blackjackNetCents + netDeltaCents,
            casinoNetCents: baseStats.casinoNetCents + netDeltaCents,
          },
        },
      },
    };
  }

  return {
    ...state,
    totalCashGambledCents: state.totalCashGambledCents + amountCents,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: cashAfterBet,
        blackjack: {
          phase: 'player_turn',
          shoe,
          playerHand,
          dealerHand,
          betCents: amountCents,
          outcome: null,
          payoutCents: 0,
        },
        shiftStats: baseStats,
      },
    },
  };
}

export function hitBlackjack(
  state: GameState,
  playerId: PlayerId,
  rng: () => number = Math.random,
): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (
    !player ||
    player.activeMachine !== null ||
    player.blackjack.phase !== 'player_turn'
  ) {
    return state;
  }

  const drawn = drawCard(player.blackjack.shoe, rng);
  const playerHand = [...player.blackjack.playerHand, drawn.card];
  const evaluation = evaluateHand(playerHand);

  if (evaluation.isBust) {
    return {
      ...state,
      players: {
        ...state.players,
        [playerId]: {
          ...player,
          blackjack: {
            ...player.blackjack,
            phase: 'resolved',
            shoe: drawn.shoe,
            playerHand,
            outcome: 'lose',
            payoutCents: 0,
          },
          shiftStats: {
            ...player.shiftStats,
            blackjackHandsPlayed: player.shiftStats.blackjackHandsPlayed + 1,
            blackjackNetCents:
              player.shiftStats.blackjackNetCents - player.blackjack.betCents,
            casinoNetCents:
              player.shiftStats.casinoNetCents - player.blackjack.betCents,
          },
        },
      },
    };
  }

  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        blackjack: {
          ...player.blackjack,
          shoe: drawn.shoe,
          playerHand,
        },
      },
    },
  };
}

export function standBlackjack(
  state: GameState,
  playerId: PlayerId,
  rng: () => number = Math.random,
): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (
    !player ||
    player.activeMachine !== null ||
    player.blackjack.phase !== 'player_turn'
  ) {
    return state;
  }

  const resolution = resolveDealerTurn(
    player.blackjack.shoe,
    player.blackjack.playerHand,
    player.blackjack.dealerHand,
    player.blackjack.betCents,
    rng,
  );

  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents + resolution.payoutCents,
        blackjack: {
          ...player.blackjack,
          phase: 'resolved',
          shoe: resolution.shoe,
          dealerHand: resolution.dealerHand,
          outcome: resolution.outcome,
          payoutCents: resolution.payoutCents,
        },
        shiftStats: {
          ...player.shiftStats,
          blackjackHandsPlayed: player.shiftStats.blackjackHandsPlayed + 1,
          blackjackNetCents:
            player.shiftStats.blackjackNetCents + resolution.netDeltaCents,
          casinoNetCents:
            player.shiftStats.casinoNetCents + resolution.netDeltaCents,
        },
      },
    },
  };
}

export function doubleDownBlackjack(
  state: GameState,
  playerId: PlayerId,
  rng: () => number = Math.random,
): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (
    !player ||
    player.activeMachine !== null ||
    player.blackjack.phase !== 'player_turn' ||
    player.blackjack.playerHand.length !== 2 ||
    player.cashCents < player.blackjack.betCents
  ) {
    return state;
  }

  const additionalBetCents = player.blackjack.betCents;
  const totalBetCents = additionalBetCents * 2;
  const cashAfterDouble = player.cashCents - additionalBetCents;

  const drawn = drawCard(player.blackjack.shoe, rng);
  const playerHand = [...player.blackjack.playerHand, drawn.card];
  const evaluation = evaluateHand(playerHand);

  const baseStats = {
    ...player.shiftStats,
    cashSpentCents: player.shiftStats.cashSpentCents + additionalBetCents,
    blackjackHandsPlayed: player.shiftStats.blackjackHandsPlayed + 1,
  };

  if (evaluation.isBust) {
    return {
      ...state,
      totalCashGambledCents: state.totalCashGambledCents + additionalBetCents,
      players: {
        ...state.players,
        [playerId]: {
          ...player,
          cashCents: cashAfterDouble,
          blackjack: {
            ...player.blackjack,
            phase: 'resolved',
            shoe: drawn.shoe,
            playerHand,
            betCents: totalBetCents,
            outcome: 'lose',
            payoutCents: 0,
          },
          shiftStats: {
            ...baseStats,
            blackjackNetCents: baseStats.blackjackNetCents - totalBetCents,
            casinoNetCents: baseStats.casinoNetCents - totalBetCents,
          },
        },
      },
    };
  }

  const resolution = resolveDealerTurn(
    drawn.shoe,
    playerHand,
    player.blackjack.dealerHand,
    totalBetCents,
    rng,
  );

  return {
    ...state,
    totalCashGambledCents: state.totalCashGambledCents + additionalBetCents,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: cashAfterDouble + resolution.payoutCents,
        blackjack: {
          ...player.blackjack,
          phase: 'resolved',
          shoe: resolution.shoe,
          playerHand,
          dealerHand: resolution.dealerHand,
          betCents: totalBetCents,
          outcome: resolution.outcome,
          payoutCents: resolution.payoutCents,
        },
        shiftStats: {
          ...baseStats,
          blackjackNetCents:
            baseStats.blackjackNetCents + resolution.netDeltaCents,
          casinoNetCents:
            baseStats.casinoNetCents + resolution.netDeltaCents,
        },
      },
    },
  };
}

export function cancelActiveBlackjackHand(
  state: GameState,
  playerId: PlayerId,
): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (
    !player ||
    player.activeMachine !== null ||
    player.blackjack.phase !== 'player_turn'
  ) {
    return state;
  }

  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents + player.blackjack.betCents,
        blackjack: {
          ...player.blackjack,
          phase: 'betting',
          playerHand: [],
          dealerHand: [],
          betCents: 0,
          outcome: null,
          payoutCents: 0,
        },
      },
    },
  };
}
