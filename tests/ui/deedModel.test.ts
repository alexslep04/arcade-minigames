import { describe, expect, it } from 'vitest';
import { DEED_PAYMENT_CENTS, LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { DeedState, GameState } from '../../src/sim/types';
import { bossStallToast, buildDeedView, deedPaidText } from '../../src/ui/deedModel';
import { withCash } from '../sim/testHelpers';

const playerId = LOCAL_PLAYER_ID;
const STALL = [
  'The Boss: "The last papers? My lawyer is on vacation. Ask me again after the next shift."',
  'Two ways to finish: pay the last $250, or steal the deed from the casino vault.',
];

/** A break with `deed`, and this much cash carried and stored. */
function onBreak(deed: Partial<DeedState> = {}, carried = 0, stored = 0): GameState {
  const base = withCash(createInitialState(() => 0.5), carried);
  const me = base.players[playerId];
  return {
    ...base,
    shift: 4,
    quota: 1700,
    activeEvents: [],
    deed: { ...base.deed, quotaStep: 4, ...deed },
    players: { [playerId]: { ...me, locker: { ...me.locker, cashCents: stored } } },
  };
}
const view = (s: GameState) => buildDeedView(s, playerId);
const pay = (s: GameState) => dispatch(s, { type: 'DEED_PAY', playerId });
const start = (s: GameState) => dispatch(s, { type: 'START_SHIFT', playerId });
/** Passes the shift about to start. */
const nextBreak = (s: GameState) =>
  dispatch(dispatch({ ...start(s), tickets: s.quota }, { type: 'CLOCK_OUT', playerId }), { type: 'NEXT_SHIFT' }, () => 0.5);

describe('buildDeedView', () => {
  it('lists the four payments, what each unlocks, and which comes next', () => {
    expect(view(onBreak()).rows).toEqual([
      { payment: 1, perk: 'Your first 3 games each shift are free', status: 'next' },
      { payment: 2, perk: '+25% job pay', status: 'later' },
      {
        payment: 3,
        perk: 'The first catch each shift brings no following guard, and the heist opens',
        status: 'later',
      },
      { payment: 4, perk: 'The arcade is yours', status: 'later' },
    ]);
    const statuses = (deed: Partial<DeedState>) => view(onBreak(deed)).rows.map((row) => row.status);
    expect(statuses({ payments: 2 })).toEqual(['paid', 'paid', 'next', 'later']);
    expect(statuses({ payments: 4, owner: 'bought' })).toEqual(['paid', 'paid', 'paid', 'paid']);
    // A thief never paid the fourth and never will.
    expect(statuses({ payments: 3, owner: 'stolen' })).toEqual(['paid', 'paid', 'paid', 'later']);
  });

  it('says how much is paid, and splits the cash owned once some is in the locker', () => {
    expect([0, 1, 4].map((payments) => view(onBreak({ payments: payments as 0 | 1 | 4 })).paid)).toEqual([
      '$0 of $1,000 paid', '$250 of $1,000 paid', '$1,000 of $1,000 paid',
    ]);
    expect(view(onBreak({}, 12_050)).cash).toBe('Cash: $120.50');
    expect(view(onBreak({}, 10_000, 20_050)).cash).toBe('Cash: $300.50 ($100.00 on you, $200.50 in your locker)');
  });

  it('offers $250, with the quota it brings, or says why not', () => {
    const button = (s: GameState) => view(s).button!;
    expect(button(onBreak({}, 10_000, 15_000))).toEqual({
      label: 'Pay $250', quota: 'Your next quota goes back to 500.', refusal: null,
    });
    expect(button(onBreak({}, 10_000, 14_999)).refusal).toBe('Not enough cash');
    const paid = pay(onBreak({}, 2 * DEED_PAYMENT_CENTS));
    expect(button(paid)).toEqual({
      label: 'Pay $250', quota: 'Your next quota is 500.', refusal: 'One payment between shifts',
    });
  });

  it("names the quota the coming shift's events make of it", () => {
    const greedy: GameState = { ...onBreak({}, DEED_PAYMENT_CENTS), activeEvents: ['corporate_greed'] };
    expect(view(greedy).button!.quota).toBe('Your next quota goes back to 600.');
    expect(pay(greedy).quota).toBe(600);
    expect(view(pay(greedy)).button!.quota).toBe('Your next quota is 600.');
  });

  it('the boss stalls in the break of the third payment; the two ways to finish stay until the run is won', () => {
    expect(view(onBreak({ payments: 2 })).boss).toBeNull();
    const third = pay(onBreak({ payments: 2 }, DEED_PAYMENT_CENTS));
    expect(view(third).boss).toEqual(STALL);
    const later = withCash(nextBreak(nextBreak(third)), DEED_PAYMENT_CENTS);
    expect(view(later).button!.refusal).toBeNull();
    // He can be paid now, so he no longer says to ask later.
    expect(view(later).boss).toEqual([STALL[1]]);
    expect(view(nextBreak(third)).boss).toEqual([STALL[1]]);
    expect(view(pay(later)).boss).toBeNull();
    expect(view(onBreak({ payments: 3, owner: 'stolen' })).boss).toBeNull();
  });

  it('once won says how and that every perk is on, and offers nothing', () => {
    const bought = view(onBreak({ payments: 4, owner: 'bought' }, 100_000));
    expect([bought.won, bought.button]).toEqual(['You bought the arcade. Every perk is on.', null]);
    const stolen = view(onBreak({ payments: 3, owner: 'stolen' }, 100_000));
    expect([stolen.won, stolen.button]).toEqual(['You stole the deed. Every perk is on.', null]);
    // The heist is over.
    expect(stolen.rows[2].perk).toBe('The first catch each shift brings no following guard');
    expect(view(onBreak({ payments: 3 })).won).toBeNull();
  });

  it('shows no part paid once the deed is stolen, as if money were owed', () => {
    expect(view(onBreak({ payments: 3, owner: 'stolen' })).paid).toBeNull();
    expect(view(onBreak({ payments: 4, owner: 'bought' })).paid).toBe('$1,000 of $1,000 paid');
  });

  it('says what a payment brought', () => {
    expect(deedPaidText(pay(onBreak({}, DEED_PAYMENT_CENTS))))
      .toBe('Payment 1 of 4 made. Your first 3 games each shift are free.');
    expect(deedPaidText(pay(onBreak({ payments: 2 }, DEED_PAYMENT_CENTS))))
      .toBe('Payment 3 of 4 made. The first catch each shift brings no following guard, and the heist opens.');
    expect(deedPaidText(pay(onBreak({ payments: 3 }, DEED_PAYMENT_CENTS))))
      .toBe('Payment 4 of 4 made. The arcade is yours.');
  });
});

describe('bossStallToast', () => {
  /** Whether each shift start on the way says it, over `shifts` shifts. */
  const starts = (state: GameState, shifts: number) => {
    const said: (string | null)[] = [];
    for (let i = 0; i < shifts; i++) {
      said.push(bossStallToast(start(state)));
      state = nextBreak(state);
    }
    return said;
  };

  it('comes at the start of the shift after the third payment, and never again that run', () => {
    const third = pay(onBreak({ payments: 2 }, DEED_PAYMENT_CENTS));
    // Not before the shift starts.
    expect(bossStallToast(third)).toBeNull();
    expect(starts(third, 4)).toEqual([STALL.join(' '), null, null, null]);
  });

  it('does not come after the other payments', () => {
    for (const payments of [0, 1, 3] as const) {
      expect(starts(pay(onBreak({ payments }, DEED_PAYMENT_CENTS)), 2)).toEqual([null, null]);
    }
  });

  it('comes again in a new run', () => {
    let state = dispatch(start(pay(onBreak({ payments: 2 }, DEED_PAYMENT_CENTS))), { type: 'START_RUN' }, () => 0.5);
    expect(bossStallToast(start(state))).toBeNull();
    for (let i = 0; i < 3; i++) state = pay(withCash(nextBreak(state), DEED_PAYMENT_CENTS));
    expect(starts(state, 2)).toEqual([STALL.join(' '), null]);
  });
});
