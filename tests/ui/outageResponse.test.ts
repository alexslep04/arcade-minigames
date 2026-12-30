import { describe, expect, it, vi } from 'vitest';
import { endPlayInTheDark } from '../../src/main';
import {
  CAMERA_REPAIR_ID,
  ELECTRICAL_SEARCH_SPOT,
  OutageResponse,
  POWER_REPAIR_ID,
  type OutageResponseDeps,
} from '../../src/outageResponse';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { RESTORE_POWER_JOB_ID } from '../../src/sim/jobs';
import type { Action, GameState } from '../../src/sim/types';
import { SECURITY_DESK_SEAT } from '../../src/world/securityRoom';
import { WorkerBrain, type PriorityRepair, type WorkerSites } from '../../src/world/workerBrain';
import { createStealthSession } from '../../src/stealthFlow';
import { withCash, withTool } from '../sim/testHelpers';

const act = (state: GameState, action: Action) => dispatch(state, action, () => 0.5);
const shift = () => act(withCash(createInitialState(() => 0.5), 1000), { type: 'START_SHIFT', playerId: P });
const cut = (state: GameState, type: 'POWER_CUT' | 'CAMERA_CUT') =>
  act(withTool(state, P, 'wireClippers'), { type, playerId: P });

/** The response over stubs that log every call, in order. */
function setup() {
  const calls: unknown[][] = [];
  const log = <T>(name: string, result?: T) => (...args: unknown[]): T => {
    calls.push([name, ...args]);
    return result as T;
  };
  const repairs = new Map<string, PriorityRepair>();
  const t = {
    state: shift(),
    calls,
    repairs,
    holding: false,
    names: () => calls.map(([name]) => name),
    step: () => outage.step(t.state),
    clear: () => { calls.length = 0; },
  };
  const deps: OutageResponseDeps = {
    world: { setPowerOut: log('setPowerOut'), setCamerasDown: log('setCamerasDown') },
    guards: () => ({
      investigateAt: log('investigateAt', []),
      sendMonitorTo: log('sendMonitorTo', null),
      setSecurityDesk: log('setSecurityDesk'),
      setSightRange: log('setSightRange'),
      isHolding: () => t.holding,
    }),
    workers: () => ({
      requestPriorityRepair: (repair) => {
        repairs.set(repair.id, repair);
        calls.push(['requestPriorityRepair', repair.id]);
      },
      cancelPriorityRepair: log('cancelPriorityRepair'),
    }),
    desk: SECURITY_DESK_SEAT,
    dispatch: (action) => { t.state = act(t.state, action); calls.push(['dispatch', action.type]); },
    sound: { playPowerDown: log('playPowerDown'), playPowerBack: log('playPowerBack') },
    toast: log('toast'),
    powerOut: log('powerOut'),
    powerBack: log('powerBack'),
  };
  const outage = new OutageResponse(deps);
  return Object.assign(t, { outage });
}
const RESET = [
  ['setPowerOut', false], ['setCamerasDown', false], ['setSightRange', 16], ['setSecurityDesk', SECURITY_DESK_SEAT],
  ['cancelPriorityRepair', POWER_REPAIR_ID], ['cancelPriorityRepair', CAMERA_REPAIR_ID],
];

describe('OutageResponse (V4F)', () => {
  it('power out: lights off, guards see 6 m, the nearest guard investigates, a worker is asked for 30 s, once', () => {
    const t = setup();
    t.step();
    expect(t.calls).toEqual([]);
    t.state = cut(t.state, 'POWER_CUT');
    t.step();
    expect(t.calls).toEqual([
      ['setPowerOut', true], ['setSightRange', 6], ['investigateAt', ELECTRICAL_SEARCH_SPOT, 1, null, expect.any(Function)],
      ['requestPriorityRepair', POWER_REPAIR_ID], ['playPowerDown'], ['powerOut'],
    ]);
    // Of the middle floor's guards: one whose beat is the basement stays there (V7).
    const among = t.calls.find(([name]) => name === 'investigateAt')![4] as (guard: { home: number }) => boolean;
    expect([among({ home: 0 }), among({ home: -1 })]).toEqual([true, false]);
    expect(ELECTRICAL_SEARCH_SPOT).toEqual({ x: 2.46, z: 20, floor: -1 });
    expect(t.repairs.get(POWER_REPAIR_ID)).toMatchObject({
      id: 'power', spot: { x: 1.36, z: 19.3, floor: -1, yaw: Math.PI }, at: { x: 1.36, z: 18.35, floor: -1 }, seconds: 30,
    });
    // He hurries while a caught player is held, and only then.
    const { urgent } = t.repairs.get(POWER_REPAIR_ID)!;
    expect(urgent!()).toBe(false);
    t.holding = true;
    expect(urgent!()).toBe(true);
    t.clear();
    t.step();
    expect(t.calls).toEqual([]);
  });

  it('the worker\'s onDone dispatches POWER_RESTORED; the next step brings the lights back and calls powerBack once', () => {
    const t = setup();
    t.state = cut(t.state, 'POWER_CUT');
    t.step();
    t.clear();
    t.repairs.get(POWER_REPAIR_ID)!.onDone();
    expect(t.calls).toEqual([['dispatch', 'POWER_RESTORED']]);
    expect(t.state.power.outage).toBe(false);
    t.clear();
    t.step();
    expect(t.calls).toEqual([
      ['setPowerOut', false], ['setSightRange', 16], ['cancelPriorityRepair', POWER_REPAIR_ID], ['playPowerBack'],
      ['toast', 'The lights are back on.'], ['powerBack', false],
    ]);
    t.clear();
    t.step();
    expect(t.calls).toEqual([]);
  });

  it('restored by the job: the worker\'s repair is cancelled and no lights-back toast shows', () => {
    const t = setup();
    t.state = cut(t.state, 'POWER_CUT');
    t.step();
    t.clear();
    t.state = act(act(t.state, { type: 'RETURN_TOOL', playerId: P, tool: 'wireClippers' }),
      { type: 'TAKE_TOOL', playerId: P, tool: 'repairKit' });
    t.state = act(t.state, { type: 'JOB_COMPLETE', playerId: P, jobId: RESTORE_POWER_JOB_ID });
    expect(t.state.power.outage).toBe(false);
    t.step();
    expect(t.names()).toEqual(['setPowerOut', 'setSightRange', 'cancelPriorityRepair', 'playPowerBack', 'powerBack']);
    expect(t.calls.at(-1)).toEqual(['powerBack', true]);
    // A worker who was just done all the same restores nothing twice.
    const { state } = t;
    t.repairs.get(POWER_REPAIR_ID)!.onDone();
    expect(t.state).toBe(state);
  });

  it('cameras down: the monitor is sent, the desk closes, a worker is asked; cameras up: the desk reopens', () => {
    const t = setup();
    t.state = cut(t.state, 'CAMERA_CUT');
    t.step();
    expect(t.calls).toEqual([
      ['setCamerasDown', true], ['sendMonitorTo', ELECTRICAL_SEARCH_SPOT], ['setSecurityDesk', null],
      ['requestPriorityRepair', CAMERA_REPAIR_ID],
    ]);
    expect(t.repairs.get(CAMERA_REPAIR_ID)).toMatchObject({
      id: 'cameras', spot: { x: 3.36, z: 19.3, floor: -1, yaw: Math.PI }, at: { x: 3.36, z: 18.325, floor: -1 }, seconds: 30,
    });
    t.repairs.get(CAMERA_REPAIR_ID)!.onDone();
    t.clear();
    t.step();
    expect(t.calls).toEqual([
      ['setCamerasDown', false], ['setSecurityDesk', SECURITY_DESK_SEAT], ['cancelPriorityRepair', CAMERA_REPAIR_ID],
      ['toast', 'The security cameras are back online.'],
    ]);
    t.clear();
    t.step();
    expect(t.calls).toEqual([]);
  });

  it('both cuts in one visit: each has its own guard, repair and end', () => {
    const t = setup();
    t.state = cut(cut(t.state, 'POWER_CUT'), 'CAMERA_CUT');
    t.step();
    expect([...t.repairs.keys()]).toEqual([POWER_REPAIR_ID, CAMERA_REPAIR_ID]);
    expect(t.names().filter((name) => name === 'investigateAt' || name === 'sendMonitorTo')).toHaveLength(2);
    t.clear();
    t.repairs.get(CAMERA_REPAIR_ID)!.onDone();
    t.step();
    expect(t.names()).not.toContain('setPowerOut');
    expect(t.state.power).toMatchObject({ outage: true, camerasDown: false });
  });

  it('reset at the shift end, restart and next shift: lights on, cameras up, repairs cancelled, no edge fires again', () => {
    const t = setup();
    const both = () => cut(cut(t.state, 'POWER_CUT'), 'CAMERA_CUT');
    t.state = both();
    t.step();
    const late = [...t.repairs.values()];
    const over: [string, () => void][] = [
      ['the bell', () => { t.state = act(t.state, { type: 'TICK_TIMER', deltaSeconds: 1e6 }); }],
      ['a new run', () => { t.state = act(t.state, { type: 'START_RUN' }); }],
    ];
    for (const [name, end] of over) {
      t.clear();
      end();
      t.outage.reset();
      expect(t.calls, name).toEqual(RESET);
      t.clear();
      t.step();
      expect(t.calls, name).toEqual([]);
    }
    // In the next outage a repair of the last shift's does nothing, however late it ends.
    t.state = act(t.state, { type: 'START_SHIFT', playerId: P });
    t.outage.reset();
    t.state = both();
    t.step();
    t.clear();
    for (const repair of late) repair.onDone();
    expect(t.calls).toEqual([]);
    expect(t.state.power).toMatchObject({ outage: true, camerasDown: true });
    for (const repair of t.repairs.values()) repair.onDone();
    expect(t.state.power).toMatchObject({ outage: false, camerasDown: false });
  });

  it('a queued repair the workers\' reset drops leaves nothing dark', () => {
    // WorkerBrain.reset forgets a queued repair without a word: only the response's own reset ends the outage.
    const t = setup();
    t.state = cut(t.state, 'POWER_CUT');
    t.step();
    const site = { x: 0, z: 0, yaw: 0 };
    const sites: WorkerSites = { cabinets: [], bins: [], vending: [], spills: [], fridge: site, disposal: site,
      restSeats: [{ seat: site, approach: site }] };
    const brain = new WorkerBrain(() => 0);
    brain.reset(1, sites);
    brain.requestPriorityRepair(t.repairs.get(POWER_REPAIR_ID)!);
    t.clear();
    brain.reset(1, sites);
    expect(brain.priorityRepairStatus(POWER_REPAIR_ID)).toBeNull();
    expect(t.calls).toEqual([]);
    t.outage.reset();
    expect(t.calls).toEqual(RESET);
  });

  it('nothing fires outside a shift', () => {
    const t = setup();
    const dark = cut(cut(t.state, 'POWER_CUT'), 'CAMERA_CUT');
    for (const phase of ['pre_shift', 'report', 'fired'] as const) {
      t.outage.step({ ...dark, phase });
      expect(t.calls, phase).toEqual([]);
    }
    // A shift that ended without a reset still turns everything on, silently.
    t.outage.step(dark);
    t.clear();
    t.outage.step({ ...dark, phase: 'report' });
    expect(t.calls).toEqual(RESET);
  });
});

describe('what the player is in the middle of when the power goes (V4F)', () => {
  const ends = () => {
    const end = { arcadePlay: vi.fn(), claw: vi.fn(), slots: vi.fn(), lounge: vi.fn(), walk: vi.fn() };
    return { end, called: () => Object.entries(end).filter(([, fn]) => fn.mock.calls.length).map(([name]) => name) };
  };

  it('a play that needs power ends, and the player walks', () => {
    for (const [mode, name] of [
      ['minigame', 'arcadePlay'], ['claw_machine', 'claw'], ['slots', 'slots'], ['money_wheel', 'lounge'], ['scratch_off', 'lounge'],
    ] as const) {
      const { end, called } = ends();
      expect(endPlayInTheDark(mode, end), mode).toBe(true);
      expect(called(), mode).toEqual([name, 'walk']);
      expect(end[name].mock.invocationCallOrder[0]).toBeLessThan(end.walk.mock.invocationCallOrder[0]);
    }
  });

  it('everything else stays as it is', () => {
    for (const mode of [
      'walking', 'pause', 'title', 'report', 'blackjack', 'roulette', 'baccarat', 'high_low_dice', 'casino_war',
      'three_card_monte', 'plinko', 'bar', 'loan_shark', 'shop', 'pickpocket', 'wardrobe', 'inventory', 'locker', 'job_board',
      'cabinet_panel', 'fence', 'safe', 'vault_keypad', 'wiring', 'shakedown',
    ] as const) {
      const { end, called } = ends();
      expect(endPlayInTheDark(mode, end), mode).toBe(false);
      expect(called(), mode).toEqual([]);
    }
  });

  it('a claw go is forfeited once: its grab landing after the cut wins nothing', () => {
    let state = shift();
    const rich = { ...state, tickets: 10_000 };
    state = act(rich, { type: 'CLAW_PAY_TICKETS', playerId: P });
    expect(state.players[P].wardrobe.clawPaid).toBe(true);
    const settled: Action['type'][] = [];
    const go = createStealthSession<boolean>(false, (grabbed) => {
      const action = { type: grabbed ? 'CLAW_WIN_PRIZE' : 'CLAW_CANCEL', playerId: P } as const;
      settled.push(action.type);
      state = act(state, action);
    });
    state = cut(state, 'POWER_CUT');
    endPlayInTheDark('claw_machine', {
      arcadePlay: vi.fn(), claw: () => go.forfeit(), slots: vi.fn(), lounge: vi.fn(), walk: vi.fn(),
    });
    go.finish(true);
    expect(settled).toEqual(['CLAW_CANCEL']);
    expect(state.players[P].wardrobe).toEqual(rich.players[P].wardrobe);
  });

  it('a half-scratched ticket waits through the dark: scratched after, or credited at the bell, once', () => {
    const scratch = (state: GameState, panelIndex: 0 | 1 | 2) =>
      act(state, { type: 'SCRATCH_REVEAL', playerId: P, panelIndex });
    const cash = (state: GameState) => state.players[P].cashCents;
    const bought = act(shift(), { type: 'SCRATCH_BUY', playerId: P, tierId: 'tax_refund' });
    expect(bought.players[P].scratchOff.phase).toBe('scratching');
    // Whatever was drawn, a ticket worth `payoutCents`.
    const half = (payoutCents: number): GameState => {
      const player = bought.players[P];
      const ticket = { ...player.scratchOff, payoutCents };
      const state = { ...bought, players: { ...bought.players, [P]: { ...player, scratchOff: ticket } } };
      return cut(scratch(state, 0), 'POWER_CUT');
    };
    expect(half(400).power.outage).toBe(true);
    expect(cash(half(400))).toBe(cash(bought));

    const after = scratch(scratch(half(400), 1), 2);
    expect(cash(after)).toBe(cash(bought) + 400);
    expect(cash(scratch(after, 2))).toBe(cash(bought) + 400);

    const bell = (state: GameState) => act(state, { type: 'TICK_TIMER', deltaSeconds: 1e6 });
    for (const state of [half(400), after]) {
      const over = bell(state);
      expect(over.phase).not.toBe('shift');
      expect(cash(over) - cash(bell(half(0)))).toBe(400);
      expect(cash(bell(over))).toBe(cash(over));
    }
  });
});
