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

/** Surface of the Token Tap booth tables, at z = 20.6. */
const TABLE_Y = 0.835;

const tableRow = (tableX: number, z: number) =>
  [-0.4, 0, 0.4].map((dx) => ({ x: tableX + dx, y: TABLE_Y, z }));

/** Indexed by a `collect_glasses` job's target. The west table holds two sets. */
export const GLASSES_SETS: readonly (readonly { x: number; y: number; z: number }[])[] = [
  tableRow(-27.0, 20.4),
  tableRow(-22.5, 20.45),
  tableRow(-18.0, 20.45),
  tableRow(-27.0, 20.8),
];

/** The return tray on the bar counter, clear of the taps and pint glasses. */
export const GLASSES_RETURN = { x: -27.3, y: 1.08, z: 13.65 } as const;
