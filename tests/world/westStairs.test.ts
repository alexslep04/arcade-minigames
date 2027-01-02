import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ELECTRICAL_SEARCH_SPOT, OutageResponse, powerRepair } from '../../src/outageResponse';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { ESCORT_TIME_LIMIT_S } from '../../src/stealthFlow';
import {
  ELECTRICAL_DOORS,
  ELECTRICAL_DOOR_ID,
  ELECTRICAL_MAIN_PANEL,
  ELECTRICAL_STORAGE_DOOR_ID,
} from '../../src/world/basementLayout';
import type { XZ } from '../../src/world/crowd';
import { areaAt, areaSpec, doorSpec, isOffMiddleFloor, mayOpen } from '../../src/world/doorRegistry';
import {
  EYE_HEIGHT_M,
  SOUTH_STAIRS,
  STAIRS,
  WEST_STAIRS,
  distanceOnFloor,
  firstStop,
  flatDistance,
  floorAtY,
  floorOf,
  groundY,
  placeOf,
  stairAt,
  walkTowards,
  type Place,
} from '../../src/world/floors';
import type { DoorInteractableId } from '../../src/world/interactables';
import { keycardDoorUnlocked, lockedRoomAt, unlockedKeycardDoors } from '../../src/world/lockedRooms';
import { planRoute, routeLength } from '../../src/world/navPlan';
import {
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  createWorkerNavigationGraph,
  isGuardOpenableDoor,
} from '../../src/world/scene';
import { MANAGER_OFFICE_BOUNDS, STAFF_WING_WEST_DOOR, WING_CORRIDOR_MID_Z } from '../../src/world/staffWingLayout';
import { WAY_DOWN, WAY_DOWN_WEST, walker } from './basementWalk';
import { buildArcade } from './buildArcade';
import { DT, HIDDEN, guardArcade, startAgain } from './guardArcade';
import { createMock2dDocument } from './mock2d';
import { NO_JOBS, standAt, workerArcade, workerOpens } from './workerArcade';

const LONG = 90_000;
const WALK = 4.8;
const SPRINT = 7.6;
const below = (x: number, z: number): XZ => ({ x, z, floor: -1 });
const eyeOf = (p: XZ) => new THREE.Vector3(p.x, groundY(p) + EYE_HEIGHT_M, p.z);
const WEST_LOBBY = { x: -28, z: -21.2 };
const EAST_LOBBY = { x: -19.5, z: -21.2 };
const HALL_WEST = { x: -28, z: -25.4 };
const HALL_EAST = { x: -19.5, z: WING_CORRIDOR_MID_Z };
const [PASSAGE_DOOR, CORRIDOR_DOOR] = [below(2.46, 23.6), below(-1.5, 20.95)];

type Arcade = Awaited<ReturnType<typeof guardArcade>>;

/** The player on foot along `points`, at so many metres a second. */
function runner(start: XZ, points: readonly XZ[], mps: number | (() => number)) {
  const at: Place = placeOf(start);
  const left = [...points];
  const step = (dt: number): boolean => {
    let metres = (typeof mps === 'number' ? mps : mps()) * dt;
    while (left.length && metres > 0) {
      const gap = flatDistance(at, left[0]);
      if (gap > metres) {
        walkTowards(at, left[0], metres / gap);
        return false;
      }
      walkTowards(at, left[0], 1);
      metres -= gap;
      left.shift();
    }
    return left.length === 0;
  };
  return { at, step };
}

const start = async (at: XZ, yaw = 0) => {
  const arcade = await guardArcade(at);
  Object.assign(arcade.guard, placeOf(at), { floor: floorOf(at), yaw });
  return arcade;
};

/** Runs until he is caught, has come to the end of his way, or `seconds` are over. */
function chase({ step, caught, guard }: Arcade, player: ReturnType<typeof runner>, seconds: number) {
  const floors = new Set<number>();
  for (let t = 0; t < seconds; t += DT) {
    const there = player.step(DT);
    step(eyeOf(player.at), true, [player.at]);
    floors.add(floorOf(guard));
    if (caught.mock.calls.length) return { t, floors, end: 'caught' as const };
    if (there) return { t, floors, end: 'there' as const };
  }
  return { t: Infinity, floors, end: 'neither' as const };
}

describe('the staff hallway and the West stairs (V7)', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Awaited<ReturnType<typeof buildArcade>>;
  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
  });
  afterAll(() => mock.restore());

  /** The way there with only these doors to open. */
  const way = (from: XZ, to: XZ, ...doors: string[]) => planRoute(createGuardNavigationGraph(), from, to,
    (a, b) => arcade.interactables.canWalk(a, b, (id) => doors.includes(id)));

  it('the hallway has a way out at both ends', async () => {
    const hall = { x: -24, z: WING_CORRIDOR_MID_Z };
    const floor = { x: 0, z: 0 };
    expect(way(hall, floor)).toBeNull();
    for (const id of ['staff_wing_door', 'staff_wing_west_door']) expect(way(hall, floor, id), id).not.toBeNull();
    // And down the stairs, though from there it is a door more to the arcade.
    expect(way(hall, below(-1.5, 23.6), 'west_stairs_door')).not.toBeNull();
    expect(way(hall, floor, 'west_stairs_door')).toBeNull();
    expect(way(hall, floor, 'west_stairs_door', 'south_stairs_door')!.some((p) => stairAt(p) === SOUTH_STAIRS)).toBe(true);
    // The second one opens into the West wing's open floor, with room for a body right in front of it.
    const { doorXMin, doorXMax } = STAFF_WING_WEST_DOOR;
    const grid = arcade.world.getStaticFloor();
    for (let x = doorXMin + 0.41; x <= doorXMax - 0.41; x += 0.1) {
      for (let z = -22.6; z <= -20.4; z += 0.1) expect(grid.blockedDisc(x, z, 0.35), `${x}, ${z}`).toBe(false);
    }
    // On foot, with his own body, through each of them.
    const body = await walker(arcade);
    for (const [id, inside, out] of [['staff_wing_door', HALL_EAST, EAST_LOBBY], ['staff_wing_west_door', HALL_WEST, WEST_LOBBY]] as const) {
      body.setDoorCollider(arcade.doors.get(id), false);
      body.put(hall);
      expect(body.walk([inside, out, inside], 1 / 60), id).toBeNull();
    }
    body.physics.dispose();
  });

  it('every room the player may enter has a way to every other', () => {
    const doors = ['staff_wing_door', 'staff_wing_west_door', 'west_stairs_door', 'south_stairs_door', 'office_door', 'break_room_wing_door', 'prize_cage_door', 'prize_cage_west_door',
      'electrical_door', 'electrical_storage_door', 'vault_lobby_door', 'vault_door'];
    const rooms = (['staff_wing', 'manager_office', 'employee_room', 'electrical_room', 'prize_cage', 'storage_hall', 'service_corridor', 'vault_lobby', 'vault'] as const)
      .map((id): XZ => areaSpec(id).searchPoints[0]).concat(STAIRS.map(({ via }) => via[0]));
    for (const a of rooms) for (const b of rooms) expect(way(a, b, ...doors), `${a.x}, ${a.z} to ${b.x}, ${b.z}`).not.toBeNull();
  });

  it('customers never use the new door, nor any behind it', () => {
    const customers = createCustomerNavigationGraph();
    for (const id of ['staff_wing_west_door', 'west_stairs_door', ELECTRICAL_DOOR_ID, ELECTRICAL_STORAGE_DOOR_ID]) {
      const spec = doorSpec(id)!;
      expect(mayOpen('customer', spec.access), id).toBe(false);
      expect(customers.every((n) => distanceOnFloor(n, spec.doorway) > 1), id).toBe(true);
      const { world } = arcade;
      world.updateOuterDoorTraffic([{ ...spec.doorway }], { x: 0, z: 0 }, []);
      expect(world.isDoorOpen(id as DoorInteractableId), id).toBe(false);
    }
  });

  it('no slope is steeper than 40 degrees, and its flights are apart from each other and every room', () => {
    const slope = WEST_STAIRS.flights.map((f) => Math.abs(f.to - f.from) / (f.axis === 'x' ? f.maxX - f.minX : f.maxZ - f.minZ));
    for (const s of slope) expect(THREE.MathUtils.radToDeg(Math.atan(s))).toBeLessThanOrEqual(40);
    for (const flight of WEST_STAIRS.flights) {
      for (const other of STAIRS.flatMap(({ flights }) => flights)) {
        if (other === flight) continue;
        expect(flight.minX < other.maxX && other.minX < flight.maxX && flight.minZ < other.maxZ && other.minZ < flight.maxZ).toBe(false);
      }
      for (const point of [MANAGER_OFFICE_BOUNDS]) expect(flight.maxX).toBeLessThan(point.minX);
    }
  });

  it.each([10, 60, 240])('down and up the West stairs at %i Hz, on the ground all the way, its door behind him open or shut', async (hz) => {
    const body = await walker(arcade);
    const up = [...WAY_DOWN_WEST].reverse();
    for (const shut of [false, true]) {
      for (const [route, end] of [[WAY_DOWN_WEST, -4], [up, 0]] as const) {
        // Behind the shut door he starts, or ends, at the head.
        const head = { x: -29.66, z: -27.6 };
        const points = shut ? route.map((p) => (p === WEST_STAIRS.top ? head : p)) : route;
        body.setDoorCollider(arcade.doors.get('west_stairs_door'), shut);
        for (const run of [[], ['ShiftLeft']]) {
          body.put(points[0]);
          let off = 0;
          const stuck = body.walk(points, 1 / hz, (feet) => {
            off = Math.max(off, Math.abs(feet.y - groundY({ x: feet.x, z: feet.z, floor: floorAtY(feet.y) })));
            return run;
          });
          expect(stuck).toBeNull();
          expect(off, `${run} to ${end}`).toBeLessThan(0.12);
          expect(body.physics.getPlayerPosition().y).toBeCloseTo(end, 1);
        }
      }
    }
    body.physics.dispose();
  }, LONG);

  it('the leaf of the stairs\' door rests on the wall, with no room behind it, and nothing is in the way of any new leaf', () => {
    for (const id of ['west_stairs_door', 'staff_wing_west_door', ELECTRICAL_DOOR_ID, ELECTRICAL_STORAGE_DOOR_ID]) {
      const { pivot, collider, closedAngle, openAngle } = arcade.doors.get(id);
      const own = arcade.staticBoxes[collider.id - 1];
      const [low, high] = [own.y - own.hy + 0.06, own.y + own.hy - 0.06];
      const solid = arcade.staticBoxes.filter((b) => b !== own && b.y + b.hy > low && b.y - b.hy < high);
      for (let k = 1; k <= 20; k++) {
        pivot.rotation.y = closedAngle + (openAngle - closedAngle) * k / 20;
        pivot.updateWorldMatrix(true, true);
        const leaf = pivot.getObjectByName('door_leaf') as THREE.Mesh;
        const { width } = (leaf.geometry as THREE.BoxGeometry).parameters;
        for (let d = 0.12 - width / 2; d < width / 2; d += 0.05) {
          for (const side of [1, -1]) {
            const p = leaf.localToWorld(new THREE.Vector3(d * side, 0, 0));
            if (p.distanceTo(new THREE.Vector3(pivot.getWorldPosition(new THREE.Vector3()).x, p.y, pivot.getWorldPosition(new THREE.Vector3()).z)) < 0.12) continue;
            const hit = solid.find((b) => Math.abs(b.x - p.x) < b.hx && Math.abs(b.z - p.z) < b.hz);
            expect(hit, `${id} ${k}/20 at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`).toBeUndefined();
          }
        }
      }
      const box = new THREE.Box3().setFromObject(pivot);
      if (id === 'west_stairs_door') expect(box.min.x - WEST_STAIRS.well.head.minX).toBeLessThan(0.45);
      if (id === ELECTRICAL_STORAGE_DOOR_ID) expect(21.8 - box.max.z).toBeLessThan(0.45);
      pivot.rotation.y = closedAngle;
      pivot.updateWorldMatrix(true, true);
    }
  });

  it("both of its doors take a worker's keycard and shut themselves", () => {
    const { world, doors } = arcade;
    const plain = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
    const me = plain.players[P];
    const carded = { ...plain, players: { ...plain.players, [P]: { ...me, pockets: { ...me.pockets, securityKeys: [{ shift: plain.shift, maintenance: true as const }] } } } };
    const outside = { [ELECTRICAL_DOOR_ID]: PASSAGE_DOOR, [ELECTRICAL_STORAGE_DOOR_ID]: CORRIDOR_DOOR } as const;
    const room = below(2.46, 20);
    expect(ELECTRICAL_DOORS.map(({ id }) => id)).toEqual([ELECTRICAL_DOOR_ID, ELECTRICAL_STORAGE_DOOR_ID]);
    expect(lockedRoomAt(room)).toBe('electrical_room');
    expect(lockedRoomAt({ x: room.x, z: room.z })).toBeNull();
    for (const id of [ELECTRICAL_DOOR_ID, ELECTRICAL_STORAGE_DOOR_ID] as const) {
      const spec = doorSpec(id)!;
      expect([spec.access, spec.area, spec.from, spec.autoCloseSeconds, floorOf(spec.doorway)], id)
        .toEqual(['keycard', 'electrical_room', 'service_corridor', 4, -1]);
      expect(keycardDoorUnlocked(plain, P, id, outside[id]), id).toBe(false);
      expect(keycardDoorUnlocked(carded, P, id, outside[id]), id).toBe(true);
      // From inside it always opens.
      expect(keycardDoorUnlocked(plain, P, id, room), id).toBe(true);
      // Somebody straight over the room is not in it.
      expect(keycardDoorUnlocked(plain, P, id, { x: room.x, z: room.z }), id).toBe(false);
      const at = { ...spec.doorway };
      expect(world.toggleDoor(id)).toBe(true);
      world.updateOuterDoorTraffic([], at, [], 10, unlockedKeycardDoors(carded, P, outside[id]));
      expect(world.isDoorOpen(id), `${id}, in the doorway`).toBe(true);
      for (let t = 0; t < 3.9; t += 0.1) world.updateOuterDoorTraffic([], HALL_EAST, [], 0.1);
      expect(world.isDoorOpen(id), id).toBe(true);
      for (let t = 0; t < 0.3; t += 0.1) world.updateOuterDoorTraffic([], HALL_EAST, [], 0.1);
      expect(world.isDoorOpen(id), id).toBe(false);
      expect(doors.get(id).isOpen).toBe(false);
    }
  });

  it('the electrical room is far from the office by both stairs', () => {
    const office = { x: -22.9, z: -28.5 };
    const metres = (stair: string, ...more: string[]) => {
      const route = way(ELECTRICAL_MAIN_PANEL.stand, office, stair, 'office_door', ...more)!;
      return routeLength(ELECTRICAL_MAIN_PANEL.stand, route);
    };
    const west = metres('west_stairs_door', ELECTRICAL_STORAGE_DOOR_ID);
    const south = metres('south_stairs_door', ELECTRICAL_DOOR_ID, 'staff_wing_door');
    for (const m of [west, south]) expect(m / WALK).toBeGreaterThan(12);
  });

  it('workers and patrols keep off the basement: only a job down there takes a worker below', async () => {
    // Every walk between two places upstairs stays there, though the way below is shorter for some.
    const graph = createWorkerNavigationGraph();
    const { WorkerDoorNav } = await import('../../src/world/workers');
    const nav = new WorkerDoorNav(graph, arcade.interactables, { canOpen: workerOpens, isOpen: () => false, open: () => {} });
    const up = graph.filter((n) => !isOffMiddleFloor(n));
    for (const a of up.filter((_, i) => i % 3 === 0)) {
      for (const b of up.filter((_, i) => i % 5 === 0)) {
        expect(nav.route(a, b)?.some((p) => floorOf(p) === -1 || stairAt(p)?.bottom.floor === -1) ?? false, `${a.x}, ${a.z} to ${b.x}, ${b.z}`).toBe(false);
      }
    }
    const down = nav.route({ x: -20, z: -25 }, { ...ELECTRICAL_MAIN_PANEL.stand, floor: -1 })!;
    expect(down.some((p) => stairAt(p))).toBe(true);
    expect(nav.route(ELECTRICAL_MAIN_PANEL.stand, { x: -20, z: -25 })!.some((p) => stairAt(p))).toBe(true);
  }, LONG);
});

describe('chases through the hallway and the basement (V7)', () => {
  it('with a guard at either hallway door the player can still leave', async () => {
    // In the middle of the hallway, a guard comes in at one end: out by the other, or down the stairs.
    for (const [name, guardAt, yaw, route] of [
      ['East, out West', { x: -19.5, z: -24.4 }, -Math.PI / 2, [HALL_WEST, WEST_LOBBY, { x: -27.5, z: -19.5 }, { x: -27.5, z: -5 }]],
      ['East, down', { x: -19.5, z: -24.4 }, -Math.PI / 2, [WEST_STAIRS.top, ...WEST_STAIRS.via, WEST_STAIRS.bottom, below(-27.1, 0)]],
      ['West, out East', { x: -28, z: -24.4 }, Math.PI / 2, [HALL_EAST, EAST_LOBBY, { x: -20, z: -19.5 }, { x: -9.5, z: -19 }]],
    ] as const) {
      const arcade = await start(guardAt, yaw);
      const player = runner({ x: name.startsWith('West') ? -22.9 : -24.5, z: -25.4 }, route, SPRINT);
      expect(chase(arcade, player, 12).end, name).toBe('there');
      expect(areaAt(player.at)?.id, name).not.toBe('staff_wing');
    }
  }, LONG);

  it('from either electrical door a player can get out with the other one watched', async () => {
    const room = { ...ELECTRICAL_MAIN_PANEL.stand, floor: -1 as const };
    for (const [name, guardAt, yaw, route] of [
      ['the passage watched', PASSAGE_DOOR, Math.PI,
        [below(1.1, 20.95), CORRIDOR_DOOR, below(-1.5, 3.6), below(-27.1, 3.6), WEST_STAIRS.bottom, ...[...WEST_STAIRS.via].reverse(), WEST_STAIRS.top]],
      ['the corridor watched', CORRIDOR_DOOR, Math.PI / 2,
        [below(2.46, 20), PASSAGE_DOOR, SOUTH_STAIRS.bottom, ...[...SOUTH_STAIRS.via].reverse(), SOUTH_STAIRS.top]],
    ] as const) {
      const arcade = await start(guardAt, yaw);
      const player = runner(room, route, SPRINT);
      expect(chase(arcade, player, 30).end, name).toBe('there');
      expect(floorOf(player.at), name).toBe(0);
    }
  }, LONG);

  it('a guard chases down one stair and up the other', async () => {
    const down = [WEST_STAIRS.top, ...WEST_STAIRS.via, WEST_STAIRS.bottom, below(-27.1, 3.6), below(-1.5, 3.6), below(-1.5, 23.6)];
    const up = [SOUTH_STAIRS.bottom, ...[...SOUTH_STAIRS.via].reverse(), SOUTH_STAIRS.top, { x: 9.5, z: 12 }];
    // He looks back: he sprints when the guard is near, and else walks, so that he stays just ahead.
    const arcade = await start({ x: -24.5, z: -25.4 }, -Math.PI / 2);
    const player: ReturnType<typeof runner> = runner({ x: -28, z: -25.4 }, [...down, ...up],
      () => (flatDistance(arcade.guard, player.at) < 4 ? SPRINT : WALK));
    const { end, floors } = chase(arcade, player, 40);
    expect(end).not.toBe('neither');
    expect([...floors].sort()).toEqual([-1, 0]);
    // He came up after them by the other stairs.
    expect(floorOf(arcade.guard)).toBe(0);
    expect(arcade.guard.x).toBeGreaterThan(5);
    expect(arcade.guard.mode).toBe('pursuing');
  }, LONG);

  it('round and round through the hallway, the West wing and the basement he is followed, and caught at a walk', async () => {
    const arcade = await start({ x: -28, z: -18.7 }, Math.PI);
    const player = runner(WEST_LOBBY, [HALL_WEST, WEST_STAIRS.top, ...WEST_STAIRS.via, WEST_STAIRS.bottom, below(-27.1, 3.6), below(-14, 3.6)], WALK);
    const { end, floors } = chase(arcade, player, 40);
    expect(end).toBe('caught');
    expect(floors.has(-1)).toBe(true);
    expect(flatDistance(arcade.guard, player.at)).toBeLessThan(2);
  }, LONG);

  it('a player standing on the West stairs, or behind their door, is found', async () => {
    const arcade = await start({ x: -22.9, z: -25 });
    for (const spot of [{ x: -29.8, z: -27.6 }, { x: -29.6, z: -30 }, { x: -29.7, z: -32.5 }, below(-27.4, -32.6), below(-27.5, -30), below(-27.4, -27.4)]) {
      for (const from of [{ x: -22.9, z: -25 }, below(-27.1, -5)]) {
        startAgain(arcade, from);
        arcade.guards.raiseAlarm(spot);
        let t = 0;
        for (; t < 30 && !arcade.caught.mock.calls.length && arcade.guard.mode !== 'patrolling'; t += DT) arcade.step(eyeOf(spot), true);
        expect(arcade.caught, `${spot.x}, ${spot.z}, from ${from.x}, ${from.z}: ${arcade.guard.mode} after ${t} s`).toHaveBeenCalled();
      }
    }
  }, LONG);

  it('nobody in the office or the hallway sees, hears or catches somebody straight below', async () => {
    for (const spot of [{ x: -27.1, z: -25.4 }, { x: -26.6, z: -24.2 }, { x: -25.6, z: -28 }]) {
      const arcade = await start(spot);
      const { guard, guards, step, caught } = arcade;
      for (const dz of [0, 2, 5]) {
        const player = below(-27.1, -24.5 + dz);
        for (let i = 0; i < 16; i++) step(eyeOf(player), true);
        expect(guards.isPursuing()).toBe(false);
        expect(caught).not.toHaveBeenCalled();
        expect(guards.hearNoise(player, 12)).toBeNull();
        expect(floorOf(guard)).toBe(0);
      }
    }
  });

  it('a player caught in the electrical room is escorted up, in time', async () => {
    const room = below(1.6, 19.6);
    const arcade = await start(below(2.46, 20), -Math.PI / 2);
    const { guard, guards, step, caught } = arcade;
    for (let i = 0; i < 64 && !caught.mock.calls.length; i++) step(eyeOf(room), true);
    expect(caught).toHaveBeenCalled();
    guards.beginEscort(guard.id);
    const cabinet = { x: 0, z: 10 };
    const at: Place = placeOf(room);
    const route: XZ[] = [below(2.46, 20.4), PASSAGE_DOOR];
    let [t, farthest] = [0, 0];
    for (; t < ESCORT_TIME_LIMIT_S && flatDistance(at, cabinet) > 1; t += DT) {
      const to = route[0] ?? firstStop(at, cabinet);
      const gap = flatDistance(at, to);
      if (gap < 0.3 && route.length) route.shift();
      else walkTowards(at, to, Math.min(1, 3.5 * DT / gap));
      step(eyeOf(at), true, [at]);
      expect(guard.mode).toBe('escorting');
      farthest = Math.max(farthest, flatDistance(guard, at));
    }
    expect(t).toBeLessThan(ESCORT_TIME_LIMIT_S);
    expect(farthest).toBeLessThan(5);
    expect([floorOf(at), floorOf(guard)]).toEqual([0, 0]);
    // The arrow in the room, and from the bottom of either stair, points to the nearest one.
    expect(firstStop(room, cabinet)).toEqual(SOUTH_STAIRS.bottom);
    expect(firstStop(below(-27.1, -10), cabinet)).toEqual(WEST_STAIRS.bottom);
  }, LONG);
});

describe('a cut in the basement (V7)', () => {
  it('the guard sent to a cut comes from the middle floor', async () => {
    const { guards, guard, step } = await start({ x: 9.95, z: 12 });
    // One whose beat is the basement stands right by the room (V7 adds him later): he stays on it.
    const own = guards.getAgents()[1];
    Object.assign(own, below(-1.5, 15), { home: -1 });
    expect(guards.getAgents().slice(2).every((g) => g.home === 0)).toBe(true);
    const camerasDown = vi.fn();
    const outage = new OutageResponse({
      world: { setPowerOut: vi.fn(), setCamerasDown: camerasDown }, guards: () => guards, workers: () => null, desk: { x: 0, z: 0, yaw: 0 },
      dispatch: vi.fn(), sound: { playPowerDown: vi.fn(), playPowerBack: vi.fn() }, toast: vi.fn(), powerOut: vi.fn(), powerBack: vi.fn(),
    });
    const state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
    outage.step({ ...state, power: { ...state.power, outage: true } });
    expect(own.mode).toBe('patrolling');
    expect(guard.mode).toBe('investigating');
    const points = areaSpec('electrical_room').searchPoints;
    expect(floorOf(ELECTRICAL_SEARCH_SPOT)).toBe(-1);
    let there = false;
    for (let t = 0; t < 25 && !there; t += DT) {
      step(HIDDEN, false);
      there = points.some((p) => distanceOnFloor(p, guard) < 0.01);
    }
    expect(there).toBe(true);
    // Without the filter the nearest one goes, wherever he belongs.
    guards.clearPursuit();
    Object.assign(guard, { x: 9.95, z: 12, floor: 0 });
    expect(guards.investigateAt(ELECTRICAL_SEARCH_SPOT, 1)).toEqual([own.id]);
  }, LONG);

  it.each([
    ['on the West stairs', placeOf(WEST_STAIRS.via[0])],
    ['in the electrical room', { ...placeOf(ELECTRICAL_MAIN_PANEL.stand), floor: -1 as const }],
  ])('a power cut with the player %s: guards and workers get to the room and home again', async (_, at) => {
    const { workers, sites, step } = await workerArcade();
    const crowd = [at];
    const done = vi.fn();
    (workers.getAgents() as unknown[]).splice(1);
    const [w] = workers.getAgents();
    standAt(w, { x: -20, z: -25 });
    workers.requestPriorityRepair(powerRepair(done));
    let t = 0;
    let deepest = 0;
    for (; t < 110 && !done.mock.calls.length; t += DT) {
      step(NO_JOBS, crowd);
      deepest = Math.min(deepest, floorOf(w));
    }
    expect(done).toHaveBeenCalledOnce();
    expect(deepest).toBe(-1);
    // Done, he goes back up to his seat.
    for (t = 0; t < 90 && !w.seated; t += DT) step(NO_JOBS);
    expect(w.seated).toBe(true);
    expect(floorOf(w)).toBe(0);
    expect(sites.restSeats.length).toBeGreaterThan(0);
  }, LONG);

  it('both stairs are found by whoever goes down: a guard sent below takes the nearer one', async () => {
    const { interactables } = await start({ x: 0, z: 0 });
    const graph = createGuardNavigationGraph();
    const route = (from: XZ, to: XZ) => planRoute(graph, from, to, (a, b) => interactables.canWalk(a, b, isGuardOpenableDoor))!;
    expect(route({ x: -24, z: -25 }, below(-27.1, 3.6)).some((p) => stairAt(p) === WEST_STAIRS)).toBe(true);
    expect(route({ x: 5, z: 12 }, { ...ELECTRICAL_MAIN_PANEL.stand, floor: -1 }).some((p) => stairAt(p) === SOUTH_STAIRS)).toBe(true);
    expect(WAY_DOWN).toHaveLength(WAY_DOWN_WEST.length);
  });
});
