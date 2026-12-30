import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reporterDestination, staffAreas } from '../../src/reporters';
import { ESCORT_FLEE_DISTANCE_M, ESCORT_FOLLOW_DISTANCE_M } from '../../src/stealthFlow';
import { AssetRegistry } from '../../src/world/assets';
import {
  ALL_STAIRS,
  distanceOnFloor,
  eyeLevelAt,
  floorOf,
  floorUnderfoot,
  floorsMeet,
  groundPath,
  nearness,
  placeOf,
  shifted,
  stairAt,
  walkTowards,
  type FloorId,
  type StairSpec,
  type XZ,
} from '../../src/world/floors';
import { InteractableManager } from '../../src/world/interactables';
import { planRoute } from '../../src/world/navPlan';
import { SecurityGuardManager } from '../../src/world/securityGuards';
import { WorkerBrain, type WorkerNav, type WorkerSites } from '../../src/world/workerBrain';

/** V7 Task 1: whoever walks a stair, by a route or straight at somebody, changes floors halfway. */

/** Straight down to the South: the floor changes at z 4, the foot is at z 8. */
const STAIR: StairSpec = {
  id: 'made_up',
  flights: [{ minX: 0, maxX: 2, minZ: 0, maxZ: 8, axis: 'z', from: 0, to: -4 }],
  top: { x: 1, z: -1 },
  bottom: { x: 1, z: 9, floor: -1 },
  via: [{ x: 1, z: 4 }],
};
/** Down to the South, round on a landing, and down to the North beside it. */
const U_TURN: StairSpec = {
  id: 'u_turn',
  flights: [
    { minX: 0, maxX: 1.4, minZ: 0, maxZ: 4, axis: 'z', from: 0, to: -2 },
    { minX: 0, maxX: 3, minZ: 4, maxZ: 5.5, axis: 'x', from: -2, to: -2 },
    { minX: 1.6, maxX: 3, minZ: 0, maxZ: 4, axis: 'z', from: -4, to: -2 },
  ],
  top: { x: 0.7, z: -1 },
  bottom: { x: 2.3, z: -1, floor: -1 },
  via: [{ x: 0.7, z: 4.7 }, { x: 2.3, z: 4.7 }],
};
const GRAPH = [
  { x: 1, z: -12, neighbors: [1] },
  { ...STAIR.top, neighbors: [0, 2] },
  { ...STAIR.via[0], neighbors: [1, 3] },
  { ...STAIR.bottom, neighbors: [2, 4] },
  { x: 1, z: 20, floor: -1 as const, neighbors: [3] },
];
const DT = 0.05;
const assets = { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry;
/** Where somebody at that point of the line down the middle of the stair stands. */
const onLine = (z: number, x = 1): XZ => placeOf({ x, z, floor: z < 4 ? 0 : z > 4 ? -1 : 0 });
const eyeOf = (p: XZ) => new THREE.Vector3(p.x, eyeLevelAt(p), p.z);

const stairs = ALL_STAIRS;
const original = [...stairs];
beforeEach(() => { stairs.splice(0, stairs.length, STAIR); });
afterEach(() => { stairs.splice(0, stairs.length, ...original); });

describe('who meets whom about a stair', () => {
  it('on it, he meets those off its near end and not those over or under him', () => {
    // Two steps up from the foot, and halfway: with those beyond either end.
    for (const z of [7, 5, 4, 3, 1]) {
      expect(floorsMeet(onLine(z), onLine(-0.5)), `${z} and the top`).toBe(true);
      expect(floorsMeet(onLine(z), onLine(8.5)), `${z} and the foot`).toBe(true);
    }
    // Beside the well, over his head or under his feet, whatever floor he counts as.
    expect(floorsMeet(onLine(7), { x: 2.5, z: 7 })).toBe(false);
    expect(floorsMeet({ x: 1, z: 7 }, { x: 2.5, z: 7 })).toBe(false);
    expect(floorsMeet(onLine(1), { x: 2.5, z: 1, floor: -1 })).toBe(false);
  });

  it('all the way down a straight flight people meet, and off it only a floor does', () => {
    expect(distanceOnFloor(onLine(3.9), onLine(4.1))).toBeCloseTo(0.2);
    expect(distanceOnFloor(onLine(0), onLine(8))).toBe(8);
    expect(floorsMeet({ x: 30, z: 0 }, { x: 30, z: 0, floor: -1 })).toBe(false);
    expect(floorsMeet(onLine(-0.5), onLine(8.5))).toBe(false);
  });

  it('on two flights side by side they meet about the landing and not at the far ends', () => {
    const at = (x: number, z: number): XZ => ({ x, z });
    const meet = (a: XZ, b: XZ) => [floorsMeet(a, b, [U_TURN]), floorsMeet(b, a, [U_TURN])];
    // 0.25 m down the one, and 3.75 m down the other beside it.
    expect(meet(at(0.7, 0.5), at(2.3, 0.5))).toEqual([false, false]);
    expect(distanceOnFloor(at(0.7, 0.5), at(2.3, 0.5), [U_TURN])).toBe(Infinity);
    expect(meet(at(0.7, 2), at(2.3, 2))).toEqual([false, false]);
    expect(meet(at(0.7, 3.5), at(2.3, 3.5))).toEqual([true, true]);
    expect(meet(at(0.7, 4.7), at(2.3, 3))).toEqual([true, true]);
    expect(meet(at(0.7, 0.5), at(0.7, 4.7))).toEqual([true, true]);
  });

  it('without the stair the same people do not meet', () => {
    expect(floorsMeet(onLine(3), onLine(5), [])).toBe(false);
    expect(distanceOnFloor(onLine(3), onLine(5), [])).toBe(Infinity);
  });

  it('a step or a probe over an edge of the stair comes out on the right floor', () => {
    expect(shifted(onLine(7.9), 0, 0.5)).toEqual({ x: 1, z: 8.4, floor: -1 });
    expect(shifted(onLine(0.1), 0, -0.5)).toEqual({ x: 1, z: -0.4 });
    expect(shifted(onLine(3.9), 0, 0.2).floor).toBe(-1);
    expect(shifted(onLine(4.1), 0, -0.2).floor).toBeUndefined();
    const who = { x: 1, z: -2, floor: 0 as FloorId };
    for (let i = 0; i < 300; i++) {
      walkTowards(who, onLine(12), Math.min(1, 0.1 / Math.max(0.1, 12 - who.z)));
      if (Math.abs(who.z - 4) > 1e-6) expect(who.floor, `${who.z}`).toBe(who.z > 4 ? -1 : 0);
    }
    expect(who).toEqual({ x: 1, z: 12, floor: -1 });
  });

  it('a straight walk follows the ground, and gets to the floor the stairs lead to', () => {
    expect(groundPath(onLine(-3), onLine(6))).toEqual([onLine(-3), { x: 1, z: 0, floor: 0 }, onLine(6)]);
    expect(groundPath(onLine(12), onLine(6))).toEqual([onLine(12), { x: 1, z: 8, floor: -1 }, onLine(6)]);
    expect(groundPath({ x: 5, z: 0 }, { x: 5, z: 9 })).toEqual([{ x: 5, z: 0 }, { x: 5, z: 9 }]);
    // Off the side of the flight, he would be upstairs and not below.
    expect(groundPath(onLine(3), { x: 7, z: 3, floor: -1 })).toBeNull();
    expect(groundPath(onLine(-1), onLine(9))).toBeNull();
  });

  it('a route goes over the stair, one floor to the other', () => {
    const world = new InteractableManager();
    const canWalk = (a: XZ, b: XZ) => world.canWalk(a, b);
    expect(planRoute(GRAPH, onLine(-6), onLine(14), canWalk)?.at(-1)).toEqual(onLine(14));
    expect(planRoute(GRAPH, onLine(14), onLine(-6), canWalk)?.at(-1)).toEqual(onLine(-6));
  });
});

const WAYS = [
  { way: 'down', start: -6, end: 14, dir: 1 },
  { way: 'up', start: 14, end: -6, dir: -1 },
] as const;

/** One guard three metres behind the player, facing him. */
async function follow(start: number, dir: 1 | -1) {
  const caught = vi.fn();
  const guards = await SecurityGuardManager.create(
    new THREE.Scene(), assets, GRAPH, new InteractableManager(), caught, undefined, undefined, () => 0);
  const agents = guards.getAgents();
  const [guard] = agents;
  // The others are far off, on the middle floor.
  agents.forEach((g, i) => Object.assign(g, { x: i ? 200 : 1, z: i ? 200 : start - 3 * dir, yaw: dir > 0 ? 0 : Math.PI, floor: onLine(start).floor ?? 0 }));
  let player = start;
  const seen = { modes: new Set<string>(), widest: 0 };
  /** The player goes to `to`, and the guard after him. */
  const run = (to: number, speed: number, more = 0) => {
    for (let t = 0; Math.abs(player - to) > 1e-9 || more > 0; t++) {
      if (Math.abs(player - to) > 1e-9) player += Math.sign(to - player) * Math.min(Math.abs(to - player), speed * DT);
      else more -= DT;
      guards.update(DT, eyeOf(onLine(player)), true);
      seen.modes.add(guard.mode);
      seen.widest = Math.max(seen.widest, distanceOnFloor(guard, onLine(player)));
      expect(guard.floor, `at ${guard.z}`).toBe(floorUnderfoot(guard));
      if (!stairAt(guard)) expect(guard.floor, `at ${guard.z}`).toBe(guard.z > 4 ? -1 : 0);
      if (caught.mock.calls.length) return;
    }
  };
  return { guards, guard, caught, seen, run, at: () => onLine(player) };
}

describe.each(WAYS)('a guard after the player, $way the stairs', ({ start, end, dir }) => {
  it('runs straight at him over the stairs and catches him past them', async () => {
    const chase = await follow(start, dir);
    chase.run(end, 6);
    expect(chase.caught).not.toHaveBeenCalled();
    expect([...chase.seen.modes]).toEqual(['pursuing']);
    chase.run(end, 6, 2);
    expect(chase.caught).toHaveBeenCalledTimes(1);
    expect(chase.guard.floor).toBe(onLine(end).floor ?? 0);
  });

  it('catches him on the stairs, on either half', async () => {
    for (const stop of [2, 4, 6]) {
      const chase = await follow(start, dir);
      chase.run(stop, 6, 2);
      expect(chase.caught, `${stop}`).toHaveBeenCalledTimes(1);
      expect([...chase.seen.modes]).toEqual(['pursuing']);
    }
  });

  it('keeps at his side as his escort', async () => {
    const escort = await follow(start, dir);
    escort.guards.beginEscort(escort.guard.id);
    escort.run(end, 3, 2);
    expect([...escort.seen.modes]).toEqual(['escorting']);
    expect(escort.seen.widest).toBeLessThan(ESCORT_FLEE_DISTANCE_M);
    expect(distanceOnFloor(escort.guard, escort.at())).toBeLessThanOrEqual(ESCORT_FOLLOW_DISTANCE_M + 1e-6);
  });

  it('turns with him halfway, in a chase and as his escort', async () => {
    // Both just short of the floor's change and just past it.
    for (const turn of [4 - 0.6 * dir, 4 + 0.6 * dir, 4 + 3.8 * dir, 4 + 5 * dir]) {
      const chase = await follow(start, dir);
      chase.run(turn, 6);
      chase.run(start, 6);
      expect(chase.caught, `${turn}`).toHaveBeenCalledTimes(1);
      expect([...chase.seen.modes], `${turn}`).toEqual(['pursuing']);

      // Nobody is caught, so the player gets past him: he looks round, and is after them again.
      const past = await follow(start, dir);
      past.guards.holdCatches();
      past.run(turn, 6);
      past.run(start, 6);
      expect(past.seen.widest, `${turn}`).toBeLessThan(7);
      past.guards.releaseCatches();
      past.run(start, 6, 2);
      expect(past.caught, `${turn}`).toHaveBeenCalledTimes(1);

      const escort = await follow(start, dir);
      escort.guards.beginEscort(escort.guard.id);
      escort.run(turn, 3);
      escort.run(start, 3, 2);
      expect(escort.seen.widest).toBeLessThan(ESCORT_FLEE_DISTANCE_M);
      expect(distanceOnFloor(escort.guard, escort.at())).toBeLessThanOrEqual(ESCORT_FOLLOW_DISTANCE_M + 1e-6);
    }
  });

  it('comes over the stairs by his route to a player he was told of', async () => {
    const { guards, guard } = await follow(start, dir);
    guards.alert(onLine(end));
    let nearest = Infinity;
    for (let t = 0; t < 8; t += DT) {
      guards.update(DT, new THREE.Vector3(300, 1.65, 300), false);
      expect(guard.floor).toBe(floorUnderfoot(guard));
      nearest = Math.min(nearest, distanceOnFloor(guard, onLine(end)));
    }
    expect(nearest).toBeLessThan(0.1);
  });
});

describe('others at the stairs', () => {
  it('a pursuer kept from the player on the stairs by a crate goes to where he sees them best', async () => {
    for (const { from, player, crate } of [{ from: -6, player: 6.5, crate: 4.6 }, { from: 14, player: 1.5, crate: 3.4 }]) {
      const world = new InteractableManager();
      const box = new THREE.Mesh(new THREE.BoxGeometry(60, 0.6, 0.3));
      box.position.set(1, eyeLevelAt(onLine(crate)) - 1.35, crate);
      box.updateMatrixWorld(true);
      world.registerOccluder(box);
      const caught = vi.fn();
      const guards = await SecurityGuardManager.create(
        new THREE.Scene(), assets, GRAPH, world, caught, undefined, undefined, () => 0);
      const [guard, ...others] = guards.getAgents();
      others.forEach((g) => Object.assign(g, { x: 200, z: 200 }));
      Object.assign(guard, { x: 1, z: from, yaw: from < player ? 0 : Math.PI, floor: onLine(from).floor ?? 0 });
      // Not from afar either, though the straight line there goes over it.
      for (const far of [1, 5, 12]) expect(world.canWalk(onLine(crate - far), onLine(crate + 1))).toBe(false);
      expect(world.canWalk(onLine(crate + 9), onLine(crate - 1))).toBe(false);
      guards.alert(onLine(player));
      for (let t = 0; t < 4 && !caught.mock.calls.length; t += DT) guards.update(DT, eyeOf(onLine(player)), true);
      expect(guard.mode).toBe('pursuing');
      expect(distanceOnFloor(guard, onLine(player)), `from ${from}`).toBeLessThan(2.6);
    }
  });

  it('what is on the stairs is as near as it looks from either floor', () => {
    for (const from of [onLine(-1), onLine(9)]) {
      for (const z of [2, 4, 6]) expect(nearness(from, onLine(z))).toBe(Math.abs(z - from.z));
    }
    expect(nearness(onLine(-1), onLine(9))).toBeGreaterThan(100);
  });

  it('the tail comes round by the stairs to a player right below him', async () => {
    const { guards, guard } = await follow(-6, 1);
    Object.assign(guard, { x: 4, z: 7, floor: 0 });
    expect(guards.followPlayer(guard.id)).toBe(true);
    const player: XZ = { x: 4, z: 9, floor: -1 };
    for (let t = 0; t < 20; t += DT) guards.update(DT, eyeOf(player), false);
    expect(guard.floor).toBe(-1);
    expect(distanceOnFloor(guard, player)).toBeLessThan(6.1);
  });

  it('a worker changes floors halfway down to his job and halfway up again', () => {
    const site = (p: XZ) => ({ ...p, yaw: 0 });
    const sites: WorkerSites = {
      cabinets: [site(onLine(14))], bins: [], vending: [], spills: [], fridge: site(onLine(-6)), disposal: site(onLine(-6)),
      restSeats: [{ seat: site(onLine(-7)), approach: onLine(-6) }],
    };
    const world = new InteractableManager();
    const nav: WorkerNav = {
      route: (from, to) => planRoute(GRAPH, from, to, (a, b) => world.canWalk(a, b)), doorAhead: () => false,
    };
    const brain = new WorkerBrain(() => 0);
    brain.reset(1, sites);
    const [w] = brain.getAgents();
    const none = { brokenSlots: [], bins: [], vending: [], spills: [] };
    const floors: FloorId[] = [];
    let worked = false;
    for (let t = 0; t < 90 && !(worked && w.seated); t += DT) {
      brain.step(DT, worked ? none : { ...none, brokenSlots: [0] }, nav);
      worked ||= w.mode === 'working';
      expect(w.floor, `at ${w.z}`).toBe(w.z > 4 + 1e-6 ? -1 : 0);
      if (floors.at(-1) !== floorOf(w)) floors.push(floorOf(w));
    }
    expect(floors).toEqual([0, -1, 0]);
    expect(w.seated).toBe(true);
  });

  it('a reporter walks to the head of the stairs a guard is on, never onto them', () => {
    const none = staffAreas([]);
    for (const z of [1, 3.9, 4.1, 7.9]) {
      expect(reporterDestination({ x: 5, z: -4 }, [onLine(z)], none), `${z}`).toEqual(STAIR.top);
    }
    // A guard upstairs who is nearer comes first; one off its foot is out of reach.
    expect(reporterDestination({ x: 5, z: -4 }, [onLine(5), { x: 5, z: -6 }], none)).toEqual({ x: 5, z: -6 });
    expect(reporterDestination({ x: 5, z: -4 }, [onLine(9)], none)).toBeNull();
  });
});

describe.each(['down', 'up'] as const)('a guard after the player, %s two flights side by side', (way) => {
  /** The player's way, and the graph it follows. */
  const WAY: XZ[] = [{ x: 0.7, z: -6 }, U_TURN.top, ...U_TURN.via, U_TURN.bottom, { x: 2.3, z: -8, floor: -1 }];
  const setUp = async () => {
    stairs.splice(0, stairs.length, U_TURN);
    const world = new InteractableManager();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.1, 8, 4));
    wall.position.set(1.5, -1, 2);
    wall.updateMatrixWorld(true);
    world.registerOccluder(wall);
    const caught = vi.fn();
    const graph = WAY.map((p, i) => ({ ...p, neighbors: [i - 1, i + 1].filter((n) => n >= 0 && n < WAY.length) }));
    const guards = await SecurityGuardManager.create(
      new THREE.Scene(), assets, graph, world, caught, undefined, undefined, () => 0);
    const [guard, ...others] = guards.getAgents();
    others.forEach((g) => Object.assign(g, { x: 200, z: 200 }));
    const points = way === 'down' ? WAY : [...WAY].reverse();
    const [first, second] = points;
    const yaw = Math.atan2(second.x - first.x, second.z - first.z);
    Object.assign(guard, { x: first.x, z: first.z, floor: floorOf(first), yaw });
    const player = { ...shifted(first, 0, 1.5 * Math.sign(second.z - first.z)), floor: floorOf(first) };
    const left = points.slice(1);
    /** One frame of the player's walk, and then the guard's. */
    const step = (speed: number) => {
      if (left.length) {
        const share = Math.min(1, (speed * DT) / Math.max(1e-9, Math.hypot(left[0].x - player.x, left[0].z - player.z)));
        walkTowards(player, left[0], share);
        if (share === 1) left.shift();
      }
      guards.update(DT, eyeOf(player), true);
    };
    return { guards, guard, caught, player, left, step };
  };

  it('catches him on the way or past it', async () => {
    const { caught, step } = await setUp();
    for (let t = 0; t < 12 && !caught.mock.calls.length; t += DT) step(5.5);
    expect(caught).toHaveBeenCalledTimes(1);
  });

  it('stays with him as his escort, and it is no flight', async () => {
    for (const speed of [2, 3, 4.8]) {
      const { guards, guard, player, left, step } = await setUp();
      guards.beginEscort(guard.id);
      let widest = 0;
      for (let t = 0; t < 12; t += DT) {
        step(speed);
        widest = Math.max(widest, distanceOnFloor(guard, player));
      }
      expect(left).toEqual([]);
      expect(widest, `${speed}`).toBeLessThan(ESCORT_FLEE_DISTANCE_M);
      expect(distanceOnFloor(guard, player)).toBeLessThanOrEqual(ESCORT_FOLLOW_DISTANCE_M + 1e-6);
    }
  });
});
