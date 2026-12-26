import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetRegistry } from '../../src/world/assets';
import { InteractableManager } from '../../src/world/interactables';
import { SECURITY_DOOR_INSIDE } from '../../src/world/securityRoom';
import {
  GUARD_CORNER_RANGE_M,
  GUARD_CORNER_SECONDS,
  SecurityGuardManager,
} from '../../src/world/securityGuards';
import { OFFICE_DESK, STOCKROOM_TICKET_CRATE } from '../../src/world/staffWingLayout';
import { DT, guardArcade, parkOthers } from './guardArcade';

type Point = { x: number; z: number };

const EYE_M = 1.65;
const at = ({ x, z }: Point, feet = 0) => new THREE.Vector3(x, feet + EYE_M, z);
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

describe('furniture is no safe place from guards (V4E)', () => {
  let arcade: Awaited<ReturnType<typeof guardArcade>>;
  beforeAll(async () => {
    arcade = await guardArcade({ x: 0, z: 0 });
  });
  beforeEach(() => {
    const { guards, guard, world, caught } = arcade;
    guards.reset(1);
    parkOthers(guards);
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
    Object.assign(guard, { x: from.x, z: from.z, yaw: Math.atan2(first.x - from.x, first.z - from.z) });
    for (let t = 0; t < limit; t += DT) {
      step(playerAt(t), true);
      if (caught.mock.calls.length) return t;
    }
    return Infinity;
  };

  it('a player standing on the office desk, a stockroom crate or the security desk is caught', () => {
    const office = { x: -22.9, z: -27.5 };
    const stockroom = { x: -19.5, z: -27.5 };
    const cases: [string, Point, Point, number][] = [];
    for (const dx of [-0.75, -0.4, 0, 0.4, 0.75]) {
      for (const dz of [-0.3, 0, 0.3]) {
        cases.push(['office desk', office, { x: OFFICE_DESK.x + dx, z: OFFICE_DESK.z + dz }, OFFICE_DESK.h]);
      }
    }
    for (const dx of [-0.3, 0, 0.3]) {
      const { x, z, h } = STOCKROOM_TICKET_CRATE;
      cases.push(['ticket crate', stockroom, { x: x + dx, z }, h]);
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
    for (const spot of [{ x: 23, z: -9.4 }, { x: 17.6, z: -5.2 }]) {
      arcade.guards.clearPursuit();
      arcade.caught.mockClear();
      const from = { x: 20.95, z: spot.z < -9 ? -12.5 : 0 };
      expect(chase(from, () => at(spot), 8), `${spot.x}, ${spot.z}`).toBeLessThan(5);
    }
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
      ['behind the office door', { x: -22.9, z: -26.1 }, 0, { x: -22.9, z: -25.1 }],
      ['behind the North wall', { x: -21.5, z: -23.6 }, 0, { x: -21.5, z: -22.6 }],
    ];
    for (const [name, spot, feet, stand] of spots) {
      guards.clearPursuit();
      for (let i = 0; i < 2 / DT; i++) {
        // Held in place, on the hunt and as sure as he gets: only the door or the wall is left.
        Object.assign(guard, { ...stand, mode: 'pursuing', cornered: 10, yaw: Math.atan2(spot.x - stand.x, spot.z - stand.z),
          lastKnownPlayerPos: { ...spot }, path: [], pathGoal: null, doorWait: 0 });
        guards.update(DT, at(spot, feet), true);
        expect(caught, name).not.toHaveBeenCalled();
      }
      // His head shows over the door: only the rest of him is hidden.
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
    parkOthers(guards);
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
    // Farther off he never is.
    const far = await counter(2.5);
    expect(far.run(10, () => ({ x: 0, z: 3.1 }))).toBe(Infinity);
    expect(far.guard.mode).toBe('pursuing');
  });

  it('starts over when he loses sight of the player, or has to move', async () => {
    const { run, guards, guard, world } = await counter();
    expect(run(1.4, () => behind)).toBe(Infinity);
    // Down out of sight for a moment.
    const wall = new THREE.Mesh(new THREE.BoxGeometry(40, 3, 0.1));
    wall.position.set(0, 1.5, 1.5);
    world.registerOccluder(wall);
    guards.update(DT, at(behind), true);
    expect(guard.cornered).toBe(0);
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
    expect(guard.cornered).toBe(0);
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
      parkOthers(guards);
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
        longest = Math.max(longest, guard.cornered);
      }
      expect(longest, `${w} x ${d}`).toBeLessThan(0.5);
      if (caught.mock.calls.length) expect(gap(guard, player), `${w} x ${d}`).toBeLessThanOrEqual(1.3);
    }
  });
});
