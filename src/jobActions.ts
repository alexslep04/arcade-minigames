/**
 * The player's side of the arcade jobs: the work key (F), the repair puzzle,
 * unjam completions, the mop, jukebox, plunger, power panel and trash bag holds,
 * and fetching and handing in glasses, crates, soap refills, prize boxes and ticket rolls.
 * None of it is witness-checked: doing the assigned job is an alibi.
 */
import { workTargetFor, type WorkTarget } from './cabinetActions';
import {
  JUKEBOX_REPAIR_HOLD_SECONDS,
  LOCAL_PLAYER_ID,
  RESTORE_POWER_HOLD_SECONDS,
  STOCKROOM_BOXES_PER_JOB,
  TRASH_PULL_HOLD_SECONDS,
  UNCLOG_HOLD_SECONDS,
} from './sim/config';
import {
  glassBlockedReason,
  handsFullReason,
  heldItem,
  isJobItemFetched,
  JOB_ITEM_KIND,
  missingRequirement,
  prizeBoxesDelivered,
  type GatedAction,
  type ItemJobType,
} from './sim/equipment';
import { canLoadTicketRoll, glassesReadyJob, glassPickJob, isLegitimateAction, jobRewardCents, type PanelTarget } from './sim/jobs';
import type { Action, GameState, Rng, ShiftJob } from './sim/types';
import {
  HoldToAct,
  jobCompletionToast,
  REPAIR_ABANDONED_TOAST,
  SPILL_HOLD_SECONDS,
  TOO_FAR_TOAST,
  type StealthOverlay,
} from './stealthFlow';
import { WiringPuzzle } from './ui/wiringPuzzle';
import { ELECTRICAL_MAIN_PANEL } from './world/basementLayout';
import type { XZ } from './world/crowd';
import {
  isGlassId,
  isMachineSlotId,
  isSpillId,
  isToiletId,
  isTrashBinId,
  parseGlassId,
  parseSoapDispenserId,
  parseTrashBinId,
} from './world/interactables';
import { inHoldReach } from './world/staffWingLayout';
import { parseVendingId } from './world/vendingMachines';

/** What each work target needs in hand. */
const gateOf = ({ kind }: WorkTarget): GatedAction => (kind === 'restore_power' ? 'restore' : kind);

const JOB_TYPE = { repair: 'repair', unjam: 'unjam_claw' } as const;

/** Where each fetched item is taken from, and what taking it says. */
const SUPPLIES: Readonly<Record<string, { job: ItemJobType; toast: string }>> = {
  maintenance_fridge: { job: 'restock_vending', toast: 'Took a drinks crate.' },
  soap_shelf: { job: 'refill_soap', toast: 'Took a soap refill.' },
  stockroom_boxes: { job: 'restock_stockroom', toast: 'Took a prize box.' },
  bottle_shelf: { job: 'restock_bar', toast: 'Took a bottle crate.' },
  ticket_roll_shelf: { job: 'load_ticket_rolls', toast: 'Took a ticket roll.' },
};

export interface JobActionDeps {
  getState(): GameState;
  applyAction(action: Action): GameState;
  toast(message: string, durationMs?: number): void;
  sound: { playCoinInsert(): void; playUiClick(): void; playLose(): void };
  /** Shuffles the repair puzzle's terminals. */
  rng: Rng;
  playerPosition(): XZ;
  /** Opens the repair puzzle as a stealth session, so shift end and restart forfeit it. */
  openWiring(
    build: (finish: (solved: boolean) => void) => StealthOverlay,
    resolve: (solved: boolean, forced: boolean) => void,
  ): void;
  /** Takes that glass off its table; false when it is not there to take. */
  pickGlass(set: number, index: number): boolean;
}

export class JobActions {
  /** The work key's holds, by what they do. */
  private readonly workHolds = {
    mop: new HoldToAct(SPILL_HOLD_SECONDS),
    jukebox: new HoldToAct(JUKEBOX_REPAIR_HOLD_SECONDS),
    plunge: new HoldToAct(UNCLOG_HOLD_SECONDS),
    restore_power: new HoldToAct(RESTORE_POWER_HOLD_SECONDS),
  };
  private readonly trashHold = new HoldToAct(TRASH_PULL_HOLD_SECONDS);

  constructor(private readonly deps: JobActionDeps) {}

  get holdProgress(): number {
    return Math.max(...this.holds().map((hold) => hold.progress));
  }

  cancel(): void {
    for (const hold of this.holds()) hold.cancel();
  }

  private holds(): HoldToAct[] {
    return [...Object.values(this.workHolds), this.trashHold];
  }

  openRepair(slot: number): void {
    this.deps.openWiring(
      (finish) => new WiringPuzzle(this.deps.rng, finish),
      (solved, forced) => {
        // A forced close is the shift ending or a restart: nothing to report.
        if (forced) return;
        if (solved) this.complete('repair', { kind: 'cabinet', slot });
        else this.deps.toast(REPAIR_ABANDONED_TOAST, 3000);
      },
    );
  }

  /**
   * `F` on a job target. A missing tool, or the power panel out of reach, is
   * toasted and nothing happens; a repair opens the puzzle. The rest are holds:
   * true means one may fill while `F` stays down.
   */
  work(target: WorkTarget): boolean {
    const staff = this.deps.getState().players[LOCAL_PLAYER_ID]?.staff;
    if (this.deps.getState().phase !== 'shift' || !staff) return false;
    const missing = missingRequirement(staff, gateOf(target)) ?? (this.inReach(target) ? null : TOO_FAR_TOAST);
    if (missing) {
      this.deps.sound.playLose();
      this.deps.toast(missing, 2500);
      return false;
    }
    if (target.kind !== 'repair') return true;
    this.openRepair(target.slot);
    return false;
  }

  /** A finished repair or unjam; silently dropped if the job has since closed. */
  complete(kind: keyof typeof JOB_TYPE, target: PanelTarget): void {
    const index = target.kind === 'cabinet' ? target.slot : target.claw;
    const { jobs } = this.deps.getState();
    if (!isLegitimateAction(jobs, kind, index)) return;
    const job = this.openJob((j) => j.type === JOB_TYPE[kind] && j.target === index);
    if (job) this.finishJob(job);
  }

  /**
   * `E` on a job prop or supply (nothing happens on one that takes a hold), on
   * the bartender with a full set of glasses or a bottle crate, on a SOLD OUT
   * Fizz-O-Matic with a crate, the Prize Counter with a prize box or a marked
   * cabinet with a ticket roll. False leaves the press to the caller, as does a
   * cabinet a customer is playing (`busy`), which the caller refuses.
   */
  interact(hitId: string, busy = false): boolean {
    if (hitId === 'bartender') return this.handOverGlasses() || this.deliver('restock_bar', 0);
    if (isMachineSlotId(hitId)) return !busy && this.loadTicketRoll(Number(hitId.slice('cabinet_'.length)));
    const machine = parseVendingId(hitId);
    if (machine !== null) return this.deliver('restock_vending', machine);
    if (hitId === 'prize_counter') return this.deliver('restock_stockroom', 0);
    const supply = SUPPLIES[hitId];
    if (supply) {
      const job = this.openJob((j) => j.type === supply.job && !isJobItemFetched(j));
      if (job) this.takeItem(job, supply.toast);
      return true;
    }
    if (hitId === 'garbage_disposal') {
      this.dumpTrash();
      return true;
    }
    const dispenser = parseSoapDispenserId(hitId);
    if (dispenser !== null) {
      this.deliver('refill_soap', dispenser);
      return true;
    }
    // Held, not pressed: see `updateItemHold` and `updateWorkHold`.
    if (isTrashBinId(hitId) || isSpillId(hitId) || isToiletId(hitId)) return true;
    if (!isGlassId(hitId)) return false;
    const glass = parseGlassId(hitId);
    if (glass) {
      const state = this.deps.getState();
      // Checked before the prop leaves its table: the sim would refuse, but the glass would be gone.
      const wanted = state.phase === 'shift' && glassPickJob(state) !== null
        && glassBlockedReason(state, LOCAL_PLAYER_ID) === null;
      if (wanted && this.deps.pickGlass(glass.set, glass.index)) {
        this.deps.applyAction({ type: 'JOB_PICK_GLASS', playerId: LOCAL_PLAYER_ID });
        this.deps.sound.playUiClick();
      }
    }
    return true;
  }

  /**
   * Call every frame with the work key's state: mopping a spill, repairing the
   * jukebox, unclogging a toilet and restoring the power each fill while it is
   * held, with their tool. Once one is done the key must be let go before another.
   */
  updateWorkHold(dt: number, held: boolean, hitId: string | null): void {
    const state = this.deps.getState();
    const staff = state.players[LOCAL_PLAYER_ID]?.staff;
    const aimed = state.phase === 'shift' ? workTargetFor(state, hitId) : null;
    const target = aimed && staff && missingRequirement(staff, gateOf(aimed)) === null ? aimed : null;
    // Restoring the power breaks off out of the panel's reach, or once begun when the panel is no
    // longer aimed at, and then needs a new press. The other holds just start over.
    const restore = this.workHolds.restore_power;
    if (target?.kind === 'restore_power' ? !this.inReach(target) : restore.progress > 0) restore.cancel();
    for (const kind of ['mop', 'jukebox', 'plunge', 'restore_power'] as const) {
      const jobId = target?.kind === kind ? target.jobId : null;
      if (!this.workHolds[kind].update(dt, held, jobId)) continue;
      for (const hold of Object.values(this.workHolds)) hold.cancel();
      const job = this.openJob((j) => j.id === jobId);
      if (job) this.finishJob(job);
    }
  }

  /** The power panel's hold keeps the staff wing's reach; the rest go by what is aimed at alone. */
  private inReach({ kind }: WorkTarget): boolean {
    return kind !== 'restore_power' || inHoldReach(ELECTRICAL_MAIN_PANEL, this.deps.playerPosition());
  }

  /**
   * Call on every press of the interact key with what it can act on (null: nothing).
   * Only a press on a marked bin may pull a bag; any other waits for the key-up,
   * so aiming at a bin with the key still down does nothing. A work hold carries on.
   */
  pressInteract(hitId: string | null): void {
    if (hitId === null || !isTrashBinId(hitId)) this.trashHold.cancel();
  }

  /**
   * Call every frame with the interact key's state; holding it on a marked bin
   * pulls its bag. Like `updateWorkHold`, it takes the raw key, and a null `hitId`
   * while nothing can be done: a cancelled hold stays cancelled until the key-up.
   */
  updateItemHold(dt: number, held: boolean, hitId: string | null): void {
    const bin = hitId === null ? null : parseTrashBinId(hitId);
    const free = handsFullReason(this.deps.getState(), LOCAL_PLAYER_ID) === null;
    const job = free && bin !== null
      ? this.openJob((j) => j.type === 'take_trash' && j.target === bin && j.progress === 0)
      : undefined;
    if (this.trashHold.update(dt, held, job?.id ?? null) && job) this.takeItem(job, 'Pulled the trash bag.');
  }

  private takeItem(job: ShiftJob, toast: string): void {
    if (!this.apply({ type: 'JOB_TAKE_ITEM', playerId: LOCAL_PLAYER_ID, jobId: job.id })) return;
    this.deps.sound.playUiClick();
    this.deps.toast(toast, 2500);
  }

  /** Hands the carried item in at `target`; false when it needs none, or the item is not in hand. */
  private deliver(type: ItemJobType, target: number): boolean {
    if (heldItem(this.deps.getState(), LOCAL_PLAYER_ID)?.kind !== JOB_ITEM_KIND[type]) return false;
    const job = this.openJob((j) => j.type === type && j.target === target);
    if (!job) return false;
    if (type === 'restock_stockroom' && prizeBoxesDelivered(job.progress) + 1 < STOCKROOM_BOXES_PER_JOB) {
      this.deliverPrizeBox(job);
    } else {
      this.finishJob(job, 'JOB_DELIVER_ITEM');
    }
    return true;
  }

  private loadTicketRoll(slot: number): boolean {
    return canLoadTicketRoll(this.deps.getState(), LOCAL_PLAYER_ID, slot) && this.deliver('load_ticket_rolls', slot);
  }

  /** A box that leaves more to fetch: counted, not paid. */
  private deliverPrizeBox(job: ShiftJob): void {
    if (!this.apply({ type: 'JOB_DELIVER_ITEM', playerId: LOCAL_PLAYER_ID, jobId: job.id })) return;
    this.deps.sound.playUiClick();
    this.deps.toast(`Prize box delivered (${prizeBoxesDelivered(job.progress) + 1}/${STOCKROOM_BOXES_PER_JOB}).`, 2500);
  }

  private dumpTrash(): void {
    const item = heldItem(this.deps.getState(), LOCAL_PLAYER_ID);
    const job = item?.kind === 'trash' ? this.openJob((j) => j.id === item.jobId) : undefined;
    if (job) this.finishJob(job, 'JOB_DELIVER_ITEM');
  }

  private handOverGlasses(): boolean {
    const state = this.deps.getState();
    const job = state.phase === 'shift' ? glassesReadyJob(state) : null;
    if (!job) return false;
    this.finishJob(job);
    return true;
  }

  /** The first open job that matches; none outside a shift. */
  private openJob(matches: (job: ShiftJob) => boolean): ShiftJob | undefined {
    const { phase, jobs } = this.deps.getState();
    return phase === 'shift' ? jobs.list.find((j) => j.status === 'open' && matches(j)) : undefined;
  }

  /** Applies `action`; false when the sim refused it. */
  private apply(action: Action): boolean {
    const before = this.deps.getState();
    return this.deps.applyAction(action) !== before;
  }

  /** Celebrates only when the sim took the action. The all-jobs quip is `applyAction`'s. */
  private finishJob(job: ShiftJob, type: 'JOB_COMPLETE' | 'JOB_DELIVER_ITEM' = 'JOB_COMPLETE'): void {
    if (!this.apply({ type, playerId: LOCAL_PLAYER_ID, jobId: job.id })) return;
    this.deps.sound.playCoinInsert();
    this.deps.toast(jobCompletionToast(job, jobRewardCents(this.deps.getState(), job.type)), 3500);
  }
}
