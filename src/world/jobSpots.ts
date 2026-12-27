/** Fixed candidate positions for per-shift job props (pure data: no three, no DOM). */

import { STALL_LOCAL, STALL_ZS, stallWorldPoint } from './stallLayout';

export type SpillArea = 'bar' | 'restrooms' | 'snack';

/** Indexed by a `clean_spill` job's target. */
export const SPILL_SPOTS: readonly { x: number; z: number; area: SpillArea }[] = [
  { x: -23.0, z: 7.2, area: 'bar' },
  { x: -23.8, z: 12.0, area: 'bar' },
  { x: -18.8, z: 13.0, area: 'bar' },
  // Restroom hallways, outside every stall: two West, one South; the casino's is last.
  { x: -33.4, z: -13.9, area: 'restrooms' },
  { x: -33.2, z: -8.1, area: 'restrooms' },
  { x: -3.0, z: 25.4, area: 'restrooms' },
  { x: -10.2, z: 18.6, area: 'snack' },
  { x: -0.4, z: 17.4, area: 'snack' },
  { x: 31.2, z: -10.5, area: 'restrooms' },
];

/** What a glass stands on: the lounge coffee table, an end of the bar counter, or a booth table. */
export type GlassPlace = 'table' | 'bar_end' | 'booth';

export interface GlassSpot {
  x: number;
  y: number;
  z: number;
  place: GlassPlace;
}

/** Top of each surface. */
const GLASS_Y: Record<GlassPlace, number> = { table: 0.45, bar_end: 1.08, booth: 0.835 };

const glassSpot = (place: GlassPlace, x: number, z: number): GlassSpot => ({ x, y: GLASS_Y[place], z, place });

/**
 * Indexed by a `collect_glasses` job's target: one layout of glasses spread over
 * the Token Tap. Layouts share no spot, and Dez's booth table (x = -27) has none.
 */
export const GLASSES_SETS: readonly (readonly GlassSpot[])[] = [
  [glassSpot('table', -27.05, 5.45), glassSpot('bar_end', -28.0, 14.35), glassSpot('booth', -22.8, 20.4)],
  [glassSpot('table', -28.1, 5.75), glassSpot('bar_end', -28.0, 9.65), glassSpot('booth', -18.3, 20.4)],
  [glassSpot('table', -27.05, 5.78), glassSpot('bar_end', -29.0, 14.35), glassSpot('booth', -17.7, 20.75)],
  [glassSpot('table', -28.1, 5.45), glassSpot('bar_end', -29.0, 9.65), glassSpot('booth', -22.2, 20.75)],
];

/**
 * Indexed by a `take_trash` job's target. `area` names the bin on the job board, so
 * each is distinct, and short enough for the job to fit the wall board's two lines.
 */
export const TRASH_BINS: readonly { x: number; z: number; area: string }[] = [
  { x: -4.2, z: -21.8, area: 'lobby' },
  { x: -29.8, z: -14.8, area: 'West Wing' },
  { x: 12.2, z: -11.5, area: 'east hall' },
  { x: -14.2, z: 3.2, area: 'west hall' },
  // Just outside the Token Tap's east archway.
  { x: -14.2, z: 14.8, area: 'near the bar' },
  { x: 18.2, z: -11.5, area: 'casino' },
];

export type VendingId = `vending_${number}`;

export interface VendingMachineSpot {
  id: VendingId;
  x: number;
  z: number;
  rotY: number;
  area: 'west' | 'snack';
  /** Where a player or worker stands to use it. */
  stand: { x: number; z: number };
}

/** The Fizz-O-Matics, indexed by a `restock_vending` job's target. */
export const VENDING_MACHINES: readonly VendingMachineSpot[] = [
  { id: 'vending_0', x: -30.2, z: -18.2, rotY: Math.PI / 2, area: 'west', stand: { x: -29.2, z: -18.2 } },
  { id: 'vending_1', x: -30.2, z: -16.6, rotY: Math.PI / 2, area: 'west', stand: { x: -29.2, z: -16.6 } },
  { id: 'vending_2', x: -30.2, z: -3.6, rotY: Math.PI / 2, area: 'west', stand: { x: -29.2, z: -3.6 } },
  { id: 'vending_3', x: -30.2, z: -2.0, rotY: Math.PI / 2, area: 'west', stand: { x: -29.2, z: -2.0 } },
  { id: 'vending_4', x: 12.1, z: 16.0, rotY: -Math.PI / 2, area: 'snack', stand: { x: 11.1, z: 16.0 } },
  { id: 'vending_5', x: 12.1, z: 17.8, rotY: -Math.PI / 2, area: 'snack', stand: { x: 11.1, z: 17.8 } },
];

/** Countertop pump bottles, indexed by a `refill_soap` job's target. */
export const SOAP_DISPENSERS: readonly { x: number; y: number; z: number; restroom: 'west' | 'south' }[] = [
  { x: -31.5, y: 0.95, z: -7.88, restroom: 'west' },
  { x: -31.5, y: 0.95, z: -6.88, restroom: 'west' },
  { x: -31.5, y: 0.95, z: -5.88, restroom: 'west' },
  { x: 1.62, y: 0.95, z: 23.5, restroom: 'south' },
  { x: 2.62, y: 0.95, z: 23.5, restroom: 'south' },
  { x: 3.62, y: 0.95, z: 23.5, restroom: 'south' },
];

export interface ToiletSpot {
  x: number;
  z: number;
  restroom: 'west' | 'south';
  /** Stall index within its restroom. */
  stall: number;
}

/** Indexed by an `unclog_toilet` job's target, in `ALL_STALL_DOOR_IDS` order. */
export const TOILET_SPOTS: readonly ToiletSpot[] = (['west', 'south'] as const).flatMap((restroom) =>
  STALL_ZS.map((_, stall) => ({
    ...stallWorldPoint(stall, restroom === 'south', STALL_LOCAL.toiletZ), restroom, stall,
  })));

/** The Token Tap jukebox; `frontZ` is its front face. */
export const JUKEBOX_SPOT = { x: -22.4, z: 2.5, frontZ: 2.81 } as const;
