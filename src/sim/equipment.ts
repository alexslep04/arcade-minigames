/**
 * Staff equipment and the one-job-item rule: what is in the player's hands, what
 * each action needs, and the take/return actions. Pure; plugs into `dispatch`
 * like jobs.ts.
 */
import { GLASSES_PER_JOB } from './config';
import { isContrabandTool } from './contraband';
import { carriesDeed } from './heist';
import { bayOfJob, bayOfTool, shelvedTools } from './shelves';
import type {
  Action,
  GameState,
  HeldItem,
  JobItemKind,
  JobType,
  PlayerId,
  PlayerState,
  ShelvesState,
  ShiftJob,
  StaffState,
  ToolId,
} from './types';

export const TOOL_IDS: readonly ToolId[] = [
  'cabinetKey', 'toolkit', 'mop', 'skimmer', 'jukeboxKey', 'plunger', 'wireClippers', 'repairKit',
];

/** The tools that open a cabinet panel; an Override Card does too. */
export const PANEL_TOOLS: readonly ToolId[] = ['cabinetKey', 'toolkit', 'skimmer'];

export const TOOL_LABELS: Record<ToolId, string> = {
  cabinetKey: 'Cabinet Key',
  toolkit: 'Toolkit',
  mop: 'Mop',
  skimmer: 'Skimmer',
  jukeboxKey: 'Jukebox Key',
  plunger: 'Plunger',
  wireClippers: 'Wire Clippers',
  repairKit: 'Electrical Kit',
};

/** What each tool is for, to follow its name: "Mop — cleans spills". */
export const TOOL_PURPOSE: Record<ToolId, string> = {
  cabinetKey: 'opens panels and pulls hoppers',
  toolkit: 'repairs cabinets, unjams claws, boosts and wipes',
  mop: 'cleans spills',
  skimmer: 'empties coin boxes into your pocket',
  jukeboxKey: 'opens the jukebox for repairs',
  plunger: 'unclogs toilets',
  wireClippers: 'cuts wires',
  repairKit: 'restores the power after a cut',
};

/** The card's one name, wherever the player meets it. */
export const OVERRIDE_CARD_LABEL = 'Technician Override Card';

/** The jobs done by carrying an item somewhere. */
export type ItemJobType =
  | 'take_trash' | 'restock_vending' | 'refill_soap' | 'restock_stockroom' | 'restock_bar' | 'load_ticket_rolls';

export const JOB_ITEM_KIND: Record<ItemJobType, JobItemKind> = {
  take_trash: 'trash',
  restock_vending: 'crate',
  refill_soap: 'soap',
  restock_stockroom: 'prize_box',
  restock_bar: 'bottle_crate',
  load_ticket_rolls: 'ticket_roll',
};

export function isItemJobType(type: JobType): type is ItemJobType {
  return type in JOB_ITEM_KIND;
}

export const JOB_ITEM_LABELS: Record<JobItemKind, string> = {
  trash: 'Trash Bag',
  crate: 'Drinks Crate',
  soap: 'Soap Refill',
  prize_box: 'Prize Box',
  bottle_crate: 'Bottle Crate',
  ticket_roll: 'Ticket Roll',
};

/** How to get each job item out of your hands. */
const JOB_ITEM_FIRST: Record<JobItemKind, string> = {
  trash: 'Dump the trash bag first',
  crate: 'Deliver the drinks crate first',
  soap: 'Refill the soap dispenser first',
  prize_box: 'Deliver the prize box first',
  bottle_crate: 'Deliver the bottle crate first',
  ticket_roll: 'Load the ticket roll first',
};

export const DEED_LABEL = 'The Deed';

/** Why nothing else can be done with your hands while the deed is in them; nothing puts it down. */
export const DEED_IN_HANDS_REFUSAL = 'Carry the deed out first';

export const MISSING_EQUIPMENT_FINE_CENTS = 100;

export type GatedAction =
  | 'repair' | 'unjam' | 'skim' | 'pull' | 'boost' | 'wipe' | 'mop' | 'jukebox' | 'plunge' | 'restore';

export const REQUIRED_TOOL: Record<GatedAction, ToolId> = {
  repair: 'toolkit',
  unjam: 'toolkit',
  skim: 'skimmer',
  pull: 'cabinetKey',
  boost: 'toolkit',
  wipe: 'toolkit',
  mop: 'mop',
  jukebox: 'jukeboxKey',
  plunge: 'plunger',
  restore: 'repairKit',
};

/** The first thing the player lacks for `action`, or null when nothing is missing. */
export function missingRequirement(staff: StaffState, action: GatedAction): string | null {
  const tool = REQUIRED_TOOL[action];
  if (staff.heldTool !== tool) return `Needs the ${TOOL_LABELS[tool]}`;
  if ((action === 'boost' || action === 'wipe') && staff.overrideCards <= 0) {
    return `Needs a ${OVERRIDE_CARD_LABEL}`;
  }
  return null;
}

export function canOpenPanel(staff: StaffState): boolean {
  return (staff.heldTool !== null && PANEL_TOOLS.includes(staff.heldTool)) || staff.overrideCards > 0;
}

/** Whether an open item job's item is fetched, in hand or on a shelf; a restock job has none between its boxes. */
export function isJobItemFetched({ type, progress }: ShiftJob): boolean {
  return type === 'restock_stockroom' ? progress % 2 === 1 : progress >= 1;
}

/** How many of a restock job's boxes have reached the Prize Counter. */
export function prizeBoxesDelivered(progress: number): number {
  return Math.floor(progress / 2);
}

export function heldItem(state: GameState, playerId: PlayerId): HeldItem | null {
  const staff = state.players[playerId]?.staff;
  if (!staff) return null;
  if (carriesDeed(state)) return { kind: 'deed' };
  if (staff.heldTool) return { kind: 'tool', tool: staff.heldTool };
  const started = state.jobs.list.filter((j) => j.status === 'open' && j.progress > 0);
  const glasses = started.find((j) => j.type === 'collect_glasses');
  if (glasses) return { kind: 'glasses', jobId: glasses.id, count: glasses.progress };
  for (const job of started) {
    if (!isItemJobType(job.type) || !isJobItemFetched(job) || bayOfJob(state.shelves, job.id)) continue;
    const kind = JOB_ITEM_KIND[job.type];
    return kind === 'prize_box'
      ? { kind, jobId: job.id, delivered: prizeBoxesDelivered(job.progress) }
      : { kind, jobId: job.id };
  }
  return null;
}

/** How to empty your hands, or null when they are already empty. */
export function handsFullReason(state: GameState, playerId: PlayerId): string | null {
  const item = heldItem(state, playerId);
  if (!item) return null;
  if (item.kind === 'deed') return DEED_IN_HANDS_REFUSAL;
  if (item.kind === 'glasses') {
    // The bartender takes only a full set.
    return item.count < GLASSES_PER_JOB
      ? 'Finish collecting the glasses first'
      : 'Hand the glasses to the bartender first';
  }
  return item.kind === 'tool'
    ? `Put back the ${TOOL_LABELS[item.tool]} first`
    : JOB_ITEM_FIRST[item.kind];
}

/** Why a glass cannot be picked up; any glass may join fewer than a full set in hand. */
export function glassBlockedReason(state: GameState, playerId: PlayerId): string | null {
  const item = heldItem(state, playerId);
  if (item?.kind === 'glasses' && item.count < GLASSES_PER_JOB) return null;
  return handsFullReason(state, playerId);
}

/** Where a tool is while it is off its home spot, whoever has it there; null when it is home. There is one of each. */
export function toolPlace(state: GameState, tool: ToolId): 'hand' | 'locker' | 'shelf' | null {
  const players = Object.values(state.players);
  if (players.some((player) => player.staff.heldTool === tool)) return 'hand';
  if (players.some((player) => player.locker.tool === tool)) return 'locker';
  return bayOfTool(state.shelves, tool) ? 'shelf' : null;
}

/**
 * The tools that are off their spots because of this player and fined at shift
 * end, those he left on the `shelves` included. Contraband tools are not: they are
 * confiscated from a hand or a shelf, kept in the locker, never fined.
 */
export function toolsOut(player: PlayerState, shelves?: ShelvesState): ToolId[] {
  return [player.staff.heldTool, player.locker.tool, ...(shelves ? shelvedTools(shelves, player.id) : [])]
    .filter((tool): tool is ToolId => tool !== null && !isContrabandTool(tool));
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
    if (toolPlace(state, tool) !== null || handsFullReason(state, playerId) !== null) return state;
  } else if (player.staff.heldTool !== tool) {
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
