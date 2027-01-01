/**
 * The building's floors, one straight above the other, and the stairs between them (V7, pure: this
 * file imports nothing). A position says which floor it is on; one that doesn't is on the middle
 * floor. Every rule about two people, or a person and a thing, asks here before it compares x and z.
 */

/** 0 is the arcade, -1 the basement, 1 the casino. */
export type FloorId = -1 | 0 | 1;
/** Seen from above. A bare `THREE.Vector3` is none, for its height may be feet or eye: `placeOfFeet`, `placeOfEye`. */
export interface Place { x: number; z: number; floor?: FloorId }
export type XZ = Place;

interface OnFloor { readonly floor?: FloorId }

/** The height of each floor's ground. */
export const FLOOR_Y: Readonly<Record<FloorId, number>> = { [-1]: -4, 0: 0, 1: 5 };
/** The underside of the casino's roof, and of its stairs'. */
export const CASINO_CEILING_Y = FLOOR_Y[1] + 5;
/** The casino's slab. Its underside is the food court's ceiling. */
export const CASINO_DECK = { minX: 17, maxX: 29, minZ: -17, maxZ: 17, thickness: 0.08 } as const;
/** Above this somebody's feet are on the middle floor: halfway down the stairs. */
const HALFWAY_Y = (FLOOR_Y[0] + FLOOR_Y[-1]) / 2;

/** Up to here a thing is the basement's: above its ceiling, and a little under the middle floor's ground. */
const BASEMENT_TOP_Y = FLOOR_Y[0] - 0.4;

/** The player's eye over his feet, and the staff's and customers' too. */
export const EYE_HEIGHT_M = 1.65;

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
  /** Between the door and the first step, if one has to turn there. */
  corner?: XZ;
  /** The landings, top to bottom: at least one point, as top and bottom don't meet each other. */
  via: readonly XZ[];
  /** What `buildStairs` puts round it; none on a made-up stair. */
  well?: StairWell;
  /** What a stair up to the casino has instead. */
  shaft?: CasinoShaft;
}

/** The walls round a stair up to the casino, seen from above. Two doorways lead in: from the corridor at its foot, and from the casino on to the turn. */
export interface CasinoShaft {
  /** All of it, walls included. Neither floor's ceiling or slab goes over this. */
  block: FloorRect;
  /** Under the wall that stands over the foot, before the first step. */
  foot: FloorRect;
  /** The landing at the top, where one turns to the casino's doorway. */
  turn: FloorRect;
  /** The short wall on the landing that carries on the steps' inner side, so that one walks round its end. */
  fin: FloorRect;
  /** The doorway's width in the casino's wall. Its far side stands where a look past the fin's end from the steps meets it, and far enough from that end for two people to pass. */
  door: FloorRect;
}

/** A stair's walls, seen from above. All of `block` is solid but its flights and the two places before their ends. */
export interface StairWell {
  block: FloorRect;
  /** The middle floor's ground between its door and the first step. */
  head: FloorRect;
  /** The basement's ground before the last step, open to the room there. */
  foot: FloorRect;
  /** A lamp over each turn of the landing, not one over its middle. For one more lamp more of the floor's far lights are out before the first step, so fewer fade on the steps. */
  lampAtEachTurn?: true;
  doors: readonly StairDoor[];
}

/** A door into a stairwell. Its leaf swings in, away from the floor it leads to. */
export interface StairDoor {
  id: string;
  /** The way the wall faces the floor: `south` for one that faces North, at the South side of a room. */
  wall: 'north' | 'south' | 'east';
  floor?: FloorId;
  /** The doorway along the wall, frame included. */
  min: number;
  max: number;
  height: number;
  /** The wall's two faces, across it: the floor's side and the stairs'. */
  outside: number;
  inside: number;
  hinge: 'north' | 'south' | 'east' | 'west';
  sign: string;
  /** A fire exit: a push bar on the stairs' side and no handle on the floor's, where nobody gets it open. */
  exitOnly?: true;
  /** Heading for it this near somebody is taken to go through, if not at the usual 2.5 m. */
  followM?: number;
}

/** How far a door's frame stands out of its wall on either face, and how thick its leaf is. */
export const DOOR_FRAME_OUT_M = 0.02;
export const DOOR_LEAF_M = 0.06;

/** The shut leaf's face towards the floor, across the wall: it hangs flush with the frame on the stairs' side, so before it there is a recess. */
export const leafFace = ({ outside, inside }: StairDoor): number => inside + Math.sign(inside - outside) * (DOOR_FRAME_OUT_M - DOOR_LEAF_M);

/** Whether the point is on the stairs' side of the door's shut leaf, on whichever floor and however far from it. */
export function isBehindLeaf({ x, z }: XZ, door: StairDoor): boolean {
  return ((door.wall === 'east' ? x : z) - leafFace(door)) * Math.sign(door.inside - door.outside) >= 0;
}

/**
 * South stairs: through the South lounge's wall, down to the South, round on a landing, and back
 * North to the basement. The first step is far enough behind the door for its leaf.
 */
export const SOUTH_STAIRS: StairSpec & { well: StairWell } = {
  id: 'south_stairs',
  flights: [
    { minX: 9.15, maxX: 11.15, minZ: 25.1, maxZ: 28.1, axis: 'z', from: 0, to: -2 },
    { minX: 6.95, maxX: 11.15, minZ: 28.1, maxZ: 29.9, axis: 'x', from: -2, to: -2 },
    { minX: 6.95, maxX: 8.95, minZ: 25.1, maxZ: 28.1, axis: 'z', from: -4, to: -2 },
  ],
  // Out on the floor before its door: where he gets off.
  top: { x: 9.95, z: 21.4 },
  bottom: { x: 7.95, z: 23.6, floor: -1 },
  via: [{ x: 9.95, z: 29 }, { x: 7.95, z: 29 }],
  well: {
    block: { minX: 6.61, maxX: 11.49, minZ: 23.34, maxZ: 30.24 },
    head: { minX: 9.15, maxX: 11.15, minZ: 23.34, maxZ: 25.1 },
    foot: { minX: 6.61, maxX: 8.95, minZ: 23.34, maxZ: 25.1, floor: -1 },
    doors: [{
      // Its leaf comes to rest along the well's West wall, with no room for anybody to be caught behind it.
      id: 'south_stairs_door', wall: 'south', min: 9.2, max: 10.7, height: 2.4,
      outside: 23, inside: 23.34, hinge: 'west', sign: 'STAIRS',
    }],
  },
};

/**
 * West stairs: out of the staff hallway's West end, down to the North where the electrical room was,
 * round on a landing, and back South to the basement, under the hallway.
 */
export const WEST_STAIRS: StairSpec & { well: StairWell } = {
  id: 'west_stairs',
  flights: [
    { minX: -30.66, maxX: -28.66, minZ: -31.5, maxZ: -28.5, axis: 'z', from: -2, to: 0 },
    { minX: -30.66, maxX: -26.46, minZ: -33.3, maxZ: -31.5, axis: 'x', from: -2, to: -2 },
    { minX: -28.46, maxX: -26.46, minZ: -31.5, maxZ: -28.5, axis: 'z', from: -2, to: -4 },
  ],
  // In the hallway before its door.
  top: { x: -29.86, z: -25.4 },
  bottom: { x: -27.46, z: -25.2, floor: -1 },
  via: [{ x: -29.66, z: -32.4 }, { x: -27.46, z: -32.4 }],
  well: {
    // Its West and North walls are the staff wing's own there, and its East one the manager's office's.
    block: { minX: -31, maxX: -26.1, minZ: -33.64, maxZ: -26.7 },
    head: { minX: -30.66, maxX: -28.66, minZ: -28.5, maxZ: -26.7 },
    foot: { minX: -28.46, maxX: -26.46, minZ: -28.5, maxZ: -26.7, floor: -1 },
    doors: [{
      // Its leaf too rests along the well's West wall.
      id: 'west_stairs_door', wall: 'north', min: -30.61, max: -29.11, height: 2.4,
      outside: -26.5, inside: -26.7, hinge: 'west', sign: 'STAIRS', followM: 3.5, // as every door across the 3 m hallway
    }],
  },
};

/**
 * East stairs: through the food court's East wall by the door that takes a keycard, down to the East,
 * round on a landing, and back West to the hallway before the vault.
 */
export const EAST_STAIRS: StairSpec & { well: StairWell } = {
  id: 'east_stairs',
  flights: [
    { minX: 31.3, maxX: 34.3, minZ: -3, maxZ: -1, axis: 'x', from: 0, to: -2 },
    { minX: 34.3, maxX: 36.1, minZ: -3, maxZ: 1.2, axis: 'z', from: -2, to: -2 },
    { minX: 31.3, maxX: 34.3, minZ: -0.8, maxZ: 1.2, axis: 'x', from: -4, to: -2 },
  ],
  // In the casino, square before its door.
  top: { x: 27.6, z: -2 },
  bottom: { x: 29.8, z: 0.2, floor: -1 },
  via: [{ x: 35.2, z: -2 }, { x: 35.2, z: 0.2 }],
  well: {
    block: { minX: 29.34, maxX: 36.44, minZ: -3.34, maxZ: 1.54 },
    head: { minX: 29.34, maxX: 31.3, minZ: -3, maxZ: -1 },
    foot: { minX: 29.34, maxX: 31.3, minZ: -0.8, maxZ: 1.54, floor: -1 },
    // From its steps the whole length of the casino and the hall is in view (R23).
    lampAtEachTurn: true,
    doors: [{
      // Its leaf comes to rest along the well's North wall.
      id: 'vault_lobby_door', wall: 'east', min: -2.9, max: -1.1, height: 2.6,
      outside: 29, inside: 29.34, hinge: 'north', sign: 'VAULT',
    }],
  },
};

/**
 * Fire stairs: from the vault's passage up to the North, round on a landing, and back North to a
 * door in the arcade hall's East wall that opens from the stairs alone. They fill the strip between
 * that wall and the casino's, so one turns between the door and the first step.
 */
export const FIRE_STAIRS: StairSpec & { corner: XZ; well: StairWell } = {
  id: 'fire_stairs',
  flights: [
    { minX: 13.2, maxX: 14.9, minZ: 14, maxZ: 17, axis: 'z', from: 0, to: -2 },
    { minX: 13.2, maxX: 16.8, minZ: 17, maxZ: 18.8, axis: 'x', from: -2, to: -2 },
    { minX: 15.1, maxX: 16.8, minZ: 14, maxZ: 17, axis: 'z', from: -4, to: -2 },
  ],
  // In the hall before its door, between the two pillars.
  top: { x: 11.3, z: 13 },
  corner: { x: 14.05, z: 13 },
  bottom: { x: 15.95, z: 12.5, floor: -1 },
  via: [{ x: 14.05, z: 17.9 }, { x: 15.95, z: 17.9 }],
  well: {
    // It starts inside the hall's wall and ends inside the casino's.
    block: { minX: 13.08, maxX: 16.92, minZ: 11.9, maxZ: 19.14 },
    head: { minX: 13.08, maxX: 14.9, minZ: 12.2, maxZ: 14 },
    foot: { minX: 15.1, maxX: 16.92, minZ: 11.9, maxZ: 14, floor: -1 },
    doors: [{
      // Its leaf too rests along the well's North wall.
      id: 'fire_exit_door', wall: 'east', min: 12.25, max: 13.75, height: 2.4,
      outside: 12.82, inside: 13.18, hinge: 'north', sign: 'FIRE EXIT', exitOnly: true,
    }],
  },
};

/** No two of their flights share a point seen from above, and none lies over or under a room. */
export const STAIRS: readonly StairSpec[] = [SOUTH_STAIRS, WEST_STAIRS, EAST_STAIRS, FIRE_STAIRS];

/** How thick the walls round a stair up to the casino are. */
export const SHAFT_WALL_M = 0.1;
/** A stretch of the building on one side of the middle, `near` and `far` metres from it. */
const onSide = (side: number, near: number, far: number) =>
  side < 0 ? { minZ: -far, maxZ: -near } : { minZ: near, maxZ: far };

// Only the original four wells cut through the ground floor slab.
export const CASINO_STAIRS: readonly (StairSpec & { shaft: CasinoShaft })[] = [-1, 1].map(side => ({
  id: side < 0 ? 'casino_north' : 'casino_south',
  flights: [{ minX: 13.9, maxX: 15.9, ...onSide(side, 4, 11.5),
    axis: 'z', from: side < 0 ? 5 : 0, to: side < 0 ? 0 : 5 }],
  shaft: {
    // From the corridor's wall to the end wall behind the turn.
    block: { minX: 13.9 - SHAFT_WALL_M, maxX: CASINO_DECK.minX, ...onSide(side, 2.82, 14.8) },
    foot: { minX: 13.9, maxX: 15.9, ...onSide(side, 2.82, 4) },
    turn: { minX: 13.9, maxX: CASINO_DECK.minX, ...onSide(side, 11.5, 14.75), floor: 1 },
    fin: { minX: 15.9, maxX: 15.9 + SHAFT_WALL_M, ...onSide(side, 11.5, 13.1), floor: 1 },
    door: { minX: CASINO_DECK.minX, maxX: CASINO_DECK.minX, ...onSide(side, 11.5, 14.1), floor: 1 },
  },
  bottom: { x: 14.9, z: side * 2.5 },
  // The first lies deep in the turn, so that the straight way to the top passes between the fin and the doorway's far side.
  via: [{ x: 14.9, z: side * 14, floor: 1 }, { x: 14.9, z: side * 7.75, floor: 1 }],
  top: { x: 18, z: side * 12.6, floor: 1 },
}));
export const ALL_STAIRS = [...STAIRS, ...CASINO_STAIRS];

/** So near the edge of a flight a point is still on it, or a point worked out to be on the edge could miss it for a rounding error. */
const EDGE_M = 1e-6;

const covers = (f: Flight, { x, z }: XZ): boolean =>
  x >= f.minX - EDGE_M && x <= f.maxX + EDGE_M && z >= f.minZ - EDGE_M && z <= f.maxZ + EDGE_M;

/** The stair the point is on, landings included, whichever floor it counts as. */
export function stairAt(p: XZ, stairs: readonly StairSpec[] = ALL_STAIRS): StairSpec | null {
  // Plain loops: every distance between two people asks this twice.
  for (const stair of stairs) {
    // The casino's south flight passes above the basement escape passage.
    if (p.floor === -1 && stair.top.floor === 1) continue;
    if (p.floor === 1 && stair.bottom.floor === -1) continue;
    for (const flight of stair.flights) if (covers(flight, p)) return stair;
  }
  return null;
}

/** Whether he is on a stair, or on the turn at the head of one up to the casino: seen from both its ends. */
export function betweenFloors(p: XZ, stairs: readonly StairSpec[] = ALL_STAIRS): StairSpec | null {
  return stairAt(p, stairs) ?? stairs.find(({ shaft }) => shaft && inRect(p, shaft.turn)) ?? null;
}

/** Where he gets off the stair he is on, for somebody of that floor; null if he is on none. */
export function stairEndAt(p: XZ, floor: FloorId, stairs: readonly StairSpec[] = ALL_STAIRS): XZ | null {
  const stair = stairAt(p, stairs);
  return stair && (floor === floorOf(stair.top) ? stair.top : stair.bottom);
}

/** The way from one end of the stair to the other, by its landings. */
export const stairLine = ({ top, corner, via, bottom }: StairSpec): readonly XZ[] => [top, ...(corner ? [corner] : []), ...via, bottom];

/** The legs of a walk, and how a point lies to each: metres along it, and beside it. */
function legsOf(line: readonly XZ[], p: XZ) {
  return line.slice(1).map((to, i) => {
    const from = line[i];
    const length = flatDistance(from, to);
    const way = { x: (to.x - from.x) / length, z: (to.z - from.z) / length };
    const at = Math.min(length, Math.max(0, (p.x - from.x) * way.x + (p.z - from.z) * way.z));
    return { from, to, way, left: length - at, beside: Math.hypot(p.x - from.x - way.x * at, p.z - from.z - way.z * at) };
  });
}

const least = <T>(items: readonly T[], by: (item: T) => number): T =>
  items.reduce((best, item) => (by(item) < by(best) ? item : best));

/** Metres walked from the top along a flight, including the turns on the landings. */
export function stairMetres(p: XZ, stair: StairSpec): number {
  const legs = legsOf(stairLine(stair), p);
  const here = least(legs, leg => leg.beside);
  return legs.slice(0, legs.indexOf(here) + 1).reduce((n, leg) => n + flatDistance(leg.from, leg.to), 0) - here.left;
}

/** Going less than this much along a stair's line, or into the wall its door is in, somebody is going to neither end of it. */
const ALONG_STAIR = 0.3;
/** So near a leg of its line somebody may have come from it just now, or be turning into it. */
const ROUND_CORNER_M = 1;
/** Last seen this near a doorway and heading for it, the player went through. */
export const FOLLOW_DOOR_RADIUS_M = 2.5;
/** A heading points at a doorway when it passes this near its middle: about half a door, less a body. */
export const DOOR_AIM_M = 0.6;

/** Whether somebody before a stair's door or in its doorway goes in by it (1), out (-1) or neither (0). */
function throughStairDoor(p: XZ, heading: XZ, { wall, floor, min, max, outside, inside, followM = FOLLOW_DOOR_RADIUS_M }: StairDoor): number {
  if (!sameFloor(p, { floor })) return 0;
  const inwards = Math.sign(inside - outside);
  const [along, across, sideways, on] = wall === 'east' ? [p.z, p.x, heading.z, heading.x * inwards] : [p.x, p.z, heading.x, heading.z * inwards];
  const depth = (across - outside) * inwards;
  const wallM = Math.abs(inside - outside);
  if (depth > wallM) return 0;
  if (depth >= 0) return along >= min && along <= max && Math.abs(on) >= ALONG_STAIR ? Math.sign(on) : 0;
  const [aside, left] = [(min + max) / 2 - along, wallM / 2 - depth];
  if (on < ALONG_STAIR || Math.hypot(aside, left) > followM || Math.abs(aside * on - left * sideways) > DOOR_AIM_M) return 0;
  // Along the wall he passes near the middle too: he has to be going into it, and his line to come to it in the doorway.
  return Math.abs(aside + (depth / on) * sideways) <= DOOR_AIM_M ? 1 : 0;
}

/** Which way somebody at one of the stair's doors is going by it: down (1), up (-1) or neither (0). */
function wayByDoors(p: XZ, heading: XZ, { well }: StairSpec): number {
  for (const door of well?.doors ?? []) {
    const inwards = throughStairDoor(p, heading, door);
    // Nobody before a fire exit's leaf gets in by it.
    if (door.exitOnly && inwards > 0 && !isBehindLeaf(p, door)) continue;
    if (inwards) return floorOf(door) === 0 ? inwards : -inwards;
  }
  return 0;
}

/**
 * The end of the stair somebody on it, between it and its doors, or going through one of them, is
 * heading for, and the way he gets off there (a unit vector). Null anywhere else, or if he is going across. Round a landing it is the line he
 * follows that counts, as he goes neither up nor down there.
 */
export function stairEndAhead(p: XZ, heading: XZ, stairs: readonly StairSpec[] = ALL_STAIRS): { end: XZ; heading: XZ } | null {
  const stair = stairAt(p, stairs) ?? stairs.find(({ well }) => well && (inRect(p, well.head) || inRect(p, well.foot)));
  if (!stair) {
    for (const by of stairs) {
      const way = wayByDoors(p, heading, by);
      if (way) return stairEnd(by, way);
    }
    return null;
  }
  const legs = legsOf(stairLine(stair), p);
  const along = ({ way }: (typeof legs)[number]) => heading.x * way.x + heading.z * way.z;
  // Beside a corner two legs are as near: the one he goes along. Just round it, his heading may still be the last leg's.
  const [on] = [...legs].sort((a, b) => a.beside - b.beside);
  const near = legs.filter((leg) => (leg === on || leg.beside < ROUND_CORNER_M) && Math.abs(along(leg)) >= ALONG_STAIR);
  if (near.length === 0) return null;
  return stairEnd(stair, along(least(near, (leg) => leg.beside - Math.abs(along(leg)))));
}

/** The foot of the stair for a way down (over 0), else its top, with the way off it there. */
function stairEnd(stair: StairSpec, down: number): { end: XZ; heading: XZ } {
  const legs = legsOf(stairLine(stair), stair.top);
  if (down > 0) return { end: stair.bottom, heading: legs[legs.length - 1].way };
  const { x, z } = legs[0].way;
  return { end: stair.top, heading: { x: -x, z: -z } };
}

/** So near the end of a leg somebody has done with it. */
const CORNER_M = 0.7;

/** Solid ground lies here all along the basement, so its two sides have stairs of their own. */
const BASEMENT_DIVIDE_X = 12.6;
/** The stairs that lead to somebody's side of the basement, or all if none does. */
export function stairsTo(below: XZ, stairs: readonly StairSpec[] = ALL_STAIRS): readonly StairSpec[] {
  if (floorOf(below) === 1) return stairs.filter(s => floorOf(s.top) === 1);
  stairs = stairs.filter(s => floorOf(s.top) !== 1);
  const own = stairs.filter(({ bottom }) => bottom.x > BASEMENT_DIVIDE_X === below.x > BASEMENT_DIVIDE_X);
  return own.length > 0 ? own : stairs;
}

/**
 * Where to walk to first for something at `to`: straight there, or by the nearest stair if it is on
 * another floor, or on another side of the door of the stairs he has come up by.
 */
export function firstStop(from: XZ, to: XZ, stairs: readonly StairSpec[] = ALL_STAIRS): XZ {
  const on = stairAt(from, stairs);
  if (!on && sameFloor(from, to)) {
    const behindDoor = stairs.find(({ corner, well }) => corner && well && inRect(from, well.head) && !inRect(to, well.head));
    return behindDoor?.top ?? to;
  }
  const lines = (on ? [on] : stairsTo(floorOf(from) === 0 ? to : from, stairs)).map((stair) => (floorOf(to) >= floorOf(stair.top) ? [...stairLine(stair)].reverse() : stairLine(stair)));
  if (lines.length === 0) return to;
  const line = least(lines, ([start]) => flatDistance(start, from));
  const legs = legsOf(line, from);
  if (!on) {
    // Before its door or its first step he has come to it already, and goes on.
    const [{ left, beside, to: next }] = legs;
    // Where he turns between the door and the steps he goes on to those.
    if (beside < CORNER_M && left < CORNER_M) return legs[1].to;
    const there = beside < CORNER_M && left < flatDistance(line[0], next) - 1e-6;
    return there || flatDistance(from, line[0]) < CORNER_M ? next : line[0];
  }
  const leg = least(legs, ({ beside }) => beside);
  return ((leg.left < CORNER_M && legs[legs.indexOf(leg) + 1]) || leg).to;
}

/** The height of the ground there: a stair's, or else its floor's. */
export function groundY(p: XZ, stairs: readonly StairSpec[] = ALL_STAIRS): number {
  const flight = stairAt(p, stairs)?.flights.find((f) => covers(f, p));
  if (!flight) return FLOOR_Y[floorOf(p)];
  const { from, to } = flight;
  const [at, min, max] = flight.axis === 'x' ? [p.x, flight.minX, flight.maxX] : [p.z, flight.minZ, flight.maxZ];
  return from + ((to - from) * (Math.min(max, Math.max(min, at)) - min)) / (max - min);
}

/** The floor of somebody whose feet are at this height. */
export function floorAtY(y: number): FloorId {
  return y < HALFWAY_Y ? -1 : y >= FLOOR_Y[1] / 2 ? 1 : 0;
}

export function floorOf({ floor = 0 }: OnFloor): FloorId {
  return floor;
}

export function sameFloor(a: OnFloor, b: OnFloor): boolean {
  return floorOf(a) === floorOf(b);
}

/** No flight is steeper than this, in metres down for each along. */
export const STEEPEST_FLIGHT = 1;
/** One step's height, for somebody at the very edge of a stair. */
const STEP_Y = 0.2;

/**
 * Whether two people, or a person and a thing, can see, reach or get in the way of each other at
 * all. Every such rule comes through here, `distanceOnFloor` included.
 *
 * On a stair the floor somebody counts as says nothing: he is between the two. He meets whoever a
 * flight could lead to from where he is, on the stair or off it: all along his own flight, round
 * the landing, upstairs near its top end and downstairs near its foot. He meets nobody far over
 * his head or under his feet, be it beside the stair's deep end or on the flight that turns back
 * beside his. Off the stairs only people of one floor meet.
 */
export function floorsMeet(a: XZ, b: XZ, stairs: readonly StairSpec[] = ALL_STAIRS): boolean {
  if (!stairAt(a, stairs) && !stairAt(b, stairs)) return sameFloor(a, b);
  return Math.abs(groundY(a, stairs) - groundY(b, stairs)) <= flatDistance(a, b) * STEEPEST_FLIGHT + STEP_Y;
}

/** Metres seen from above, whatever the floors: the length of a leg, or the least any walk can be. */
export function flatDistance(a: XZ, b: XZ): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Metres in a straight line seen from above; Infinity between floors that don't meet there. */
export function distanceOnFloor(a: XZ, b: XZ, stairs: readonly StairSpec[] = ALL_STAIRS): number {
  return floorsMeet(a, b, stairs) ? flatDistance(a, b) : Infinity;
}

const place = (x: number, z: number, floor: FloorId): Place => (floor === 0 ? { x, z } : { x, z, floor });

/** A copy of a position, its floor included; the middle one goes without saying. */
export function placeOf(p: XZ): Place {
  return place(p.x, p.z, floorOf(p));
}

/** The floor somebody there counts as: on a stair by its height, whatever `p` says, so it changes halfway. */
export function floorUnderfoot(p: XZ, stairs: readonly StairSpec[] = ALL_STAIRS): FloorId {
  return stairAt(p, stairs) ? floorAtY(groundY(p, stairs)) : floorOf(p);
}

/** The point that far from `p`, on the ground he gets to by walking there: down a stair, say. */
export function shifted(p: XZ, dx: number, dz: number): Place {
  const x = p.x + dx;
  const z = p.z + dz;
  return place(x, z, floorUnderfoot({ x, z, floor: floorUnderfoot(p) }));
}

/**
 * The ground of a straight walk from `from` to `to`: its ends and, between them, where it comes to
 * another slope. Null when it ends on another floor than `to` is on, or the two don't meet at all.
 */
export function groundPath(from: XZ, to: XZ, stairs: readonly StairSpec[] = ALL_STAIRS): XZ[] | null {
  if (!floorsMeet(from, to, stairs)) return null;
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const turns: number[] = [];
  for (const { minX, maxX, minZ, maxZ } of stairs.flatMap(({ flights }) => flights)) {
    let [enter, leave] = [0, 1];
    for (const [at, d, min, max] of [[from.x, dx, minX, maxX], [from.z, dz, minZ, maxZ]]) {
      if (d === 0) {
        if (at < min || at > max) leave = -1;
        continue;
      }
      const [a, b] = [(min - at) / d, (max - at) / d];
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
    }
    if (enter < leave) turns.push(enter, leave);
  }
  const path: XZ[] = [from];
  let floor = floorUnderfoot(from, stairs);
  for (const t of turns.filter((at) => at > 0 && at < 1).sort((a, b) => a - b)) {
    const p = { x: from.x + dx * t, z: from.z + dz * t, floor };
    floor = floorUnderfoot(p, stairs);
    path.push({ ...p, floor });
  }
  if (floorUnderfoot({ x: to.x, z: to.z, floor }, stairs) !== floorUnderfoot(to, stairs)) return null;
  return [...path, to];
}

/**
 * Walks him `share` of the way to `to`: all of it (1) puts him there, on its floor. Every step of a
 * guard or a worker goes through here, so his floor changes on the stairs under him, not only at
 * the points of his route.
 */
export function walkTowards(who: Place, to: XZ, share: number): void {
  const { x, z, floor } = share === 1 ? to : shifted(who, (to.x - who.x) * share, (to.z - who.z) * share);
  who.x = x;
  who.z = z;
  who.floor = floorUnderfoot({ x, z, floor });
}

/** A rectangle of one floor, seen from above. */
export interface FloorRect { minX: number; maxX: number; minZ: number; maxZ: number; floor?: FloorId }

/** The floor a thing at this height belongs to: all of a storey, up to the next one's ground. */
export function storeyAtY(y: number): FloorId {
  return y < BASEMENT_TOP_Y ? -1 : y >= FLOOR_Y[1] ? 1 : 0;
}

/** More than any two points of the building are apart. */
const OTHER_FLOOR_M = 1000;

/** For sorting by distance: whatever the point meets comes before anything on another floor. */
export function nearness(a: XZ, b: XZ): number {
  return flatDistance(a, b) + (floorsMeet(a, b) ? 0 : OTHER_FLOOR_M);
}

export function inRect(p: XZ, r: FloorRect): boolean {
  return sameFloor(p, r) && p.x >= r.minX && p.x <= r.maxX && p.z >= r.minZ && p.z <= r.maxZ;
}

/** Where somebody is whose feet are at this point of the world. */
export function placeOfFeet(p: { x: number; y: number; z: number }): Place {
  return placeOf({ x: p.x, z: p.z, floor: floorAtY(p.y) });
}

/** Where the player is whose eye is there. */
export function placeOfEye(eye: { x: number; y: number; z: number }): Place {
  return placeOf({ x: eye.x, z: eye.z, floor: floorAtY(eye.y - EYE_HEIGHT_M) });
}

/** The eye level of somebody standing there. */
export function eyeLevelAt(p: XZ): number {
  return groundY(p) + EYE_HEIGHT_M;
}

/** A floor this little over his feet is still under him, or he would drop through it for a rounding error. */
const UNDERFOOT_M = 0.05;

/**
 * The ground under somebody who is at the height `y` there: a stair's, or else the highest floor's
 * that isn't over him. Unlike a place's floor, which changes halfway down a stair, this never lifts
 * anybody from the basement to the floor above it. The player walks, falls and lands by it.
 */
export function groundBelow(x: number, z: number, y: number, stairs: readonly StairSpec[] = ALL_STAIRS): number {
  return groundY({ x, z, floor: y < FLOOR_Y[0] - UNDERFOOT_M ? -1 : y >= FLOOR_Y[1] - UNDERFOOT_M ? 1 : 0 }, stairs);
}

/** The underside of the middle floor's slab. The basement's ceilings hang under it. */
export const SLAB_BOTTOM_Y = -0.55;

/** A slab seen from above, without the flights that go through it: the pieces that are left, whole where there is no stair. */
export function cutForStairs(slab: FloorRect, stairs: readonly StairSpec[] = STAIRS): FloorRect[] {
  return cutOut(slab, stairs.flatMap(({ flights }) => flights));
}

/** What is left of a rectangle without the holes. */
export function cutOut(whole: FloorRect, holes: readonly FloorRect[]): FloorRect[] {
  let pieces: FloorRect[] = [whole];
  for (const hole of holes) pieces = pieces.flatMap((piece) => cut(piece, hole));
  return pieces;
}

/** What is left of `r` round the hole: strips West and East of it, and between them North and South of it. */
function cut(r: FloorRect, hole: FloorRect): FloorRect[] {
  const minX = Math.max(r.minX, hole.minX);
  const maxX = Math.min(r.maxX, hole.maxX);
  const minZ = Math.max(r.minZ, hole.minZ);
  const maxZ = Math.min(r.maxZ, hole.maxZ);
  if (minX >= maxX || minZ >= maxZ) return [r];
  return [
    { ...r, maxX: minX }, { ...r, minX: maxX },
    { minX, maxX, minZ: r.minZ, maxZ: minZ }, { minX, maxX, minZ: maxZ, maxZ: r.maxZ },
  ].filter((piece) => piece.maxX - piece.minX > 1e-6 && piece.maxZ - piece.minZ > 1e-6);
}
