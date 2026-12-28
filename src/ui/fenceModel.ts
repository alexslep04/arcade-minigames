/** Pure view model for Dez's sell and buy window (no DOM, no three). */
import {
  COUNTERFEIT_BATCHES, COUNTERFEIT_LABEL, FENCE_CARD_PRICE_CENTS, KEY_PRICE_EXPIRED_CENTS,
  KEY_PRICE_VALID_CENTS, PLUSHIE_PRICE_CENTS, RADIO_PRICE_CENTS,
} from '../sim/config';
import { isKeyValid } from '../sim/contraband';
import { OVERRIDE_CARD_LABEL } from '../sim/equipment';
import { counterfeitRefusal, fenceRefusal, fenceStock } from '../sim/fence';
import { tipOffers, tipsBoughtOrder, unknownTips, type Tip } from '../sim/tips';
import type { Action, DisguiseId, GameState, PlayerId } from '../sim/types';
import { disguiseCarryRefusal, DISGUISES } from '../sim/wardrobe';
import { plushieRow, radioRow, securityKeyLabel, walletLabel } from './inventoryModel';

type WithoutContext<T> = T extends unknown ? Omit<T, 'playerId' | 'guardSees'> : never;
/** A deal as the window knows it; who makes it and who is watching are added when it is struck. */
export type FenceDealAction = WithoutContext<Extract<Action, { type: 'FENCE_SELL' | 'FENCE_BUY' }>>;

export interface FenceDeal {
  /** Unique within its tab, and the same from one view to the next. */
  key: string;
  label: string;
  priceCents: number;
  enabled: boolean;
  /** Why the deal is off; null exactly when it is enabled. */
  reason: string | null;
  action: FenceDealAction;
}

export interface FenceView {
  cashCents: number;
  /** Why Dez won't deal at all right now, or null. */
  refusal: string | null;
  /** This shift's greeting. */
  line: string;
  sell: FenceDeal[];
  buy: FenceDeal[];
  /** The tips for sale, by title. */
  tips: FenceDeal[];
  /** The tips bought this run, to read again: the latest first, next to where it was bought. */
  boughtTips: Pick<Tip, 'id' | 'title' | 'text'>[];
  /** What Dez says when he wants nothing you carry, or has no disguise left for you. */
  sellNote: string | null;
  buyNote: string | null;
  /** Why there is no tip for sale, or null while there is one. */
  tipsNote: string | null;
}

/** One per shift, in turn. */
const GREETINGS = [
  'You got something for me?',
  'No names. What are you selling?',
  'Keep it quiet. Show me what you have.',
  'Back again? Good stuff only.',
] as const;

export function buildFenceView(state: GameState, playerId: PlayerId, guardSees: boolean): FenceView {
  const player = state.players[playerId];
  const { cashCents, pockets, wardrobe } = player;
  const refusal = fenceRefusal(player, guardSees);
  const deal = (
    key: string, label: string, priceCents: number, action: FenceDealAction, blocked: string | null = null,
  ): FenceDeal => {
    const reason = refusal ?? blocked;
    return { key, label, priceCents, enabled: reason === null, reason, action };
  };
  const affordable = (priceCents: number) => (cashCents < priceCents ? 'Not enough cash' : null);

  const sell = pockets.wallets.map((wallet) => deal(
    wallet.id, walletLabel(wallet), state.fence.walletPriceCents,
    { type: 'FENCE_SELL', item: { kind: 'wallet', walletId: wallet.id } },
  ));
  // One row per pocket keycard; the locker's are not for sale. Any sale renames every
  // key row, so the window treats the clicked row as gone whichever of two equal
  // keys the sim took, and a double click cannot take the row that slides up.
  const keys = pockets.securityKeys;
  keys.forEach((key, i) => sell.push(deal(
    `key_${i}_of_${keys.length}`, securityKeyLabel(key, state.shift),
    isKeyValid(key, state.shift) ? KEY_PRICE_VALID_CENTS : KEY_PRICE_EXPIRED_CENTS,
    { type: 'FENCE_SELL', item: { kind: 'key', shift: key.shift } },
  )));
  if (pockets.radios > 0) {
    sell.push(deal('radio', radioRow(pockets.radios).label, RADIO_PRICE_CENTS,
      { type: 'FENCE_SELL', item: { kind: 'radio' } }));
  }
  if (pockets.plushies > 0) {
    sell.push(deal('plushie', plushieRow(pockets.plushies).label, PLUSHIE_PRICE_CENTS,
      { type: 'FENCE_SELL', item: { kind: 'plushie' } }));
  }

  const stock = fenceStock(state, playerId);
  const carryRefusal = disguiseCarryRefusal(player);
  const buy = stock.map(({ disguiseId, priceCents }) => deal(
    disguiseId, `${DISGUISES[disguiseId].icon} ${DISGUISES[disguiseId].name}`, priceCents,
    { type: 'FENCE_BUY', item: { kind: 'disguise', disguiseId } },
    carryRefusal ?? affordable(priceCents),
  ));
  buy.push(deal('card', OVERRIDE_CARD_LABEL, FENCE_CARD_PRICE_CENTS,
    { type: 'FENCE_BUY', item: { kind: 'card' } },
    state.fence.cardSold ? 'Sold out' : affordable(FENCE_CARD_PRICE_CENTS)));
  // Any batch sold renames both rows, as with the keys: a double click buys one batch, not two.
  for (const { count, priceCents } of COUNTERFEIT_BATCHES) {
    buy.push(deal(
      `fakes_${count}_after_${state.fence.counterfeitsSold}`, `${count.toLocaleString()} ${COUNTERFEIT_LABEL}`, priceCents,
      { type: 'FENCE_BUY', item: { kind: 'counterfeits', count } },
      counterfeitRefusal(state.fence, count) ?? affordable(priceCents),
    ));
  }

  const tips = tipOffers(state, playerId).map(({ id, title, priceCents }) => deal(
    `tip_${id}`, title, priceCents, { type: 'FENCE_BUY', item: { kind: 'tip', tipId: id } }, affordable(priceCents),
  ));
  let tipsNote: string | null = null;
  if (unknownTips(state, playerId).length === 0) tipsNote = 'You know everything I know.';
  else if (tips.length === 0) tipsNote = "That's enough talk for today.";

  const ownsAll = (Object.keys(DISGUISES) as DisguiseId[]).every((id) => wardrobe.unlocked.includes(id));
  let buyNote: string | null = null;
  if (ownsAll) buyNote = 'You own every outfit I can get.';
  else if (stock.length === 0) buyNote = "That's every outfit I've got today.";
  return {
    cashCents,
    refusal,
    line: GREETINGS[(state.shift - 1) % GREETINGS.length],
    sell,
    buy,
    tips,
    boughtTips: tipsBoughtOrder(state, playerId).map(({ id, title, text }) => ({ id, title, text })).reverse(),
    sellNote: sell.length === 0 ? 'Nothing I want. Come back with something.' : null,
    buyNote,
    tipsNote,
  };
}
