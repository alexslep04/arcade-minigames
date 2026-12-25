/**
 * Spec 3.8: Lucky Lounge seats customers can gamble in, and who holds them.
 * Pure: no three.js, no DOM. Randomness is injected.
 */

export interface CasinoSeatSpot {
  /** e.g. 'blackjack_seat_0', 'slots_3', 'plinko_1'. */
  id: string;
  /** The player's seat/fixture id this spot blocks (same as id). */
  interactableId: string;
  /**
   * `seat`: a casino table stool (cards in hand); `stand`: a slot or plinko
   * spot; `couch`: a low couch (Token Tap or casino); `stool`: a tall bar stool.
   */
  kind: 'seat' | 'stand' | 'couch' | 'stool';
  /** Where the NPC sits or stands, and the yaw it faces. */
  x: number;
  z: number;
  yaw: number;
  /**
   * Aisle point routed through from the nearest lounge node. For a seat it sits
   * on the aisle level with the seat's back row, so the walk along the row never
   * clips a neighbouring stool.
   */
  approach: { x: number; z: number };
  /**
   * The last point before the spot: directly behind a seat (so the final step
   * is a straight drop onto it), or the approach itself for a stand.
   */
  entry: { x: number; z: number };
}

/** Lounge aisles: west of the tables (x = 20.95) and east of them (x = 26). */
export const CASINO_WEST_AISLE_X = 20.95;
export const CASINO_EAST_AISLE_X = 26;
/** The approach x for monte_seat_1 and monte_seat_2, West of Frank's side table on the East aisle. */
export const CASINO_MONTE_APPROACH_X = 25.4;
const CASINO_TABLE_X = 23;
/** Standing spots: in front of the slot banks (x = 28.2) and the plinko boards (x = 18). */
export const CASINO_SLOT_STAND_X = 27.3;
export const CASINO_PLINKO_STAND_X = 18.9;
/** How far behind its seat (away from the table) a customer lines up. */
export const CASINO_SEAT_BACK_OFF_M = 0.8;

/**
 * A spot at (x, z) facing `yaw`. Its approach is on the west aisle for
 * anything west of the table line, else the east aisle. For a seat, pass the
 * table centre's z: the approach and entry sit 0.8 m behind the seat, away
 * from the table; a stand's approach is the aisle point at the spot's z.
 * Exception: the scene moves the approach of monte_seat_1 and monte_seat_2 to
 * CASINO_MONTE_APPROACH_X, because Frank's side table stands on the east aisle.
 */
export function createCasinoSeatSpot(
  id: string, kind: 'seat' | 'stand', x: number, z: number, yaw: number,
  tableZ = z,
): CasinoSeatSpot {
  const aisleX = x < CASINO_TABLE_X - 1e-6 ? CASINO_WEST_AISLE_X : CASINO_EAST_AISLE_X;
  const outward = kind === 'seat' ? Math.sign(z - tableZ) : 0;
  const rowZ = z + outward * CASINO_SEAT_BACK_OFF_M;
  const approach = { x: aisleX, z: rowZ };
  const entry = kind === 'seat' ? { x, z: rowZ } : { ...approach };
  return { id, interactableId: id, kind, x, z, yaw, approach, entry };
}

/** Chance a customer picking its next destination heads for a casino spot. */
export const CASINO_VISIT_CHANCE = 0.2;

/** Seeded seated-gambling session length: 20–60 s. */
export function rollGambleSeconds(rng: () => number): number {
  return 20 + rng() * 40;
}

/**
 * Same contract as StallOccupancy: an NPC reserves a free spot, occupies it on
 * arrival and releases it when it leaves. The player's seat is never free.
 */
export class SeatOccupancy {
  private playerSeat: string | null = null;
  private readonly holders = new Map<string, string>();
  private readonly occupied = new Set<string>();
  private readonly taken = new Set<string>();

  setPlayerSeat(id: string | null): void {
    this.playerSeat = id;
  }

  isPlayerSeat(id: string): boolean {
    return id === this.playerSeat;
  }

  /** A spot that is not reserved, not occupied and not the player's, or null. */
  pickFree(spots: readonly CasinoSeatSpot[], rng: () => number): CasinoSeatSpot | null {
    const free = spots.filter((spot) => spot.id !== this.playerSeat && !this.holders.has(spot.id));
    if (free.length === 0) return null;
    return free[Math.min(free.length - 1, Math.max(0, Math.floor(rng() * free.length)))];
  }

  reserve(id: string, npcId: string): boolean {
    if (id === this.playerSeat || this.holders.has(id)) return false;
    this.holders.set(id, npcId);
    return true;
  }

  /** Only the reserving NPC may occupy, and never the player's seat. */
  occupy(id: string, npcId: string): boolean {
    if (id === this.playerSeat || this.holders.get(id) !== npcId) return false;
    this.occupied.add(id);
    return true;
  }

  /** Clears a reservation or occupancy held by npcId. */
  release(id: string, npcId: string): void {
    if (this.holders.get(id) !== npcId) return;
    this.holders.delete(id);
    this.occupied.delete(id);
  }

  isOccupied(id: string): boolean {
    return this.occupied.has(id);
  }

  holderOf(id: string): string | null {
    return this.holders.get(id) ?? null;
  }

  /**
   * Seats reserved or occupied by an NPC (never the player's own). The same Set
   * is refilled on every call, so read it straight away and don't keep it.
   */
  takenIds(): ReadonlySet<string> {
    this.taken.clear();
    for (const id of this.holders.keys()) this.taken.add(id);
    return this.taken;
  }
}
