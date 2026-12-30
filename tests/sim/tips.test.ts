import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { createFence } from '../../src/sim/fence';
import { vaultDialsRefusal } from '../../src/sim/heist';
import { counterfeitRisk } from '../../src/sim/savings';
import {
  boughtTips, tipOffers, TIPS, TIPS_PER_SHIFT, tipsBoughtOrder, unknownTips, type TipId,
} from '../../src/sim/tips';
import type { GameState, PlayerState, ToolId } from '../../src/sim/types';

const playerId = LOCAL_PLAYER_ID;
const GENERAL: TipId[] = [
  'skimmer', 'wire_clippers', 'cabinet_key', 'toolkit', 'outfits', 'pockets', 'keycards', 'locker', 'counterfeits',
];
const HEIST: TipId[] = ['heist_lobby', 'heist_code', 'heist_getaway'];

const me = (state: GameState): PlayerState => state.players[playerId];

function withMe(state: GameState, patch: Partial<PlayerState>): GameState {
  return { ...state, players: { ...state.players, [playerId]: { ...me(state), ...patch } } };
}

/** A running shift with $100. */
const shift = (patch: Partial<PlayerState> = {}): GameState =>
  withMe({ ...createInitialState(() => 0.5), phase: 'shift' }, { cashCents: 10000, ...patch });

const buy = (state: GameState, tipId: TipId, guardSees = false): GameState =>
  dispatch(state, { type: 'FENCE_BUY', playerId, item: { kind: 'tip', tipId }, guardSees });

const nextShift = (state: GameState): GameState => ({
  ...dispatch({ ...state, phase: 'report' }, { type: 'NEXT_SHIFT' }, () => 0.5), phase: 'shift',
});

const ids = (tips: readonly { id: TipId }[]): TipId[] => tips.map(({ id }) => id);
const offered = (state: GameState): TipId[] => ids(tipOffers(state, playerId));

/** The third payment is the one that opens the heist. */
const heistOpen = (state: GameState): GameState => ({ ...state, deed: { ...state.deed, payments: 3 } });
const owned = (state: GameState): GameState => ({ ...state, deed: { ...state.deed, owner: 'stolen' } });

/** Buys whatever is offered, two a shift, until nothing is; the order it went in. */
function buyAll(start: GameState): { order: TipId[]; perShift: number[]; end: GameState } {
  const order: TipId[] = [];
  const perShift: number[] = [];
  let state = start;
  while (offered(state).length > 0) {
    let sold = 0;
    while (offered(state).length > 0) {
      const [id] = offered(state);
      state = buy(state, id);
      order.push(id);
      sold++;
    }
    perShift.push(sold);
    state = withMe(nextShift(state), { cashCents: 10000 });
  }
  return { order, perShift, end: state };
}

describe('the twelve tips', () => {
  it('come in their order, at their prices, the last three about the heist', () => {
    expect(TIPS.map(({ id, priceCents, heist }) => [id, priceCents, heist])).toEqual([
      ['skimmer', 200, false], ['wire_clippers', 300, false], ['cabinet_key', 200, false],
      ['toolkit', 200, false], ['outfits', 300, false], ['pockets', 300, false],
      ['keycards', 400, false], ['locker', 200, false], ['counterfeits', 300, false],
      ['heist_lobby', 500, true], ['heist_code', 500, true], ['heist_getaway', 500, true],
    ]);
  });

  it.each(TIPS.map((tip) => [tip.id, tip] as const))('%s is short, plain text', (_, { title, text }) => {
    expect(text.split(/\s+/).length).toBeLessThanOrEqual(60);
    expect(title.length).toBeGreaterThan(0);
    // No key to go stale when it is rebound, and no number that a balance change would make false.
    expect(`${title} ${text}`).not.toMatch(/[[\]\d$%]/);
  });

});

/** Each names the tips that say so: a rule changed here changes their text too. */
describe('the rules the tips rest on', () => {
  const holding = (tool: ToolId) => shift({ staff: { ...me(shift()).staff, heldTool: tool } });
  const clockOut = (state: GameState) => dispatch({ ...state, tickets: state.quota }, { type: 'CLOCK_OUT', playerId });
  const caught = (state: GameState) => dispatch(
    withMe(state, { wardrobe: { ...me(state).wardrobe, wantedOutfitsThisShift: ['default'] } }),
    { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId },
  );

  it('skimmer, wire_clippers: in hand at shift end they are taken, and a guard follows next shift', () => {
    for (const tool of ['skimmer', 'wireClippers'] as const) {
      const after = clockOut(holding(tool));
      expect(me(after).staff.heldTool, tool).toBeNull();
      expect(me(after).penalty.pendingNextShift, tool).toBe(true);
    }
  });

  it('cabinet_key, toolkit, locker: these two cost a fine unless put back; the locker does not count as back', () => {
    for (const tool of ['cabinetKey', 'toolkit'] as const) {
      expect(me(clockOut(holding(tool))).nextShiftDeductionCents, tool).toBeGreaterThan(0);
    }
    const stored = (tool: ToolId) => clockOut(shift({ locker: { ...me(shift()).locker, tool } }));
    expect(me(stored('toolkit')).nextShiftDeductionCents).toBeGreaterThan(0);
    // The one the locker tip names.
    expect(me(stored('skimmer')).nextShiftDeductionCents).toBe(0);
    expect(me(stored('skimmer')).penalty.pendingNextShift).toBe(false);
    expect(me(stored('skimmer')).locker.tool).toBe('skimmer');
  });

  it('counterfeits, locker: half the carried fakes go at shift end and all at a catch, but none from the locker', () => {
    const start = shift({
      pockets: { ...me(shift()).pockets, counterfeits: 1000 }, locker: { ...me(shift()).locker, counterfeits: 1000 },
    });
    for (const [after, carried] of [[clockOut(start), 500], [caught(start), 0]] as const) {
      expect([me(after).pockets.counterfeits, me(after).locker.counterfeits]).toEqual([carried, 1000]);
    }
  });

  it('counterfeits: paying up to half the price with them is safe, and more is not', () => {
    expect(counterfeitRisk(1000, 500)).toBe(0);
    expect(counterfeitRisk(1000, 501)).toBeGreaterThan(0);
  });

  it('keycards: a catch with one in your pocket brings a guard next shift', () => {
    const start = shift();
    const carrying = withMe(start, { pockets: { ...me(start).pockets, securityKeys: [{ shift: 1 }] } });
    expect(me(caught(carrying)).penalty.pendingNextShift).toBe(true);
    expect(me(caught(start)).penalty.pendingNextShift).toBe(false);
  });

  it('heist_lobby, heist_code: before the third payment the manager\'s safe has no vault code', () => {
    const crack = (state: GameState) => dispatch(state, { type: 'SAFE_CRACK', playerId }, () => 0.5).heist.code;
    const paid = (payments: 2 | 3) => crack({ ...shift(), deed: { ...shift().deed, payments } });
    expect(paid(2)).toBeNull();
    expect(paid(3)).toMatch(/^\d{4}$/);
  });

  it('heist_getaway: the last dial opens only for empty hands', () => {
    const atLast = (state: GameState) => {
      const open = heistOpen(state);
      return vaultDialsRefusal({ ...open, heist: { ...open.heist, dialsOpen: 2 } }, playerId);
    };
    expect(atLast(shift())).toBeNull();
    expect(atLast(holding('wireClippers'))).not.toBeNull();
  });
});

describe('what Dez offers', () => {
  it('offers the next two, and one fewer for each sold this shift', () => {
    expect(TIPS_PER_SHIFT).toBe(2);
    const start = shift();
    expect(offered(start)).toEqual(['skimmer', 'wire_clippers']);
    // Either one first; a third doesn't move up.
    expect(offered(buy(start, 'skimmer'))).toEqual(['wire_clippers']);
    expect(offered(buy(start, 'wire_clippers'))).toEqual(['skimmer']);
    const two = buy(buy(start, 'wire_clippers'), 'skimmer');
    expect(offered(two)).toEqual([]);
    expect(offered(nextShift(two))).toEqual(['cabinet_key', 'toolkit']);
  });

  it('offers what was left over again next shift', () => {
    expect(offered(nextShift(buy(shift(), 'wire_clippers')))).toEqual(['skimmer', 'cabinet_key']);
  });

  it('sells all twelve in six shifts, in list order while the heist is shut', () => {
    const { order, perShift, end } = buyAll(shift());
    expect(order).toEqual([...GENERAL, ...HEIST]);
    expect(perShift).toEqual([2, 2, 2, 2, 2, 2]);
    expect(boughtTips(end, playerId)).toEqual(TIPS);
    expect(unknownTips(end, playerId)).toEqual([]);
  });

  it('puts the heist tips first while the heist is open', () => {
    expect(buyAll(heistOpen(shift())).order).toEqual([...HEIST, ...GENERAL]);
    // Bought ones stay out, whenever it opens.
    expect(offered(heistOpen(nextShift(buy(shift(), 'skimmer'))))).toEqual(['heist_lobby', 'heist_code']);
  });

  it('has no heist tip for somebody who owns the arcade, but leaves the ones they bought', () => {
    const { order, end } = buyAll(owned(heistOpen(shift())));
    expect(order).toEqual(GENERAL);
    expect(unknownTips(end, playerId)).toEqual([]);
    const start = owned(shift());
    expect(buy(start, 'heist_lobby')).toBe(start);
    const knew = owned(nextShift(buy(heistOpen(shift()), 'heist_lobby')));
    expect(ids(boughtTips(knew, playerId))).toEqual(['heist_lobby']);
    expect(offered(knew)).toEqual(['skimmer', 'wire_clippers']);
  });

  it('has nothing for a player who is not there', () => {
    expect(tipOffers(shift(), 'nobody')).toEqual([]);
    expect(boughtTips(shift(), 'nobody')).toEqual([]);
  });
});

describe('buying a tip', () => {
  it('takes the price from carried cash, counts it as spent, and touches nothing else', () => {
    const start = shift();
    expect(buy(start, 'wire_clippers')).toEqual({
      ...withMe(start, {
        cashCents: 10000 - 300,
        tips: ['wire_clippers'],
        shiftStats: { ...me(start).shiftStats, cashSpentCents: 300 },
      }),
      fence: { ...start.fence, tipsSold: 1 },
    });
  });

  it('lists bought tips in the fixed order, and also in the order they were bought', () => {
    const state = buy(buy(shift(), 'wire_clippers'), 'skimmer');
    expect(ids(boughtTips(state, playerId))).toEqual(['skimmer', 'wire_clippers']);
    expect(ids(tipsBoughtOrder(state, playerId))).toEqual(['wire_clippers', 'skimmer']);
  });

  it('refuses a bought tip, one not on offer, and a third in one shift', () => {
    const start = shift();
    expect(buy(start, 'cabinet_key')).toBe(start);
    expect(buy(start, 'nonsense' as TipId)).toBe(start);
    const one = buy(start, 'skimmer');
    expect(buy(one, 'skimmer')).toBe(one);
    expect(buy(one, 'cabinet_key')).toBe(one);
    const two = buy(one, 'wire_clippers');
    for (const { id } of TIPS) expect(buy(two, id)).toBe(two);
  });

  it('takes carried cash only', () => {
    const poor = shift({ cashCents: 199, locker: { ...me(shift()).locker, cashCents: 5000 } });
    expect(buy(poor, 'skimmer')).toBe(poor);
    expect(me(buy(shift({ cashCents: 200 }), 'skimmer')).cashCents).toBe(0);
  });

  it('is refused while Dez won\'t deal, in a shakedown and outside a shift', () => {
    const start = shift();
    expect(buy(start, 'skimmer', true)).toBe(start);
    for (const state of [
      withMe(start, { wardrobe: { ...me(start).wardrobe, wantedOutfitsThisShift: ['default'] } }),
      withMe(start, { crime: { ...me(start).crime, shakedownActive: true } }),
      { ...start, phase: 'pre_shift' as const },
      { ...start, phase: 'report' as const },
    ]) expect(buy(state, 'skimmer')).toBe(state);
  });
});

describe('how long a tip lasts', () => {
  it('is kept over the shift, and gone in a new run', () => {
    const bought = buy(shift(), 'skimmer');
    const next = nextShift(bought);
    expect(ids(boughtTips(next, playerId))).toEqual(['skimmer']);
    expect(next.fence.tipsSold).toBeUndefined();
    const rerun = dispatch(next, { type: 'START_RUN' }, () => 0.5);
    expect(boughtTips(rerun, playerId)).toEqual([]);
    expect(offered(rerun)).toEqual(['skimmer', 'wire_clippers']);
  });

  it('adds no draw and no field to a fresh fence or player', () => {
    let draws = 0;
    const fence = createFence(() => (draws++, 0.5), ['default']);
    // The wallet's price, three outfits and their three prices.
    expect(draws).toBe(7);
    expect(fence).not.toHaveProperty('tipsSold');
    expect(me(createInitialState(() => 0.5))).not.toHaveProperty('tips');
    // Tips bought change none of the next shift's rolls.
    const count = (state: GameState) => {
      let n = 0;
      dispatch({ ...state, phase: 'report' }, { type: 'NEXT_SHIFT' }, () => (n++, 0.5));
      return n;
    };
    expect(count(buy(shift(), 'skimmer'))).toBe(count(shift()));
  });
});

it('names the prize cage, basement electrical room and both vault exits', () => {
  const words = TIPS.map(t => t.text).join(' ');
  expect(words).not.toMatch(/stockroom/i);
  for (const place of ['basement electrical room', 'basement prize cage', 'East stairs', 'fire exit']) expect(words).toContain(place);
});
