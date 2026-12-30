import { describe, expect, it, vi } from 'vitest';
import {
  BACK_TO_WORK_TOAST,
  BEING_OPENED_REFUSAL,
  CLIMB_OUT_SECONDS,
  HIDE_HOLD_SECONDS,
  HidingController,
} from '../../src/hiding';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { escortBlockedToast } from '../../src/stealthFlow';
import { CRATE_LOOK_LIMIT_RAD, type HideCrate, type Look } from '../../src/world/hideCrates';
import { flatDistance, type XZ } from '../../src/world/floors';

const DT = 1 / 60;
const crate = (n: number, x: number): HideCrate => ({
  id: `hide_crate_${n}`, x, z: 0, floor: -1, yaw: 0, stand: [{ x: x - 1.2, z: 0 }, { x: x + 1.2, z: 0 }],
});
const CRATES = [crate(0, 0), crate(1, 4), crate(2, 30)];
const [FIRST, SECOND] = CRATES.map(({ id }) => id);

/** The controller in a world that only remembers. `events`: what it did, in order. */
function setup(crates = () => CRATES, sealed = () => false) {
  const events: string[] = [];
  const toasts: string[] = [];
  const steps: number[] = [];
  const knocks: number[] = [];
  const bodies: (XZ & { id: string })[] = [];
  const opening = new Set<string>();
  const hunt = { wanted: false, alarm: false, deed: false };
  let place: XZ = { x: -1.3, z: 0.2, floor: -1 };
  let look: Look = { yaw: 1, pitch: -0.4 };
  let escorted = false;
  const blocked: XZ[] = [];
  const watchCrate = vi.fn();
  const sawHimLeave = vi.fn();
  const showInside = vi.fn();
  const openLid = vi.fn();
  const hiding = new HidingController({
    crates, sealed,
    player: {
      place: () => place,
      putIn: (box) => { events.push(`in ${box.id}`); place = { x: box.x, z: box.z, floor: box.floor }; },
      putOut: (at) => { events.push('out'); place = at; },
      look: () => look,
      turn: (to) => { look = to; },
    },
    floor: {
      isOpen: (p) => blocked.every((b) => flatDistance(b, p) >= 0.3),
      isClear: (p) => bodies.every((b) => flatDistance(b, p) >= 0.7),
    },
    guards: { bodies: () => bodies, isOpening: (id) => opening.has(id), watchCrate, sawHimLeave },
    escorted: () => escorted,
    hunt: () => hunt,
    catchPlayer: (guardId) => events.push(`caught by ${guardId}`),
    onOut: () => events.push('walking'),
    toast: (message) => toasts.push(message),
    sound: {
      playCrateLid: () => events.push('lid'),
      playFootstep: (loudness) => steps.push(loudness),
      playKnock: (loudness) => knocks.push(loudness),
      playWrong: () => events.push('wrong'),
    },
    looks: { openLid, showInside },
  });
  return {
    hiding, events, toasts, steps, knocks, bodies, opening, hunt, blocked, watchCrate, sawHimLeave, showInside, openLid,
    get place() { return place; },
    get look() { return look; },
    set look(to) { look = to; },
    set escorted(is: boolean) { escorted = is; },
    /** Runs that long of frames as main.ts does. */
    run(seconds: number, held = false, hitId: string | null = null) {
      for (let i = Math.round(seconds / DT); i > 0; i--) {
        hiding.updateHold(DT, held, hitId);
        hiding.step(DT);
      }
    },
  };
}

describe('getting into a crate (V7 B)', () => {
  it('takes a hold of 0.8 s on one crate', () => {
    expect(HIDE_HOLD_SECONDS).toBe(0.8);
    const t = setup();
    t.run(0.7, true, FIRST);
    expect(t.hiding.progress).toBeCloseTo(0.875, 2);
    expect(t.hiding.playerHidden()).toBe(false);
    // Another one starts over, and so does letting go or looking away.
    t.run(0.7, true, SECOND);
    t.run(0.05, false, SECOND);
    t.run(0.7, true, SECOND);
    t.run(0.05, true, null);
    t.run(0.7, true, SECOND);
    expect(t.hiding.crateId).toBeNull();
    t.run(0.15, true, SECOND);
    expect(t.hiding.crateId).toBe(SECOND);
    expect(t.hiding.playerHidden()).toBe(true);
    expect(t.hiding.progress).toBe(0);
    expect(t.events).toEqual(['lid', `in ${SECOND}`]);
    expect(t.openLid).toHaveBeenCalledWith(SECOND);
    expect(t.showInside).toHaveBeenLastCalledWith(SECOND);
  });

  it('a hold on anything else is not its business', () => {
    const t = setup();
    for (const id of ['cabinet_3', 'hide_crate_99', null]) t.run(1, true, id);
    expect(t.hiding.progress).toBe(0);
    expect(t.hiding.enter('hide_crate_99')).toBe(false);
    expect([t.events, t.toasts]).toEqual([[], []]);
  });

  it('he faces out through the slit', () => {
    const t = setup();
    t.hiding.enter(FIRST);
    expect(t.look).toEqual({ yaw: Math.PI, pitch: 0 });
  });

  it('tells the guards which crate, and where he was', () => {
    const t = setup();
    t.hiding.enter(FIRST);
    expect(t.watchCrate).toHaveBeenCalledExactlyOnceWith(FIRST, { x: -1.3, z: 0.2, floor: -1 });
  });

  it('is refused only while escorted and in a crate a guard is opening, and says so', () => {
    for (const [reason, refuse] of [
      [escortBlockedToast(), (t: ReturnType<typeof setup>) => { t.escorted = true; }],
      [BEING_OPENED_REFUSAL, (t: ReturnType<typeof setup>) => { t.opening.add(FIRST); }],
    ] as const) {
      const t = setup();
      expect(t.hiding.refusal(FIRST)).toBeNull();
      refuse(t);
      expect(t.hiding.refusal(FIRST)).toBe(reason);
      expect(t.hiding.enter(FIRST)).toBe(false);
      expect(t.toasts).toEqual([reason]);
      // Once a press, however long it is held, and no bar fills.
      t.run(2, true, FIRST);
      expect(t.toasts).toEqual([reason, reason]);
      expect(t.hiding.progress).toBe(0);
      t.run(0.05, false, FIRST);
      t.run(0.05, true, FIRST);
      expect(t.toasts).toHaveLength(3);
      expect(t.hiding.playerHidden()).toBe(false);
    }
    // Another crate than the one being opened is free.
    const t = setup();
    t.opening.add(FIRST);
    expect(t.hiding.enter(SECOND)).toBe(true);
  });

  it('a guard who starts on it ends the hold', () => {
    const t = setup();
    t.run(0.7, true, FIRST);
    t.opening.add(FIRST);
    t.run(0.3, true, FIRST);
    expect(t.hiding.crateId).toBeNull();
    expect(t.toasts).toEqual([BEING_OPENED_REFUSAL]);
  });

  it('is in one at a time', () => {
    const t = setup();
    t.hiding.enter(FIRST);
    expect(t.hiding.enter(SECOND)).toBe(false);
    expect(t.hiding.crateId).toBe(FIRST);
  });
});

describe('inside (V7 B)', () => {
  it('looks 35 degrees each way and no farther', () => {
    const t = setup();
    t.hiding.enter(FIRST);
    t.look = { yaw: Math.PI + 0.5, pitch: 0.2 };
    t.hiding.step(DT);
    expect(t.look).toEqual({ yaw: Math.PI + 0.5, pitch: 0.2 });
    t.look = { yaw: Math.PI - 2, pitch: 1 };
    t.hiding.step(DT);
    expect(t.look.yaw).toBeCloseTo(Math.PI - CRATE_LOOK_LIMIT_RAD);
    expect(t.look.pitch).toBeCloseTo(CRATE_LOOK_LIMIT_RAD);
    // Out again, his view is his own.
    t.hiding.forceOut();
    t.look = { yaw: 0, pitch: 1 };
    t.hiding.step(DT);
    expect(t.look).toEqual({ yaw: 0, pitch: 1 });
  });

  /** A guard walks from 14 m off up to the crate at a patrol's pace. */
  const walkUp = (t: ReturnType<typeof setup>, floor: -1 | 0 = -1) => {
    const guard = { id: 'guard_0', x: 14, z: 0, floor };
    t.bodies.push(guard);
    for (; guard.x > 1.5; guard.x -= 1.8 * DT) t.hiding.step(DT);
  };

  it('footsteps of a guard within 10 m are heard, louder nearer, only while hiding', () => {
    const t = setup();
    walkUp(t);
    expect(t.steps).toEqual([]);
    t.bodies.length = 0;
    t.hiding.enter(FIRST);
    walkUp(t);
    expect(t.steps.length).toBeGreaterThan(8);
    expect(t.steps.length).toBeLessThan(16);
    expect(t.steps).toEqual([...t.steps].sort((a, b) => a - b));
    expect(t.steps[0]).toBeGreaterThan(0);
    // Standing still he makes none.
    t.steps.length = 0;
    t.run(3);
    expect(t.steps).toEqual([]);
    const upstairs = setup();
    upstairs.hiding.enter(FIRST);
    walkUp(upstairs, 0);
    expect(upstairs.steps).toEqual([]);
  });

  it('a knock is heard on this crate, softer on a near one, and not on a far one or from outside', () => {
    const t = setup();
    t.hiding.knock(FIRST);
    expect(t.knocks).toEqual([]);
    t.hiding.enter(FIRST);
    t.hiding.knock(FIRST);
    t.hiding.knock(SECOND);
    t.hiding.knock('hide_crate_2');
    expect(t.knocks).toHaveLength(2);
    expect(t.knocks[0]).toBe(1);
    expect(t.knocks[1]).toBeGreaterThan(0);
    expect(t.knocks[1]).toBeLessThan(1);
  });
});

describe('getting out (V7 B)', () => {
  it('takes 0.5 s, and he is hidden until he is out', () => {
    expect(CLIMB_OUT_SECONDS).toBe(0.5);
    const t = setup();
    expect(t.hiding.leave()).toBe(false);
    t.hiding.enter(FIRST);
    t.events.length = 0;
    expect(t.hiding.leave()).toBe(true);
    expect(t.events).toEqual(['lid']);
    t.run(0.25);
    // A second press neither starts it over nor takes it back.
    expect(t.hiding.leave()).toBe(false);
    t.run(0.2);
    expect(t.hiding.playerHidden()).toBe(true);
    t.run(0.1);
    expect(t.hiding.playerHidden()).toBe(false);
    expect(t.events).toEqual(['lid', 'out', 'walking']);
    expect(t.place).toEqual({ x: -1.2, z: 0, floor: -1 });
    expect(t.showInside).toHaveBeenLastCalledWith(null);
    expect(t.sawHimLeave).not.toHaveBeenCalled();
  });

  it('the press that got him out, still held, does not get him in again', () => {
    const t = setup();
    t.run(0.9, true, FIRST);
    t.run(0.1, false);
    t.hiding.leave();
    t.run(3, true, FIRST);
    expect(t.hiding.playerHidden()).toBe(false);
    t.run(0.05, false, FIRST);
    t.run(0.9, true, FIRST);
    expect(t.hiding.playerHidden()).toBe(true);
  });

  it('a crate whose both sides are taken lets him out on the nearest free floor', () => {
    const t = setup();
    t.bodies.push({ id: 'guard_0', x: -1.2, z: 0, floor: -1 }, { id: 'worker_0', x: 1.2, z: 0, floor: -1 });
    t.hiding.enter(FIRST);
    t.hiding.forceOut();
    expect(t.bodies.every((b) => flatDistance(b, t.place) >= 0.7)).toBe(true);
    expect(t.place.floor).toBe(-1);
    // One side only: the other.
    t.bodies.pop();
    t.hiding.enter(FIRST);
    t.hiding.forceOut();
    expect(t.place).toEqual({ x: 1.2, z: 0, floor: -1 });
  });

  it('forced out he is out at once, and only once', () => {
    const t = setup();
    t.hiding.forceOut();
    expect(t.events).toEqual([]);
    t.hiding.enter(FIRST);
    t.hiding.leave();
    t.run(0.1);
    t.hiding.forceOut();
    t.hiding.forceOut();
    t.run(1);
    expect(t.events.filter((e) => e === 'out')).toHaveLength(1);
    expect(t.hiding.crateId).toBeNull();
  });

  it('leaving during the knock works, and the guard sees it', () => {
    const t = setup();
    t.hiding.enter(FIRST);
    t.opening.add(FIRST);
    t.hiding.knock(FIRST);
    expect(t.hiding.leave()).toBe(true);
    t.run(0.55);
    expect(t.hiding.playerHidden()).toBe(false);
    expect(t.sawHimLeave).toHaveBeenCalledExactlyOnceWith(FIRST);
    // The lid comes up on an empty crate.
    t.hunt.wanted = true;
    expect(t.hiding.lidOpened(FIRST, 'guard_0')).toBeNull();
    expect(t.events).not.toContain('caught by guard_0');
  });
});

describe('found (V7 B)', () => {
  it('with nothing against him he is sent out, and nothing is lost', () => {
    const t = setup();
    t.hiding.enter(FIRST);
    t.events.length = 0;
    expect(t.hiding.lidOpened(FIRST, 'guard_0')).toBe('sent_out');
    expect(t.toasts).toEqual([BACK_TO_WORK_TOAST]);
    expect(BACK_TO_WORK_TOAST).toBe('Guard: "Out of there. Back to work."');
    expect(t.events).toEqual(['out', 'walking']);
  });

  it('wanted, with the alarm on or with the deed he is caught, on his feet by then', () => {
    for (const why of ['wanted', 'alarm', 'deed'] as const) {
      const t = setup();
      t.hiding.enter(FIRST);
      t.hunt[why] = true;
      t.events.length = 0;
      expect(t.hiding.lidOpened(FIRST, 'guard_2')).toBe('caught');
      expect(t.events).toEqual(['out', 'walking', 'caught by guard_2']);
      expect(t.toasts).toEqual([]);
      expect(t.hiding.playerHidden()).toBe(false);
    }
  });

  it('on his way out he is still found', () => {
    const t = setup();
    t.hiding.enter(FIRST);
    t.hiding.leave();
    t.run(0.3);
    expect(t.hiding.lidOpened(FIRST, 'guard_0')).toBe('sent_out');
    t.run(1);
    expect(t.events.filter((e) => e === 'out')).toHaveLength(1);
  });

  it('another crate opened leaves him where he is', () => {
    const t = setup();
    t.hiding.enter(FIRST);
    t.hunt.wanted = true;
    expect(t.hiding.lidOpened(SECOND, 'guard_0')).toBeNull();
    expect(t.hiding.crateId).toBe(FIRST);
  });
});

describe('windows and the bell while hiding (V7 B)', () => {
  it('Pause and the inventory come back to hiding', () => {
    const t = setup();
    t.hiding.enter(FIRST);
    for (const mode of ['hiding', 'pause', 'hiding', 'inventory', 'hiding']) t.hiding.enterMode(mode);
    expect(t.hiding.crateId).toBe(FIRST);
    expect(t.events).not.toContain('out');
  });

  it('every other mode gets him out first, and does not ask for walking', () => {
    for (const mode of ['walking', 'report', 'shakedown', 'title', 'ending', 'sitting']) {
      const t = setup();
      t.hiding.enter(FIRST);
      t.events.length = 0;
      t.hiding.enterMode(mode);
      expect(t.events, mode).toEqual(['out']);
      expect(t.hiding.playerHidden()).toBe(false);
    }
  });

  it('a window cuts the hold short', () => {
    const t = setup();
    t.run(0.7, true, FIRST);
    t.hiding.enterMode('pause');
    t.hiding.enterMode('walking');
    t.run(2, true, FIRST);
    expect(t.hiding.playerHidden()).toBe(false);
  });

  it('the bell ends hiding and the deed goes back', () => {
    let state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
    state = { ...state, heist: { ...state.heist, dialsOpen: 3, deed: 'hands' } };
    const t = setup();
    t.hunt.deed = true;
    // The deed is no reason to refuse him.
    expect(t.hiding.enter(FIRST)).toBe(true);
    state = dispatch(state, { type: 'TICK_TIMER', deltaSeconds: state.timeRemainingSeconds + 1 });
    t.hiding.enterMode('report');
    expect(state.phase).not.toBe('shift');
    expect(state.heist.deed).toBe('vault');
    expect(t.hiding.playerHidden()).toBe(false);
    // The bell is no catch.
    expect(t.events).toEqual(['lid', `in ${FIRST}`, 'out']);
  });
});

it.each(['pause', 'inventory'])('keeps a half-finished climb through %s', mode => {
  const { hiding } = setup();
  hiding.enter(FIRST);
  hiding.leave();
  hiding.step(0.25);
  hiding.enterMode(mode);
  hiding.enterMode('hiding');
  expect(hiding.crateId).toBe(FIRST);
  hiding.step(0.25);
  expect(hiding.crateId).toBeNull();
});

it('rides in the crate, waits for the doors and climbs out at the new position', () => {
  let box = CRATES[0];
  let sealed = false;
  const t = setup(() => [box], () => sealed);
  t.hiding.enter(box.id);
  sealed = true;
  expect(t.hiding.leave()).toBe(false);
  box = { ...box, floor: 0, stand: [{ x: 5, z: 10 }] };
  sealed = false;
  expect(t.hiding.leave()).toBe(true);
  t.run(0.5);
  expect(t.place).toEqual({ x: 5, z: 10 });
});
