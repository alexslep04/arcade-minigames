import { describe, expect, it, vi } from 'vitest';
import { SabotageActions, SABOTAGE_SPOTS, type SabotageId } from '../../src/sabotageActions';
import { buffEffects } from '../../src/sim/buffs';
import { LOCAL_PLAYER_ID as P, SABOTAGE_HOLD_SECONDS, WING_HOLD_RANGE_M } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { Action, GameState, ToolId } from '../../src/sim/types';
import type { XZ } from '../../src/world/crowd';
import { ELECTRICAL_CAMERA_PANEL, ELECTRICAL_MAIN_PANEL } from '../../src/world/basementLayout';

const MAIN = 'electrical_main_panel';
const WIRES = 'electrical_camera_panel';
const CUTS = [[MAIN, 'POWER_CUT'], [WIRES, 'CAMERA_CUT']] as const;
const DONE: Record<SabotageId, string> = {
  electrical_main_panel: 'Lights out! You cut the power.',
  electrical_camera_panel: 'Camera wires cut. Every monitor shows NO SIGNAL.',
};
const SEEN: Record<SabotageId, string> = {
  electrical_main_panel: 'Lights out... but someone saw you! Security has your description.',
  electrical_camera_panel: 'Camera wires cut... but someone saw you! Security has your description.',
};

function setup({ seen = false, tool = 'wireClippers' as ToolId | null } = {}) {
  let state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
  const calls: string[] = [];
  const actions: Action[] = [];
  const toasts: string[] = [];
  const sound = { playUiClick: vi.fn(), playWrong: vi.fn() };
  const t = {
    calls, actions, toasts, sound, seen,
    get state() { return state; },
    set state(next: GameState) { state = next; },
    get me() { return state.players[P]; },
    hold(heldTool: ToolId | null) {
      const { staff } = t.me;
      state = { ...state, players: { ...state.players, [P]: { ...t.me, staff: { ...staff, heldTool } } } };
    },
    /** Runs `seconds` of 60 Hz frames at the panel's stand, or `at`. */
    run(id: SabotageId, seconds: number, { at = SABOTAGE_SPOTS[id].stand as XZ, held = true, rate = 1 } = {}) {
      for (let i = Math.round(seconds * 60); i > 0; i--) sabotage.update(rate / 60, at, held);
    },
  };
  const sabotage = new SabotageActions({
    getState: () => state,
    dispatch: (action) => {
      calls.push('dispatch');
      actions.push(action);
      state = dispatch(state, action, () => { throw new Error('rng called'); });
    },
    witnessed: () => { calls.push('witnessed'); return t.seen; },
    onSeen: () => { calls.push('onSeen'); },
    toast: (text) => toasts.push(text),
    sound,
  });
  t.hold(tool);
  return Object.assign(t, { sabotage });
}

describe('SabotageActions (V4F)', () => {
  it('cuts at the two panels the layout has', () => {
    expect(SABOTAGE_SPOTS).toEqual({ [MAIN]: ELECTRICAL_MAIN_PANEL, [WIRES]: ELECTRICAL_CAMERA_PANEL });
    expect(SABOTAGE_HOLD_SECONDS).toBe(3);
  });

  it('a 3 s E hold with the clippers cuts the power, or the cameras, once', () => {
    for (const [id, type] of CUTS) {
      const t = setup();
      expect(t.sabotage.start(id), id).toBe(true);
      expect(t.sabotage.active).toBe(id);
      t.run(id, 1.5);
      expect(t.sabotage.progress).toBeCloseTo(0.5, 5);
      t.run(id, 1.4);
      expect(t.actions, id).toEqual([]);
      // On and on, with the key still down.
      t.run(id, 5);
      expect(t.actions, id).toEqual([{ type, playerId: P, witnessed: false }]);
      expect(t.toasts, id).toEqual([DONE[id]]);
      expect([t.sabotage.active, t.sabotage.progress], id).toEqual([null, 0]);
      expect(t.state.power, id).toMatchObject(id === MAIN
        ? { outage: true, powerCut: true, camerasDown: false }
        : { outage: false, camerasDown: true, camerasCut: true });
      expect(t.sound.playUiClick).toHaveBeenCalledTimes(1);
    }
  });

  it('both cuts in one visit: the cameras can be cut in the dark', () => {
    const t = setup();
    for (const [id] of CUTS) {
      t.sabotage.start(id);
      t.run(id, 3.1);
    }
    expect(t.state.power).toEqual({ outage: true, powerCut: true, camerasDown: true, camerasCut: true });
  });

  it('without the clippers, or once that cut is spent, it refuses with the reason and starts no hold', () => {
    const refused = (t: ReturnType<typeof setup>, id: SabotageId, reason: string) => {
      t.toasts.length = t.actions.length = 0;
      t.sound.playWrong.mockClear();
      expect(t.sabotage.start(id), reason).toBe(false);
      expect(t.sabotage.active, reason).toBeNull();
      t.run(id, 4);
      expect([t.toasts, t.actions], reason).toEqual([[reason], []]);
      expect(t.sound.playWrong, reason).toHaveBeenCalledTimes(1);
    };
    for (const tool of [null, 'repairKit'] as const) {
      refused(setup({ tool }), MAIN, 'Main Power Panel — Needs the Wire Clippers');
      refused(setup({ tool }), WIRES, 'Camera System Panel — Needs the Wire Clippers');
    }
    const t = setup();
    for (const [id] of CUTS) {
      t.sabotage.start(id);
      t.run(id, 3.1);
    }
    // E is not the key that restores the power, whatever is in hand.
    refused(t, MAIN, 'Restore Power (Job) — Needs the Electrical Kit');
    refused(t, WIRES, 'Camera System Panel — NO SIGNAL');
    t.hold('repairKit');
    refused(t, MAIN, '[Hold F] Restore Power (Job)');
    t.hold('wireClippers');
    for (const type of ['POWER_RESTORED', 'CAMERAS_RESTORED'] as const) t.state = dispatch(t.state, { type });
    refused(t, MAIN, 'Main Power Panel — Already cut this shift');
    refused(t, WIRES, 'Camera System Panel — Already cut this shift');
  });

  it('letting go, walking 1.2 m off, or cancel() cuts nothing, and only a new press starts over', () => {
    const { stand } = ELECTRICAL_MAIN_PANEL;
    const breaks: Record<string, (t: ReturnType<typeof setup>) => void> = {
      'let go': (t) => t.run(MAIN, 1 / 60, { held: false }),
      'walked off': (t) => t.run(MAIN, 1 / 60, { at: { ...stand, z: stand.z + WING_HOLD_RANGE_M + 0.01 } }),
      cancelled: (t) => t.sabotage.cancel(),
      'clippers gone': (t) => { t.hold(null); t.run(MAIN, 1 / 60); t.hold('wireClippers'); },
    };
    for (const [name, stop] of Object.entries(breaks)) {
      const t = setup();
      t.sabotage.start(MAIN);
      t.run(MAIN, 2.9, { at: { ...stand, z: stand.z + WING_HOLD_RANGE_M - 0.01 } });
      stop(t);
      expect([t.sabotage.active, t.sabotage.progress], name).toEqual([null, 0]);
      t.run(MAIN, 5);
      expect([t.calls, t.toasts], name).toEqual([[], []]);
      t.sabotage.start(MAIN);
      t.run(MAIN, 2.9);
      expect(t.actions, name).toEqual([]);
      t.run(MAIN, 0.2);
      expect(t.actions, name).toHaveLength(1);
    }
  });

  it('beside the panel is in reach however far from the stand; out of reach a press says "Step closer."', () => {
    for (const [id] of CUTS) {
      const { x, z, w, stand } = SABOTAGE_SPOTS[id];
      const side = { x: x + w / 2 + WING_HOLD_RANGE_M - 0.01, z, floor: stand.floor };
      expect(Math.hypot(side.x - stand.x, side.z - stand.z)).toBeGreaterThan(WING_HOLD_RANGE_M);
      const near = setup();
      near.sabotage.start(id);
      near.run(id, 3.1, { at: side });
      expect(near.actions, id).toHaveLength(1);

      const far = setup();
      far.sabotage.start(id);
      far.run(id, 5, { at: { ...side, x: side.x + 0.02 } });
      expect([far.toasts, far.actions, far.sabotage.active], id).toEqual([['Step closer.'], [], null]);
      expect(far.sound.playWrong).toHaveBeenCalledTimes(1);
    }
  });

  it('who sees it is asked once, as it is cut and before the lights go', () => {
    for (const [id] of CUTS) {
      const t = setup({ seen: true });
      t.sabotage.start(id);
      t.run(id, 2.9);
      expect(t.calls, id).toEqual([]);
      t.run(id, 3);
      expect(t.calls, id).toEqual(['witnessed', 'dispatch', 'onSeen']);
      expect(t.actions[0], id).toMatchObject({ witnessed: true });
      expect(t.toasts, id).toEqual([SEEN[id]]);
      expect(t.me.wardrobe.wantedOutfitsThisShift, id).toEqual(['default']);
    }
  });

  it('an unseen cut calls no onSeen, though he was seen while it filled', () => {
    const t = setup({ seen: true });
    t.sabotage.start(MAIN);
    t.run(MAIN, 2.9);
    t.seen = false;
    t.run(MAIN, 1);
    expect(t.calls).toEqual(['witnessed', 'dispatch']);
    expect(t.me.wardrobe.wantedOutfitsThisShift).toEqual([]);
  });

  it('holdRate 1.25 finishes a cut at 2.4 s', () => {
    const t = setup();
    const { holdRate } = buffEffects({ ...t.state, players: { ...t.state.players,
      [P]: { ...t.me, barBuffs: { ...t.me.barBuffs, vending: { soda: 'quick_ginger', endsAtSeconds: 0 } } } } }, P);
    expect(holdRate).toBe(1.25);
    t.sabotage.start(MAIN);
    t.run(MAIN, 2.35, { rate: holdRate });
    expect(t.actions).toEqual([]);
    t.run(MAIN, 0.05, { rate: holdRate });
    expect(t.actions).toHaveLength(1);
  });

  it('the hold ends at the shift end, restart and a shakedown start, on the very frame it would finish', () => {
    const ends: Record<string, (t: ReturnType<typeof setup>) => void> = {
      bell: (t) => { t.state = dispatch(t.state, { type: 'TICK_TIMER', deltaSeconds: 1e6 }, () => 0.5); },
      restart: (t) => { t.state = dispatch(t.state, { type: 'START_RUN' }, () => 0.5); },
      catch: (t) => {
        t.state = dispatch(t.state, { type: 'MARK_OUTFIT_WANTED', playerId: P });
        t.state = dispatch(t.state, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId: P });
        expect(t.me.crime.shakedownActive).toBe(true);
      },
    };
    for (const [name, end] of Object.entries(ends)) {
      const t = setup();
      t.sabotage.start(MAIN);
      t.run(MAIN, 3 - 1 / 60);
      end(t);
      t.run(MAIN, 1 / 60);
      expect([t.sabotage.active, t.sabotage.progress, t.calls], name).toEqual([null, 0, []]);
      // Neither the key still down nor a new press does anything.
      expect(t.sabotage.start(MAIN), name).toBe(false);
      t.run(MAIN, 5);
      expect([t.calls, t.toasts], name).toEqual([[], []]);
    }
  });
});
