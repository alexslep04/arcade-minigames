/** Fixed candidate positions for per-shift job props (pure data: no three, no DOM). */

export type SpillArea = 'bar' | 'restrooms' | 'snack';

/** Indexed by a `clean_spill` job's target. */
export const SPILL_SPOTS: readonly { x: number; z: number; area: SpillArea }[] = [
  { x: -23.0, z: 7.2, area: 'bar' },
  { x: -23.8, z: 12.0, area: 'bar' },
  { x: -18.8, z: 13.0, area: 'bar' },
  // Restroom hallways, outside every stall: two West, one South.
  { x: -33.4, z: -13.9, area: 'restrooms' },
  { x: -33.2, z: -8.1, area: 'restrooms' },
  { x: -3.0, z: 25.4, area: 'restrooms' },
  { x: -10.2, z: 18.6, area: 'snack' },
  { x: -0.4, z: 17.4, area: 'snack' },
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
