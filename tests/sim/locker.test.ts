import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { carriesContraband, hasValidSecurityKey } from '../../src/sim/contraband';
import { toolsOut } from '../../src/sim/equipment';
import { lockerBlockedReason, NOT_CARRYING_DISGUISE_REASON } from '../../src/sim/locker';
import type { DisguiseId, GameState, LockerItem, PlayerState, ToolId } from '../../src/sim/types';
import {
  carriedDisguises, DISGUISE_CARRY_REFUSAL, UNIFORM_FIRST_REASON, wearableDisguises,
} from '../../src/sim/wardrobe';
import { buildFenceView } from '../../src/ui/fenceModel';
import { withTool } from './testHelpers';

const playerId = LOCAL_PLAYER_ID;
const me = (s: GameState): PlayerState => s.players[playerId];
const patch = (s: GameState, p: Partial<PlayerState>): GameState =>
  ({ ...s, players: { [playerId]: { ...me(s), ...p } } });
const shift = (): GameState => ({ ...createInitialState(() => 0.5), phase: 'shift' });
const store = (s: GameState, item: LockerItem) => dispatch(s, { type: 'LOCKER_STORE', playerId, item });
const take = (s: GameState, item: LockerItem) => dispatch(s, { type: 'LOCKER_TAKE', playerId, item });
const hold = (s: GameState, tool: ToolId) => withTool(s, playerId, tool);
const TOOL: LockerItem = { kind: 'tool' };
const PLUSHIE: LockerItem = { kind: 'plushie' };
const wallet = (walletId: string): LockerItem => ({ kind: 'wallet', walletId });
const WALLETS = [{ id: 'wallet_1_0', cashCents: 500 }, { id: 'wallet_1_1', cashCents: 700 }];
const stocked = () => patch(shift(), { pockets: { wallets: [...WALLETS], plushies: 2, securityKeys: [], radios: 0 } });
/** One Mop stored, nothing in hand. */
const mopStored = () => store(hold(shift(), 'mop'), TOOL);

describe('locker storage', () => {
  it('starts empty', () => {
    expect(me(shift()).locker).toEqual({ tool: null, wallets: [], plushies: 0, disguises: [], securityKeys: [] });
  });

  it('stores and takes a tool, a wallet and a plushie', () => {
    let s = hold(stocked(), 'mop');
    s = store(store(store(s, TOOL), wallet('wallet_1_0')), PLUSHIE);
    expect(me(s).staff.heldTool).toBeNull();
    expect(me(s).locker).toEqual({ tool: 'mop', wallets: [WALLETS[0]], plushies: 1, disguises: [], securityKeys: [] });
    expect(me(s).pockets).toEqual({ wallets: [WALLETS[1]], plushies: 1, securityKeys: [], radios: 0 });
    s = take(take(take(s, TOOL), wallet('wallet_1_0')), PLUSHIE);
    expect(me(s).staff.heldTool).toBe('mop');
    expect(me(s).locker).toEqual({ tool: null, wallets: [], plushies: 0, disguises: [], securityKeys: [] });
    expect(me(s).pockets).toEqual({ wallets: [WALLETS[1], WALLETS[0]], plushies: 2, securityKeys: [], radios: 0 });
  });

  it('returns the same state for anything that is not there', () => {
    const s = shift();
    for (const item of [TOOL, PLUSHIE, wallet('nope')]) {
      expect(store(s, item)).toBe(s);
      expect(take(s, item)).toBe(s);
    }
  });

  it('holds one tool, and taking it needs empty hands', () => {
    const second = hold(mopStored(), 'toolkit');
    expect(store(second, TOOL)).toBe(second);
    expect(lockerBlockedReason(second, playerId, 'store', TOOL)).toBe('Your locker already holds the Mop');
    expect(take(second, TOOL)).toBe(second);
    expect(lockerBlockedReason(second, playerId, 'take', TOOL)).toBe('Put back the Toolkit first');
  });

  it('stores the Cabinet Key with no coin rule, and refuses glasses', () => {
    const s = hold(shift(), 'cabinetKey');
    expect(lockerBlockedReason(s, playerId, 'store', TOOL)).toBeNull();
    expect(me(store(s, TOOL)).locker.tool).toBe('cabinetKey');

    const glasses: GameState = {
      ...shift(),
      jobs: {
        list: [{ id: 'job_0', type: 'collect_glasses', target: 0, status: 'open', progress: 1 }],
        bonusAwarded: false,
        previousRepairSlots: [],
      },
    };
    expect(store(glasses, TOOL)).toBe(glasses);
    expect(lockerBlockedReason(glasses, playerId, 'store', TOOL)).toBe('Finish collecting the glasses first');
  });

  it('refuses a carried job item, with the next step named', () => {
    const soap: GameState = {
      ...shift(),
      jobs: {
        list: [{ id: 'job_0', type: 'refill_soap', target: 0, status: 'open', progress: 1 }],
        bonusAwarded: false,
        previousRepairSlots: [],
      },
    };
    expect(store(soap, TOOL)).toBe(soap);
    expect(lockerBlockedReason(soap, playerId, 'store', TOOL)).toBe('Refill the soap dispenser first');
  });

  it('a shakedown takes carried wallets and leaves the locker alone', () => {
    let s = store(store(hold(stocked(), 'mop'), TOOL), wallet('wallet_1_0'));
    s = hold(store(s, PLUSHIE), 'toolkit');
    const stored = me(s).locker;
    s = dispatch(s, { type: 'MARK_OUTFIT_WANTED', playerId });
    s = dispatch(s, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    expect(me(s).crime.shakedownActive).toBe(true);
    expect(me(s).staff.heldTool).toBeNull();
    expect(me(s).pockets.wallets).toEqual([]);
    expect(me(s).locker).toEqual(stored);
  });

  it('a stored tool still counts as not returned', () => {
    const s = hold(mopStored(), 'toolkit');
    expect(toolsOut(me(s))).toEqual(['toolkit', 'mop']);
    const ended = dispatch({ ...s, tickets: s.quota }, { type: 'CLOCK_OUT', playerId });
    expect(ended.phase).toBe('report');
    expect(ended.lastReport?.unreturnedTools).toEqual(['toolkit', 'mop']);
    expect(me(ended).nextShiftDeductionCents).toBe(200);
    expect(me(ended).staff.heldTool).toBeNull();
    expect(me(ended).locker.tool).toBeNull();
  });

  it('a shift that ends the run returns the stored tool and charges nothing', () => {
    const ended = dispatch({ ...mopStored(), tickets: 0 }, { type: 'TICK_TIMER', deltaSeconds: 100000 });
    expect(ended.phase).toBe('fired');
    expect(me(ended).locker.tool).toBeNull();
    expect(me(ended).nextShiftDeductionCents).toBe(0);
  });

  it('a stored tool cannot be taken from its home spot', () => {
    const s = mopStored();
    expect(dispatch(s, { type: 'TAKE_TOOL', playerId, tool: 'mop' })).toBe(s);
    expect(me(hold(s, 'toolkit')).staff.heldTool).toBe('toolkit');
  });

  it('wallets and plushies persist through NEXT_SHIFT and reset on START_RUN', () => {
    let s = store(store(stocked(), wallet('wallet_1_0')), PLUSHIE);
    s = dispatch({ ...s, tickets: s.quota }, { type: 'CLOCK_OUT', playerId });
    s = dispatch(s, { type: 'NEXT_SHIFT' });
    expect(me(s).locker).toEqual({ tool: null, wallets: [WALLETS[0]], plushies: 1, disguises: [], securityKeys: [] });
    expect(me(dispatch(s, { type: 'START_RUN' })).locker).toEqual({ tool: null, wallets: [], plushies: 0, disguises: [], securityKeys: [] });
  });

  it('works only during a shift, and never during a shakedown', () => {
    const base = store(stocked(), wallet('wallet_1_0'));
    const shakedown = patch(base, { crime: { ...me(base).crime, shakedownActive: true } });
    const others = (['pre_shift', 'report', 'fired'] as const).map((phase) => ({ ...base, phase }));
    for (const s of [shakedown, ...others]) {
      expect(store(s, PLUSHIE)).toBe(s);
      expect(take(s, wallet('wallet_1_0'))).toBe(s);
    }
  });
});

describe('locker keys', () => {
  const key = (n: number): LockerItem => ({ kind: 'key', shift: n });
  const withPocketKeys = (s: GameState, ...shifts: number[]) =>
    patch(s, { pockets: { ...me(s).pockets, securityKeys: shifts.map((n) => ({ shift: n })) } });

  it('the locker stores and takes keys; stored keys are not contraband', () => {
    let s = withPocketKeys(shift(), 1, 0, 1, 0, 1);
    expect(carriesContraband(me(s))).toBe(true);
    expect(lockerBlockedReason(s, playerId, 'store', key(1))).toBeNull();
    // Any number, valid or expired.
    for (const n of [1, 0, 1, 0, 1]) s = store(s, key(n));
    expect(me(s).pockets.securityKeys).toEqual([]);
    expect(me(s).locker.securityKeys).toEqual([1, 0, 1, 0, 1].map((n) => ({ shift: n })));
    expect(carriesContraband(me(s))).toBe(false);
    expect(hasValidSecurityKey(s, playerId)).toBe(false);
    expect(store(s, key(1))).toBe(s);

    expect(lockerBlockedReason(s, playerId, 'take', key(0))).toBeNull();
    const taken = take(s, key(0));
    expect(me(taken).pockets.securityKeys).toEqual([{ shift: 0 }]);
    expect(me(taken).locker.securityKeys).toEqual([1, 1, 0, 1].map((n) => ({ shift: n })));
    expect(carriesContraband(me(taken))).toBe(true);
    expect(take(s, key(7))).toBe(s);
    // A key does not need empty hands.
    expect(me(take(hold(s, 'mop'), key(1))).pockets.securityKeys).toEqual([{ shift: 1 }]);
  });

  it('keys move only during a shift, and never during a shakedown', () => {
    const base = withPocketKeys(shift(), 1);
    const shakedown = patch(base, { crime: { ...me(base).crime, shakedownActive: true } });
    for (const s of [shakedown, { ...base, phase: 'pre_shift' as const }]) expect(store(s, key(1))).toBe(s);
  });
});

describe('locker disguises', () => {
  const disguise = (disguiseId: DisguiseId): LockerItem => ({ kind: 'disguise', disguiseId });
  const equip = (s: GameState, disguiseId: DisguiseId) =>
    dispatch(s, { type: 'EQUIP_DISGUISE', playerId, disguiseId });
  /** Owns the chef outfit (carried) and the trench coat (in the locker). */
  const owning = (): GameState => {
    const s = shift();
    return patch(s, {
      wardrobe: { ...me(s).wardrobe, unlocked: ['default', 'chef_hat', 'trench_coat'] },
      locker: { ...me(s).locker, disguises: ['trench_coat'] },
    });
  };

  /** As `owning`, with the neon tracksuit carried too: two on you, one in the locker. */
  const owningTwoCarried = (): GameState => {
    const s = owning();
    return patch(s, {
      wardrobe: { ...me(s).wardrobe, unlocked: ['default', 'chef_hat', 'trench_coat', 'neon_shades'] },
    });
  };

  it('stores a carried disguise unless it is worn, and takes one only below two carried', () => {
    const s = owningTwoCarried();
    expect(carriedDisguises(me(s))).toEqual(['chef_hat', 'neon_shades']);
    // Taking a third needs a carried one put away first.
    expect(lockerBlockedReason(s, playerId, 'take', disguise('trench_coat'))).toBe(DISGUISE_CARRY_REFUSAL);
    expect(take(s, disguise('trench_coat'))).toBe(s);
    // Wearing it: change back first.
    const worn = equip(s, 'chef_hat');
    expect(lockerBlockedReason(worn, playerId, 'store', disguise('chef_hat'))).toBe(UNIFORM_FIRST_REASON);
    expect(store(worn, disguise('chef_hat'))).toBe(worn);
    // Only a carried one can be stored: not the locker's own, one not owned, or the uniform.
    for (const id of ['trench_coat', 'mascot_head', 'default'] as const) {
      expect(lockerBlockedReason(s, playerId, 'store', disguise(id))).toBe(NOT_CARRYING_DISGUISE_REASON);
      expect(store(s, disguise(id))).toBe(s);
    }

    expect(lockerBlockedReason(s, playerId, 'store', disguise('chef_hat'))).toBeNull();
    const stored = store(s, disguise('chef_hat'));
    expect(me(stored).locker.disguises).toEqual(['trench_coat', 'chef_hat']);
    expect(me(stored).wardrobe.unlocked).toEqual(me(s).wardrobe.unlocked);
    expect(carriedDisguises(me(stored))).toEqual(['neon_shades']);

    expect(lockerBlockedReason(stored, playerId, 'take', disguise('trench_coat'))).toBeNull();
    const taken = take(stored, disguise('trench_coat'));
    expect(me(taken).locker.disguises).toEqual(['chef_hat']);
    expect(carriedDisguises(me(taken))).toEqual(['trench_coat', 'neon_shades']);
    expect(take(taken, disguise('chef_hat'))).toBe(taken);
    // Not in the locker: nothing to take.
    expect(take(stored, disguise('neon_shades'))).toBe(stored);
  });

  it('wearing one disguise and carrying another', () => {
    const s = equip(owningTwoCarried(), 'neon_shades');
    expect(me(s).wardrobe.equipped).toBe('neon_shades');
    expect(wearableDisguises(me(s))).toEqual(['default', 'chef_hat', 'neon_shades']);
    // The worn one stays on; the other goes in without changing.
    expect(lockerBlockedReason(s, playerId, 'store', disguise('neon_shades'))).toBe(UNIFORM_FIRST_REASON);
    expect(store(s, disguise('neon_shades'))).toBe(s);
    expect(lockerBlockedReason(s, playerId, 'store', disguise('chef_hat'))).toBeNull();
    const stored = store(s, disguise('chef_hat'));
    expect(me(stored).locker.disguises).toEqual(['trench_coat', 'chef_hat']);
    expect(me(stored).wardrobe.equipped).toBe('neon_shades');
    // In the locker, it cannot be put on.
    expect(equip(stored, 'chef_hat')).toBe(stored);
  });

  it('the claw, Dez and the locker refuse a third with the two-disguise text', () => {
    const base = owningTwoCarried();
    const s: GameState = {
      ...patch(base, { cashCents: 5000 }),
      tickets: 2000,
      fence: { walletPriceCents: 750, stock: [{ disguiseId: 'mascot_head', priceCents: 1950 }], cardSold: false },
    };
    for (const state of [s, equip(s, 'chef_hat')]) {
      expect(dispatch(state, { type: 'CLAW_PAY_TICKETS', playerId })).toBe(state);
      expect(dispatch(state, {
        type: 'FENCE_BUY', playerId, item: { kind: 'disguise', disguiseId: 'mascot_head' }, guardSees: false,
      })).toBe(state);
      expect(take(state, disguise('trench_coat'))).toBe(state);
      expect(lockerBlockedReason(state, playerId, 'take', disguise('trench_coat'))).toBe(DISGUISE_CARRY_REFUSAL);
      expect(buildFenceView(state, playerId, false).buy[0]).toMatchObject({
        key: 'mascot_head', enabled: false, reason: DISGUISE_CARRY_REFUSAL,
      });
    }
  });

  it('a shakedown leaves locker disguises alone; START_RUN empties the locker', () => {
    let s = owning();
    s = dispatch(s, { type: 'MARK_OUTFIT_WANTED', playerId });
    s = dispatch(s, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    expect(me(s).crime.shakedownActive).toBe(true);
    expect(me(s).locker.disguises).toEqual(['trench_coat']);
    expect(me(s).wardrobe.unlocked).toEqual(['default', 'chef_hat', 'trench_coat']);
    const next = dispatch(dispatch({ ...owning(), tickets: s.quota }, { type: 'CLOCK_OUT', playerId }), { type: 'NEXT_SHIFT' });
    expect(me(next).locker.disguises).toEqual(['trench_coat']);
    expect(me(dispatch(next, { type: 'START_RUN' })).locker.disguises).toEqual([]);
    // A run that ends forgets the outfits, so the locker forgets them too.
    const fired = dispatch({ ...owning(), tickets: 0 }, { type: 'TICK_TIMER', deltaSeconds: 100000 });
    expect(fired.phase).toBe('fired');
    expect(me(fired).locker.disguises).toEqual([]);
  });

  it('wanted flags stay per outfit across a store and take', () => {
    let s = equip(owning(), 'chef_hat');
    s = dispatch(s, { type: 'MARK_OUTFIT_WANTED', playerId });
    s = equip(s, 'default');
    s = store(s, disguise('chef_hat'));
    expect(me(s).locker.disguises).toEqual(['trench_coat', 'chef_hat']);
    expect(me(s).wardrobe.wantedOutfitsThisShift).toEqual(['chef_hat']);
    s = take(s, disguise('trench_coat'));
    expect(me(s).locker.disguises).toEqual(['chef_hat']);
    s = equip(s, 'trench_coat');
    expect(me(s).wardrobe.wantedOutfitsThisShift).toEqual(['chef_hat']);
    s = equip(s, 'default');
    s = store(s, disguise('trench_coat'));
    s = take(s, disguise('chef_hat'));
    expect(me(s).locker.disguises).toEqual(['trench_coat']);
    s = equip(s, 'chef_hat');
    expect(me(s).wardrobe.equipped).toBe('chef_hat');
    expect(me(s).wardrobe.wantedOutfitsThisShift).toEqual(['chef_hat']);
  });

  it('disguise moves work only during a shift, and never during a shakedown', () => {
    const base = owning();
    const shakedown = patch(base, { crime: { ...me(base).crime, shakedownActive: true } });
    for (const s of [shakedown, { ...base, phase: 'pre_shift' as const }]) {
      expect(store(s, disguise('chef_hat'))).toBe(s);
      expect(take(s, disguise('trench_coat'))).toBe(s);
    }
  });
});
