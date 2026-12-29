import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nearestGuardDistance, queueReport, rerouteReporters, reporterDestination, staffAreas } from '../../src/reporters';
import { AssetRegistry } from '../../src/world/assets';
import { isInCasino, pocketAreaAt } from '../../src/world/areas';
import { createBystanders } from '../../src/world/bystanders';
import {
  CrowdGrid,
  GHOST_AFTER_S,
  GHOST_MIN_SECONDS,
  PlayerBlockTracker,
  STEP_ASIDE_AFTER_S,
  StaticObstacleGrid,
  TurnTaking,
  createSteerState,
  crowdHold,
  findOnePersonGaps,
  pursuitStepAsides,
  stepSteer,
  walksIntoPlayer,
  type CrowdBody,
  type CrowdContext,
  type SteerInput,
  type XZ,
} from '../../src/world/crowd';
import {
  AREA_SPECS,
  areaAt,
  doorSpec,
  followAreas,
  isInStaffArea,
  isLockedRoomNode,
  type AreaSpec,
} from '../../src/world/doorRegistry';
import { feelOutNear, joinDoorLine } from '../../src/world/doorWalk';
import { isInEmployeeRestroom } from '../../src/world/employeeRestroom';
import { EYE_HEIGHT_M, FLOOR_Y, floorOf, type FloorId } from '../../src/world/floors';
import { followThrough, isInside, projectLastKnown } from '../../src/world/guardSearch';
import { InteractableManager } from '../../src/world/interactables';
import { JUKEBOX_SPOTS, jukeboxesVolumeAt } from '../../src/world/jukeboxes';
import { HallCameraWatch, isInVault, lockedRoomAt } from '../../src/world/lockedRooms';
import { planRoute } from '../../src/world/navPlan';
import { NpcManager, witnesses, type NpcAgentState, type WaypointXZ } from '../../src/world/npcs';
import { People } from '../../src/world/people';
import { playerSeat } from '../../src/world/playerSeats';
import { getPlayerRestroom } from '../../src/world/scene';
import { SeatOccupancy } from '../../src/world/casinoSeats';
import { SeatingController } from '../../src/world/seating';
import { SECURITY_CAMERAS, cameraForward, cameraSeesPoint } from '../../src/world/securityCameras';
import { SecurityGuardManager } from '../../src/world/securityGuards';
import { SECURITY_DOORWAY, isInSecurityRoom, nearSecurityRoom } from '../../src/world/securityRoom';
import { ELECTRICAL_MAIN_PANEL } from '../../src/world/basementLayout';
import { OFFICE_SAFE, WING_CORRIDOR_MID_Z, WING_ROOMS_MID_Z, inHoldReach } from '../../src/world/staffWingLayout';
import { VAULT_LOBBY_FRONT, VAULT_SEARCH_POINT } from '../../src/world/vaultLayout';
import { WorkerBrain, workerBody, type WorkerAgent, type WorkerNav, type WorkerSites } from '../../src/world/workerBrain';
import { WorkerDoorNav } from '../../src/world/workers';
import { buildArcade } from './buildArcade';
import { createMock2dDocument } from './mock2d';

/** V7 Task 1: everybody here stands straight above or below somebody or something, and has nothing to do with them. */

const DT = 0.05;
const below = (p: XZ): XZ => ({ x: p.x, z: p.z, floor: -1 });
const eyeAt = (x: number, z: number, floor: FloorId = 0) => new THREE.Vector3(x, FLOOR_Y[floor] + EYE_HEIGHT_M, z);
const assets = { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry;
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const body = (id: string, x: number, z: number, over: Partial<CrowdBody> = {}): CrowdBody =>
  ({ id, kind: 'customer', x, z, heading: null, fixed: false, pursuing: false, ...over });
const steer = (over: Partial<SteerInput> = {}): SteerInput =>
  ({ id: 'a', kind: 'customer', x: 0, z: 0, target: { x: 5, z: 0 }, fixed: false, pursuing: false, ...over });
function context(bodies: CrowdBody[], player: XZ | null = null): CrowdContext {
  const grid = new CrowdGrid();
  grid.rebuild(bodies);
  return {
    grid, player, floor: new StaticObstacleGrid([]), chokepoints: [], waiting: new Set(), stepAside: new Map(), ghosts: new Set(),
  };
}

describe('the crowd on two floors', () => {
  it('nobody draws aside for a neighbour below', () => {
    const push = (floor?: FloorId) => {
      const s = createSteerState(0, 0);
      stepSteer(s, steer({ target: null }), context([body('a', 0, 0), body('b', 0.2, 0, { floor })]), DT);
      return s.ox;
    };
    expect(push()).not.toBe(0);
    expect(push(-1)).toBe(0);
  });

  it('two people downstairs keep clear of each other as upstairs', () => {
    const s = createSteerState(0, 0);
    stepSteer(s, steer({ target: null, floor: -1 }),
      context([body('a', 0, 0, { floor: -1 }), body('b', 0.2, 0, { floor: -1 })]), DT);
    expect(s.ox).not.toBe(0);
  });

  it('nobody waits for the player below, or keeps clear of them', () => {
    const player = { x: 0.4, z: 0 };
    expect(crowdHold(createSteerState(0, 0), steer(), context([], player), DT)).toBe(true);
    expect(crowdHold(createSteerState(0, 0), steer(), context([], below(player)), DT)).toBe(false);
    const s = createSteerState(0, 0);
    stepSteer(s, steer({ target: null }), context([], below(player)), DT);
    expect([s.ox, s.oz]).toEqual([0, 0]);
    expect(walksIntoPlayer(player, { x: 0, z: 0 }, { x: 2, z: 0 })).toBe(true);
    expect(walksIntoPlayer(below(player), { x: 0, z: 0 }, { x: 2, z: 0 })).toBe(false);
  });

  it('nobody takes a turn at a doorway on another floor', () => {
    const turns = new TurnTaking([{ id: 'door', x: 0, z: 0 }]);
    const heading = { x: 1, z: 0 };
    const waiting = (floor?: FloorId) =>
      [...turns.step(DT, [body('a', -0.3, 0, { heading, floor }), body('b', -1, 0, { heading })])];
    expect(waiting(-1)).toEqual([]);
    expect(turns.holderOf('door')).toBe('b');
    turns.reset();
    expect(waiting()).toEqual(['b']);
  });

  it('a person below never blocks the player', () => {
    const asides = (floor?: FloorId) => {
      const tracker = new PlayerBlockTracker();
      let asked = 0;
      for (let t = 0; t < STEP_ASIDE_AFTER_S + 0.5; t += DT) {
        asked += tracker.step(DT, { x: 0, z: 0 }, { desired: { x: 0.2, z: 0 }, moved: { x: 0, z: 0 } },
          [body('b', 0.6, 0, { floor })]).stepAside.size;
      }
      return asked;
    };
    expect(asides()).toBe(1);
    expect(asides(-1)).toBe(0);
  });

  it('a doorway below bends nobody out of his lane, and one of his own does', () => {
    const offset = (point: XZ[]) => {
      const s = createSteerState(-3, 0);
      const ctx = { ...context([]), chokepoints: point.map((p) => ({ ...p, id: 'door' })) };
      for (let x = -3; x < 0; x += 0.05) stepSteer(s, steer({ x, target: { x: 5, z: 0 } }), ctx, DT);
      return Math.hypot(s.ox, s.oz);
    };
    expect(offset([{ x: 0, z: 0 }])).toBeLessThan(offset([]) - 0.1);
    expect(offset([below({ x: 0, z: 0 })])).toBe(offset([]));
  });

  it('a body the player was let through is solid again once they are on another floor', () => {
    const ghosts = (floor?: FloorId) => {
      const tracker = new PlayerBlockTracker();
      const bodies = [body('b', 0.6, 0)];
      const push = { desired: { x: 0.2, z: 0 }, moved: { x: 0, z: 0 } };
      for (let t = 0; t < GHOST_AFTER_S + 0.2; t += DT) tracker.step(DT, { x: 0, z: 0 }, push, bodies);
      expect(tracker.step(DT, { x: 0, z: 0 }, null, bodies).ghosts.size).toBe(1);
      for (let t = 0; t < GHOST_MIN_SECONDS + 0.2; t += DT) tracker.step(DT, { x: 0, z: 0, floor }, null, bodies);
      return tracker.step(DT, { x: 0, z: 0, floor }, null, bodies).ghosts.size;
    };
    expect(ghosts()).toBe(1);
    expect(ghosts(-1)).toBe(0);
  });

  it('a chase clears only its own floor', () => {
    const guard = body('g', 0, 0, { kind: 'guard', pursuing: true, heading: { x: 1, z: 0 } });
    expect(pursuitStepAsides([guard, body('c', 1, 0)]).size).toBe(1);
    expect(pursuitStepAsides([guard, body('c', 1, 0, { floor: -1 })]).size).toBe(0);
  });

  it('a narrow gap belongs to the floor of its route', () => {
    const wall = (z: number) => ({ x: 0, y: 1, z, hx: 0.3, hy: 1, hz: 0.5 });
    const grid = new StaticObstacleGrid([wall(1), wall(-1)]);
    const edge = [{ x: -2, z: 0, floor: -1 }, { x: 2, z: 0, floor: -1 }] as const;
    const [gap, ...rest] = findOnePersonGaps([edge], grid, []);
    expect(rest).toEqual([]);
    expect(gap.floor).toBe(-1);
    // A doorway straight above it is no reason to leave it out.
    expect(findOnePersonGaps([edge], grid, [{ x: 0, z: 0 }])).toHaveLength(1);
    expect(findOnePersonGaps([edge], grid, [{ x: 0, z: 0, floor: -1 }])).toEqual([]);
  });

  it('a person below is not solid to the player', () => {
    const physics = {
      addAgentBody: vi.fn(() => ({}) as never), setAgentBody: vi.fn(), removeAgentBody: vi.fn(), stepAgents: vi.fn(),
    };
    const people = new People(physics, new StaticObstacleGrid([]), []);
    const player = { x: 0, z: 0 };
    people.syncBodies([body('b', 1, 0), body('c', 1, 1, { floor: -1 })], player, new Set());
    expect([people.isSolid('b'), people.isSolid('c')]).toEqual([true, false]);
    people.syncBodies([body('b', 1, 0), body('c', 1, 1, { floor: -1 })], below(player), new Set());
    expect([people.isSolid('b'), people.isSolid('c')]).toEqual([false, true]);
  });
});

/** Open ground on both floors, and nothing between them: only the floor can tell them apart. */
const GRAPH = [
  { x: 0, z: 0, neighbors: [1] },
  { x: 3, z: 0, neighbors: [0, 2] },
  { x: 3, z: 30, neighbors: [1] },
];
async function guardsOn(floor: FloorId = 0) {
  const world = new InteractableManager();
  const caught = vi.fn();
  const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, GRAPH, world, caught, undefined, undefined, () => 0);
  const agents = guards.getAgents() as Mutable<ReturnType<typeof guards.getAgents>[number]>[];
  agents.forEach((g, i) => Object.assign(g, { x: 0, z: -i * 0.01, yaw: 0, floor }));
  return { world, guards, caught, guard: agents[0], agents };
}

describe('sight, catches and noise between floors', () => {
  it('a bystander sees nobody below', () => {
    const world = new InteractableManager();
    expect(witnesses({ x: 0, z: 0 }, 0, eyeAt(0, 2), world)).toBe(true);
    expect(witnesses({ x: 0, z: 0 }, 0, eyeAt(0, 2, -1), world)).toBe(false);
    expect(witnesses({ x: 0, z: 0, floor: -1 }, 0, eyeAt(0, 2, -1), world)).toBe(true);
    expect(witnesses({ x: 0, z: 0, floor: -1 }, 0, eyeAt(0, 2), world)).toBe(false);
  });

  it('a guard sees nobody below, and down there as well as upstairs', async () => {
    const upstairs = await guardsOn();
    expect(upstairs.guards.hasLineOfSight(eyeAt(0, 3))).toBe(true);
    expect(upstairs.guards.hasLineOfSight(eyeAt(0, 3, -1))).toBe(false);
    const downstairs = await guardsOn(-1);
    expect(downstairs.guards.hasLineOfSight(eyeAt(0, 3, -1))).toBe(true);
    expect(downstairs.guards.hasLineOfSight(eyeAt(0, 3))).toBe(false);
  });

  it('a guard catches the player on his own floor only', async () => {
    for (const floor of [0, -1] as const) {
      for (const playerFloor of [0, -1] as const) {
        const { guards, caught } = await guardsOn(floor);
        for (let i = 0; i < 10; i++) guards.update(DT, eyeAt(0, 0.8, playerFloor), true);
        expect(caught.mock.calls.length > 0, `guard ${floor}, player ${playerFloor}`).toBe(floor === playerFloor);
        expect(guards.isPursuing()).toBe(floor === playerFloor);
      }
    }
  });

  it('a pursuer who runs on over the player below stops seeing them', async () => {
    const { guards, guard, caught } = await guardsOn();
    guards.update(DT, eyeAt(0, 4), true);
    expect(guard.mode).toBe('pursuing');
    for (let i = 0; i < 60; i++) guards.update(DT, eyeAt(0, 4, -1), true);
    expect(caught).not.toHaveBeenCalled();
    expect(guards.isPursuing()).toBe(false);
  });

  it('nobody hears a noise through the floor', async () => {
    const { guards } = await guardsOn();
    expect(guards.hearNoise({ x: 0, z: 0, floor: -1 }, 20)).toBeNull();
    expect(guards.hearNoise({ x: 0, z: 0 }, 20)).not.toBeNull();
    // The other way round, after the first answer has been worked out.
    const { guards: downstairs } = await guardsOn(-1);
    expect(downstairs.hearNoise({ x: 0, z: 0 }, 20)).toBeNull();
    expect(downstairs.hearNoise({ x: 0, z: 0, floor: -1 }, 20)).not.toBeNull();
  });

  it('a guard told of a player below looks for them there, not on the spot above', async () => {
    const { guards, guard } = await guardsOn();
    expect(guards.alert({ x: 0, z: 0, floor: -1 })).toBeGreaterThan(0);
    expect(guard.lastKnownPlayerPos).toEqual({ x: 0, z: 0, floor: -1 });
    guards.reset(1);
    guards.raiseAlarm({ x: 0, z: 0, floor: -1 }, { x: 1, z: 0 });
    expect(guards.getAgents().every((g) => g.lastKnownPlayerPos?.floor === -1)).toBe(true);
    // One already in pursuit takes the news in too.
    const chase = await guardsOn();
    chase.guards.update(DT, eyeAt(0, 4), true);
    expect(chase.guard.mode).toBe('pursuing');
    chase.guards.alert({ x: 1, z: 1, floor: -1 });
    expect(chase.guard.lastKnownPlayerPos).toEqual({ x: 1, z: 1, floor: -1 });
  });

  it('walking distances are measured on the floor they are on', async () => {
    const { guards } = await guardsOn();
    expect(guards.pathDistance({ x: 0, z: 0 }, { x: 3, z: 0 })).toBe(3);
    expect(guards.pathDistance({ x: 0, z: 0, floor: -1 }, { x: 0, z: 0 })).toBe(Infinity);
    expect(guards.pathDistance({ x: 0, z: 0 }, { x: 3, z: 0, floor: -1 })).toBe(Infinity);
  });

  it('nobody lifts from a guard below', async () => {
    const lift = async (floor: FloorId) => {
      const { guards } = await guardsOn(floor);
      return guards.findPickpocketTarget(eyeAt(0, -1), new THREE.Vector3(0, 0, 1));
    };
    expect(await lift(0)).not.toBeNull();
    expect(await lift(-1)).toBeNull();
  });

  it('a camera sees nobody below it', () => {
    const world = new InteractableManager();
    for (const cam of SECURITY_CAMERAS.filter((c) => floorOf(c) === 0)) {
      // On along its view, down through the floor to the height of an eye below.
      const ahead = cameraForward(cam);
      const down = eyeAt(0, 0, -1).y;
      const t = (down - cam.y) / ahead.y;
      const seen = new THREE.Vector3(cam.x, cam.y, cam.z).addScaledVector(ahead, Math.min(t, 13));
      expect(cameraSeesPoint(cam, new THREE.Vector3(seen.x, down, seen.z), world), cam.id).toBe(false);
    }
    const steep = { ...SECURITY_CAMERAS[0], pitch: -1.4 };
    const under = eyeAt(steep.x + Math.sin(steep.yaw) * 0.5, steep.z + Math.cos(steep.yaw) * 0.5);
    expect(cameraSeesPoint(steep, under, world)).toBe(true);
    expect(cameraSeesPoint(steep, under.clone().setY(FLOOR_Y[-1] + EYE_HEIGHT_M), world)).toBe(false);
    const downstairs = { ...steep, y: steep.y - 4, floor: -1 as const };
    expect(cameraSeesPoint(downstairs, under.clone().setY(FLOOR_Y[-1] + EYE_HEIGHT_M), world)).toBe(true);
    expect(cameraSeesPoint(downstairs, under, world)).toBe(false);
  });
});

describe('customers and reporters on two floors', () => {
  async function customers() {
    const world = new InteractableManager();
    const npcs = await NpcManager.create(new THREE.Scene(), assets, GRAPH.map((n) => ({ ...n, neighbors: [...n.neighbors] })), []);
    const states = npcs.getAgents() as NpcAgentState[];
    states.forEach((s, i) => Object.assign(s, { x: 0, z: i * 0.01, yaw: 0, activity: 'lounging', targetSeatId: null }));
    return { npcs, world, states };
  }

  it('no customer witnesses or is robbed through the floor', async () => {
    const { npcs, world } = await customers();
    const forward = new THREE.Vector3(0, 0, 1);
    expect(npcs.findWitness(eyeAt(0, 3), world)).not.toBeNull();
    expect(npcs.findPickpocketTarget(eyeAt(0, -1), forward, world)).not.toBeNull();
    expect(npcs.findWitness(eyeAt(0, 3, -1), world)).toBeNull();
    expect(npcs.findPickpocketTarget(eyeAt(0, -1, -1), forward, world)).toBeNull();
  });

  it('a customer is never sent to another floor', async () => {
    const { npcs, states } = await customers();
    expect(npcs.startReport(states[0].id, { x: 0, z: 5, floor: -1 })).toBe(false);
    expect(states[0].activity).toBe('lounging');
    const mockDoc = createMock2dDocument(); // for the "!"
    try {
      expect(npcs.startReport(states[0].id, { x: 0, z: 5 })).toBe(true);
    } finally {
      mockDoc.restore();
    }
  });

  const AREA: AreaSpec = {
    id: 'electrical_room', kind: 'locked_room', bounds: [{ minX: -2, maxX: 2, minZ: -2, maxZ: 2, floor: -1 }],
    customers: false, workers: true, guardFollow: true, searchPoints: [], waitPoint: { x: 8, z: 0 },
  };
  const STAFF = staffAreas([AREA]);

  it('a reporter goes to a guard on the same floor, however near one below is', () => {
    const from = { x: 0, z: 0 };
    expect(reporterDestination(from, [below(from), { x: 9, z: 9 }], [])).toEqual({ x: 9, z: 9 });
    expect(reporterDestination(from, [below(from)], [])).toBeNull();
    expect(reporterDestination(below(from), [from, { x: 9, z: 9, floor: -1 }], [])).toEqual({ x: 9, z: 9, floor: -1 });
  });

  it('a guard behind a staff door downstairs is waited for at its wait point upstairs', () => {
    expect(reporterDestination({ x: 0, z: 0 }, [{ x: 0, z: 0, floor: -1 }], STAFF)).toEqual({ x: 8, z: 0 });
    // Straight above that room he is out on the floor.
    expect(reporterDestination({ x: 5, z: 0 }, [{ x: 0, z: 0 }], STAFF)).toEqual({ x: 0, z: 0 });
    // A worker down there himself goes right up to him.
    expect(reporterDestination({ x: 5, z: 0, floor: -1 }, [{ x: 0, z: 0, floor: -1 }], STAFF)).toEqual({ x: 0, z: 0, floor: -1 });
  });

  it('a report never lands through the floor', () => {
    const guards = [{ x: 0, z: 0, floor: -1 }, { x: 6, z: 8 }] as const;
    expect(nearestGuardDistance({ x: 0, z: 0 }, guards)).toBe(10);
    expect(nearestGuardDistance({ x: 0, z: 0 }, guards.slice(0, 1))).toBeNull();
    expect(nearestGuardDistance({ x: 0, z: 0, floor: -1 }, guards)).toBe(0);
  });

  it('a report remembers the floor, and a waiting reporter is not sent down', () => {
    const reports = queueReport([], 'worker_0', 'none' as never, { x: 1, z: 2, floor: -1 });
    expect(reports[0].at).toEqual({ x: 1, z: 2, floor: -1 });
    const npcs = { reportWalkDone: () => true, getAgent: () => ({ x: 0, z: 0 }), startReport: vi.fn(() => true) };
    rerouteReporters(reports, npcs, [{ x: 5, z: 0, floor: -1 }]);
    expect(npcs.startReport).not.toHaveBeenCalled();
    rerouteReporters(reports, npcs, [{ x: 5, z: 0 }]);
    expect(npcs.startReport).toHaveBeenCalledOnce();
  });

  it('the bystanders say which floor a worker stands on', () => {
    const worker = { id: 'worker_0', x: 1, z: 2, floor: -1, steer: createSteerState(1, 2) };
    const all = createBystanders({} as never, { getAgent: () => worker } as never);
    expect(all.getAgent('worker_0')).toEqual({ x: 1, z: 2, floor: -1 });
  });
});

describe('rooms, doors and routes on two floors', () => {
  const OFFICE = { x: -22.9, z: WING_ROOMS_MID_Z };

  it('under a room is not in it', () => {
    for (const spec of AREA_SPECS) {
      const { minX, maxX, minZ, maxZ, floor = 0 } = spec.bounds[0];
      const middle = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
      const [there, across] = floor === 0 ? [middle, below(middle)] : [below(middle), middle];
      expect(areaAt(there)?.id, spec.id).toBe(spec.id);
      // Only the South restroom has a room right under it, the service corridor. A stair counts to both floors.
      const other = spec.id === 'south_restroom' ? 'service_corridor' : spec.id === 'west_stairs' ? spec.id : undefined;
      expect(areaAt(across)?.id, spec.id).toBe(other);
      expect(isInStaffArea(across), spec.id).toBe(other !== undefined);
    }
    expect(lockedRoomAt(OFFICE)).toBe('manager_office');
    expect(lockedRoomAt(below(OFFICE))).toBeNull();
    expect(isInVault(VAULT_SEARCH_POINT)).toBe(true);
    expect(isInVault(below(VAULT_SEARCH_POINT))).toBe(false);
    expect(isLockedRoomNode(VAULT_LOBBY_FRONT)).toBe(true);
    expect(isLockedRoomNode(below(VAULT_LOBBY_FRONT))).toBe(false);
  });

  it('nor under a restroom, the casino or the security room', () => {
    expect([pocketAreaAt(23, 0), pocketAreaAt(23, 0, -1)]).toEqual(['casino', 'arcade']);
    expect([isInCasino({ x: 23, z: 0 }), isInCasino({ x: 23, z: 0, floor: -1 })]).toEqual([true, false]);
    expect([getPlayerRestroom({ x: -34, z: -10 }), getPlayerRestroom({ x: -34, z: -10, floor: -1 })]).toEqual(['west_restroom', null]);
    const stall = { x: -14, z: -31 };
    expect([isInEmployeeRestroom(stall), isInEmployeeRestroom(below(stall))]).toEqual([true, false]);
    const desk = { x: 15, z: -19 };
    expect([isInSecurityRoom(desk), isInSecurityRoom(below(desk))]).toEqual([true, false]);
    expect([nearSecurityRoom(SECURITY_DOORWAY), nearSecurityRoom(below(SECURITY_DOORWAY))]).toEqual([true, false]);
  });

  it('the hallway camera watches only the hallway', () => {
    const atDoor = { x: OFFICE.x, z: WING_CORRIDOR_MID_Z };
    const watch = new HallCameraWatch();
    const sees = vi.fn(() => true);
    watch.step(below(atDoor), true, sees);
    expect(sees).not.toHaveBeenCalled();
    watch.step(atDoor, true, sees);
    expect(watch.takeSeen()).toBe(true);
    watch.step(atDoor, true, sees);
    // Below the door he is well away from it.
    watch.step(below(atDoor), true, sees);
    expect(watch.takeSeen()).toBe(false);
  });

  it('a guard follows nobody into a room upstairs from below it', () => {
    const areas = followAreas();
    const seen = { x: OFFICE.x, z: WING_CORRIDOR_MID_Z };
    const north = { x: 0, z: -1 };
    expect(followThrough(seen, north, areas)?.id).toBe('manager_office');
    expect(followThrough(below(seen), north, areas)).toBeNull();
    expect(isInside(below(OFFICE), areas.find(({ id }) => id === 'manager_office')!)).toBe(false);
    expect(projectLastKnown(below(seen), north, () => true).floor).toBe(-1);
    expect(projectLastKnown(below(seen), null, () => true).floor).toBe(-1);
  });

  it('nobody walks through a floor, and no door is in the way of one below it', () => {
    const world = new InteractableManager();
    expect(world.canWalk({ x: 0, z: 0 }, { x: 1, z: 0 })).toBe(true);
    expect(world.canWalk({ x: 0, z: 0 }, { x: 1, z: 0, floor: -1 })).toBe(false);
    expect(world.canWalk({ x: 0, z: 0, floor: -1 }, { x: 0, z: 0 })).toBe(false);
    const wall = (y: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2, 2));
      mesh.position.set(0.5, y, 0);
      return mesh;
    };
    world.registerOccluder(wall(1));
    expect(world.canWalk({ x: 0, z: 0 }, { x: 1, z: 0 })).toBe(false);
    expect(world.canWalk({ x: 0, z: 0, floor: -1 }, { x: 1, z: 0, floor: -1 })).toBe(true);
    world.registerOccluder(wall(-3));
    expect(world.canWalk({ x: 0, z: 0, floor: -1 }, { x: 1, z: 0, floor: -1 })).toBe(false);
    const door = wall(1);
    door.position.x = 3.5;
    world.register('office_door', door);
    expect(world.blockingDoors({ x: 3, z: 0 }, { x: 4, z: 0 })).toEqual(['office_door']);
    expect(world.blockingDoors({ x: 3, z: 0, floor: -1 }, { x: 4, z: 0, floor: -1 })).toEqual([]);
  });

  it('a route goes down only where the graph does, and says so', () => {
    const graph = [
      { x: 0, z: 0, neighbors: [1] },
      { x: 5, z: 0, neighbors: [0, 2] },
      { x: 6, z: 0, floor: -1, neighbors: [1, 3] },
      { x: 0, z: 0, floor: -1, neighbors: [2] },
    ] as const;
    const stair = (a: XZ, b: XZ) => (a.floor ?? 0) === (b.floor ?? 0) || Math.abs(a.x - b.x) === 1;
    const flat = (a: XZ, b: XZ) => (a.floor ?? 0) === (b.floor ?? 0);
    const from = { x: 0, z: 0 };
    const to = { x: 0, z: 0, floor: -1 } as const;
    expect(planRoute(graph, from, to, flat)).toBeNull();
    expect(planRoute(graph, from, to, stair)).toEqual([{ x: 5, z: 0 }, { x: 6, z: 0, floor: -1 }, { x: 0, z: 0, floor: -1 }]);
  });

  it('a way felt out of a corner stays on its floor, and nobody lines up with a door above', () => {
    const start = { x: 0, z: 0, floor: -1 } as const;
    const way = feelOutNear(start, [{ x: 3, z: 0, floor: -1 }], () => true, (a) => a.x > 0.4);
    expect(way.length).toBeGreaterThan(0);
    expect(way.every((p) => p.floor === -1)).toBe(true);
    expect(feelOutNear(start, [{ x: 3, z: 0 }], () => true, () => true)).toEqual([]);
    const through = [{ x: OFFICE.x, z: WING_CORRIDOR_MID_Z }, OFFICE];
    expect(joinDoorLine(through[0], through, () => true, () => true)).not.toBeNull();
    expect(joinDoorLine(below(through[0]), through.map(below), () => true, () => true)).toBeNull();
  });

  describe('in the real arcade', () => {
    let mockDoc: { restore: () => void };
    beforeEach(() => { mockDoc = createMock2dDocument(); });
    afterEach(() => mockDoc.restore());

    it('nobody opens, holds or stands in a door from below it', async () => {
      const { world, physics } = await buildArcade();
      const far = { x: 0, z: 0 };
      const doorway = { x: -31, z: -10.5 };
      world.updateOuterDoorTraffic([below(doorway)], far);
      expect(world.isDoorOpen('restroom_door')).toBe(false);
      world.updateOuterDoorTraffic([doorway], far);
      expect(world.isDoorOpen('restroom_door')).toBe(true);
      // Neither the player nor a guard below keeps it from closing.
      world.updateOuterDoorTraffic([], below(doorway), [below(doorway)]);
      expect(world.isDoorOpen('restroom_door')).toBe(false);
      expect([world.isInDoorway(doorway), world.isInDoorway(below(doorway))]).toEqual([true, false]);

      // The sweep of a leaf, too, is on the door's floor only: the vault's is all that holds it.
      const inSweep = { x: 32.4, z: -2 };
      for (const [player, open] of [[inSweep, true], [below(inSweep), false]] as const) {
        world.openDoorForGuard('vault_door');
        world.updateOuterDoorTraffic([], player, []);
        expect(world.isDoorOpen('vault_door')).toBe(open);
      }
      // A guard's hold ends when he is gone, below or away.
      world.openDoorForGuard('employee_door');
      const { doorway: staffDoor } = (await import('../../src/world/doorRegistry')).doorSpec('employee_door')!;
      world.updateOuterDoorTraffic([], far, [staffDoor]);
      expect(world.isDoorOpen('employee_door')).toBe(true);
      world.updateOuterDoorTraffic([], far, [below(staffDoor)]);
      expect(world.isDoorOpen('employee_door')).toBe(false);

      // The player's own E on it, from the feet's height.
      world.toggleDoor('restroom_door');
      physics.getPlayerPosition.mockReturnValue(new THREE.Vector3(doorway.x, -4, doorway.z));
      expect(world.toggleDoor('restroom_door')).toBe(false);
      const stall = world.getStallInteriorPoint('stall_door_0');
      expect(world.getPlayerStallState(stall).insideStall).toBe(true);
      expect(world.getPlayerStallState(below(stall)).insideStall).toBe(false);
      expect(world.isInShutStall(below(stall))).toBe(false);
      const front = world.getStallDoorCenter('stall_door_0');
      expect([world.isInDoorway(front), world.isInDoorway(below(front))]).toEqual([true, false]);
    });
  });
});

describe('things in reach on two floors', () => {
  it('a jukebox is not heard through the floor', () => {
    const [{ x, z }] = JUKEBOX_SPOTS;
    expect(jukeboxesVolumeAt({ x, z }, new Set())).toBe(1);
    expect(jukeboxesVolumeAt({ x, z, floor: -1 }, new Set())).toBe(0);
  });

  it('a key held on a prop does not reach it from below', () => {
    const { stand } = OFFICE_SAFE;
    expect(inHoldReach(OFFICE_SAFE, stand)).toBe(true);
    expect(inHoldReach(OFFICE_SAFE, below(stand))).toBe(false);
    // The electrical room's are downstairs (V7).
    expect(inHoldReach(ELECTRICAL_MAIN_PANEL, ELECTRICAL_MAIN_PANEL.stand)).toBe(true);
    expect(inHoldReach(ELECTRICAL_MAIN_PANEL, { ...ELECTRICAL_MAIN_PANEL.stand, floor: 0 })).toBe(false);
    const downstairs = { ...OFFICE_SAFE, floor: -1 as const };
    expect(inHoldReach(downstairs, below(stand))).toBe(true);
    expect(inHoldReach(downstairs, stand)).toBe(false);
  });

  it('nothing is aimed at through the floor: a bin right overhead or underfoot has no prompt', () => {
    const aim = (eyeFloor: FloorId, propY: number) => {
      const world = new InteractableManager();
      const prop = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.5));
      prop.position.set(0, propY, 0);
      prop.updateMatrixWorld(true);
      world.register('manager', prop);
      const camera = new THREE.PerspectiveCamera();
      camera.position.copy(eyeAt(0, 0, eyeFloor));
      camera.lookAt(0, propY, 0.001);
      camera.updateMatrixWorld(true);
      return world.update(camera, { phase: 'pre_shift' } as never);
    };
    expect(aim(0, 0.1)?.id).toBe('manager');
    expect(aim(-1, -3.9)?.id).toBe('manager');
    // 2.45 m over his eye, within reach but for the floor.
    expect(aim(-1, 0.1)).toBeNull();
    expect(aim(0, -1)).toBeNull();
    // A lamp under the basement's ceiling is on his own floor.
    expect(aim(-1, -0.9)?.id).toBe('manager');
  });

  it('nobody sits down in, is asked out of, or gets up beside somebody of another floor', () => {
    const seat = playerSeat('security_chair_seat')!;
    const place = seat.stand[0];
    // Beside it, so that getting up there and getting up where he sat down from are not the same.
    const from = { x: place.x + 0.2, z: place.z };
    let y = -4;
    const guards: (XZ & { mode: string })[] = [];
    const bodies: XZ[] = [];
    const world = {
      getPlayerPosition: () => ({ x: from.x, y, z: from.z }),
      getStaticFloor: () => ({ blockedDisc: () => false }),
      sitPlayer: vi.fn(), standPlayer: vi.fn(),
    };
    const seating = new SeatingController({
      world: () => world, occupancy: new SeatOccupancy(), bodies: () => bodies, guards: () => guards, workers: () => [],
    });
    expect(seating.state(seat.id)).toBeNull();
    y = 0;
    expect(seating.sit(seat.id)).toBe(true);
    guards.push({ x: seat.x, z: seat.z, mode: 'visiting', floor: -1 });
    expect(seating.wanted()).toBe(false);
    bodies.push(...seat.stand.map(below));
    seating.standUp();
    expect(world.standPlayer).toHaveBeenCalledWith({ x: place.x, y: 0, z: place.z });
  });
});

describe('workers on two floors', () => {
  const DOOR = 'office_door' as const;
  const OFFICE_DOORWAY = doorSpec(DOOR)!.doorway;
  const [inside, outside] = [1, -1].map((dz) => ({ x: OFFICE_DOORWAY.x, z: OFFICE_DOORWAY.z + dz }));
  /** His nav in a world where only `canWalk` and the one shut door say what is in the way. */
  const navIn = (graph: WaypointXZ[], canWalk: (a: XZ, b: XZ) => boolean, blockingDoors: () => string[] = () => []) => {
    const open = vi.fn();
    const world = { canWalk, blockingDoors, hasLineOfSight: () => false } as unknown as InteractableManager;
    return { nav: new WorkerDoorNav(graph, world, { canOpen: () => true, isOpen: () => false, open }), open };
  };

  it('his way round the player never joins a node of another floor', () => {
    const [start, player, goal] = [{ x: -3, z: 0, floor: -1 }, { x: 0, z: 0, floor: -1 }, { x: 12, z: 0, floor: -1 }] as const;
    const route = (floor: FloorId) => {
      const near = { x: 6, z: 0, floor, neighbors: [] };
      // From where he is he sees the ring round the player only, and the goal only the near node.
      const canWalk = (a: XZ, b: XZ) => a.x < 6 && (b.x < 6 || (b.x === 6 && a !== start)) || a.x === 6;
      return navIn([near], canWalk).nav.route(start, goal, player);
    };
    expect(route(-1)?.length).toBeGreaterThan(2);
    expect(route(0)).toBeNull();
  });

  it('a shut door is not in the way of a leg right below its doorway', () => {
    const { nav } = navIn([], () => true, () => [DOOR]);
    expect(nav.clear(outside, inside)).toBe(false);
    expect(nav.clear(below(outside), below(inside))).toBe(true);
  });

  it('he opens a door on its own line only, not from below it nor on a line below', () => {
    const opens = (edge: XZ[], from: XZ, to: XZ) => {
      const graph = edge.map((p, i) => ({ ...p, neighbors: [1 - i] }));
      const { nav, open } = navIn(graph, () => true, () => [DOOR]);
      nav.doorAhead(from, to);
      return open.mock.calls.length > 0;
    };
    const edge = [outside, inside];
    expect(opens(edge, outside, inside)).toBe(true);
    expect(opens(edge, below(outside), below(inside))).toBe(false);
    expect(opens(edge, below(outside), inside)).toBe(false);
    expect(opens(edge, outside, below(inside))).toBe(false);
    expect(opens(edge.map(below), below(outside), below(inside))).toBe(false);
  });

  const site = (x: number, z: number, floor?: FloorId) => ({ x, z, yaw: 0, ...(floor ? { floor } : {}) });
  const SITES: WorkerSites = {
    cabinets: [site(6, 0, -1)], bins: [], vending: [], spills: [], fridge: site(0, 0), disposal: site(0, 0),
    restSeats: [{ seat: site(0, 0, -1), approach: { x: 1, z: 0, floor: -1 } }],
  };
  const NONE = { brokenSlots: [], bins: [], vending: [], spills: [] };
  const straight: WorkerNav = { route: (_from, to) => [{ ...to }], doorAhead: () => false };
  const start = () => {
    const brain = new WorkerBrain(() => 0);
    brain.reset(1, SITES);
    return { brain, w: brain.getAgents()[0] as WorkerAgent };
  };

  it('a worker keeps his floor from his seat to his work and back', () => {
    const { brain, w } = start();
    const floors = new Set<unknown>([w.floor]);
    let worked = false;
    for (let t = 0; t < 60; t += DT) {
      brain.step(DT, worked ? NONE : { ...NONE, brokenSlots: [0] }, straight);
      floors.add(w.floor).add(workerBody(w).floor);
      if (w.mode === 'working') worked = true;
    }
    expect(worked).toBe(true);
    expect(w.seated).toBe(true);
    expect([...floors]).toEqual([-1]);
  });

  it('works on with the player straight above where he stands', () => {
    const workingWith = (player: XZ) => {
      const { brain, w } = start();
      for (let t = 0; t < 8 && w.mode !== 'working'; t += DT) {
        brain.step(DT, { ...NONE, brokenSlots: [0] }, straight, context([], player));
      }
      return w.mode === 'working';
    };
    expect(workingWith({ x: 6, z: 0, floor: -1 })).toBe(false);
    expect(workingWith({ x: 6, z: 0 })).toBe(true);
  });

  it('a report on another floor is another place', () => {
    const { brain, w } = start();
    brain.startReport(w.id, { x: 3, z: 0, floor: -1 });
    for (let t = 0; t < 5; t += DT) brain.step(DT, NONE, straight);
    expect(brain.reportWalkDone(w.id)).toBe(true);
    brain.startReport(w.id, { x: 3, z: 0 });
    expect(brain.reportWalkDone(w.id)).toBe(false);
  });
});
