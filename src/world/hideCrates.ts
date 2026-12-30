import {
  FLOOR_Y,
  distanceOnFloor,
  flatDistance,
  nearness,
  placeOf,
  stairAt,
  type FloorId,
  type Place,
  type XZ,
} from './floors';

/**
 * V7 B: the big crates the player can hide in, and every rule about them (pure: no three, no
 * rapier). Random draws come through `rng`, as many each time whatever comes of them.
 */

export type HideCrateId = `hide_crate_${number}`;

export interface HideCrate {
  readonly id: HideCrateId;
  readonly x: number;
  readonly z: number;
  readonly floor: FloorId;
  /** The way its slit faces: 0 is +Z, a quarter turn is +X. */
  readonly yaw: number;
  /** The two places to climb out at; they are on its floor. */
  readonly stand: readonly XZ[];
}

/** `w` along the side with the slit, `h` without the lid. The lid opens up and back: leave 0.1 m behind it. */
export const HIDE_CRATE_SIZE = { w: 1.3, h: 1.2, d: 1 } as const;
/** His eye inside: just over the edge of the box, and this far before its middle. */
const EYE = { y: HIDE_CRATE_SIZE.h + 0.05, ahead: 0.2 } as const;

/** How far he can turn his head from straight ahead, to either side, up and down. */
export const CRATE_LOOK_LIMIT_RAD = (35 * Math.PI) / 180;

/** On a round of the basement a guard opens one crate this often. */
export const CRATE_ROUND_CHANCE = 1 / 3;
/** Having lost the player this near a crate, a guard opens some... */
export const CRATE_SEARCH_RADIUS_M = 8;
/** ...this many at most... */
export const CRATE_SEARCH_MAX = 3;
/** ...and passes each over this often. */
export const CRATE_SKIP_CHANCE = 1 / 3;
/** A guard who saw the player this short a time before he got in knows where he is. */
export const SEEN_BEFORE_SECONDS = 2;
/** From the knock to the lid. */
export const KNOCK_SECONDS = 1.5;
/** From inside, a guard's footsteps and his knocks are heard this far. */
export const FOOTSTEP_RANGE_M = 10;

/** Free floor is looked for this far round the crate, at points this far apart. */
const CLIMB_OUT_RADIUS_M = 6;
const CLIMB_OUT_STEP_M = 0.25;

const EPS = 1e-9;

/** The crate a guard opens on this round, or null. Two draws. */
export function crateForRound(crates: readonly HideCrate[], rng: () => number): HideCrate | null {
  const opens = rng() < CRATE_ROUND_CHANCE;
  const pick = Math.floor(rng() * crates.length);
  return opens ? crates[pick] ?? null : null;
}

/**
 * The crates a guard opens who lost the player at `lostAt`, in turn: the nearest first, going on
 * past the ones he skips. One draw for each of `crates`, near or not.
 */
export function cratesToSearch(lostAt: XZ, crates: readonly HideCrate[], rng: () => number): HideCrate[] {
  return crates
    .map((crate) => ({ crate, away: distanceOnFloor(lostAt, crate), skipped: rng() < CRATE_SKIP_CHANCE }))
    .filter(({ away, skipped }) => away <= CRATE_SEARCH_RADIUS_M + EPS && !skipped)
    .sort((a, b) => a.away - b.away)
    .slice(0, CRATE_SEARCH_MAX)
    .map(({ crate }) => crate);
}

/** A guard as the player gets into a crate. `sinceSeen`: seconds since he last saw him, 0 now, null never. */
export interface CrateWatcher extends XZ {
  readonly id: string;
  readonly sinceSeen: number | null;
}

/** Who comes to open the crate the player has just got into: who saw him last, or the nearer of two. Null if nobody knows. */
export function guardToOpen(guards: readonly CrateWatcher[], crate: HideCrate): string | null {
  const saw = guards.flatMap(({ sinceSeen, ...guard }) =>
    (sinceSeen !== null && sinceSeen <= SEEN_BEFORE_SECONDS + EPS ? [{ guard, sinceSeen }] : []));
  saw.sort((a, b) => a.sinceSeen - b.sinceSeen || nearness(crate, a.guard) - nearness(crate, b.guard));
  return saw[0]?.guard.id ?? null;
}

/** A guard at a crate: he knocks, and `KNOCK_SECONDS` later he lifts the lid. */
export class CrateOpening {
  /** Since the knock; null before it. */
  private seconds: number | null = null;
  private lifted = false;

  constructor(readonly crateId: HideCrateId, readonly guardId: string) {}

  /** Every frame from when he stands at it. Each event comes once. */
  step(dt: number): 'knock' | 'lid' | null {
    if (this.seconds === null) {
      this.seconds = 0;
      return 'knock';
    }
    this.seconds += dt;
    if (this.lifted || this.seconds + EPS < KNOCK_SECONDS) return null;
    this.lifted = true;
    return 'lid';
  }
}

/** What Security has against the player. */
export interface Hunt {
  /** The outfit he wears is wanted. */
  readonly wanted: boolean;
  readonly alarm: boolean;
  /** The deed is in his hands. */
  readonly deed: boolean;
}

export type FoundOutcome = 'caught' | 'sent_out';

/** What it means to be found in a crate: the usual catch, or no more than being sent back to work. */
export function foundOutcome({ wanted, alarm, deed }: Hunt): FoundOutcome {
  return wanted || alarm || deed ? 'caught' : 'sent_out';
}

/** How loud, in [0, 1], something at `from` is to the player in the crate. */
export function loudnessAt(crate: HideCrate, from: XZ): number {
  return Math.max(0, 1 - distanceOnFloor(crate, from) / FOOTSTEP_RANGE_M);
}

/** Which way the camera looks: at yaw 0 along -Z. */
export interface Look { readonly yaw: number; readonly pitch: number }

/** The camera's look straight out of the slit. */
export function lookAhead({ yaw }: HideCrate): Look {
  return { yaw: yaw + Math.PI, pitch: 0 };
}

const withinLimit = (angle: number): number =>
  Math.min(CRATE_LOOK_LIMIT_RAD, Math.max(-CRATE_LOOK_LIMIT_RAD, angle));

/** The look nearest to `look` that he can turn to in there; `look` itself if he can. */
export function lookThroughSlit(crate: HideCrate, look: Look): Look {
  const off = look.yaw - lookAhead(crate).yaw;
  const side = Math.atan2(Math.sin(off), Math.cos(off));
  const yaw = look.yaw + withinLimit(side) - side;
  const pitch = withinLimit(look.pitch);
  return Math.abs(yaw - look.yaw) < EPS && pitch === look.pitch ? look : { yaw, pitch };
}

/** Where his eye is in there, in the world. */
export function slitEye({ x, z, floor, yaw }: HideCrate): { x: number; y: number; z: number } {
  return { x: x + Math.sin(yaw) * EYE.ahead, y: FLOOR_Y[floor] + EYE.y, z: z + Math.cos(yaw) * EYE.ahead };
}

/** What a place to climb out at is asked. */
export interface ClimbOutFloor {
  /** Nothing built is in the way of his body there, walls and doors included. */
  isOpen(p: XZ): boolean;
  /** Nobody stands there. */
  isClear(p: XZ): boolean;
}

/**
 * Where he climbs out: at the first of its places that is free, else on the free floor nearest to
 * the crate that he could walk to from one of them, people aside. With none, at its first place.
 */
export function climbOutPlace(crate: HideCrate, floor: ClimbOutFloor): Place {
  const stand = crate.stand.map((p) => placeOf({ ...p, floor: crate.floor }));
  const isFree = (p: XZ) => floor.isOpen(p) && floor.isClear(p);
  const place = stand.find(isFree);
  if (place) return place;
  const free = stand.flatMap((from) => walkableRound(from, crate, floor.isOpen)).filter(isFree);
  free.sort((a, b) => flatDistance(a, crate) - flatDistance(b, crate));
  return free[0] ?? stand[0];
}

/** The points of a grid about `from` that open floor leads to from there, no stair among them. */
function walkableRound(from: Place, crate: HideCrate, isOpen: (p: XZ) => boolean): Place[] {
  const found: Place[] = [];
  const seen = new Set(['0,0']);
  const next: [number, number][] = [[0, 0]];
  for (const [ix, iz] of next) {
    for (const [nx, nz] of [[ix + 1, iz], [ix - 1, iz], [ix, iz + 1], [ix, iz - 1]]) {
      const key = `${nx},${nz}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const p = { ...from, x: from.x + nx * CLIMB_OUT_STEP_M, z: from.z + nz * CLIMB_OUT_STEP_M };
      if (flatDistance(p, crate) > CLIMB_OUT_RADIUS_M || stairAt(p) || !isOpen(p)) continue;
      found.push(p);
      next.push([nx, nz]);
    }
  }
  return found;
}
