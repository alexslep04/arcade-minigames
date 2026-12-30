import { describe, expect, it, vi } from 'vitest';
import {
  LiftRider, NO_POWER, STAND_CLEAR, VENT_PROMPT, VENT_REFUSAL, VentCrawler, isTooBigForVent,
} from '../../src/crossings';
import { GUARD_LIVE_MODES, workersLive } from '../../src/main';
import { JOB_ITEM_KIND, TOOL_IDS } from '../../src/sim/equipment';
import type { HeldItem } from '../../src/sim/types';
import { escortBlockedToast } from '../../src/stealthFlow';
import { DEFAULT_KEY_BINDINGS, formatPrompt } from '../../src/ui/keybinds';
import { distanceOnFloor, flatDistance, floorOf, inRect, sameFloor, type FloorId, type XZ } from '../../src/world/floors';
import {
  GoodsLift, inCar, inLiftDoorway, liftDoor, liftLanding, liftLandings, type LiftButtonId, type LiftEvent, type LiftGuard, type LiftSpec,
} from '../../src/world/goodsLift';
import { freePlace } from '../../src/world/freePlace';
import type { VentEnds } from '../../src/world/vent';

const DT = 1 / 60;
const SPEC: LiftSpec = { x: 0, z: 0, faces: 'north' };
const ENDS: VentEnds = [
  { id: 'vent_restroom', x: -10, z: 0, floor: 0, yaw: 0.5, stand: [{ x: -10, z: 0.8 }, { x: -9, z: 0.8 }] },
  { id: 'vent_storage', x: 10, z: 0, floor: -1, yaw: 2, stand: [{ x: 10, z: 0.8 }, { x: 11, z: 0.8 }] },
];
const place = (x: number, z: number, floor: FloorId = 0): XZ => ({ x, z, floor });
const walk = (a: XZ, b: XZ) => flatDistance(a, b) + (sameFloor(a, b) ? 0 : 20);

/** A world that only remembers. */
function fakes() {
  const events: string[] = [];
  const toasts: string[] = [];
  const bodies: XZ[] = [];
  const guards: LiftGuard[] = [];
  const blocked: XZ[] = [];
  const sent: { id: string; to: XZ }[] = [];
  return {
    events, toasts, bodies, guards, blocked, sent,
    floor: {
      isOpen: (p: XZ) => blocked.every((b) => distanceOnFloor(b, p, []) >= 0.3),
      isClear: (p: XZ) => bodies.every((b) => distanceOnFloor(b, p, []) >= 0.7),
    },
    guardPort: { near: () => guards, walk, remembering: (work: () => void) => work(), send: (id: string, to: XZ) => { sent.push({ id, to }); } },
    toast: (message: string) => { toasts.push(message); },
  };
}

function riding(at: XZ = place(0, 0)) {
  const f = fakes();
  const lift = new GoodsLift();
  let me = at;
  let powerOut = false;
  let escorted = false;
  const motor: number[] = [];
  const show = vi.fn();
  const rider = new LiftRider(lift, SPEC, {
    player: {
      place: () => me,
      shift: (floor) => { f.events.push(`shift ${floor}`); me = { ...me, floor }; },
      putOut: (to) => { f.events.push('put out'); me = to; },
    },
    bodies: () => f.bodies,
    floor: f.floor,
    powerOut: () => powerOut,
    escorted: () => escorted,
    guards: f.guardPort,
    toast: f.toast,
    sound: {
      playLiftButton: () => f.events.push('button'),
      playLiftDoors: (loudness) => f.events.push(`doors ${loudness.toFixed(1)}`),
      playLiftBell: (loudness) => f.events.push(`bell ${loudness.toFixed(1)}`),
      updateLiftMotor: (loudness) => { motor.push(loudness); },
      playWrong: () => f.events.push('wrong'),
    },
    looks: { show },
  });
  return {
    ...f, lift, rider, motor, show,
    get me() { return me; },
    set me(to) { me = to; },
    get escorted() { return escorted; },
    set escorted(is: boolean) { escorted = is; },
    get powerOut() { return powerOut; },
    set powerOut(is: boolean) { powerOut = is; },
    run(seconds: number, each: (event: LiftEvent | null) => void = () => {}) {
      for (let i = Math.round(seconds / DT); i > 0; i--) each(rider.step(DT));
    },
  };
}
const promptOf = (t: ReturnType<typeof riding>, id: LiftButtonId) => {
  const p = t.rider.prompt(id);
  return p && [p.prompt, p.actionable];
};

describe('the player and the goods lift (V7 A3)', () => {
  it('calls it, and goes up and down, each by its own prompt', () => {
    const t = riding(place(0, -3, -1));
    expect(promptOf(t, 'lift_call_basement')).toEqual(['[E] Call the Lift', true]);
    expect(promptOf(t, 'lift_call_middle')).toEqual(['The lift is here', false]);
    expect(t.rider.press('lift_call_basement')).toBe(true);
    t.run(11);
    expect(t.lift.floor).toBe(-1);
    // The one in the car is seen from the landing, and answers only who is in there.
    expect(promptOf(t, 'lift_up')).toBeNull();
    expect(t.rider.press('lift_up')).toBe(false);
    expect([t.lift.destination, t.toasts]).toEqual([null, []]);
    t.me = place(0, 0, -1);
    expect(promptOf(t, 'lift_up')).toEqual(['[E] Go Up', true]);
    // Only the button of the floor he is on.
    expect(promptOf(t, 'lift_down')).toBeNull();
    expect(promptOf(t, 'lift_call_middle')).toEqual(['[E] Call the Lift', true]);
  });

  it('the prompts name his own key', () => {
    const keys = { ...DEFAULT_KEY_BINDINGS, interact: 'KeyQ' };
    for (const prompt of ['[E] Call the Lift', '[E] Go Up', '[E] Go Down', VENT_PROMPT]) {
      expect(formatPrompt(prompt, keys)).toBe(prompt.replace('[E]', '[Q]'));
    }
  });

  it('a press that can do nothing says why', () => {
    const t = riding(place(0, -3));
    expect(t.rider.press('lift_call_middle')).toBe(false);
    expect([t.toasts, t.events]).toEqual([['The lift is here'], ['wrong']]);
    t.rider.press('lift_call_basement');
    expect(promptOf(t, 'lift_call_basement')).toEqual(['The lift is coming', false]);
    t.run(3);
    expect(promptOf(t, 'lift_call_middle')).toEqual(['The lift is in use', false]);
    expect(t.rider.press('lift_call_middle')).toBe(false);
    expect(t.toasts).toEqual(['The lift is here', 'The lift is in use']);
  });

  it('No power, at the landing and in the car', () => {
    expect(NO_POWER).toBe('No power');
    const t = riding();
    t.powerOut = true;
    for (const id of ['lift_call_middle', 'lift_call_basement', 'lift_down'] as const) {
      expect(promptOf(t, id)).toEqual(['No power', false]);
      expect(t.rider.press(id)).toBe(false);
    }
    t.run(11);
    expect(t.lift.floor).toBe(0);
    expect(t.toasts).toEqual(['No power', 'No power', 'No power']);
  });

  it('a ride begun goes on in the dark, and brings him there', () => {
    const t = riding();
    t.rider.press('lift_down');
    t.run(0.5);
    t.powerOut = true;
    t.run(10);
    expect([t.lift.floor, t.lift.phase, floorOf(t.me)]).toEqual([-1, 'open', -1]);
    expect(t.toasts).toEqual([]);
  });

  it('rides in the car: at every instant on one floor, and where he stood', () => {
    const t = riding(place(0.4, 0.2));
    t.rider.press('lift_down');
    let changes = 0;
    t.run(10.5, () => {
      expect(t.me).toMatchObject({ x: 0.4, z: 0.2 });
      expect(floorOf(t.me)).toBe(t.lift.floor);
      expect(t.rider.aboard()).toBe(true);
      changes = t.events.filter((e) => e.startsWith('shift')).length;
    });
    expect([changes, t.events.filter((e) => e.startsWith('shift'))]).toEqual([1, ['shift -1']]);
    expect(t.events).toEqual(['button', 'doors 1.0', 'shift -1', 'bell 1.0', 'doors 1.0']);
  });

  it('left behind on the landing he goes nowhere', () => {
    const t = riding();
    t.rider.press('lift_down');
    t.me = place(0, -3);
    t.run(11);
    expect(t.lift.floor).toBe(-1);
    expect(t.me).toEqual(place(0, -3));
    expect(t.events.some((e) => e.startsWith('shift'))).toBe(false);
    // Nor does one who waits for it below where the car is.
    t.me = place(0, 0, 0);
    expect(t.rider.aboard()).toBe(false);
  });

  it('standing in the doorway he is told, and the lift waits', () => {
    const door = liftDoor(SPEC);
    const t = riding(place(0, door.maxZ + 0.3));
    expect(inCar(SPEC, t.me)).toBe(true);
    expect(inLiftDoorway(SPEC, t.me)).toBe(true);
    t.rider.press('lift_down');
    expect(t.toasts).toEqual([STAND_CLEAR]);
    t.run(5);
    expect(t.lift.phase).toBe('open');
    expect(promptOf(t, 'lift_down')).toEqual([STAND_CLEAR, false]);
    t.me = place(0, 0.3);
    t.run(0.5);
    expect(t.lift.phase).toBe('closing');
    expect(promptOf(t, 'lift_down')).toBeNull();
    // Back into it: they open, and he hears why.
    t.me = place(0, door.maxZ + 0.3);
    t.run(0.1);
    expect([t.lift.phase, t.toasts]).toEqual(['opening', [STAND_CLEAR, STAND_CLEAR]]);
  });

  it('anybody else in the doorway holds it too, on its floor only', () => {
    const t = riding();
    const door = liftDoor(SPEC);
    t.bodies.push(place(0, door.minZ - 0.1, -1));
    t.rider.press('lift_down');
    t.run(0.5);
    expect(t.lift.phase).toBe('closing');
    t.bodies.push(place(0, door.minZ - 0.1));
    t.run(3);
    expect(t.lift.phase).toBe('open');
    t.bodies.length = 0;
    t.run(1.5);
    expect(t.lift.phase).toBe('moving');
  });

  it('caught as its doors shut, it stays with him, and an escorted player starts none', () => {
    const t = riding();
    t.rider.press('lift_down');
    t.run(0.5);
    t.escorted = true;
    t.run(11);
    expect([t.lift.floor, t.lift.phase, t.lift.destination]).toEqual([0, 'open', null]);
    expect(t.rider.press('lift_down')).toBe(false);
    expect([t.toasts, floorOf(t.me)]).toEqual([[escortBlockedToast()], 0]);
    // Somebody else's trip is none of his business.
    t.me = place(0, -4);
    t.lift.call(-1);
    t.run(11);
    expect(t.lift.floor).toBe(-1);
  });

  it('called off by the power while it waits, it says so to who is in it', () => {
    const t = riding();
    t.bodies.push(place(0, liftDoor(SPEC).minZ));
    t.rider.press('lift_down');
    t.run(1);
    t.powerOut = true;
    t.run(1);
    expect(t.toasts).toEqual([NO_POWER]);
  });

  it('as the doors shut, the guards who hear it or saw him go where they should', () => {
    const t = riding();
    t.guards.push(
      { id: 'hears', x: 0, z: -9, after: true, sinceSeen: null },
      { id: 'saw', x: 3, z: -9, after: true, sinceSeen: 0.2 },
      { id: 'calm', x: 0, z: -4, after: false, sinceSeen: 0 },
      { id: 'below', x: 0, z: -7, floor: -1, after: true, sinceSeen: null },
    );
    t.rider.press('lift_down');
    t.run(0.9);
    expect(t.sent).toEqual([]);
    t.run(0.2);
    expect(t.sent).toEqual([
      { id: 'saw', to: liftLanding(SPEC, -1) }, { id: 'hears', to: liftLanding(SPEC, 0) }, { id: 'below', to: liftLanding(SPEC, -1) },
    ]);
    t.run(10);
    expect(t.sent).toHaveLength(3);
  });

  it('nobody saw him board a car he is not in', () => {
    const t = riding(place(0, -4));
    t.guards.push({ id: 'sees him', x: 3, z: -9, after: true, sinceSeen: 0 });
    t.rider.press('lift_call_basement');
    t.run(1.5);
    expect(t.sent).toEqual([{ id: 'sees him', to: liftLanding(SPEC, 0) }]);
  });

  it('its motor is heard while it goes: in the car in full, else by how far it is in a straight line', () => {
    const t = riding();
    t.rider.press('lift_down');
    t.run(0.9);
    expect(new Set(t.motor)).toEqual(new Set([0]));
    t.run(5);
    expect(t.motor[t.motor.length - 1]).toBe(1);
    t.run(5);
    expect(t.motor[t.motor.length - 1]).toBe(0);
    const { x, z } = liftLanding(SPEC, 0);
    t.me = place(x, z - 6);
    t.rider.press('lift_call_middle');
    t.run(3);
    expect(t.motor[t.motor.length - 1]).toBeCloseTo(0.5, 6);
    t.me = place(x, z - 13);
    t.run(1);
    expect(t.motor[t.motor.length - 1]).toBe(0);
  });

  it('shows the lift every frame, with him in it or not', () => {
    const t = riding();
    t.rider.step(DT);
    expect(t.show).toHaveBeenLastCalledWith(t.lift, true, false);
    t.me = place(0, -5);
    t.powerOut = true;
    t.rider.step(0);
    expect(t.show).toHaveBeenLastCalledWith(t.lift, false, true);
  });

  it('a player in the car when the shift ends stands on free floor, whatever it was doing', () => {
    for (const from of [0, -1] as const) {
      for (let at = 0; at <= 11; at += 0.25) {
        const t = riding(place(0.5, 0.3, from));
        t.lift.reset(from);
        // Somebody waits right before the doors on both floors.
        t.bodies.push({ ...liftLanding(SPEC, 0) }, { ...liftLanding(SPEC, -1) });
        t.rider.press(from === 0 ? 'lift_down' : 'lift_up');
        t.run(at);
        const floor = floorOf(t.me);
        t.rider.reset();
        const label = `from ${from}, after ${at} s`;
        expect([t.lift.floor, t.lift.phase, t.lift.doorShut(0)], label).toEqual([0, 'open', false]);
        expect(floorOf(t.me), label).toBe(floor);
        expect(t.motor[t.motor.length - 1], label).toBe(0);
        // Never behind a shut door: in the open car, or outside it.
        if (inCar(SPEC, t.me)) expect(floor, label).toBe(0);
        else expect([t.floor.isOpen(t.me), t.floor.isClear(t.me)], label).toEqual([true, true]);
      }
    }
  });
});

describe('the end of a shift with him in the doorway', () => {
  it('never shuts the door on him: across all of it, on both floors, by the door as it is then', () => {
    const door = liftDoor(SPEC);
    for (const floor of [0, -1] as const) {
      for (let x = door.minX - 0.3; x <= door.maxX + 0.3; x += 0.15) {
        for (let z = door.minZ - 0.6; z <= door.maxZ + 0.6; z += 0.05) {
          const t = riding(place(x, z, floor));
          t.lift.reset(floor);
          let shutThere = false;
          t.show.mockImplementation((lift: GoodsLift) => { shutThere = lift.doorShut(floor); });
          t.floor.isOpen = (p: XZ) => !shutThere || (!inCar(SPEC, p) && !inLiftDoorway(SPEC, p));
          // The middle place is somebody else's, so that he has to look round.
          t.bodies.push({ ...liftLanding(SPEC, floor) });
          t.rider.reset();
          const label = `${floor}: ${x.toFixed(2)}, ${z.toFixed(2)}`;
          expect(floorOf(t.me), label).toBe(floor);
          if (floor === 0) expect(t.me, label).toEqual(place(x, z));
          else expect([inCar(SPEC, t.me), inLiftDoorway(SPEC, t.me), t.floor.isOpen(t.me)], label).toEqual([false, false, true]);
        }
      }
    }
  });

  it('looks for free floor only once the door is shut', () => {
    const t = riding(place(0, 0, -1));
    t.lift.reset(-1);
    const order: string[] = [];
    t.show.mockImplementation((lift: GoodsLift) => { order.push(`shown shut: ${lift.doorShut(-1)}`); });
    t.floor.isOpen = () => { order.push('looked'); return true; };
    t.rider.reset();
    expect(order.slice(0, 2)).toEqual(['shown shut: true', 'looked']);
  });
});

describe('what its noise costs', () => {
  it('to listen to it no way on foot is looked for', () => {
    const at = liftLanding(SPEC, 0);
    for (const me of [place(at.x, at.z - 5), place(at.x, at.z - 13), place(0, 0)]) {
      const t = riding(me);
      t.guardPort.walk = () => { throw new Error('searched'); };
      t.rider.press(me.z === 0 ? 'lift_down' : 'lift_call_basement');
      t.run(11);
      expect(t.lift.floor).toBe(-1);
    }
  });

  /** One who saw him, one who heard it, both near the upper landing. */
  const leaving = () => {
    const t = riding();
    const from: FloorId[] = [];
    t.guardPort.walk = (a, b) => { from.push(floorOf(a)); return walk(a, b); };
    t.guards.push({ id: 'saw', x: 3, z: -9, after: true, sinceSeen: 0 }, { id: 'hears', x: 0, z: -9, after: true, sinceSeen: null });
    t.rider.press('lift_down');
    while (t.rider.step(DT) !== 'departed');
    return { ...t, from };
  };

  it('as it leaves it asks from the end it goes to, and only the next frame from the other', () => {
    const t = leaving();
    expect([t.sent.map(({ id }) => id), new Set(t.from)]).toEqual([['saw'], new Set([-1])]);
    t.from.length = 0;
    // Time stands still: later.
    t.rider.step(0);
    expect(t.from).toEqual([]);
    t.rider.step(DT);
    expect([t.sent.map(({ id }) => id), t.from]).toEqual([['saw', 'hears'], [0]]);
    t.rider.step(DT);
    expect([t.sent.length, t.from.length]).toEqual([2, 1]);
  });

  it('who has him in sight by then, or leads him off or sits at the monitors, is left alone; who has only just come too', () => {
    const chasing = leaving();
    chasing.guards[1] = { ...chasing.guards[1], pursuing: true };
    chasing.rider.step(DT);
    expect(chasing.sent.map(({ id }) => id)).toEqual(['saw']);
    const gone = leaving();
    gone.guards[1] = { id: 'new', x: 0, z: -5, after: true, sinceSeen: null };
    gone.rider.step(DT);
    expect(gone.sent.map(({ id }) => id)).toEqual(['saw']);
  });

  it('the bell drops who was still to be asked', () => {
    const t = leaving();
    t.rider.reset();
    t.from.length = 0;
    t.rider.step(DT);
    expect([t.sent.length, t.from]).toEqual([1, []]);
  });
});

describe('free floor', () => {
  it('the first free place, else the nearest he could walk to, else the first', () => {
    const f = fakes();
    const stand = liftLandings(SPEC, -1);
    expect(freePlace(stand, f.floor)).toEqual(stand[0]);
    f.bodies.push({ ...stand[0] });
    expect(freePlace(stand, f.floor)).toEqual(stand[1]);
    for (const p of stand) f.bodies.push({ ...p });
    const other = freePlace(stand, f.floor);
    expect([f.floor.isClear(other), other.floor]).toEqual([true, -1]);
    expect(flatDistance(other, stand[0])).toBeLessThan(1.5);
    expect(freePlace(stand, { isOpen: () => false, isClear: () => true })).toEqual(stand[0]);
  });

  it('never behind a wall', () => {
    const wall = { minX: -100, maxX: 100, minZ: 1, maxZ: 1.4 };
    const floor = { isOpen: (p: XZ) => !inRect({ x: p.x, z: p.z }, wall), isClear: (p: XZ) => p.z > 1.5 || p.z < -2 };
    expect(freePlace([{ x: 0, z: 0 }], floor).z).toBeLessThan(-2);
  });
});

function crawling(at: XZ = place(-10.3, 1.4)) {
  const f = fakes();
  let me = at;
  let escorted = false;
  let handsFull = false;
  const yaws: number[] = [];
  const knocks: number[] = [];
  /** How dark it was each time he was moved or turned. */
  const darkAt: number[] = [];
  let mode = 'walking';
  const vent: VentCrawler = new VentCrawler({
    ends: ENDS,
    player: {
      putAt: (to) => { f.events.push(`at ${floorOf(to)}`); darkAt.push(vent.darkness); me = to; },
      face: (yaw) => { darkAt.push(vent.darkness); yaws.push(yaw); },
    },
    floor: f.floor,
    handsFull: () => handsFull,
    escorted: () => escorted,
    guards: f.guardPort,
    onIn: () => setMode('crawling'),
    onOut: () => { f.events.push('out'); setMode('walking'); },
    toast: f.toast,
    sound: { playVentKnock: (count) => { knocks.push(count); }, playWrong: () => f.events.push('wrong') },
  });
  /** As main.ts does it. */
  const setMode = (next: string) => { vent.enterMode(next); mode = next; };
  return {
    ...f, vent, yaws, knocks, darkAt, setMode,
    get me() { return me; },
    set me(to) { me = to; },
    get mode() { return mode; },
    get escorted() { return escorted; },
    set escorted(is: boolean) { escorted = is; },
    get handsFull() { return handsFull; },
    set handsFull(is: boolean) { handsFull = is; },
    run(seconds: number, held = false, hitId: string | null = null) {
      for (let i = Math.round(seconds / DT); i > 0; i--) {
        vent.updateHold(DT, held, mode === 'walking' ? hitId : null);
        if (mode === 'crawling') vent.step(DT);
      }
    },
  };
}
const TOP = 'vent_restroom';

describe('the player and the vent (V7 A3)', () => {
  it('takes a hold of 2 s on the grille, and 4 s through', () => {
    const t = crawling();
    expect(t.vent.prompt(TOP)).toEqual({ prompt: 'Hold [E] Crawl into the Vent', actionable: true });
    t.run(1.9, true, TOP);
    expect(t.vent.progress).toBeCloseTo(0.95, 2);
    expect([t.mode, t.vent.playerHidden()]).toEqual(['walking', false]);
    t.run(0.2, true, TOP);
    expect([t.mode, t.vent.playerHidden(), t.vent.progress]).toEqual(['crawling', true, 0]);
    t.run(3.7, true, TOP);
    expect(t.mode).toBe('crawling');
    t.run(0.3, true, TOP);
    expect([t.mode, t.vent.playerHidden(), t.vent.darkness]).toEqual(['walking', false, 0]);
    expect(t.me).toEqual(place(10, 0.8, -1));
    expect(t.yaws).toEqual([2]);
    expect(t.events).toEqual(['at -1', 'at -1', 'out']);
    expect(t.knocks).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('and back the same way', () => {
    const t = crawling(place(10, 1, -1));
    t.run(6.1, true, 'vent_storage');
    expect(t.me).toMatchObject({ x: -10, z: 0.8 });
    expect(floorOf(t.me)).toBe(0);
  });

  it('the press that brought him through starts no way back; letting go or looking away starts over', () => {
    const t = crawling();
    t.run(6.1, true, TOP);
    t.run(5, true, 'vent_storage');
    expect(t.mode).toBe('walking');
    t.run(0.1, false, 'vent_storage');
    t.run(1.5, true, 'vent_storage');
    t.run(0.1, true, null);
    t.run(1.9, true, 'vent_storage');
    expect(t.mode).toBe('walking');
    t.run(0.2, true, 'vent_storage');
    expect(t.mode).toBe('crawling');
  });

  it('is not used with anything in both hands, the deed too', () => {
    expect(VENT_REFUSAL).toBe('Your hands are full');
    const t = crawling();
    t.handsFull = true;
    expect(t.vent.prompt(TOP)).toEqual({ prompt: VENT_REFUSAL, actionable: false });
    t.run(5, true, TOP);
    expect([t.mode, t.vent.progress]).toEqual(['walking', 0]);
    // Once a press.
    expect([t.toasts, t.events]).toEqual([[VENT_REFUSAL], ['wrong']]);
    t.run(0.1, false, TOP);
    t.run(1, true, TOP);
    expect(t.toasts).toHaveLength(2);
    // Something picked up during the hold ends it.
    t.handsFull = false;
    t.run(0.1, false, TOP);
    t.run(1.5, true, TOP);
    t.handsFull = true;
    t.run(2, true, TOP);
    expect(t.mode).toBe('walking');
  });

  it('nor while escorted', () => {
    const t = crawling();
    t.escorted = true;
    t.run(5, true, TOP);
    expect([t.mode, t.toasts]).toEqual(['walking', [escortBlockedToast()]]);
  });

  it('he is moved and turned only in the dark, and looks into the room before the screen lights up', () => {
    const t = crawling();
    t.run(2, true, TOP);
    expect(t.me).toEqual(place(-10.3, 1.4));
    while (t.vent.darkness < 1) t.vent.step(DT);
    expect(t.yaws).toEqual([]);
    while (t.vent.darkness === 1) t.vent.step(DT);
    expect(t.mode).toBe('crawling');
    expect([t.yaws, t.me]).toEqual([[2], place(10, 0.8, -1)]);
    t.run(0.4);
    expect([t.mode, t.yaws, t.me]).toEqual(['walking', [2], place(10, 0.8, -1)]);
    expect(t.darkAt.every((dark) => dark === 1)).toBe(true);
  });

  it('a guard who comes to his place in the dark finds him beside it; in the last moment he steps aside', () => {
    for (const [at, dark] of [[3, true], [3.85, false]] as const) {
      const t = crawling();
      t.run(2, true, TOP);
      t.run(at);
      t.bodies.push(place(10, 0.8, -1));
      t.run(1.2);
      expect([t.mode, t.me]).toEqual(['walking', place(11, 0.8, -1)]);
      expect(t.darkAt.every((d) => d === 1)).toBe(dark);
    }
  });

  it('is at one end or the other at every instant, on free floor, and unseen all the while', () => {
    const t = crawling();
    t.bodies.push(place(-10, 0.8), place(10, 0.8, -1));
    t.run(2, true, TOP);
    let last = 0;
    for (let i = 0; i < 4 / DT - 1; i++) {
      t.vent.step(DT);
      if (t.mode !== 'crawling') break;
      expect(t.vent.playerHidden()).toBe(true);
      expect([-10.3, 11]).toContain(t.me.x);
      expect(floorOf(t.me)).toBe(t.me.x < 0 ? 0 : -1);
      // Where he went in is where he stood.
      if (t.me.x > 0) expect(t.floor.isClear(t.me)).toBe(true);
      expect(floorOf(t.me)).toBeLessThanOrEqual(last);
      last = floorOf(t.me);
    }
    expect(last).toBe(-1);
  });

  it('each guard after him who saw him go in runs for the other end, as he goes in', () => {
    const t = crawling();
    t.guards.push(
      { id: 'saw', x: -10, z: 5, after: true, sinceSeen: 0 }, { id: 'heard', x: -10, z: 4, after: true, sinceSeen: null },
      { id: 'calm', x: -10, z: 4, after: false, sinceSeen: 0 },
    );
    t.run(1.9, true, TOP);
    expect(t.sent).toEqual([]);
    t.run(0.2, true, TOP);
    expect(t.sent).toEqual([{ id: 'saw', to: { x: 10, z: 0.8, floor: -1, yaw: 2 + Math.PI } }]);
  });

  it('comes out beside a guard who waits there, seen again at once', () => {
    const t = crawling();
    t.bodies.push(place(10, 0.8, -1));
    t.run(6.1, true, TOP);
    expect(t.vent.playerHidden()).toBe(false);
    expect(t.me).toEqual(place(11, 0.8, -1));
    // Within the reach of a catch.
    expect(flatDistance(t.me, t.bodies[0])).toBeLessThan(1.3);
  });

  it('Pause stops the crawl and comes back to it', () => {
    const t = crawling();
    t.run(3, true, TOP);
    t.setMode('pause');
    t.run(20);
    expect([t.vent.playerHidden(), t.vent.crawling]).toEqual([true, true]);
    t.setMode('crawling');
    t.run(2.9);
    expect(t.mode).toBe('crawling');
    t.run(0.2);
    expect([t.mode, floorOf(t.me)]).toEqual(['walking', -1]);
  });

  it('Pause during the hold ends it', () => {
    const t = crawling();
    t.run(1.9, true, TOP);
    t.setMode('pause');
    t.setMode('walking');
    t.run(1, true, TOP);
    expect([t.mode, t.vent.progress]).toEqual(['walking', 0]);
  });

  it('a player in the vent when the shift ends stands on free floor, and so with a catch or a restart', () => {
    for (const how of ['report', 'fired', 'walking', 'shakedown', 'title', 'restart']) {
      for (let at = 0; at < 3.9; at += 0.3) {
        const t = crawling();
        t.bodies.push(place(-10, 0.8), place(-9, 0.8), place(10, 0.8, -1), place(11, 0.8, -1));
        t.run(2, true, TOP);
        t.run(at);
        if (how === 'restart') t.vent.forceOut();
        else t.setMode(how);
        const label = `${how} after ${at.toFixed(1)} s`;
        expect([t.vent.playerHidden(), t.vent.crawling, t.vent.darkness], label).toEqual([false, false, 0]);
        expect(t.mode, label).toBe(how === 'restart' ? 'walking' : how);
        expect(floorOf(t.me), label).toBe(at < 1.95 ? 0 : -1);
        expect([t.floor.isOpen(t.me), t.floor.isClear(t.me)], label).toEqual([true, true]);
        // And nothing goes on afterwards.
        const { me } = t;
        for (let i = 0; i < 300; i++) t.vent.step(DT);
        expect(t.me, label).toBe(me);
      }
    }
  });

  it('leaves everything else alone', () => {
    const t = crawling();
    t.run(5, true, 'cabinet_3');
    expect(t.vent.prompt('cabinet_3')).toBeNull();
    t.vent.forceOut();
    t.setMode('report');
    expect([t.events, t.toasts, t.vent.progress]).toEqual([[], [], 0]);
  });
});

it('the guards go on while he is in the vent, as when he walks', () => {
  expect(GUARD_LIVE_MODES.has('crawling')).toBe(true);
  expect(workersLive('shift', 'crawling')).toBe(true);
});

describe('what is too big for the vent (V7 A3)', () => {
  it('the deed, crates, boxes, the mop, the glasses and the trash, but nothing that goes in a pocket', () => {
    expect(isTooBigForVent(null)).toBe(false);
    const kinds: Record<HeldItem['kind'], true> = {
      tool: true, glasses: true, deed: true, ...Object.fromEntries(Object.values(JOB_ITEM_KIND).map((kind) => [kind, true])),
    } as Record<HeldItem['kind'], true>;
    const big = (Object.keys(kinds) as HeldItem['kind'][]).filter((kind) => kind !== 'tool' && isTooBigForVent({ kind } as HeldItem));
    expect(big.sort()).toEqual(Object.keys(kinds).filter((kind) => kind !== 'tool' && kind !== 'soap' && kind !== 'ticket_roll').sort());
    expect(big).toContain('prize_box');
    expect(big).toContain('deed');
    // Of the two that come from storage, the roll goes in a pocket and the crate does not.
    expect([isTooBigForVent({ kind: 'ticket_roll', jobId: 'job_0' }), isTooBigForVent({ kind: 'bottle_crate', jobId: 'job_0' })]).toEqual([false, true]);
    expect(TOOL_IDS.filter((tool) => isTooBigForVent({ kind: 'tool', tool }))).toEqual(['mop']);
  });
});

it('a guard who saw him enter the trolley takes the stairs even after a long load', () => {
  const t = riding();
  const guard = { ...place(0, -4), id: 'witness', after: false, sinceSeen: 1 };
  t.guards.push(guard);
  t.rider.watchTrolley(true);
  guard.sinceSeen = 6;
  t.lift.loading = true;
  expect(t.lift.freight()).toBe(true);
  t.run(2);
  expect(t.sent).toEqual([{ id: guard.id, to: liftLanding(SPEC, -1) }]);
});
