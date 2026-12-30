import { describe, expect, it, vi } from 'vitest';
import { JobActions } from '../../src/jobActions';
import { buffEffects } from '../../src/sim/buffs';
import { LOCAL_PLAYER_ID, PANEL_HOLD_SECONDS, SEARCH_HOLD_SECONDS, WING_HOLD_RANGE_M } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { heldItem } from '../../src/sim/equipment';
import type { Action, GameState, JobType, ShiftJob, ToolId } from '../../src/sim/types';
import { workTargetFor } from '../../src/cabinetActions';
import { HoldToAct } from '../../src/stealthFlow';
import { heldItemHint } from '../../src/ui/toolbarModel';
import type { WiringPuzzle } from '../../src/ui/wiringPuzzle';
import type { XZ } from '../../src/world/floors';
import { GLASSES_SETS } from '../../src/world/jobSpots';
import { ELECTRICAL_MAIN_PANEL } from '../../src/world/basementLayout';
import { withTool } from '../sim/testHelpers';

type JobSpec = [JobType, number, Partial<ShiftJob>?];

function setup(specs: JobSpec[], tool: ToolId | null = null) {
  let state: GameState = dispatch(createInitialState(() => 0.5), {
    type: 'START_SHIFT',
    playerId: LOCAL_PLAYER_ID,
  });
  state = withTool(state, LOCAL_PLAYER_ID, tool);
  state = {
    ...state,
    jobs: {
      ...state.jobs,
      list: specs.map(([type, target, extra], i) => ({
        id: `job_${i}`, type, target, status: 'open' as const, progress: 0, ...extra,
      })),
    },
    cabinets: { ...state.cabinets, broken: state.cabinets.broken.map((_, i) => i === 2) },
  };
  const toasts: string[] = [];
  const actions: Action[] = [];
  const sound = { playCoinInsert: vi.fn(), playUiClick: vi.fn(), playLose: vi.fn() };
  const picked = new Set<string>();
  let puzzle: WiringPuzzle | null = null;
  const player: XZ = { ...ELECTRICAL_MAIN_PANEL.stand };
  let wiring: { finish: (solved: boolean) => void; forfeit: () => void } | null = null;
  const jobActions = new JobActions({
    getState: () => state,
    applyAction: (action) => {
      actions.push(action);
      state = dispatch(state, action);
      return state;
    },
    toast: (message) => toasts.push(message),
    sound,
    rng: () => 0,
    playerPosition: () => player,
    openWiring: (build, resolve) => {
      puzzle = build(() => {}) as WiringPuzzle;
      wiring = { finish: (solved) => resolve(solved, false), forfeit: () => resolve(false, true) };
    },
    pickGlass: (set, index) => {
      const key = `glass_${set}_${index}`;
      if (picked.has(key)) return false;
      picked.add(key);
      return true;
    },
  });
  return {
    jobActions, toasts, actions, sound, player, picked,
    get state() { return state; },
    set state(next) { state = next; },
    get wiring() { return wiring; },
    get puzzle() { return puzzle; },
    /** Swaps what is in hand: back on its spot, then `next` off its own. */
    hold(next: ToolId) {
      const current = state.players[LOCAL_PLAYER_ID].staff.heldTool;
      if (current) state = dispatch(state, { type: 'RETURN_TOOL', playerId: LOCAL_PLAYER_ID, tool: current });
      state = withTool(state, LOCAL_PLAYER_ID, next);
    },
    job: (i: number) => state.jobs.list[i],
  };
}

const ABANDONED = "Repair abandoned — the job's still yours.";

describe('JobActions', () => {
  it('a solved puzzle repairs the cabinet and pays $4', () => {
    const t = setup([['repair', 2], ['clean_spill', 0]]);
    const tickets = t.state.tickets;
    const cash = t.state.players[LOCAL_PLAYER_ID].cashCents;
    t.hold('toolkit');
    t.jobActions.openRepair(2);
    t.wiring!.finish(true);
    expect(t.job(0).status).toBe('done');
    expect(t.state.cabinets.broken[2]).toBe(false);
    expect(t.state.players[LOCAL_PLAYER_ID].cashCents).toBe(cash + 400);
    expect(t.state.tickets).toBe(tickets);
    expect(t.toasts).toEqual(['Repaired! +$4.00.']);
    expect(t.sound.playCoinInsert).toHaveBeenCalledTimes(1);
  });

  it('shuffles the repair puzzle with the injected rng', () => {
    const t = setup([['repair', 2]]);
    t.jobActions.openRepair(2);
    expect(t.puzzle!.terminals).toEqual(['yellow', 'blue', 'red']);
  });

  it('a failed puzzle keeps the job open and says so; a forced close is silent', () => {
    const t = setup([['repair', 2]]);
    t.jobActions.openRepair(2);
    t.wiring!.finish(false);
    expect(t.toasts).toEqual([ABANDONED]);
    t.jobActions.openRepair(2);
    t.wiring!.forfeit();
    expect(t.toasts).toEqual([ABANDONED]);
    expect(t.job(0).status).toBe('open');
    expect(t.actions).toEqual([]);
  });

  it('unjams the claw', () => {
    const t = setup([['repair', 4], ['unjam_claw', 1]], 'toolkit');
    t.jobActions.complete('unjam', { kind: 'claw', claw: 1 });
    expect(t.job(1).status).toBe('done');
    expect(t.toasts).toEqual(['Unjammed! +$3.00.']);
    expect(t.sound.playCoinInsert).toHaveBeenCalledTimes(1);
  });

  it('offers no hand-in', () => {
    expect('handInCoins' in setup([]).jobActions).toBe(false);
  });

  it('a job that is no longer legitimate is dropped silently', () => {
    const t = setup([['unjam_claw', 1, { status: 'done' }], ['repair', 2, { status: 'done' }]]);
    t.jobActions.complete('unjam', { kind: 'claw', claw: 1 });
    t.jobActions.complete('repair', { kind: 'cabinet', slot: 2 });
    t.jobActions.complete('repair', { kind: 'cabinet', slot: 7 });
    expect(t.actions).toEqual([]);
    expect(t.toasts).toEqual([]);
  });

  it('cleans a spill after a 3 s hold on it, filling the ring', () => {
    const t = setup([['clean_spill', 4]], 'mop');
    t.jobActions.updateWorkHold(1.5, true, 'spill_4');
    expect(t.jobActions.holdProgress).toBeCloseTo(0.5);
    expect(t.job(0).status).toBe('open');
    t.jobActions.updateWorkHold(1.5, true, 'spill_4');
    expect(t.job(0).status).toBe('done');
    expect(t.toasts).toEqual(['Spill cleaned! +$3.00.']);
    expect(t.jobActions.holdProgress).toBe(0);
  });

  it('releasing, looking away or cancelling restarts the spill hold', () => {
    const t = setup([['clean_spill', 4]], 'mop');
    t.jobActions.updateWorkHold(2, true, 'spill_4');
    expect(t.jobActions.holdProgress).toBeCloseTo(2 / 3);
    // Letting go of F drops it, and the next press starts from nothing.
    t.jobActions.updateWorkHold(0.1, false, 'spill_4');
    expect(t.jobActions.holdProgress).toBe(0);
    t.jobActions.updateWorkHold(2, true, 'spill_4');
    t.jobActions.updateWorkHold(0.1, true, null);
    t.jobActions.updateWorkHold(2, true, 'spill_4');
    t.jobActions.cancel();
    t.jobActions.updateWorkHold(2, true, 'spill_4');
    expect(t.job(0).status).toBe('open');
    expect(t.jobActions.holdProgress).toBe(0);
  });

  it('a spill hold without the Mop never fills', () => {
    const t = setup([['clean_spill', 4]], 'toolkit');
    t.jobActions.updateWorkHold(5, true, 'spill_4');
    expect(t.jobActions.holdProgress).toBe(0);
    expect(t.job(0).status).toBe('open');
    expect(t.actions).toEqual([]);
  });

  describe('work (the F key)', () => {
    it('repair opens the wiring puzzle', () => {
      const t = setup([['repair', 2]], 'toolkit');
      expect(t.jobActions.work({ kind: 'repair', slot: 2, jobId: 'job_0' })).toBe(false);
      expect(t.wiring).not.toBeNull();
      expect(t.actions).toEqual([]);
    });

    it('unjam and mop are holds the caller fills', () => {
      const t = setup([['unjam_claw', 1], ['clean_spill', 4]]);
      t.hold('toolkit');
      expect(t.jobActions.work({ kind: 'unjam', claw: 1, jobId: 'job_0' })).toBe(true);
      t.hold('mop');
      expect(t.jobActions.work({ kind: 'mop', spill: 4, jobId: 'job_1' })).toBe(true);
      expect(t.actions).toEqual([]);
      expect(t.toasts).toEqual([]);
    });

    it('a missing requirement toasts the reason and does nothing', () => {
      const t = setup([['repair', 2], ['clean_spill', 4]], 'skimmer');
      expect(t.jobActions.work({ kind: 'mop', spill: 4, jobId: 'job_1' })).toBe(false);
      expect(t.jobActions.work({ kind: 'repair', slot: 2, jobId: 'job_0' })).toBe(false);
      expect(t.toasts).toEqual(['Needs the Mop', 'Needs the Toolkit']);
      expect(t.sound.playLose).toHaveBeenCalledTimes(2);
      expect(t.wiring).toBeNull();
      expect(t.actions).toEqual([]);
    });

    it('does nothing outside a shift', () => {
      const t = setup([['repair', 2]]);
      t.state = { ...t.state, phase: 'pre_shift' };
      expect(t.jobActions.work({ kind: 'repair', slot: 2, jobId: 'job_0' })).toBe(false);
      expect(t.wiring).toBeNull();
    });
  });

  it('picks each glass once and hands three to the bartender', () => {
    const t = setup([['collect_glasses', 2]]);
    expect(t.jobActions.interact('glass_2_1')).toBe(true);
    t.jobActions.interact('glass_2_1');
    expect(t.job(0).progress).toBe(1);
    expect(t.jobActions.interact('bartender')).toBe(false);
    expect(t.job(0).status).toBe('open');
    t.jobActions.interact('glass_2_0');
    t.jobActions.interact('glass_2_2');
    expect(t.job(0).progress).toBe(3);
    expect(t.sound.playUiClick).toHaveBeenCalledTimes(3);
    t.jobActions.interact('bartender');
    expect(t.job(0).status).toBe('done');
    expect(t.toasts).toEqual(['Glasses returned! +$3.00.']);
  });

  it('E on the bartender hands over a full set, and orders drinks otherwise', () => {
    const t = setup([['collect_glasses', 2, { progress: 3 }], ['clean_spill', 4]]);
    const cash = t.state.players[LOCAL_PLAYER_ID].cashCents;
    expect(t.jobActions.interact('bartender')).toBe(true);
    expect(t.job(0).status).toBe('done');
    expect(t.state.players[LOCAL_PLAYER_ID].cashCents).toBe(cash + 300);
    expect(t.sound.playCoinInsert).toHaveBeenCalledTimes(1);
    expect(t.toasts).toEqual(['Glasses returned! +$3.00.']);
    expect(t.jobActions.interact('bartender')).toBe(false);
    expect(t.actions).toHaveLength(1);

    const partial = setup([['collect_glasses', 2, { progress: 2 }]]);
    expect(partial.jobActions.interact('bartender')).toBe(false);
    expect(partial.job(0).status).toBe('open');
    expect(partial.actions).toEqual([]);
  });

  it('two open glasses jobs', () => {
    const t = setup([['collect_glasses', 1, { progress: 3 }], ['collect_glasses', 3]]);
    expect(t.jobActions.interact('bartender')).toBe(true);
    expect(t.job(0).status).toBe('done');
    expect(t.job(1)).toMatchObject({ status: 'open', progress: 0 });
    expect(t.jobActions.interact('bartender')).toBe(false);
    for (const a of GLASSES_SETS[1]) {
      for (const b of GLASSES_SETS[3]) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0);
    }
    // The full job is found wherever it sits in the list.
    const second = setup([['collect_glasses', 1], ['collect_glasses', 3, { progress: 3 }]]);
    expect(second.jobActions.interact('bartender')).toBe(true);
    expect([second.job(0).status, second.job(1).status]).toEqual(['open', 'done']);
  });

  it('any three glasses finish a job, and the other three the second', () => {
    const t = setup([['collect_glasses', 1], ['collect_glasses', 3]]);
    for (const id of ['glass_3_0', 'glass_1_0', 'glass_1_1']) t.jobActions.interact(id);
    expect([t.job(0).progress, t.job(1).progress]).toEqual([3, 0]);
    // A fourth stays on its table until the three are handed in.
    t.jobActions.interact('glass_3_1');
    expect([...t.picked]).toEqual(['glass_3_0', 'glass_1_0', 'glass_1_1']);
    expect(t.actions).toHaveLength(3);
    t.jobActions.interact('bartender');
    expect([t.job(0).status, t.job(1).status]).toEqual(['done', 'open']);
    // One of them is from the set of the job that is already done.
    for (const id of ['glass_1_2', 'glass_3_1', 'glass_3_2']) t.jobActions.interact(id);
    expect(t.job(1).progress).toBe(3);
    t.jobActions.interact('bartender');
    expect(t.job(1).status).toBe('done');
  });

  it('leaves a glass on its table while the hands are full', () => {
    const t = setup([['collect_glasses', 2]], 'mop');
    expect(t.jobActions.interact('glass_2_1')).toBe(true);
    expect(t.job(0).progress).toBe(0);
    expect(t.actions).toEqual([]);
    expect(t.sound.playUiClick).not.toHaveBeenCalled();
    // The prop was never taken, so it can be picked up once the Mop is back.
    t.hold('toolkit');
    t.state = dispatch(t.state, { type: 'RETURN_TOOL', playerId: LOCAL_PLAYER_ID, tool: 'toolkit' });
    t.jobActions.interact('glass_2_1');
    expect(t.job(0).progress).toBe(1);
  });

  it('does nothing for job props outside a shift', () => {
    // Glasses still on their tables, so the hands are free for the Mop.
    const t = setup([['clean_spill', 4], ['collect_glasses', 0]], 'mop');
    t.state = { ...t.state, phase: 'pre_shift' };
    expect(t.jobActions.interact('glass_0_0')).toBe(true);
    // The bartender is the caller's: he answers before the shift too.
    expect(t.jobActions.interact('bartender')).toBe(false);
    expect(t.jobActions.interact('spill_4')).toBe(true);
    t.jobActions.updateWorkHold(5, true, 'spill_4');
    expect(t.actions).toEqual([]);

    const glasses = setup([['collect_glasses', 2, { progress: 3 }], ['collect_glasses', 0]]);
    glasses.state = { ...glasses.state, phase: 'pre_shift' };
    expect(glasses.jobActions.interact('glass_0_0')).toBe(true);
    expect(glasses.jobActions.interact('bartender')).toBe(false);
    expect(glasses.actions).toEqual([]);
  });

  it('leaves other interactables to the caller', () => {
    const t = setup([]);
    expect(t.jobActions.interact('cabinet_1')).toBe(false);
    expect(t.jobActions.interact('job_board')).toBe(false);
  });
});

describe('the V4B jobs', () => {
  type Rig = ReturnType<typeof setup>;
  const press = (t: Rig, hitId: string) => t.jobActions.work(workTargetFor(t.state, hitId)!);
  const cash = (t: Rig) => t.state.players[LOCAL_PLAYER_ID].cashCents;
  const pullBag = (t: Rig, bin: number) => {
    t.jobActions.updateItemHold(1, true, `trash_bin_${bin}`);
    t.jobActions.updateItemHold(0, false, null);
  };

  it.each<{ type: JobType; target: number; cents: number; toast: string; play: (t: Rig) => void }>([
    {
      type: 'take_trash', target: 3, cents: 300, toast: 'Trash taken out! +$3.00.',
      play: (t) => {
        expect(t.jobActions.interact('trash_bin_3')).toBe(true);
        pullBag(t, 3);
        expect(t.jobActions.interact('garbage_disposal')).toBe(true);
      },
    },
    {
      type: 'repair_jukebox', target: 0, cents: 400, toast: 'Jukebox fixed! +$4.00.',
      play: (t) => {
        t.hold('jukeboxKey');
        expect(press(t, 'jukebox')).toBe(true);
        t.jobActions.updateWorkHold(2.9, true, 'jukebox');
        expect(t.job(0).status).toBe('open');
        t.jobActions.updateWorkHold(0.1, true, 'jukebox');
      },
    },
    {
      type: 'restock_vending', target: 4, cents: 300, toast: 'Fizz-O-Matic restocked! +$3.00.',
      play: (t) => {
        expect(t.jobActions.interact('maintenance_fridge')).toBe(true);
        expect(t.jobActions.interact('vending_4')).toBe(true);
      },
    },
    {
      type: 'refill_soap', target: 5, cents: 300, toast: 'Soap refilled! +$3.00.',
      play: (t) => {
        expect(t.jobActions.interact('soap_shelf')).toBe(true);
        expect(t.jobActions.interact('soap_dispenser_5')).toBe(true);
      },
    },
    {
      type: 'unclog_toilet', target: 7, cents: 300, toast: 'Toilet unclogged! +$3.00.',
      play: (t) => {
        t.hold('plunger');
        expect(press(t, 'toilet_7')).toBe(true);
        t.jobActions.updateWorkHold(2.9, true, 'toilet_7');
        expect(t.job(0).status).toBe('open');
        t.jobActions.updateWorkHold(0.1, true, 'toilet_7');
      },
    },
  ])('$type can be finished end to end from its board line', ({ type, target, cents, toast, play }) => {
    const t = setup([[type, target], ['clean_spill', 0]]);
    const before = cash(t);
    play(t);
    expect(t.job(0).status).toBe('done');
    expect(cash(t)).toBe(before + cents);
    expect(t.sound.playCoinInsert).toHaveBeenCalledTimes(1);
    expect(t.toasts.at(-1)).toBe(toast);
    expect(t.jobActions.holdProgress).toBe(0);
    const item = heldItem(t.state, LOCAL_PLAYER_ID);
    expect(item === null || item.kind === 'tool').toBe(true);
  });

  it('restocks the Prize Counter a box at a time, and is paid once', () => {
    const t = setup([['restock_stockroom', 0], ['clean_spill', 0]]);
    const before = cash(t);
    const hint = () => heldItemHint(heldItem(t.state, LOCAL_PLAYER_ID));
    // Without a box the counter leaves the press to its own action.
    expect(t.jobActions.interact('prize_counter')).toBe(false);
    expect(t.jobActions.interact('stockroom_boxes')).toBe(true);
    expect(hint()).toBe('Take the prize box to the Prize Counter (0/2)');
    // A second press on the boxes takes nothing more.
    expect(t.jobActions.interact('stockroom_boxes')).toBe(true);
    expect(t.job(0).progress).toBe(1);

    expect(t.jobActions.interact('prize_counter')).toBe(true);
    expect(hint()).toBeNull();
    expect(t.job(0)).toMatchObject({ status: 'open', progress: 2 });
    expect([cash(t), t.sound.playCoinInsert.mock.calls.length]).toEqual([before, 0]);
    expect(t.jobActions.interact('prize_counter')).toBe(false);

    t.jobActions.interact('stockroom_boxes');
    expect(hint()).toBe('Take the prize box to the Prize Counter (1/2)');
    expect(t.jobActions.interact('prize_counter')).toBe(true);
    expect(t.job(0).status).toBe('done');
    expect([cash(t), t.sound.playCoinInsert.mock.calls.length]).toEqual([before + 300, 1]);
    expect(t.toasts).toEqual([
      'Took a prize box.', 'Prize box delivered (1/2).', 'Took a prize box.', 'Prize Counter restocked! +$3.00.']);
    // Nothing left to do at either end.
    expect(t.jobActions.interact('stockroom_boxes')).toBe(true);
    expect(t.jobActions.interact('prize_counter')).toBe(false);
    expect(t.actions).toHaveLength(4);
  });

  it('the bar takes a bottle crate before it sells a drink, and sells as before otherwise (V7)', () => {
    const t = setup([['restock_bar', 0], ['clean_spill', 0]]);
    const before = cash(t);
    // Empty hands: the press is the bar's.
    expect(t.jobActions.interact('bartender')).toBe(false);
    expect(t.jobActions.interact('bottle_shelf')).toBe(true);
    expect(t.jobActions.interact('bottle_shelf')).toBe(true);
    expect(t.job(0).progress).toBe(1);
    expect(t.jobActions.interact('bartender')).toBe(true);
    expect(t.job(0).status).toBe('done');
    expect(cash(t)).toBe(before + 300);
    expect(t.toasts).toEqual(['Took a bottle crate.', 'Bar restocked! +$3.00.']);
    expect(t.jobActions.interact('bartender')).toBe(false);
    expect(t.actions).toHaveLength(2);

    // Another job's item is no crate for the bar.
    const soap = setup([['restock_bar', 0], ['refill_soap', 1]]);
    soap.jobActions.interact('soap_shelf');
    expect(soap.jobActions.interact('bartender')).toBe(false);
  });

  it('a ticket roll loads only at the marked cabinet, while nobody plays it and it works (V7)', () => {
    const t = setup([['load_ticket_rolls', 5], ['clean_spill', 0]]);
    const before = cash(t);
    // Without a roll every cabinet plays as before.
    expect(t.jobActions.interact('cabinet_5')).toBe(false);
    expect(t.jobActions.interact('ticket_roll_shelf')).toBe(true);
    expect(t.jobActions.interact('cabinet_6')).toBe(false);
    // Busy: left to the caller, who says so.
    expect(t.jobActions.interact('cabinet_5', true)).toBe(false);
    const works = t.state;
    t.state = { ...works, cabinets: { ...works.cabinets, broken: works.cabinets.broken.map((b, i) => b || i === 5) } };
    expect(t.jobActions.interact('cabinet_5')).toBe(false);
    t.state = works;
    expect(t.actions).toHaveLength(1);

    expect(t.jobActions.interact('cabinet_5')).toBe(true);
    expect(t.job(0).status).toBe('done');
    expect(cash(t)).toBe(before + 300);
    expect(t.toasts).toEqual(['Took a ticket roll.', 'Ticket roll loaded! +$3.00.']);
    expect(t.jobActions.interact('cabinet_5')).toBe(false);
  });

  it('a bag is pulled by holding E 1 s on the marked bin, and only there', () => {
    const t = setup([['take_trash', 2]]);
    for (const other of ['trash_bin_1', 'scavenge_2', 'spill_2', null]) {
      t.jobActions.updateItemHold(5, true, other);
      expect(t.jobActions.holdProgress).toBe(0);
    }
    t.jobActions.updateItemHold(0.9, true, 'trash_bin_2');
    expect(t.jobActions.holdProgress).toBeCloseTo(0.9);
    expect(t.job(0).progress).toBe(0);
    t.jobActions.updateItemHold(0.1, true, 'trash_bin_2');
    expect(t.job(0)).toMatchObject({ status: 'open', progress: 1 });
    expect(t.toasts).toEqual(['Pulled the trash bag.']);
    expect(t.sound.playUiClick).toHaveBeenCalledTimes(1);
    expect(t.actions).toHaveLength(1);
  });

  it('a bag hold restarts on release, looking away and cancel, and never fills with full hands', () => {
    const t = setup([['take_trash', 2]]);
    t.jobActions.updateItemHold(0.9, true, 'trash_bin_2');
    t.jobActions.updateItemHold(0.1, false, 'trash_bin_2');
    t.jobActions.updateItemHold(0.9, true, 'trash_bin_2');
    t.jobActions.updateItemHold(0.1, true, null);
    t.jobActions.updateItemHold(0.9, true, 'trash_bin_2');
    t.jobActions.cancel();
    t.jobActions.updateItemHold(0.9, true, 'trash_bin_2');
    expect(t.jobActions.holdProgress).toBe(0);
    expect(t.actions).toEqual([]);

    const full = setup([['take_trash', 2]], 'mop');
    full.jobActions.updateItemHold(5, true, 'trash_bin_2');
    expect(full.jobActions.holdProgress).toBe(0);
    expect(full.actions).toEqual([]);
  });

  it('an E press on anything but a marked bin never goes on to pull a bag', () => {
    for (const pressed of ['garbage_disposal', 'scavenge_2', 'vending_0', null]) {
      const t = setup([['take_trash', 2]]);
      t.jobActions.pressInteract(pressed);
      t.jobActions.updateItemHold(0.1, true, pressed);
      t.jobActions.updateItemHold(5, true, 'trash_bin_2');
      expect(t.jobActions.holdProgress).toBe(0);
      expect(t.actions).toEqual([]);
      // Let go, and a press on the bin itself works.
      t.jobActions.updateItemHold(0.1, false, 'trash_bin_2');
      t.jobActions.pressInteract('trash_bin_2');
      t.jobActions.updateItemHold(1, true, 'trash_bin_2');
      expect(t.job(0).progress).toBe(1);
    }
  });

  it('an E press does not drop an F hold', () => {
    const t = setup([['clean_spill', 4]], 'mop');
    t.jobActions.updateWorkHold(1.5, true, 'spill_4');
    t.jobActions.pressInteract('spill_4');
    t.jobActions.pressInteract('scavenge_0');
    expect(t.jobActions.holdProgress).toBeCloseTo(0.5);
    t.jobActions.updateWorkHold(1.5, true, 'spill_4');
    expect(t.job(0).status).toBe('done');
  });

  it('a hold cut off by an overlay, a seat or an escort needs a new press', () => {
    const t = setup([['take_trash', 2], ['clean_spill', 4]]);
    // As main does: cancelled on the way out of walking, then the raw key with no target.
    const cutOff = (update: (held: boolean, aimed: boolean) => void) => {
      update(true, true);
      t.jobActions.cancel();
      for (let i = 0; i < 10; i++) update(true, false);
      for (let i = 0; i < 10; i++) update(true, true);
      expect(t.jobActions.holdProgress).toBe(0);
      expect(t.actions).toEqual([]);
      update(false, true);
      update(true, true);
      expect(t.jobActions.holdProgress).toBeGreaterThan(0);
      update(false, true);
    };
    cutOff((held, aimed) => t.jobActions.updateItemHold(0.5, held, aimed ? 'trash_bin_2' : null));
    t.hold('mop');
    cutOff((held, aimed) => t.jobActions.updateWorkHold(0.5, held, aimed ? 'spill_4' : null));
  });

  it('the hold rate speeds every listed hold', () => {
    const FRAME = 0.05;
    const withGinger = (state: GameState): GameState => {
      const player = state.players[LOCAL_PLAYER_ID];
      const vending = { soda: 'quick_ginger' as const, endsAtSeconds: state.timeRemainingSeconds - 60 };
      return {
        ...state,
        players: { ...state.players, [LOCAL_PLAYER_ID]: { ...player, barBuffs: { ...player.barBuffs, vending } } },
      };
    };
    /** Seconds of 50 ms frames until `done`, each scaled as main scales them. */
    const secondsUntil = (state: () => GameState, step: (dt: number) => void, done: () => boolean) => {
      let frames = 0;
      for (; !done() && frames < 200; frames++) step(FRAME * buffEffects(state(), LOCAL_PLAYER_ID).holdRate);
      return frames * FRAME;
    };
    const timed = (type: JobType, target: number, tool: ToolId | null, hitId: string, done: (t: Rig) => boolean) => {
      const t = setup([[type, target]], tool);
      t.state = withGinger(t.state);
      return secondsUntil(() => t.state, (dt) => {
        if (tool) t.jobActions.updateWorkHold(dt, true, hitId);
        else t.jobActions.updateItemHold(dt, true, hitId);
      }, () => done(t));
    };
    const finished = (t: Rig) => t.job(0).status === 'done';
    expect(timed('clean_spill', 4, 'mop', 'spill_4', finished)).toBeCloseTo(2.4);
    expect(timed('repair_jukebox', 0, 'jukeboxKey', 'jukebox', finished)).toBeCloseTo(2.4);
    expect(timed('unclog_toilet', 7, 'plunger', 'toilet_7', finished)).toBeCloseTo(2.4);
    expect(timed('take_trash', 2, null, 'trash_bin_2', (t) => t.job(0).progress === 1)).toBeCloseTo(0.8);

    // The search and the lift (and an armed panel action) are the same timer.
    const t = setup([]);
    t.state = withGinger(t.state);
    let searched = false;
    const search = new HoldToAct(SEARCH_HOLD_SECONDS);
    expect(secondsUntil(() => t.state, (dt) => {
      searched = search.update(dt, true, 'scavenge_0') !== null;
    }, () => searched)).toBeCloseTo(0.8);

    // The wiring puzzle is a puzzle, not a hold: its limit stays 10 s.
    expect(PANEL_HOLD_SECONDS.repair).toBe(10);
  });

  it('a second bag needs a new press and an empty hand', () => {
    const t = setup([['take_trash', 2], ['take_trash', 3]]);
    t.jobActions.updateItemHold(1, true, 'trash_bin_2');
    t.jobActions.interact('garbage_disposal');
    t.jobActions.updateItemHold(5, true, 'trash_bin_3');
    expect(t.job(1).progress).toBe(0);
    t.jobActions.updateItemHold(0, false, null);
    pullBag(t, 3);
    t.jobActions.interact('garbage_disposal');
    expect(t.state.jobs.list.map((j) => j.status)).toEqual(['done', 'done']);
  });

  it('E on either SOLD OUT machine with a crate restocks it', () => {
    for (const [first, second] of [[1, 4], [4, 1]]) {
      const t = setup([['restock_vending', 1], ['restock_vending', 4]]);
      t.jobActions.interact('maintenance_fridge');
      t.jobActions.interact('maintenance_fridge');
      expect(t.toasts).toEqual(['Took a drinks crate.']);
      expect(t.jobActions.interact(`vending_${first}`)).toBe(true);
      expect(t.state.jobs.list.map((j) => [j.target, j.status, j.progress])).toEqual(
        [1, 4].map((target) => [target, target === first ? 'done' : 'open',
          target === first ? expect.any(Number) : 0]));
      // The machine left takes a new crate from the fridge.
      expect(t.jobActions.interact(`vending_${second}`)).toBe(false);
      t.jobActions.interact('maintenance_fridge');
      expect(t.jobActions.interact(`vending_${second}`)).toBe(true);
      expect(t.state.jobs.list.map((j) => j.status)).toEqual(['done', 'done']);
    }
  });

  it('E on either empty dispenser with a refill fills it', () => {
    const t = setup([['refill_soap', 0], ['refill_soap', 5]]);
    t.jobActions.interact('soap_shelf');
    t.jobActions.interact('soap_dispenser_5');
    expect(t.job(0)).toMatchObject({ status: 'open', progress: 0 });
    expect(t.job(1).status).toBe('done');
    t.jobActions.interact('soap_shelf');
    t.jobActions.interact('soap_dispenser_0');
    expect(t.job(0).status).toBe('done');
  });

  it('a vending machine that is not sold out falls through to the sale', () => {
    const t = setup([['restock_vending', 4]]);
    expect(t.jobActions.interact('vending_0')).toBe(false);
    expect(t.jobActions.interact('vending_4')).toBe(false);
    t.jobActions.interact('maintenance_fridge');
    expect(t.jobActions.interact('vending_0')).toBe(false);
    expect(heldItem(t.state, LOCAL_PLAYER_ID)).toEqual({ kind: 'crate', jobId: 'job_0' });
  });

  it('the wrong item, or none, hands nothing in', () => {
    const t = setup([['take_trash', 0], ['refill_soap', 1], ['restock_vending', 2]]);
    const targets = ['garbage_disposal', 'soap_dispenser_1', 'vending_2'];
    targets.forEach((id) => t.jobActions.interact(id));
    expect(t.actions).toEqual([]);
    pullBag(t, 0);
    ['soap_dispenser_1', 'vending_2', 'soap_shelf', 'maintenance_fridge'].forEach((id) => t.jobActions.interact(id));
    expect(t.state.jobs.list.map((j) => [j.status, j.progress])).toEqual([['open', 1], ['open', 0], ['open', 0]]);
    expect(t.toasts).toEqual(['Pulled the trash bag.']);
    expect(t.sound.playCoinInsert).not.toHaveBeenCalled();
  });

  it('the jukebox and the toilet need their tool, toasting what is missing', () => {
    const t = setup([['repair_jukebox', 0], ['unclog_toilet', 7]], 'mop');
    expect(press(t, 'jukebox')).toBe(false);
    expect(press(t, 'toilet_7')).toBe(false);
    expect(t.toasts).toEqual(['Needs the Jukebox Key', 'Needs the Plunger']);
    expect(t.sound.playLose).toHaveBeenCalledTimes(2);
    for (const id of ['jukebox', 'toilet_7']) {
      t.jobActions.updateWorkHold(5, true, id);
      expect(t.jobActions.holdProgress).toBe(0);
    }
    expect(t.actions).toEqual([]);
  });

  it('a plunge restarts on another toilet, and on cancel', () => {
    const t = setup([['unclog_toilet', 6], ['unclog_toilet', 7]], 'plunger');
    t.jobActions.updateWorkHold(2.9, true, 'toilet_6');
    t.jobActions.updateWorkHold(2.9, true, 'toilet_7');
    expect(t.actions).toEqual([]);
    t.jobActions.cancel();
    t.jobActions.updateWorkHold(2.9, true, 'toilet_7');
    expect(t.jobActions.holdProgress).toBe(0);
    expect(t.actions).toEqual([]);
  });

  it('does nothing outside a shift', () => {
    const t = setup([['take_trash', 0], ['restock_vending', 1], ['refill_soap', 2], ['unclog_toilet', 3]], 'plunger');
    t.state = { ...t.state, phase: 'pre_shift' };
    for (const id of ['maintenance_fridge', 'soap_shelf', 'garbage_disposal', 'soap_dispenser_2']) {
      expect(t.jobActions.interact(id), id).toBe(true);
    }
    expect(t.jobActions.interact('vending_1')).toBe(false);
    t.jobActions.updateItemHold(5, true, 'trash_bin_0');
    t.jobActions.updateWorkHold(5, true, 'toilet_3');
    expect(t.actions).toEqual([]);
  });

  it('the hint names the next step while carrying', () => {
    const t = setup([['take_trash', 0], ['restock_vending', 1], ['refill_soap', 2]]);
    const hint = () => heldItemHint(heldItem(t.state, LOCAL_PLAYER_ID));
    expect(hint()).toBeNull();
    pullBag(t, 0);
    expect(hint()).toBe('Take the trash bag to the garbage disposal in the maintenance room');
    t.jobActions.interact('garbage_disposal');
    expect(hint()).toBeNull();
    t.jobActions.interact('maintenance_fridge');
    expect(hint()).toBe('Bring the crate to the SOLD OUT Fizz-O-Matic');
    t.jobActions.interact('vending_1');
    t.jobActions.interact('soap_shelf');
    expect(hint()).toBe('Bring the refill to the empty soap dispenser');
    t.jobActions.interact('soap_dispenser_2');
    expect(hint()).toBeNull();
  });
});

describe('Restore Power (V4F)', () => {
  const PANEL = 'electrical_main_panel';
  const act = (state: GameState, action: Action) => dispatch(state, action);
  /** The power cut with a spill still to mop, and the Electrical Kit (or `tool`) in hand. */
  function dark(tool: ToolId = 'repairKit') {
    const t = setup([['clean_spill', 0]], 'wireClippers');
    t.state = act(t.state, { type: 'POWER_CUT', playerId: LOCAL_PLAYER_ID });
    t.hold(tool);
    return t;
  }
  const cash = (t: ReturnType<typeof setup>) => t.state.players[LOCAL_PLAYER_ID].cashCents;
  const frames = (t: ReturnType<typeof setup>, seconds: number, hitId: string | null = PANEL, held = true) => {
    for (let i = Math.round(seconds * 60); i > 0; i--) t.jobActions.updateWorkHold(1 / 60, held, hitId);
  };
  const press = (t: ReturnType<typeof setup>) => t.jobActions.work(workTargetFor(t.state, PANEL)!);

  it('hold F 5 s with the Electrical Kit at the main panel restores the power and pays $3, once', () => {
    const t = dark();
    const before = cash(t);
    expect(workTargetFor(t.state, PANEL)).toEqual({ kind: 'restore_power', jobId: 'restore_power' });
    expect(press(t)).toBe(true);
    frames(t, 2.5);
    expect(t.jobActions.holdProgress).toBeCloseTo(0.5, 5);
    frames(t, 2.4);
    expect([t.state.power.outage, t.actions]).toEqual([true, []]);
    frames(t, 8);
    expect(t.actions).toEqual([{ type: 'JOB_COMPLETE', playerId: LOCAL_PLAYER_ID, jobId: 'restore_power' }]);
    expect(t.state.power.outage).toBe(false);
    expect(cash(t)).toBe(before + 300);
    expect(t.toasts).toEqual(['Power restored! +$3.00.']);
    expect(workTargetFor(t.state, PANEL)).toBeNull();
  });

  it('the panel has no other work, and F does nothing there with the power on', () => {
    const t = setup([['clean_spill', 0], ['repair_jukebox', 0], ['unclog_toilet', 0]], 'wireClippers');
    expect(workTargetFor(t.state, PANEL)).toBeNull();
    expect(workTargetFor(dark().state, 'electrical_camera_panel')).toBeNull();
    for (const tool of ['mop', 'jukeboxKey', 'plunger', 'repairKit'] as const) {
      t.hold(tool);
      frames(t, 6);
    }
    expect(t.actions).toEqual([]);
    // In the dark either: not with their tools.
    for (const tool of ['mop', 'plunger'] as const) {
      const d = dark(tool);
      frames(d, 6);
      expect(d.actions).toEqual([]);
    }
  });

  it('without the kit: playLose and "Needs the Electrical Kit"', () => {
    for (const tool of ['wireClippers', 'toolkit'] as const) {
      const t = dark(tool);
      expect(press(t)).toBe(false);
      expect(t.toasts).toEqual(['Needs the Electrical Kit']);
      expect(t.sound.playLose).toHaveBeenCalledTimes(1);
      frames(t, 6);
      expect(t.actions).toEqual([]);
    }
  });

  it('out of reach a press says "Step closer."; beside the panel is in reach; walking off needs a new press', () => {
    const { x, z, w, stand } = ELECTRICAL_MAIN_PANEL;
    const side = x + w / 2 + WING_HOLD_RANGE_M;
    const t = dark();
    Object.assign(t.player, { x: side + 0.01, z });
    expect(press(t)).toBe(false);
    expect(t.toasts).toEqual(['Step closer.']);
    frames(t, 1);
    // Walking up with the key still down starts nothing.
    Object.assign(t.player, stand);
    frames(t, 6);
    expect(t.actions).toEqual([]);

    frames(t, 1 / 60, PANEL, false);
    Object.assign(t.player, { x: side - 0.01, z });
    expect(press(t)).toBe(true);
    frames(t, 4.9);
    Object.assign(t.player, { x: side + 0.01, z });
    frames(t, 1 / 60);
    expect(t.jobActions.holdProgress).toBe(0);
    Object.assign(t.player, stand);
    frames(t, 6);
    expect(t.actions).toEqual([]);
    frames(t, 1 / 60, PANEL, false);
    frames(t, 5.1);
    expect(t.actions).toHaveLength(1);
  });

  it('looking off the panel breaks the hold, and it needs a new press', () => {
    for (const elsewhere of [null, 'spill_4']) {
      const t = dark();
      press(t);
      frames(t, 3);
      frames(t, 1 / 60, elsewhere);
      expect(t.jobActions.holdProgress).toBe(0);
      frames(t, 6);
      expect([t.jobActions.holdProgress, t.actions]).toEqual([0, []]);
      frames(t, 1 / 60, PANEL, false);
      frames(t, 5.1);
      expect(t.actions).toHaveLength(1);
    }
  });

  it('a worker who finishes first ends the hold: no JOB_COMPLETE, no pay', () => {
    const t = dark();
    const before = cash(t);
    press(t);
    frames(t, 3);
    t.state = act(t.state, { type: 'POWER_RESTORED' });
    frames(t, 1 / 60);
    expect(t.jobActions.holdProgress).toBe(0);
    frames(t, 8);
    expect([t.actions, t.toasts, cash(t)]).toEqual([[], [], before]);
  });

  it('F still down after the restore starts no other job', () => {
    const t = dark();
    frames(t, 5.1);
    expect(t.actions).toHaveLength(1);
    t.hold('mop');
    frames(t, 6, 'spill_0');
    expect(t.actions).toHaveLength(1);
    frames(t, 1 / 60, 'spill_0', false);
    frames(t, 6, 'spill_0');
    expect(t.job(0).status).toBe('done');
  });

  it('cancel(), the bell, a restart and a shakedown end the hold', () => {
    const ends: Record<string, (t: ReturnType<typeof setup>) => void> = {
      cancel: (t) => t.jobActions.cancel(),
      bell: (t) => { t.state = act(t.state, { type: 'TICK_TIMER', deltaSeconds: 1e6 }); },
      restart: (t) => { t.state = act(t.state, { type: 'START_RUN' }); },
      catch: (t) => {
        t.state = act(t.state, { type: 'MARK_OUTFIT_WANTED', playerId: LOCAL_PLAYER_ID });
        t.state = act(t.state, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId: LOCAL_PLAYER_ID });
      },
    };
    for (const [name, end] of Object.entries(ends)) {
      const t = dark();
      frames(t, 5 - 1 / 60);
      end(t);
      frames(t, 3);
      expect([t.actions, t.toasts], name).toEqual([[], []]);
    }
  });
});
