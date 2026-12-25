/**
 * Arcade jobs: generation, progress and rewards, the suspicion rule and the
 * cabinet panel's menu entries. Pure; plugs into `dispatch` like crime.ts.
 */
import { hopperPullAllowance } from './cabinets';
import {
  ALL_JOBS_BONUS_CENTS,
  ALL_JOBS_BONUS_OVERRIDE_CARDS,
  CLAW_MACHINE_COUNT,
  GLASSES_PER_JOB,
  GLASSES_SET_COUNT,
  JOB_REWARD_CENTS,
  JOBS_PER_SHIFT,
  MACHINE_SCORE_PROFILES,
  MAX_JOBS_PER_TYPE,
  PANEL_HOLD_SECONDS,
  SPILL_SPOT_COUNT,
} from './config';
import { glassBlockedReason, missingRequirement, type GatedAction } from './equipment';
import type {
  Action,
  GameState,
  JobStatus,
  JobType,
  PlayerId,
  PlayerState,
  Rng,
  ShiftJob,
  ShiftJobsState,
  TamperAction,
} from './types';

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

const JOB_TYPES: readonly JobType[] = ['repair', 'clean_spill', 'unjam_claw', 'collect_glasses'];

const JOB_ACTION_TYPES = {
  repair: 'repair',
  unjam: 'unjam_claw',
} as const satisfies Partial<Record<PanelActionKind, JobType>>;

/** What finishing a job of each type needs; glasses need nothing. */
const COMPLETION_REQUIREMENTS: Partial<Record<JobType, GatedAction>> = {
  repair: 'repair',
  unjam_claw: 'unjam',
  clean_spill: 'mop',
};

function pickFrom<T>(pool: readonly T[], rng: Rng): T {
  return pool[Math.max(0, Math.min(pool.length - 1, Math.floor(rng() * pool.length)))];
}

/**
 * Draws all types first, then all targets (one draw each, so two per job). A
 * type or target that is used up leaves the pool, which is the same
 * distribution as re-drawing it but always terminates. Repair targets are
 * drawn first, keeping every seeded roll in its place.
 */
export function generateShiftJobs(
  rng: Rng,
  slotCount: number,
  previousRepairSlots: readonly number[],
): ShiftJob[] {
  const types: JobType[] = [];
  for (let i = 0; i < JOBS_PER_SHIFT; i++) {
    const pool = JOB_TYPES.filter(
      (type) => types.filter((t) => t === type).length < MAX_JOBS_PER_TYPE,
    );
    types.push(pickFrom(pool, rng));
  }

  const targetCounts: Record<JobType, number> = {
    repair: slotCount,
    clean_spill: SPILL_SPOT_COUNT,
    unjam_claw: CLAW_MACHINE_COUNT,
    collect_glasses: GLASSES_SET_COUNT,
  };
  const targets: number[] = [];
  const assign = (index: number) => {
    const type = types[index];
    const taken = new Set(targets.filter((_, other) => types[other] === type));
    if (type === 'repair') previousRepairSlots.forEach((slot) => taken.add(slot));
    const pool = Array.from({ length: targetCounts[type] }, (_, t) => t)
      .filter((t) => !taken.has(t));
    targets[index] = pickFrom(pool, rng);
  };
  types.forEach((type, i) => { if (type === 'repair') assign(i); });
  types.forEach((type, i) => { if (type !== 'repair') assign(i); });

  return types.map((type, i) => ({
    id: `job_${i}`, type, target: targets[i], status: 'open', progress: 0,
  }));
}

/** Fresh jobs for a shift, with every repair target already broken. */
export function createShiftJobs(
  rng: Rng,
  cabinets: GameState['cabinets'],
  previousRepairSlots: number[],
): { jobs: ShiftJobsState; cabinets: GameState['cabinets'] } {
  const list = generateShiftJobs(rng, cabinets.broken.length, previousRepairSlots);
  const repairs = new Set(repairSlots(list));
  return {
    jobs: { list, bonusAwarded: false, previousRepairSlots },
    cabinets: { ...cabinets, broken: cabinets.broken.map((b, slot) => b || repairs.has(slot)) },
  };
}

export function repairSlots(list: readonly ShiftJob[]): number[] {
  return list.filter((j) => j.type === 'repair').map((j) => j.target);
}

/** Targets of every assigned repair job: these never break down at random. */
export function jobProtectedSlots(state: GameState): Set<number> {
  return new Set(repairSlots(state.jobs.list));
}

function openJob(jobs: ShiftJobsState, type: JobType, target: number): ShiftJob | undefined {
  return jobs.list.find((j) => j.type === type && j.target === target && j.status === 'open');
}

/** The open glasses job whose full set is in hand, ready for the bartender. */
export function glassesReadyJob(state: GameState): ShiftJob | null {
  return state.jobs.list.find(
    (j) => j.type === 'collect_glasses' && j.status === 'open' && j.progress >= GLASSES_PER_JOB,
  ) ?? null;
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
  return state.jobs.list.filter((j) => j.status === 'open').length;
}

export function jobsDoneCount(state: GameState): number {
  return state.jobs.list.filter((j) => j.status === 'done').length;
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
    entry('boost', 'Boost payout (Override Card)',
      missing('boost') ?? (cabinets.boostRunsLeft[slot] > 0 ? 'Already boosted' : null)),
    entry('wipe', 'Wipe record (Override Card)',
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

/** Clean cash for honest work: not loot, and not a ticket counter. */
export function awardCash(state: GameState, playerId: PlayerId, cents: number): GameState {
  const player = state.players[playerId];
  return withPlayer(state, { ...player, cashCents: player.cashCents + cents });
}

function awardBonusIfComplete(state: GameState, playerId: PlayerId): GameState {
  const { jobs } = state;
  if (jobs.bonusAwarded || !jobs.list.every((j) => j.status === 'done')) return state;
  const paid = awardCash(state, playerId, ALL_JOBS_BONUS_CENTS);
  const player = paid.players[playerId];
  return withPlayer(
    { ...paid, jobs: { ...jobs, bonusAwarded: true } },
    {
      ...player,
      staff: {
        ...player.staff,
        overrideCards: player.staff.overrideCards + ALL_JOBS_BONUS_OVERRIDE_CARDS,
      },
    },
  );
}

type JobAction = Extract<Action, { type: 'JOB_COMPLETE' | 'JOB_PICK_GLASS' }>;

/** Returns `state` itself when the action is not possible. */
export function applyJob(state: GameState, action: JobAction): GameState {
  const { playerId } = action;
  const player = state.players[playerId];
  if (state.phase !== 'shift' || !player || player.crime.shakedownActive) return state;

  const job = state.jobs.list.find((j) => j.id === action.jobId);
  if (!job || job.status !== 'open') return state;
  const isThis = (j: ShiftJob) => j.id === job.id;

  if (action.type === 'JOB_PICK_GLASS') {
    if (job.type !== 'collect_glasses' || job.progress >= GLASSES_PER_JOB) return state;
    if (glassBlockedReason(state, playerId, job.id) !== null) return state;
    const list = state.jobs.list.map((j) => (isThis(j) ? { ...j, progress: j.progress + 1 } : j));
    return { ...state, jobs: { ...state.jobs, list } };
  }

  // JOB_COMPLETE
  if (job.type === 'collect_glasses' && job.progress < GLASSES_PER_JOB) return state;
  const gated = COMPLETION_REQUIREMENTS[job.type];
  if (gated && missingRequirement(player.staff, gated) !== null) return state;
  let next: GameState = { ...state, jobs: setStatus(state.jobs, isThis, 'done') };
  if (job.type === 'repair') {
    const broken = next.cabinets.broken.map((b, slot) => b && slot !== job.target);
    next = { ...next, cabinets: { ...next.cabinets, broken } };
  }
  return awardBonusIfComplete(
    awardCash(next, playerId, JOB_REWARD_CENTS[job.type]),
    playerId,
  );
}
