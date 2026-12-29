import type { XZ } from './crowd';

/** V7: only what the drawing of the floors needs. Task 1's floors.ts replaces this file. */

/** 0 is the middle floor, -1 the basement. */
export type FloorId = -1 | 0;

/** The height of each floor's ground. */
export const FLOOR_Y: Readonly<Record<FloorId, number>> = { [-1]: -4, 0: 0 };

/** Seen from above, with the ground's height at the min and the max end of `axis`; the same at both is a landing. */
export interface Flight {
  minX: number; maxX: number; minZ: number; maxZ: number;
  axis: 'x' | 'z';
  from: number;
  to: number;
}

export interface StairSpec {
  id: string;
  flights: readonly Flight[];
  top: XZ;
  bottom: XZ;
  /** The landings, top to bottom. */
  via: readonly XZ[];
}

export const STAIRS: readonly StairSpec[] = [];

export function floorOf(p: { floor?: FloorId }): FloorId {
  return p.floor ?? 0;
}

/** The floor of somebody whose feet are at this height. */
export function floorAtY(y: number): FloorId {
  return y < (FLOOR_Y[0] + FLOOR_Y[-1]) / 2 ? -1 : 0;
}

const covers = (f: Flight, { x, z }: XZ): boolean => x >= f.minX && x <= f.maxX && z >= f.minZ && z <= f.maxZ;

export function stairAt(p: XZ, stairs: readonly StairSpec[] = STAIRS): StairSpec | null {
  return stairs.find(({ flights }) => flights.some((f) => covers(f, p))) ?? null;
}

/** The height of the ground there: a stair's, or else its floor's. */
export function groundY(p: { x: number; z: number; floor?: FloorId }, stairs: readonly StairSpec[] = STAIRS): number {
  const flight = stairAt(p, stairs)?.flights.find((f) => covers(f, p));
  if (!flight) return FLOOR_Y[floorOf(p)];
  const { from, to } = flight;
  const [at, min, max] = flight.axis === 'x' ? [p.x, flight.minX, flight.maxX] : [p.z, flight.minZ, flight.maxZ];
  return from + ((to - from) * (at - min)) / (max - min);
}
