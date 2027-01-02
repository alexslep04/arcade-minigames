import { BACCARAT_CONFIG } from './config';
import type {
  BaccaratBetTarget,
  BaccaratOutcome,
  BaccaratState,
  Card,
  GameState,
  PlayerId,
  Rank,
  Rng,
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

export const BACCARAT_DECK_COUNT = 6;

function createBaccaratShoe(rng: Rng = Math.random): Card[] {
  const cards: Card[] = [];
  for (let d = 0; d < BACCARAT_DECK_COUNT; d++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        cards.push({ suit, rank });
      }
    }
  }
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.max(0, Math.min(i, Math.floor(rng() * (i + 1))));
    const tmp = cards[i];
    cards[i] = cards[j];
    cards[j] = tmp;
  }
  return cards;
}

function roundHalfDollar(cents: number): number {
  return Math.round(cents / 50) * 50;
}

function baccaratCardValue(card: Card): number {
  if (card.rank === 'A') {
    return 1;
  }
  if (
    card.rank === '10' ||
    card.rank === 'J' ||
    card.rank === 'Q' ||
    card.rank === 'K'
  ) {
    return 0;
  }
  return Number(card.rank);
}

export function baccaratHandTotal(hand: readonly Card[]): number {
  let sum = 0;
  for (const card of hand) {
    sum += baccaratCardValue(card);
  }
  return sum % 10;
}

export function createInitialBaccaratState(rng: Rng = Math.random): BaccaratState {
  return {
    phase: 'betting',
    shoe: createBaccaratShoe(rng),
    playerHand: [],
    bankerHand: [],
    betTarget: null,
    betCents: 0,
    outcome: null,
    payoutCents: 0,
    playerTotal: 0,
    bankerTotal: 0,
  };
}

function drawCard(shoe: Card[], rng: Rng): { card: Card; shoe: Card[] } {
  const activeShoe = shoe.length > 0 ? shoe : createBaccaratShoe(rng);
  const [card, ...rest] = activeShoe;
  return { card, shoe: rest };
}

function shouldBankerDraw(bankerTotal: number, playerThirdCard: Card | null): boolean {
  if (playerThirdCard === null) {
    // Player stood on 6 or 7: Banker draws on 0-5, stands on 6-7.
    return bankerTotal <= 5;
  }

  const p3 = baccaratCardValue(playerThirdCard);
  if (bankerTotal <= 2) {
    return true;
  }
  if (bankerTotal === 3) {
    return p3 !== 8;
  }
  if (bankerTotal === 4) {
    return p3 >= 2 && p3 <= 7;
  }
  if (bankerTotal === 5) {
    return p3 >= 4 && p3 <= 7;
  }
  if (bankerTotal === 6) {
    return p3 === 6 || p3 === 7;
  }
  return false;
}

function computeBaccaratPayout(
  target: BaccaratBetTarget,
  outcome: Exclude<BaccaratOutcome, null>,
  betCents: number,
): number {
  if (outcome === 'tie') {
    if (target === 'tie') {
      return betCents * 9; // 8:1 profit + original stake
    }
    return betCents; // Tie pushes Player/Banker bets (returns stake)
  }

  if (outcome === 'player_win') {
    return target === 'player' ? betCents * 2 : 0;
  }

  // outcome === 'banker_win'
  if (target === 'banker') {
    // 1 + 0.95 (5% commission rounded to nearest $0.50: $1->$2, $2->$4, $5->$9.50, $10->$19.50)
    const commissionCents = roundHalfDollar(betCents * 0.05);
    return betCents * 2 - commissionCents;
  }

  return 0;
}

export function resolveBaccaratBet(
  state: GameState,
  playerId: PlayerId,
  target: BaccaratBetTarget,
  betCents: number,
  rng: Rng = Math.random,
): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (
    !player ||
    player.activeMachine !== null ||
    player.blackjack.phase === 'player_turn' ||
    player.roulette.pendingBets.length > 0
  ) {
    return state;
  }
  if (
    target !== 'player' &&
    target !== 'banker' &&
    target !== 'tie'
  ) {
    return state;
  }
  if (
    !Number.isInteger(betCents) ||
    betCents < BACCARAT_CONFIG.minBetCents ||
    betCents % 50 !== 0 ||
    betCents > player.cashCents
  ) {
    return state;
  }

  let shoe =
    player.baccarat.shoe.length > 0
      ? [...player.baccarat.shoe]
      : createBaccaratShoe(rng);

  // Punto Banco deal order: Player 1, Banker 1, Player 2, Banker 2
  const p1 = drawCard(shoe, rng);
  shoe = p1.shoe;
  const b1 = drawCard(shoe, rng);
  shoe = b1.shoe;
  const p2 = drawCard(shoe, rng);
  shoe = p2.shoe;
  const b2 = drawCard(shoe, rng);
  shoe = b2.shoe;

  const playerHand: Card[] = [p1.card, p2.card];
  const bankerHand: Card[] = [b1.card, b2.card];

  const initialPlayerTotal = baccaratHandTotal(playerHand);
  const initialBankerTotal = baccaratHandTotal(bankerHand);

  // Natural 8 or 9 on either side stands immediately.
  if (initialPlayerTotal < 8 && initialBankerTotal < 8) {
    let playerThirdCard: Card | null = null;
    if (initialPlayerTotal <= 5) {
      const p3 = drawCard(shoe, rng);
      shoe = p3.shoe;
      playerHand.push(p3.card);
      playerThirdCard = p3.card;
    }

    if (shouldBankerDraw(initialBankerTotal, playerThirdCard)) {
      const b3 = drawCard(shoe, rng);
      shoe = b3.shoe;
      bankerHand.push(b3.card);
    }
  }

  const playerTotal = baccaratHandTotal(playerHand);
  const bankerTotal = baccaratHandTotal(bankerHand);

  const outcome: Exclude<BaccaratOutcome, null> =
    playerTotal > bankerTotal
      ? 'player_win'
      : bankerTotal > playerTotal
        ? 'banker_win'
        : 'tie';

  const payoutCents = computeBaccaratPayout(target, outcome, betCents);
  const netDeltaCents = payoutCents - betCents;

  return {
    ...state,
    totalCashGambledCents: state.totalCashGambledCents + betCents,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        cashCents: player.cashCents - betCents + payoutCents,
        baccarat: {
          phase: 'resolved',
          shoe,
          playerHand,
          bankerHand,
          betTarget: target,
          betCents,
          outcome,
          payoutCents,
          playerTotal,
          bankerTotal,
        },
        shiftStats: {
          ...player.shiftStats,
          cashSpentCents: player.shiftStats.cashSpentCents + betCents,
          casinoNetCents: player.shiftStats.casinoNetCents + netDeltaCents,
        },
      },
    },
  };
}

export function resetBaccaratTable(
  state: GameState,
  playerId: PlayerId,
): GameState {
  const player = state.players[playerId];
  if (!player) {
    return state;
  }

  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        baccarat: {
          ...player.baccarat,
          phase: 'betting',
          playerHand: [],
          bankerHand: [],
          betTarget: null,
          betCents: 0,
          outcome: null,
          payoutCents: 0,
          playerTotal: 0,
          bankerTotal: 0,
        },
      },
    },
  };
}
