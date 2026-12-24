import type { DailyChallenge, MachineId } from '../sim/types';

/** Text on a cabinet's record plate. */
export function cabinetPlateText(record: number, isChallenge: boolean): string {
  return isChallenge ? `★ TODAY'S BEST ${record}` : `TODAY'S BEST ${record}`;
}

/** Tail appended to a cabinet's interact prompt. */
export function cabinetPromptSuffix(
  record: number | undefined,
  challenge: DailyChallenge | null,
  machineId: MachineId,
): string {
  const best = record !== undefined ? ` · Today's Best ${record}` : '';
  const star =
    challenge && !challenge.awarded && challenge.machineId === machineId
      ? ` · ★ Challenge ${challenge.targetScore}`
      : '';
  return best + star;
}
