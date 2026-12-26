import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { XZ } from '../../src/world/crowd';
import { AREA_SPECS } from '../../src/world/doorRegistry';
import { leavesAgainst } from '../../src/world/doorWalk';
import type { DoorInteractableId } from '../../src/world/interactables';
import { DT, NO_JOBS, gap, standAt, workerArcade } from './workerArcade';

/** Workers against real doors: slow sweeps, in their own file so they run beside the rest. */

const LONG = 60_000;
const WALK_MPS = 1.6;
/** Every door a worker's walk can lead through, and the way in. */
const DOORS = [
  ['restroom_door', { x: -31, z: -10.5 }, { x: -1, z: 0 }],
  ['south_restroom_door', { x: -1, z: 23 }, { x: 0, z: 1 }],
  ['casino_restroom_door', { x: 29.17, z: -2 }, { x: 1, z: 0 }],
  ['closet_door', { x: -7.2, z: -23.25 }, { x: 0, z: -1 }],
  ['security_door', { x: 13, z: -17.5 }, { x: 1, z: 0 }],
] as const;

const OUTS = [0.45, 0.8, 1.1, 1.47];
const SIDES = [0, 0.05, 0.15, 0.25, 0.45].flatMap((side) => (side ? [side, -side] : [0]));

async function oneWorker(id: DoorInteractableId) {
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
      const at = { x: w.x, z: w.z };
      step(NO_JOBS, holders);
      // A leaf still swinging may brush him, and he may step off one resting against him, on his own side of it.
      const against = leavesAgainst(interactables, at);
      const eye = (p: XZ) => new THREE.Vector3(p.x, 0.85, p.z);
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

describe.each(DOORS)('a worker at the shut %s', (id, door, inward) => {
  it.each(['in', 'out'])('goes straight through on the way %s, however he stands and is called', async (way) => {
    const { standAlone, walk, graph, interactables, opened } = await oneWorker(id);
    const dir = way === 'in' ? inward : { x: -inward.x, z: -inward.z };
    const along = (p: XZ) => (p.x - door.x) * dir.x + (p.z - door.z) * dir.z;
    const area = AREA_SPECS.find((a) => a.bounds.some((b) => {
      const p = { x: door.x + inward.x, z: door.z + inward.z };
      return p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ;
    }))!;
    const goal: XZ = way === 'in' ? { x: area.searchPoints[0].x, z: area.searchPoints[0].z }
      : graph.filter((n) => along(n) > 0.5).sort((a, b) => gap(a, door) - gap(b, door))[0];
    const back = (p: XZ) => (along(p) < 0 ? gap(p, door) : 0);
    const bad: string[] = [];
    let trips = 0;
    for (const out of OUTS) {
      for (const side of SIDES) {
        for (const every of [0, 5, 16]) {
          const start = { x: door.x - dir.x * out - dir.z * side, z: door.z - dir.z * out + dir.x * side };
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
        const spot = { x: 0, z: 0 };
        spot[long] = hinge + Math.sign(middle[long] - hinge) * size[long] * share;
        spot[thin] = middle[thin] + face;
        // Only the leaf is in his way.
        if (!graph.some((n) => interactables.canWalk(spot, n, (d) => d === id))) continue;
        if (graph.some((n) => interactables.canWalk(spot, n))) continue;
        const w = workers.getAgents()[0];
        standAt(w, spot);
        caught++;
        const goal = graph.filter((n) => (n.x - door.x) * -inward.x + (n.z - door.z) * -inward.z > 0.5)
          .sort((a, b) => gap(a, door) - gap(b, door))[0];
        workers.startReport(w.id, goal);
        let seconds = Infinity;
        for (let frame = 0; frame < 12 / DT && seconds === Infinity; frame++) {
          const from = new THREE.Vector3(w.x, 0.85, w.z);
          workers.update(DT, NO_JOBS);
          // Out from under it, never through it.
          expect(interactables.hasLineOfSight(from, new THREE.Vector3(w.x, 0.85, w.z))).toBe(true);
          doorsStep([w]);
          if (gap(w, goal) < 0.01) seconds = frame * DT;
        }
        expect(seconds, `${share} along, ${face} off`).toBeLessThan(10);
      }
    }
    expect(caught).toBeGreaterThan(0);
  }, LONG);
});

it('reaches every place in the maintenance room and leaves it, the door shut or held open', async () => {
  const { standAlone, walk, sites, opened, world, doorsStep } = await oneWorker('closet_door');
  const lobby = { x: -7.2, z: -20 };
  const holder = { x: -7.2, z: -22.6 };
  const places: [string, XZ][] = [
    ['fridge', sites.fridge], ['disposal', sites.disposal],
    ...sites.restSeats.map((s, i): [string, XZ] => [`rest ${i}`, s.approach]),
  ];
  /** Nobody works there, but the leaf can swing open with him behind it. */
  const behindLeaf: [string, XZ][] = [
    ['the corner', { x: -5.6, z: -25.3 }], ['the pocket', { x: -5.6, z: -24.3 }], ['the hinge', { x: -6.0, z: -23.85 }],
  ];
  for (const holders of [[], [holder]]) {
    for (const [name, place] of places) {
      const p = { x: place.x, z: place.z };
      const where = `${name}, ${holders.length ? 'held open' : 'shut'}`;
      const never = () => false;
      standAlone(lobby);
      if (holders.length) {
        // Opened, and somebody keeps it so.
        const w = standAlone({ x: -7.2, z: -22 });
        expect(walk({ x: -7.2, z: -24.6 }, () => 0, never).seconds).toBeLessThan(4);
        standAt(w, lobby);
      }
      const into = walk(p, () => 0, never, holders);
      expect(into.seconds, `in to ${where}: ${into.why}`).toBeLessThan(7);
      const out = walk(lobby, () => 0, never, holders);
      expect(out.seconds, `out from ${where}: ${out.why}`).toBeLessThan(7);
    }
  }
  for (const [name, p] of behindLeaf) {
    for (const [goal, to] of [['lobby', lobby], ['fridge', sites.fridge]] as const) {
      standAt(standAlone({ x: -7.2, z: -22 }), p);
      world.openDoorForWorker('closet_door');
      for (let i = 0; i < 6; i++) doorsStep([holder], 1);
      const out = walk({ x: to.x, z: to.z }, () => 0, () => false, [holder]);
      expect(out.seconds, `from ${name} to the ${goal}: ${out.why}`).toBeLessThan(7);
    }
  }
  expect(new Set(opened)).toEqual(new Set(['closet_door']));
}, LONG);

it('a door that shuts on his way is met along its line again', async () => {
  const { standAlone, step, workers, leafOf, doorsStep, world, opened } = await oneWorker('restroom_door');
  // Straight through the open doorway, at an angle.
  const start = { x: -28.8, z: -9.75 };
  const goal = { x: -32.5, z: -11.01 };
  standAlone(start);
  world.openDoorForWorker('restroom_door');
  const holder = { x: -31, z: -10.5 };
  for (let i = 0; i < 6; i++) doorsStep([holder], 1);
  const w = workers.getAgents()[0];
  workers.startReport(w.id, goal);
  step(NO_JOBS, [holder]);
  expect(w.path).toEqual([goal]);
  expect(leafOf('restroom_door').isOpen).toBe(true);
  // The holder goes; it shuts before he gets there.
  let shut = false;
  let offLine: number | undefined;
  let at = Infinity;
  for (let i = 0; i < 12 / DT && at === Infinity; i++) {
    step(NO_JOBS);
    // He opens it from the line through its middle.
    if (opened.length) offLine ??= Math.abs(w.z - holder.z);
    shut ||= !leafOf('restroom_door').isOpen;
    if (gap(w, goal) < 0.01) at = i * DT;
  }
  expect(shut).toBe(true);
  expect(offLine).toBeLessThanOrEqual(0.1 + 1e-6);
  expect(at).toBeLessThan(8);
}, LONG);

it.each([
  ['closet_door', { x: -7.2, z: -22.6 }, [
    [{ x: -7.2, z: -24.6 }, { x: -5.15, z: -24.0 }], [{ x: -5.15, z: -24.0 }, { x: -7.2, z: -24.6 }],
    [{ x: -8.2, z: -25.2 }, { x: -5.15, z: -24.0 }], [{ x: -5.15, z: -24.0 }, { x: -8.2, z: -26.2 }],
    [{ x: -4.9, z: -26.6 }, { x: -7.2, z: -21.2 }], [{ x: -5.15, z: -24.0 }, { x: -7.2, z: -21.2 }],
  ]],
  ['restroom_door', { x: -30.4, z: -10.5 }, [
    [{ x: -32.2, z: -10.5 }, { x: -33.4, z: -13.9 }], [{ x: -32.2, z: -10.5 }, { x: -33.2, z: -8.1 }],
    [{ x: -33.4, z: -13.9 }, { x: -33.2, z: -8.1 }], [{ x: -33.2, z: -8.1 }, { x: -33.4, z: -13.9 }],
    [{ x: -33.4, z: -13.9 }, { x: -28, z: -10.5 }],
  ]],
] as const)('somebody else opens the %s: no worker walks through its leaf', async (id, opener, walks) => {
  const { standAlone, workers, world, doorsStep, leafOf } = await oneWorker(id);
  const bad: string[] = [];
  /** The leaf as it now stands, between two points on the floor? */
  const cuts = (a: XZ, b: XZ) => {
    const ray = new THREE.Raycaster(new THREE.Vector3(a.x, 0.85, a.z),
      new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize(), 0, gap(a, b));
    leafOf(id).pivot.updateWorldMatrix(true, true);
    return gap(a, b) > 1e-6 && ray.intersectObject(leafOf(id).pivot, true).length > 0;
  };
  for (const [from, to] of walks) {
    for (let opens = 0; opens < 100; opens += 3) {
      const w = standAlone(from);
      workers.startReport(w.id, to);
      let arrived = false;
      for (let frame = 0; frame < 12 / DT && !arrived; frame++) {
        if (frame === opens) world.openDoorForWorker(id);
        const at = { x: w.x, z: w.z };
        workers.update(DT, NO_JOBS);
        // The leaf may sweep over him; he never steps through it.
        if (cuts(at, w)) bad.push(`${from.x},${from.z} -> ${to.x},${to.z}, opened at ${opens}: through at ${w.x}, ${w.z}`);
        doorsStep(frame >= opens ? [w, opener] : [w]);
        arrived = gap(w, to) < 0.01;
      }
      if (!arrived) bad.push(`${from.x},${from.z} -> ${to.x},${to.z}, opened at ${opens}: stands at ${w.x}, ${w.z}`);
    }
  }
  expect(bad).toEqual([]);
}, LONG);
