import type { PocketArea } from '../sim/crime';
import { CASINO_RESTROOM_BOUNDS } from './stallLayout';

/** XZ rectangles that decide what an NPC carries. Anything outside them is the arcade floor. */
export const CASINO_AREA = { minX: 17, maxX: 29.2, minZ: -17.2, maxZ: 17.2 };
export const BAR_AREA = { minX: -31, maxX: -15, minZ: 2, maxZ: 23 };
const { minX, maxX, minZ, maxZ } = CASINO_RESTROOM_BOUNDS;
/** The West, South and casino restrooms. */
export const RESTROOM_AREAS = [
  { minX: -38.1, maxX: -31, minZ: -16, maxZ: -5 },
  { minX: -6.5, maxX: 4.5, minZ: 23, maxZ: 30.1 },
  { minX, maxX, minZ, maxZ },
];

const inRect = (x: number, z: number, r: typeof CASINO_AREA) =>
  x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;

export const isInCasino = ({ x, z }: { x: number; z: number }): boolean => inRect(x, z, CASINO_AREA);

export function pocketAreaAt(x: number, z: number): PocketArea {
  const inside = (r: typeof CASINO_AREA) => inRect(x, z, r);
  if (RESTROOM_AREAS.some(inside)) return 'restroom';
  if (inside(CASINO_AREA)) return 'casino';
  return inside(BAR_AREA) ? 'bar' : 'arcade';
}
