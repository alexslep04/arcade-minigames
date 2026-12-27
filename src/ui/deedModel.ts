import { DEED_PERK_TEXT, DEED_PERKS, deedPaymentRefusal, isHeistOpen, shiftQuota } from '../sim/arcadeDeed';
import { DEED_PAYMENT_CENTS, DEED_PAYMENTS } from '../sim/config';
import { ownedCashCents } from '../sim/savings';
import type { DeedState, GameState, PlayerId } from '../sim/types';
import { cash } from './inventoryModel';
import { balanceText } from './upgradePaymentModel';

export interface DeedView {
  rows: { payment: number; perk: string; status: 'paid' | 'next' | 'later' }[];
  /** "$250 of $1,000 paid"; null once the deed is stolen, when nothing is owed. */
  paid: string | null;
  /** The cash owned, split once some of it is in the locker. */
  cash: string;
  /** Null once the arcade is won. */
  button: { label: string; quota: string; refusal: string | null } | null;
  /** From the third payment until the run is won: the two ways to finish, after the boss's quote in that payment's break. */
  boss: readonly string[] | null;
  /** How the arcade was won, or null. */
  won: string | null;
}

/** "$1,000", for the deed's round sums. */
const dollars = (cents: number) => `$${(cents / 100).toLocaleString()}`;

const BOSS_QUOTE = 'The Boss: "The last papers? My lawyer is on vacation. Ask me again after the next shift."';
const WAYS_TO_FINISH =
  `Two ways to finish: pay the last ${dollars(DEED_PAYMENT_CENTS)}, or steal the deed from the casino vault.`;

const WON_TEXT: Record<NonNullable<DeedState['owner']>, string> = {
  bought: 'You bought the arcade. Every perk is on.',
  stolen: 'You stole the deed. Every perk is on.',
};

/** What payment `i + 1` brings. The third opens the heist too, while nobody owns the arcade. */
function perkText({ deed }: GameState, i: number): string {
  const perk = DEED_PERKS[i];
  return perk === 'first_catch' && deed.owner === null
    ? `${DEED_PERK_TEXT[perk]}, and the heist opens`
    : DEED_PERK_TEXT[perk];
}

export function buildDeedView(state: GameState, playerId: PlayerId): DeedView {
  const { payments, paidThisBreak, owner } = state.deed;
  const player = state.players[playerId];
  return {
    rows: DEED_PERKS.map((_, i) => ({
      payment: i + 1,
      perk: perkText(state, i),
      status: i < payments ? 'paid' : i === payments && owner === null ? 'next' : 'later',
    })),
    paid: owner === 'stolen'
      ? null
      : `${dollars(payments * DEED_PAYMENT_CENTS)} of ${dollars(DEED_PAYMENTS * DEED_PAYMENT_CENTS)} paid`,
    cash: balanceText('Cash', ownedCashCents(player), player.cashCents, cash),
    button: owner !== null ? null : {
      label: `Pay ${dollars(DEED_PAYMENT_CENTS)}`,
      quota: paidThisBreak
        ? `Your next quota is ${state.quota.toLocaleString()}.`
        : `Your next quota goes back to ${shiftQuota(1, state.activeEvents).toLocaleString()}.`,
      refusal: deedPaymentRefusal(state, playerId),
    },
    boss: !isHeistOpen(state) ? null : paidThisBreak ? [BOSS_QUOTE, WAYS_TO_FINISH] : [WAYS_TO_FINISH],
    won: owner === null ? null : WON_TEXT[owner],
  };
}

/** What the shop says about a payment; `state` is the one after. */
export function deedPaidText(state: GameState): string {
  const { payments } = state.deed;
  return `Payment ${payments} of ${DEED_PAYMENTS} made. ${perkText(state, payments - 1)}.`;
}

/**
 * Call once as a shift starts, with the state after START_SHIFT: the boss's message, or null. Only the
 * shift right after the break that took the third payment gets it, and a run has one such shift, so
 * nothing has to remember that it was said.
 */
export function bossStallToast(state: GameState): string | null {
  const heistJustOpened = state.phase === 'shift' && state.deed.paidThisBreak && isHeistOpen(state);
  return heistJustOpened ? `${BOSS_QUOTE} ${WAYS_TO_FINISH}` : null;
}
