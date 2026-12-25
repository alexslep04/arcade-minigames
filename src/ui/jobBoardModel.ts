/** Job wording and view models (no DOM, no three). */
import {
  GLASSES_PER_JOB,
  JOB_REWARD_CENTS,
  MACHINES,
} from '../sim/config';
import type { GameState, JobStatus, ShiftJob } from '../sim/types';
import { SPILL_SPOTS, type SpillArea } from '../world/jobSpots';

/** Shown once when the last of the four jobs is done. */
export const ALL_JOBS_BONUS_QUIP =
  'Manager: "All four done? Here\'s a little something — don\'t tell corporate."';

export interface JobNames {
  /** "Snake (cabinet 8)" for cabinet slot 7: numbers are shown 1-based. */
  slot: (i: number) => string;
  /** Where spill spot `i` is, e.g. "near the bar". */
  spillArea?: (i: number) => string;
}

export interface JobBoardView {
  jobs: { label: string; status: JobStatus }[];
  bonusAwarded: boolean;
}

const SPILL_AREA_LABELS: Record<SpillArea, string> = {
  bar: 'near the bar',
  restrooms: 'near the restrooms',
  snack: 'in the snack alcove',
};
const spillArea = (i: number): string => SPILL_AREA_LABELS[SPILL_SPOTS[i].area];

export function jobNames(state: GameState): JobNames {
  return {
    slot: (i) => `${MACHINES[state.machineSlotAssignment[i]].name} (cabinet ${i + 1})`,
    spillArea,
  };
}

function jobTask(job: ShiftJob, names: JobNames): string {
  switch (job.type) {
    case 'repair':
      return `Repair ${names.slot(job.target)}`;
    case 'collect_coins':
      return `Collect the coin box from ${names.slot(job.target)}`;
    case 'clean_spill':
      return `Clean a spill ${(names.spillArea ?? spillArea)(job.target)}`;
    case 'unjam_claw':
      return `Unjam Prize Claw ${job.target + 1}`;
    case 'collect_glasses':
      return `Collect ${GLASSES_PER_JOB} glasses at Token Tap (${job.progress}/${GLASSES_PER_JOB})`;
  }
}

const dollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

export function describeJob(job: ShiftJob, names: JobNames): string {
  return `${jobTask(job, names)} — ${dollars(JOB_REWARD_CENTS[job.type])}`;
}

export function buildJobBoardView(state: GameState): JobBoardView {
  const names = jobNames(state);
  return {
    jobs: state.jobs.list.map((job) => ({ label: describeJob(job, names), status: job.status })),
    bonusAwarded: state.jobs.bonusAwarded,
  };
}

/**
 * Toast for a coin box hand-in, from the state before and after the dispatch;
 * null when nothing was delivered. The all-jobs bonus is left to its own quip.
 */
export function deliveryToast(before: GameState, after: GameState): string | null {
  if (after === before) return null;
  const boxes = before.jobs.list.filter((job) => job.status === 'carrying').length;
  return `Manager: "All accounted for." +${dollars(boxes * JOB_REWARD_CENTS.collect_coins)}.`;
}
