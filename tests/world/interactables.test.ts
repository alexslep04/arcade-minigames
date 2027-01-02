import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { handsFullReason, heldItem, TOOL_IDS } from '../../src/sim/equipment';
import { openBays } from '../../src/sim/shelves';
import type { GameState, JobType, ShelfBayId, ToolId } from '../../src/sim/types';
import {
  INTERACT_RANGE_OVERRIDES,
  InteractableManager,
  KEYCARD_DOOR_LOCKED_PROMPT,
  MAINTENANCE_DOOR_LOCKED_PROMPT,
  darkMachinePrompt,
  isLiftButtonId,
  isMachineSlotId,
  isOuterDoorId,
  isSoapDispenserId,
  isToiletId,
  isToolSpotId,
  isTrashBinId,
  isVentId,
  parseSoapDispenserId,
  parseToiletId,
  parseTrashBinId,
  toolSpotPrompt,
  type InteractableContext,
  type InteractableId,
} from '../../src/world/interactables';
import { JUKEBOX_SPOTS, type JukeboxId } from '../../src/world/jukeboxes';
import { withCash, withTool } from '../sim/testHelpers';

function cameraAtOrigin(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 50);
  camera.position.set(0, 0, 1.5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  return camera;
}

function boxAtOrigin(): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  mesh.updateMatrixWorld(true);
  return mesh;
}

/** A shift with only these jobs and cabinet 2 broken. */
function shift(specs: Array<[JobType, number]>, tool: ToolId | null = null): GameState {
  let state = dispatch(withCash(createInitialState(() => 0.5), 1000), { type: 'START_SHIFT', playerId: P });
  state = withTool(state, P, tool);
  return {
    ...state,
    jobs: {
      ...state.jobs,
      list: specs.map(([type, target], i) => ({
        id: `job_${i}`, type, target, status: 'open' as const, progress: 0,
      })),
    },
    cabinets: { ...state.cabinets, broken: state.cabinets.broken.map((_, i) => i === 2) },
  };
}

function withOverrideCards(state: GameState, cards: number): GameState {
  const player = state.players[P];
  return {
    ...state,
    players: { ...state.players, [P]: { ...player, staff: { ...player.staff, overrideCards: cards } } },
  };
}

describe('InteractableManager V3B2 equipment prompts', () => {
  it('a broken cabinet reads OUT OF ORDER, actionable only when the panel can open', () => {
    const mgr = new InteractableManager();
    mgr.registerMachineSlot('cabinet_2', 'snake', boxAtOrigin());
    const aim = (state: GameState) => mgr.update(cameraAtOrigin(), state, P);
    const bare = shift([['repair', 2]], 'mop');

    const locked = aim(bare);
    expect(locked?.id).toBe('cabinet_2');
    expect(locked?.prompt).toMatch(/^OUT OF ORDER/);
    expect(locked?.actionable).toBe(false);
    for (const tool of ['cabinetKey', 'toolkit', 'skimmer'] as const) {
      const mopBack = dispatch(bare, { type: 'RETURN_TOOL', playerId: P, tool: 'mop' });
      expect(aim(withTool(mopBack, P, tool))?.actionable, tool).toBe(true);
    }
    expect(aim(withOverrideCards(bare, 1))?.actionable).toBe(true);
  });

  it('a jammed claw is not actionable while unjam is missing a tool', () => {
    const mgr = new InteractableManager();
    mgr.register('claw_machine_1', boxAtOrigin());
    const aim = (state: GameState) => mgr.update(cameraAtOrigin(), state, P);

    expect(aim(shift([['unjam_claw', 1]], 'cabinetKey'))).toEqual({
      id: 'claw_machine_1', prompt: 'JAMMED · [Hold F] Unjam (Job) — Needs the Toolkit', actionable: false,
    });
    expect(aim(shift([['unjam_claw', 1]]))?.prompt).toBe('JAMMED · [Hold F] Unjam (Job) — Needs the Toolkit');
    expect(aim(shift([['unjam_claw', 1]], 'toolkit'))).toEqual({
      id: 'claw_machine_1', prompt: 'JAMMED · [Hold F] Unjam (Job)', actionable: true,
    });
  });
});

describe('the manager (V3C2: no coin bag)', () => {
  const aimAt = (id: 'manager' | 'job_board', state: GameState) => {
    const mgr = new InteractableManager();
    mgr.register(id, boxAtOrigin());
    return mgr.update(cameraAtOrigin(), state, P);
  };

  it('the manager offers no hand-in', () => {
    const prompts: string[] = [];
    for (const tool of [null, 'cabinetKey', 'toolkit', 'mop', 'skimmer'] as const) {
      const state = shift([['repair', 4]], tool);
      for (const tickets of [0, state.quota]) {
        const prompt = aimAt('manager', { ...state, tickets })?.prompt ?? '';
        prompts.push(prompt);
        if (tickets === state.quota) {
          expect(aimAt('manager', { ...state, tickets }), String(tool))
            .toEqual({ id: 'manager', prompt: '[E] Clock Out Early — Quota Met!', actionable: true });
        }
      }
    }
    for (const prompt of prompts) expect(prompt).not.toContain('Hand In Coins');
  });

  it('below quota, the manager says that clocking out ends the run, whatever cash is left', () => {
    const state = shift([]);
    for (const cashCents of [0, 5000]) {
      state.tickets = state.quota - 1;
      state.players[P].cashCents = cashCents;
      expect(aimAt('manager', state), String(cashCents))
        .toEqual({ id: 'manager', prompt: '[E] Clock Out — Ends Your Run', actionable: true });
      state.tickets = state.quota;
      expect(aimAt('manager', state)?.prompt).toBe('[E] Clock Out Early — Quota Met!');
    }
  });

  it('below quota, the manager says when the locker holds enough to reach it', () => {
    const state = { ...shift([]), quota: 500, tickets: 300 };
    const { locker } = state.players[P];
    locker.tickets = 199;
    expect(aimAt('manager', state)?.prompt).toBe('[E] Clock Out — Ends Your Run');
    locker.tickets = 950;
    expect(aimAt('manager', state)).toEqual({
      id: 'manager',
      prompt: '[E] Clock Out — Ends Your Run · 200 more are in your locker. Carry them to make quota.',
      actionable: true,
    });
    expect(aimAt('manager', { ...state, tickets: 500 })?.prompt).toBe('[E] Clock Out Early — Quota Met!');
  });

  it('at $0 a cabinet refuses with its usual reason', () => {
    const mgr = new InteractableManager();
    mgr.registerMachineSlot('cabinet_3', 'snake', boxAtOrigin());
    const aim = mgr.update(cameraAtOrigin(), withCash(shift([]), 0), P);
    expect(aim?.prompt).toMatch(/\$1\.00 \(Not enough cash\)/);
    expect(aim?.actionable).toBe(false);
  });

  it('the job board opens the board', () => {
    expect(aimAt('job_board', shift([], 'cabinetKey')))
      .toEqual({ id: 'job_board', prompt: '[E] Job Board', actionable: true });
  });
});

/** A 1 m box whose near face is `distance` metres down -Z from the origin. */
function boxAhead(distance: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  mesh.position.set(0, 0, -(distance + 0.5));
  mesh.updateMatrixWorld(true);
  return mesh;
}

function cameraLookingDownMinusZ(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 50);
  camera.position.set(0, 0, 0);
  camera.lookAt(0, 0, -1);
  camera.updateMatrixWorld(true);
  return camera;
}

describe('InteractableManager per-id reach (V3B2)', () => {
  const aim = (mgr: InteractableManager, state: GameState) => mgr.update(cameraLookingDownMinusZ(), state, P);

  it('gives the job board 4.5 m and leaves everything else at 3.0 m', () => {
    expect(INTERACT_RANGE_OVERRIDES).toEqual({ job_board: 4.5 });
  });

  it('a cabinet at 3.2 m is not hit, one at 2.9 m is', () => {
    const state = shift([]);
    const far = new InteractableManager();
    far.registerMachineSlot('cabinet_2', 'snake', boxAhead(3.2));
    expect(aim(far, state)).toBeNull();
    const near = new InteractableManager();
    near.registerMachineSlot('cabinet_2', 'snake', boxAhead(2.9));
    expect(aim(near, state)?.id).toBe('cabinet_2');
  });

  it('the job board is hit at 4.4 m but not at 4.6 m', () => {
    const state = createInitialState(() => 0.5);
    const at44 = new InteractableManager();
    at44.register('job_board', boxAhead(4.4));
    expect(aim(at44, state)).toEqual({ id: 'job_board', prompt: '[E] Job Board', actionable: true });
    const at46 = new InteractableManager();
    at46.register('job_board', boxAhead(4.6));
    expect(aim(at46, state)).toBeNull();
  });

  it('a nearer in-range target still wins over the board behind it', () => {
    const mgr = new InteractableManager();
    mgr.register('job_board', boxAhead(4.4));
    mgr.register('manager', boxAhead(1.8));
    expect(aim(mgr, createInitialState(() => 0.5))?.id).toBe('manager');
  });

  it('a target beyond its own reach is ignored, so the board behind it wins', () => {
    const mgr = new InteractableManager();
    mgr.register('job_board', boxAhead(4.4));
    mgr.register('manager', boxAhead(3.2));
    expect(aim(mgr, createInitialState(() => 0.5))?.id).toBe('job_board');
  });

  it('an occluder beyond 3.0 m still blocks the board', () => {
    const mgr = new InteractableManager();
    mgr.register('job_board', boxAhead(4.4));
    mgr.registerOccluder(boxAhead(3.5));
    expect(aim(mgr, createInitialState(() => 0.5))).toBeNull();
  });
});

describe('tool spot prompts (V3B2)', () => {
  it('taking a tool says what it is for; returning it does not', () => {
    expect(toolSpotPrompt('repairKit', false)).toBe('[E] Take Electrical Kit — restores the power after a cut');
    expect(toolSpotPrompt('toolkit', false)).toBe('[E] Take Toolkit — repairs cabinets, unjams claws, boosts and wipes');
    expect(toolSpotPrompt('toolkit', true)).toBe('[E] Return Toolkit');
    expect(toolSpotPrompt('cabinetKey', false)).toBe('[E] Take Cabinet Key — opens panels and pulls hoppers');
    expect(toolSpotPrompt('skimmer', true)).toBe('[E] Return Skimmer');
  });

  it('isToolSpotId recognises the tool spots only', () => {
    for (const tool of TOOL_IDS) expect(isToolSpotId(`tool_spot_${tool}`)).toBe(true);
    expect(isToolSpotId('tool_spot_wrench')).toBe(false);
    expect(isToolSpotId('job_board')).toBe(false);
  });

  it('aiming at a spot offers Take, then Return once carried, and nothing before the shift', () => {
    const mgr = new InteractableManager();
    mgr.register('tool_spot_mop', boxAtOrigin());
    const aim = (state: GameState) => mgr.update(cameraAtOrigin(), state, P);
    expect(aim(shift([]))).toEqual({ id: 'tool_spot_mop', prompt: '[E] Take Mop — cleans spills', actionable: true });
    expect(aim(shift([], 'mop'))).toEqual({ id: 'tool_spot_mop', prompt: '[E] Return Mop', actionable: true });
    expect(aim(createInitialState(() => 0.5))?.actionable).toBe(false);
  });
});

describe('one job item at a time (V3C)', () => {
  const spot = (tool: ToolId) => {
    const mgr = new InteractableManager();
    mgr.register(`tool_spot_${tool}`, boxAtOrigin());
    return (state: GameState) => mgr.update(cameraAtOrigin(), state, P);
  };
  const holdingGlass = (): GameState =>
    dispatch(shift([['collect_glasses', 0]]), { type: 'JOB_PICK_GLASS', playerId: P });

  it('a full-hands tool spot says why and is not actionable', () => {
    expect(spot('toolkit')(shift([], 'mop'))).toEqual(
      { id: 'tool_spot_toolkit', prompt: '[E] Take Toolkit — Put back the Mop first', actionable: false });
    expect(spot('mop')(holdingGlass())).toEqual(
      { id: 'tool_spot_mop', prompt: '[E] Take Mop — Finish collecting the glasses first', actionable: false });
    let full = holdingGlass();
    for (let i = 1; i < 3; i++) full = dispatch(full, { type: 'JOB_PICK_GLASS', playerId: P });
    expect(spot('mop')(full)?.prompt).toBe('[E] Take Mop — Hand the glasses to the bartender first');
  });

  it('the spot of a tool in the locker says so and is not actionable', () => {
    const stored = dispatch(shift([], 'mop'), { type: 'LOCKER_STORE', playerId: P, item: { kind: 'tool' } });
    expect(spot('mop')(stored)).toEqual({ id: 'tool_spot_mop', prompt: 'In your locker', actionable: false });
    expect(spot('toolkit')(stored)?.prompt).toBe('[E] Take Toolkit — repairs cabinets, unjams claws, boosts and wipes');
  });

  it('a held Cabinet Key goes back with no coin rule', () => {
    // A key that has opened a panel and pulled a hopper still goes straight back.
    const pulled = dispatch(shift([], 'cabinetKey'),
      { type: 'CABINET_TAMPER', playerId: P, slotIndex: 5, tamper: 'pull' });
    for (const state of [shift([], 'cabinetKey'), pulled]) {
      expect(spot('cabinetKey')(state)).toEqual({
        id: 'tool_spot_cabinetKey', prompt: '[E] Return Cabinet Key', actionable: true,
      });
      expect(handsFullReason(state, P)).toBe('Put back the Cabinet Key first');
      expect(heldItem(state, P)).toEqual({ kind: 'tool', tool: 'cabinetKey' });
    }
    expect(pulled.players[P].staff).toEqual(shift([], 'cabinetKey').players[P].staff);
  });

  it('with the deed in hand every game and item says why not', () => {
    const base = shift([['collect_glasses', 0], ['take_trash', 0]]);
    const state: GameState = { ...base, tickets: 5000, heist: { ...base.heist, deed: 'hands' } };
    const mgrFor = (id: InteractableId) => {
      const mgr = new InteractableManager();
      if (id === 'cabinet_0') mgr.registerMachineSlot(id, state.machineSlotAssignment[0], boxAtOrigin());
      else mgr.register(id, boxAtOrigin());
      return mgr.update(cameraAtOrigin(), state, P);
    };
    for (const id of ['cabinet_0', 'claw_machine_0', 'glass_0_0', 'trash_bin_0', 'tool_spot_mop'] as InteractableId[]) {
      const hit = mgrFor(id);
      expect(hit?.actionable, id).toBe(false);
      expect(hit?.prompt, id).toContain('Carry the deed out first');
    }
  });

  it('a glass with full hands says why', () => {
    const mgr = new InteractableManager();
    mgr.register('glass_0_0', boxAtOrigin());
    const aim = (state: GameState) => mgr.update(cameraAtOrigin(), state, P);
    expect(aim(shift([['collect_glasses', 0]], 'mop'))).toEqual(
      { id: 'glass_0_0', prompt: '[E] Pick up glass (Job) — Put back the Mop first', actionable: false });
    expect(aim(holdingGlass())).toEqual(
      { id: 'glass_0_0', prompt: '[E] Pick up glass (Job)', actionable: true });
  });

  describe('with two glasses jobs open', () => {
    const otherSetGlass = 'glass_3_1';
    const aim = (picks: number) => {
      const mgr = new InteractableManager();
      mgr.register(otherSetGlass, boxAtOrigin());
      let state = shift([['collect_glasses', 1], ['collect_glasses', 3]]);
      for (let i = 0; i < picks; i++) state = dispatch(state, { type: 'JOB_PICK_GLASS', playerId: P });
      return mgr.update(cameraAtOrigin(), state, P);
    };

    it('a glass from the other set can be picked up with one in hand', () => {
      for (const picks of [1, 2]) {
        expect(aim(picks)).toEqual({ id: otherSetGlass, prompt: '[E] Pick up glass (Job)', actionable: true });
      }
    });

    it('a fourth glass is refused: hand in the three first', () => {
      expect(aim(3)).toEqual({
        id: otherSetGlass,
        prompt: '[E] Pick up glass (Job) — Hand the glasses to the bartender first',
        actionable: false,
      });
    });
  });

  it('the bartender offers the hand-over only with a full set', () => {
    const mgr = new InteractableManager();
    mgr.register('bartender', boxAtOrigin());
    const aim = (state: GameState) => mgr.update(cameraAtOrigin(), state, P);
    const order = { id: 'bartender', prompt: '[E] Order Drinks — The Token Tap', actionable: true };
    let state = shift([['collect_glasses', 0]]);
    for (const progress of [0, 1, 2]) {
      expect(state.jobs.list[0].progress).toBe(progress);
      expect(aim(state)).toEqual(order);
      state = dispatch(state, { type: 'JOB_PICK_GLASS', playerId: P });
    }
    expect(aim(state)).toEqual({ id: 'bartender', prompt: '[E] Hand Over Glasses (3/3)', actionable: true });
    expect(aim({ ...state, phase: 'pre_shift' })).toEqual(
      { id: 'bartender', prompt: 'The Token Tap — Opens when Shift starts', actionable: false });
    expect(aim(dispatch(state, { type: 'JOB_COMPLETE', playerId: P, jobId: 'job_0' }))).toEqual(order);
  });
});

describe('the maintenance room supplies (V4B)', () => {
  type SupplyId = 'maintenance_fridge' | 'soap_shelf' | 'garbage_disposal';
  const aim = (id: SupplyId, state: GameState) => {
    const mgr = new InteractableManager();
    mgr.register(id, boxAtOrigin());
    return mgr.update(cameraAtOrigin(), state, P);
  };
  /** A shift with these jobs, the first one's item in hand. */
  const holding = (specs: Array<[JobType, number]>): GameState =>
    dispatch(shift(specs), { type: 'JOB_TAKE_ITEM', playerId: P, jobId: 'job_0' });

  it.each([
    { id: 'maintenance_fridge', job: 'restock_vending', take: '[E] Take Drinks Crate (Job)',
      carrying: "Drinks Fridge — You're carrying a crate", none: 'Drinks Fridge — No machine needs restocking' },
    { id: 'soap_shelf', job: 'refill_soap', take: '[E] Take Soap Refill (Job)',
      carrying: "Soap Shelf — You're carrying a refill", none: 'Soap Shelf — No dispenser needs a refill' },
  ] as const)('$id follows its jobs and the hands', ({ id, job, take, carrying, none }) => {
    const refused = (prompt: string) => ({ id, prompt, actionable: false });
    expect(aim(id, shift([[job, 1]]))).toEqual({ id, prompt: take, actionable: true });
    expect(aim(id, shift([[job, 1]], 'mop'))).toEqual(refused(`${take} — Put back the Mop first`));
    expect(aim(id, holding([['take_trash', 0], [job, 1]]))).toEqual(refused(`${take} — Dump the trash bag first`));
    // An item in hand is said first, even with a second job of the type waiting.
    expect(aim(id, holding([[job, 1], [job, 2]]))).toEqual(refused(carrying));
    // Nothing to do beats full hands; a finished job no longer counts.
    expect(aim(id, shift([]))).toEqual(refused(none));
    expect(aim(id, shift([], 'mop'))).toEqual(refused(none));
    const done = dispatch(holding([[job, 1]]), { type: 'JOB_DELIVER_ITEM', playerId: P, jobId: 'job_0' });
    expect(aim(id, done)).toEqual(refused(none));
    expect(aim(id, { ...shift([[job, 1]]), phase: 'pre_shift' })).toEqual(refused(''));
  });

  it('the garbage disposal takes a held trash bag only', () => {
    const id = 'garbage_disposal';
    const idle = { id, prompt: 'Garbage Disposal', actionable: false };
    expect(aim(id, holding([['take_trash', 0]]))).toEqual({ id, prompt: '[E] Dump Trash Bag (Job)', actionable: true });
    expect(aim(id, shift([['take_trash', 0]]))).toEqual(idle);
    expect(aim(id, holding([['restock_vending', 0]]))).toEqual(idle);
    expect(aim(id, shift([], 'mop'))).toEqual(idle);
    expect(aim(id, { ...holding([['take_trash', 0]]), phase: 'pre_shift' })).toEqual({ id, prompt: '', actionable: false });
  });
});

describe('the Fizz-O-Matics and the jukebox (V4B)', () => {
  const aim = (id: 'vending_1' | JukeboxId, state: GameState) => {
    const mgr = new InteractableManager();
    mgr.register(id, boxAtOrigin());
    return mgr.update(cameraAtOrigin(), state, P);
  };
  const preShift = (state: GameState): GameState => ({ ...state, phase: 'pre_shift' });

  it('vending prompts by phase, stock, cash and a carried crate', () => {
    const id = 'vending_1';
    const reads = (prompt: string, actionable: boolean) => ({ id, prompt, actionable });
    const buy = reads('[E] Fizz-O-Matic — $0.50', true);
    const soldOut = reads('Fizz-O-Matic — SOLD OUT', false);
    expect(aim(id, preShift(shift([['restock_vending', 1]]))))
      .toEqual(reads('Fizz-O-Matic — Opens when your shift starts', false));
    expect(aim(id, withCash(shift([]), 50))).toEqual(buy);
    expect(aim(id, withCash(shift([]), 49))).toEqual(reads('Fizz-O-Matic — $0.50 (Not enough cash)', false));
    // Another machine's job leaves this one in stock.
    expect(aim(id, shift([['restock_vending', 0]]))).toEqual(buy);
    expect(aim(id, shift([['restock_vending', 1]]))).toEqual(soldOut);
    expect(aim(id, withCash(shift([['restock_vending', 1]]), 0))).toEqual(soldOut);
    // A crate taken for any machine restocks this one; another job's item does not.
    const crate = dispatch(shift([['restock_vending', 0], ['restock_vending', 1]]),
      { type: 'JOB_TAKE_ITEM', playerId: P, jobId: 'job_0' });
    expect(aim(id, crate)).toEqual(reads('[E] Restock Fizz-O-Matic (Job)', true));
    const soap = dispatch(shift([['refill_soap', 0], ['restock_vending', 1]]),
      { type: 'JOB_TAKE_ITEM', playerId: P, jobId: 'job_0' });
    expect(aim(id, soap)).toEqual(soldOut);
  });

  it('jukebox prompts', () => {
    const id = 'jukebox';
    const playing = { id, prompt: 'Jukebox — Now Playing', actionable: false };
    const broken = shift([['repair_jukebox', 0]]);
    expect(aim(id, shift([]))).toEqual(playing);
    expect(aim(id, preShift(broken))).toEqual(playing);
    expect(aim(id, broken))
      .toEqual({ id, prompt: '[Hold F] Repair Jukebox (Job) — Needs the Jukebox Key', actionable: false });
    expect(aim(id, shift([['repair_jukebox', 0]], 'toolkit')))
      .toEqual({ id, prompt: '[Hold F] Repair Jukebox (Job) — Needs the Jukebox Key', actionable: false });
    const ready = shift([['repair_jukebox', 0]], 'jukeboxKey');
    expect(aim(id, ready)).toEqual({ id, prompt: '[Hold F] Repair Jukebox (Job)', actionable: true });
    expect(aim(id, dispatch(ready, { type: 'JOB_COMPLETE', playerId: P, jobId: 'job_0' }))).toEqual(playing);
  });

  it('the other jukeboxes play on while the Token Tap\'s is broken, and offer no key (V6)', () => {
    expect(JUKEBOX_SPOTS).toHaveLength(6);
    for (const { id } of JUKEBOX_SPOTS.slice(1)) {
      const playing = { id, prompt: 'Jukebox — Now Playing', actionable: false };
      for (const state of [shift([]), shift([['repair_jukebox', 0]]), shift([['repair_jukebox', 0]], 'jukeboxKey'), preShift(shift([]))]) {
        expect(aim(id, state)).toEqual(playing);
      }
    }
  });
});

describe('prompts in the dark (V4F)', () => {
  it('the jukebox reads Power out, unless it waits for its repair', () => {
    const id = 'jukebox';
    const reads = (state: GameState) => aim(id, state)!.prompt;
    expect(aim(id, inTheDark(shift([])))).toEqual({ id, prompt: 'Jukebox — Power out', actionable: false });
    expect(reads(inTheDark(shift([['repair_jukebox', 0]], 'jukeboxKey')))).toBe('[Hold F] Repair Jukebox (Job)');
    expect(reads(shift([]))).toBe('Jukebox — Now Playing');
    // The others have no job, so the dark is all they can say (V6).
    for (const { id: other } of JUKEBOX_SPOTS.slice(1)) {
      expect(aim(other, inTheDark(shift([['repair_jukebox', 0]], 'jukeboxKey')))).toEqual({ id: other, prompt: 'Jukebox — Power out', actionable: false });
    }
  });

  const inTheDark = (state: GameState): GameState => ({ ...state, power: { ...state.power, outage: true, powerCut: true } });
  const aim = (id: InteractableId, state: GameState, context?: InteractableContext) => {
    const mgr = new InteractableManager();
    if (isMachineSlotId(id)) mgr.registerMachineSlot(id, 'snake', boxAtOrigin());
    else mgr.register(id, boxAtOrigin());
    return mgr.update(cameraAtOrigin(), state, P, context);
  };
  /** Nothing can be afforded, so any price check would show. */
  const broke = (state: GameState): GameState =>
    ({ ...state, tickets: 0, players: { ...state.players, [P]: { ...state.players[P], cashCents: 0 } } });

  it('every cabinet reads as a broken one, whoever was on it', () => {
    for (const id of ['cabinet_2', 'cabinet_3'] as const) {
      // Each keeps its own record on show.
      const { cabinetRecords } = shift([]);
      const slot = Number(id.slice('cabinet_'.length));
      const prompt = `OUT OF ORDER · Today's Best ${cabinetRecords[slot]}`;
      expect(aim(id, inTheDark(broke(shift([]))))).toEqual({ id, prompt, actionable: false });
      expect(aim(id, inTheDark(broke(shift([], 'toolkit')))), id).toEqual({ id, prompt, actionable: true });
      expect(aim(id, inTheDark(shift([])), { occupiedMachines: new Set([id]) })!.prompt).toBe(prompt);
    }
    expect(aim('cabinet_3', shift([]))!.prompt).toContain('[E] Play');
  });

  it('claws, slots, the kiosk, the wheel and the Fizz-O-Matics are out, and say no price', () => {
    for (const [id, prompt] of [
      ['claw_machine_1', 'Prize Claw — OUT OF ORDER'],
      ['slots_3', 'Slots (Lucky Lounge) — Power out'],
      ['scratch_kiosk', 'Lucky Scratch-Off — Power out'],
      ['money_wheel', 'Big Money Wheel — Power out'],
      ['vending_1', 'Fizz-O-Matic — Power out'],
    ] as const) {
      const lit = shift([]);
      for (const state of [lit, broke(lit)]) {
        expect(aim(id, inTheDark(state)), id).toEqual({ id, prompt, actionable: false });
        expect(darkMachinePrompt(state, P, id), id).toBeNull();
      }
      expect(aim(id, lit)!.prompt).not.toBe(prompt);
      // A customer standing at it changes nothing.
      expect(aim(id, inTheDark(lit), { takenSeats: new Set([id]) })!.prompt, id).toBe(prompt);
      // Outside a shift the power is never out.
      expect(aim(id, { ...inTheDark(lit), phase: 'pre_shift' }), id).toEqual(aim(id, { ...lit, phase: 'pre_shift' }));
    }
  });

  it('the jobs go on: a jammed claw, and a SOLD OUT machine for a crate', () => {
    const jammed = shift([['unjam_claw', 1]], 'toolkit');
    expect(aim('claw_machine_1', jammed)!.actionable).toBe(true);
    expect(aim('claw_machine_1', inTheDark(jammed))).toEqual(aim('claw_machine_1', jammed));

    const soldOut = shift([['restock_vending', 1]]);
    expect(aim('vending_1', inTheDark(soldOut))!.prompt).toBe('Fizz-O-Matic — Power out');
    const crate = dispatch(inTheDark(soldOut), { type: 'JOB_TAKE_ITEM', playerId: P, jobId: 'job_0' });
    expect(aim('vending_1', crate)).toEqual({ id: 'vending_1', prompt: '[E] Restock Fizz-O-Matic (Job)', actionable: true });
    // Only the machine that needs it.
    expect(aim('vending_0', crate)!.prompt).toBe('Fizz-O-Matic — Power out');
  });

  it('the dealers, plinko and the bar stay open', () => {
    for (const id of ['blackjack_seat_0', 'roulette_seat_1', 'plinko_0', 'casino_war_seat_0', 'bartender'] as const) {
      const state = shift([]);
      expect(aim(id, inTheDark(state)), id).toEqual(aim(id, state));
    }
  });
});

describe('trash bins, soap dispensers and toilets (V4B)', () => {
  const aim = (id: InteractableId, state: GameState, context?: InteractableContext) => {
    const mgr = new InteractableManager();
    mgr.register(id, boxAtOrigin());
    return mgr.update(cameraAtOrigin(), state, P, context);
  };
  const take = (state: GameState, jobId = 'job_0') => dispatch(state, { type: 'JOB_TAKE_ITEM', playerId: P, jobId });

  it('parses their ids, only for targets that exist', () => {
    expect(['trash_bin_0', 'trash_bin_5', 'trash_bin_6', 'trash_bin_05', 'trash_bin_', 'xtrash_bin_1']
      .map(parseTrashBinId)).toEqual([0, 5, null, null, null, null]);
    expect(['soap_dispenser_5', 'soap_dispenser_6', 'soap_shelf'].map(parseSoapDispenserId)).toEqual([5, null, null]);
    expect(['toilet_9', 'toilet_10', 'stall_door_1'].map(parseToiletId)).toEqual([9, null, null]);
    expect([isTrashBinId('trash_bin_1'), isSoapDispenserId('soap_dispenser_1'), isToiletId('toilet_1')])
      .toEqual([true, true, true]);
    expect([isTrashBinId('toilet_1'), isSoapDispenserId('trash_bin_1'), isToiletId('soap_dispenser_1')])
      .toEqual([false, false, false]);
  });

  it('bin, dispenser and toilet prompts', () => {
    const bin = '[Hold E] Pull Trash Bag (Job)';
    const jobs: Array<[JobType, number]> = [['take_trash', 2], ['refill_soap', 4], ['unclog_toilet', 7], ['take_trash', 3]];
    const reads = (id: InteractableId, prompt: string, actionable: boolean) => ({ id, prompt, actionable });
    expect(aim('trash_bin_2', shift(jobs))).toEqual(reads('trash_bin_2', bin, true));
    expect(aim('trash_bin_2', shift(jobs, 'plunger')))
      .toEqual(reads('trash_bin_2', `${bin} — Put back the Plunger first`, false));
    expect(aim('trash_bin_3', take(shift(jobs))))
      .toEqual(reads('trash_bin_3', `${bin} — Dump the trash bag first`, false));

    const empty = reads('soap_dispenser_4', 'Soap Dispenser — Empty (refills are in the basement storage)', false);
    expect(aim('soap_dispenser_4', shift(jobs))).toEqual(empty);
    expect(aim('soap_dispenser_4', take(shift(jobs)))).toEqual(empty);
    expect(aim('soap_dispenser_4', take(shift(jobs), 'job_1')))
      .toEqual(reads('soap_dispenser_4', '[E] Refill Soap (Job)', true));

    const unclog = '[Hold F] Unclog Toilet (Job)';
    expect(aim('toilet_7', shift(jobs))).toEqual(reads('toilet_7', `${unclog} — Needs the Plunger`, false));
    expect(aim('toilet_7', shift(jobs, 'mop'))).toEqual(reads('toilet_7', `${unclog} — Needs the Plunger`, false));
    expect(aim('toilet_7', shift(jobs, 'plunger'))).toEqual(reads('toilet_7', unclog, true));

    for (const id of ['trash_bin_2', 'soap_dispenser_4', 'toilet_7'] as const) {
      expect(aim(id, { ...shift(jobs, 'plunger'), phase: 'pre_shift' })).toEqual(reads(id, '', false));
    }
  });

  it('every held item has an actionable hand-in somewhere', () => {
    const handIns: Array<[JobType, InteractableId]> = [
      ['take_trash', 'garbage_disposal'], ['restock_vending', 'vending_3'], ['refill_soap', 'soap_dispenser_3'],
      ['restock_stockroom', 'prize_counter'],
    ];
    const ids = handIns.map(([, id]) => id);
    for (const [type, handIn] of handIns) {
      const carrying = take(shift([[type, 3]]));
      expect(heldItem(carrying, P)).not.toBeNull();
      const open = ids.filter((id) => {
        const hit = aim(id, carrying);
        return hit?.actionable && hit.prompt.startsWith('[E]') && hit.prompt.includes('(Job)');
      });
      expect(open, type).toEqual([handIn]);
    }
  });

  it('the storage shelves: what a free bay, a home spot and a supply say (V9)', () => {
    const read = (id: InteractableId, state: GameState) => {
      const mgr = new InteractableManager();
      mgr.register(id, boxAtOrigin());
      const hit = mgr.update(cameraAtOrigin(), state, P);
      return hit && [hit.prompt, hit.actionable];
    };
    const use = (state: GameState, type: 'SHELF_PUT' | 'SHELF_TAKE', at: ShelfBayId) => dispatch(state, { type, playerId: P, bay: at });
    const jobs: Array<[JobType, number]> = [['refill_soap', 0], ['load_ticket_rolls', 4], ['take_trash', 0]];
    const empty = shift(jobs);
    const bays = [...openBays(empty.shelves.seed)];
    const bay = bays.find((id) => id.startsWith('shelf_3_'))!;
    const last = bays.find((id) => id.startsWith('shelf_4_'))!;

    // With free hands an empty bay is nothing at all.
    expect(read(bay, empty)).toBeNull();
    const kit = shift(jobs, 'toolkit');
    expect(read(bay, kit)).toEqual(['[E] Place Toolkit', true]);
    for (const phase of ['pre_shift', 'report'] as const) expect(read(bay, { ...kit, phase })).toBeNull();
    const stored = use(kit, 'SHELF_PUT', bay);
    expect(read(bay, stored)).toEqual(['[E] Take Toolkit', true]);
    expect(read(last, stored)).toBeNull();
    expect(read('tool_spot_toolkit', stored)).toEqual(['Toolkit — on a shelf in the basement storage, SODA row', false]);
    expect(read('tool_spot_mop', stored)).toEqual(['[E] Take Mop — cleans spills', true]);
    const mop = dispatch(stored, { type: 'TAKE_TOOL', playerId: P, tool: 'mop' });
    expect(read(bay, mop)).toEqual(['[E] Take Toolkit — Put back the Mop first', false]);
    expect(read(last, mop)).toEqual(['[E] Place Mop', true]);
    const back = use(stored, 'SHELF_TAKE', bay);
    expect([read(bay, back), read('tool_spot_toolkit', back)]).toEqual([['[E] Place Toolkit', true], ['[E] Return Toolkit', true]]);

    for (const [jobId, supply, label, source] of [
      ['job_0', 'soap_shelf', 'Soap Refill', 'Soap Shelf'], ['job_1', 'ticket_roll_shelf', 'Ticket Roll', 'Ticket Roll Shelf'],
    ] as const) {
      const held = dispatch(empty, { type: 'JOB_TAKE_ITEM', playerId: P, jobId });
      expect(read(last, held)).toEqual([`[E] Place ${label} (Job)`, true]);
      const waiting = use(held, 'SHELF_PUT', last);
      expect(read(last, waiting)).toEqual([`[E] Take ${label} (Job)`, true]);
      expect(read(supply, waiting)).toEqual([`${source} — Yours is on a shelf in the basement storage, row by the prize cage`, false]);
      expect(read(supply, use(waiting, 'SHELF_TAKE', last))![1]).toBe(false);
    }
    // For a second job there is a second one.
    const two = shift([['refill_soap', 0], ['refill_soap', 1]]);
    const one = use(dispatch(two, { type: 'JOB_TAKE_ITEM', playerId: P, jobId: 'job_0' }), 'SHELF_PUT', bay);
    expect(read('soap_shelf', one)).toEqual(['[E] Take Soap Refill (Job)', true]);
    const trash = dispatch(empty, { type: 'JOB_TAKE_ITEM', playerId: P, jobId: 'job_2' });
    expect(read(bay, trash)).toEqual(['Shelf — The trash bag is too big for a shelf', false]);
  });

  it('the storage jobs: shelves, bar and marked cabinet (V7)', () => {
    const read = (id: InteractableId, state: GameState, context?: InteractableContext) => {
      const mgr = new InteractableManager();
      if (isMachineSlotId(id)) mgr.registerMachineSlot(id, 'snake', boxAtOrigin());
      else mgr.register(id, boxAtOrigin());
      const hit = mgr.update(cameraAtOrigin(), state, P, context)!;
      return [hit.prompt, hit.actionable];
    };
    const jobs: Array<[JobType, number]> = [['restock_bar', 0], ['load_ticket_rolls', 4]];
    const DRINKS = ['[E] Order Drinks — The Token Tap', true];
    const plain = read('cabinet_4', shift([]));

    expect(read('bottle_shelf', shift([]))).toEqual(['', false]);
    expect(read('ticket_roll_shelf', shift([]))).toEqual(['', false]);
    expect(read('bottle_shelf', shift(jobs))).toEqual(['[E] Take Bottle Crate (Job)', true]);
    expect(read('ticket_roll_shelf', shift(jobs, 'mop')))
      .toEqual(['[E] Take Ticket Roll (Job) — Put back the Mop first', false]);
    expect(read('bottle_shelf', { ...shift(jobs), phase: 'pre_shift' })).toEqual(['', false]);
    expect(read('bartender', shift(jobs))).toEqual(DRINKS);
    expect(read('cabinet_4', shift(jobs))).toEqual(plain);

    const crate = take(shift(jobs));
    expect(read('bottle_shelf', crate)).toEqual(["Bottle Shelf — You're carrying a crate", false]);
    expect(read('ticket_roll_shelf', crate)).toEqual(['[E] Take Ticket Roll (Job) — Deliver the bottle crate first', false]);
    expect(read('bartender', crate)).toEqual(['[E] Hand Over Bottle Crate (Job)', true]);
    expect(read('cabinet_4', crate)).toEqual(plain);

    const roll = take(shift(jobs), 'job_1');
    const LOAD = ['[E] Load Ticket Roll (Job)', true];
    expect(read('bartender', roll)).toEqual(DRINKS);
    expect(read('cabinet_4', roll)).toEqual(LOAD);
    expect(read('cabinet_5', roll)[0]).toContain('[E] Play');
    expect(read('cabinet_4', { ...roll, power: { ...roll.power, outage: true } })).toEqual(LOAD);
    const inUse = read('cabinet_4', roll, { occupiedMachines: new Set(['cabinet_4']) });
    expect(inUse[0]).toContain('Machine in Use');
    expect(inUse[1]).toBe(false);
    const broken = roll.cabinets.broken.map((_, slot) => slot === 4);
    expect(read('cabinet_4', { ...roll, cabinets: { ...roll.cabinets, broken } })[0]).toContain('OUT OF ORDER');
  });

  it('the prize boxes and the Prize Counter count the boxes of a restock job', () => {
    const TAKE = '[E] Take Prize Box (Job)';
    const DELIVER = '[E] Deliver Prize Box (Job)';
    const CLOSED = 'Prize Counter — Upgrades open before your shift';
    const read = (state: GameState) => (['stockroom_boxes', 'prize_counter'] as const)
      .map((id) => { const hit = aim(id, state)!; return [hit.prompt, hit.actionable]; });
    const give = (state: GameState) => dispatch(state, { type: 'JOB_DELIVER_ITEM', playerId: P, jobId: 'job_0' });

    let state = shift([['restock_stockroom', 0], ['repair', 2]]);
    expect(read(state)).toEqual([[`${TAKE} (0/1)`, true], [CLOSED, false]]);
    state = take(state);
    expect(read(state)).toEqual([
      [`${TAKE} (0/1) — Deliver the prize box first`, false], [`${DELIVER} (0/1)`, true]]);
    state = give(state);
    // Done, not assigned, or before the shift: the boxes are silent and the counter as it was.
    for (const none of [state, shift([['repair', 2]])]) expect(read(none)).toEqual([['', false], [CLOSED, false]]);
    expect(read({ ...shift([['restock_stockroom', 0]]), phase: 'pre_shift' }))
      .toEqual([['', false], ['[E] Prize Counter — Team Upgrades', true]]);
    expect(read(shift([['restock_stockroom', 0]], 'mop')))
      .toEqual([[`${TAKE} (0/1) — Put back the Mop first`, false], [CLOSED, false]]);
  });

  it('an out-of-order stall door says so, open or shut, and is not actionable', () => {
    const id = 'south_stall_door_2';
    const outOfOrderStalls = new Set([id] as const);
    const outOfOrder = { id, prompt: 'Stall Door — Out of Order', actionable: false };
    expect(aim(id, shift([]), { outOfOrderStalls })).toEqual(outOfOrder);
    expect(aim(id, shift([]), { outOfOrderStalls, doorOpenStates: { [id]: true } })).toEqual(outOfOrder);
    // Whoever is still inside comes first.
    expect(aim(id, shift([]), { outOfOrderStalls, lockedDoors: outOfOrderStalls })?.prompt).toBe('Stall Occupied');
    expect(aim('stall_door_2', shift([]), { outOfOrderStalls })?.prompt).toBe('[E] Open Stall Door');
    expect(aim(id, shift([]), { outOfOrderStalls: new Set() })?.prompt).toBe('[E] Open Stall Door');
  });
});

describe('the Lost & Found bin and the Prize Counter (V3C2)', () => {
  const aim = (id: 'lost_and_found' | 'prize_counter', state: GameState) => {
    const mgr = new InteractableManager();
    mgr.register(id, boxAtOrigin());
    return mgr.update(cameraAtOrigin(), state, P);
  };
  const withWallet = (state: GameState): GameState => {
    state.players[P].pockets = { wallets: [{ id: 'wallet_1_0', cashCents: 500 }], plushies: 0, securityKeys: [], radios: 0, counterfeits: 0 };
    return state;
  };

  it('prompts by phase', () => {
    // Before a shift, with or without a wallet.
    for (const pre of [createInitialState(() => 0.5), withWallet(createInitialState(() => 0.5))]) {
      expect(aim('lost_and_found', pre)).toEqual({
        id: 'lost_and_found', prompt: 'Lost & Found — Open during your shift', actionable: false,
      });
      expect(aim('prize_counter', pre)).toEqual({
        id: 'prize_counter', prompt: '[E] Prize Counter — Team Upgrades', actionable: true,
      });
    }
    // In a shift: the bin takes a carried wallet; the counter is closed either way.
    expect(aim('lost_and_found', shift([]))).toEqual({
      id: 'lost_and_found', prompt: 'Lost & Found — Bring lost wallets here', actionable: false,
    });
    expect(aim('lost_and_found', withWallet(shift([])))).toEqual({
      id: 'lost_and_found', prompt: '[E] Lost & Found — Return Wallet (+100 Tickets)', actionable: true,
    });
    for (const during of [shift([]), withWallet(shift([]))]) {
      expect(aim('prize_counter', during)).toEqual({
        id: 'prize_counter', prompt: 'Prize Counter — Upgrades open before your shift', actionable: false,
      });
    }
  });
});

describe('the keycard doors (V3C2, V4E)', () => {
  const LABELS = { security_door: 'Security Door', office_door: "Manager's Office", electrical_door: 'Electrical Room' } as const;
  const DOORS = Object.keys(LABELS) as (keyof typeof LABELS)[];
  const aim = (id: InteractableId, context: Parameters<InteractableManager['update']>[3]) => {
    const mgr = new InteractableManager();
    mgr.register(id, boxAtOrigin());
    return mgr.update(cameraAtOrigin(), shift([]), P, context);
  };

  it('are staff outer doors with their own labels', () => {
    for (const id of DOORS) {
      expect(isOuterDoorId(id)).toBe(true);
      expect(aim(id, { unlockedKeycardDoors: new Set([id]) }))
        .toEqual({ id, prompt: `[E] Open ${LABELS[id]}`, actionable: true });
    }
  });

  it('a closed one he may not open reads locked and is not actionable', () => {
    expect(KEYCARD_DOOR_LOCKED_PROMPT).toBe('Staff only — security keycard required');
    expect(MAINTENANCE_DOOR_LOCKED_PROMPT).toBe('Staff only — maintenance keycard required');
    for (const id of DOORS) {
      const prompt = id.startsWith('electrical') ? MAINTENANCE_DOOR_LOCKED_PROMPT : KEYCARD_DOOR_LOCKED_PROMPT;
      const locked = { id, prompt, actionable: false };
      expect(aim(id, undefined)).toEqual(locked);
      expect(aim(id, { unlockedKeycardDoors: new Set() })).toEqual(locked);
      // The others' being open to him changes nothing.
      expect(aim(id, { doorOpenStates: { [id]: false }, unlockedKeycardDoors: new Set(DOORS.filter(d => d !== id)) }))
        .toEqual(locked);
    }
  });

  it('an open door always offers Close, keycard or not; other doors ignore the keycard', () => {
    for (const id of DOORS) {
      for (const unlockedKeycardDoors of [new Set<typeof id>(), new Set([id])]) {
        expect(aim(id, { doorOpenStates: { [id]: true }, unlockedKeycardDoors }))
          .toEqual({ id, prompt: `[E] Close ${LABELS[id]}`, actionable: true });
      }
    }
    expect(aim('closet_door', { unlockedKeycardDoors: new Set() }))
      .toEqual({ id: 'closet_door', prompt: '[E] Open Maintenance Door', actionable: true });
    expect(aim('prize_cage_door', undefined))
      .toEqual({ id: 'prize_cage_door', prompt: '[E] Open Prize Cage', actionable: true });
  });
});

describe('the goods lift and the vent (V7 A3)', () => {
  const IDS = ['lift_call_middle', 'lift_call_basement', 'lift_down', 'lift_up', 'vent_restroom', 'vent_storage'] as const;
  const aim = (id: InteractableId, state: GameState, context?: InteractableContext) => {
    const mgr = new InteractableManager();
    mgr.register(id, boxAtOrigin());
    return mgr.update(cameraAtOrigin(), state, P, context);
  };

  it('are known by their ids', () => {
    for (const id of IDS) expect([isLiftButtonId(id), isVentId(id)]).toEqual([id.startsWith('lift'), id.startsWith('vent')]);
    for (const id of ['lift', 'vent', 'lift_x', 'trash_bin_0']) expect([isLiftButtonId(id), isVentId(id)]).toEqual([false, false]);
  });

  it('say what the game offers there, and nothing without it or outside a shift', () => {
    for (const id of IDS) {
      const asked: string[] = [];
      const context: InteractableContext = { crossingPrompt: (at) => { asked.push(at); return { prompt: `[E] ${at}`, actionable: true }; } };
      expect(aim(id, shift([]), context)).toEqual({ id, prompt: `[E] ${id}`, actionable: true });
      expect(asked).toEqual([id]);
      const nothing = { id, prompt: '', actionable: false };
      expect(aim(id, shift([]), { crossingPrompt: () => null })).toEqual(nothing);
      expect(aim(id, shift([]))).toEqual(nothing);
      expect(aim(id, createInitialState(() => 0.5), context)).toEqual(nothing);
    }
  });
});
