import * as THREE from 'three';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OutageResponse } from '../../src/outageResponse';
import { POWER_BACK_TOAST, escortStartPhase } from '../../src/outageRules';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { isPowerOut } from '../../src/sim/power';
import { hasJobPass, isAlarmActive } from '../../src/sim/staffWing';
import type { Action, GameState } from '../../src/sim/types';
import {
  ESCORT_FLEE_DISTANCE_M,
  ESCORT_TIME_LIMIT_S,
  escortCabinetFor,
  lockedRoomTrespass,
  startEscortWalk,
  stepEscortWalk,
  type EscortWalk,
} from '../../src/stealthFlow';
import { DEFAULT_KEY_BINDINGS } from '../../src/ui/keybinds';
import type { AssetRegistry } from '../../src/world/assets';
import { createCabinetStatusSelector } from '../../src/world/cabinetStatus';
import type { XZ } from '../../src/world/crowd';
import { distanceOnFloor, FLOOR_Y, floorOf, placeOf, placeOfFeet } from '../../src/world/floors';
import { lockedRoomAt } from '../../src/world/lockedRooms';
import type { PhysicsWorld } from '../../src/world/physics';
import { ArcadeWorld, createWorkerNavigationGraph } from '../../src/world/scene';
import { FORFEIT_HOLD_SECONDS } from '../../src/world/securityGuards';
import { SECURITY_DESK_SEAT, SECURITY_DOOR_INSIDE } from '../../src/world/securityRoom';
import { OFFICE_DESK } from '../../src/world/staffWingLayout';
import { STOCKROOM_DISGUISE_CRATE, STOCKROOM_TICKET_CRATE, STORAGE_NODES } from '../../src/world/storageLayout';
import { WorkerManager } from '../../src/world/workers';
import { withCash, withTool } from '../sim/testHelpers';
import { realPhysics } from './buildArcade';
import { DT, guardArcade, parkOthers } from './guardArcade';
import { NO_JOBS, parkMiller, workerOpens } from './workerArcade';

type Point = XZ;
type SlotId = `cabinet_${number}`;
type End = 'fled' | 'timeout' | 'arrived';

const ME = 'local';
const EYE_M = 1.65;
/** Near enough a cabinet's standing spot to press E on it. */
const AT_CABINET_M = 1;
const gap = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

const OFFICE = { x: -22.9, z: -28.5 };
const { cage: CAGE } = STORAGE_NODES;
const LOUNGE = { x: -23, z: 6 };
const BAR = { x: -23, z: 12 };

interface Place {
  /** Where the guard first sees him from. */
  from: Point;
  spot: Point;
  /** What he stands on, over the floor there. */
  feet: number;
  /** His way out to open floor. */
  out: Point[];
}
function upstairs({ from, spot, feet, out }: Place): Place {
  const onDeck = (p: Point): Point => ({ ...p, floor: 1 });
  return { from: onDeck(from), spot: onDeck(spot), feet, out: out.map(onDeck) };
}

const PLACES: Record<string, Place> = {
  'on the office desk': { from: OFFICE, spot: OFFICE_DESK, feet: OFFICE_DESK.h, out: [{ x: -24, z: -28 }] },
  'on the ticket crate': { from: CAGE, spot: STOCKROOM_TICKET_CRATE, feet: 0.6, out: [CAGE] },
  'on the disguise crate': { from: CAGE, spot: STOCKROOM_DISGUISE_CRATE, feet: 0.6, out: [CAGE] },
  'on the security desk': { from: SECURITY_DOOR_INSIDE, spot: { x: 16.1, z: -20 }, feet: 0.76, out: [{ x: 16.1, z: -19.2 }, { x: 14.8, z: -19.2 }] },
  "in the security room's north-east corner": { from: SECURITY_DOOR_INSIDE, spot: { x: 16.1, z: -22.2 }, feet: 0, out: [{ x: 15, z: -21.6 }] },
  'behind Frank': upstairs({ from: { x: 26, z: 11.5 }, spot: { x: 25.9, z: 16.3 }, feet: 0, out: [{ x: 25.4, z: 15.2 }, { x: 25, z: 14.2 }, { x: 25, z: 12 }] }),
  'behind the bar': { from: BAR, spot: { x: -30.4, z: 12.2 }, feet: 0, out: [{ x: -30.4, z: 14.6 }, { x: -26.5, z: 14.6 }] },
  'on the bar': { from: BAR, spot: { x: -29.2, z: 14.6 }, feet: 1.1, out: [{ x: -26.5, z: 14.6 }] },
  'behind the lounge seats': { from: LOUNGE, spot: { x: -30.4, z: 5.6 }, feet: 0, out: [{ x: -25, z: 6.6 }] },
  'on a lounge seat': { from: LOUNGE, spot: { x: -28, z: 5.6 }, feet: 0.52, out: [{ x: -25, z: 6.6 }] },
  'behind the counter': { from: { x: -11, z: -19.5 }, spot: { x: -8.8, z: -13.7 }, feet: 0, out: [{ x: -8.8, z: -17 }] },
  'casino pocket, North': upstairs({ from: { x: 20.95, z: -12.5 }, spot: { x: 23, z: -16.4 }, feet: 0, out: [{ x: 21, z: -16.4 }, { x: 20.95, z: -13.5 }] }),
  'casino pocket, middle': upstairs({ from: { x: 20.95, z: 0 }, spot: { x: 23, z: -4.2 }, feet: 0, out: [{ x: 21, z: -4.5 }, { x: 20.95, z: -1.5 }] }),
  // Where the guard himself ends up out of reach of every node.
  'casino pocket, South': upstairs({ from: { x: 20.6, z: 11.5 }, spot: { x: 22.7, z: 15.8 }, feet: 0, out: [{ x: 21.2, z: 15.8 }, { x: 20.9, z: 13 }] }),
};

/** From the catch to the cabinet, with the real guards, doors, colliders, player movement and sim, as main.ts runs them. */
describe('a shakedown after a catch where no guard can walk (V4E)', () => {
  let arcade: Awaited<ReturnType<typeof guardArcade>>;
  let physics: PhysicsWorld;
  const keys = new Set<string>();
  let player: { yaw: number; grounded: boolean; verticalVelocity: number; stamina: { value: number };
    camera: THREE.Camera; updateMovement(dt: number): void; setMovementHeld(held: boolean): void };

  let state: GameState;
  let escort: { slotId: SlotId; target: Point; walk: EscortWalk } | null;
  let end: End | null;
  let catches: number[];
  let alarms: number;
  let clock: number;
  let dark = false;
  let blocked: ReadonlySet<SlotId>;
  /** Caught in the dark: the guard who holds him, and the seconds he has. */
  let held: { guardId: string; seconds: number } | null;
  let workers: WorkerManager;
  let outage: OutageResponse;
  const toast = vi.fn();
  const selectCabinetStatus = createCabinetStatusSelector();

  beforeAll(async () => {
    arcade = await guardArcade({ x: 0, z: 0 });
    const real = await realPhysics(arcade.staticBoxes);
    ({ physics } = real);
    arcade.physics.setColliderEnabled.mockImplementation((collider: { id: number }, on: boolean) =>
      real.setDoorCollider({ collider }, on));
    arcade.physics.getPlayerPosition.mockImplementation(() => physics.getPlayerPosition());
    player = Object.assign(Object.create(ArcadeWorld.prototype), {
      physics, keys, keyBindings: DEFAULT_KEY_BINDINGS, yaw: 0, pitch: 0, camera: new THREE.PerspectiveCamera(),
      grounded: true, verticalVelocity: 0, stamina: { value: 1, exhausted: false }, desiredDelta: new THREE.Vector3(),
    });
  });
  beforeAll(async () => {
    const { interactables, world, guards, anchors } = arcade;
    Object.assign(world, { cabinetAnchors: anchors });
    workers = await WorkerManager.create(new THREE.Scene(), { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry,
      createWorkerNavigationGraph(), interactables, {
        canOpen: workerOpens,
        isOpen: (id) => world.isDoorOpen(id),
        open: (id) => { world.openDoorForWorker(id); },
      }, parkMiller(7));
    outage = new OutageResponse({
      world: { setPowerOut: vi.fn(), setCamerasDown: vi.fn() }, guards: () => guards, workers: () => workers,
      desk: SECURITY_DESK_SEAT, dispatch: act, sound: { playPowerDown: vi.fn(), playPowerBack: vi.fn() }, toast,
      powerOut: vi.fn(),
      // main.ts's releaseHeldEscort.
      powerBack: () => {
        if (!held) return;
        const { guardId } = held;
        held = null;
        player.setMovementHeld(false);
        beginWalk(guardId);
      },
    });
  });
  afterAll(() => physics.dispose());

  const act = (action: Action) => { state = dispatch(state, action, () => 0.5); };
  const me = () => state.players[ME];
  const here = () => physics.getPlayerPosition();
  const eye = () => { const { x, y, z } = here(); return new THREE.Vector3(x, y + EYE_M, z); };
  const clear = () => arcade.interactables.canWalk(arcade.guard, placeOfFeet(here()));
  const wanted = () => me().wardrobe.wantedOutfitsThisShift.includes(me().wardrobe.equipped);

  beforeEach(() => {
    const { guards, guard, world } = arcade;
    guards.reset(1);
    parkOthers(guards);
    Object.assign(guard, guards.getAgents()[0]);
    (guards.getAgents() as unknown[])[0] = guard;
    world.closeStaffDoors();
    state = withCash(createInitialState(() => 0.5), 1000);
    act({ type: 'START_SHIFT', playerId: ME });
    [escort, end, catches, alarms, clock, blocked, held] = [null, null, [], 0, 0, new Set(), null];
    player.setMovementHeld(false);
    outage.reset();
    guards.setSecurityDesk(null);
    toast.mockClear();
    arcade.caught.mockReset();
    arcade.caught.mockImplementation(caught);
  });

  const settle = () => {
    act({ type: 'SECURITY_SHAKEDOWN_RESOLVE', playerId: ME, slotIndex: -1, baseTickets: 0, forfeited: true });
    arcade.guards.holdCatches();
  };

  /** main.ts's startShakedown. */
  function caught(guardId: string): void {
    catches.push(clock);
    act({ type: 'SECURITY_SHAKEDOWN_BEGIN', playerId: ME });
    expect(me().crime.shakedownActive).toBe(true);
    if (escortStartPhase(isPowerOut(state)) === 'held') {
      arcade.guards.beginEscort(guardId, { hold: true });
      player.setMovementHeld(true);
      held = { guardId, seconds: 0 };
      return;
    }
    beginWalk(guardId);
  }

  /** And its beginEscortWalk. */
  function beginWalk(guardId: string): void {
    const { guards, guard, anchors } = arcade;
    const out = new Set([...blocked, ...(dark ? selectCabinetStatus(state).blockedSlots : [])]);
    const slotId = escortCabinetFor((a, b) => guards.pathDistance(a, b), placeOfFeet(here()), guards.escortStart(guardId),
      anchors.map((a) => ({ ...a, position: placeOfFeet(a.position) })), out);
    const anchor = anchors.find((a) => a.slotId === slotId);
    if (!slotId || !anchor) {
      settle();
      guards.endEscort();
      guards.clearPursuit();
      return;
    }
    guards.beginEscort(guardId);
    escort = { slotId, target: placeOfFeet(anchor.position), walk: startEscortWalk(distanceOnFloor(guard, placeOfFeet(here())), clear()) };
  }

  /** One frame. The player walks to `to`, or stands. */
  const frame = (to: Point | null = null, ...pressed: string[]) => {
    const { guards, guard, step, world, interactables } = arcade;
    clock += DT;
    keys.clear();
    if (to) {
      const p = here();
      player.yaw = Math.atan2(p.x - to.x, p.z - to.z);
      for (const key of ['KeyW', ...pressed]) keys.add(key);
      // He opens what is shut in his way.
      const ahead = gap(p, to) < 1.2 ? to : { x: p.x + (to.x - p.x) * 1.2 / gap(p, to), z: p.z + (to.z - p.z) * 1.2 / gap(p, to), floor: placeOfFeet(p).floor };
      for (const id of interactables.blockingDoors(placeOfFeet(p), ahead)) if (!world.isDoorOpen(id)) world.toggleDoor(id);
    }
    player.stamina.value = 1;
    player.updateMovement(DT);
    step(eye(), wanted(), dark ? [...workers.getAgents()] : []);
    const room = lockedRoomAt(placeOfFeet(here()));
    if (!guards.catchesHeld() && lockedRoomTrespass({
      room, hasPass: room !== null && hasJobPass(state, ME, room), alarmActive: isAlarmActive(me()),
      escorted: escort !== null || held !== null, securitySees: () => guards.hasLineOfSight(eye()),
    })) {
      alarms++;
      act({ type: 'TRESPASS_ALARM', playerId: ME });
      guards.raiseAlarm(placeOfFeet(here()));
    }
    if (dark) {
      workers.update(DT, NO_JOBS);
      if (held) held.seconds += DT;
      // As in main.ts, where the power's return starts a walk that is first stepped in the next frame.
      const walking = escort;
      outage.step(state);
      if (!walking) return;
    }
    if (!escort) return;
    const status = stepEscortWalk(escort.walk, DT, distanceOnFloor(guard, placeOfFeet(here())), clear());
    if (status === 'walking') {
      if (distanceOnFloor(placeOfFeet(here()), escort.target) < AT_CABINET_M) end = 'arrived';
      return;
    }
    end = status;
    escort = null;
    settle();
    guards.endEscort();
    guards.clearPursuit();
  };

  const put = (at: Point, height = 0) => {
    const feet = FLOOR_Y[floorOf(at)] + height;
    physics.setPlayerPosition(at.x, feet, at.z);
    // He comes down on what is there.
    Object.assign(player, { grounded: false, verticalVelocity: 0 });
    keys.clear();
    for (let i = 0; i < 10; i++) player.updateMovement(DT);
    expect(here().y).toBeCloseTo(feet, 1);
  };

  /** The guard comes for him there and catches him. */
  const catchAt = ({ from, spot, feet }: Place) => {
    put(spot, feet);
    act({ type: 'MARK_OUTFIT_WANTED', playerId: ME });
    Object.assign(arcade.guard, placeOf(from), { floor: floorOf(from), yaw: Math.atan2(spot.x - from.x, spot.z - from.z) });
    for (let t = 0; t < 10 && !catches.length; t += DT) frame();
    expect(catches).toHaveLength(1);
  };

  const stand = (seconds: number) => { for (let t = 0; t < seconds && !end; t += DT) frame(); };

  /** Straight there, jumping when he gets no farther; false if he can't. */
  const walkTo = (to: Point, near = 0.15): boolean => {
    let stuck = 0;
    for (let t = 0; t < 12 && !end; t += DT) {
      const before = { ...here() };
      if (gap(before, to) <= near) return true;
      frame(to, ...(stuck > 3 ? ['Space'] : []));
      stuck = gap(before, here()) < 0.02 ? stuck + 1 : Math.max(0, stuck - 1);
    }
    return end !== null;
  };

  /** Off what he is on and to the cabinet, the guard with him all the way. */
  const goAlong = ({ out }: Place) => {
    for (const p of out) expect(walkTo(p), `off to ${JSON.stringify(p)}, at ${JSON.stringify(here())}`).toBe(true);
    walkToCabinet();
    expect({ end, at: here(), took: escort?.walk.elapsedS }).toMatchObject({ end: 'arrived' });
    // The guard came along.
    expect(escort!.walk.met).toBe(true);
    expect(distanceOnFloor(arcade.guard, placeOfFeet(here()))).toBeLessThan(ESCORT_FLEE_DISTANCE_M);
    expect(catches).toHaveLength(1);
  };

  /** By the nav nodes, through any door a player on his way out may open. */
  const walkToCabinet = () => {
    const { nodes, interactables } = arcade;
    const target = escort!.target;
    const canGo = (a: Point, b: Point) => interactables.canWalk(a, b, (id) => !id.startsWith('stall'));
    const start = [...nodes].sort((a, b) => gap(a, here()) - gap(b, here())).find((n) => canGo(placeOfFeet(here()), n));
    expect(start, `a way on from ${JSON.stringify(here())}`).toBeDefined();
    const cost = new Map([[start!, 0]]);
    const parent = new Map<Point, Point>();
    const open = new Set([start!]);
    while (open.size) {
      const node = [...open].sort((a, b) => cost.get(a)! - cost.get(b)!)[0];
      open.delete(node);
      for (const next of (node.neighbors ?? []).map((i) => nodes[i])) {
        const c = cost.get(node)! + gap(node, next);
        if (c >= (cost.get(next) ?? Infinity) || !canGo(node, next)) continue;
        cost.set(next, c);
        parent.set(next, node);
        open.add(next);
      }
    }
    const last = [...cost.keys()].filter((n) => canGo(n, target)).sort((a, b) =>
      cost.get(a)! + gap(a, target) - cost.get(b)! - gap(b, target))[0];
    const way: Point[] = [target];
    for (let n: Point | undefined = last; n; n = parent.get(n)) way.unshift(n);
    for (const p of way) if (!walkTo(p, 0.3)) return;
  };

  it.each(Object.entries(PLACES))('%s: a cabinet, time to come down, and there with the guard', (_, place) => {
    const { guard } = arcade;
    catchAt(place);
    expect(escort).not.toBeNull();
    expect(arcade.guards.getEscortGuard()?.id).toBe(guard.id);
    stand(2.5);
    expect(end).toBeNull();
    goAlong(place);
  });

  it.each(['behind the bar', 'on the bar', 'behind the lounge seats', 'behind the counter'])(
    '%s: standing still is no flight, only the time limit ends it', (name) => {
      catchAt(PLACES[name]);
      stand(ESCORT_TIME_LIMIT_S - 0.5);
      expect(end).toBeNull();
      stand(1);
      expect(end).toBe('timeout');
    });

  it('caught within arm\'s reach over the counter, he has not fled when the guard goes round it', () => {
    catchAt({ from: { x: -7.6, z: -19.5 }, spot: { x: -7.6, z: -15.1 }, feet: 0, out: [] });
    expect(gap(arcade.guard, here())).toBeLessThan(1.5);
    let far = 0;
    for (let t = 0; t < 4 && !end; t += DT) {
      frame();
      far = Math.max(far, gap(arcade.guard, here()));
    }
    expect(end).toBeNull();
    expect(far).toBeGreaterThan(ESCORT_FLEE_DISTANCE_M);
  });

  it('once the guard has been with him, walking 6 m off is a flight', () => {
    const place = PLACES['behind the bar'];
    catchAt(place);
    for (const p of place.out) walkTo(p);
    for (let t = 0; t < 5 && !escort!.walk.met; t += DT) frame();
    expect(escort!.walk.met).toBe(true);
    // The guard is held up.
    Object.assign(arcade.guard, { x: here().x + ESCORT_FLEE_DISTANCE_M + 0.5, z: here().z });
    frame();
    expect(end).toBe('fled');
  });

  it('an ordinary catch on open floor: with the guard from the first frame, and 6 m off is a flight', () => {
    const { guard, guards, anchors } = arcade;
    catchAt({ from: { x: 0, z: -14 }, spot: { x: 0, z: -10 }, feet: 0, out: [] });
    expect(gap(guard, here())).toBeLessThanOrEqual(1.3);
    expect(escort!.walk).toMatchObject({ met: true });
    // The nearest cabinet to the player.
    const nearest = Math.min(...anchors.map((a) => guards.pathDistance(placeOfFeet(here()), placeOfFeet(a.position))));
    expect(guards.pathDistance(placeOfFeet(here()), escort!.target)).toBe(nearest);
    Object.assign(guard, { x: 0, z: here().z - ESCORT_FLEE_DISTANCE_M - 0.5 });
    frame();
    expect(end).toBe('fled');
  });

  /** The guard is in the office, looking round him for the player. */
  const lookRound = () => Object.assign(arcade.guard, { ...OFFICE, mode: 'investigating', lastKnownPlayerPos: OFFICE, areaSearch: null,
    path: [], pathGoal: null, searchRemaining: 5 });

  /** On the office desk, his outfit still clean, with a guard come to look. */
  const seenOnDesk = () => {
    const { spot, feet } = PLACES['on the office desk'];
    put(spot, feet);
    lookRound();
  };

  it('on the office desk under the alarm: seen, one alarm and one catch, with an escort', () => {
    seenOnDesk();
    stand(5);
    expect([alarms, catches.length]).toEqual([1, 1]);
    expect(escort).not.toBeNull();
    expect(isAlarmActive(me())).toBe(true);
  });

  it('with no cabinet to go to, neither the alarm nor a catch comes back for 5 s, and then they do', () => {
    expect(FORFEIT_HOLD_SECONDS).toBe(5);
    blocked = new Set(arcade.anchors.map((a) => a.slotId));
    seenOnDesk();
    stand(5);
    expect([alarms, catches.length]).toEqual([1, 1]);
    expect(isAlarmActive(me())).toBe(false);
    // He is not safe there, only out of the loop.
    lookRound();
    stand(4.5);
    expect([alarms, catches.length]).toEqual([2, 2]);
    expect(catches[1] - catches[0]).toBeGreaterThanOrEqual(5);
    expect(catches[1] - catches[0]).toBeLessThan(9);
  });

  it('after the time limit in a locked room, too, he has 5 s to get out', () => {
    catchAt(PLACES['on the office desk']);
    stand(ESCORT_TIME_LIMIT_S + 1);
    expect(end).toBe('timeout');
    end = null;
    // A guard is in the room again before the 5 s are over.
    lookRound();
    stand(4.5);
    expect([alarms, catches.length]).toEqual([1, 1]);
    lookRound();
    stand(4);
    expect([alarms, catches.length]).toEqual([2, 2]);
  });

  it('wanted again within the 5 s, he is chased and caught only once they are over', () => {
    const { guards, guard } = arcade;
    put({ x: 0, z: -10 });
    act({ type: 'MARK_OUTFIT_WANTED', playerId: ME });
    Object.assign(guard, { x: 0, z: -14, yaw: 0 });
    guards.holdCatches();
    stand(4.9);
    expect(catches).toEqual([]);
    expect(guard.mode).toBe('pursuing');
    stand(0.3);
    expect(catches).toHaveLength(1);
  });

  it('the bell and a new shift end the 5 s at once', () => {
    const { guards } = arcade;
    for (const clearHold of [() => guards.releaseCatches(), () => guards.reset(1)]) {
      guards.holdCatches();
      expect(guards.catchesHeld()).toBe(true);
      clearHold();
      expect(guards.catchesHeld()).toBe(false);
    }
  });

  describe('in the dark (V4F)', () => {
    const LONG = 90_000;
    const facing = () => {
      const { guard } = arcade;
      return Math.cos(Math.atan2(here().x - guard.x, here().z - guard.z) - guard.yaw);
    };
    beforeEach(() => {
      dark = true;
      workers.reset(1, arcade.world.getWorkerSites());
      state = withTool(state, ME, 'wireClippers');
      act({ type: 'POWER_CUT', playerId: ME });
      expect(isPowerOut(state)).toBe(true);
    });
    afterEach(() => { dark = false; });

    /** Until the worker has the power back. He tries to get away all the while. */
    const sitOut = () => {
      const { guards, guard } = arcade;
      // Down on his feet, wherever he was caught.
      for (let t = 0; t < 1; t += DT) frame({ x: 0, z: 0 }, 'Space', 'ShiftLeft');
      const at = here();
      const by = { x: guard.x, z: guard.z };
      while (held) {
        const { seconds } = held;
        expect(selectCabinetStatus(state).blockedSlots.size).toBe(50);
        frame({ x: 0, z: 0 }, 'Space', 'ShiftLeft');
        if (!held) break;
        expect(seconds).toBeLessThan(63); // the hurried walk down to the panel (V7), and 30 s there
        expect(here().distanceTo(at)).toBeLessThan(1e-3);
        expect(guard.mode).toBe('escorting');
        expect(guards.getEscortGuard()?.id).toBe(guard.id);
        expect(gap(guard, by)).toBeLessThan(1e-3);
        expect(facing()).toBeGreaterThan(0.999);
      }
      return at;
    };

    const HELD_AT = ['on the office desk', 'on the ticket crate', 'on the security desk', 'behind Frank', 'on the bar',
      'behind the counter', 'casino pocket, South'].map((name): [string, Place] => [name, PLACES[name]]);
    it.each(HELD_AT)('%s: held till the worker is done, then a cabinet, and there with the guard', (_, place) => {
      catchAt(place);
      expect(held).not.toBeNull();
      expect(escort).toBeNull();
      const at = sitOut();
      expect(at.y - FLOOR_Y[floorOf(place.spot)]).toBeCloseTo(place.feet, 1);
      expect(gap(at, place.spot)).toBeLessThan(0.1);
      // In the frame of the power's return: a cabinet that works, and the 30 s from here.
      expect(isPowerOut(state)).toBe(false);
      expect(toast.mock.calls).toEqual([[POWER_BACK_TOAST]]);
      expect(escort).not.toBeNull();
      expect(selectCabinetStatus(state).blockedSlots.has(escort!.slotId)).toBe(false);
      expect(escort!.walk.elapsedS).toBe(0);
      expect(clock).toBeGreaterThan(ESCORT_TIME_LIMIT_S);
      stand(2.5);
      expect(end).toBeNull();
      goAlong(place);
    }, LONG);

    it.each([['the floor', { from: { x: 0, z: -14 }, spot: { x: 0, z: -10 }, feet: 0, out: [] }], ['the office desk', PLACES['on the office desk']],
      ['a crate', PLACES['on the ticket crate']]] as [string, Place][])(
      'caught jumping on %s: he comes down on it or beside it, stays, and walks off', (_, place) => {
        const { spot, feet, from } = place;
        const floorY = FLOOR_Y[floorOf(spot)];
        put(spot, feet);
        act({ type: 'MARK_OUTFIT_WANTED', playerId: ME });
        Object.assign(arcade.guard, placeOf(from), { floor: floorOf(from), yaw: Math.atan2(spot.x - from.x, spot.z - from.z) });
        // The guard has him as he goes up, off to one side.
        for (let t = 0; t < 0.2; t += DT) frame({ ...spot, x: spot.x + 1 }, 'Space');
        expect(here().y - floorY).toBeGreaterThan(feet + 0.3);
        if (!held) arcade.guards['catchPlayer'](arcade.guard as never);
        expect(held).not.toBeNull();
        const at = sitOut();
        // Furniture holds him 5 cm up, as it does everybody.
        expect(Math.min(Math.abs(at.y - floorY), Math.abs(at.y - floorY - feet))).toBeLessThan(0.06);
        expect(escort).not.toBeNull();
        if (at.y - floorY > 0.1) goAlong(place);
        else {
          walkToCabinet();
          expect(end).toBe('arrived');
        }
      }, LONG);

    it('another guard, the alarm and a fresh report: no second catch or siren, and the alarm still takes it all', () => {
      const { guards, guard } = arcade;
      act({ type: 'TRESPASS_ALARM', playerId: ME });
      catchAt(PLACES['on the office desk']);
      expect(isAlarmActive(me())).toBe(true);
      const other = guards.getAgents()[1];
      const by = { x: guard.x, z: guard.z };
      let seconds = 0;
      while (held && seconds < 20) {
        // He keeps coming in, sent there, and looks at the player.
        if (seconds % 4 < DT) {
          Object.assign(other, OFFICE, { yaw: Math.atan2(here().x - OFFICE.x, here().z - OFFICE.z) });
          guards.alert(placeOfFeet(here()));
          guards.investigateAt({ x: 0, z: 0 }, 5);
          expect(guards.sendMonitorTo({ x: 0, z: 0 })).toBeNull();
          guards.clearPursuit();
        }
        act({ type: 'MARK_OUTFIT_WANTED', playerId: ME });
        frame();
        seconds += DT;
        expect(guards.isPursuing()).toBe(false);
        expect(guard.mode).toBe('escorting');
        expect(gap(guard, by)).toBeLessThan(1e-3);
      }
      expect(held).not.toBeNull();
      expect([catches.length, alarms]).toEqual([1, 0]);
      expect(isAlarmActive(me())).toBe(true);
      expect(me().cashCents).toBeGreaterThan(0);
      settle();
      expect(me().cashCents).toBe(0);
    }, LONG);

    it('with every cabinet broken when the power returns, the hold ends in one failed shakedown', () => {
      const { guards } = arcade;
      blocked = new Set(arcade.anchors.map((a) => a.slotId));
      catchAt(PLACES['behind the bar']);
      sitOut();
      expect(escort).toBeNull();
      expect(me().crime.shakedownActive).toBe(false);
      expect(guards.getEscortGuard()).toBeNull();
      expect(guards.catchesHeld()).toBe(true);
      const at = here();
      frame({ x: at.x, z: at.z + 1 });
      expect(gap(at, here())).toBeGreaterThan(0.05);
    }, LONG);
  });
});
