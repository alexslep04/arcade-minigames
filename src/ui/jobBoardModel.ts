/** Job wording and view models (no DOM, no three). */
import {
  GLASSES_PER_JOB,
  MACHINES,
  STOCKROOM_BOXES_PER_JOB,
} from '../sim/config';
import { prizeBoxesDelivered, TOOL_LABELS } from '../sim/equipment';
import { countedJobs, isExtraJob, jobRewardCents, jobTool } from '../sim/jobs';
import type { GameState, JobStatus, ShiftJob } from '../sim/types';
import { SOAP_DISPENSERS, SPILL_SPOTS, TOILET_SPOTS, TRASH_BINS, VENDING_MACHINES, type SpillArea } from '../world/jobSpots';
import { CASINO_RESTROOM_BOUNDS } from '../world/stallLayout';

/** Shown once when the last of the four jobs is done. */
export const ALL_JOBS_BONUS_QUIP =
  'Manager: "All four done? Here\'s a little something — don\'t tell corporate."';

export interface JobNames {
  /** "Snake (cabinet 8)" for cabinet slot 7: numbers are shown 1-based. */
  slot: (i: number) => string;
  /** Where spill spot `i` is, e.g. "near the bar". */
  spillArea?: (i: number) => string;
}

interface JobBoardRow {
  label: string;
  status: JobStatus;
}

export interface JobBoardView {
  /** The shift's own jobs, which the bonus is for. */
  jobs: JobBoardRow[];
  /** The job a power cut posts, listed apart from the four. */
  extra: JobBoardRow | null;
  bonusAwarded: boolean;
}

const SPILL_AREA_LABELS: Record<SpillArea, string> = {
  bar: 'near the bar',
  restrooms: 'near the restrooms',
  snack: 'in the snack alcove',
};
/** The casino's restroom is across the building from the other two. */
const CASINO_RESTROOM_SPILL_LABEL = 'by the casino restroom';
const spillArea = (i: number): string => {
  const { x, area } = SPILL_SPOTS[i];
  return area === 'restrooms' && x > CASINO_RESTROOM_BOUNDS.minX ? CASINO_RESTROOM_SPILL_LABEL : SPILL_AREA_LABELS[area];
};

const VENDING_AREA_LABELS = { west: 'West Wing', snack: 'snack lounge' } as const;
const RESTROOM_LABELS = { west: 'West restroom', south: 'South restroom' } as const;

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
    case 'clean_spill':
      return `Clean a spill ${(names.spillArea ?? spillArea)(job.target)}`;
    case 'unjam_claw':
      return `Unjam Prize Claw ${job.target + 1}`;
    case 'collect_glasses':
      return `Collect ${GLASSES_PER_JOB} glasses in the Token Tap and hand them to the bartender (${job.progress}/${GLASSES_PER_JOB})`;
    case 'take_trash':
      return `Take the trash from the marked bin (${TRASH_BINS[job.target].area}) to the garbage disposal`;
    case 'repair_jukebox':
      return 'Repair the Token Tap jukebox';
    case 'restock_vending': {
      const { area } = VENDING_MACHINES[job.target];
      return `Bring a crate from the maintenance fridge to the SOLD OUT Fizz-O-Matic (${VENDING_AREA_LABELS[area]})`;
    }
    case 'refill_soap': {
      const { restroom } = SOAP_DISPENSERS[job.target];
      return `Bring a soap refill from the maintenance shelf to the empty dispenser (${RESTROOM_LABELS[restroom]})`;
    }
    case 'unclog_toilet': {
      const { restroom, stall } = TOILET_SPOTS[job.target];
      return `Unclog the OUT OF ORDER toilet (${RESTROOM_LABELS[restroom]}, stall ${stall + 1})`;
    }
    case 'restock_stockroom':
      return `Restock the Prize Counter: carry ${STOCKROOM_BOXES_PER_JOB} boxes from the prize stockroom (${prizeBoxesDelivered(job.progress)}/${STOCKROOM_BOXES_PER_JOB})`;
    case 'restore_power':
      return 'Restore Power: use the main power panel in the electrical room (pass included)';
  }
}

const dollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

export function describeJob(job: ShiftJob, names: JobNames, payCents: number): string {
  const tool = jobTool(job.type);
  const needs = tool ? ` · Needs: ${TOOL_LABELS[tool]}` : '';
  return `${jobTask(job, names)} — ${dollars(payCents)}${needs}`;
}

/** The parts of the state the board's text comes from. */
export type JobBoardSource = Pick<GameState, 'jobs' | 'machineSlotAssignment' | 'upgrades'>;

/** Whether the board drawn from `shown` (null: none yet) may read differently for `state`. */
export function jobBoardChanged(shown: JobBoardSource | null, state: JobBoardSource): boolean {
  return shown === null
    || shown.jobs !== state.jobs
    || shown.machineSlotAssignment !== state.machineSlotAssignment
    || shown.upgrades !== state.upgrades;
}

export function buildJobBoardView(state: GameState): JobBoardView {
  const names = jobNames(state);
  const row = (job: ShiftJob): JobBoardRow => ({
    label: describeJob(job, names, jobRewardCents(state, job.type)),
    status: job.status,
  });
  const extra = state.jobs.list.find(isExtraJob);
  return {
    jobs: countedJobs(state.jobs).map(row),
    extra: extra ? row(extra) : null,
    bonusAwarded: state.jobs.bonusAwarded,
  };
}
