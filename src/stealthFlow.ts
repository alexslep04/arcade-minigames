import { ALL_MACHINE_IDS } from './sim/config';
import type { MachineId, Rng } from './sim/types';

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
  const markWanted = guardSees || customerWitness;
  return { markWanted, alertGuards: customerWitness && !guardSees };
}

export function pickShakedownMachine(rng: Rng): MachineId {
  const index = Math.min(ALL_MACHINE_IDS.length - 1, Math.floor(rng() * ALL_MACHINE_IDS.length));
  return ALL_MACHINE_IDS[index];
}
