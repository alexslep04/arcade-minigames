import {
  ALL_MACHINE_IDS,
  DAILY_CHALLENGE_REWARD_TICKETS,
  DAILY_CHALLENGE_TARGET_MULTIPLIER,
  MACHINE_SCORE_PROFILES,
  MACHINES,
} from './config';
import type { DailyChallenge, MachineId, Rng } from './types';

/** One record per cabinet slot, each starting at its game's house record. */
export function createCabinetRecords(assignment: readonly MachineId[]): number[] {
  return assignment.map((id) => MACHINE_SCORE_PROFILES[id].houseRecord);
}

export function rollNpcSessionScore(machineId: MachineId, rng: Rng): number {
  const { houseRecord, skilledRun } = MACHINE_SCORE_PROFILES[machineId];
  return Math.min(skilledRun, Math.floor(houseRecord * (0.4 + 1.2 * rng() ** 2)));
}

export function challengeTargetFor(machineId: MachineId): number {
  const { houseRecord } = MACHINE_SCORE_PROFILES[machineId];
  return Math.round((DAILY_CHALLENGE_TARGET_MULTIPLIER * houseRecord) / 5) * 5;
}

export function pickDailyChallenge(previous: MachineId | null, rng: Rng): DailyChallenge {
  const pool = ALL_MACHINE_IDS.filter((id) => id !== previous);
  const index = Math.max(0, Math.min(pool.length - 1, Math.floor(rng() * pool.length)));
  const machineId = pool[index];
  return { machineId, targetScore: challengeTargetFor(machineId), awarded: false };
}

/** Returns `records` itself unless `score` strictly beats the slot's record. */
export function applyRecordScore(
  records: readonly number[],
  slotIndex: number,
  score: number,
): number[] {
  const floored = Math.floor(score);
  if (!(floored > records[slotIndex])) return records as number[];
  const next = [...records];
  next[slotIndex] = floored;
  return next;
}

/** The score that passes a shakedown by a tie: `maxRun`, once the record leaves nothing to beat. */
export function maxRunToMatch(record: number, maxRun: number | undefined): number | null {
  return maxRun !== undefined && record >= maxRun ? maxRun : null;
}

export function describeDailyChallenge(c: DailyChallenge): string {
  return `Daily Challenge: score ${c.targetScore}+ on ${MACHINES[c.machineId].name} for +${DAILY_CHALLENGE_REWARD_TICKETS} tickets.`;
}
