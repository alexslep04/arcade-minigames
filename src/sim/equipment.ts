/**
 * Staff equipment and the one-job-item rule: what is in the player's hands, what
 * each action needs, and the take/return actions. Pure; plugs into `dispatch`
 * like jobs.ts.
 */
import { GLASSES_PER_JOB } from './config';
import type { Action, GameState, HeldItem, PlayerId, PlayerState, StaffState, ToolId } from './types';

export const TOOL_IDS: readonly ToolId[] = ['cabinetKey', 'toolkit', 'mop', 'skimmer'];

export const TOOL_LABELS: Record<ToolId, string> = {
  cabinetKey: 'Cabinet Key',
  toolkit: 'Toolkit',
  mop: 'Mop',
  skimmer: 'Skimmer',
};

export const MISSING_EQUIPMENT_FINE_CENTS = 100;

export type GatedAction =
  | 'repair' | 'collect' | 'unjam' | 'skim' | 'pull' | 'boost' | 'wipe' | 'mop';

export const REQUIRED_TOOL: Record<GatedAction, ToolId> = {
  repair: 'toolkit',
  collect: 'cabinetKey',
  unjam: 'toolkit',
  skim: 'skimmer',
  pull: 'cabinetKey',
  boost: 'toolkit',
  wipe: 'toolkit',
  mop: 'mop',
};

/** The first thing the player lacks for `action`, or null when nothing is missing. */
export function missingRequirement(staff: StaffState, action: GatedAction): string | null {
  const tool = REQUIRED_TOOL[action];
  if (staff.heldTool !== tool) return `Needs the ${TOOL_LABELS[tool]}`;
  if ((action === 'boost' || action === 'wipe') && staff.overrideCards <= 0) {
    return 'Needs an Override Card';
  }
  return null;
}

export function canOpenPanel(staff: StaffState): boolean {
  return (staff.heldTool !== null && staff.heldTool !== 'mop') || staff.overrideCards > 0;
}

export function heldItem(state: GameState, playerId: PlayerId): HeldItem | null {
  const staff = state.players[playerId]?.staff;
  if (!staff) return null;
  if (staff.heldTool) return { kind: 'tool', tool: staff.heldTool, coinCents: staff.jobCashCents };
  const job = state.jobs.list.find(
    (j) => j.type === 'collect_glasses' && j.status === 'open' && j.progress > 0,
  );
  return job ? { kind: 'glasses', jobId: job.id, count: job.progress } : null;
}

/** How to empty your hands, or null when they are already empty. */
export function handsFullReason(state: GameState, playerId: PlayerId): string | null {
  const item = heldItem(state, playerId);
  if (!item) return null;
  if (item.kind === 'glasses') {
    // The tray takes only a full set.
    return item.count < GLASSES_PER_JOB ? 'Finish collecting the glasses first' : 'Return the glasses first';
  }
  return item.coinCents > 0
    ? 'Hand the coins to the manager first'
    : `Put back the ${TOOL_LABELS[item.tool]} first`;
}

/** Why a glass of job `jobId` cannot be picked up; more of the set in hand is fine. */
export function glassBlockedReason(state: GameState, playerId: PlayerId, jobId: string): string | null {
  const item = heldItem(state, playerId);
  if (item?.kind === 'glasses' && item.jobId === jobId) return null;
  return handsFullReason(state, playerId);
}

/** Why the held `tool` cannot go back on its spot: the Key stays while it has coins. */
export function returnBlockedReason(state: GameState, playerId: PlayerId, tool: ToolId): string | null {
  const coins = state.players[playerId]?.staff.jobCashCents ?? 0;
  return tool === 'cabinetKey' && coins > 0 ? handsFullReason(state, playerId) : null;
}

/** The tools that are off their spots because of this player. */
export function toolsOut(player: PlayerState): ToolId[] {
  return [player.staff.heldTool, player.locker.tool].filter((tool) => tool !== null);
}

export function returnAllTools(staff: StaffState): StaffState {
  return { ...staff, heldTool: null };
}

/** `TAKE_TOOL` / `RETURN_TOOL`. Returns `state` itself when nothing would change. */
export function applyToolAction(
  state: GameState,
  action: Extract<Action, { type: 'TAKE_TOOL' | 'RETURN_TOOL' }>,
): GameState {
  const { playerId, tool } = action;
  const player = state.players[playerId];
  if (state.phase !== 'shift' || !player || player.crime.shakedownActive) return state;
  const taking = action.type === 'TAKE_TOOL';
  if (taking) {
    if (player.locker.tool === tool || handsFullReason(state, playerId) !== null) return state;
  } else if (player.staff.heldTool !== tool || returnBlockedReason(state, playerId, tool) !== null) {
    return state;
  }
  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: { ...player, staff: { ...player.staff, heldTool: taking ? tool : null } },
    },
  };
}
