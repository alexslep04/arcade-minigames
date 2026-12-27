import { matchesAction, type KeyBindings } from '../ui/keybinds';
import type { SeatOccupancy } from './casinoSeats';
import { PLAYER_RADIUS_M } from './physics';
import { MAINTENANCE_SEAT_IDS, playerSeat, type PlayerSeat } from './playerSeats';

/** V6 §B: the player's own sitting down and getting up, and who else may want his seat. */

export const SIT_GLIDE_SECONDS = 0.35;
export const STAND_UP_PROMPT = '[E] Stand Up';
export const SEAT_WANTED_TOAST = "That seat's taken.";
/** Nobody closer than this to where he stands up: their body and his. */
const STAND_CLEAR_M = 0.7;
/** How near the seat its guard or worker is when he gets up for them. */
const GIVE_WAY_M = 1.2;

type XZ = { readonly x: number; readonly z: number };
type XYZ = XZ & { readonly y: number };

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

/** Interact or a walking key gets him up. Pass fresh presses only: a key held from before he sat only repeats. */
export function standsUpOn(bindings: KeyBindings, code: string): boolean {
  return (['interact', 'moveForward', 'moveBack', 'moveLeft', 'moveRight'] as const)
    .some((action) => matchesAction(bindings, action, code));
}

export interface SeatingDeps {
  world(): {
    getPlayerPosition(): XYZ;
    getStaticFloor(): { blockedDisc(x: number, z: number, radius: number): boolean };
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

  /** Somebody is in the seat or on the way to it. */
  isTaken(id: string): boolean {
    const seat = playerSeat(id);
    return this.deps.occupancy.holderOf(id) !== null || (seat !== null && this.owners(seat).length > 0);
  }

  /** False when it is no seat, or taken. */
  sit(id: string): boolean {
    const seat = playerSeat(id);
    const world = this.deps.world();
    if (!seat || !world || this.sat || this.isTaken(id)) return false;
    const { x, y, z } = world.getPlayerPosition();
    this.sat = { seat, from: { x, y, z } };
    this.deps.occupancy.setPlayerSeat(id);
    world.sitPlayer(seat);
    return true;
  }

  /** Up at the first free place by the seat, or back where he sat down from. */
  standUp(): void {
    const world = this.deps.world();
    if (!this.sat || !world) return;
    const { seat, from } = this.sat;
    this.sat = null;
    this.deps.occupancy.setPlayerSeat(null);
    const floor = world.getStaticFloor();
    const bodies = this.deps.bodies();
    const spot = seat.stand.find(({ x, z }) => !floor.blockedDisc(x, z, PLAYER_RADIUS_M) &&
      bodies.every((b) => Math.hypot(b.x - x, b.z - z) >= STAND_CLEAR_M));
    world.standPlayer(spot ? { x: spot.x, y: 0, z: spot.z } : from);
  }

  /** Call with every change of mode: any but sitting and Pause gets him up first. */
  enterMode(mode: string): void {
    if (mode !== 'sitting' && mode !== 'pause') this.standUp();
  }

  /** The guard or worker whose seat he is in has come for it. */
  wanted(): boolean {
    const seat = this.seat;
    return seat !== null && this.owners(seat).some((o) => Math.hypot(o.x - seat.x, o.z - seat.z) < GIVE_WAY_M);
  }

  /** The staff in this seat of theirs, or on the way to it. */
  private owners(seat: PlayerSeat): readonly XZ[] {
    if (seat.staff === 'guard') return this.deps.guards().filter(({ mode }) => mode === 'visiting' || mode === 'monitoring');
    if (seat.staff !== 'worker') return [];
    const index = MAINTENANCE_SEAT_IDS.indexOf(seat.id);
    return this.deps.workers().filter((worker) => worker.seat === index);
  }
}
