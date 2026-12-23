import { CASINO_WAR_BETS, CASINO_WAR_DECK_COUNT } from './config';
import type {
  Card,
  CasinoWarState,
  GameState,
  PlayerId,
  PlayerState,
  Rank,
  Rng,
  Suit,
} from './types';

export { CASINO_WAR_BETS };

export const CASINO_WAR_MIN_BET_CENTS = Math.min(...CASINO_WAR_BETS);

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

function roundHalfDollar(cents: number): number {
  return Math.round(cents / 50) * 50;
}

/** Casino War rank value: 2..10 face value, J=11, Q=12, K=13, A=14 (high). */
export function casinoWarCardRankValue(rank: Rank): number {
  switch (rank) {
    case 'A':
      return 14;
    case 'K':
      return 13;
    case 'Q':
      return 12;
    case 'J':
      return 11;
    default:
      return Number(rank);
  }
}

function createCasinoWarShoe(rng: Rng): Card[] {
  const cards: Card[] = [];
  for (let d = 0; d < CASINO_WAR_DECK_COUNT; d++) {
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

function drawCard(shoe: Card[], rng: Rng): { card: Card; shoe: Card[] } {
  const activeShoe = shoe.length > 0 ? shoe : createCasinoWarShoe(rng);
  const [card, ...rest] = activeShoe;
  return { card, shoe: rest };
}

/** Shoe starts empty and is lazily shuffled on the first deal (deterministic default state). */
export function createInitialCasinoWarState(): CasinoWarState {
  return {
    phase: 'betting',
    shoe: [],
    playerCard: null,
    dealerCard: null,
    warPlayerCard: null,
    warDealerCard: null,
    betCents: 0,
    warBetCents: 0,
    outcome: null,
    payoutCents: 0,
  };
}

/** Clears the table but keeps the remaining shoe. */
export function clearCasinoWarTable(war: CasinoWarState): CasinoWarState {
  return { ...createInitialCasinoWarState(), shoe: war.shoe };
}

function withPlayer(state: GameState, player: PlayerState): GameState {
  return { ...state, players: { ...state.players, [player.id]: player } };
}

export function placeCasinoWarBet(
  state: GameState,
  playerId: PlayerId,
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
    player.roulette.pendingBets.length > 0 ||
    player.casinoWar.phase === 'tie'
  ) {
    return state;
  }
  if (
    !Number.isInteger(betCents) ||
    betCents < CASINO_WAR_MIN_BET_CENTS ||
    betCents % 50 !== 0 ||
    betCents > player.cashCents
  ) {
    return state;
  }

  let shoe = [...player.casinoWar.shoe];
  const p = drawCard(shoe, rng);
  shoe = p.shoe;
  const d = drawCard(shoe, rng);
  shoe = d.shoe;

  const playerRank = casinoWarCardRankValue(p.card.rank);
  const dealerRank = casinoWarCardRankValue(d.card.rank);

  const base: CasinoWarState = {
    ...createInitialCasinoWarState(),
    shoe,
    playerCard: p.card,
    dealerCard: d.card,
    betCents,
  };

  // Stake leaves the wallet immediately; payouts are added back on resolution.
  const stats = {
    ...player.shiftStats,
    cashSpentCents: player.shiftStats.cashSpentCents + betCents,
    casinoNetCents: player.shiftStats.casinoNetCents - betCents,
  };
  const gambled = state.totalCashGambledCents + betCents;

  if (playerRank === dealerRank) {
    return withPlayer(
      { ...state, totalCashGambledCents: gambled },
      {
        ...player,
        cashCents: player.cashCents - betCents,
        casinoWar: { ...base, phase: 'tie' },
        shiftStats: stats,
      },
    );
  }

  const won = playerRank > dealerRank;
  const payoutCents = won ? betCents * 2 : 0;
  return withPlayer(
    { ...state, totalCashGambledCents: gambled },
    {
      ...player,
      cashCents: player.cashCents - betCents + payoutCents,
      casinoWar: {
        ...base,
        phase: 'resolved',
        outcome: won ? 'win' : 'lose',
        payoutCents,
      },
      shiftStats: { ...stats, casinoNetCents: stats.casinoNetCents + payoutCents },
    },
  );
}

export function surrenderCasinoWar(state: GameState, playerId: PlayerId): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (!player || player.casinoWar.phase !== 'tie') {
    return state;
  }
  const payoutCents = roundHalfDollar(player.casinoWar.betCents / 2);
  return withPlayer(state, {
    ...player,
    cashCents: player.cashCents + payoutCents,
    casinoWar: {
      ...player.casinoWar,
      phase: 'resolved',
      outcome: 'surrender',
      payoutCents,
    },
    shiftStats: {
      ...player.shiftStats,
      casinoNetCents: player.shiftStats.casinoNetCents + payoutCents,
    },
  });
}

export function goToWarCasinoWar(
  state: GameState,
  playerId: PlayerId,
  rng: Rng = Math.random,
): GameState {
  if (state.phase !== 'shift') {
    return state;
  }
  const player = state.players[playerId];
  if (!player || player.casinoWar.phase !== 'tie') {
    return state;
  }
  const warBetCents = player.casinoWar.betCents;
  if (player.cashCents < warBetCents) {
    return state;
  }

  let shoe = [...player.casinoWar.shoe];
  const wp = drawCard(shoe, rng);
  shoe = wp.shoe;
  const wd = drawCard(shoe, rng);
  shoe = wd.shoe;

  // War tie or higher favors the player: original pushes, war bet pays 1:1.
  const won =
    casinoWarCardRankValue(wp.card.rank) >= casinoWarCardRankValue(wd.card.rank);
  const payoutCents = won ? warBetCents * 3 : 0;

  return withPlayer(
    { ...state, totalCashGambledCents: state.totalCashGambledCents + warBetCents },
    {
      ...player,
      cashCents: player.cashCents - warBetCents + payoutCents,
      casinoWar: {
        ...player.casinoWar,
        phase: 'resolved',
        shoe,
        warPlayerCard: wp.card,
        warDealerCard: wd.card,
        warBetCents,
        outcome: won ? 'war_win' : 'war_lose',
        payoutCents,
      },
      shiftStats: {
        ...player.shiftStats,
        cashSpentCents: player.shiftStats.cashSpentCents + warBetCents,
        casinoNetCents:
          player.shiftStats.casinoNetCents - warBetCents + payoutCents,
      },
    },
  );
}

export function resetCasinoWarTable(state: GameState, playerId: PlayerId): GameState {
  const player = state.players[playerId];
  if (!player || player.casinoWar.phase === 'tie') {
    return state;
  }
  return withPlayer(state, {
    ...player,
    casinoWar: clearCasinoWarTable(player.casinoWar),
  });
}
