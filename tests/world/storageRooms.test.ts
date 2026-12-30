import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { BASE_WALK_SPEED_MPS } from '../../src/world/characterRig';
import { BASEMENT_LIGHTS, BASEMENT_OPEN, SERVICE_CORRIDOR } from '../../src/world/basementLayout';
import type { XZ } from '../../src/world/crowd';
import { areaAt, areaSpec, doorSpec, followAreas, isBreakRoomShortCut, mayOpen } from '../../src/world/doorRegistry';
import { EMPLOYEE_ROOM_BOUNDS } from '../../src/world/employeeRoom';
import { floorGroup } from '../../src/world/floorView';
import { FLOOR_Y, distanceOnFloor, eyeLevelAt, floorOf, groundY, inRect, type FloorRect } from '../../src/world/floors';
import { liftCar, liftLanding } from '../../src/world/goodsLift';
import type { LightSpec } from '../../src/world/lighting';
import { planRoute, routeLength } from '../../src/world/navPlan';
import { PLAYER_RADIUS_M } from '../../src/world/physics';
import { createGuardNavigationGraph, createWorkerNavigationGraph } from '../../src/world/scene';
import { GUARD_SIGHT_RANGE_M } from '../../src/world/securityGuards';
import { WING_PASSAGE_BOUNDS, WING_PASSAGE_MID } from '../../src/world/staffWingLayout';
import {
  BOTTLE_SHELF,
  CORRIDOR_CRATE_PLACES,
  LIFT,
  LIFT_FLOOR,
  LIFT_SHAFT,
  PRIZE_CAGE_BOUNDS,
  STORAGE_AISLES,
  STORAGE_CRATE_PLACES,
  STORAGE_MID,
  STORAGE_NODES,
  STORAGE_OPEN,
  STORAGE_RACKS,
  STORAGE_SEARCH_POINTS,
  TICKET_ROLL_SHELF,
  TROLLEY_PLACE,
  VENT_FLOOR,
} from '../../src/world/storageLayout';
import { walker } from './basementWalk';
import { buildArcade } from './buildArcade';
import { floorWalk } from './floorWalk';
import { DT, guardArcade, leaveOne } from './guardArcade';
import { createMock2dDocument } from './mock2d';
import { NO_JOBS, gap, workerArcade, workerOpens } from './workerArcade';

/** V7: getting about in the storage hall, the prize cage and the passage to the Break Room: nobody gets stuck, nobody is safe. */

const LONG = 120_000;
const below = (x: number, z: number): XZ => ({ x, z, floor: -1 });
const eyeAt = (p: XZ) => new THREE.Vector3(p.x, eyeLevelAt(p), p.z);
const randomly = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const rectOf = ({ x, z, w, d }: { x: number; z: number; w: number; d: number }): FloorRect =>
  ({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, floor: -1 });

describe('the storage hall, the cage and the passage on foot (V7)', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Awaited<ReturnType<typeof buildArcade>>;
  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
  });
  afterAll(() => {
    mock.restore();
    vi.restoreAllMocks();
  });
  const swing = (id: string, share: number) => {
    const { pivot, openAngle, closedAngle } = arcade.doors.get(id);
    pivot.rotation.y = closedAngle + (openAngle - closedAngle) * share;
    pivot.updateWorldMatrix(true, true);
  };
  beforeEach(() => {
    for (const id of arcade.doors.keys()) swing(id, 0);
  });
  /** Every spot of the hall's floor a player fits on, on a grid. */
  const hallFloor = (pitch: number): XZ[] => {
    const floor = arcade.world.getStaticFloor(-1);
    const free: XZ[] = [];
    for (const { minX, maxX, minZ, maxZ } of STORAGE_OPEN) {
      for (let x = minX + 0.4; x < maxX - 0.35; x += pitch) {
        for (let z = minZ + 0.4; z < maxZ - 0.35; z += pitch) if (!floor.blockedDisc(x, z, PLAYER_RADIUS_M)) free.push(below(x, z));
      }
    }
    return free;
  };

  it.each([10, 60, 240])('a player who runs and jumps about in them neither gets stuck, nor out, nor up on the shelves, at %i Hz', async (hz) => {
    const body = await walker(arcade);
    const { player, physics } = body;
    const rooms: [string, XZ, readonly FloorRect[], number][] = [
      // With no door of its own the hall leads on into the corridor.
      ['hall', STORAGE_MID, BASEMENT_OPEN, 1.25],
      ['cage', STORAGE_NODES.cage, [PRIZE_CAGE_BOUNDS], 1.4],
      ['Break Room', { x: -12.65, z: -24.6 }, [EMPLOYEE_ROOM_BOUNDS], 1.4],
      ['passage', WING_PASSAGE_MID, [WING_PASSAGE_BOUNDS, { minX: -30.7, maxX: -17.5, minZ: -26.6, maxZ: -23 }], 0.05],
    ];
    const random = randomly(977 + hz);
    // Their stairs have tests of their own.
    for (const id of ['west_stairs_door', 'south_stairs_door']) body.setDoorCollider(arcade.doors.get(id), true);
    for (const [name, start, places, highest] of rooms) {
      const ground = groundY(start);
      const seen = new Set<string>();
      for (let run = 0; run < 12; run++) {
        // In the hall each run starts in another aisle.
        const from = name === 'hall' ? [...STORAGE_SEARCH_POINTS][run % STORAGE_SEARCH_POINTS.length] : start;
        body.put(from);
        for (let leg = 0; leg < 12; leg++) {
          player.yaw = random() < 0.5 ? Math.floor(random() * 4) * Math.PI / 2 : random() * 7;
          const held = ['KeyW', ...(random() < 0.5 ? ['Space'] : []), ...(random() < 0.5 ? ['ShiftLeft'] : []), ...(random() < 0.2 ? ['KeyD'] : [])];
          const toward = (yaw: number) => {
            const at = physics.getPlayerPosition();
            return { x: at.x - Math.sin(yaw) * 5, z: at.z - Math.cos(yaw) * 5 };
          };
          const { yaw } = player;
          for (let t = 0; t < 0.7; t += 1 / hz) {
            const p = body.step(toward(yaw), 1 / hz, ...held.slice(1));
            const label = `${name}, run ${run}: ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}`;
            expect(places.some((r) => inRect({ x: p.x, z: p.z, floor: r.floor }, r)), label).toBe(true);
            expect(p.y, label).toBeGreaterThan(ground - 0.06);
            expect(p.y, label).toBeLessThan(ground + (name === 'hall' ? 2.05 : 1.45));
            if (player.grounded) expect(p.y, label).toBeLessThan(ground + highest + 0.06);
            seen.add(`${Math.round(p.x)},${Math.round(p.z)}`);
          }
        }
        // Wherever that left him, some way he gets on.
        const at = { ...physics.getPlayerPosition() };
        const got = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => {
          physics.setPlayerPosition(at.x, at.y, at.z);
          Object.assign(player, { grounded: true, verticalVelocity: 0 });
          const to = { x: at.x - Math.sin(k * Math.PI / 4) * 5, z: at.z - Math.cos(k * Math.PI / 4) * 5 };
          for (let t = 0; t < 0.4; t += 1 / hz) body.step(to, 1 / hz);
          const now = physics.getPlayerPosition();
          return Math.hypot(now.x - at.x, now.z - at.z);
        });
        expect(Math.max(...got), `${name}, run ${run}, at ${at.x.toFixed(2)}, ${at.z.toFixed(2)}`).toBeGreaterThan(0.5);
      }
      expect(seen.size, name).toBeGreaterThan(name === 'hall' ? 60 : 6);
    }
    physics.dispose();
  }, LONG);

  it('nobody is shut in behind an open door: every spot by it leads on to the middle of its room', () => {
    for (const [id, room, middle] of [
      ['prize_cage_door', PRIZE_CAGE_BOUNDS, STORAGE_NODES.cage],
      ['prize_cage_west_door', PRIZE_CAGE_BOUNDS, STORAGE_NODES.cage],
      ['break_room_wing_door', EMPLOYEE_ROOM_BOUNDS, { x: -12.65, z: -24.6 }],
      ['break_room_wing_door', WING_PASSAGE_BOUNDS, WING_PASSAGE_MID],
    ] as [string, FloorRect, XZ][]) {
      const floor = arcade.world.getStaticFloor(floorOf(middle));
      const { doorway } = doorSpec(id as 'prize_cage_door')!;
      for (const share of [0, 0.25, 0.5, 0.75, 1]) {
        swing(id, share);
        const leaf = arcade.doors.get(id).pivot.getObjectByName('door_leaf') as THREE.Mesh;
        const width = (leaf.geometry as THREE.BoxGeometry).parameters.width;
        // The leaf as a row of discs, a hand's breadth apart.
        const discs = Array.from({ length: 21 }, (_, i) => leaf.localToWorld(new THREE.Vector3(width * (i / 20 - 0.5), 0, 0)));
        for (const p of discs) expect(Math.hypot(p.x - doorway.x, p.z - doorway.z)).toBeLessThan(2.9);
        const withLeaf = Object.assign(Object.create(floor), {
          blockedDisc: (x: number, z: number, r: number) =>
            // Farther off than that the leaf is in nobody's way.
            (Math.hypot(x - doorway.x, z - doorway.z) < 3 + r && discs.some((p) => Math.hypot(p.x - x, p.z - z) < r + 0.04)) || floor.blockedDisc(x, z, r),
        }) as typeof floor;
        const reaches = floorWalk(withLeaf).reachableFrom([middle]);
        for (let x = room.minX + 0.36; x < room.maxX - 0.35; x += 0.1) {
          for (let z = room.minZ + 0.36; z < room.maxZ - 0.35; z += 0.1) {
            if (Math.hypot(x - doorway.x, z - doorway.z) > 2.5 || withLeaf.blockedDisc(x, z, PLAYER_RADIUS_M + 0.1)) continue;
            expect(reaches({ x, z }), `${id}, ${share} open: ${x.toFixed(2)}, ${z.toFixed(2)}`).toBe(true);
          }
        }
      }
      swing(id, 0);
    }
  });

  it('what is on the shelves is only to look at without a job, and what the jobs fetch there has a clear front', () => {
    const state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
    const { interactables } = arcade;
    const camera = new THREE.PerspectiveCamera();
    const offered = (from: XZ, at: THREE.Vector3) => {
      camera.position.copy(eyeAt(from));
      camera.lookAt(at);
      camera.updateMatrixWorld(true);
      return interactables.update(camera, state, P);
    };
    let looks = 0;
    for (const { minX, maxX, minZ, maxZ } of STORAGE_RACKS) {
      const long = maxZ - minZ > maxX - minX;
      for (const share of [0.1, 0.35, 0.6, 0.9]) {
        for (const side of [-1, 1]) {
          const at = long
            ? { x: side < 0 ? minX : maxX, z: minZ + (maxZ - minZ) * share } : { x: minX + (maxX - minX) * share, z: side < 0 ? minZ : maxZ };
          const from = below(at.x + (long ? side * 0.8 : 0), at.z + (long ? 0 : side * 0.8));
          for (const y of [0.4, 1.1, 1.7]) {
            looks++;
            const hit = offered(from, new THREE.Vector3(at.x, FLOOR_Y[-1] + y, at.z));
            const label = `${at.x}, ${at.z}, ${y}`;
            // The bottles and the ticket rolls can be aimed at, but say as little as the rest.
            if (hit?.id === BOTTLE_SHELF.id || hit?.id === TICKET_ROLL_SHELF.id) expect([hit.prompt, hit.actionable], label).toEqual(['', false]);
            else expect(hit, label).toBeNull();
          }
        }
      }
    }
    expect(looks).toBe(120);
    const ids = (interactables as unknown as { objects: Map<string, THREE.Object3D> }).objects;
    const graph = createGuardNavigationGraph();
    for (const shelf of [BOTTLE_SHELF, TICKET_ROLL_SHELF]) {
      expect(ids.has(shelf.id), shelf.id).toBe(true);
      expect(arcade.world.getStaticFloor(-1).blockedDisc(shelf.stand.x, shelf.stand.z, PLAYER_RADIUS_M), shelf.id).toBe(false);
      expect(planRoute(graph, STORAGE_MID, shelf.stand, (a, b) => interactables.canWalk(a, b)), shelf.id).not.toBeNull();
      // At the height of a standing player's hands, right before him.
      expect([shelf.y + shelf.h > FLOOR_Y[-1] + 1.4, shelf.y < FLOOR_Y[-1] + 0.6]).toEqual([true, true]);
      expect(Math.abs(shelf.z - shelf.stand.z)).toBeLessThan(0.9);
    }
  });

  it('the big crates are solid, the lift, vent and trolley places clear, and with every crate there all ways stay open', () => {
    const floor = arcade.world.getStaticFloor(-1);
    const crates = [...STORAGE_CRATE_PLACES, ...CORRIDOR_CRATE_PLACES, TROLLEY_PLACE];
    expect([STORAGE_CRATE_PLACES.length, CORRIDOR_CRATE_PLACES.length]).toEqual([5, 2]);
    const inOpen = (r: FloorRect) => [[r.minX, r.minZ], [r.maxX, r.minZ], [r.minX, r.maxZ], [r.maxX, r.maxZ]].every(([x, z]) =>
      [...STORAGE_OPEN, ...SERVICE_CORRIDOR].some((o) => x >= o.minX - 1e-6 && x <= o.maxX + 1e-6 && z >= o.minZ - 1e-6 && z <= o.maxZ + 1e-6));
    const apart = (a: FloorRect, b: FloorRect) => a.maxX <= b.minX + 1e-6 || b.maxX <= a.minX + 1e-6 || a.maxZ <= b.minZ + 1e-6 || b.maxZ <= a.minZ + 1e-6;
    const kept = [...crates.map(rectOf), LIFT_FLOOR, VENT_FLOOR];
    kept.forEach((r, i) => {
      expect(inOpen(r), `${i}`).toBe(true);
      // The first seven have their crates now.
      for (let x = r.minX + 0.2; x < r.maxX - 0.1; x += 0.2) for (let z = r.minZ + 0.2; z < r.maxZ - 0.1; z += 0.2) expect(floor.blockedDisc(x, z, 0.15), `${i}: ${x}, ${z}`).toBe(i < 7);
      for (const other of kept.slice(i + 1)) expect(apart(r, other), `${i}`).toBe(true);
    });
    // The lift's shaft is outside the hall and the corridor, and as wide as the car with its walls.
    const car = liftCar(LIFT);
    for (const r of [LIFT_SHAFT, LIFT_FLOOR]) expect([car.minX - r.minX, r.maxX - car.maxX].map((v) => v >= 0.15 - 1e-6)).toEqual([true, true]);
    for (const open of BASEMENT_OPEN) expect(apart(LIFT_SHAFT, open)).toBe(true);
    // With every crate in, two can stand by each, and no walk of the guards' and workers' is in the way of one.
    const solid = crates.map(rectOf);
    const within = (p: XZ, r: FloorRect, by: number) => p.x > r.minX - by && p.x < r.maxX + by && p.z > r.minZ - by && p.z < r.maxZ + by;
    const full = Object.assign(Object.create(floor), {
      blockedDisc: (x: number, z: number, r: number) => solid.some((c) => within({ x, z }, c, r)) || floor.blockedDisc(x, z, r),
    }) as typeof floor;
    const reaches = floorWalk(full).reachableFrom([STORAGE_MID]);
    for (const { x, z, stand } of crates) {
      expect(stand, `${x}, ${z}`).toHaveLength(2);
      for (const p of stand) expect([full.blockedDisc(p.x, p.z, PLAYER_RADIUS_M), reaches(p)], `${p.x}, ${p.z}`).toEqual([false, true]);
    }
    for (const { minX, maxX, minZ, maxZ } of STORAGE_AISLES) expect(reaches({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 })).toBe(true);
    const nodes = createGuardNavigationGraph();
    for (const node of nodes) {
      if (floorOf(node) !== -1) continue;
      for (const next of node.neighbors.map((i) => nodes[i]).filter((n) => floorOf(n) === -1)) {
        for (let t = 0; t <= 1; t += 0.02) {
          const p = { x: node.x + (next.x - node.x) * t, z: node.z + (next.z - node.z) * t };
          expect(solid.some((c) => within(p, c, 0.35)), `${p.x.toFixed(2)}, ${p.z.toFixed(2)}`).toBe(false);
        }
      }
    }
    // The trolley rolls from its place to before the lift with nothing in between.
    const landing = liftLanding(LIFT, -1);
    for (let t = 0; t <= 1; t += 0.02) {
      const p = { x: TROLLEY_PLACE.x + (landing.x - TROLLEY_PLACE.x) * t, z: TROLLEY_PLACE.z + (landing.z - TROLLEY_PLACE.z) * t };
      expect(floor.blockedDisc(p.x, p.z, 0.45), `${p.x}, ${p.z}`).toBe(false);
    }
  });

  it('from its search points every spot of the hall is in sight, and each aisle is looked down', () => {
    const points = areaSpec('storage_hall').searchPoints;
    expect(points).toHaveLength(9);
    const free = hallFloor(0.6);
    expect(free.length).toBeGreaterThan(400);
    const hidden = free.filter((p) => !points.some((from) =>
      distanceOnFloor(from, p) < GUARD_SIGHT_RANGE_M && arcade.interactables.hasLineOfSight(eyeAt(from), eyeAt(p))));
    expect(hidden).toEqual([]);
    for (const { minX, maxX, minZ, maxZ } of STORAGE_AISLES.filter(({ axis }) => axis === 'z').slice(0, 4)) {
      const x = (minX + maxX) / 2;
      const inIt = points.filter((p) => inRect(p, below(x, 0) && { minX, maxX, minZ, maxZ, floor: -1 }));
      expect(inIt, `${x}`).toHaveLength(1);
      for (const z of [minZ + 0.4, maxZ - 0.4]) expect(arcade.interactables.hasLineOfSight(eyeAt(inIt[0]), eyeAt(below(x, z))), `${x}, ${z}`).toBe(true);
    }
  });

  it('the lamps are data that the pool has room for, and nowhere is darker than the corridor', () => {
    expect(BASEMENT_LIGHTS).toHaveLength(26);
    expect(new Set(BASEMENT_LIGHTS.map(({ name }) => name)).size).toBe(26);
    const lamps = floorGroup(arcade.scene, -1).userData.lights as readonly LightSpec[];
    expect(lamps).toHaveLength(26);
    // What reaches a spot at eye level, as the renderer has it fall off.
    const light = (p: XZ) => lamps.reduce((sum, { x, y, z, intensity, distance, decay }) => {
      const d = Math.hypot(p.x - x, eyeLevelAt(p) - y, p.z - z);
      return sum + (intensity * Math.max(0, 1 - (d / distance) ** 4) ** 2) / Math.max(d, 0.1) ** (decay ?? 1.3);
    }, 0);
    const corridor = SERVICE_CORRIDOR.flatMap(({ minX, maxX, minZ, maxZ }) => {
      const spots: XZ[] = [];
      for (let x = minX + 0.4; x < maxX - 0.3; x += 0.5) for (let z = minZ + 0.4; z < maxZ - 0.3; z += 0.5) spots.push(below(x, z));
      return spots;
    });
    const darkest = Math.min(...corridor.map(light));
    const cage: XZ[] = [];
    for (let x = -7; x < -3.4; x += 0.4) for (let z = 11.6; z < 13.9; z += 0.4) cage.push(below(x, z));
    const least = (spots: XZ[]) => Math.min(...spots.map(light));
    expect(least(hallFloor(0.5))).toBeGreaterThan(darkest);
    expect(least(cage)).toBeGreaterThan(darkest);
  });

  it('all the shelves and goods are a few meshes', () => {
    const basement = floorGroup(arcade.scene, -1);
    const count = (name: string) => {
      let meshes = 0;
      basement.traverse((o) => { if (o instanceof THREE.Mesh && o.name === name) meshes++; });
      return meshes;
    };
    expect([count('storage_goods'), count('prize_cage_wire')]).toEqual([1, 1]);
    expect(count('storage_sign')).toBe(10);
    let drawn = 0;
    basement.traverseVisible((o) => {
      if (!(o instanceof THREE.Mesh) || o.name.startsWith('crate_')) return;
      const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      const material = o.material as THREE.Material;
      if (material.visible && (STORAGE_OPEN.some((r) => inRect(below(c.x, c.z), r)) || inRect(below(c.x, c.z), PRIZE_CAGE_BOUNDS))) drawn++;
    });
    expect(drawn).toBeLessThan(70);
  });
});

describe('guards and workers in the storage hall (V7)', () => {
  it.each([4.8, 6.5, 7.6])('a guard on the heels of a player who runs round the shelves at %f m/s gets him or keeps after him', async (mps) => {
    const { northLane, southLane } = STORAGE_NODES;
    // Round and round the first row.
    const loop = [northLane[1], northLane[0], southLane[0], southLane[1]];
    const { guard, step, caught } = await guardArcade(STORAGE_MID);
    Object.assign(guard, southLane[3], { floor: -1, yaw: -Math.PI / 2 });
    const at = { ...southLane[1] } as { x: number; z: number; floor: -1 };
    const left = [loop, loop, loop, loop, loop, loop].flat();
    let lost = 0;
    let t = 0;
    for (; t < 40 && !caught.mock.calls.length; t += DT) {
      for (let metres = mps * DT; left.length && metres > 0;) {
        const d = gap(at, left[0]);
        const share = d > metres ? metres / d : 1;
        at.x += (left[0].x - at.x) * share;
        at.z += (left[0].z - at.z) * share;
        metres -= d;
        if (metres >= 0) left.shift();
      }
      step(eyeAt(at), true);
      if (guard.mode === 'patrolling') lost++;
    }
    expect(lost).toBe(0);
    expect(caught).toHaveBeenCalled();
  }, LONG);

  it('and one who gave him the slip among them and stands still is found, wherever that is', async () => {
    const { guards, guard, step, caught, world } = await guardArcade(STORAGE_MID);
    const seen = below(-12, 21.4);
    const slow: string[] = [];
    const spots = [below(-24.6, 16.8), below(-24.6, 10.9), below(-20.8, 18), below(-17.4, 14), below(-17, 11), below(-14, 17), below(-24.7, 22.4),
      below(-12.9, 10.9), below(-4.2, 17.2), below(-7.5, 15.4), below(-4.1, 24.8), below(-11.9, 24.6), below(-12.4, 22.8), below(-19.1, 21)];
    const floor = world.getStaticFloor(-1);
    for (const spot of spots) expect(floor.blockedDisc(spot.x, spot.z, PLAYER_RADIUS_M), `${spot.x}, ${spot.z}`).toBe(false);
    for (const spot of spots) {
      guards.reset(1);
      leaveOne(guards);
      Object.assign(guard, guards.getAgents()[0], STORAGE_MID, { yaw: -Math.PI / 2 });
      (guards.getAgents() as unknown[])[0] = guard;
      world.closeStaffDoors();
      caught.mockClear();
      guards.investigateAt(seen, 1, { x: -1, z: 0 });
      let t = 0;
      for (; t < 45 && !caught.mock.calls.length && (t < 1 || guard.mode !== 'patrolling'); t += DT) step(eyeAt(spot), true);
      if (!caught.mock.calls.length) slow.push(`${spot.x}, ${spot.z}: ${guard.mode} after ${t.toFixed(1)} s`);
    }
    expect(slow).toEqual([]);
  }, LONG);

  it('nobody uses the Break Room as a way through on patrol, on a visit or at work', async () => {
    const { guards, nodes, interactables } = await guardArcade({ x: 0, z: 0 });
    const crew = guards as unknown as { route(g: object, goal: XZ | null): XZ[]; rng: () => number };
    const [g] = guards.getAgents();
    const upstairs = nodes.filter((n) => floorOf(n) === 0);
    const throughIt = (path: readonly XZ[]) => path.some((p) => isBreakRoomShortCut(p));
    let routes = 0;
    crew.rng = randomly(5);
    for (const from of upstairs) {
      if (isBreakRoomShortCut(from)) continue;
      Object.assign(g, { ...from, floor: 0, path: [], pathGoal: null, mode: 'patrolling' });
      for (let i = 0; i < 12; i++, routes++) expect(throughIt(crew.route(g, null)), `patrol from ${from.x}, ${from.z}`).toBe(false);
      Object.assign(g, { mode: 'visiting' });
      for (const goal of upstairs.filter((_, i) => i % 5 === 0)) if (!isBreakRoomShortCut(goal)) expect(throughIt(crew.route(g, goal))).toBe(false);
      // After somebody he does, but only to go into the Break Room or the hallway, or out of them.
      Object.assign(g, { mode: 'investigating' });
      const staff = (p: XZ) => ['employee_room', 'employee_restroom', 'staff_wing', 'manager_office'].includes(areaAt(p)?.id ?? '');
      if (staff(from)) continue;
      for (const goal of upstairs) if (!staff(goal) && !isBreakRoomShortCut(goal)) expect(throughIt(crew.route(g, goal)), `${from.x}, ${from.z} to ${goal.x}, ${goal.z}`).toBe(false);
    }
    expect(routes).toBeGreaterThan(500);
    // A worker takes the shortest way, and that is never the one.
    const graph = createWorkerNavigationGraph();
    const sites = [{ x: -8.2, z: -26.2 }, { x: -5.15, z: -24 }, { x: -22.9, z: -25 }, { x: -28, z: -21.2 }, { x: -33.4, z: -13.9 },
      { x: -23, z: 7.2 }, { x: -1, z: -14 }, { x: 15.3, z: -17.5 }, { x: -29.86, z: -25 }, { x: -22.9, z: -28.5 }];
    for (const from of sites) {
      for (const to of sites) {
        if (from === to) continue;
        const route = planRoute(graph, from, to, (a, b) => interactables.canWalk(a, b, workerOpens));
        expect(route, `${from.x}, ${from.z} to ${to.x}, ${to.z}`).not.toBeNull();
        expect(throughIt(route!), `${from.x}, ${from.z} to ${to.x}, ${to.z}`).toBe(false);
      }
    }
    expect(mayOpen('customer', doorSpec('break_room_wing_door')!.access)).toBe(false);
    expect(mayOpen('customer', doorSpec('prize_cage_door')!.access)).toBe(false);
    expect(followAreas().map(({ id }) => id)).toEqual(expect.arrayContaining(['storage_hall', 'prize_cage']));
  }, LONG);

  it('a worker fetches the drinks from the basement and restocks the machine upstairs', async () => {
    const { workers, sites, step, graph, interactables } = await workerArcade();
    (workers.getAgents() as unknown[]).splice(1);
    const [w] = workers.getAgents();
    Object.assign(w, { timer: 0 });
    const stood = new Set<string>();
    let t = 0;
    let done = false;
    for (; t < 150 && !done; t += DT) {
      // One machine, until he is at it.
      step(stood.has('vending') ? NO_JOBS : { ...NO_JOBS, vending: [0] });
      if (w.mode === 'working') {
        if (gap(w, sites.fridge) < 0.05 && floorOf(w) === -1) stood.add('fridge');
        if (gap(w, sites.vending[0]) < 0.05 && floorOf(w) === 0 && stood.has('fridge')) stood.add('vending');
      } else if (stood.has('vending')) done = true;
    }
    expect([...stood]).toEqual(['fridge', 'vending']);
    expect(done).toBe(true);
    // As fast as he walks it: his route's length, the two stands and a few doors.
    const way = (a: XZ, b: XZ) => routeLength(a, planRoute(graph, a, b, (p, q) => interactables.canWalk(p, q, workerOpens))!);
    const metres = way(sites.restSeats[0].approach, sites.fridge) + way(sites.fridge, sites.vending[0]);
    expect(t).toBeLessThan(metres / BASE_WALK_SPEED_MPS + 20);
  }, LONG);
});
