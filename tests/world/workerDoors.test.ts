import * as THREE from 'three';
import { expect, it } from 'vitest';
import type { XZ } from '../../src/world/crowd';
import { DT, NO_JOBS, gap, standAt } from './workerArcade';
import { LONG, describeWorkerDoors, oneWorker } from './workerDoorSweep';

describeWorkerDoors(['restroom_door', 'south_restroom_door', 'casino_restroom_door', 'closet_door', 'security_door']);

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
