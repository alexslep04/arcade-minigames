/**
 * The player's side of the arcade jobs: the repair puzzle, collect and unjam
 * completions, the spill hold, and picking up and returning glasses. None of
 * it is witness-checked: doing the assigned job is an alibi.
 */
import { GLASSES_PER_JOB, JOB_REWARD_TICKETS, LOCAL_PLAYER_ID } from './sim/config';
import { isLegitimateAction, type PanelTarget } from './sim/jobs';
import type { Action, GameState, ShiftJob } from './sim/types';
import { HoldToAct, jobCompletionToast, REPAIR_ABANDONED_TOAST, SPILL_HOLD_SECONDS } from './stealthFlow';
import { WiringPuzzle } from './ui/wiringPuzzle';
import { isGlassId, isSpillId, parseGlassId } from './world/interactables';

const JOB_TYPE = { repair: 'repair', collect: 'collect_coins', unjam: 'unjam_claw' } as const;

export interface JobOverlay {
  mount(container: HTMLElement): void;
  update?(dt: number): void;
  handleEscape(): void;
  unmount(): void;
}

export interface JobActionDeps {
  getState(): GameState;
  applyAction(action: Action): GameState;
  toast(message: string, durationMs?: number): void;
  sound: { playTicketPayout(): void; playUiClick(): void };
  /** Opens the repair puzzle as a stealth session, so shift end and restart forfeit it. */
  openWiring(
    build: (finish: (solved: boolean) => void) => JobOverlay,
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
      (finish) => {
        const puzzle = new WiringPuzzle(Math.random, finish);
        return {
          mount: (container) => puzzle.mount(container),
          update: (dt) => puzzle.update(dt),
          handleEscape: () => puzzle.handleEscape(),
          unmount: () => puzzle.unmount(),
        };
      },
      (solved, forced) => {
        // A forced close is the shift ending or a restart: nothing to report.
        if (forced) return;
        if (solved) this.complete('repair', { kind: 'cabinet', slot });
        else this.deps.toast(REPAIR_ABANDONED_TOAST, 3000);
      },
    );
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

  /** `E` on a job prop. True when the id is one, whether or not it did anything. */
  interact(hitId: string): boolean {
    if (!isSpillId(hitId) && !isGlassId(hitId) && hitId !== 'glasses_return') return false;
    if (this.deps.getState().phase !== 'shift') return true;
    const glass = parseGlassId(hitId);
    if (glass) {
      const job = this.openJob(
        (j) => j.type === 'collect_glasses' && j.target === glass.set && j.progress < GLASSES_PER_JOB,
      );
      if (job && this.deps.pickGlass(job.id, glass.index)) {
        this.deps.applyAction({ type: 'JOB_PICK_GLASS', playerId: LOCAL_PLAYER_ID, jobId: job.id });
        this.deps.sound.playUiClick();
      }
    } else if (hitId === 'glasses_return') {
      const job = this.openJob((j) => j.type === 'collect_glasses' && j.progress >= GLASSES_PER_JOB);
      if (job) this.finishJob(job);
    }
    return true;
  }

  /** Call every frame; a spill is cleaned by holding `E` on it, no panel. */
  updateSpillHold(dt: number, held: boolean, hitId: string | null): void {
    const inShift = this.deps.getState().phase === 'shift';
    const target = inShift && hitId && isSpillId(hitId) ? hitId : null;
    if (!this.spillHold.update(dt, held, target) || !target) return;
    const spot = Number(target.slice('spill_'.length));
    const job = this.openJob((j) => j.type === 'clean_spill' && j.target === spot);
    if (job) this.finishJob(job);
  }

  private openJob(matches: (job: ShiftJob) => boolean): ShiftJob | undefined {
    return this.deps.getState().jobs.list.find((j) => j.status === 'open' && matches(j));
  }

  private finishJob(job: ShiftJob): void {
    this.dispatchJob('JOB_COMPLETE', job, () => JOB_REWARD_TICKETS[job.type]);
  }

  /** Celebrates only when the sim took the action. The all-jobs quip is `applyAction`'s. */
  private dispatchJob(
    type: 'JOB_COMPLETE' | 'JOB_COLLECT_COIN_BOX',
    job: ShiftJob,
    reward: () => number,
  ): void {
    const before = this.deps.getState();
    if (this.deps.applyAction({ type, playerId: LOCAL_PLAYER_ID, jobId: job.id }) === before) return;
    this.deps.sound.playTicketPayout();
    this.deps.toast(jobCompletionToast(job, reward()), 3500);
  }
}
