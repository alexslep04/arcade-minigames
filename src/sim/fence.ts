/**
 * Dez the fence: each shift's prices and stock, and deals with him. Pure; plugs
 * into `dispatch` like crime.ts.
 */
import {
  COUNTERFEIT_BATCHES,
  COUNTERFEITS_PER_SHIFT,
  FENCE_CARD_PRICE_CENTS,
  FENCE_DISGUISE_STOCK_SIZE,
  FENCE_REFUSAL,
  KEY_PRICE_EXPIRED_CENTS,
  KEY_PRICE_VALID_CENTS,
  PLUSHIE_PRICE_CENTS,
  RADIO_PRICE_CENTS,
  WALLET_SALE_PRICE_CENTS,
} from './config';
import { isKeyValid, isSameKey } from './contraband';
import { awardCash } from './jobs';
import { between, draw } from './scavenge';
import { giveTip, tipOffers } from './tips';
import { disguiseCarryRefusal, DISGUISES } from './wardrobe';
import type { Action, DisguiseId, GameState, PlayerId, PlayerState, Rng } from './types';

/** Cents by rarity: common, uncommon, rare. */
export const DISGUISE_PRICE_RANGES: Record<Exclude<DisguiseId, 'default'>, readonly [number, number]> = {
  tourist_shirt: [800, 1100],
  chef_hat: [800, 1100],
  neon_shades: [1200, 1500],
  fake_mustache: [1200, 1500],
  trench_coat: [1600, 2000],
  mascot_head: [1600, 2000],
};

const PRICE_STEP_CENTS = 50;

/** One wallet price, then up to three disguises the player lacks, then their prices. */
export function createFence(rng: Rng, unlocked: readonly DisguiseId[]): GameState['fence'] {
  const walletPriceCents = between(rng, WALLET_SALE_PRICE_CENTS);
  const locked = (Object.keys(DISGUISES) as DisguiseId[]).filter(
    (id): id is Exclude<DisguiseId, 'default'> => id !== 'default' && !unlocked.includes(id),
  );
  const picks = Array.from(
    { length: Math.min(FENCE_DISGUISE_STOCK_SIZE, locked.length) },
    () => draw(locked, rng),
  );
  const stock = picks.map((disguiseId) => {
    const [min, max] = DISGUISE_PRICE_RANGES[disguiseId];
    const priceCents = min + PRICE_STEP_CENTS * between(rng, [0, (max - min) / PRICE_STEP_CENTS]);
    return { disguiseId, priceCents };
  });
  return { walletPriceCents, stock, cardSold: false, counterfeitsSold: 0 };
}

/** This shift's disguises, less any the player has got hold of since. */
export function fenceStock(state: GameState, playerId: PlayerId): GameState['fence']['stock'] {
  const owned = state.players[playerId]?.wardrobe.unlocked ?? [];
  return state.fence.stock.filter((item) => !owned.includes(item.disguiseId));
}

/** Why Dez won't deal right now, or null if he will. */
export function fenceRefusal(player: PlayerState, guardSees: boolean): string | null {
  const { equipped, wantedOutfitsThisShift } = player.wardrobe;
  return guardSees || wantedOutfitsThisShift.includes(equipped) ? FENCE_REFUSAL : null;
}

/** Why Dez can't sell a batch of `count` fakes today, or null if he can. */
export function counterfeitRefusal(fence: GameState['fence'], count: number): string | null {
  const left = COUNTERFEITS_PER_SHIFT - fence.counterfeitsSold;
  if (left <= 0) return 'Sold out';
  return count > left ? `Only ${left.toLocaleString()} left today` : null;
}

type FenceAction = Extract<Action, { type: 'FENCE_SELL' | 'FENCE_BUY' }>;

function withPlayer(state: GameState, player: PlayerState): GameState {
  return { ...state, players: { ...state.players, [player.id]: player } };
}

function sell(
  state: GameState,
  player: PlayerState,
  item: Extract<FenceAction, { type: 'FENCE_SELL' }>['item'],
): GameState {
  const { pockets } = player;
  const { wallets, plushies, securityKeys, radios } = pockets;
  if (item.kind === 'plushie') {
    if (plushies <= 0) return state;
    const next = { ...player, pockets: { ...pockets, plushies: plushies - 1 } };
    return awardCash(withPlayer(state, next), player.id, PLUSHIE_PRICE_CENTS);
  }
  if (item.kind === 'radio') {
    if (radios <= 0) return state;
    const next = { ...player, pockets: { ...pockets, radios: radios - 1 } };
    return awardCash(withPlayer(state, next), player.id, RADIO_PRICE_CENTS);
  }
  if (item.kind === 'key') {
    // Pocket keycards only; valid or expired, it is clean cash.
    const index = securityKeys.findIndex((key) => isSameKey(key, item));
    if (index < 0) return state;
    const price = isKeyValid(securityKeys[index], state.shift) ? KEY_PRICE_VALID_CENTS : KEY_PRICE_EXPIRED_CENTS;
    const next = { ...player, pockets: { ...pockets, securityKeys: securityKeys.filter((_, i) => i !== index) } };
    return awardCash(withPlayer(state, next), player.id, price);
  }
  const remaining = wallets.filter((w) => w.id !== item.walletId);
  if (remaining.length === wallets.length) return state;
  // Sold whole: the shift price is all the player gets, whatever is inside.
  const next = { ...player, pockets: { ...pockets, wallets: remaining } };
  return awardCash(withPlayer(state, next), player.id, state.fence.walletPriceCents);
}

/** `player` less the price, or null if they cannot afford it. */
function charge(player: PlayerState, cents: number): PlayerState | null {
  if (player.cashCents < cents) return null;
  const { shiftStats } = player;
  return {
    ...player,
    cashCents: player.cashCents - cents,
    shiftStats: { ...shiftStats, cashSpentCents: shiftStats.cashSpentCents + cents },
  };
}

function buy(
  state: GameState,
  player: PlayerState,
  item: Extract<FenceAction, { type: 'FENCE_BUY' }>['item'],
): GameState {
  if (item.kind === 'card') {
    const paid = state.fence.cardSold ? null : charge(player, FENCE_CARD_PRICE_CENTS);
    if (!paid) return state;
    const staff = { ...paid.staff, overrideCards: paid.staff.overrideCards + 1 };
    return withPlayer({ ...state, fence: { ...state.fence, cardSold: true } }, { ...paid, staff });
  }
  if (item.kind === 'counterfeits') {
    const batch = COUNTERFEIT_BATCHES.find(({ count }) => count === item.count);
    if (!batch || counterfeitRefusal(state.fence, batch.count) !== null) return state;
    const paid = charge(player, batch.priceCents);
    if (!paid) return state;
    const { pockets } = paid;
    return withPlayer(
      { ...state, fence: { ...state.fence, counterfeitsSold: state.fence.counterfeitsSold + batch.count } },
      { ...paid, pockets: { ...pockets, counterfeits: pockets.counterfeits + batch.count } },
    );
  }
  if (item.kind === 'tip') {
    const tip = tipOffers(state, player.id).find(({ id }) => id === item.tipId);
    const paid = tip && charge(player, tip.priceCents);
    return tip && paid ? giveTip(state, paid, tip.id) : state;
  }
  // Hands full of disguises: one goes in the locker first.
  if (disguiseCarryRefusal(player) !== null) return state;
  const offer = fenceStock(state, player.id).find((s) => s.disguiseId === item.disguiseId);
  const paid = offer && charge(player, offer.priceCents);
  if (!paid) return state;
  const unlocked = [...paid.wardrobe.unlocked, item.disguiseId];
  return withPlayer(state, { ...paid, wardrobe: { ...paid.wardrobe, unlocked } });
}

/** Returns `state` itself when the deal is not possible. */
export function applyFence(state: GameState, action: FenceAction): GameState {
  const player = state.players[action.playerId];
  if (state.phase !== 'shift' || !player || player.crime.shakedownActive) return state;
  if (fenceRefusal(player, action.guardSees) !== null) return state;
  return action.type === 'FENCE_SELL'
    ? sell(state, player, action.item)
    : buy(state, player, action.item);
}
