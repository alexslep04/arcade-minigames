/**
 * Staff equipment: which tools are off their home spots, what each action
 * needs, and the take/return actions. Pure; plugs into `dispatch` like jobs.ts.
 */
import type { Action, GameState, StaffState, ToolId } from './types';

export const TOOL_IDS: readonly ToolId[] = ['cabinetKey', 'toolkit', 'mop', 'skimmer'];

/** Tools that must be back on their spot at shift end. The skimmer is not one. */
export const STAFF_EQUIPMENT: readonly ToolId[] = ['cabinetKey', 'toolkit', 'mop'];

export const TOOL_LABELS: Record<ToolId, string> = {
  cabinetKey: 'Cabinet Key',
  toolkit: 'Toolkit',
  mop: 'Mop',
  skimmer: 'Skimmer',
};

export const MISSING_EQUIPMENT_FINE_CENTS = 100;

export type GatedAction =
  | 'repair' | 'collect' | 'unjam' | 'skim' | 'pull' | 'boost' | 'wipe' | 'mop';

const REQUIRED_TOOLS: Record<GatedAction, readonly ToolId[]> = {
  repair: ['cabinetKey', 'toolkit'],
  collect: ['cabinetKey'],
  unjam: ['cabinetKey', 'toolkit'],
  skim: ['cabinetKey', 'skimmer'],
  pull: ['cabinetKey'],
  boost: ['toolkit'],
  wipe: ['toolkit'],
  mop: ['mop'],
};

/** The first thing the player lacks for `action`, or null when nothing is missing. */
export function missingRequirement(staff: StaffState, action: GatedAction): string | null {
  const tool = REQUIRED_TOOLS[action].find((id) => !staff[id]);
  if (tool) return `Needs the ${TOOL_LABELS[tool]}`;
  if ((action === 'boost' || action === 'wipe') && staff.overrideCards <= 0) {
    return 'Needs an Override Card';
  }
  return null;
}

export function canOpenPanel(staff: StaffState): boolean {
  return staff.cabinetKey || staff.overrideCards > 0;
}

export function carriedTools(staff: StaffState): ToolId[] {
  return TOOL_IDS.filter((id) => staff[id]);
}

export function carriedStaffEquipment(staff: StaffState): ToolId[] {
  return STAFF_EQUIPMENT.filter((id) => staff[id]);
}

export function returnAllTools(staff: StaffState): StaffState {
  return { ...staff, cabinetKey: false, toolkit: false, mop: false, skimmer: false };
}

/** `TAKE_TOOL` / `RETURN_TOOL`. Returns `state` itself when nothing would change. */
export function applyToolAction(
  state: GameState,
  action: Extract<Action, { type: 'TAKE_TOOL' | 'RETURN_TOOL' }>,
): GameState {
  const player = state.players[action.playerId];
  if (state.phase !== 'shift' || !player || player.crime.shakedownActive) return state;
  const carried = action.type === 'TAKE_TOOL';
  if (player.staff[action.tool] === carried) return state;
  return {
    ...state,
    players: {
      ...state.players,
      [action.playerId]: { ...player, staff: { ...player.staff, [action.tool]: carried } },
    },
  };
}
