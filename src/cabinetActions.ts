/**
 * V3B2 controls on a cabinet, claw or spill: the prompt lines under the HUD
 * pill, the job the work key (F) runs on what is aimed at, and the panel gate.
 * Pure: every line is token text (`[E]`, `[Hold G]`) for `formatPrompt`.
 */
import { canOpenPanel, missingRequirement } from './sim/equipment';
import { JOB_ACTION_LABELS } from './sim/jobs';
import type { GameState, JobType, PlayerId, StaffState } from './sim/types';
import { panelTargetFor } from './stealthFlow';
import type { InteractableId } from './world/interactables';

export interface PromptLine {
  text: string;
  enabled: boolean;
}

export type WorkTarget =
  | { kind: 'repair'; slot: number; jobId: string }
  | { kind: 'collect'; slot: number; jobId: string }
  | { kind: 'unjam'; claw: number; jobId: string }
  | { kind: 'mop'; spill: number; jobId: string };

export const PANEL_NO_ACCESS_TOAST =
  'You need the Cabinet Key (hook at the manager booth) or an Override Card.';

/** What completing a Hold E on a cabinet does: open its panel, or refuse (and never play). */
export function panelHoldOutcome(staff: StaffState): 'open' | 'no-access' {
  return canOpenPanel(staff) ? 'open' : 'no-access';
}

function line(text: string, reason: string | null): PromptLine {
  return reason ? { text: `${text} — ${reason}`, enabled: false } : { text, enabled: true };
}

/**
 * The lines under a cabinet's play pill, in order: the panel (a tap opens a
 * broken cabinet's, a hold any other's), the F job, then the Hold G skim
 * while the coin box holds cash and the player carries the Cabinet Key or the
 * Skimmer. Unavailable lines carry their reason.
 */
export function cabinetPromptLines(state: GameState, playerId: PlayerId, slot: number): PromptLine[] {
  const staff = state.players[playerId]?.staff;
  if (!staff) return [];
  const broken = state.cabinets.broken[slot] ?? false;
  const lines = [
    line(`${broken ? '[E]' : '[Hold E]'} Open Panel`, canOpenPanel(staff) ? null : 'Needs the Cabinet Key'),
  ];
  const job = workTargetFor(state, `cabinet_${slot}` as InteractableId);
  if (job?.kind === 'repair' || job?.kind === 'collect') {
    lines.push(line(`[F] ${JOB_ACTION_LABELS[job.kind]}`, missingRequirement(staff, job.kind)));
  }
  // Ruling R7: the skim line is for players carrying a skim tool, not every idle cabinet.
  if ((state.cabinets.coinBoxCents[slot] ?? 0) > 0 && (staff.cabinetKey || staff.skimmer)) {
    lines.push(line('[Hold G] Skim', missingRequirement(staff, 'skim')));
  }
  return lines;
}

function openJobId(state: GameState, type: JobType, target: number): string | null {
  return state.jobs.list.find((j) => j.type === type && j.target === target && j.status === 'open')?.id ?? null;
}

/** The open job the work key runs on `hitId`, or null (F does nothing there). */
export function workTargetFor(state: GameState, hitId: InteractableId | null): WorkTarget | null {
  if (!hitId) return null;
  const spill = /^spill_(\d+)$/.exec(hitId);
  if (spill) {
    const jobId = openJobId(state, 'clean_spill', Number(spill[1]));
    return jobId ? { kind: 'mop', spill: Number(spill[1]), jobId } : null;
  }
  const target = panelTargetFor(hitId);
  if (!target) return null;
  if (target.kind === 'claw') {
    const jobId = openJobId(state, 'unjam_claw', target.claw);
    return jobId ? { kind: 'unjam', claw: target.claw, jobId } : null;
  }
  const repair = openJobId(state, 'repair', target.slot);
  if (repair) return { kind: 'repair', slot: target.slot, jobId: repair };
  const collect = openJobId(state, 'collect_coins', target.slot);
  return collect ? { kind: 'collect', slot: target.slot, jobId: collect } : null;
}
