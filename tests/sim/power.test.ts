import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { restorePowerJob } from '../../src/sim/jobs';
import { createPowerState, DARK_ACTIONS, isPowerOut, refusedInTheDark } from '../../src/sim/power';
import type { Action, GameState, PlayerState, PowerState } from '../../src/sim/types';
import { withTool } from './testHelpers';

const playerId = LOCAL_PLAYER_ID;
const LIT: PowerState = { outage: false, powerCut: false, camerasDown: false, camerasCut: false };

const POWER_CUT: Action = { type: 'POWER_CUT', playerId };
const CAMERA_CUT: Action = { type: 'CAMERA_CUT', playerId };
const POWER_RESTORED: Action = { type: 'POWER_RESTORED' };
const CAMERAS_RESTORED: Action = { type: 'CAMERAS_RESTORED' };

const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const me = (s: GameState): PlayerState => s.players[playerId];
const patch = (s: GameState, p: Partial<PlayerState>): GameState =>
  ({ ...s, players: { ...s.players, [playerId]: { ...me(s), ...p } } });
const act = (s: GameState, action: Action) => dispatch(s, action, () => 0.5);
const wanted = (s: GameState) => me(s).wardrobe.wantedOutfitsThisShift;

/** In a shift, with money and tickets for everything. */
const shift = (): GameState => ({
  ...patch(createInitialState(() => 0.5), { cashCents: 10_000 }), phase: 'shift', tickets: 1_000,
});
const withClippers = (s = shift()) => withTool(s, playerId, 'wireClippers');
const dark = () => act(withClippers(), POWER_CUT);

describe('V4F power: the two cuts', () => {
  it('POWER_CUT needs the clippers in hand, a shift and no shakedown, and works once a shift', () => {
    const ready = withClippers();
    const shaken = patch(ready, { crime: { ...me(ready).crime, shakedownActive: true } });
    for (const refused of [
      shift(),
      withTool(shift(), playerId, 'toolkit'),
      { ...ready, phase: 'pre_shift' as const },
      { ...ready, phase: 'report' as const },
      shaken,
    ]) {
      expect(act(refused, POWER_CUT)).toBe(refused);
      expect(act(refused, CAMERA_CUT)).toBe(refused);
    }
    expect(act(ready, { type: 'POWER_CUT', playerId: 'nobody' })).toBe(ready);

    expect(isPowerOut(ready)).toBe(false);
    const cut = act(ready, POWER_CUT);
    expect(cut).toEqual({
      ...ready,
      power: { ...LIT, outage: true, powerCut: true },
      jobs: { ...ready.jobs, list: [...ready.jobs.list, restorePowerJob()] },
    });
    expect(isPowerOut(cut)).toBe(true);
    expect(act(cut, POWER_CUT)).toBe(cut);

    const restored = act(cut, POWER_RESTORED);
    expect(restored.power).toEqual({ ...LIT, powerCut: true });
    expect(act(restored, POWER_CUT)).toBe(restored);
  });

  it('CAMERA_CUT is independent of the power cut, once a shift, and both work in one visit', () => {
    const ready = withClippers();
    const cameras = act(ready, CAMERA_CUT);
    expect(cameras).toEqual({ ...ready, power: { ...LIT, camerasDown: true, camerasCut: true } });
    expect(isPowerOut(cameras)).toBe(false);
    expect(act(cameras, CAMERA_CUT)).toBe(cameras);

    const all = { outage: true, powerCut: true, camerasDown: true, camerasCut: true };
    expect(act(cameras, POWER_CUT).power).toEqual(all);
    expect(act(dark(), CAMERA_CUT).power).toEqual(all);

    const restored = act(cameras, CAMERAS_RESTORED);
    expect(restored.power).toEqual({ ...LIT, camerasCut: true });
    expect(act(restored, CAMERA_CUT)).toBe(restored);
  });

  it('a witnessed cut marks the outfit wanted; an unseen one does not', () => {
    for (const type of ['POWER_CUT', 'CAMERA_CUT'] as const) {
      expect(wanted(act(withClippers(), { type, playerId }))).toEqual([]);
      expect(wanted(act(withClippers(), { type, playerId, witnessed: false }))).toEqual([]);
      const seen = act(withClippers(), { type, playerId, witnessed: true });
      expect(wanted(seen)).toEqual(['default']);
      // A refused cut marks nobody.
      const again = { ...seen, players: withClippers().players };
      expect(act(again, { type, playerId, witnessed: true })).toBe(again);
    }
  });

  it('the cuts and the restores draw nothing', () => {
    let state = withClippers();
    for (const action of [POWER_CUT, CAMERA_CUT, POWER_RESTORED, CAMERAS_RESTORED]) {
      const next = dispatch(state, action, () => { throw new Error('rng called'); });
      expect(next, action.type).not.toBe(state);
      state = next;
    }
  });
});

describe('V4F power: the dark', () => {
  const darkPlays: Action[] = [
    { type: 'PAY_MACHINE_ENTRY', playerId, machineId: 'snake' },
    { type: 'CLAW_PAY_TICKETS', playerId },
    { type: 'SLOTS_SPIN', playerId, amountCents: 100 },
    { type: 'MONEY_WHEEL_SPIN', playerId, tier: 1, betCents: 100 },
    { type: 'SCRATCH_BUY', playerId, tierId: 'tax_refund' },
    { type: 'VEND_BUY', playerId, machine: 0 },
    { type: 'NPC_MACHINE_SESSION', slotIndex: 0 },
  ];

  it('the dark refuses machine plays, the claw, slots, the wheel, scratch cards, sodas and NPC sessions', () => {
    expect(new Set(darkPlays.map((action) => action.type))).toEqual(DARK_ACTIONS);
    const lit = withClippers();
    const out = dark();
    const back = act(out, POWER_RESTORED);
    for (const action of darkPlays) {
      expect(act(lit, action), action.type).not.toBe(lit);
      expect(refusedInTheDark(lit, action), action.type).toBe(false);
      expect(refusedInTheDark(out, action), action.type).toBe(true);
      expect(dispatch(out, action, () => { throw new Error('rng called'); }), action.type).toBe(out);
      expect(act(back, action), action.type).not.toBe(back);
    }
  });

  it('a camera cut alone refuses nothing', () => {
    const cameras = act(withClippers(), CAMERA_CUT);
    for (const action of darkPlays) expect(act(cameras, action), action.type).not.toBe(cameras);
  });

  it('the tables, the bar and plinko stay open in the dark', () => {
    const out = dark();
    const open: Action[] = [
      { type: 'BJ_PLACE_BET', playerId, amountCents: 100 },
      { type: 'BAR_BUY_DRINK', playerId, drinkId: 'espresso' },
      { type: 'PLINKO_DROP', playerId, column: 3, betCents: 100 },
    ];
    for (const action of open) expect(act(out, action), action.type).not.toBe(out);
  });

  it('a play the dark interrupted can still be settled, and a bought ticket scratched', () => {
    const cut = (s: GameState): GameState => ({ ...s, power: dark().power });
    const [pay, claw, , , buy] = darkPlays;
    const playing = cut(act(shift(), pay));
    const recorded = act(playing, {
      type: 'RECORD_ARCADE_RESULT', playerId, machineId: 'snake', baseTickets: 10,
    });
    expect(me(recorded).activeMachine).toBeNull();
    expect(recorded.tickets).toBeGreaterThan(playing.tickets);
    expect(me(act(playing, { type: 'CANCEL_MACHINE_ENTRY', playerId })).cashCents).toBe(10_000);
    expect(me(act(cut(act(shift(), claw)), { type: 'CLAW_CANCEL', playerId })).wardrobe.clawPaid).toBe(false);
    const claimed = act(cut(act(shift(), claw)), { type: 'CLAW_WIN_PRIZE', playerId });
    expect(me(claimed).wardrobe.clawPaid).toBe(false);
    expect(me(claimed).wardrobe.unlocked).toHaveLength(me(shift()).wardrobe.unlocked.length + 1);
    const ticket = act(cut(act(shift(), buy)), { type: 'SCRATCH_REVEAL', playerId, panelIndex: 0 });
    expect(me(ticket).scratchOff.revealed[0]).toBe(true);
  });
});

describe('V4F power: the end of an outage', () => {
  it('POWER_RESTORED and CAMERAS_RESTORED end their outage only in a shift', () => {
    const both = act(dark(), CAMERA_CUT);
    expect(act(both, POWER_RESTORED).power).toEqual({ ...both.power, outage: false });
    expect(act(both, CAMERAS_RESTORED).power).toEqual({ ...both.power, camerasDown: false });
    const lit = shift();
    for (const action of [POWER_RESTORED, CAMERAS_RESTORED]) {
      for (const phase of ['pre_shift', 'report', 'fired'] as const) {
        const outside: GameState = { ...both, phase };
        expect(act(outside, action)).toBe(outside);
        expect(isPowerOut(outside)).toBe(false);
      }
      expect(act(lit, action)).toBe(lit);
    }
  });

  it('the outage ends with the shift; NEXT_SHIFT and START_RUN start lit with both cuts unused', () => {
    expect(createPowerState()).toEqual(LIT);
    expect(createInitialState(() => 0.5).power).toEqual(LIT);
    const both = act(dark(), CAMERA_CUT);
    const bell: Action = { type: 'TICK_TIMER', deltaSeconds: both.timeRemainingSeconds };
    const ended = { outage: false, powerCut: true, camerasDown: false, camerasCut: true };

    const passed = act({ ...both, tickets: both.quota }, bell);
    expect(passed.phase).toBe('report');
    expect(passed.power).toEqual(ended);
    expect(act({ ...both, tickets: both.quota }, { type: 'CLOCK_OUT', playerId }).power).toEqual(ended);
    const next = act(passed, { type: 'NEXT_SHIFT' });
    expect(next.phase).toBe('pre_shift');
    expect(next.power).toEqual(LIT);

    const fired = act({ ...both, tickets: 0 }, bell);
    expect(fired.phase).toBe('fired');
    expect(fired.power).toEqual(ended);
    expect(act(fired, { type: 'START_RUN' }).power).toEqual(LIT);
  });

  it('no roll is added to createInitialState or NEXT_SHIFT', () => {
    // Recorded at ae22ada, before V4F: [seed, createInitialState, then three NEXT_SHIFTs].
    const recorded = [
      [1, 498, 188, 188, 190],
      [7, 498, 188, 189, 190],
      [42, 498, 188, 188, 190],
      [2026, 498, 189, 188, 189],
    ];
    for (const [seed, ...counts] of recorded) {
      const roll = seeded(seed);
      let calls = 0;
      const rng = () => { calls++; return roll(); };
      const taken = () => { const n = calls; calls = 0; return n; };
      let state = createInitialState(rng);
      const measured = [taken()];
      for (let i = 0; i < 3; i++) {
        state = dispatch({ ...state, phase: 'report' }, { type: 'NEXT_SHIFT' }, rng);
        measured.push(taken());
      }
      expect(measured, `seed ${seed}`).toEqual(counts);
    }
  });
});

describe('V4F power: a shakedown begun in the dark', () => {
  const caughtInTheDark = () => {
    const state = act(dark(), { type: 'MARK_OUTFIT_WANTED', playerId });
    return act({ ...state, tickets: state.quota }, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
  };

  it('settles as a failed one at the bell, and the next shift starts lit', () => {
    const held = caughtInTheDark();
    expect(me(held).crime.shakedownActive).toBe(true);
    expect(isPowerOut(held)).toBe(true);
    // As forfeitEscort sends it for a held player.
    const resolve: Action = {
      type: 'SECURITY_SHAKEDOWN_RESOLVE', playerId, slotIndex: -1, baseTickets: 0, forfeited: true,
    };
    const settled = act(held, resolve);
    expect(me(settled).crime.shakedownActive).toBe(false);
    expect(me(settled).cashCents).toBe(me(held).cashCents - Math.floor(me(held).cashCents / 2));
    // Only once.
    expect(act(settled, resolve)).toBe(settled);

    const report = act(settled, { type: 'TICK_TIMER', deltaSeconds: settled.timeRemainingSeconds });
    expect(report.phase).toBe('report');
    const next = act(report, { type: 'NEXT_SHIFT' });
    expect(next.power).toEqual(LIT);
    expect(me(next).crime.shakedownActive).toBe(false);
  });

  it('under the trespass alarm it still takes all the cash', () => {
    const state = act(dark(), { type: 'TRESPASS_ALARM', playerId });
    const held = act(state, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    expect(me(held).cashCents).toBeGreaterThan(0);
    for (const now of [held, act(held, POWER_RESTORED)]) {
      const settled = act(now, {
        type: 'SECURITY_SHAKEDOWN_RESOLVE', playerId, slotIndex: -1, baseTickets: 0, forfeited: true,
      });
      expect(me(settled).cashCents).toBe(0);
      expect(me(settled).crime.alarmOutfit).toBeNull();
    }
  });

  it('a restart releases the hold', () => {
    const run = act(caughtInTheDark(), { type: 'START_RUN' });
    expect(me(run).crime.shakedownActive).toBe(false);
    expect(run.power).toEqual(LIT);
  });
});
