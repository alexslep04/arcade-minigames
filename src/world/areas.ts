import type { PocketArea } from '../sim/crime';
import type { XZ } from './crowd';
import { inRect, type FloorId } from './floors';
import { CASINO_RESTROOM_BOUNDS } from './stallLayout';

/** XZ rectangles that decide what an NPC carries. Anything outside them is the arcade floor. */
export const CASINO_AREA = { floor: 1 as const, minX: 17, maxX: 29.2, minZ: -17.2, maxZ: 17.2 };
export const BAR_AREA = { minX: -31, maxX: -15, minZ: 2, maxZ: 23 };
const { minX, maxX, minZ, maxZ } = CASINO_RESTROOM_BOUNDS;
/** The West, South and casino restrooms. */
export const RESTROOM_AREAS = [
  { minX: -38.1, maxX: -31, minZ: -16, maxZ: -5 },
  { minX: -6.5, maxX: 4.5, minZ: 23, maxZ: 30.1 },
  { minX, maxX, minZ, maxZ },
];

export const isInCasino = (p: XZ): boolean => inRect(p, CASINO_AREA);

export function pocketAreaAt(x: number, z: number, floor?: FloorId): PocketArea {
  const inside = (r: typeof BAR_AREA) => inRect({ x, z, floor }, r);
  if (RESTROOM_AREAS.some(inside)) return 'restroom';
  if (inside(CASINO_AREA)) return 'casino';
  return inside(BAR_AREA) ? 'bar' : 'arcade';
}
