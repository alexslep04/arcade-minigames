import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { toolsOut } from '../../src/sim/equipment';
import { lockerBlockedReason } from '../../src/sim/locker';
import type { GameState, LockerItem, PlayerState, ToolId } from '../../src/sim/types';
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
const stocked = () => patch(shift(), { pockets: { wallets: [...WALLETS], plushies: 2 } });
/** One Mop stored, nothing in hand. */
const mopStored = () => store(hold(shift(), 'mop'), TOOL);

describe('locker storage', () => {
  it('starts empty', () => {
    expect(me(shift()).locker).toEqual({ tool: null, wallets: [], plushies: 0 });
  });

  it('stores and takes a tool, a wallet and a plushie', () => {
    let s = hold(stocked(), 'mop');
    s = store(store(store(s, TOOL), wallet('wallet_1_0')), PLUSHIE);
    expect(me(s).staff.heldTool).toBeNull();
    expect(me(s).locker).toEqual({ tool: 'mop', wallets: [WALLETS[0]], plushies: 1 });
    expect(me(s).pockets).toEqual({ wallets: [WALLETS[1]], plushies: 1 });
    s = take(take(take(s, TOOL), wallet('wallet_1_0')), PLUSHIE);
    expect(me(s).staff.heldTool).toBe('mop');
    expect(me(s).locker).toEqual({ tool: null, wallets: [], plushies: 0 });
    expect(me(s).pockets).toEqual({ wallets: [WALLETS[1], WALLETS[0]], plushies: 2 });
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

  it('refuses the key while it has coins, and refuses glasses', () => {
    let s = hold(shift(), 'cabinetKey');
    s = patch(s, { staff: { ...me(s).staff, jobCashCents: 200 } });
    expect(store(s, TOOL)).toBe(s);
    expect(lockerBlockedReason(s, playerId, 'store', TOOL)).toBe('Hand the coins to the manager first');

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
    expect(me(s).locker).toEqual({ tool: null, wallets: [WALLETS[0]], plushies: 1 });
    expect(me(dispatch(s, { type: 'START_RUN' })).locker).toEqual({ tool: null, wallets: [], plushies: 0 });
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
