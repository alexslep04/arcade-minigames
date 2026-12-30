/**
 * V3B2 controls on a cabinet, claw or other job target: the prompt lines
 * under the HUD pill, the job the work key (F) runs on what is aimed at, the
 * panel gate, and what leaving a cabinet game dispatches.
 * Pure: every line is token text (`[E]`, `[Hold G]`) for `formatPrompt`.
 */
import type { MinigameResult } from './minigames/types';
import { canOpenPanel, heldItem, missingRequirement, OVERRIDE_CARD_LABEL } from './sim/equipment';
import { canLoadTicketRoll, JOB_ACTION_LABELS } from './sim/jobs';
import { isCabinetOutOfOrder } from './sim/power';
import type { Action, GameState, JobType, MachineId, PlayerId, StaffState } from './sim/types';
import { panelTargetFor } from './stealthFlow';
import { parseToiletId } from './world/interactables';

export interface PromptLine {
  text: string;
  enabled: boolean;
}

export type WorkTarget =
  | { kind: 'repair'; slot: number; jobId: string }
  | { kind: 'unjam'; claw: number; jobId: string }
  | { kind: 'mop'; spill: number; jobId: string }
  | { kind: 'jukebox'; jobId: string }
  | { kind: 'plunge'; toilet: number; jobId: string }
  | { kind: 'restore_power'; jobId: string };

export const PANEL_NO_ACCESS_TOAST =
  `You need the Cabinet Key, Toolkit, Skimmer or a ${OVERRIDE_CARD_LABEL}.`;

/** What completing a Hold E on a cabinet does: open its panel, or refuse (and never play). */
export function panelHoldOutcome(staff: StaffState): 'open' | 'no-access' {
  return canOpenPanel(staff) ? 'open' : 'no-access';
}

function line(text: string, reason: string | null): PromptLine {
  return reason ? { text: `${text} — ${reason}`, enabled: false } : { text, enabled: true };
}

/**
 * The lines under a cabinet's play pill, in order: the panel (a tap opens an
 * out-of-order cabinet's, a hold any other's), the F job, then the Hold G skim
 * while the coin box holds cash and the player holds the Skimmer. Unavailable
 * lines carry their reason. None with a ticket roll for it in hand: `E` loads that
 * first. With no roll in hand, a last line says where a cabinet's is.
 */
export function cabinetPromptLines(state: GameState, playerId: PlayerId, slot: number): PromptLine[] {
  const staff = state.players[playerId]?.staff;
  if (!staff || canLoadTicketRoll(state, playerId, slot)) return [];
  const outOfOrder = isCabinetOutOfOrder(state, slot);
  const lines = [
    line(`${outOfOrder ? '[E]' : '[Hold E]'} Open Panel`, canOpenPanel(staff) ? null : 'Needs the Cabinet Key, Toolkit or Skimmer'),
  ];
  const job = workTargetFor(state, `cabinet_${slot}`);
  if (job?.kind === 'repair') {
    lines.push(line(`[F] ${JOB_ACTION_LABELS[job.kind]}`, missingRequirement(staff, job.kind)));
  }
  // Ruling R7: the skim line is for players holding the skim tool, not every idle cabinet.
  if ((state.cabinets.coinBoxCents[slot] ?? 0) > 0 && staff.heldTool === 'skimmer') {
    lines.push(line('[Hold G] Skim', null));
  }
  if (openJobId(state, 'load_ticket_rolls', slot) && heldItem(state, playerId)?.kind !== 'ticket_roll') {
    lines.push(line('Load Ticket Roll (Job)', 'Get one from the basement storage'));
  }
  return lines;
}

function openJobId(state: GameState, type: JobType, target: number): string | null {
  return state.jobs.list.find((j) => j.type === type && j.target === target && j.status === 'open')?.id ?? null;
}

/** The open job the work key runs on `hitId`, or null (F does nothing there). */
export function workTargetFor(state: GameState, hitId: string | null): WorkTarget | null {
  if (!hitId) return null;
  const spill = /^spill_(\d+)$/.exec(hitId);
  if (spill) {
    const jobId = openJobId(state, 'clean_spill', Number(spill[1]));
    return jobId ? { kind: 'mop', spill: Number(spill[1]), jobId } : null;
  }
  if (hitId === 'jukebox') {
    const jobId = openJobId(state, 'repair_jukebox', 0);
    return jobId ? { kind: 'jukebox', jobId } : null;
  }
  if (hitId === 'electrical_main_panel') {
    const jobId = openJobId(state, 'restore_power', 0);
    return jobId ? { kind: 'restore_power', jobId } : null;
  }
  const toilet = parseToiletId(hitId);
  if (toilet !== null) {
    const jobId = openJobId(state, 'unclog_toilet', toilet);
    return jobId ? { kind: 'plunge', toilet, jobId } : null;
  }
  const target = panelTargetFor(hitId);
  if (!target) return null;
  if (target.kind === 'claw') {
    const jobId = openJobId(state, 'unjam_claw', target.claw);
    return jobId ? { kind: 'unjam', claw: target.claw, jobId } : null;
  }
  const repair = openJobId(state, 'repair', target.slot);
  return repair ? { kind: 'repair', slot: target.slot, jobId: repair } : null;
}

/**
 * What leaving a cabinet game dispatches: before its start the entry is
 * cancelled (no charge, no play); after it the result is recorded, as a
 * forfeit unless the game ended on its own.
 */
export function arcadeExitAction(
  playerId: PlayerId,
  machineId: MachineId,
  result: MinigameResult,
  started: boolean,
): Action {
  if (!started) return { type: 'CANCEL_MACHINE_ENTRY', playerId };
  return {
    type: 'RECORD_ARCADE_RESULT',
    playerId,
    machineId,
    baseTickets: result.baseTickets,
    forfeited: !result.completedNaturally,
  };
}

/**
 * What the shift running out dispatches for an open cabinet game: before its
 * start the entry is cancelled, as with Esc; after it the forced result is
 * recorded as a finished play (never a forfeit).
 */
export function arcadeTimeUpAction(
  playerId: PlayerId,
  machineId: MachineId,
  forced: MinigameResult,
  started: boolean,
): Action {
  return arcadeExitAction(playerId, machineId, { ...forced, completedNaturally: true }, started);
}
