import { matchesAction, type KeyBindings } from '../ui/keybinds';
import type { SeatOccupancy } from './casinoSeats';
import { FLOOR_Y, distanceOnFloor, flatDistance, floorOf, placeOfFeet, sameFloor, type FloorId, type FloorMark } from './floors';
import { PLAYER_RADIUS_M } from './physics';
import { MAINTENANCE_SEAT_IDS, playerSeat, type PlayerSeat, type SeatState } from './playerSeats';

/** V6 §B: the player's own sitting down and getting up, and who else may want his seat. */

export const SIT_GLIDE_SECONDS = 0.35;
export const STAND_UP_PROMPT = '[E] Stand Up';
export const SEAT_WANTED_TOAST = "That seat's taken.";
/** A place to get up at is his only this near where he sat down from: a seat is no way across furniture. */
const STAND_REACH_M = 2.5;
/** How far back beside a seat still counts as beside it. */
const BESIDE_SEAT_M = 0.3;
/** Nobody closer than this to where he stands up: their body and his. */
const STAND_CLEAR_M = 0.7;
/** How near the seat its guard or worker is when he gets up for them. */
const GIVE_WAY_M = 1.2;

type XZ = { readonly x: number; readonly z: number; readonly floor?: FloorMark };
type XYZ = { readonly x: number; readonly y: number; readonly z: number };

/** The view on its way down to a seat. The turn comes in steps, so looking round meanwhile adds to it. */
export class SeatGlide {
  private t = 0;
  private share = 0;

  constructor(
    private readonly from: XYZ,
    private readonly to: XYZ,
    private readonly turn: { readonly yaw: number; readonly pitch: number },
  ) {}

  /** Null once he has settled. */
  step(dt: number): { x: number; y: number; z: number; yaw: number; pitch: number } | null {
    if (this.share === 1) return null;
    this.t += dt;
    const k = Math.min(1, this.t / SIT_GLIDE_SECONDS);
    const share = k * k * (3 - 2 * k);
    const more = share - this.share;
    this.share = share;
    const { from, to, turn } = this;
    return {
      x: from.x + (to.x - from.x) * share,
      y: from.y + (to.y - from.y) * share,
      z: from.z + (to.z - from.z) * share,
      yaw: turn.yaw * more,
      pitch: turn.pitch * more,
    };
  }
}

/**
 * What a key does to him in a seat: interact or a walking key gets him up, and the inventory's
 * opens its `window` once he is up. Pass fresh presses only: a key held from before he sat only repeats.
 */
export function seatedKey(bindings: KeyBindings, code: string): 'stand' | 'window' | null {
  if (matchesAction(bindings, 'inventory', code)) return 'window';
  return (['interact', 'moveForward', 'moveBack', 'moveLeft', 'moveRight'] as const)
    .some((action) => matchesAction(bindings, action, code)) ? 'stand' : null;
}

/** He is behind the seat, further than beside it or any place to get up at: nobody climbs in over the back. */
function isBehind(seat: PlayerSeat, at: XZ): boolean {
  const ahead = (p: XZ) => (p.x - seat.x) * Math.sin(seat.yaw) + (p.z - seat.z) * Math.cos(seat.yaw);
  return ahead(at) < Math.min(0, ...seat.stand.map(ahead)) - BESIDE_SEAT_M;
}

const inStep = (from: XYZ) => (place: XZ) => flatDistance(place, from) <= STAND_REACH_M;

export interface SeatingDeps {
  world(): {
    getPlayerPosition(): XYZ;
    getStaticFloor(floor?: FloorId): { blockedDisc(x: number, z: number, radius: number): boolean };
    sitPlayer(seat: PlayerSeat): void;
    standPlayer(at: XYZ): void;
  } | null;
  readonly occupancy: SeatOccupancy;
  /** Everyone's body but his. */
  bodies(): readonly XZ[];
  guards(): readonly (XZ & { readonly mode: string })[];
  workers(): readonly (XZ & { readonly seat: number | null })[];
}

export class SeatingController {
  private sat: { readonly seat: PlayerSeat; readonly from: XYZ } | null = null;

  constructor(private readonly deps: SeatingDeps) {}

  /** The seat he is in, or null on his feet. */
  get seat(): PlayerSeat | null {
    return this.sat?.seat ?? null;
  }

  /** Taken: somebody is in it or on the way to it. Null: no seat, or none he can get to from where he stands. */
  state(id: string): SeatState | null {
    const seat = playerSeat(id);
    const world = this.deps.world();
    if (!seat || !world) return null;
    const at = world.getPlayerPosition();
    if (!sameFloor(placeOfFeet(at), seat) || isBehind(seat, at) || !seat.stand.some(inStep(at))) return null;
    return this.deps.occupancy.holderOf(id) !== null || this.owners(seat).length > 0 ? 'taken' : 'free';
  }

  /** False when it is taken, or no seat of his from here. */
  sit(id: string): boolean {
    const seat = playerSeat(id);
    const world = this.deps.world();
    if (!seat || !world || this.sat || this.state(id) !== 'free') return false;
    const { x, y, z } = world.getPlayerPosition();
    this.sat = { seat, from: { x, y, z } };
    this.deps.occupancy.setPlayerSeat(id);
    world.sitPlayer(seat);
    return true;
  }

  /** Up at the free place nearest to where he sat down from, or back there. */
  standUp(): void {
    const world = this.deps.world();
    if (!this.sat || !world) return;
    const { seat, from } = this.sat;
    this.sat = null;
    this.deps.occupancy.setPlayerSeat(null);
    const floor = world.getStaticFloor(floorOf(seat));
    const bodies = this.deps.bodies();
    const free = seat.stand.filter(inStep(from)).filter((place) => !floor.blockedDisc(place.x, place.z, PLAYER_RADIUS_M) &&
      bodies.every((b) => distanceOnFloor(b, { ...place, floor: seat.floor }) >= STAND_CLEAR_M));
    // Between two as near, the first: the sort keeps their order.
    const [spot] = free.sort((a, b) => Math.round((flatDistance(a, from) - flatDistance(b, from)) * 1e6));
    world.standPlayer(spot ? { x: spot.x, y: FLOOR_Y[floorOf(seat)], z: spot.z } : from);
  }

  /** Call with every change of mode: any but sitting and Pause gets him up first. */
  enterMode(mode: string): void {
    if (mode !== 'sitting' && mode !== 'pause') this.standUp();
  }

  /** The guard or worker whose seat he is in has come for it. */
  wanted(): boolean {
    const seat = this.seat;
    return seat !== null && this.owners(seat).some((o) => distanceOnFloor(o, seat) < GIVE_WAY_M);
  }

  /** The staff in this seat of theirs, or on the way to it. */
  private owners(seat: PlayerSeat): readonly XZ[] {
    if (seat.staff === 'guard') return this.deps.guards().filter(({ mode }) => mode === 'visiting' || mode === 'monitoring');
    if (seat.staff !== 'worker') return [];
    const index = MAINTENANCE_SEAT_IDS.indexOf(seat.id);
    return this.deps.workers().filter((worker) => worker.seat === index);
  }
}
