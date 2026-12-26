import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createInitialState, dispatch } from '../../src/sim/engine';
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
import { lockedRoomAt } from '../../src/world/lockedRooms';
import type { PhysicsWorld } from '../../src/world/physics';
import { ArcadeWorld } from '../../src/world/scene';
import { FORFEIT_HOLD_SECONDS } from '../../src/world/securityGuards';
import { SECURITY_DOOR_INSIDE } from '../../src/world/securityRoom';
import { OFFICE_DESK, STOCKROOM_DISGUISE_CRATE, STOCKROOM_TICKET_CRATE } from '../../src/world/staffWingLayout';
import { realPhysics } from './buildArcade';
import { DT, guardArcade, parkOthers } from './guardArcade';

type Point = { x: number; z: number };
type SlotId = `cabinet_${number}`;
type End = 'fled' | 'timeout' | 'arrived';

const ME = 'local';
const EYE_M = 1.65;
/** Near enough a cabinet's standing spot to press E on it. */
const AT_CABINET_M = 1;
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

const OFFICE = { x: -22.9, z: -27.5 };
const STOCKROOM = { x: -19.5, z: -27.5 };
const LOUNGE = { x: -23, z: 6 };
const BAR = { x: -23, z: 12 };

interface Place {
  /** Where the guard first sees him from. */
  from: Point;
  spot: Point;
  /** What he stands on. */
  feet: number;
  /** His way out to open floor. */
  out: Point[];
}
const PLACES: Record<string, Place> = {
  'on the office desk': { from: OFFICE, spot: OFFICE_DESK, feet: OFFICE_DESK.h, out: [{ x: -24, z: -27 }] },
  'on the ticket crate': { from: STOCKROOM, spot: STOCKROOM_TICKET_CRATE, feet: 0.6, out: [STOCKROOM] },
  'on the disguise crate': { from: STOCKROOM, spot: STOCKROOM_DISGUISE_CRATE, feet: 0.6, out: [STOCKROOM] },
  'on the security desk': { from: SECURITY_DOOR_INSIDE, spot: { x: 16.1, z: -20 }, feet: 0.76, out: [{ x: 16.1, z: -19.2 }, { x: 14.8, z: -19.2 }] },
  "in the security room's north-east corner": { from: SECURITY_DOOR_INSIDE, spot: { x: 16.1, z: -22.2 }, feet: 0, out: [{ x: 15, z: -21.6 }] },
  'behind Frank': { from: { x: 26, z: 11.5 }, spot: { x: 25.9, z: 16.3 }, feet: 0, out: [{ x: 25.4, z: 15.2 }, { x: 25, z: 14.2 }, { x: 25, z: 12 }] },
  'behind the bar': { from: BAR, spot: { x: -30.4, z: 12.2 }, feet: 0, out: [{ x: -30.4, z: 14.6 }, { x: -26.5, z: 14.6 }] },
  'on the bar': { from: BAR, spot: { x: -29.2, z: 14.6 }, feet: 1.1, out: [{ x: -26.5, z: 14.6 }] },
  'behind the lounge seats': { from: LOUNGE, spot: { x: -30.4, z: 5.6 }, feet: 0, out: [{ x: -25, z: 6.6 }] },
  'on a lounge seat': { from: LOUNGE, spot: { x: -28, z: 5.6 }, feet: 0.52, out: [{ x: -25, z: 6.6 }] },
  'behind the counter': { from: { x: -11, z: -19.5 }, spot: { x: -8.8, z: -13.7 }, feet: 0, out: [{ x: -8.8, z: -17 }] },
  'casino pocket, North': { from: { x: 20.95, z: -12.5 }, spot: { x: 23, z: -16.4 }, feet: 0, out: [{ x: 21, z: -16.4 }, { x: 20.95, z: -13.5 }] },
  'casino pocket, middle': { from: { x: 20.95, z: 0 }, spot: { x: 23, z: -4.2 }, feet: 0, out: [{ x: 21, z: -4.5 }, { x: 20.95, z: -1.5 }] },
  // Where the guard himself ends up out of reach of every node.
  'casino pocket, South': { from: { x: 20.6, z: 11.5 }, spot: { x: 22.7, z: 15.8 }, feet: 0, out: [{ x: 21.2, z: 15.8 }, { x: 20.9, z: 13 }] },
};

/** From the catch to the cabinet, with the real guards, doors, colliders, player movement and sim, as main.ts runs them. */
describe('a shakedown after a catch where no guard can walk (V4E)', () => {
  let arcade: Awaited<ReturnType<typeof guardArcade>>;
  let physics: PhysicsWorld;
  const keys = new Set<string>();
  let player: { yaw: number; grounded: boolean; verticalVelocity: number; stamina: { value: number };
    camera: THREE.Camera; updateMovement(dt: number): void };

  let state: GameState;
  let escort: { slotId: SlotId; target: Point; walk: EscortWalk } | null;
  let end: End | null;
  let catches: number[];
  let alarms: number;
  let clock: number;
  let blocked: ReadonlySet<SlotId>;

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
  afterAll(() => physics.dispose());

  const act = (action: Action) => { state = dispatch(state, action, () => 0.5); };
  const me = () => state.players[ME];
  const here = () => physics.getPlayerPosition();
  const eye = () => { const { x, y, z } = here(); return new THREE.Vector3(x, y + EYE_M, z); };
  const clear = () => arcade.interactables.canWalk(arcade.guard, here());
  const wanted = () => me().wardrobe.wantedOutfitsThisShift.includes(me().wardrobe.equipped);

  beforeEach(() => {
    const { guards, guard, world } = arcade;
    guards.reset(1);
    parkOthers(guards);
    Object.assign(guard, guards.getAgents()[0]);
    (guards.getAgents() as unknown[])[0] = guard;
    world.closeStaffDoors();
    state = createInitialState(() => 0.5);
    act({ type: 'START_SHIFT', playerId: ME });
    [escort, end, catches, alarms, clock, blocked] = [null, null, [], 0, 0, new Set()];
    arcade.caught.mockReset();
    arcade.caught.mockImplementation(caught);
  });

  const settle = () => {
    act({ type: 'SECURITY_SHAKEDOWN_RESOLVE', playerId: ME, slotIndex: -1, baseTickets: 0, forfeited: true });
    arcade.guards.holdCatches();
  };

  /** main.ts's startShakedown. */
  function caught(guardId: string): void {
    const { guards, guard, anchors } = arcade;
    catches.push(clock);
    act({ type: 'SECURITY_SHAKEDOWN_BEGIN', playerId: ME });
    expect(me().crime.shakedownActive).toBe(true);
    const slotId = escortCabinetFor((a, b) => guards.pathDistance(a, b), here(), guards.escortStart(guardId), anchors, blocked);
    const anchor = anchors.find((a) => a.slotId === slotId);
    if (!slotId || !anchor) {
      settle();
      guards.clearPursuit();
      return;
    }
    guards.beginEscort(guardId);
    escort = { slotId, target: anchor.position, walk: startEscortWalk(gap(guard, here()), clear()) };
  }

  /** One frame. The player walks to `to`, or stands. */
  const frame = (to: Point | null = null, ...held: string[]) => {
    const { guards, guard, step, world, interactables } = arcade;
    clock += DT;
    keys.clear();
    if (to) {
      const p = here();
      player.yaw = Math.atan2(p.x - to.x, p.z - to.z);
      for (const key of ['KeyW', ...held]) keys.add(key);
      // He opens what is shut in his way.
      const ahead = gap(p, to) < 1.2 ? to : { x: p.x + (to.x - p.x) * 1.2 / gap(p, to), z: p.z + (to.z - p.z) * 1.2 / gap(p, to) };
      for (const id of interactables.blockingDoors(p, ahead)) if (!world.isDoorOpen(id)) world.toggleDoor(id);
    }
    player.stamina.value = 1;
    player.updateMovement(DT);
    step(eye(), wanted());
    const room = lockedRoomAt(here());
    if (!guards.catchesHeld() && lockedRoomTrespass({
      room, hasPass: room !== null && hasJobPass(state, ME, room), alarmActive: isAlarmActive(me()),
      escorted: escort !== null, securitySees: () => guards.hasLineOfSight(eye()),
    })) {
      alarms++;
      act({ type: 'TRESPASS_ALARM', playerId: ME });
      guards.raiseAlarm(here());
    }
    if (!escort) return;
    const status = stepEscortWalk(escort.walk, DT, gap(guard, here()), clear());
    if (status === 'walking') {
      if (gap(here(), escort.target) < AT_CABINET_M) end = 'arrived';
      return;
    }
    end = status;
    escort = null;
    settle();
    guards.endEscort();
    guards.clearPursuit();
  };

  const put = ({ x, z }: Point, feet = 0) => {
    physics.setPlayerPosition(x, feet, z);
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
    Object.assign(arcade.guard, { ...from, yaw: Math.atan2(spot.x - from.x, spot.z - from.z) });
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

  /** By the nav nodes, through any door a player on his way out may open. */
  const walkToCabinet = () => {
    const { nodes, interactables } = arcade;
    const target = escort!.target;
    const canGo = (a: Point, b: Point) => interactables.canWalk(a, b, (id) => !id.startsWith('stall'));
    const start = [...nodes].sort((a, b) => gap(a, here()) - gap(b, here())).find((n) => canGo(here(), n));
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
    for (const p of place.out) expect(walkTo(p), `off to ${JSON.stringify(p)}, at ${JSON.stringify(here())}`).toBe(true);
    walkToCabinet();
    expect({ end, at: here(), took: escort?.walk.elapsedS }).toMatchObject({ end: 'arrived' });
    // The guard came along.
    expect(escort!.walk.met).toBe(true);
    expect(gap(guard, here())).toBeLessThan(ESCORT_FLEE_DISTANCE_M);
    expect(catches).toHaveLength(1);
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
    const nearest = Math.min(...anchors.map((a) => guards.pathDistance(here(), a.position)));
    expect(guards.pathDistance(here(), escort!.target)).toBe(nearest);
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
});
