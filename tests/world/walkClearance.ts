import { expect } from 'vitest';
import type { CasinoSeatSpot } from '../../src/world/casinoSeats';
import {
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  isGuardOpenableDoor,
} from '../../src/world/scene';
import type { buildArcade, StaticBox } from './buildArcade';

type Point = { x: number; z: number; floor?: -1 | 0 | 1 };

/** The smallest 2D distance from the straight walk a -> b, sampled every 1 cm, to any of the boxes. */
export function walkGap(a: Pick<Point, 'x' | 'z'>, b: Pick<Point, 'x' | 'z'>, boxes: readonly StaticBox[]): number {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.01));
  let gap = Infinity;
  for (let i = 0; i <= steps; i++) {
    const x = a.x + (b.x - a.x) * (i / steps);
    const z = a.z + (b.z - a.z) * (i / steps);
    for (const s of boxes) {
      gap = Math.min(gap, Math.hypot(Math.max(0, Math.abs(x - s.x) - s.hx), Math.max(0, Math.abs(z - s.z) - s.hz)));
    }
  }
  return gap;
}

/** A customer's stops on the way to a seat: the nearest arcade node, the approach, the entry, the seat. */
export function seatWalk(spot: CasinoSeatSpot): [Point, Point, Point, Point] {
  const from = (n: Point) => Math.hypot(n.x - spot.approach.x, n.z - spot.approach.z);
  const nearest = createCustomerNavigationGraph().filter(n => (n.floor ?? 0) === (spot.floor ?? 0)).reduce((best, n) => (from(n) < from(best) ? n : best));
  const floor = spot.floor;
  return [nearest, { ...spot.approach, floor }, { ...spot.entry, floor }, spot];
}

/** Every guard edge is walkable, and every customer edge with the doors open. */
export function expectNavEdgesWalkable({ interactables, doors }: Awaited<ReturnType<typeof buildArcade>>): void {
  const guard = createGuardNavigationGraph();
  guard.forEach((node, i) => {
    for (const j of node.neighbors) {
      expect(interactables.canWalk(node, guard[j], isGuardOpenableDoor), `guard ${i} -> ${j}`).toBe(true);
    }
  });
  const swing = (angleOf: (entry: { openAngle: number }) => number) => {
    for (const entry of doors.values()) {
      entry.pivot.rotation.y = angleOf(entry);
      entry.pivot.updateMatrixWorld(true);
    }
  };
  swing((entry) => entry.openAngle);
  try {
    const customer = createCustomerNavigationGraph();
    customer.forEach((node, i) => {
      for (const j of node.neighbors) expect(interactables.canWalk(node, customer[j]), `customer ${i} -> ${j}`).toBe(true);
    });
  } finally {
    swing(() => 0);
  }
}
