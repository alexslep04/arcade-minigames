import { JOB_BOARD_REFRESH_SECONDS } from './sim/config';
import { isBoardFinished } from './sim/jobs';
import type { GameState, JobTarget, PlayerId } from './sim/types';
import { panelTargetFor } from './stealthFlow';
import type { ClawMachineId, MachineSlotInteractableId } from './world/interactables';
import { ALL_STALL_DOOR_IDS, type StallDoorId } from './world/restroomTraffic';

/** Everything in use that a job could put out of order; null where there is none. */
export interface BusySources {
  /** Played by a customer, or one is on the way. */
  customerCabinets: ReadonlySet<MachineSlotInteractableId>;
  playedCabinet: MachineSlotInteractableId | null;
  /** The cabinet or claw whose panel is open. */
  openPanel: string | null;
  /** The cabinet or claw an action picked from its panel is waiting for. */
  heldPanel: string | null;
  escortCabinet: MachineSlotInteractableId | null;
  playedClaw: ClawMachineId | null;
  /** The customer stall the player is in, its door open or shut. */
  playerStall: StallDoorId | null;
}

/** The targets a new job board leaves alone. */
export function busyJobTargets(sources: BusySources): JobTarget[] {
  const { customerCabinets, playedCabinet, openPanel, heldPanel, escortCabinet, playedClaw, playerStall } = sources;
  const machines = new Set([...customerCabinets, playedCabinet, openPanel, heldPanel, escortCabinet, playedClaw]);
  const busy = [...machines].flatMap((id): JobTarget[] => {
    const machine = id === null ? null : panelTargetFor(id);
    if (!machine) return [];
    return [machine.kind === 'cabinet'
      ? { type: 'repair', target: machine.slot }
      : { type: 'unjam_claw', target: machine.claw }];
  });
  // A toilet job's target is its stall's place in the door list, as in `outOfOrderStalls`.
  if (playerStall) busy.push({ type: 'unclog_toilet', target: ALL_STALL_DOOR_IDS.indexOf(playerStall) });
  return busy;
}

/** Shift time a finished job board has been up, which says when to ask for the next one. */
export class JobBoardRefreshClock {
  private elapsed = 0;

  /**
   * Call every frame the shift clock runs. True on every frame a new board is due; the refresh itself,
   * which leaves the board unfinished, starts the clock over. `held` (an escort or a shakedown) puts it off.
   */
  step(dt: number, { finished, held }: { finished: boolean; held: boolean }): boolean {
    if (!finished) {
      this.reset();
      return false;
    }
    this.elapsed += dt;
    return !held && this.elapsed >= JOB_BOARD_REFRESH_SECONDS;
  }

  reset(): void {
    this.elapsed = 0;
  }
}

/** Steps the clock one shift frame; true when the board should be replaced now. */
export function boardRefreshDue(
  clock: JobBoardRefreshClock, dt: number, state: GameState, playerId: PlayerId, escorted: boolean,
): boolean {
  const held = escorted || (state.players[playerId]?.crime.shakedownActive ?? false);
  return clock.step(dt, { finished: isBoardFinished(state), held });
}
