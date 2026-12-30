import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { XZ } from '../../src/world/crowd';
import { AREA_SPECS } from '../../src/world/doorRegistry';
import { leavesAgainst } from '../../src/world/doorWalk';
import { SOUTH_STAIRS, WEST_STAIRS, distanceOnFloor, floorOf, groundY, inRect, placeOf, sameFloor } from '../../src/world/floors';
import type { DoorInteractableId } from '../../src/world/interactables';
import { DT, NO_JOBS, gap, standAt, workerArcade } from './workerArcade';

/** Workers against real doors. The sweeps are slow, so the test files share them out and run side by side. */

export const LONG = 60_000;
const WALK_MPS = 1.6;
/** Every door a worker's walk can lead through, and the way in. */
const DOORS = [
  ['restroom_door', { x: -31, z: -10.5 }, { x: -1, z: 0 }],
  ['south_restroom_door', { x: -1, z: 23 }, { x: 0, z: 1 }],
  ['casino_restroom_door', { x: 29.17, z: -12 }, { x: 1, z: 0 }],
  ['closet_door', { x: -7.2, z: -23.25 }, { x: 0, z: -1 }],
  ['security_door', { x: 13, z: -17.5 }, { x: 1, z: 0 }],
  ['staff_wing_door', { x: -19.5, z: -23.25 }, { x: 0, z: -1 }],
  ['office_door', { x: -22.9, z: -26.6 }, { x: 0, z: -1 }],
  ['electrical_door', { x: 2.46, z: 21.95, floor: -1 }, { x: 0, z: -1 }],
  ['south_stairs_door', { x: 9.95, z: 23.17 }, { x: 0, z: 1 }],
  ['staff_wing_west_door', { x: -28, z: -23.25 }, { x: 0, z: -1 }],
  ['west_stairs_door', { x: -29.86, z: -26.6 }, { x: 0, z: -1 }],
  ['electrical_storage_door', { x: 0.15, z: 20.95, floor: -1 }, { x: 1, z: 0 }],
  ['prize_cage_door', { x: -5.3, z: 14.65, floor: -1 }, { x: 0, z: -1 }],
  ['prize_cage_west_door', { x: -9.05, z: 13.65, floor: -1 }, { x: 1, z: 0 }],
] as const satisfies readonly (readonly [DoorInteractableId, XZ, XZ])[];

const OUTS = [0.45, 0.8, 1.1, 1.47];
const SIDES = [0, 0.05, 0.15, 0.25, 0.45].flatMap((side) => (side ? [side, -side] : [0]));

export async function oneWorker(id: DoorInteractableId) {
  const made = await workerArcade();
  const { workers, sites, interactables, step, doorsStep, settled, leafOf } = made;
  /** Shuts the door with nobody near, then stands one worker, alone, at `start`. */
  const standAlone = (start: XZ, holders: readonly XZ[] = []) => {
    workers.reset(1, sites);
    (workers.getAgents() as unknown[]).splice(1);
    const w = workers.getAgents()[0];
    standAt(w, start);
    for (let i = 0; i < 6; i++) doorsStep(holders, 1);
    expect(leafOf(id).isOpen).toBe(holders.length > 0);
    return w;
  };
  /** Seconds to `goal`, and how far he backed off from `from` on the way. `again` frames send him afresh. */
  const walk = (goal: XZ, back: (p: XZ) => number, again: (frame: number) => boolean, holders: readonly XZ[] = []) => {
    const w = workers.getAgents()[0];
    let backed = back(w);
    const from = backed;
    for (let frame = 0; frame < 14 / DT; frame++) {
      if (frame === 0 || again(frame)) {
        workers.cancelReport(w.id);
        expect(workers.startReport(w.id, goal)).toBe(true);
      }
      const at = placeOf(w);
      step(NO_JOBS, holders);
      // A leaf still swinging may brush him, and he may step off one resting against him, on his own side of it.
      const against = leavesAgainst(interactables, at);
      const eye = (p: XZ) => new THREE.Vector3(p.x, groundY(p) + 0.85, p.z);
      if (!interactables.canWalk(at, w, (door) => !settled(door) || against.includes(door)) ||
          (against.some(settled) && !interactables.hasLineOfSight(eye(at), eye(w)))) {
        return { seconds: Infinity, from, backed, why: `walked into something at ${w.x}, ${w.z}` };
      }
      backed = Math.max(backed, back(w));
      if (gap(w, goal) < 0.01) return { seconds: (frame + 1) * DT, from, backed, why: '' };
    }
    return { seconds: Infinity, from, backed, why: `stands at ${w.x}, ${w.z}` };
  };
  return { ...made, standAlone, walk };
}

/** The tests at the shut doors `ids`: straight through, both ways, and clear of an open leaf. */
export function describeWorkerDoors(ids: readonly (typeof DOORS)[number][0][]): void {
  describe.each(DOORS.filter(([door]) => ids.includes(door)))('a worker at the shut %s', (id, at, inward) => {
    const door: XZ = at;
    it.each(['in', 'out'])('goes straight through on the way %s, however he stands and is called', async (way) => {
      const { standAlone, walk, graph, interactables, opened } = await oneWorker(id);
      const dir = way === 'in' ? inward : { x: -inward.x, z: -inward.z };
      const along = (p: XZ) => (p.x - door.x) * dir.x + (p.z - door.z) * dir.z;
      const area = AREA_SPECS.find((a) => a.bounds.some((b) =>
        inRect({ x: door.x + inward.x, z: door.z + inward.z, floor: floorOf(door) }, b)))!;
      // The South stairs' corridor is not straight ahead, but down them: their first landing is.
      const [point] = [...area.searchPoints].sort((a, b) => (id === 'staff_wing_west_door' || id === 'prize_cage_west_door' ? distanceOnFloor(a, door) - distanceOnFloor(b, door) : 0));
      const goal: XZ = way === 'in' ? id === 'south_stairs_door' ? SOUTH_STAIRS.via[0] : id === 'west_stairs_door' ? WEST_STAIRS.via[0] : placeOf(point)
        : graph.filter((n) => sameFloor(n, door) && along(n) > 0.5).sort((a, b) => gap(a, door) - gap(b, door))[0];
      const back = (p: XZ) => (along(p) < 0 ? gap(p, door) : 0);
      const bad: string[] = [];
      let trips = 0;
      for (const out of OUTS) {
        for (const side of SIDES) {
          for (const every of [0, 5, 16]) {
            const start = { x: door.x - dir.x * out - dir.z * side, z: door.z - dir.z * out + dir.x * side, floor: floorOf(door) };
            if (!graph.some((n) => interactables.canWalk(start, n, (d) => d === id))) continue; // no room to stand
            standAlone(start);
            trips++;
            const { seconds, from, backed, why } = walk(goal, back, (f) => every > 0 && f % every === 0 && f < 64);
            // Straight there, a moment for the door, and a shuffle onto its line.
            if (seconds > gap(start, goal) / WALK_MPS + 1 || backed > from + 0.12) {
              bad.push(`${out} out, ${side} off, again every ${every}: ${seconds} s, ${backed} m, ${why}`);
            }
          }
        }
      }
      expect(bad).toEqual([]);
      expect(trips).toBeGreaterThan(25);
      expect(new Set(opened)).toEqual(new Set([id]));
    }, LONG);

    it('gets out from under an open leaf resting against him', async () => {
      const { standAlone, graph, interactables, leafOf, workers, world, doorsStep } = await oneWorker(id);
      let caught = 0;
      for (const share of [0.35, 0.6, 0.9, 1]) {
        for (const face of [-0.22, -0.1, 0.1, 0.22]) {
          standAlone({ x: 500, z: 500 });
          world.openDoorForWorker(id);
          for (let i = 0; i < 6; i++) doorsStep([door], 1);
          const { pivot } = leafOf(id);
          const box = new THREE.Box3().setFromObject(pivot);
          const size = box.getSize(new THREE.Vector3());
          const middle = box.getCenter(new THREE.Vector3());
          const long = size.x > size.z ? 'x' as const : 'z' as const;
          const thin = long === 'x' ? 'z' as const : 'x' as const;
          const hinge = pivot.getWorldPosition(new THREE.Vector3())[long];
          const spot = { x: 0, z: 0, floor: floorOf(door) };
          spot[long] = hinge + Math.sign(middle[long] - hinge) * size[long] * share;
          spot[thin] = middle[thin] + face;
          // Only the leaf is in his way.
          if (!graph.some((n) => interactables.canWalk(spot, n, (d) => d === id))) continue;
          if (graph.some((n) => interactables.canWalk(spot, n))) continue;
          const w = workers.getAgents()[0];
          standAt(w, spot);
          caught++;
          const goal = graph.filter((n) => sameFloor(n, door) && (n.x - door.x) * -inward.x + (n.z - door.z) * -inward.z > 0.5)
            .sort((a, b) => gap(a, door) - gap(b, door))[0];
          workers.startReport(w.id, goal);
          let seconds = Infinity;
          for (let frame = 0; frame < 12 / DT && seconds === Infinity; frame++) {
            const from = new THREE.Vector3(w.x, groundY(w) + 0.85, w.z);
            workers.update(DT, NO_JOBS);
            // Out from under it, never through it.
            expect(interactables.hasLineOfSight(from, new THREE.Vector3(w.x, groundY(w) + 0.85, w.z))).toBe(true);
            doorsStep([w]);
            if (gap(w, goal) < 0.01) seconds = frame * DT;
          }
          expect(seconds, `${share} along, ${face} off`).toBeLessThan(10);
        }
      }
      expect(caught).toBeGreaterThan(0);
    }, LONG);
  });
}
