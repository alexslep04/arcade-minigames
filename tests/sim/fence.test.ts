import { describe, expect, it } from 'vitest';
import {
  CLAW_MACHINE_TICKET_COST,
  CLAW_PLUSHIE_REFUND,
  COUNTERFEIT_BATCHES,
  COUNTERFEITS_PER_SHIFT,
  CUSTOMER_NPC_COUNT,
  FENCE_CARD_PRICE_CENTS,
  FENCE_DISGUISE_STOCK_SIZE,
  KEY_PRICE_EXPIRED_CENTS,
  KEY_PRICE_VALID_CENTS,
  LOCAL_PLAYER_ID,
  PLUSHIE_PRICE_CENTS,
  WALLET_SALE_PRICE_CENTS,
} from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { counterfeitRefusal, createFence, DISGUISE_PRICE_RANGES, fenceRefusal, fenceStock } from '../../src/sim/fence';
import { carriedDisguises, DISGUISES } from '../../src/sim/wardrobe';
import type { Action, DisguiseId, GameState, PlayerState, Wallet } from '../../src/sim/types';

const playerId = LOCAL_PLAYER_ID;
const ALL_IDS = Object.keys(DISGUISES) as DisguiseId[];

/** mulberry32 */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const me = (state: GameState): PlayerState => state.players[playerId];

function withMe(state: GameState, patch: Partial<PlayerState>): GameState {
  return { ...state, players: { ...state.players, [playerId]: { ...me(state), ...patch } } };
}

const WALLETS: Wallet[] = [
  { id: 'wallet_1_0', cashCents: 450 },
  { id: 'wallet_1_1', cashCents: 900 },
];

/** A running shift with $100, two wallets, one plushie and a known stock. */
function shift(): GameState {
  const base = createInitialState(seeded(1));
  return withMe(
    {
      ...base,
      phase: 'shift',
      fence: {
        walletPriceCents: 750,
        stock: [
          { disguiseId: 'chef_hat', priceCents: 850 },
          { disguiseId: 'mascot_head', priceCents: 1950 },
        ],
        cardSold: false, counterfeitsSold: 0,
      },
    },
    { cashCents: 10000, pockets: { wallets: WALLETS, plushies: 1, securityKeys: [], radios: 0, counterfeits: 0 } },
  );
}

const sellWallet = (state: GameState, walletId: string, guardSees = false) =>
  dispatch(state, { type: 'FENCE_SELL', playerId, item: { kind: 'wallet', walletId }, guardSees });
const sellPlushie = (state: GameState) =>
  dispatch(state, { type: 'FENCE_SELL', playerId, item: { kind: 'plushie' }, guardSees: false });
const buyDisguise = (state: GameState, disguiseId: DisguiseId) =>
  dispatch(state, { type: 'FENCE_BUY', playerId, item: { kind: 'disguise', disguiseId }, guardSees: false });
const buyCard = (state: GameState) =>
  dispatch(state, { type: 'FENCE_BUY', playerId, item: { kind: 'card' }, guardSees: false });

describe('createFence', () => {
  const rolls = Array.from({ length: 500 }, (_, seed) => createFence(seeded(seed), ['default']));

  it('stocks 3 distinct locked disguises inside their price ranges, in 50¢ steps', () => {
    expect(FENCE_DISGUISE_STOCK_SIZE).toBe(3);
    expect(DISGUISE_PRICE_RANGES).toEqual({
      tourist_shirt: [800, 1100], chef_hat: [800, 1100],
      neon_shades: [1200, 1500], fake_mustache: [1200, 1500],
      trench_coat: [1600, 2000], mascot_head: [1600, 2000],
    });
    const seen = new Set<string>();
    for (const { stock, cardSold } of rolls) {
      expect(cardSold).toBe(false);
      expect(stock).toHaveLength(3);
      expect(new Set(stock.map((s) => s.disguiseId)).size).toBe(3);
      for (const { disguiseId, priceCents } of stock) {
        expect(disguiseId).not.toBe('default');
        const [min, max] = DISGUISE_PRICE_RANGES[disguiseId as Exclude<DisguiseId, 'default'>];
        expect(priceCents).toBeGreaterThanOrEqual(min);
        expect(priceCents).toBeLessThanOrEqual(max);
        expect(priceCents % 50).toBe(0);
        seen.add(`${disguiseId}:${priceCents}`);
      }
    }
    // Both ends of a range are reachable.
    expect(seen).toContain('chef_hat:800');
    expect(seen).toContain('chef_hat:1100');
  });

  it('stocks fewer when fewer are locked, and none when all are owned', () => {
    const two = createFence(seeded(2), ALL_IDS.filter((id) => id !== 'chef_hat' && id !== 'mascot_head'));
    expect(two.stock.map((s) => s.disguiseId).sort()).toEqual(['chef_hat', 'mascot_head']);
    expect(createFence(seeded(2), ALL_IDS).stock).toEqual([]);
  });

  it('fixes one wallet price per shift between $6 and $12', () => {
    expect(WALLET_SALE_PRICE_CENTS).toEqual([600, 1200]);
    expect(createFence(() => 0, ['default']).walletPriceCents).toBe(600);
    expect(createFence(() => 0.999999, ['default']).walletPriceCents).toBe(1200);
    for (const { walletPriceCents } of rolls) {
      expect(Number.isInteger(walletPriceCents)).toBe(true);
      expect(walletPriceCents).toBeGreaterThanOrEqual(600);
      expect(walletPriceCents).toBeLessThanOrEqual(1200);
    }
  });

  /** `build`'s fence must come from its very last draws. */
  /** The purses take the last 3 × CUSTOMER_NPC_COUNT draws; the fence comes just before them. */
  function expectFenceDrawnBeforePurses(build: (rng: () => number) => GameState, unlocked: DisguiseId[]) {
    const values: number[] = [];
    const source = seeded(9);
    const state = build(() => (values.push(source()), values[values.length - 1]));
    let count = 0;
    createFence(() => (++count, 0.5), unlocked);
    const purseDraws = 3 * CUSTOMER_NPC_COUNT;
    const tail = values.slice(-(count + purseDraws), -purseDraws);
    expect(tail).toHaveLength(count);
    expect(state.fence).toEqual(createFence(() => tail.shift()!, unlocked));
  }

  it('the fence is drawn just before the purses, for the wardrobe going into the shift', () => {
    expectFenceDrawnBeforePurses((rng) => createInitialState(rng), ['default']);
    const unlocked = ALL_IDS.filter((id) => id !== 'neon_shades');
    const first = createInitialState(seeded(1));
    const report = withMe(
      { ...first, phase: 'report' },
      { wardrobe: { ...me(first).wardrobe, unlocked } },
    );
    expectFenceDrawnBeforePurses((rng) => dispatch(report, { type: 'NEXT_SHIFT' }, rng), unlocked);
  });
});

describe('selling', () => {
  it('selling a wallet pays the shift price as clean cash', () => {
    const start = shift();
    const next = sellWallet(start, 'wallet_1_1');
    expect(me(next).cashCents).toBe(me(start).cashCents + 750);
    expect(me(next).crime.stolenCashCents).toBe(0);
    expect(me(next).pockets).toEqual({ wallets: [WALLETS[0]], plushies: 1, securityKeys: [], radios: 0, counterfeits: 0 });
    expect(sellWallet(next, 'wallet_1_1')).toBe(next);
  });

  it('selling a plushie pays $2 and removes one', () => {
    expect(PLUSHIE_PRICE_CENTS).toBe(200);
    const start = shift();
    const next = sellPlushie(start);
    expect(me(next).cashCents).toBe(me(start).cashCents + 200);
    expect(me(next).pockets).toEqual({ wallets: WALLETS, plushies: 0, securityKeys: [], radios: 0, counterfeits: 0 });
    expect(sellPlushie(next)).toBe(next);
  });
});

describe('selling keys', () => {
  const sellKey = (state: GameState, keyShift: number, guardSees = false) =>
    dispatch(state, { type: 'FENCE_SELL', playerId, item: { kind: 'key', shift: keyShift }, guardSees });
  /** Shift 3, with a valid key and an expired one in pockets and one in the locker. */
  const keyed = (): GameState => {
    const base = { ...shift(), shift: 3 };
    return withMe(base, {
      pockets: { ...me(base).pockets, securityKeys: [{ shift: 2 }, { shift: 3 }] },
      locker: { ...me(base).locker, securityKeys: [{ shift: 3 }] },
    });
  };

  it('Dez pays $2.00 for a valid key and $1.00 for an expired one', () => {
    expect(KEY_PRICE_VALID_CENTS).toBe(200);
    expect(KEY_PRICE_EXPIRED_CENTS).toBe(100);
    const start = keyed();
    const valid = sellKey(start, 3);
    expect(me(valid).cashCents).toBe(10000 + 200);
    expect(me(valid).crime.stolenCashCents).toBe(0);
    expect(me(valid).pockets.securityKeys).toEqual([{ shift: 2 }]);
    // Only pocket keys sell; the locker's stays put.
    expect(sellKey(valid, 3)).toBe(valid);
    const expired = sellKey(valid, 2);
    expect(me(expired).cashCents).toBe(10000 + 300);
    expect(me(expired).pockets.securityKeys).toEqual([]);
    expect(me(expired).locker.securityKeys).toEqual([{ shift: 3 }]);
    expect(sellKey(start, 3, true)).toBe(start);
  });

  it('still will not buy the Skimmer', () => {
    const holding = withMe(shift(), { staff: { ...me(shift()).staff, heldTool: 'skimmer' } });
    const offer = { type: 'FENCE_SELL', playerId, item: { kind: 'tool', tool: 'skimmer' }, guardSees: false };
    expect(dispatch(holding, offer as unknown as Action)).toBe(holding);
  });
});

describe('buying', () => {
  it('buying a disguise unlocks it, charges cash and does not equip it', () => {
    const start = shift();
    const next = buyDisguise(start, 'chef_hat');
    expect(me(next).wardrobe.unlocked).toEqual(['default', 'chef_hat']);
    expect(me(next).wardrobe.equipped).toBe('default');
    expect(me(next).cashCents).toBe(10000 - 850);
    expect(me(next).shiftStats.cashSpentCents).toBe(850);
    expect(fenceStock(next, playerId).map((s) => s.disguiseId)).toEqual(['mascot_head']);
    expect(buyDisguise(next, 'chef_hat')).toBe(next);
    expect(buyDisguise(start, 'trench_coat')).toBe(start);
  });

  it('stock hides and refuses a disguise won from the claw', () => {
    // The claw picks among the locked ids in DISGUISES order; chef_hat is third.
    const paid = dispatch({ ...shift(), tickets: 150 }, { type: 'CLAW_PAY_TICKETS', playerId });
    const won = dispatch(paid, { type: 'CLAW_WIN_PRIZE', playerId }, () => 2 / 6);
    expect(me(won).wardrobe.unlocked).toEqual(['default', 'chef_hat']);
    expect(fenceStock(won, playerId)).toEqual([{ disguiseId: 'mascot_head', priceCents: 1950 }]);
    expect(buyDisguise(won, 'chef_hat')).toBe(won);
  });

  it('sells one Override Card per shift, and again next shift', () => {
    expect(FENCE_CARD_PRICE_CENTS).toBe(1000);
    const start = shift();
    const next = buyCard(start);
    expect(me(next).staff.overrideCards).toBe(1);
    expect(me(next).cashCents).toBe(9000);
    expect(me(next).shiftStats.cashSpentCents).toBe(1000);
    expect(next.fence.cardSold).toBe(true);
    expect(buyCard(next)).toBe(next);

    const after = dispatch({ ...next, phase: 'report' }, { type: 'NEXT_SHIFT' }, seeded(5));
    expect(after.fence.cardSold).toBe(false);
    const again = buyCard({ ...after, phase: 'shift' });
    expect(me(again).staff.overrideCards).toBe(2);
  });

  it('FENCE_BUY of a disguise refuses while two are carried; the card still sells', () => {
    const carrying = withMe(shift(), {
      wardrobe: { ...me(shift()).wardrobe, unlocked: ['default', 'trench_coat', 'neon_shades'] },
    });
    expect(buyDisguise(carrying, 'chef_hat')).toBe(carrying);
    const worn = withMe(carrying, { wardrobe: { ...me(carrying).wardrobe, equipped: 'trench_coat' } });
    expect(buyDisguise(worn, 'chef_hat')).toBe(worn);
    expect(me(buyCard(carrying)).staff.overrideCards).toBe(1);
    // One in the locker is not carried, so Dez sells.
    const stored = withMe(carrying, { locker: { ...me(carrying).locker, disguises: ['trench_coat'] } });
    const bought = buyDisguise(stored, 'chef_hat');
    expect(me(bought).wardrobe.unlocked).toEqual(['default', 'trench_coat', 'neon_shades', 'chef_hat']);
    expect(carriedDisguises(me(bought))).toEqual(['neon_shades', 'chef_hat']);
    // Two on you again: the next disguise waits until one is stored.
    expect(buyDisguise(bought, 'mascot_head')).toBe(bought);
  });

  it('refuses when the player is short of cash', () => {
    const poor = withMe(shift(), { cashCents: 849 });
    expect(buyDisguise(poor, 'chef_hat')).toBe(poor);
    expect(buyCard(poor)).toBe(poor);
    const exact = withMe(shift(), { cashCents: 850 });
    expect(me(buyDisguise(exact, 'chef_hat')).cashCents).toBe(0);
  });
});

describe('refusal', () => {
  const ACTIONS: Action[] = [
    { type: 'FENCE_SELL', playerId, item: { kind: 'wallet', walletId: 'wallet_1_0' }, guardSees: false },
    { type: 'FENCE_SELL', playerId, item: { kind: 'plushie' }, guardSees: false },
    { type: 'FENCE_BUY', playerId, item: { kind: 'disguise', disguiseId: 'chef_hat' }, guardSees: false },
    { type: 'FENCE_BUY', playerId, item: { kind: 'card' }, guardSees: false },
    { type: 'FENCE_BUY', playerId, item: { kind: 'counterfeits', count: 500 }, guardSees: false },
  ];
  const wanted = (outfit: DisguiseId) => withMe(shift(), {
    wardrobe: { ...me(shift()).wardrobe, wantedOutfitsThisShift: [outfit] },
  });

  it('wanted outfit refuses', () => {
    const state = wanted('default');
    expect(fenceRefusal(me(state), false)).toBe("Not now — you're hot.");
    for (const action of ACTIONS) expect(dispatch(state, action)).toBe(state);
  });

  it('only the outfit worn now counts', () => {
    const state = wanted('trench_coat');
    expect(fenceRefusal(me(state), false)).toBeNull();
    for (const action of ACTIONS) expect(dispatch(state, action)).not.toBe(state);
  });

  it('guardSees refuses', () => {
    const state = shift();
    expect(fenceRefusal(me(state), true)).toBe("Not now — you're hot.");
    for (const action of ACTIONS) {
      expect(dispatch(state, { ...action, guardSees: true } as Action)).toBe(state);
    }
  });

  it('does nothing outside a shift or during a shakedown', () => {
    const start = shift();
    const blocked: GameState[] = [
      { ...start, phase: 'pre_shift' },
      { ...start, phase: 'report' },
      { ...start, phase: 'fired' },
      withMe(start, { crime: { ...me(start).crime, shakedownActive: true } }),
    ];
    for (const action of ACTIONS) {
      for (const state of blocked) expect(dispatch(state, action)).toBe(state);
      expect(dispatch(start, { ...action, playerId: 'nobody' } as Action)).toBe(start);
    }
  });
});

describe('plushies', () => {
  it('a claw win with every disguise owned gives 75 tickets and a plushie', () => {
    expect(CLAW_PLUSHIE_REFUND).toBe(75);
    const start = withMe({ ...shift(), tickets: 150 }, {
      wardrobe: { ...me(shift()).wardrobe, unlocked: ALL_IDS },
      // All in the locker, so none is carried and the claw plays.
      locker: { ...me(shift()).locker, disguises: ALL_IDS.filter((id) => id !== 'default') },
    });
    const paid = dispatch(start, { type: 'CLAW_PAY_TICKETS', playerId });
    const won = dispatch(paid, { type: 'CLAW_WIN_PRIZE', playerId });
    expect(won.tickets).toBe(75);
    expect(me(won).pockets).toEqual({ wallets: WALLETS, plushies: 2, securityKeys: [], radios: 0, counterfeits: 0 });
    expect(me(paid).pockets.plushies).toBe(1);
  });
});

describe('counterfeit tickets', () => {
  const buyFakes = (state: GameState, count: number) =>
    dispatch(state, { type: 'FENCE_BUY', playerId, item: { kind: 'counterfeits', count }, guardSees: false });

  it('sells 500 for $5 and 1,000 for $10 into the pockets, and touches nothing else', () => {
    expect(COUNTERFEIT_BATCHES).toEqual([{ count: 500, priceCents: 500 }, { count: 1000, priceCents: 1000 }]);
    const start = shift();
    for (const { count, priceCents } of COUNTERFEIT_BATCHES) {
      expect(buyFakes(start, count)).toEqual({
        ...withMe(start, {
          cashCents: 10000 - priceCents,
          pockets: { ...me(start).pockets, counterfeits: count },
          shiftStats: { ...me(start).shiftStats, cashSpentCents: priceCents },
        }),
        fence: { ...start.fence, counterfeitsSold: count },
      });
    }
  });

  it('sells only whole batches, for cash in hand', () => {
    const start = shift();
    for (const count of [0, 1, 250, 499, 1500, 2000, -500, NaN]) expect(buyFakes(start, count)).toBe(start);
    const poor = withMe(start, { cashCents: 499, locker: { ...me(start).locker, cashCents: 5000 } });
    expect(buyFakes(poor, 500)).toBe(poor);
    expect(me(buyFakes(withMe(start, { cashCents: 500 }), 500)).cashCents).toBe(0);
  });

  it('stops at 2,000 a shift, says what is left, and starts again next shift', () => {
    expect(COUNTERFEITS_PER_SHIFT).toBe(2000);
    let state = buyFakes(buyFakes(shift(), 1000), 500);
    expect(counterfeitRefusal(state.fence, 1000)).toBe('Only 500 left today');
    expect(counterfeitRefusal(state.fence, 500)).toBeNull();
    expect(buyFakes(state, 1000)).toBe(state);
    // Storing them does not make room for more.
    state = dispatch(state, { type: 'LOCKER_STORE', playerId, item: { kind: 'counterfeits', count: 1500 } });
    expect(buyFakes(state, 1000)).toBe(state);
    state = buyFakes(state, 500);
    expect(state.fence.counterfeitsSold).toBe(2000);
    for (const { count } of COUNTERFEIT_BATCHES) {
      expect(counterfeitRefusal(state.fence, count)).toBe('Sold out');
      expect(buyFakes(state, count)).toBe(state);
    }

    const after = dispatch({ ...state, phase: 'report' }, { type: 'NEXT_SHIFT' }, seeded(5));
    expect(after.fence.counterfeitsSold).toBe(0);
    expect(buyFakes({ ...after, phase: 'shift' }, 1000).fence.counterfeitsSold).toBe(1000);
  });

  it('sells them to a player whose hands are full of disguises', () => {
    const start = shift();
    const carrying = withMe(start, {
      wardrobe: { ...me(start).wardrobe, unlocked: ['default', 'trench_coat', 'neon_shades'] },
    });
    expect(me(buyFakes(carrying, 500)).pockets.counterfeits).toBe(500);
  });

  it('never stand in for tickets at the Prize Claw or the quota', () => {
    const atClaw = buyFakes({ ...shift(), tickets: CLAW_MACHINE_TICKET_COST - 1 }, 1000);
    expect([atClaw.tickets, me(atClaw).pockets.counterfeits]).toEqual([CLAW_MACHINE_TICKET_COST - 1, 1000]);
    expect(dispatch(atClaw, { type: 'CLAW_PAY_TICKETS', playerId })).toBe(atClaw);

    const start = shift();
    const short = buyFakes({ ...start, tickets: start.quota - 1 }, 1000);
    expect([short.tickets, me(short).pockets.counterfeits]).toEqual([start.quota - 1, 1000]);
    expect(me(short).shiftStats.ticketsEarned).toBe(me(start).shiftStats.ticketsEarned);
    expect(dispatch(short, { type: 'CLOCK_OUT', playerId }).phase).toBe('fired');
    expect(dispatch({ ...short, tickets: short.quota }, { type: 'CLOCK_OUT', playerId }).phase).toBe('report');
  });
});
