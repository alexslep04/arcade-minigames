/**
 * Pure restroom-traffic rules: stall occupancy, the outer door auto-open rule
 * and stall-visit rolls. No three.js, no DOM.
 */

import type { AnnexId } from './stallLayout';

export type StallDoorId = `${'' | 'south_'}stall_door_${0 | 1 | 2 | 3 | 4}` | `casino_stall_door_${0 | 1 | 2}`;

export const ALL_STALL_DOOR_IDS: readonly StallDoorId[] = [
  'stall_door_0', 'stall_door_1', 'stall_door_2', 'stall_door_3', 'stall_door_4',
  'south_stall_door_0', 'south_stall_door_1', 'south_stall_door_2', 'south_stall_door_3', 'south_stall_door_4',
  'casino_stall_door_0', 'casino_stall_door_1', 'casino_stall_door_2',
];

/** The annex a customers' stall is in. */
export function annexOf(id: StallDoorId): AnnexId {
  if (id.startsWith('casino_')) return 'casino';
  return id.startsWith('south_') ? 'south' : 'west';
}

/** Chance per destination pick that a customer heads for a stall. */
export const RESTROOM_VISIT_CHANCE = 0.12;
/** A customer within this distance of a doorway centre holds the outer door open. */
export const OUTER_DOOR_NPC_RADIUS_M = 2.0;
/**
 * An open outer door never closes while the player, or a security guard, is
 * this close to the doorway centre.
 */
export const OUTER_DOOR_PLAYER_CLEAR_M = 1.2;
/** An NPC never closes a stall door while the player is this close to its centre. */
export const STALL_DOOR_PLAYER_CLEAR_M = 0.9;
/** A customer leaving a stall closes its door once this far from the door centre. */
export const STALL_DOOR_NPC_CLOSE_M = 1.2;

export function rollStallSeconds(rng: () => number): number {
  return 6 + rng() * 9;
}

export function resolveOuterDoorOpen(i: {
  playerOpen: boolean;
  npcNear: boolean;
  playerInSwing: boolean;
  /** A guard in the swing holds an open door open; standing there never opens a closed one. */
  guardInSwing?: boolean;
  /** A guard opened this door and is still within OUTER_DOOR_NPC_RADIUS_M of it. */
  guardOpened?: boolean;
  currentlyOpen: boolean;
}): boolean {
  return i.playerOpen || i.npcNear || i.guardOpened === true ||
    (i.currentlyOpen && (i.playerInSwing || i.guardInSwing === true));
}

/** Tracks which NPC has reserved or is occupying each stall, and the player's stall. */
export class StallOccupancy {
  private playerStall: StallDoorId | null = null;
  private readonly holders = new Map<StallDoorId, string>();
  private readonly occupied = new Set<StallDoorId>();
  private outOfOrder: ReadonlySet<StallDoorId> = new Set();

  setPlayerStall(id: StallDoorId | null): void {
    this.playerStall = id;
  }

  isPlayerStall(id: StallDoorId): boolean {
    return id === this.playerStall;
  }

  /** Nobody new may take these stalls; whoever already holds one keeps it until they leave. */
  setOutOfOrder(ids: readonly StallDoorId[]): void {
    this.outOfOrder = new Set(ids);
  }

  /** Not reserved, not occupied, not the player's, not out of order. */
  freeStalls(): StallDoorId[] {
    return ALL_STALL_DOOR_IDS.filter(id => id !== this.playerStall && !this.holders.has(id) &&
      !this.outOfOrder.has(id));
  }

  /** One draw over the free stalls: those in `annex` if it has any, else all of them. */
  pickFree(rng: () => number, annex?: AnnexId): StallDoorId | null {
    const all = this.freeStalls();
    const there = all.filter((id) => annexOf(id) === annex);
    const free = there.length > 0 ? there : all;
    if (free.length === 0) return null;
    return free[Math.min(free.length - 1, Math.floor(rng() * free.length))];
  }

  reserve(id: StallDoorId, npcId: string): boolean {
    if (id === this.playerStall || this.holders.has(id) || this.outOfOrder.has(id)) return false;
    this.holders.set(id, npcId);
    return true;
  }

  /** Only the reserving NPC may occupy, and never the player's stall. */
  occupy(id: StallDoorId, npcId: string): boolean {
    if (id === this.playerStall || this.holders.get(id) !== npcId) return false;
    this.occupied.add(id);
    return true;
  }

  /** Clears a reservation or occupancy held by npcId. */
  release(id: StallDoorId, npcId: string): void {
    if (this.holders.get(id) !== npcId) return;
    this.holders.delete(id);
    this.occupied.delete(id);
  }

  /** Occupied by an NPC. */
  isLocked(id: StallDoorId): boolean {
    return this.occupied.has(id);
  }

  lockedIds(): ReadonlySet<StallDoorId> {
    return new Set(this.occupied);
  }

  holderOf(id: StallDoorId): string | null {
    return this.holders.get(id) ?? null;
  }
}
