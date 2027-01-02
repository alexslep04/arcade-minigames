/**
 * The storage hall's shelves: which bays are free today, and what the player has put in them.
 * One pure layout for the rules here and for the goods the world draws. Pure; plugs into
 * `dispatch` like locker.ts.
 */
import { DEED_IN_HANDS_REFUSAL, handsFullReason, heldItem, isItemJobType, JOB_ITEM_KIND, JOB_ITEM_LABELS } from './equipment';
import type {
  Action, GameState, HeldItem, MachineId, PlayerId, ShelfBayId, ShelfItem, ShelvesState, ToolId,
} from './types';

/** 0 is a rack's West or North side, 1 its East or South one. */
export type ShelfSide = 0 | 1;

export interface ShelfBay {
  id: ShelfBayId;
  /** In the order of `SHELF_RACKS`, and of the world's racks. */
  rack: number;
  side: ShelfSide;
  /** From the bottom shelf up. */
  tier: number;
  /** From the West or the North end. */
  column: number;
  /** Free today: nothing of the arcade's own stands there. */
  open: boolean;
  /** Bays side by side with the same number hold one lot of goods. Counted along each row. */
  group: number;
  /** Which look its goods have, 0 to SHELF_LOOKS - 1. */
  look: number;
}

/** Every one of them in reach from the aisle. */
export const SHELF_TIERS = 4;
export const SHELF_LOOKS = 12;
const MAX_RUN = 3;

const ROW = { columns: 8, reserved: [[], []] } as const;
/** The racks' bays along each side. `reserved` columns are always full: on the last rack, the bottles and the ticket rolls jobs fetch. */
export const SHELF_RACKS: readonly {
  columns: number; reserved: readonly [readonly number[], readonly number[]];
}[] = [ROW, ROW, ROW, ROW, { columns: 6, reserved: [[], [1, 4]] }];

const bayId = (rack: number, side: ShelfSide, tier: number, column: number): ShelfBayId => `shelf_${rack}_${side}_${tier}_${column}`;

/** Row by row: a rack's side, then its tiers, then along each. */
function eachRow<T>(row: (rack: number, side: ShelfSide, tier: number) => readonly T[]): T[] {
  return SHELF_RACKS.flatMap((_, rack) => ([0, 1] as const).flatMap((side) =>
    Array.from({ length: SHELF_TIERS }, (_, tier) => row(rack, side, tier)).flat()));
}

/** Every bay there is, free or not. */
export const SHELF_BAY_IDS: readonly ShelfBayId[] = eachRow((rack, side, tier) =>
  Array.from({ length: SHELF_RACKS[rack].columns }, (_, column) => bayId(rack, side, tier, column)));
const BAY_IDS: ReadonlySet<string> = new Set(SHELF_BAY_IDS);

export function isShelfBayId(id: string): id is ShelfBayId {
  return BAY_IDS.has(id);
}

/** What `ShelvesState.seed` may be: a whole number of 32 bits. */
export function isShelfSeed(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
}

/** Its own numbers from 0 to 1, so that no other roll of the game moves. */
function numbers(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One shelf: one to three bays free of eight, or one or two of six, and lots of up to three bays between them. */
function layRow(seed: number, rack: number, side: ShelfSide, tier: number): ShelfBay[] {
  const { columns, reserved } = SHELF_RACKS[rack];
  const roll = numbers(seed ^ Math.imul(rack * 2 * SHELF_TIERS + side * SHELF_TIERS + tier + 1, 0x9e3779b1));
  const upTo = (n: number): number => Math.floor(roll() * n);
  const open = new Set<number>();
  const canOpen = (column: number) => column < columns && !open.has(column) && !reserved[side].includes(column);
  const wanted = 1 + upTo(columns / 2 - 1);
  while (open.size < wanted) {
    const free = Array.from({ length: columns }, (_, column) => column).filter(canOpen);
    let column = free[upTo(free.length)];
    for (let left = 1 + upTo(wanted - open.size); left > 0 && canOpen(column); left--) open.add(column++);
  }
  let [group, left, look] = [-1, 0, 0];
  return Array.from({ length: columns }, (_, column) => {
    const isOpen = open.has(column);
    if (left === 0 || open.has(column) !== open.has(column - 1)) {
      group++;
      left = 1 + upTo(MAX_RUN);
      look = upTo(SHELF_LOOKS);
    }
    left = isOpen ? left : left - 1;
    return { id: bayId(rack, side, tier, column), rack, side, tier, column, open: isOpen, group, look };
  });
}

interface DayLayout { seed: number; bays: readonly ShelfBay[]; open: ReadonlySet<ShelfBayId> }
/** The last one asked for: it is the same all day. */
let latest: DayLayout | null = null;

function layoutOf(seed: number): DayLayout {
  if (latest?.seed !== seed) {
    const bays = eachRow((rack, side, tier) => layRow(seed, rack, side, tier));
    latest = { seed, bays, open: new Set(bays.filter((bay) => bay.open).map((bay) => bay.id)) };
  }
  return latest;
}

/** Every bay as it is on the day of that seed, in the order of `SHELF_BAY_IDS`. */
export function shelfLayout(seed: number): readonly ShelfBay[] {
  return layoutOf(seed).bays;
}

/** The bays that day with room for something. */
export function openBays(seed: number): ReadonlySet<ShelfBayId> {
  return layoutOf(seed).open;
}

/** Empty shelves for a new shift. Their layout comes from the day's cabinets, so nothing is drawn for it. */
export function createShelves(shift: number, machineSlotAssignment: readonly MachineId[]): ShelvesState {
  let seed = 0x811c9dc5;
  for (const char of `${shift}:${machineSlotAssignment.join()}`) {
    seed = Math.imul(seed ^ char.charCodeAt(0), 0x01000193) >>> 0;
  }
  return { seed, stored: {} };
}

/** The job supplies small enough for a shelf. Every tool fits. */
export const SHELF_JOB_ITEMS = ['soap', 'ticket_roll'] as const;

function fitsShelf(item: HeldItem): item is ShelfItem {
  return item.kind === 'tool' || (SHELF_JOB_ITEMS as readonly string[]).includes(item.kind);
}

const entries = ({ stored }: Pick<ShelvesState, 'stored'>) =>
  Object.entries(stored) as [ShelfBayId, NonNullable<ShelvesState['stored'][ShelfBayId]>][];

export function bayOfTool(shelves: ShelvesState, tool: ToolId): ShelfBayId | null {
  return entries(shelves).find(([, { item }]) => item.kind === 'tool' && item.tool === tool)?.[0] ?? null;
}

/** Where that job's item waits, or null when it is on no shelf. */
export function bayOfJob(shelves: ShelvesState, jobId: string): ShelfBayId | null {
  return entries(shelves).find(([, { item }]) => item.kind !== 'tool' && item.jobId === jobId)?.[0] ?? null;
}

/** The tools on the shelves; only those `playerId` put there, if given. */
export function shelvedTools(shelves: ShelvesState, playerId?: PlayerId): ToolId[] {
  return entries(shelves).flatMap(([, { item, playerId: by }]) =>
    (item.kind === 'tool' && (playerId === undefined || by === playerId) ? [item.tool] : []));
}

/** Why what is in the player's hands cannot go in that bay, or null when it can. */
export function shelfPutRefusal(state: GameState, playerId: PlayerId, bay: ShelfBayId): string | null {
  const item = heldItem(state, playerId);
  if (!item) return 'Nothing in your hands';
  if (item.kind === 'deed') return DEED_IN_HANDS_REFUSAL;
  if (item.kind === 'glasses') return "Glasses don't go on the shelves";
  if (!fitsShelf(item)) return `The ${JOB_ITEM_LABELS[item.kind].toLowerCase()} is too big for a shelf`;
  return !openBays(state.shelves.seed).has(bay) || state.shelves.stored[bay] ? 'No room here' : null;
}

/** `SHELF_PUT` / `SHELF_TAKE`. Returns `state` itself when nothing would change. */
export function applyShelf(
  state: GameState,
  action: Extract<Action, { type: 'SHELF_PUT' | 'SHELF_TAKE' }>,
): GameState {
  const { playerId, bay } = action;
  const player = state.players[playerId];
  if (state.phase !== 'shift' || !player || player.crime.shakedownActive) return state;
  const { shelves } = state;
  const hold = (heldTool: ToolId | null): GameState['players'] =>
    ({ ...state.players, [playerId]: { ...player, staff: { ...player.staff, heldTool } } });
  if (action.type === 'SHELF_PUT') {
    const item = heldItem(state, playerId);
    if (!item || !fitsShelf(item) || shelfPutRefusal(state, playerId, bay) !== null) return state;
    return {
      ...state,
      shelves: { ...shelves, stored: { ...shelves.stored, [bay]: { item, playerId } } },
      // A job's item is in the hands because it is on no shelf: see `heldItem`.
      players: item.kind === 'tool' ? hold(null) : state.players,
    };
  }
  const entry = isShelfBayId(bay) ? shelves.stored[bay] : undefined;
  if (!entry || handsFullReason(state, playerId) !== null) return state;
  const { [bay]: _, ...stored } = shelves.stored;
  return {
    ...state,
    shelves: { ...shelves, stored },
    players: entry.item.kind === 'tool' ? hold(entry.item.tool) : state.players,
  };
}

/** Takes the item of every job that is no longer open off the shelves. Called after every action. */
export function dropClosedJobItems(state: GameState): GameState {
  const all = entries(state.shelves);
  const kept = all.filter(([, { item }]) =>
    item.kind === 'tool' || state.jobs.list.some((job) => job.id === item.jobId && job.status === 'open'
      && isItemJobType(job.type) && JOB_ITEM_KIND[job.type] === item.kind));
  return kept.length === all.length ? state
    : { ...state, shelves: { ...state.shelves, stored: Object.fromEntries(kept) } };
}

/** Clears the shelves at the end of a shift: the tools are home, and a supply left there has to be fetched anew. */
export function clearShelves(state: GameState): GameState {
  const all = entries(state.shelves);
  if (all.length === 0) return state;
  const left = new Set(all.map(([, { item }]) => (item.kind === 'tool' ? null : item.jobId)));
  return {
    ...state,
    shelves: { ...state.shelves, stored: {} },
    jobs: { ...state.jobs, list: state.jobs.list.map((job) => (left.has(job.id) ? { ...job, progress: 0 } : job)) },
  };
}
