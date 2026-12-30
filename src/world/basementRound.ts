import { BASEMENT_NODES } from './basementLayout';
import type { XZ } from './floors';
import { STORAGE_MID, STORAGE_NODES } from './storageLayout';

/**
 * The beat of the basement's own guard (V7, pure): the West side's corridor and the storage hall,
 * round after round. Each point is a straight clear walk from the one before.
 */

/** A point of his round. With a `yaw` he stops there and looks that way. */
export interface RoundPoint extends XZ { yaw?: number }

/** One time round, from the corridor's North-West corner until he is back there. */
export interface BasementRound {
  /** 0 for the first of the shift. */
  number: number;
  points: readonly RoundPoint[];
  /** The point he is walking to or standing at. */
  at: number;
  /** Seconds he has looked from there, once he faces the way. */
  look: number;
  /** Seconds he has stood still for want of a way to it. */
  stuck: number;
}

/** He looks down an aisle for this long. */
export const ROUND_LOOK_SECONDS = 0.5;
/** With no way to a point for so long he goes on to the next one. */
export const ROUND_STUCK_SECONDS = 1;

const at = (x: number, z: number): XZ => ({ x, z, floor: -1 });
const [NORTH, SOUTH] = [Math.PI, 0];

const [MOUTH, SOUTH_EAST, , , SOUTH_WEST, , NORTH_WEST, , NORTH_EAST] = BASEMENT_NODES;
/** Where he turns round, the foot of the stairs before him: far enough from the electrical room's door not to hold it open. */
const BEFORE_SOUTH_STAIRS = at(3.65, MOUTH.z);
const BEFORE_WEST_STAIRS = at(NORTH_WEST.x, -18);
/** On the line of the hall's East doorway, and from where he looks up to the cage. */
const EAST_WAY_IN = at(MOUTH.x, STORAGE_MID.z);
const BEFORE_CAGE = at(-4.2, STORAGE_MID.z);
const { northLane, southLane, southWest, westDoorway, cageAisleEast, cageAisleWest, cageWestDoor, fridge } = STORAGE_NODES;

/** Where a shift finds him, and where every round begins and ends. */
export const BASEMENT_START: XZ = NORTH_WEST;

/**
 * The points of a round. Each passes both stairs and an end of every aisle: up to the West stairs,
 * by the corridor to the South ones, over the North and the South side of it in turn, and back
 * through the hall. There he crosses to the North lane by one of the four aisles between the rows,
 * or by the cage's doors, as `rng` has it, which is drawn once.
 */
export function roundPoints(number: number, rng: () => number): RoundPoint[] {
  const by = Math.min(northLane.length, Math.floor(rng() * (northLane.length + 1)));
  // He looks into the aisles he passes, and then walks down one.
  const passing = (lane: readonly XZ[], yaw: number) => [...lane].reverse().map((p) => ({ ...p, yaw }));
  return [
    BEFORE_WEST_STAIRS, NORTH_WEST, ...(number % 2 === 0 ? [NORTH_EAST] : [SOUTH_WEST, SOUTH_EAST]),
    MOUTH, BEFORE_SOUTH_STAIRS, MOUTH, EAST_WAY_IN, { ...BEFORE_CAGE, yaw: NORTH },
    ...(by === northLane.length ? [cageAisleEast, cageAisleWest, cageWestDoor, fridge] : [
      STORAGE_MID, { ...southWest, yaw: NORTH }, ...passing(southLane.slice(by + 1), NORTH), southLane[by], northLane[by],
    ]),
    ...passing(northLane.slice(0, by), SOUTH), westDoorway, NORTH_WEST,
  ];
}
