import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../../src/sim/engine';
import { AssetRegistry, clearCabinetScreenUpdaters, clearLiveScreenTextures } from '../../src/world/assets';
import { AREA_SPECS, DOOR_SPECS, doorSpec, followAreas } from '../../src/world/doorRegistry';
import type { CrowdContext } from '../../src/world/crowd';
import type { DoorInteractableId } from '../../src/world/interactables';
import { createGuardNavigationGraph, isGuardOpenableDoor } from '../../src/world/scene';
import { GUARD_FACE_TURN_RATE, GUARD_LOOK_TURN_RATE } from '../../src/world/guardSearch';
import { BASEMENT_GUARD_ID, SecurityGuardManager, type GuardDoorControl } from '../../src/world/securityGuards';
import { distanceOnFloor, floorOf, groundY, placeOf, sameFloor, type XZ } from '../../src/world/floors';
import { buildArcade } from './buildArcade';
import { createMock2dDocument } from './mock2d';
import { rememberWalks } from './rememberWalks';

/** Guards in the real arcade, and the sweep of its doors. The sweep is slow, so two test files share it. */

export const DT = 1 / 32;
/** Where nobody sees the player. */
export const HIDDEN = new THREE.Vector3(1000, 1.65, 1000);
const LONG = 120_000;

const assets = { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry;

/** Moves every guard but the first far off the fixture, facing away from it. The basement's own, who has tests of his own, goes home for the day. */
export function parkOthers(guards: SecurityGuardManager) {
  const all = guards.getAgents() as unknown as { id: string }[];
  all.splice(0, all.length, ...all.filter(({ id }) => id !== BASEMENT_GUARD_ID));
  guards.getAgents().slice(1).forEach((g, i) => Object.assign(g, { x: 1000 + i * 10, z: -1000 }));
}

/** Only the first guard is left, for speed: the parked ones plan their way back in every few frames, and never find one. */
export function leaveOne(guards: SecurityGuardManager) {
  (guards.getAgents() as unknown[]).splice(1);
}

/** One guard at `start`, the real doors and the follow areas. The others are far away. `more`: what else the guards ask of the game. */
export async function guardArcade(start: XZ, more: Partial<GuardDoorControl> = {}, basementRng?: () => number) {
  const mockDoc = createMock2dDocument();
  const { interactables, world, populated, staticBoxes, physics } = await buildArcade();
  rememberWalks(interactables);
  // The mock canvases record every draw call, and nobody looks at the screens.
  clearCabinetScreenUpdaters();
  clearLiveScreenTextures();
  mockDoc.restore();
  const state = createInitialState(() => .5);
  const opened: DoorInteractableId[] = [];
  const nodes = createGuardNavigationGraph();
  const caught = vi.fn();
  /** Every time a guard starts after the player, with his shout. */
  const shouts = vi.fn();
  const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, interactables, caught, shouts, {
    canOpen: isGuardOpenableDoor,
    isOpen: id => world.isDoorOpen(id),
    open: id => { opened.push(id); world.openDoorForGuard(id); },
    inShutStall: point => world.isInShutStall(point),
    ...more,
  }, () => .37, basementRng);
  guards.setSearchAreas(followAreas());
  parkOthers(guards);
  const guard = guards.getAgents()[0];
  Object.assign(guard, start);
  const step = (player: THREE.Vector3, wanted: boolean, holders: { x: number; z: number }[] = [], crowd?: CrowdContext) => {
    const from = placeOf(guard);
    guards.update(DT, player, wanted, crowd);
    // Whatever he does, he walks where a body fits.
    if (!interactables.canWalk(from, guard)) expect.fail(`he walked through something at ${guard.x}, ${guard.z}`);
    world.updateOuterDoorTraffic([], { x: 0, z: 0 }, [...guards.getAgents(), ...holders], DT);
    world.update(DT, state);
  };
  /** Searches until he patrols again: what he looked at, and for how long from the first point on. */
  const search = (points: readonly { x: number; z: number; yaw: number }[], holders: { x: number; z: number }[] = []) => {
    const looked: number[] = [];
    let seconds = 0;
    for (let i = 0; i < 30 / DT && guard.mode === 'investigating'; i++) {
      const { x, z, yaw } = guard;
      step(HIDDEN, true, holders);
      const at = points.findIndex(p => Math.hypot(p.x - guard.x, p.z - guard.z) < 1e-6);
      if (at >= 0 || seconds) seconds += DT;
      expect(world.getPlayerStallState(guard).insideStall).toBe(false);
      if (at < 0 || x !== guard.x || z !== guard.z || guard.mode !== 'investigating') continue;
      if (looked[looked.length - 1] !== at) looked.push(at);
      // He stands there turning on the spot, never still and never in a jerk.
      if (guard.lastKnownPlayerPos === points[at]) {
        const turned = Math.abs(guard.yaw - yaw) / DT;
        expect(turned).toBeGreaterThan(GUARD_LOOK_TURN_RATE - 1e-9);
        expect(turned).toBeLessThan(GUARD_FACE_TURN_RATE + 1e-9);
      }
    }
    return { looked, seconds };
  };
  return { guards, guard, world, interactables, opened, caught, shouts, step, search, nodes,
    anchors: populated.cabinetAnchors, staticBoxes, physics };
}

/** The same arcade as good as new, without building it again: every door shut, and the first guard alone at `start`, with nothing on his mind. */
export function startAgain(arcade: Awaited<ReturnType<typeof guardArcade>>, start: XZ, yaw = 0): void {
  const { guards, guard, world, opened, caught, shouts } = arcade;
  guards.reset(1);
  leaveOne(guards);
  Object.assign(guard, guards.getAgents()[0], { floor: floorOf(start), yaw }, placeOf(start));
  (guards.getAgents() as unknown[])[0] = guard;
  world.closeStaffDoors();
  // The public ones shut by themselves, with nobody near.
  const state = createInitialState(() => .5);
  for (let i = 0; i < 20 && DOOR_SPECS.some(({ id, access }) => access !== 'stall' && world.isDoorOpen(id as DoorInteractableId)); i++) {
    world.updateOuterDoorTraffic([], { x: 500, z: 500 }, [], 1);
    world.update(1, state);
  }
  opened.length = 0;
  caught.mockClear();
  shouts.mockClear();
}

/** Every door but the stalls', and the way in through it. */
export const DOORS = [
  ['restroom_door', { x: -31, z: -10.5 }, { x: -1, z: 0 }],
  ['south_restroom_door', { x: -1, z: 23 }, { x: 0, z: 1 }],
  ['casino_restroom_door', { x: 29.17, z: -12 }, { x: 1, z: 0 }],
  ['closet_door', { x: -7.2, z: -23.25 }, { x: 0, z: -1 }],
  ['employee_door', { x: -12.65, z: -23.25 }, { x: 0, z: -1 }],
  ['employee_restroom_door', { x: -15.3, z: -28.77 }, { x: 0, z: -1 }],
  ['security_door', { x: 13, z: -17.5 }, { x: 1, z: 0 }],
  ['staff_wing_door', { x: -19.5, z: -23.25 }, { x: 0, z: -1 }],
  ['office_door', { x: -22.9, z: -26.6 }, { x: 0, z: -1 }],
  ['electrical_door', { x: 2.46, z: 21.95, floor: -1 }, { x: 0, z: -1 }],
  ['vault_lobby_door', { x: 29.17, z: -2 }, { x: 1, z: 0 }],
  ['vault_door', { x: 31.4, z: 6.5, floor: -1 }, { x: 1, z: 0 }],
  ['south_stairs_door', { x: 9.95, z: 23.17 }, { x: 0, z: 1 }],
  ['staff_wing_west_door', { x: -28, z: -23.25 }, { x: 0, z: -1 }],
  ['west_stairs_door', { x: -29.86, z: -26.6 }, { x: 0, z: -1 }],
  ['electrical_storage_door', { x: 0.15, z: 20.95, floor: -1 }, { x: 1, z: 0 }],
  ['fire_exit_door', { x: 13, z: 13 }, { x: 1, z: 0 }],
  ['break_room_wing_door', { x: -17.35, z: -27.65 }, { x: 1, z: 0 }],
  ['prize_cage_door', { x: -5.3, z: 14.65, floor: -1 }, { x: 0, z: -1 }],
  ['prize_cage_west_door', { x: -9.05, z: 13.65, floor: -1 }, { x: 1, z: 0 }],
] as const satisfies readonly (readonly [DoorInteractableId, XZ, XZ])[];

/** One guard alone, for speed, and one door that `shutDoor` swings home. */
async function oneDoor(id: DoorInteractableId) {
  const made = await guardArcade({ x: 500, z: 500 });
  const { guards, guard, world } = made;
  (guards.getAgents() as unknown[]).splice(1);
  const state = createInitialState(() => .5);
  const leaf = (world as unknown as { doors: Map<string, { pivot: THREE.Object3D }> }).doors.get(id)!.pivot;
  const shut = leaf.rotation.y;
  const settle = (staff: { x: number; z: number }[]) => {
    for (let i = 0; i < 6; i++) {
      world.updateOuterDoorTraffic([], { x: 0, z: 0 }, staff, 1);
      world.update(1, state);
    }
  };
  /** The door shuts with nobody near, and the guard is put at `start` with nothing on his mind. */
  const shutDoor = (start: XZ) => {
    guards.reset(1);
    (guards.getAgents() as unknown[]).splice(1);
    const fresh = guards.getAgents()[0];
    Object.assign(guard, fresh, { x: 500, z: 500 });
    (guards.getAgents() as unknown[])[0] = guard;
    settle([]);
    expect(world.isDoorOpen(id)).toBe(false);
    expect(leaf.rotation.y).toBeCloseTo(shut, 6);
    Object.assign(guard, { floor: 0 }, start);
  };
  return { ...made, state, leaf, settle, shutDoor };
}

/** Past the door on the way `dir`: the area's first search point, or the node before the door. */
function pastDoor(door: XZ, dir: { x: number; z: number }, inward: { x: number; z: number }) {
  const area = AREA_SPECS.find(a => DOOR_SPECS.some(d => d.area === a.id && Math.hypot(d.doorway.x - door.x, d.doorway.z - door.z) < .01))!;
  // An area with two doors is searched from the one he comes in by.
  if (dir === inward) return [...area.searchPoints].sort((a, b) => (DOOR_SPECS.filter(d => d.area === area.id).length > 1 ? distanceOnFloor(a, door) - distanceOnFloor(b, door) : 0))[0];
  return createGuardNavigationGraph().filter(n => sameFloor(n, door) && (n.x - door.x) * dir.x + (n.z - door.z) * dir.z > .5)
    .sort((a, b) => Math.hypot(a.x - door.x, a.z - door.z) - Math.hypot(b.x - door.x, b.z - door.z))[0];
}

/** The nodes at most 5 links from the one nearest the door: not those of a room that only shares a wall with it. */
function nodesNear(nodes: ReturnType<typeof createGuardNavigationGraph>, door: XZ): Set<number> {
  // On the doors' floor: there may be a corridor right under one.
  const from = (i: number) => distanceOnFloor(nodes[i], door);
  let ring = [nodes.reduce((best, _, i) => (from(i) < from(best) ? i : best), 0)];
  const near = new Set(ring);
  for (let link = 0; link < 5; link++) {
    ring = ring.flatMap(i => nodes[i].neighbors).filter(i => !near.has(i));
    for (const i of ring) near.add(i);
  }
  return near;
}

/** Seconds until the guard, sent from `start`, is at `goal`; the frames in `calls` report it again. */
async function doorTrips(id: DoorInteractableId, door: XZ, dir: { x: number; z: number }) {
  const made = await oneDoor(id);
  const { guards, guard, interactables, step, nodes, shutDoor } = made;
  const trip = (start: XZ, goal: XZ, calls: (frame: number) => boolean) => {
    shutDoor(start);
    if (!nodes.some(n => interactables.canWalk(start, n))) return null; // no room to stand
    const from = Math.hypot(start.x - door.x, start.z - door.z);
    let backed = from;
    for (let frame = 0; frame < 6 / DT; frame++) {
      if (frame === 0 || calls(frame)) guards.investigateAt(goal, 1);
      step(HIDDEN, true);
      const before = (guard.x - door.x) * dir.x + (guard.z - door.z) * dir.z < 0;
      if (before) backed = Math.max(backed, Math.hypot(guard.x - door.x, guard.z - door.z));
      if (Math.hypot(guard.x - goal.x, guard.z - goal.z) < .01) return { seconds: (frame + 1) * DT, from, backed };
    }
    return { seconds: Infinity, from, backed };
  };
  return { ...made, trip };
}

const OUTS = [.45, .8, 1.1, 1.47];
const SIDES = [0, .05, .15, .2, .25, .29, .45].flatMap(side => side ? [side, -side] : [0]);
const CALLS: [string, (frame: number) => boolean][] = [
  ['once', () => false],
  ['again at frame 5', f => f === 5],
  ['every 1 s', f => f % 32 === 0],
  ['every 0.5 s', f => f % 16 === 0],
];

/** The tests at the shut doors `ids`: straight through, both ways, and clear of an open leaf. */
export function describeShutDoors(ids: readonly (typeof DOORS)[number][0][]): void {
  describe.each(DOORS.filter(([door]) => ids.includes(door)))('at the shut %s', (id, at, inward) => {
    const door: XZ = at;
    // Nobody gets in by a fire exit that is shut (vaultSide.test.ts).
    const ways = doorSpec(id)!.access === 'exit' ? ['out'] : ['in', 'out'];
    it.each(ways)('a guard goes straight through on the way %s, however he stands and is called', async way => {
      const dir = way === 'in' ? inward : { x: -inward.x, z: -inward.z };
      const goal = pastDoor(door, way === 'in' ? inward : dir, inward);
      const { trip, guards, nodes } = await doorTrips(id, door, dir);
      if (way === 'out') guards.setSearchAreas([]); // the report is of a player outside
      const backOff = .02;
      // The way through the South stairs' door goes on down them and along a passage, 23 m of it; by the West one's over the landing, 2.2 m.
      const more = id === 'south_stairs_door' ? 3 : id === 'west_stairs_door' && way === 'in' ? 0.5 : 0;
      const bad: string[] = [];
      let trips = 0;
      for (const out of OUTS) {
        for (const side of SIDES) {
          for (const [name, calls] of CALLS) {
            const start = { x: door.x - dir.x * out - dir.z * side, z: door.z - dir.z * out + dir.x * side, floor: floorOf(door) };
            const result = trip(start, goal, calls);
            if (!result) continue;
            trips++;
            if (result.backed > result.from + backOff || result.seconds >= 2 + more) {
              bad.push(`${out} out, ${side} off, ${name}: ${result.seconds} s, ${result.backed} m`);
            }
          }
        }
      }
      // From the nodes nearby, called again on the way.
      const near = nodesNear(nodes, door);
      for (const start of nodes.filter((n, i) => near.has(i) && sameFloor(n, door) && Math.hypot(n.x - door.x, n.z - door.z) < 5 &&
        (n.x - door.x) * dir.x + (n.z - door.z) * dir.z < -.3)) {
        for (let again = 1; again <= 21; again += 4) {
          const result = trip(start, goal, f => f === again);
          // From the corridor behind the cage's East wall he goes all the way round the shelves, 23 m.
          const round = id === 'prize_cage_door' && start.x > -3 ? 1 : 0;
          if (result && result.seconds >= 3 + more + round) bad.push(`node ${start.x}, ${start.z}, again at frame ${again}: ${result.seconds} s`);
        }
      }
      expect(bad).toEqual([]);
      expect(trips).toBeGreaterThan(50);
    }, LONG);

    it.each(['patrolling', 'investigating'])('%s, a guard caught in the way of the open leaf steps clear by himself', async mode => {
      const { guards, guard, world, interactables, nodes, leaf, state, settle, shutDoor, opened } = await oneDoor(id);
      let caught = 0;
      for (const along of [.35, .6, .9, 1]) {
        for (const face of [-.22, -.1, .1, .22]) {
          shutDoor({ x: 500, z: 500 });
          world.openDoorForGuard(id);
          settle([door]); // somebody in the doorway holds it
          const box = new THREE.Box3().setFromObject(leaf);
          const size = box.getSize(new THREE.Vector3());
          const middle = box.getCenter(new THREE.Vector3());
          const long = size.x > size.z ? 'x' as const : 'z' as const;
          const thin = long === 'x' ? 'z' as const : 'x' as const;
          // From the hinge outward.
          const hinge = leaf.getWorldPosition(new THREE.Vector3())[long];
          const spot = { x: 0, z: 0, floor: floorOf(door) };
          spot[long] = hinge + Math.sign(middle[long] - hinge) * size[long] * along;
          spot[thin] = middle[thin] + face;
          // Only the leaf is in his way.
          if (!nodes.some(n => interactables.canWalk(spot, n, d => d === id))) continue;
          if (nodes.some(n => interactables.canWalk(spot, n))) continue;
          Object.assign(guard, spot);
          if (mode === 'investigating') guards.investigateAt(pastDoor(door, inward, inward), 1);
          caught++;
          let moved = 0;
          let free = Infinity;
          for (let frame = 0; frame < 8 / DT; frame++) {
            const from = new THREE.Vector3(guard.x, groundY(guard) + .85, guard.z);
            guards.update(DT, HIDDEN, true);
            // Out from under it, never through it.
            expect(interactables.hasLineOfSight(from, new THREE.Vector3(guard.x, groundY(guard) + .85, guard.z))).toBe(true);
            world.updateOuterDoorTraffic([], { x: 0, z: 0 }, [guard], DT);
            world.update(DT, state);
            moved = Math.max(moved, Math.hypot(guard.x - spot.x, guard.z - spot.z));
            if (free === Infinity && nodes.some(n => interactables.canWalk(guard, n))) free = frame * DT;
          }
          const label = `${along} along, ${face} off`;
          expect(free, label).toBeLessThan(2.5);
          expect(moved, label).toBeGreaterThan(1); // and he goes about his duty
        }
      }
      expect(caught).toBeGreaterThan(0);
      expect(opened.some(d => d.includes('stall'))).toBe(false);
    }, LONG);
  });
}
