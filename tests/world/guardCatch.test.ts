import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../../src/sim/engine';
import type { AssetRegistry } from '../../src/world/assets';
import { DOOR_SPECS } from '../../src/world/doorRegistry';
import { InteractableManager } from '../../src/world/interactables';
import { SECURITY_DOOR_INSIDE } from '../../src/world/securityRoom';
import {
  GUARD_CORNER_RANGE_M,
  GUARD_CORNER_SECONDS,
  GUARD_SIGHT_RANGE_M,
  GUARD_STANDOFF_RANGE_M,
  GUARD_STANDOFF_SECONDS,
  SecurityGuardManager,
} from '../../src/world/securityGuards';
import type { XZ } from '../../src/world/crowd';
import { FLOOR_Y, floorOf, placeOf } from '../../src/world/floors';
import { OFFICE_DESK } from '../../src/world/staffWingLayout';
import { STOCKROOM_TICKET_CRATE, STORAGE_NODES } from '../../src/world/storageLayout';
import { DT, guardArcade, HIDDEN, leaveOne } from './guardArcade';

type Point = XZ;

const EYE_M = 1.65;
const state = createInitialState(() => 0.5);
const at = (p: Point, feet = 0) => new THREE.Vector3(p.x, FLOOR_Y[floorOf(p)] + feet + EYE_M, p.z);
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

describe('furniture is no safe place from guards (V4E)', () => {
  let arcade: Awaited<ReturnType<typeof guardArcade>>;
  beforeAll(async () => {
    arcade = await guardArcade({ x: 0, z: 0 });
  });
  beforeEach(() => {
    const { guards, guard, world, caught } = arcade;
    guards.reset(1);
    leaveOne(guards);
    // The arcade's steps drive `guard`: he stays the manager's own.
    Object.assign(guard, guards.getAgents()[0]);
    (guards.getAgents() as unknown[])[0] = guard;
    world.closeStaffDoors();
    caught.mockClear();
  });

  /** Seconds until the guard, starting at `from` and facing the player, catches him; Infinity after `limit`. */
  const chase = (from: Point, playerAt: (t: number) => THREE.Vector3, limit: number): number => {
    const { guard, step, caught } = arcade;
    const first = playerAt(0);
    Object.assign(guard, placeOf(from), { floor: floorOf(from), yaw: Math.atan2(first.x - from.x, first.z - from.z) });
    for (let t = 0; t < limit; t += DT) {
      step(playerAt(t), true);
      if (caught.mock.calls.length) return t;
    }
    return Infinity;
  };

  it('a player standing on the office desk, a crate in the prize cage or the security desk is caught', () => {
    const office = { x: -22.9, z: -28.5 };
    const cases: [string, Point, Point, number][] = [];
    for (const dx of [-0.75, -0.4, 0, 0.4, 0.75]) {
      for (const dz of [-0.3, 0, 0.3]) {
        cases.push(['office desk', office, { x: OFFICE_DESK.x + dx, z: OFFICE_DESK.z + dz }, OFFICE_DESK.h]);
      }
    }
    for (const dx of [-0.3, 0, 0.3]) {
      const { x, z, h } = STOCKROOM_TICKET_CRATE;
      cases.push(['ticket crate', STORAGE_NODES.cage, { x: x + dx, z, floor: -1 }, h]);
    }
    for (const x of [15.8, 16.1, 16.4]) {
      for (const z of [-21, -20.5, -20, -19.5, -19]) cases.push(['security desk', SECURITY_DOOR_INSIDE, { x, z }, 0.76]);
    }
    const bad: string[] = [];
    for (const [name, from, spot, feet] of cases) {
      arcade.guards.clearPursuit();
      arcade.caught.mockClear();
      expect(arcade.interactables.canWalk(from, spot), `${name} is solid`).toBe(false);
      const seconds = chase(from, () => at(spot, feet), 6);
      if (seconds > 4) bad.push(`${name} ${spot.x.toFixed(2)}, ${spot.z.toFixed(2)}: ${seconds} s, guard ${gap(arcade.guard, spot).toFixed(2)} m off`);
    }
    expect(bad).toEqual([]);
  });

  it('a player on the Break Room couch, its arms or its back is caught (V5C)', () => {
    const bad: string[] = [];
    for (const from of [{ x: -12.65, z: -24.6 }, { x: -14.6, z: -25.9 }]) {
      for (const [x, feet] of [[-11.37, 0.6], [-11, 0.45], [-10.59, 0.45], [-10.2, 0.45], [-9.98, 0.6], [-11.4, 0.85], [-10.59, 0.85], [-9.98, 0.85]]) {
        const spot = { x, z: feet > 0.8 ? -23.85 : -24.1 };
        arcade.guards.clearPursuit();
        arcade.caught.mockClear();
        const seconds = chase(from, () => at(spot, feet), 6);
        if (seconds > 4) bad.push(`${x}, ${feet} up: ${seconds} s, guard ${gap(arcade.guard, spot).toFixed(2)} m off`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("a player in the security room's north-east corner, behind the desk, is caught", () => {
    const bad: string[] = [];
    for (let x = 15.8; x <= 16.31; x += 0.25) {
      for (let z = -22.6; z <= -21.59; z += 0.25) {
        arcade.guards.clearPursuit();
        arcade.caught.mockClear();
        const seconds = chase(SECURITY_DOOR_INSIDE, () => at({ x, z }), 6);
        if (seconds > 4) bad.push(`${x.toFixed(2)}, ${z.toFixed(2)}: ${seconds} s, guard ${gap(arcade.guard, { x, z }).toFixed(2)} m off`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('as near as he can get he may see no node, and still he stays there and catches', () => {
    // Pockets among the casino's tables.
    for (const spot of [{ x: 23, z: -9.4, floor: 1 as const }, { x: 17.6, z: -5.2, floor: 1 as const }]) {
      arcade.guards.clearPursuit();
      arcade.caught.mockClear();
      const from = { x: 20.95, z: spot.z < -9 ? -12.5 : 0, floor: 1 as const };
      expect(chase(from, () => at(spot), 8), `${spot.x}, ${spot.z}`).toBeLessThan(5);
    }
  });

  it('a player he sees where no guard can get to is caught all the same', () => {
    const lounge = { x: -23, z: 6 };
    const bar = { x: -23, z: 12 };
    const places: [string, Point, Point, number][] = [
      ['behind Frank', { x: 26, z: 11.5, floor: 1 as const }, { x: 25.9, z: 16.3, floor: 1 as const }, 0],
      ['behind the Token Tap bar', bar, { x: -30.4, z: 12.2 }, 0],
      ['on the Token Tap bar', bar, { x: -29.2, z: 14.6 }, 1.1],
      ['on a lounge seat', lounge, { x: -28, z: 5.6 }, 0.52],
      ['behind the lounge seats', lounge, { x: -30.4, z: 5.6 }, 0],
      ['behind the counter', { x: -11, z: -19.5 }, { x: -8.8, z: -13.7 }, 0],
      ['casino pocket, North', { x: 20.95, z: -12.5, floor: 1 as const }, { x: 23, z: -16.4, floor: 1 as const }, 0],
      ['casino pocket, middle', { x: 20.95, z: 0, floor: 1 as const }, { x: 23, z: -4.2, floor: 1 as const }, 0],
    ];
    const bad: string[] = [];
    for (const [name, from, spot, feet] of places) {
      arcade.guards.clearPursuit();
      arcade.caught.mockClear();
      const seconds = chase(from, () => at(spot, feet), 10);
      if (seconds > 8) bad.push(`${name}: ${seconds} s, ${arcade.guard.mode} ${gap(arcade.guard, spot).toFixed(2)} m off`);
    }
    expect(bad).toEqual([]);
  });

  it('in the dark, a player seen from within 6 m is caught wherever they stand', () => {
    const places: [string, Point, Point, number][] = [
      ['behind Frank', { x: 26, z: 11.5, floor: 1 as const }, { x: 25.9, z: 16.3, floor: 1 as const }, 0],
      ['behind the Token Tap bar', { x: -26, z: 12 }, { x: -30.4, z: 12.2 }, 0],
      ['on the Token Tap bar', { x: -25, z: 12 }, { x: -29.2, z: 14.6 }, 1.1],
      ['on a lounge seat', { x: -23, z: 6 }, { x: -28, z: 5.6 }, 0.52],
      ['behind the lounge seats', { x: -25, z: 6 }, { x: -30.4, z: 5.6 }, 0],
      ['casino pocket, North', { x: 20.95, z: -12.5, floor: 1 as const }, { x: 23, z: -16.4, floor: 1 as const }, 0],
      ['casino pocket, middle', { x: 20.95, z: 0, floor: 1 as const }, { x: 23, z: -4.2, floor: 1 as const }, 0],
      ['on the office desk', { x: -22.9, z: -28.5 }, { x: OFFICE_DESK.x, z: OFFICE_DESK.z }, OFFICE_DESK.h],
      // No node within 6 m sees these: he has to go in from one farther off.
      ['behind the counter', { x: -8, z: -19.5 }, { x: -7.9, z: -14.3 }, 0],
      ['behind the counter, West end', { x: -10.5, z: -19.4 }, { x: -9.3, z: -13.6 }, 0],
      ['beside a West cabinet', { x: -17.5, z: -4.5 }, { x: -22.6, z: -4.5 }, 0],
    ];
    const { guards, guard, caught, interactables } = arcade;
    const bad: string[] = [];
    guards.setSightRange(6);
    try {
      for (const [name, from, spot, feet] of places) {
        guards.clearPursuit();
        caught.mockClear();
        expect(at(from).distanceTo(at(spot, feet)), name).toBeLessThanOrEqual(6);
        expect(interactables.hasLineOfSight(at(from), at(spot, feet)), name).toBe(true);
        const seconds = chase(from, () => at(spot, feet), 14);
        if (seconds > 12) bad.push(`${name}: ${seconds} s, ${guard.mode} ${gap(guard, spot).toFixed(2)} m off`);
        else if (gap(guard, spot) > 6) bad.push(`${name}: caught from ${gap(guard, spot).toFixed(2)} m`);
      }
    } finally {
      guards.setSightRange(GUARD_SIGHT_RANGE_M);
    }
    expect(bad).toEqual([]);
  });

  it('finds the way round to a player behind Frank', () => {
    const spot = { x: 25.9, z: 16.5, floor: 1 as const };
    expect(chase({ x: 26, z: 11.5, floor: 1 as const }, () => at(spot), 6)).toBeLessThan(4);
    expect(gap(arcade.guard, spot)).toBeLessThanOrEqual(1.3);
  });

  it('losing sight of a player on the way to them, he still goes all the way to where they were', () => {
    const places: [Point, Point][] = [
      [{ x: -11, z: 18 }, { x: -13.92, z: 16.61 }], // beside a pillar
      [{ x: -1, z: 18 }, { x: 11.92, z: 14.56 }],
      [{ x: 9.5, z: 0 }, { x: 11.98, z: -12.42 }], // not by a clear line from the West restroom, 44 m off
      [{ x: 26, z: 11.5, floor: 1 as const }, { x: 17.58, z: 13.88, floor: 1 as const }], // behind a casino cabinet
      [{ x: 20.95, z: 0, floor: 1 as const }, { x: 17.58, z: -3.51, floor: 1 as const }],
      [{ x: -23, z: 12 }, { x: -28.45, z: 22.6 }], // against the South wall
    ];
    const bad: string[] = [];
    for (const [from, spot] of places) {
      arcade.guards.clearPursuit();
      arcade.caught.mockClear();
      const seconds = chase(from, () => at(spot), 10);
      if (seconds > 8) bad.push(`${spot.x}, ${spot.z}: ${arcade.guard.mode} ${gap(arcade.guard, spot).toFixed(2)} m off`);
    }
    expect(bad).toEqual([]);
  });

  it('in a shut stall nobody is caught through the crack beside its door; with the door open they are', () => {
    const { guard, guards, world, caught, interactables } = arcade;
    const bad: string[] = [];
    const safeOpen: string[] = [];
    const stalls = DOOR_SPECS.filter((door) => door.access === 'stall');
    expect(stalls).toHaveLength(14);
    for (const { id, doorway } of stalls) {
      // Out through the door, away from the toilet; the stall's own inside tells which way.
      const out = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }].find((dir) =>
        world.getPlayerStallState({ x: doorway.x - dir.x * 0.9, z: doorway.z - dir.z * 0.9 }).doorId === id)!;
      const spot = (along: number, side: number) =>
        ({ x: doorway.x + out.x * along + out.z * side, z: doorway.z + out.z * along + out.x * side });
      const run = (inside: Point, from: Point) => {
        guards.clearPursuit();
        caught.mockClear();
        Object.assign(guard, { ...from, yaw: Math.atan2(inside.x - from.x, inside.z - from.z), mode: 'pursuing',
          stand: { ...from, near: 10, far: 10 }, lastKnownPlayerPos: { ...inside }, path: [], pathGoal: { ...inside }, retry: 9, doorWait: 0 }); // no new plan: he stands
        for (let i = 0; i < 4 && !caught.mock.calls.length; i++) guards.update(DT, at(inside), true);
        return caught.mock.calls.length > 0;
      };
      // Two lines through the cracks, on either side, and two spots right in front.
      const places = [-1, 1].flatMap((k): [Point, Point][] => [
        [spot(-0.45, 0.24 * k), spot(0.9, 1.2 * k)],
        [spot(-0.45, 0.35 * k), spot(0.5, 0.8 * k)],
        [spot(-0.45, 0.24 * k), spot(0.8, 0)],
      ]).filter(([, from]) => interactables.canWalk(from, { x: from.x + 0.001, z: from.z }));
      world.closeStaffDoors();
      expect(world.getPlayerStallState(spot(-0.45, 0)), id).toMatchObject({ insideStall: true, doorClosed: true });
      const cracks = places.filter(([inside, from]) =>
        interactables.hasLineOfSight(new THREE.Vector3(from.x, EYE_M, from.z), at(inside)));
      expect(cracks.length, id).toBeGreaterThan(0);
      for (const [inside, from] of places) {
        if (run(inside, from)) bad.push(`${id}: ${JSON.stringify(inside)} from ${JSON.stringify(from)}`);
      }
      world.toggleDoor(id);
      for (let i = 0; i < 2 / DT; i++) world.update(DT, state);
      if (!run(spot(-0.45, 0), spot(1, 0))) safeOpen.push(id);
      world.toggleDoor(id);
      for (let i = 0; i < 2 / DT; i++) world.update(DT, state);
    }
    expect(safeOpen).toEqual([]);
    expect(bad).toEqual([]);
  });

  it.each([['on patrol', false], ['called to an alarm', true]])('a guard where no node is in reach finds the way out, %s', (_, alarm) => {
    const { guard, guards, interactables, nodes, step } = arcade;
    const stuck: string[] = [];
    for (const [x, z] of [[22.7, 16.3], [22.1, -7.95], [7.2, 4.95], [4.5, -6], [3.4, 15.15], [4.58, -5.9],
      [-17.05, 20.6], [17.75, -5.3], [-30.6, -5.4], [28.5, 15.3], [28.2, 15.6]]) {
      guards.clearPursuit();
      Object.assign(guard, { x, z, floor: x >= 17 ? 1 : 0 });
      // The South stair door is in sight of one aisle and two table gaps see the casino stairs. The West vending machines moved.
      expect(nodes.some((node) => interactables.canWalk(guard, node)), `${x}, ${z}`).toBe((x === 3.4 && z === 15.15) || x === 22.7 || x === 22.1 || x === -30.6);
      if (alarm) guards.raiseAlarm({ x: -1, z: 0 });
      let out = false;
      for (let i = 0; i < 12 / DT && !out; i++) {
        step(HIDDEN, true);
        out = gap(guard, { x, z }) > 1.5 && nodes.some((node) => gap(node, guard) < 0.5);
      }
      if (!out) stuck.push(`${x}, ${z}: ${gap(guard, { x, z }).toFixed(2)} m off`);
    }
    expect(stuck).toEqual([]);
  });

  it('after closing in on a player he goes back the way he came', () => {
    const { guard, guards, nodes, interactables, step } = arcade;
    // The south stair now reaches the old pocket. This one by the northern tables still has no view of a node.
    expect(chase({ x: 20.95, z: -12.5, floor: 1 }, () => at({ x: 23, z: -9.4, floor: 1 }), 8)).toBeLessThan(5);
    expect(nodes.some((node) => interactables.canWalk(guard, node))).toBe(false);
    const came = guard.wayBack.map(({ x, z }) => ({ x, z }));
    guards.clearPursuit();
    step(HIDDEN, true);
    const back = guard.path.map(({ x, z }) => ({ x, z }));
    expect(back.length).toBeGreaterThan(1);
    expect(back).toEqual(came.slice(0, back.length).reverse());
  });

  it('nobody is caught through a shut stall or room door, on the toilet, jumping or standing by it', () => {
    const { guard, guards, world, caught } = arcade;
    // West stall 2: the toilet, its door from inside, and the middle; the guard out in front.
    const outside = { x: -35.2, z: -11 };
    const spots: [string, Point, number, Point][] = [
      ['on the toilet', { x: -37.6, z: -11 }, 0.9, outside],
      ['on the toilet, jumping', { x: -37.6, z: -11 }, 1.9, outside],
      ['by the stall door', { x: -36.3, z: -11 }, 0, outside],
      ['by the stall door, jumping', { x: -36.3, z: -11 }, 1, outside],
      ['behind the office door', { x: -22.9, z: -27.1 }, 0, { x: -22.9, z: -26.1 }],
      ['behind the North wall', { x: -21.5, z: -23.6 }, 0, { x: -21.5, z: -22.6 }],
    ];
    for (const [name, spot, feet, stand] of spots) {
      guards.clearPursuit();
      // Held in place, on the hunt and as sure as he gets: only the door or the wall is left.
      const hold = () => Object.assign(guard, { ...stand, mode: 'pursuing', stand: { x: stand.x, z: stand.z, near: 10, far: 10 }, yaw: Math.atan2(spot.x - stand.x, spot.z - stand.z),
        lastKnownPlayerPos: { ...spot }, path: [], pathGoal: null, doorWait: 0 });
      for (let i = 0; i < 2 / DT; i++) {
        hold();
        guards.update(DT, at(spot, feet), true);
        expect(caught, name).not.toHaveBeenCalled();
      }
      // His head shows over the door: only the rest of him is hidden. (A guard who can't have him turns away.)
      hold();
      if (name.endsWith('jumping')) expect(guards.hasLineOfSight(at(spot, feet)), name).toBe(true);
      world.closeStaffDoors();
    }
    expect(world.isDoorOpen('stall_door_2')).toBe(false);
  });
});

describe('the corner rule (V4E)', () => {
  const assets = { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry;

  /** One guard at the origin before a wall-to-wall counter 2 m deep: he can see over it, never cross it. */
  async function counter(depth = 2) {
    const world = new InteractableManager();
    const box = new THREE.Mesh(new THREE.BoxGeometry(40, 1, depth));
    box.position.set(0, 0.5, 0.5 + depth / 2);
    world.registerOccluder(box);
    const caught = vi.fn();
    const guards = await SecurityGuardManager.create(new THREE.Scene(), assets,
      [{ x: 0, z: 0, neighbors: [1] }, { x: 3, z: 0, neighbors: [0] }], world, caught, undefined, undefined, () => 0);
    leaveOne(guards);
    const guard = guards.getAgents()[0];
    Object.assign(guard, { x: 0, z: 0, yaw: 0 });
    /** Seconds until the catch, or Infinity. */
    const run = (seconds: number, playerAt: (t: number) => Point, wanted = true) => {
      for (let t = DT; t <= seconds + 1e-9; t += DT) {
        guards.update(DT, at(playerAt(t)), wanted);
        if (caught.mock.calls.length) return t;
      }
      return Infinity;
    };
    return { world, guards, guard, caught, run };
  }
  /** Past a 2 m counter; the guard gets to z 0.28, so 2.3 m off. */
  const behind = { x: 0, z: 2.58 };

  it('takes 1.5 s of standing still within 2.5 m, and no less', async () => {
    expect([GUARD_CORNER_RANGE_M, GUARD_CORNER_SECONDS]).toEqual([2.5, 1.5]);
    const { run, guard } = await counter();
    const seconds = run(5, () => behind);
    expect(gap(guard, behind)).toBeGreaterThan(1.3);
    expect(gap(guard, behind)).toBeLessThan(2.5);
    expect(seconds).toBeGreaterThanOrEqual(1.5);
    expect(seconds).toBeLessThan(1.8);
  });

  it('takes 4 s of it from farther off, up to 6.5 m', async () => {
    expect([GUARD_STANDOFF_RANGE_M, GUARD_STANDOFF_SECONDS]).toEqual([6.5, 4]);
    // Past the counter, the guard at z 0.28.
    const far = await counter(5.5);
    const seconds = far.run(10, () => ({ x: 0, z: 6.6 }));
    expect(gap(far.guard, { x: 0, z: 6.6 })).toBeGreaterThan(2.5);
    expect(seconds).toBeGreaterThanOrEqual(4);
    expect(seconds).toBeLessThan(4.5);
    const farther = await counter(6);
    expect(farther.run(12, () => ({ x: 0, z: 7.2 }))).toBe(Infinity);
    expect(farther.guard.mode).toBe('pursuing');
    // The time he stood farther off is not time within 2.5 m.
    const nearer = await counter();
    expect(nearer.run(3.5, (t) => ({ x: 0, z: t < 2.5 ? 3.4 : 2.58 }))).toBe(Infinity);
    expect(nearer.run(1, () => behind)).toBeLessThan(0.6);
  });

  it('in the dark the long rule reaches only as far as he sees: 6 m', async () => {
    for (const [z, sight, isCaught] of [[6.6, 16, true], [6.6, 6, false], [6.2, 6, true]] as const) {
      const { run, guards, guard } = await counter(5.5);
      // He stands as near as he can get, at z 0.28.
      Object.assign(guard, { z: 0.28 });
      guards.setSightRange(sight);
      expect(run(8, () => ({ x: 0, z })) < 5, `${z} m, sight ${sight} m`).toBe(isCaught);
    }
  });

  it('the long rule leaves a player on the move alone, but shuffling on the spot is no escape', async () => {
    const mover = await counter(4);
    const { guard } = mover;
    expect(mover.run(20, (t) => ({ x: 1.5 + 1.5 * Math.sin(t * 2), z: 4.6 }))).toBe(Infinity);
    expect(guard.mode).toBe('pursuing');
    expect(gap(guard, { x: guard.x, z: 4.6 })).toBeGreaterThan(2.5);
    const shuffler = await counter(4);
    expect(shuffler.run(12, (t) => ({ x: 0.15 * Math.sin(t * 4), z: 4.6 }))).toBeLessThan(12);
  });

  it('the long clock stops while he waits at a door or plans round one', async () => {
    for (const busy of [{ doorWait: 0.2 }, { doorsAvoided: new Map([['closet_door', 99]]) }]) {
      const { run, guards, guard } = await counter(4);
      expect(run(1, () => ({ x: 0, z: 4.6 }))).toBe(Infinity);
      const before = guard.stand!.far;
      Object.assign(guard, busy);
      guards.update(DT, at({ x: 0, z: 4.6 }), true);
      expect(guard.stand?.far ?? 0).toBeLessThanOrEqual(before);
    }
  });

  it('the long rule needs sight: a wall between them, and he never has him', async () => {
    const { world, guards, guard, run } = await counter(4);
    expect(run(3, () => ({ x: 0, z: 4.6 }))).toBe(Infinity);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(40, 3, 0.1));
    wall.position.set(0, 1.5, 1.5);
    world.registerOccluder(wall);
    expect(run(8, () => ({ x: 0, z: 4.6 }))).toBe(Infinity);
    expect(guard.stand).toBeNull();
    guards.clearPursuit();
  });

  it('starts over when he loses sight of the player, or has to move', async () => {
    const { run, guards, guard, world } = await counter();
    expect(run(1.4, () => behind)).toBe(Infinity);
    // Down out of sight for a moment.
    const wall = new THREE.Mesh(new THREE.BoxGeometry(40, 3, 0.1));
    wall.position.set(0, 1.5, 1.5);
    world.registerOccluder(wall);
    guards.update(DT, at(behind), true);
    expect(guard.stand).toBeNull();
    world.unregisterOccluder(wall);
    Object.assign(guard, { x: 0, z: 0, yaw: 0 });
    guards.update(DT, at(behind), true);
    expect(guard.mode).toBe('pursuing');
    expect(run(1.3, () => behind)).toBe(Infinity);
    expect(run(1, () => behind)).toBeLessThan(0.5);
    // Up and down along the counter at a run, he keeps the guard on the move.
    const mover = await counter();
    const sway = (t: number) => ({ x: 1.5 + 1.5 * Math.sin(t * 3), z: 2.58 });
    expect(mover.run(12, sway)).toBe(Infinity);
    expect(mover.guard.mode).toBe('pursuing');
  });

  it('needs a wanted player and a pursuer: a clean one stands there for ever', async () => {
    const { run, guard } = await counter();
    expect(run(6, () => behind, false)).toBe(Infinity);
    expect(guard.stand).toBeNull();
  });

  it('catches over furniture within 1.3 m at once, never without line of sight', async () => {
    const thin = await counter(0.3);
    expect(thin.run(1, () => ({ x: 0, z: 1.1 }))).toBeLessThan(0.1);
    const wall = await counter(0.3);
    const tall = new THREE.Mesh(new THREE.BoxGeometry(40, 3, 0.1));
    tall.position.set(0, 1.5, 0.65);
    wall.world.registerOccluder(tall);
    wall.guards.alert({ x: 0, z: 1.1 });
    expect(wall.run(6, () => ({ x: 0, z: 1.1 }))).toBe(Infinity);
  });

  it('a player who keeps running round a table is never cornered: the guard has to get to him', async () => {
    for (const [w, d] of [[1.6, 0.8], [3, 1.5], [5, 2]] as const) {
      const world = new InteractableManager();
      const table = new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, d));
      table.position.set(0, 0.45, 0);
      world.registerOccluder(table);
      const caught = vi.fn();
      const x = w / 2 + 0.6;
      const z = d / 2 + 0.6;
      const corners = [{ x: -x, z: -z }, { x, z: -z }, { x, z }, { x: -x, z }];
      const guards = await SecurityGuardManager.create(new THREE.Scene(), assets,
        corners.map((c, i) => ({ ...c, neighbors: [(i + 1) % 4, (i + 3) % 4] })), world, caught, undefined, undefined, () => 0);
      leaveOne(guards);
      const guard = guards.getAgents()[0];
      Object.assign(guard, { ...corners[0], yaw: Math.atan2(x, z) });
      // Round and round at a sprint, always for the corner farthest from him.
      const player = { ...corners[2] };
      let to = 2;
      let longest = 0;
      for (let t = 0; t < 20 && !caught.mock.calls.length; t += DT) {
        const { x: tx, z: tz } = corners[to];
        const left = Math.hypot(tx - player.x, tz - player.z);
        const step = Math.min(left, 4.8 * DT);
        if (left > 1e-9) Object.assign(player, { x: player.x + (tx - player.x) * step / left, z: player.z + (tz - player.z) * step / left });
        if (left <= step + 1e-9) {
          const [next, prev] = [(to + 1) % 4, (to + 3) % 4];
          to = gap(guard, corners[next]) >= gap(guard, corners[prev]) ? next : prev;
        }
        guards.update(DT, at(player), true);
        longest = Math.max(longest, guard.stand?.far ?? 0);
      }
      expect(longest, `${w} x ${d}`).toBeLessThan(0.5);
      if (caught.mock.calls.length) expect(gap(guard, player), `${w} x ${d}`).toBeLessThanOrEqual(1.3);
    }
  });
});
