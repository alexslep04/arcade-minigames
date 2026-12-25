/**
 * The player's side of the arcade jobs: the work key (F), the repair puzzle,
 * collect and unjam completions, the spill hold, picking up and returning
 * glasses, and handing coins to the manager. None of it is witness-checked: doing the assigned job is an alibi.
 */
import type { WorkTarget } from './cabinetActions';
import { GLASSES_PER_JOB, JOB_REWARD_CENTS, LOCAL_PLAYER_ID } from './sim/config';
import { glassBlockedReason, missingRequirement } from './sim/equipment';
import { isLegitimateAction, type PanelTarget } from './sim/jobs';
import type { Action, GameState, Rng, ShiftJob } from './sim/types';
import { deliveryToast } from './ui/jobBoardModel';
import {
  HoldToAct,
  jobCompletionToast,
  REPAIR_ABANDONED_TOAST,
  SPILL_HOLD_SECONDS,
  type StealthOverlay,
} from './stealthFlow';
import { WiringPuzzle } from './ui/wiringPuzzle';
import { isGlassId, isSpillId, parseGlassId } from './world/interactables';

const JOB_TYPE = { repair: 'repair', collect: 'collect_coins', unjam: 'unjam_claw' } as const;

export interface JobActionDeps {
  getState(): GameState;
  applyAction(action: Action): GameState;
  toast(message: string, durationMs?: number): void;
  sound: { playCoinInsert(): void; playUiClick(): void; playLose(): void };
  /** Shuffles the repair puzzle's terminals. */
  rng: Rng;
  /** Opens the repair puzzle as a stealth session, so shift end and restart forfeit it. */
  openWiring(
    build: (finish: (solved: boolean) => void) => StealthOverlay,
    resolve: (solved: boolean, forced: boolean) => void,
  ): void;
  /** Takes that glass off its table; false when it is not there to take. */
  pickGlass(jobId: string, index: number): boolean;
}

export class JobActions {
  private readonly spillHold = new HoldToAct(SPILL_HOLD_SECONDS);

  constructor(private readonly deps: JobActionDeps) {}

  get holdProgress(): number {
    return this.spillHold.progress;
  }

  cancel(): void {
    this.spillHold.cancel();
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
   * `F` on a job target. A missing tool is toasted and nothing happens; a
   * repair opens the puzzle and a collect takes the box at once. Unjam and
   * mop are holds: true means the caller may fill one while `F` stays down.
   */
  work(target: WorkTarget): boolean {
    const staff = this.deps.getState().players[LOCAL_PLAYER_ID]?.staff;
    if (this.deps.getState().phase !== 'shift' || !staff) return false;
    const missing = missingRequirement(staff, target.kind);
    if (missing) {
      this.deps.sound.playLose();
      this.deps.toast(missing, 2500);
      return false;
    }
    if (target.kind === 'repair') this.openRepair(target.slot);
    else if (target.kind === 'collect') this.complete('collect', { kind: 'cabinet', slot: target.slot });
    else return true;
    return false;
  }

  /** A finished repair, collect or unjam; silently dropped if the job has since closed. */
  complete(kind: keyof typeof JOB_TYPE, target: PanelTarget): void {
    const index = target.kind === 'cabinet' ? target.slot : target.claw;
    const { jobs } = this.deps.getState();
    if (!isLegitimateAction(jobs, kind, index)) return;
    const job = this.openJob((j) => j.type === JOB_TYPE[kind] && j.target === index);
    if (!job) return;
    if (kind !== 'collect') {
      this.finishJob(job);
      return;
    }
    const carried = () => this.deps.getState().players[LOCAL_PLAYER_ID]?.staff.jobCashCents ?? 0;
    const before = carried();
    this.dispatchJob('JOB_COLLECT_COIN_BOX', job, () => carried() - before);
  }

  /** `E` on the manager: hands in carried coin boxes. False when there are none. */
  handInCoins(): boolean {
    const before = this.deps.getState();
    if ((before.players[LOCAL_PLAYER_ID]?.staff.jobCashCents ?? 0) <= 0) return false;
    const after = this.deps.applyAction({ type: 'JOB_DELIVER_COIN_BOX', playerId: LOCAL_PLAYER_ID });
    const message = deliveryToast(before, after);
    if (!message) return false;
    this.deps.sound.playCoinInsert();
    this.deps.toast(message, 5000);
    return true;
  }

  /** `E` on a job prop (a spill takes `F`, so E does nothing there). True when the id is one. */
  interact(hitId: string): boolean {
    if (!isSpillId(hitId) && !isGlassId(hitId) && hitId !== 'glasses_return') return false;
    if (this.deps.getState().phase !== 'shift') return true;
    const glass = parseGlassId(hitId);
    if (glass) {
      const job = this.openJob(
        (j) => j.type === 'collect_glasses' && j.target === glass.set && j.progress < GLASSES_PER_JOB,
      );
      // Checked before the prop leaves its table: the sim would refuse, but the glass would be gone.
      const free = job && glassBlockedReason(this.deps.getState(), LOCAL_PLAYER_ID, job.id) === null;
      if (job && free && this.deps.pickGlass(job.id, glass.index)) {
        this.deps.applyAction({ type: 'JOB_PICK_GLASS', playerId: LOCAL_PLAYER_ID, jobId: job.id });
        this.deps.sound.playUiClick();
      }
    } else if (hitId === 'glasses_return') {
      const job = this.openJob((j) => j.type === 'collect_glasses' && j.progress >= GLASSES_PER_JOB);
      if (job) this.finishJob(job);
    }
    return true;
  }

  /** Call every frame with the work key's state; a spill is mopped by holding it, with the Mop. */
  updateSpillHold(dt: number, held: boolean, hitId: string | null): void {
    const state = this.deps.getState();
    const staff = state.players[LOCAL_PLAYER_ID]?.staff;
    const canMop = state.phase === 'shift' && !!staff && missingRequirement(staff, 'mop') === null;
    const target = canMop && hitId && isSpillId(hitId) ? hitId : null;
    if (!this.spillHold.update(dt, held, target) || !target) return;
    const spot = Number(target.slice('spill_'.length));
    const job = this.openJob((j) => j.type === 'clean_spill' && j.target === spot);
    if (job) this.finishJob(job);
  }

  private openJob(matches: (job: ShiftJob) => boolean): ShiftJob | undefined {
    return this.deps.getState().jobs.list.find((j) => j.status === 'open' && matches(j));
  }

  private finishJob(job: ShiftJob): void {
    this.dispatchJob('JOB_COMPLETE', job, () => JOB_REWARD_CENTS[job.type]);
  }

  /** Celebrates only when the sim took the action. The all-jobs quip is `applyAction`'s. */
  private dispatchJob(
    type: 'JOB_COMPLETE' | 'JOB_COLLECT_COIN_BOX',
    job: ShiftJob,
    reward: () => number,
  ): void {
    const before = this.deps.getState();
    if (this.deps.applyAction({ type, playerId: LOCAL_PLAYER_ID, jobId: job.id }) === before) return;
    this.deps.sound.playCoinInsert();
    this.deps.toast(jobCompletionToast(job, reward()), 3500);
  }
}
