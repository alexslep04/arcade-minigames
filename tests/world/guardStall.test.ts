import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createInitialState } from '../../src/sim/engine';
import { DOOR_SPECS, areaAt } from '../../src/world/doorRegistry';
import type { DoorInteractableId } from '../../src/world/interactables';
import { BASEMENT_GUARD_ID, TAIL_GUARD_ID } from '../../src/world/securityGuards';
import { DT, guardArcade } from './guardArcade';

/**
 * V4F: a shut stall hides the player, whatever shows through the cracks beside its door. A guard
 * searches the room as for anyone he lost, and goes back to patrol. Out of the stall, or with its
 * door open, the player is seen as anywhere else.
 */

type Point = { x: number; z: number };

type Agent = Awaited<ReturnType<typeof guardArcade>>['guard'];

const STALLS = DOOR_SPECS.filter((door) => door.access === 'stall');
/** Longer than any search: the employees' restroom's, and then the employee room's. */
const PAST_ANY_SEARCH_S = 30;
const LONG = 120_000;
const state = createInitialState(() => 0.5);
const eyeAt = ({ x, z }: Point) => new THREE.Vector3(x, 1.65, z);
const yawTo = (from: Point, to: Point) => Math.atan2(to.x - from.x, to.z - from.z);

describe('a player in a stall (V4F)', () => {
  let arcade: Awaited<ReturnType<typeof guardArcade>>;
  let guard: Agent;
  beforeAll(async () => { arcade = await guardArcade({ x: 0, z: 0 }); }, LONG);

  /** A frame of guards, player and doors. A leaf may swing into a guard here, so his steps go unchecked. */
  const step = (eye: THREE.Vector3, wanted: boolean) => {
    const { guards, world } = arcade;
    guards.update(DT, eye, wanted);
    world.updateOuterDoorTraffic([], { x: 0, z: 0 }, [...guards.getAgents()], DT);
    world.update(DT, state);
  };
  /** Every stall shut and `count` guards on duty, nobody after anyone. */
  const begin = (count = 1, tail = false) => {
    const { guards, world, caught, shouts } = arcade;
    for (const { id } of STALLS) if (world.isDoorOpen(id)) world.toggleDoor(id);
    world.closeStaffDoors();
    for (let i = 0; i < 1 / DT; i++) {
      world.updateOuterDoorTraffic([], { x: 0, z: 0 }, [], DT);
      world.update(DT, state);
    }
    guards.reset(1, { tail });
    const all = guards.getAgents() as Agent[];
    // The basement's own (V7) comes last, after the tail.
    expect(all.pop()!.id).toBe(BASEMENT_GUARD_ID);
    all.splice(count, all.length - count - (tail ? 1 : 0));
    caught.mockClear();
    shouts.mockClear();
    guard = all[0];
  };
  /** The stall's door opened, and swung out of the way. */
  const open = (id: DoorInteractableId) => {
    arcade.world.toggleDoor(id);
    for (let i = 0; i < 1 / DT; i++) arcade.world.update(DT, state);
  };
  beforeEach(() => begin());

  /** The spot `along` metres out of the stall's door (inside it when negative), and `side` metres to one side. */
  const spotsOf = ({ id, doorway }: (typeof STALLS)[number]) => {
    const out = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }].find((dir) =>
      arcade.world.getPlayerStallState({ x: doorway.x - dir.x * 0.9, z: doorway.z - dir.z * 0.9 }).doorId === id)!;
    return (along: number, side: number): Point =>
      ({ x: doorway.x + out.x * along + out.z * side, z: doorway.z + out.z * along + out.x * side });
  };
  /** Where a guard sees a player through a crack: the player's spot and the guard's. */
  const cracksOf = (stall: (typeof STALLS)[number]) => {
    const spot = spotsOf(stall);
    const { interactables, nodes } = arcade;
    const insides = [-0.45, -0.7].flatMap((along) => [0.24, -0.24, 0.35, -0.35].map((side) => spot(along, side)));
    const froms = [0.43, 0.5, 0.63, 0.8, 1.1, 1.4].flatMap((along) => [0, 0.8, -0.8, 0.88, -0.88, 1.2, -1.2].map((side) => spot(along, side)))
      .filter((from) => nodes.some((n) => interactables.canWalk(from, n)));
    return insides.flatMap((inside) => froms.map((from): [Point, Point] => [inside, from]))
      .filter(([inside, from]) => interactables.hasLineOfSight(eyeAt(from), eyeAt(inside)));
  };
  /** Before the stall's door, clear of its swing, where he sees in once it is open. */
  const watchFrom = (stall: (typeof STALLS)[number]): Point => {
    const spot = spotsOf(stall);
    return [0, 0.3, -0.3, 0.6, -0.6].map((side) => spot(1.6, side))
      .find((from) => arcade.nodes.some((n) => arcade.interactables.canWalk(from, n)))!;
  };
  const place = (from: Point, facing: Point) => Object.assign(guard, { x: from.x, z: from.z, yaw: yawTo(from, facing) });
  const run = (seconds: number, eye: THREE.Vector3, wanted = true) => {
    for (let i = 0; i < seconds / DT; i++) step(eye, wanted);
  };

  it.each([
    ['who looks in through the crack', () => {}],
    ['sent by an alarm', (at: Point) => { arcade.guards.raiseAlarm(at); }],
    ['sent by a report', (at: Point) => { arcade.guards.investigateAt(at, 1); }],
  ] as const)('with the door shut, a guard %s never starts after him, and patrols again', (_, send) => {
    const bad: string[] = [];
    for (const stall of STALLS) {
      const cracks = cracksOf(stall);
      expect(cracks.length, stall.id).toBeGreaterThan(0);
      const [inside, from] = cracks[0];
      begin();
      place(from, inside);
      send(inside);
      run(PAST_ANY_SEARCH_S, eyeAt(inside));
      const { shouts, caught } = arcade;
      if (shouts.mock.calls.length || caught.mock.calls.length || guard.mode !== 'patrolling') {
        bad.push(`${stall.id}: ${shouts.mock.calls.length} shouts, ${caught.mock.calls.length} catches, ${guard.mode}`);
      }
    }
    expect(bad).toEqual([]);
  }, LONG);

  it('a guard who saw him go in searches the restroom once, and patrols again', () => {
    const bad: string[] = [];
    for (const stall of STALLS) {
      const { world, shouts, caught } = arcade;
      const [inside, from] = cracksOf(stall)[0];
      begin();
      open(stall.id);
      // He sees him on his way in, and stands held up while the door swings to.
      place(from, inside);
      world.toggleDoor(stall.id);
      const area = areaAt(inside)!.id;
      let searched = 0;
      for (let i = 0; i < PAST_ANY_SEARCH_S / DT; i++) {
        const shut = world.isInShutStall(inside);
        if (!shut) Object.assign(guard, { ...from, yaw: yawTo(from, inside), stand: null });
        // Before it is shut he only looks: nobody is caught in this test.
        if (!shut) arcade.guards.holdCatches(); else arcade.guards.releaseCatches();
        step(eyeAt(inside), true);
        if (shut && guard.mode === 'investigating' && areaAt(guard)?.id === area) searched += DT;
      }
      if (shouts.mock.calls.length !== 1 || caught.mock.calls.length || guard.mode !== 'patrolling' || searched < 5) {
        bad.push(`${stall.id}: ${shouts.mock.calls.length} shouts, ${caught.mock.calls.length} catches, ${guard.mode}, ${searched} s`);
      }
    }
    expect(bad).toEqual([]);
  }, LONG);

  it('three guards and the tail at one shut stall all give up', () => {
    const [inside, from] = cracksOf(STALLS[0])[0];
    begin(3, true);
    const { guards, shouts, caught } = arcade;
    const there = guards.getAgents();
    expect(there.map((g) => g.id)).toEqual(['guard_0', 'guard_1', 'guard_2', TAIL_GUARD_ID]);
    for (const g of there) Object.assign(g, { ...from, yaw: yawTo(from, inside) });
    guards.raiseAlarm(inside);
    run(PAST_ANY_SEARCH_S, eyeAt(inside));
    expect(there.map((g) => g.mode)).toEqual(['patrolling', 'patrolling', 'patrolling', 'tailing']);
    expect(shouts).not.toHaveBeenCalled();
    expect(caught).not.toHaveBeenCalled();
  }, LONG);

  it('the door opens in a guard\'s view: he is after him at once, and has him', () => {
    const bad: string[] = [];
    for (const stall of STALLS) {
      const { guards, world, shouts, caught } = arcade;
      const spot = spotsOf(stall);
      const inside = spot(-0.45, 0);
      const from = watchFrom(stall);
      begin();
      place(from, inside);
      guards.investigateAt(inside, 1);
      // He stands before the door, looking at it.
      for (let i = 0; i < 1 / DT; i++) {
        place(from, inside);
        step(eyeAt(inside), true);
      }
      expect(shouts, stall.id).not.toHaveBeenCalled();
      world.toggleDoor(stall.id);
      let seen = Infinity;
      let got = Infinity;
      for (let t = 0; t < 4 && got === Infinity; t += DT) {
        if (seen === Infinity) place(from, inside);
        const sight = !world.isInShutStall(inside) && arcade.interactables.hasLineOfSight(eyeAt(from), eyeAt(inside));
        step(eyeAt(inside), true);
        if (sight && seen === Infinity) {
          seen = t;
          // The very frame he can see him.
          if (shouts.mock.calls.length !== 1) bad.push(`${stall.id}: not after him`);
        }
        if (caught.mock.calls.length) got = t;
      }
      if (got === Infinity) bad.push(`${stall.id}: seen ${seen}, not caught`);
    }
    expect(bad).toEqual([]);
  }, LONG);

  it('with the door open he is caught in there as before', () => {
    const slow: string[] = [];
    for (const stall of STALLS) {
      const { shouts, caught } = arcade;
      const spot = spotsOf(stall);
      begin();
      open(stall.id);
      place(watchFrom(stall), spot(-0.45, 0));
      let t = 0;
      for (; t < 3 && !caught.mock.calls.length; t += DT) step(eyeAt(spot(-0.45, 0)), true);
      if (t >= 3 || shouts.mock.calls.length !== 1) slow.push(`${stall.id}: ${t} s, ${shouts.mock.calls.length} shouts`);
    }
    expect(slow).toEqual([]);
  }, LONG);

  // Longer, and the guard may have his back turned, searching: slipping past him then is fair play.
  it.each([0, 0.5, 1])('in for %s s and out again, he does not shake off a guard who had him in view', (inFor) => {
    const escaped: string[] = [];
    for (const stall of STALLS) {
      const { guards, world, caught, shouts } = arcade;
      const spot = spotsOf(stall);
      const inside = spot(-0.45, 0);
      const from = watchFrom(stall);
      begin();
      open(stall.id);
      world.toggleDoor(stall.id);
      let t = 0;
      for (; !world.isInShutStall(inside); t += DT) {
        place(from, inside);
        guards.holdCatches(); // he gets the door shut just in time
        step(eyeAt(inside), true);
      }
      expect(shouts, stall.id).toHaveBeenCalledTimes(1);
      guards.releaseCatches();
      run(inFor, eyeAt(inside));
      world.toggleDoor(stall.id);
      run(0.3, eyeAt(inside));
      // Out he comes and off to the restroom's door.
      const way = [spot(1, 0), DOOR_SPECS.find((d) => d.area === areaAt(inside)!.id)!.doorway];
      const at = { ...inside };
      for (t = 0; t < 12 && !caught.mock.calls.length; t += DT) {
        const to = way[0];
        if (to) {
          const left = Math.hypot(to.x - at.x, to.z - at.z);
          const share = Math.min(1, 4.8 * DT / left);
          at.x += (to.x - at.x) * share;
          at.z += (to.z - at.z) * share;
          if (share === 1) way.shift();
        }
        step(eyeAt(at), true);
      }
      if (!caught.mock.calls.length) escaped.push(`${stall.id}: ${guard.mode}`);
    }
    expect(escaped).toEqual([]);
  }, LONG);

  it('a change of outfit in there ends the hunt at once, and he walks out unnoticed', () => {
    const { guards, world, shouts, caught } = arcade;
    const stall = STALLS[2];
    const spot = spotsOf(stall);
    const [inside, from] = cracksOf(stall)[0];
    place(from, inside);
    // A guard at the crack still witnesses a change, as before.
    expect(guards.hasLineOfSight(eyeAt(inside))).toBe(true);
    guards.raiseAlarm(inside);
    run(3, eyeAt(inside));
    expect(guard.mode).toBe('investigating');
    run(DT, eyeAt(inside), false);
    expect(guard.mode).toBe('patrolling');
    place(watchFrom(stall), inside);
    world.toggleDoor(stall.id);
    run(2, eyeAt(inside), false);
    run(2, eyeAt(spot(0.6, 0)), false);
    expect(guard.mode).toBe('patrolling');
    expect(shouts).not.toHaveBeenCalled();
    expect(caught).not.toHaveBeenCalled();
  }, LONG);
});
