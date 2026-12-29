/**
 * Arcade jobs: generation, progress and rewards, the suspicion rule and the
 * cabinet panel's menu entries. Pure; plugs into `dispatch` like crime.ts.
 */
import { hasPerk } from './arcadeDeed';
import { hopperPullAllowance } from './cabinets';
import {
  ALL_JOBS_BONUS_CENTS,
  ALL_JOBS_BONUS_OVERRIDE_CARDS,
  CLAW_MACHINE_COUNT,
  DEED_JOB_PAY_BONUS,
  GLASSES_PER_JOB,
  GLASSES_SET_COUNT,
  JOB_REWARD_CENTS,
  JOBS_PER_SHIFT,
  JUKEBOX_COUNT,
  MACHINE_SCORE_PROFILES,
  MAX_JOBS_PER_TYPE,
  PANEL_HOLD_SECONDS,
  SOAP_DISPENSER_COUNT,
  SPILL_SPOT_COUNT,
  STOCKROOM_BOXES_PER_JOB,
  TOILET_COUNT,
  TRASH_BIN_COUNT,
  UPGRADES,
  VENDING_MACHINE_COUNT,
} from './config';
import {
  glassBlockedReason,
  handsFullReason,
  heldItem,
  isItemJobType,
  isJobItemInHand,
  JOB_ITEM_KIND,
  missingRequirement,
  OVERRIDE_CARD_LABEL,
  prizeBoxesDelivered,
  REQUIRED_TOOL,
  type GatedAction,
} from './equipment';
import { countCashEarned } from './runTotals';
import type {
  Action,
  GameState,
  JobStatus,
  JobTarget,
  JobType,
  PlayerId,
  PlayerState,
  Rng,
  ShiftJob,
  ShiftJobsState,
  TamperAction,
  ToolId,
} from './types';

// Defined with the held-item rules, which need them too.
export { isItemJobType, JOB_ITEM_KIND, type ItemJobType } from './equipment';

export type PanelActionKind = 'repair' | 'unjam' | TamperAction;

export interface PanelEntry {
  kind: PanelActionKind;
  label: string;
  enabled: boolean;
  reason: string | null;
  legitimate: boolean;
  holdSeconds: number;
}

export type PanelTarget = { kind: 'cabinet'; slot: number } | { kind: 'claw'; claw: number };

/** The job entries' labels, shared by the panel and the prompt lines. */
export const JOB_ACTION_LABELS = {
  repair: 'Repair (Job)',
  unjam: 'Unjam (Job)',
} as const;

export const JOB_TYPES: readonly JobType[] = [
  'repair', 'clean_spill', 'unjam_claw', 'collect_glasses',
  'take_trash', 'repair_jukebox', 'restock_vending', 'refill_soap', 'unclog_toilet',
  'restock_stockroom', 'restock_bar', 'load_ticket_rolls',
];

/** The pool's newest types; see `pickType`. */
const STORAGE_JOB_TYPES: readonly JobType[] = ['restock_bar', 'load_ticket_rolls'];

/** Jobs posted mid-shift on top of the four: never drawn, and never counted with them. */
export const EXTRA_JOB_TYPES: readonly JobType[] = ['restore_power'];

export const RESTORE_POWER_JOB_ID = 'restore_power';

/** The job a power cut posts. */
export function restorePowerJob(): ShiftJob {
  return { id: RESTORE_POWER_JOB_ID, type: 'restore_power', target: 0, status: 'open', progress: 0 };
}

export function isExtraJob(job: ShiftJob): boolean {
  return EXTRA_JOB_TYPES.includes(job.type);
}

/** The current board's own jobs: what every count, the report and the all-jobs bonus go by. */
export function countedJobs(jobs: ShiftJobsState): ShiftJob[] {
  return jobs.list.filter((j) => !isExtraJob(j));
}

/** The types whose targets are the cabinet slots. Two of them never share a cabinet. */
type CabinetJobType = 'repair' | 'load_ticket_rolls';

function isCabinetJobType(type: JobType): type is CabinetJobType {
  return type === 'repair' || type === 'load_ticket_rolls';
}

/** Targets of every other type. */
const JOB_TARGET_COUNTS: Record<Exclude<JobType, CabinetJobType>, number> = {
  clean_spill: SPILL_SPOT_COUNT,
  unjam_claw: CLAW_MACHINE_COUNT,
  collect_glasses: GLASSES_SET_COUNT,
  take_trash: TRASH_BIN_COUNT,
  repair_jukebox: JUKEBOX_COUNT,
  restock_vending: VENDING_MACHINE_COUNT,
  refill_soap: SOAP_DISPENSER_COUNT,
  unclog_toilet: TOILET_COUNT,
  // The one Prize Counter.
  restock_stockroom: 1,
  // The one main power panel.
  restore_power: 1,
  // The Token Tap's bar.
  restock_bar: 1,
};

export function jobTargetCount(type: JobType, slotCount: number): number {
  return isCabinetJobType(type) ? slotCount : JOB_TARGET_COUNTS[type];
}

/** The most jobs of one type a board can have: each needs its own target. */
export function jobTypeCap(type: JobType, slotCount: number): number {
  return Math.min(MAX_JOBS_PER_TYPE, jobTargetCount(type, slotCount));
}

const JOB_ACTION_TYPES = {
  repair: 'repair',
  unjam: 'unjam_claw',
} as const satisfies Partial<Record<PanelActionKind, JobType>>;

/** What finishing a job of each type needs in hand; glasses and carried items have their own rules. */
const COMPLETION_REQUIREMENTS: Partial<Record<JobType, GatedAction>> = {
  repair: 'repair',
  unjam_claw: 'unjam',
  clean_spill: 'mop',
  repair_jukebox: 'jukebox',
  unclog_toilet: 'plunge',
  restore_power: 'restore',
};

/** The tool a job of this type is finished with, or null when it needs none. */
export function jobTool(type: JobType): ToolId | null {
  const action = COMPLETION_REQUIREMENTS[type];
  return action ? REQUIRED_TOOL[action] : null;
}

function pickFrom<T>(pool: readonly T[], rng: Rng): T {
  return pool[Math.max(0, Math.min(pool.length - 1, Math.floor(rng() * pool.length)))];
}

/**
 * One draw, every type in `pool` equally likely. The storage jobs take the same
 * slice off the end of each older type's share, so a draw outside those slices
 * still gives the type it gave before they joined.
 */
function pickType(pool: readonly JobType[], rng: Rng): JobType {
  const newer = pool.filter((type) => STORAGE_JOB_TYPES.includes(type));
  const older = pool.filter((type) => !STORAGE_JOB_TYPES.includes(type));
  if (newer.length === 0 || older.length === 0) return pickFrom(pool, rng);
  const at = rng() * older.length;
  const index = Math.max(0, Math.min(older.length - 1, Math.floor(at)));
  const olderShare = older.length / pool.length;
  const within = at - index;
  if (within < olderShare) return older[index];
  return pickFrom(newer, () => (within - olderShare) / (1 - olderShare));
}

const jobId = (board: number, index: number): string => `job_${board * JOBS_PER_SHIFT + index}`;

/**
 * Draws all types first, then all targets (one draw each, so two per job). A
 * type or target that is used up leaves the pool, which is the same
 * distribution as re-drawing it but always terminates. Repair targets are
 * drawn first, keeping every seeded roll in its place. `taken` lists the
 * targets these jobs may not use; a cabinet kept from repairs is kept from ticket rolls too.
 */
export function generateShiftJobs(
  rng: Rng,
  slotCount: number,
  previousRepairSlots: readonly number[],
  taken: readonly JobTarget[] = [],
): ShiftJob[] {
  const free = new Map(JOB_TYPES.map((type) => {
    const used = new Set(taken
      .filter((t) => t.type === type || (type === 'load_ticket_rolls' && t.type === 'repair'))
      .map((t) => t.target));
    if (type === 'repair') previousRepairSlots.forEach((slot) => used.add(slot));
    return [type, Array.from({ length: jobTargetCount(type, slotCount) }, (_, t) => t).filter((t) => !used.has(t))];
  }));
  const types: JobType[] = [];
  /** With ticket rolls on the board, each of its cabinet jobs must find a cabinet of its own. */
  const cabinetLeft = (type: JobType): boolean =>
    !isCabinetJobType(type) || ![...types, type].includes('load_ticket_rolls') ||
    types.filter(isCabinetJobType).length < free.get('load_ticket_rolls')!.length;
  for (let i = 0; i < JOBS_PER_SHIFT; i++) {
    const pool = JOB_TYPES.filter((type) => cabinetLeft(type) &&
      types.filter((t) => t === type).length < Math.min(jobTypeCap(type, slotCount), free.get(type)!.length));
    types.push(pickType(pool, rng));
  }

  const targets: number[] = [];
  const assign = (index: number) => {
    const type = types[index];
    const drawn = new Set(targets.filter((_, other) => types[other] === type ||
      (type === 'load_ticket_rolls' && types[other] === 'repair')));
    targets[index] = pickFrom(free.get(type)!.filter((t) => !drawn.has(t)), rng);
  };
  types.forEach((type, i) => { if (type === 'repair') assign(i); });
  types.forEach((type, i) => { if (type !== 'repair') assign(i); });

  return types.map((type, i) => ({
    id: jobId(0, i), type, target: targets[i], status: 'open', progress: 0,
  }));
}

/** Puts every repair job's cabinet out of order. */
function breakRepairTargets(cabinets: GameState['cabinets'], list: readonly ShiftJob[]): GameState['cabinets'] {
  const repairs = new Set(repairSlots(list));
  return { ...cabinets, broken: cabinets.broken.map((b, slot) => b || repairs.has(slot)) };
}

/** Fresh jobs for a shift, with every repair target already broken. */
export function createShiftJobs(
  rng: Rng,
  cabinets: GameState['cabinets'],
  previousRepairSlots: number[],
): { jobs: ShiftJobsState; cabinets: GameState['cabinets'] } {
  const list = generateShiftJobs(rng, cabinets.broken.length, previousRepairSlots);
  return {
    jobs: { list, bonusAwarded: false, previousRepairSlots },
    cabinets: breakRepairTargets(cabinets, list),
  };
}

export function repairSlots(list: readonly ShiftJob[]): number[] {
  return list.filter((j) => j.type === 'repair').map((j) => j.target);
}

/**
 * Cabinets that never break down at random: the current board's repair targets,
 * and those still waiting for a ticket roll, so that job too can always be finished.
 */
export function jobProtectedSlots(state: GameState): Set<number> {
  return new Set([...repairSlots(state.jobs.list), ...openJobTargets(state, 'load_ticket_rolls')]);
}

function openJob(jobs: ShiftJobsState, type: JobType, target: number): ShiftJob | undefined {
  return jobs.list.find((j) => j.type === type && j.target === target && j.status === 'open');
}

/** The targets of the open jobs of `type`, in list order. */
export function openJobTargets(state: GameState, type: JobType): number[] {
  return state.jobs.list.filter((j) => j.type === type && j.status === 'open').map((j) => j.target);
}

/** The open glasses job whose full set is in hand, ready for the bartender. */
export function glassesReadyJob(state: GameState): ShiftJob | null {
  return state.jobs.list.find(
    (j) => j.type === 'collect_glasses' && j.status === 'open' && j.progress >= GLASSES_PER_JOB,
  ) ?? null;
}

/**
 * The job the next glass counts toward: the open glasses job already in hand,
 * else the first open one. Null with a full set in hand or no glasses job open.
 */
export function glassPickJob(state: GameState): ShiftJob | null {
  const open = state.jobs.list.filter((j) => j.type === 'collect_glasses' && j.status === 'open');
  const next = open.find((j) => j.progress > 0) ?? open[0];
  return next && next.progress < GLASSES_PER_JOB ? next : null;
}

/** Whether the player holds a ticket roll this cabinet waits for. Power or none, but not while it is broken. */
export function canLoadTicketRoll(state: GameState, playerId: PlayerId, slot: number): boolean {
  return heldItem(state, playerId)?.kind === JOB_ITEM_KIND.load_ticket_rolls
    && openJob(state.jobs, 'load_ticket_rolls', slot) !== undefined
    && !state.cabinets.broken[slot];
}

export function isJammedClaw(state: GameState, clawIndex: number): boolean {
  return openJob(state.jobs, 'unjam_claw', clawIndex) !== undefined;
}

/** The suspicion rule: only an open job of the matching type on that exact target. */
export function isLegitimateAction(
  jobs: ShiftJobsState,
  kind: PanelActionKind,
  target: number,
): boolean {
  if (kind !== 'repair' && kind !== 'unjam') return false;
  return openJob(jobs, JOB_ACTION_TYPES[kind], target) !== undefined;
}

export function openJobCount(state: GameState): number {
  return countedJobs(state.jobs).filter((j) => j.status === 'open').length;
}

/** Which board of the shift is up: 0 for the first. */
export function boardNumber(jobs: ShiftJobsState): number {
  return jobs.board ?? 0;
}

/** On the current board. */
export function jobsDoneCount(state: GameState): number {
  return countedJobs(state.jobs).filter((j) => j.status === 'done').length;
}

/** On every board of the shift. */
export function jobsDoneThisShift(state: GameState): number {
  return (state.jobs.doneOnEarlierBoards ?? 0) + jobsDoneCount(state);
}

/** Every counted job is done: the bonus is due, and then a new board. */
export function isBoardFinished(state: GameState): boolean {
  return countedJobs(state.jobs).every((j) => j.status === 'done');
}

/** Override Cards that come with finishing this board: only the shift's first has any. */
export function boardBonusCards(board: number): number {
  return board === 0 ? ALL_JOBS_BONUS_OVERRIDE_CARDS : 0;
}

function entry(
  kind: PanelActionKind,
  label: string,
  reason: string | null = null,
  legitimate = false,
): PanelEntry {
  return {
    kind, label, enabled: reason === null, reason, legitimate,
    holdSeconds: PANEL_HOLD_SECONDS[kind],
  };
}

export function panelEntries(
  state: GameState,
  playerId: PlayerId,
  target: PanelTarget,
): PanelEntry[] {
  const player = state.players[playerId];
  if (!player) return [];
  if (target.kind === 'claw') {
    return isJammedClaw(state, target.claw)
      ? [entry('unjam', JOB_ACTION_LABELS.unjam, missingRequirement(player.staff, 'unjam'), true)]
      : [];
  }
  const { slot } = target;
  const machineId = state.machineSlotAssignment[slot];
  if (!machineId) return [];

  const missing = (kind: PanelActionKind) => missingRequirement(player.staff, kind);
  const entries: PanelEntry[] = [];
  if (isLegitimateAction(state.jobs, 'repair', slot)) {
    entries.push(entry('repair', JOB_ACTION_LABELS.repair, missing('repair'), true));
  }
  const { cabinets } = state;
  const box = cabinets.coinBoxCents[slot];
  const allowance = hopperPullAllowance(cabinets, slot);
  entries.push(
    entry('skim', `Skim coin box ($${(box / 100).toFixed(2)})`,
      missing('skim') ?? (box > 0 ? null : 'Coin box is empty')),
    entry('pull', `Pull tickets (${allowance})`,
      missing('pull') ?? (allowance > 0 ? null : 'Hopper limit reached')),
    entry('boost', `Boost payout (${OVERRIDE_CARD_LABEL})`,
      missing('boost') ?? (cabinets.boostRunsLeft[slot] > 0 ? 'Already boosted' : null)),
    entry('wipe', `Wipe record (${OVERRIDE_CARD_LABEL})`,
      missing('wipe') ?? (state.cabinetRecords[slot] <= MACHINE_SCORE_PROFILES[machineId].houseRecord
        ? 'Already at the house record'
        : null)),
  );
  return entries;
}

function setStatus(
  jobs: ShiftJobsState,
  matches: (job: ShiftJob) => boolean,
  status: JobStatus,
): ShiftJobsState {
  if (!jobs.list.some(matches)) return jobs;
  return { ...jobs, list: jobs.list.map((j) => (matches(j) ? { ...j, status } : j)) };
}

/** Adds tickets to the same three counters an arcade result uses. */
export function awardTickets(state: GameState, playerId: PlayerId, amount: number): GameState {
  const player = state.players[playerId];
  const { shiftStats } = player;
  return {
    ...state,
    tickets: state.tickets + amount,
    totalTicketsEarned: state.totalTicketsEarned + amount,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        shiftStats: { ...shiftStats, ticketsEarned: shiftStats.ticketsEarned + amount },
      },
    },
  };
}

function withPlayer(state: GameState, player: PlayerState): GameState {
  return { ...state, players: { ...state.players, [player.id]: player } };
}

/** What finishing a job of this type pays, Overtime Pay and the deed's perk included. */
export function jobRewardCents(state: GameState, type: JobType): number {
  const overtime = state.upgrades.deep_pockets * UPGRADES.deep_pockets.jobPayBonusPerLevel;
  const bonus = overtime + (hasPerk(state, 'job_pay') ? DEED_JOB_PAY_BONUS : 0);
  return Math.round(JOB_REWARD_CENTS[type] * (1 + bonus));
}

/** Clean cash for honest work, counted as earned: not loot, and not a ticket counter. */
export function awardCash(state: GameState, playerId: PlayerId, cents: number): GameState {
  const player = state.players[playerId];
  return countCashEarned(withPlayer(state, { ...player, cashCents: player.cashCents + cents }), cents);
}

function awardBonusIfComplete(state: GameState, playerId: PlayerId): GameState {
  const { jobs } = state;
  if (jobs.bonusAwarded || !isBoardFinished(state)) return state;
  const paid = awardCash(state, playerId, ALL_JOBS_BONUS_CENTS);
  const player = paid.players[playerId];
  return withPlayer(
    { ...paid, jobs: { ...jobs, bonusAwarded: true } },
    {
      ...player,
      staff: {
        ...player.staff,
        overrideCards: player.staff.overrideCards + boardBonusCards(boardNumber(jobs)),
      },
    },
  );
}

function setProgress(state: GameState, jobId: string, progress: number): GameState {
  const list = state.jobs.list.map((j) => (j.id === jobId ? { ...j, progress } : j));
  return { ...state, jobs: { ...state.jobs, list } };
}

/** Marks the job done and pays it, with the all-jobs bonus when it was the last counted one. */
function finishJob(state: GameState, playerId: PlayerId, job: ShiftJob): GameState {
  const { runTotals } = state;
  const done: GameState = {
    ...state,
    jobs: setStatus(state.jobs, (j) => j.id === job.id, 'done'),
    runTotals: isExtraJob(job) ? runTotals : { ...runTotals, jobsDone: runTotals.jobsDone + 1 },
  };
  return awardBonusIfComplete(awardCash(done, playerId, jobRewardCents(state, job.type)), playerId);
}

/**
 * Replaces a finished board with four new jobs. None reuses a target of the old
 * board or one in use, and no repair takes a cabinet already out of order (a
 * worker may be on it). An open extra job stays.
 */
function refreshBoard(state: GameState, busyTargets: readonly JobTarget[], rng: Rng): GameState {
  if (!isBoardFinished(state)) return state;
  const { jobs, cabinets } = state;
  const finished = countedJobs(jobs);
  const outOfOrder = cabinets.broken.flatMap((broken, slot): JobTarget[] => (broken ? [{ type: 'repair', target: slot }] : []));
  const taken = [...finished, ...busyTargets, ...outOfOrder];
  const board = boardNumber(jobs) + 1;
  const list = generateShiftJobs(rng, cabinets.broken.length, [], taken)
    .map((job, i) => ({ ...job, id: jobId(board, i) }));
  return {
    ...state,
    jobs: {
      list: [...list, ...jobs.list.filter((j) => isExtraJob(j) && j.status === 'open')],
      bonusAwarded: false,
      previousRepairSlots: repairSlots(finished),
      board,
      doneOnEarlierBoards: jobsDoneThisShift(state),
    },
    cabinets: breakRepairTargets(cabinets, list),
  };
}

type JobAction = Extract<Action, {
  type: 'JOB_COMPLETE' | 'JOB_PICK_GLASS' | 'JOB_TAKE_ITEM' | 'JOB_DELIVER_ITEM' | 'JOBS_REFRESH';
}>;

/** Returns `state` itself when the action is not possible. */
export function applyJob(state: GameState, action: JobAction, rng: Rng): GameState {
  const { playerId } = action;
  const player = state.players[playerId];
  if (state.phase !== 'shift' || !player || player.crime.shakedownActive) return state;

  if (action.type === 'JOBS_REFRESH') return refreshBoard(state, action.busyTargets, rng);

  if (action.type === 'JOB_PICK_GLASS') {
    const counted = glassPickJob(state);
    if (!counted || glassBlockedReason(state, playerId) !== null) return state;
    return setProgress(state, counted.id, counted.progress + 1);
  }

  const job = state.jobs.list.find((j) => j.id === action.jobId);
  if (!job || job.status !== 'open') return state;

  if (action.type === 'JOB_TAKE_ITEM') {
    if (!isItemJobType(job.type) || isJobItemInHand(job)) return state;
    if (handsFullReason(state, playerId) !== null) return state;
    return setProgress(state, job.id, job.progress + 1);
  }

  if (action.type === 'JOB_DELIVER_ITEM') {
    if (!isItemJobType(job.type)) return state;
    const item = heldItem(state, playerId);
    if (item?.kind !== JOB_ITEM_KIND[job.type]) return state;
    if (job.type === 'restock_stockroom') {
      const progress = job.progress + 1;
      const counted = setProgress(state, job.id, progress);
      return prizeBoxesDelivered(progress) < STOCKROOM_BOXES_PER_JOB ? counted : finishJob(counted, playerId, job);
    }
    if (job.type === 'load_ticket_rolls' && !canLoadTicketRoll(state, playerId, job.target)) return state;
    // Any item of the kind will do; the job it was taken for then needs a new one.
    const handedOver = item.jobId === job.id ? state : setProgress(state, item.jobId, 0);
    return finishJob(handedOver, playerId, job);
  }

  // JOB_COMPLETE
  if (isItemJobType(job.type)) return state;
  if (job.type === 'collect_glasses' && job.progress < GLASSES_PER_JOB) return state;
  const gated = COMPLETION_REQUIREMENTS[job.type];
  if (gated && missingRequirement(player.staff, gated) !== null) return state;
  const done = finishJob(state, playerId, job);
  if (job.type === 'restore_power') return { ...done, power: { ...done.power, outage: false } };
  if (job.type !== 'repair') return done;
  const broken = done.cabinets.broken.map((b, slot) => b && slot !== job.target);
  return { ...done, cabinets: { ...done.cabinets, broken } };
}
