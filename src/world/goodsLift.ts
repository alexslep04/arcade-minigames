import { FLOOR_Y, SLAB_BOTTOM_Y, flatDistance, floorOf, inRect, type FloorId, type FloorRect, type Place, type XZ } from './floors';

/**
 * V7 A3: the goods lift: what it does, where its parts are and which guards come running (pure: no
 * three, no rapier).
 *
 * Nobody is ever between the floors. The car's room is there on both floors, one straight above the
 * other, and shut wherever the car is not. Who rides stands in the one he got into till halfway,
 * and from then on at the same spot of the other. What he sees go by is only drawn.
 */

export const LIFT_RIDE_SECONDS = 8;
/** Each way. */
export const LIFT_DOOR_SECONDS = 1;
/** On foot from either end: this far guards hear it go. */
export const LIFT_NOISE_M = 12;
/** Who saw him this short a time before the doors shut, or before he was in the vent, saw him go. */
export const SAW_HIM_SECONDS = 2;

/** It speeds up for so long, and slows down for as long. */
const EASE_SECONDS = 1.5;
const EPS = 1e-9;

export type LiftPhase = 'open' | 'closing' | 'moving' | 'opening';

/**
 * What a step can report, one at a time, in this order over a trip:
 * `closing`: the doorway is clear, the doors begin to shut and the ride has begun;
 * `reopening`: somebody stepped in, they open again (and then `closing` comes once more);
 * `cancelled`: the power went before a ride had begun, or while the doors stood open for somebody: there is none;
 * `departed`: they are shut, a wall from now on, and the car goes;
 * `halfway`: it is on the other floor from now on, and whoever is in it;
 * `arrived`: it stands, and the doors begin to open; `opened`: anybody can pass, and see in.
 */
export type LiftEvent = 'closing' | 'reopening' | 'cancelled' | 'departed' | 'halfway' | 'arrived' | 'opened';

/** The button at each landing, and the one in the car on each floor. */
export type LiftButtonId = 'lift_call_middle' | 'lift_call_basement' | 'lift_down' | 'lift_up';

const otherFloor = (floor: FloorId): 0 | -1 => (floor === 0 ? -1 : 0);

export class GoodsLift {
  /** The worker has the car while loading or unloading the trolley. */
  loading = false;

  freight(): boolean {
    if (!this.loading) return false;
    return this.begin(otherFloor(this.car), true);
  }

  private car: 0 | -1 = 0;
  private now: LiftPhase = 'open';
  /** Where it goes, or will once its doorway is clear. */
  private bound: 0 | -1 | null = null;
  /** Into the phase. */
  private seconds = 0;
  /** From when the doors are shut till they are open: nobody passes. */
  private shut = false;
  private powerOut = false;

  /** Where the car is. Changes halfway. */
  get floor(): 0 | -1 {
    return this.car;
  }

  get phase(): LiftPhase {
    return this.now;
  }

  /** The floor it is going to, or waits to go to; null when it has nothing to do. */
  get destination(): FloorId | null {
    return this.bound;
  }

  /** From a landing. False if it is there, busy or without power. */
  call(floor: FloorId): boolean {
    return floor !== this.car && this.begin(floor);
  }

  /** From inside, to the other floor. False if it is busy or without power. */
  ride(): boolean {
    return this.begin(otherFloor(this.car));
  }

  private begin(to: FloorId, freight = false): boolean {
    if (to === 1) return false;
    if (this.loading && !freight) return false;
    if (this.now !== 'open' || this.bound !== null || this.powerOut) return false;
    this.bound = to;
    return true;
  }

  /** He was caught in it: no trip, and the doors open again. False if there is none, or they are shut already. */
  callOff(): boolean {
    if (this.bound === null || this.shut) return false;
    this.bound = null;
    if (this.now === 'closing') this.reopen();
    return true;
  }

  /** From as far as they had got. */
  private reopen(): LiftEvent {
    const left = Math.max(0, LIFT_DOOR_SECONDS - this.seconds);
    this.enter('opening', 'reopening');
    this.seconds = left;
    return 'reopening';
  }

  /**
   * Once a frame, with nobody's body in the car's doorway (`inLiftDoorway`) if `doorwayClear`. What
   * a slow frame has over goes to the next, so no event is lost. 0, or no call, while time stands still.
   */
  step(dt: number, { powerOut, doorwayClear }: { powerOut: boolean; doorwayClear: boolean }): LiftEvent | null {
    this.powerOut = powerOut;
    if (dt <= 0) return null;
    if (this.now === 'open') {
      if (this.bound === null) return null;
      if (powerOut) {
        this.bound = null;
        return 'cancelled';
      }
      return doorwayClear ? this.enter('closing', 'closing') : null;
    }
    if (this.now === 'closing' && !doorwayClear) return this.reopen();
    this.seconds += dt;
    if (this.now === 'moving') {
      if (this.car !== this.bound) {
        if (this.seconds + EPS < LIFT_RIDE_SECONDS / 2) return null;
        this.car = otherFloor(this.car);
        return 'halfway';
      }
      return this.seconds + EPS < LIFT_RIDE_SECONDS ? null : this.enter('opening', 'arrived', LIFT_RIDE_SECONDS);
    }
    if (this.seconds + EPS < LIFT_DOOR_SECONDS) return null;
    if (this.now === 'closing') {
      this.shut = true;
      return this.enter('moving', 'departed', LIFT_DOOR_SECONDS);
    }
    const arrived = this.shut;
    this.enter('open', 'opened');
    this.shut = false;
    // Opened again for somebody, it still has its trip to make.
    if (!arrived) return null;
    this.bound = null;
    return 'opened';
  }

  private enter(phase: LiftPhase, event: LiftEvent, spent = this.seconds): LiftEvent {
    this.now = phase;
    this.seconds = Math.max(0, this.seconds - spent);
    return event;
  }

  /** The doors of that floor are a wall: to bodies, to sight and to whoever would walk in. */
  doorShut(floor: FloorId): boolean {
    return floor !== this.car || this.shut;
  }

  /** How far they are open, 0 to 1. */
  openShare(floor: FloorId): number {
    if (floor !== this.car || this.now === 'moving') return 0;
    if (this.now === 'open') return 1;
    const share = Math.min(1, this.seconds / LIFT_DOOR_SECONDS);
    return this.now === 'opening' ? share : 1 - share;
  }

  /** The car's height over the basement's ground, in metres: for the eye alone. */
  get height(): number {
    const storey = FLOOR_Y[0] - FLOOR_Y[-1];
    if (this.now !== 'moving') return this.car === 0 ? storey : 0;
    const share = rideShare(this.seconds);
    return storey * (this.bound === 0 ? share : 1 - share);
  }

  /** A new shift, a restart: it stands there with its doors open. Whoever is in it is `LiftRider`'s to put out. */
  reset(floor: FloorId = 0): void {
    if (floor === 1) throw new Error("No goods lift on the casino floor");
    this.loading = false;
    this.car = floor;
    this.now = 'open';
    this.bound = null;
    this.seconds = 0;
    this.shut = false;
  }
}

/** How much of the way is behind it. */
function rideShare(seconds: number): number {
  const t = Math.min(LIFT_RIDE_SECONDS, seconds);
  const top = 1 / (LIFT_RIDE_SECONDS - EASE_SECONDS);
  const eased = (s: number) => (top * s * s) / (2 * EASE_SECONDS);
  if (t < EASE_SECONDS) return eased(t);
  if (t > LIFT_RIDE_SECONDS - EASE_SECONDS) return 1 - eased(LIFT_RIDE_SECONDS - t);
  return top * (t - EASE_SECONDS / 2);
}

/** Inside, `h` under the ceiling: too low for a jump, so no head goes through it. */
export const LIFT_CAR = { w: 2.4, d: 1.9, h: 2.5 } as const;
/** The clear doorway. */
export const LIFT_DOOR = { w: 1.8, h: 2.2 } as const;
/** The wall the doorway goes through, from the car to the landing: as thick as the building's. */
export const LIFT_WALL_M = 0.34;
/** The door hangs in that wall this far from the car: the shaft going by is drawn in front of it. */
export const LIFT_DOOR_AT_M = [0.06, 0.1] as const;
/** The other walls of the shaft, and the ceilings. */
const SHAFT_WALL_M = 0.15;
/** Nobody's middle may be nearer to the shutting door: the player's body and its skin. */
const DOOR_CLEAR_M = 0.4;
/** A landing's places, before the wall and beside each other. */
const LANDING_OUT_M = 0.75;
const LANDING_ASIDE_M = 0.9;

export interface LiftSpec {
  /** The middle of the car, seen from above. */
  readonly x: number;
  readonly z: number;
  /** The way its doorway faces, on both floors. */
  readonly faces: 'north' | 'south' | 'east' | 'west';
  /** The floors where nobody else builds its walls, the one with the doorway in it too: the basement, if not said. */
  readonly ownFront?: readonly FloorId[];
}

export const ownFronts = ({ ownFront = [-1] }: LiftSpec): readonly FloorId[] => ownFront;

/** The way out of the car, as [x, z]. */
const WAY_OUT = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] } as const;

/** The way out as a turn about the vertical: 0 is +Z, a quarter turn is +X. */
export function liftYaw({ faces }: LiftSpec): number {
  const [x, z] = WAY_OUT[faces];
  return Math.atan2(x, z);
}

/** The point `across` to the side of the doorway's middle and `out` from the car's front, in world coordinates. */
export function liftPoint({ x, z, faces }: LiftSpec, across: number, out: number): { x: number; z: number } {
  const [sin, cos] = WAY_OUT[faces];
  const ahead = LIFT_CAR.d / 2 + out;
  return { x: x + across * cos + ahead * sin, z: z - across * sin + ahead * cos };
}

function rectOf(spec: LiftSpec, across: readonly [number, number], out: readonly [number, number]): FloorRect {
  const [a, b] = [liftPoint(spec, across[0], out[0]), liftPoint(spec, across[1], out[1])];
  return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
}

/** The inside of the car, on either floor. */
export function liftCar(spec: LiftSpec): FloorRect {
  return rectOf(spec, [-LIFT_CAR.w / 2, LIFT_CAR.w / 2], [-LIFT_CAR.d, 0]);
}

/** The shut door, on either floor. */
export function liftDoor(spec: LiftSpec): FloorRect {
  return rectOf(spec, [-LIFT_DOOR.w / 2, LIFT_DOOR.w / 2], LIFT_DOOR_AT_M);
}

/** In the car's room on his floor, wherever the car is. No guard may walk to a point in it. */
export function inCar(spec: LiftSpec, p: XZ): boolean {
  return inRect(p, { ...liftCar(spec), floor: floorOf(p) });
}

/** The door of his floor would touch him if it shut. */
export function inLiftDoorway(spec: LiftSpec, { x, z }: XZ): boolean {
  const { minX, maxX, minZ, maxZ } = liftDoor(spec);
  return Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minZ - z, 0, z - maxZ)) < DOOR_CLEAR_M;
}

/** Before the middle of the doors, facing them: where a guard waits for it. */
export function liftLanding(spec: LiftSpec, floor: FloorId): Place & { floor: FloorId; yaw: number } {
  return { ...liftPoint(spec, 0, LIFT_WALL_M + LANDING_OUT_M), floor, yaw: liftYaw(spec) + Math.PI };
}

/** The places before it, the middle one first. */
export function liftLandings(spec: LiftSpec, floor: FloorId): readonly XZ[] {
  return [0, -LANDING_ASIDE_M, LANDING_ASIDE_M].map((across) => ({ ...liftPoint(spec, across, LIFT_WALL_M + LANDING_OUT_M), floor }));
}

/** A box: seen from above, and from one height to another. */
export interface LiftSolid { readonly rect: FloorRect; readonly from: number; readonly to: number }

/** Everything of the shaft that never moves: the walls round it, a ceiling over the car on each floor, and its own front walls. */
export function liftSolids(spec: LiftSpec): LiftSolid[] {
  const [w, d, t] = [LIFT_CAR.w / 2, LIFT_CAR.d, SHAFT_WALL_M];
  const top = FLOOR_Y[0] + LIFT_CAR.h + t;
  const solids: LiftSolid[] = [
    { rect: rectOf(spec, [-w - t, w + t], [-d - t, -d]), from: FLOOR_Y[-1], to: top },
    { rect: rectOf(spec, [-w - t, -w], [-d, 0]), from: FLOOR_Y[-1], to: top },
    { rect: rectOf(spec, [w, w + t], [-d, 0]), from: FLOOR_Y[-1], to: top },
  ];
  for (const floor of [0, -1] as const) {
    const y = FLOOR_Y[floor];
    solids.push({ rect: liftCar(spec), from: y + LIFT_CAR.h, to: y + LIFT_CAR.h + t });
    if (!ownFronts(spec).includes(floor)) continue;
    // In the basement up to the slab, over the room's ceiling.
    const over = floor === -1 ? SLAB_BOTTOM_Y : top;
    const [door, wall] = [LIFT_DOOR.w / 2, [0, LIFT_WALL_M] as const];
    solids.push(
      { rect: rectOf(spec, [-w - t, -door], wall), from: y, to: over },
      { rect: rectOf(spec, [door, w + t], wall), from: y, to: over },
      { rect: rectOf(spec, [-door, door], wall), from: y + LIFT_DOOR.h, to: over },
    );
  }
  return solids;
}

/** A guard as the player leaves by the lift or the vent. */
export interface LiftGuard extends XZ {
  readonly id: string;
  /** He is after the player: chasing him, looking for him, or called by an alarm. */
  readonly after: boolean;
  /** Seconds since he last saw him, 0 now, null never. */
  readonly sinceSeen: number | null;
  /** He chases him in plain sight now. */
  readonly pursuing?: boolean;
}

/** That guard runs to that floor's end, and waits there. */
export interface Errand { readonly id: string; readonly to: FloorId }

/** Metres on foot, stairs included; Infinity with no way. */
export type Walk = (from: XZ, to: XZ) => number;

export const sawHimGo = ({ sinceSeen }: LiftGuard): boolean => sinceSeen !== null && sinceSeen <= SAW_HIM_SECONDS + EPS;

const mayHear = (end: XZ, guard: LiftGuard) => flatDistance(end, guard) <= LIFT_NOISE_M + EPS;

/** Who may still hear the car leave, and how far he has to the end it goes to, if that was asked. */
export interface LiftHearer { readonly guard: LiftGuard; readonly metres: number }

/**
 * As the car leaves for `end`: who saw the player go in it makes for there at once, by the stairs,
 * for no guard rides. Those who are after nobody don't stir. The others may hear it: `guardsWhoHear`.
 *
 * A walk's search of the building is kept only till another start is asked for, and is dear: all
 * are asked from this one end here and from the other end there, a frame later, and none who is too
 * far off in a straight line.
 */
export function guardsWhoSaw(guards: readonly LiftGuard[], end: XZ, walk: Walk): { sent: readonly LiftGuard[]; others: readonly LiftHearer[] } {
  const sent: LiftGuard[] = [];
  const others: LiftHearer[] = [];
  for (const guard of guards) {
    if (!guard.after) continue;
    const saw = sawHimGo(guard);
    const metres = saw || mayHear(end, guard) ? walk(end, guard) : Infinity;
    if (saw && metres < Infinity) sent.push(guard);
    else others.push({ guard, metres });
  }
  return { sent, others };
}

/** Who of them hears it goes to the end he hears, by `walk` from the end it left. */
export function guardsWhoHear(
  others: readonly LiftHearer[], { to, ends }: { to: FloorId; ends: Readonly<Record<0 | -1, XZ>> }, walk: Walk,
): (Errand & { to: 0 | -1 })[] {
  if (to === 1) return [];
  const from = otherFloor(to);
  return others.flatMap(({ guard, metres }) => {
    const back = mayHear(ends[from], guard) ? walk(ends[from], guard) : Infinity;
    if (Math.min(metres, back) > LIFT_NOISE_M + EPS) return [];
    return [{ id: guard.id, to: metres <= back ? to : from }];
  });
}
