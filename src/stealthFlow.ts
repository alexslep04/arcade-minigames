import { CLAW_MACHINE_TICKET_COST } from './sim/config';
import type { NpcPocket } from './sim/types';
import type { MachineSlotInteractableId } from './world/interactables';

/** Spec 3.2: hold `E` this long behind a customer to start a pickpocket. */
export const PICKPOCKET_HOLD_SECONDS = 0.4;

/**
 * One play of a claw, pickpocket, shakedown or wardrobe overlay. The play
 * resolves exactly once: either through `finish` (the overlay's own callback)
 * or through `forfeit` (Esc fallback, timer expiry, shift end, restart).
 * Callbacks arriving after that are dropped, so a disposed game can never
 * settle a later play.
 */
export function createStealthSession<T>(
  forfeitValue: T,
  settle: (value: T, forced: boolean) => void,
) {
  let open = true;
  const close = (value: T, forced: boolean): boolean => {
    if (!open) return false;
    open = false;
    settle(value, forced);
    return true;
  };
  return {
    get open() { return open; },
    finish: (value: T) => close(value, false),
    forfeit: () => close(forfeitValue, true),
  };
}

/**
 * Hold-to-act timer. Fires the target once the key has been held for the
 * whole duration on that same target. Firing (or cancel) latches until the
 * key is released, so one press starts at most one action.
 */
export class HoldToAct {
  private target: string | null = null;
  private elapsed = 0;
  private latched = false;

  constructor(private readonly duration = PICKPOCKET_HOLD_SECONDS) {}

  get progress(): number {
    return this.target ? Math.min(1, this.elapsed / this.duration) : 0;
  }

  update(dt: number, held: boolean, target: string | null): string | null {
    if (!held) this.latched = false;
    if (!held || this.latched || !target) {
      this.reset();
      return null;
    }
    if (target !== this.target) {
      this.target = target;
      this.elapsed = 0;
    }
    this.elapsed += dt;
    if (this.elapsed + 1e-9 < this.duration) return null;
    this.cancel();
    return target;
  }

  cancel(): void {
    this.latched = true;
    this.reset();
  }

  private reset(): void {
    this.target = null;
    this.elapsed = 0;
  }
}

/**
 * Spec 3.2 / Review Focus 4: each customer's pocket is rolled once per shift,
 * so backing out of the minigame with Esc cannot re-roll it. Clear on every
 * shift start, next shift and new run.
 */
export class PocketCache {
  private readonly pockets = new Map<string, NpcPocket>();

  pocketFor(npcId: string, roll: () => NpcPocket): NpcPocket {
    let pocket = this.pockets.get(npcId);
    if (!pocket) {
      pocket = roll();
      this.pockets.set(npcId, pocket);
    }
    return pocket;
  }

  clear(): void {
    this.pockets.clear();
  }
}

export function pickpocketPrompt(distracted: boolean): string {
  return distracted ? '[Hold E] Pickpocket (Distracted — Easier)' : '[Hold E] Pickpocket';
}

/** Spec 3.2: a red Busted zone or any witness burns the outfit and alerts Security. */
export function pickpocketOutcome(percent: number, witnessed: boolean) {
  const busted = percent === 0;
  const exposed = busted || witnessed;
  return { busted, markWanted: exposed, alertGuards: exposed };
}

/**
 * Spec 3.4: a guard with LOS keeps pursuing and the new outfit is burned; a
 * restroom customer reports it; an unseen change lets pursuit clear (the guard
 * manager drops pursuit on the wanted -> clean transition).
 */
export function stallChangeOutcome({ guardSees, customerWitness }: {
  guardSees: boolean;
  customerWitness: boolean;
}) {
  // Any witness burns the new look and reports it; security outranks a customer.
  const seen = guardSees || customerWitness;
  const seenBy: 'security' | 'customer' | null = guardSees ? 'security' : customerWitness ? 'customer' : null;
  return { markWanted: seen, alertGuards: seen, seenBy };
}

/** Spec 3.7: the escort fails as a flight beyond this distance from the guard. */
export const ESCORT_FLEE_DISTANCE_M = 6;
/** Spec 3.7: the escort fails if the cabinet is not reached (E pressed) in this time. */
export const ESCORT_TIME_LIMIT_S = 30;
/** Spec 3.7: the escorting guard stops this far from the player. */
export const ESCORT_FOLLOW_DISTANCE_M = 1.5;

/** Fleeing outranks the clock. */
export function escortStatus(i: { playerToGuardM: number; elapsedS: number }): 'walking' | 'fled' | 'timeout' {
  if (!(i.playerToGuardM <= ESCORT_FLEE_DISTANCE_M)) return 'fled';
  if (i.elapsedS > ESCORT_TIME_LIMIT_S) return 'timeout';
  return 'walking';
}

/** The slot index of a `cabinet_N` id. */
export function slotNumber(id: MachineSlotInteractableId): number {
  return Number(id.slice('cabinet_'.length));
}

/** The nearest unblocked cabinet by walking distance; ties go to the lower slot index. */
export function pickEscortCabinet(
  candidates: readonly { slotId: MachineSlotInteractableId; distance: number }[],
  blocked?: ReadonlySet<MachineSlotInteractableId>,
): MachineSlotInteractableId | null {
  let best: { slotId: MachineSlotInteractableId; distance: number } | null = null;
  for (const candidate of candidates) {
    if (!Number.isFinite(candidate.distance) || blocked?.has(candidate.slotId)) continue;
    if (!best || candidate.distance < best.distance ||
        (candidate.distance === best.distance && slotNumber(candidate.slotId) < slotNumber(best.slotId))) {
      best = candidate;
    }
  }
  return best?.slotId ?? null;
}

export function escortObjectiveText(gameName: string): string {
  return `Walk to ${gameName} — Security is watching`;
}

export function escortCabinetPrompt(record: number): string {
  return `[E] Play for Security — Beat Today's Best ${record}`;
}

export function escortBlockedToast(): string {
  return 'Security is watching — get to the machine.';
}

/**
 * Signed XZ angle from the view direction to the target: 0 dead ahead,
 * positive clockwise seen from above (to the right), in (-PI, PI]. Null when
 * the view has no horizontal direction or the target is within 5 cm.
 */
export function escortBearingRad(
  forward: { x: number; z: number },
  from: { x: number; z: number },
  to: { x: number; z: number },
): number | null {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (Math.hypot(forward.x, forward.z) < 1e-6 || Math.hypot(dx, dz) < 0.05) return null;
  // Heading measured clockwise from -Z, with +X to the right.
  const heading = (x: number, z: number) => Math.atan2(x, -z);
  let bearing = heading(dx, dz) - heading(forward.x, forward.z);
  while (bearing > Math.PI) bearing -= 2 * Math.PI;
  while (bearing <= -Math.PI) bearing += 2 * Math.PI;
  return bearing;
}

/** Spec 3.3 banner, shown for the whole shakedown game. */
export function shakedownBannerText(machineName: string, record: number): string {
  return `SECURITY SHAKEDOWN: Beat today's best of ${record} on ${machineName} — or lose half your wallet.`;
}

/** A real miss vs backing out (Esc / Forfeit button); both keep the paid tickets. */
export function clawNoPrizeMessage(forfeited: boolean): string {
  return forfeited
    ? `Prize Claw forfeited. The machine keeps your ${CLAW_MACHINE_TICKET_COST} Tickets.`
    : 'The claw slipped... no prize this time.';
}
