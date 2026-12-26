/**
 * Scavenging: each shift's seeded finds, searching them, and what to do with a
 * lost wallet. Pure; plugs into `dispatch` like crime.ts.
 */
import {
  ACTIVE_SPOTS_PER_SHIFT,
  BILL_FIND_CENTS,
  COIN_FIND_CENTS,
  FIND_WEIGHTS,
  SCAVENGE_SPOT_ZONES,
  SECOND_WALLET_CHANCE,
  TICKET_FIND_RANGE,
  WALLET_CASH_CENTS,
  WALLET_RETURN_TICKETS,
} from './config';
import { awardCash, awardTickets } from './jobs';
import type { Action, Find, GameState, PlayerState, Rng, ScavengeZone } from './types';

export function createPockets(): PlayerState['pockets'] {
  return { wallets: [], plushies: 0, securityKeys: [], radios: 0 };
}

/** A whole number from `min` to `max`, both included. */
export function between(rng: Rng, [min, max]: readonly [number, number]): number {
  return min + Math.min(max - min, Math.floor(rng() * (max - min + 1)));
}

/** Removes and returns one entry of `pool`. */
export function draw<T>(pool: T[], rng: Rng): T {
  return pool.splice(between(rng, [0, pool.length - 1]), 1)[0];
}

function rollOrdinaryFind(rng: Rng): Find {
  const { coins, bill, tickets } = FIND_WEIGHTS;
  const roll = rng() * (coins + bill + tickets);
  if (roll < coins) return { kind: 'coins', cents: between(rng, COIN_FIND_CENTS) };
  if (roll < coins + bill) {
    const [min, max] = BILL_FIND_CENTS;
    return { kind: 'bill', cents: 100 * between(rng, [min / 100, max / 100]) };
  }
  return { kind: 'tickets', tickets: between(rng, TICKET_FIND_RANGE) };
}

/** One spot in every zone plus one more; one of them hides a wallet, sometimes two. */
export function generateScavenge(rng: Rng, shift: number): GameState['scavenge'] {
  const remaining = SCAVENGE_SPOT_ZONES.map((_, spot) => spot);
  const zones: ScavengeZone[] = [...new Set(SCAVENGE_SPOT_ZONES)];
  const active = zones.map((zone) => {
    const inZone = remaining.filter((spot) => SCAVENGE_SPOT_ZONES[spot] === zone);
    const spot = draw(inZone, rng);
    remaining.splice(remaining.indexOf(spot), 1);
    return spot;
  });
  while (active.length < ACTIVE_SPOTS_PER_SHIFT) active.push(draw(remaining, rng));

  const candidates = [...active];
  const walletSpots = [draw(candidates, rng)];
  if (rng() < SECOND_WALLET_CHANCE) walletSpots.push(draw(candidates, rng));

  return {
    spots: active.map((spot) => {
      const n = walletSpots.indexOf(spot);
      const find: Find = n < 0
        ? rollOrdinaryFind(rng)
        : { kind: 'wallet', walletId: `wallet_${shift}_${n}`, cashCents: between(rng, WALLET_CASH_CENTS) };
      return { spot, find, found: false };
    }),
  };
}

type ScavengeAction = Extract<Action, {
  type: 'SEARCH_SPOT' | 'RETURN_WALLET' | 'EMPTY_WALLET';
}>;

function withPlayer(state: GameState, player: PlayerState): GameState {
  return { ...state, players: { ...state.players, [player.id]: player } };
}

function search(state: GameState, player: PlayerState, spot: number): GameState {
  const hit = state.scavenge.spots.find((s) => s.spot === spot && !s.found);
  if (!hit) return state;
  const spots = state.scavenge.spots.map((s) => (s === hit ? { ...s, found: true } : s));
  const next = { ...state, scavenge: { spots } };
  const { find } = hit;
  if (find.kind === 'tickets') return awardTickets(next, player.id, find.tickets);
  if (find.kind !== 'wallet') return awardCash(next, player.id, find.cents);
  const wallets = [...player.pockets.wallets, { id: find.walletId, cashCents: find.cashCents }];
  return withPlayer(next, { ...player, pockets: { ...player.pockets, wallets } });
}

/** Returns `state` itself when the action is not possible. */
export function applyScavenge(state: GameState, action: ScavengeAction): GameState {
  const player = state.players[action.playerId];
  if (state.phase !== 'shift' || !player || player.crime.shakedownActive) return state;
  if (action.type === 'SEARCH_SPOT') return search(state, player, action.spot);

  const wallet = player.pockets.wallets.find((w) => w.id === action.walletId);
  if (!wallet) return state;
  const wallets = player.pockets.wallets.filter((w) => w !== wallet);
  const next: PlayerState = { ...player, pockets: { ...player.pockets, wallets } };
  if (action.type === 'RETURN_WALLET') {
    return awardTickets(withPlayer(state, next), player.id, WALLET_RETURN_TICKETS);
  }
  // Quick but dirty: the cash is loot, so a shakedown takes it back.
  return withPlayer(state, {
    ...next,
    cashCents: next.cashCents + wallet.cashCents,
    crime: { ...next.crime, stolenCashCents: next.crime.stolenCashCents + wallet.cashCents },
  });
}
