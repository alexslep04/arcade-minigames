import * as THREE from 'three';
import type { XZ } from './crowd';
import { floorsMeet, groundPath, groundY, placeOfEye, storeyAtY } from './floors';
import { OUTER_DOOR_LABELS, isOuterDoorId, type OuterDoorId } from './outerDoors';
import { cabinetPromptSuffix } from './recordDisplay';
import type { PlayerSeat, PlayerSeatId, SeatState } from './playerSeats';
import {
  ALL_MACHINE_IDS,
  CLAW_MACHINE_TICKET_COST,
  GLASSES_PER_JOB,
  HIGH_LOW_DICE_CONFIG,
  LOCAL_PLAYER_ID,
  MACHINES,
  ROULETTE_CONFIG,
  DELUXE_PRICE_CENTS,
  SODA_BUFF_SECONDS,
  SODAS,
  VENDING_PRICE_CENTS,
  STOCKROOM_BOXES_PER_JOB,
  STOCKROOM_TICKETS,
  WALLET_RETURN_TICKETS,
} from '../sim/config';
import { FREE_PLAY_LABELS, freePlaySource, getEffectiveMachineCostCents } from '../sim/engine';
import { canLoadTicketRoll, glassesReadyJob, isJammedClaw, openJobTargets } from '../sim/jobs';
import {
  JOB_ITEM_KIND,
  JOB_ITEM_LABELS,
  TOOL_IDS,
  TOOL_LABELS,
  TOOL_PURPOSE,
  DEED_IN_HANDS_REFUSAL,
  canOpenPanel,
  glassBlockedReason,
  handsFullReason,
  heldItem,
  isJobItemFetched,
  missingRequirement,
  prizeBoxesDelivered,
  type ItemJobType,
} from '../sim/equipment';
import { carriesDeed, vaultDialsRefusal, vaultKeypadRefusal } from '../sim/heist';
import { isCabinetOutOfOrder, isPowerOut } from '../sim/power';
import { lockerQuotaHint } from '../sim/savings';
import { bayOfJob, bayOfTool, isShelfBayId, shelfPutRefusal } from '../sim/shelves';
import { stockroomRefusal } from '../sim/staffWing';
import { isVendingSoldOut } from '../sim/vending';
import { jammedClawPrompt } from '../stealthFlow';
import { SOAP_DISPENSERS, TOILET_SPOTS, TRASH_BINS, type VendingId } from './jobSpots';
import { isJukeboxId, type JukeboxId } from './jukeboxes';
import { KEYCARD_DOORS, isKeycardDoorId, type KeycardDoorId } from './lockedRooms';
import { deluxeChoice, parseVendingId, type DeluxeId } from './vendingMachines';
import type { LiftButtonId } from './goodsLift';
import { shelfRowName } from './storageLayout';
import type { VentId } from './vent';
import type {
  DiceBetTarget,
  GameState,
  MachineId,
  RouletteBetType,
  ShelfBayId,
  ToolId,
} from '../sim/types';

type SeatIndex = 0 | 1 | 2;
export type ClawMachineId = `claw_machine_${SeatIndex}`;
export type SlotInteractableId = `slots_${SeatIndex | 3 | 4 | 5 | 6 | 7}`;
export type BlackjackSeatId = `blackjack${'' | '_1'}_seat_${SeatIndex}`;
export type CasinoWarSeatId = `casino_war_seat_${SeatIndex}`;
export type MonteSeatId = `monte_seat_${SeatIndex}`;
export type PlinkoId = 'plinko_0' | 'plinko_1';

export type RouletteSeatId =
  | 'roulette_seat_0'
  | 'roulette_seat_1'
  | 'roulette_seat_2'
  | 'roulette_seat_3'
  | 'roulette_seat_4'
  | 'roulette_seat_5';

export type BaccaratSeatId =
  | 'baccarat_seat_0'
  | 'baccarat_seat_1'
  | 'baccarat_seat_2';

export type DiceSeatId = 'dice_seat_0' | 'dice_seat_1' | 'dice_seat_2';

export type OutOfOrderId = `out_of_order_${number}`;

export type MachineSlotInteractableId = `cabinet_${number}`;
export type SpillId = `spill_${number}`;
/** A tool's home spot: in the maintenance room, or the security room shelf. */
export type ToolSpotId = `tool_spot_${ToolId}`;
export type GlassId = `glass_${number}_${number}`;
/** A job target, by its index in `TRASH_BINS`, `SOAP_DISPENSERS` or `TOILET_SPOTS`. */
export type TrashBinId = `trash_bin_${number}`;
export type SoapDispenserId = `soap_dispenser_${number}`;
export type ToiletId = `toilet_${number}`;
/** A hiding spot, by its index in `SCAVENGE_SPOTS`. */
import type { HideCrateId } from './hideCrates';

export function isHideCrateId(id: string): id is HideCrateId {
  return /^hide_crate_[0-9]+$/.test(id);
}

export type ScavengeSpotId = `scavenge_${number}`;

/** What the player can do something at in the staff wing, and the security room's evidence locker. */
export type WingPropId = 'office_safe' | 'office_desk_drawer' | 'stockroom_ticket_crate' | 'stockroom_disguise_crate' |
  'stockroom_boxes' | 'evidence_locker';

/** The electrical room's two panels: the arcade's power, and the cameras' wires. */
export type ElectricalPanelId = 'electrical_main_panel' | 'electrical_camera_panel';

export type DoorInteractableId =
  | OuterDoorId
  | `south_stall_door_${0 | 1 | 2 | 3 | 4}`
  | `casino_stall_door_${0 | 1 | 2}`
  | 'stall_door_0'
  | 'stall_door_1'
  | 'stall_door_2'
  | 'stall_door_3'
  | 'stall_door_4'
  | 'employee_stall_door';

export type RouletteBetInteractableId = `roulette_bet_${string}`;

export type RouletteDirectId =
  | 'roulette_wheel_spin'
  | 'roulette_clear_bets'
  | RouletteBetInteractableId;

export { isOuterDoorId, type OuterDoorId } from './outerDoors';

export type DiceBetInteractableId =
  | 'dice_bet_under_7'
  | 'dice_bet_exact_7'
  | 'dice_bet_over_7';

export type DiceDirectId =
  | DiceBetInteractableId
  | 'dice_roll'
  | 'dice_clear_bets';

export type InteractableId =
  | ClawMachineId
  | CasinoWarSeatId
  | MonteSeatId
  | PlinkoId
  | 'money_wheel'
  | 'scratch_kiosk'
  | 'manager'
  | 'prize_counter'
  | 'lost_and_found'
  | MachineId
  | MachineSlotInteractableId
  | OutOfOrderId
  | DoorInteractableId
  | BlackjackSeatId
  | RouletteSeatId
  | BaccaratSeatId
  | DiceSeatId
  | RouletteDirectId
  | DiceDirectId
  | SlotInteractableId
  | 'loan_shark'
  | 'bartender'
  | 'fence'
  | 'job_board'
  | SpillId
  | GlassId
  | HideCrateId
  | ScavengeSpotId
  | TrashBinId
  | SoapDispenserId
  | ToiletId
  | 'employee_locker'
  | 'guidebook'
  | 'maintenance_fridge'
  | 'soap_shelf'
  | 'bottle_shelf'
  | 'ticket_roll_shelf'
  | 'garbage_disposal'
  | DeluxeId
  | VendingId
  | JukeboxId
  | WingPropId
  | ElectricalPanelId
  | 'vault_keypad'
  | 'vault_dials'
  | 'front_entrance'
  | LiftButtonId
  | VentId
  | PlayerSeatId
  | ShelfBayId
  | ToolSpotId;

export interface InteractableHit {
  id: InteractableId;
  prompt: string;
  actionable: boolean;
}

/** What is left to take in the staff wing and the evidence locker. */
export interface WingContext {
  safeCracked: boolean;
  drawerTaken: boolean;
  stockroomTaken: boolean;
  /** Why the disguise crate gives nothing, or null when it does. */
  stockroomDisguiseRefusal: string | null;
  evidence: { cashCents: number; tickets: number; wallets: number };
}

export interface InteractableContext {
  occupiedMachines?: ReadonlySet<string>;
  doorOpenStates?: Readonly<Partial<Record<DoorInteractableId, boolean>>>;
  /** Stall doors occupied by an NPC: shown as occupied and not actionable. */
  lockedDoors?: ReadonlySet<DoorInteractableId>;
  /** Stall doors held open by an unclog job: shown as out of order and not actionable. */
  outOfOrderStalls?: ReadonlySet<DoorInteractableId>;
  rouletteSpinning?: boolean;
  diceRolling?: boolean;
  /**
   * Spec 3.8: casino seats and stands a customer has reserved or is using.
   * Shown as Seat Taken and not actionable. Felt bet ids are never in it.
   */
  takenSeats?: ReadonlySet<string>;
  /** V6: whether the player can take a seat from where he stands. Null shows nothing. */
  playerSeatState?: (id: PlayerSeatId) => SeatState | null;
  /** V3C2, V4E: the keycard doors that open to the player; any other reads locked while it is shut. */
  unlockedKeycardDoors?: ReadonlySet<KeycardDoorId>;
  /** V5D: the player is in the vault, whose door always opens from there. */
  inVaultRoom?: boolean;
  /** V7: the player is on the fire stairs' side of the fire exit, where its bar is. */
  behindFireExit?: boolean;
  /** V4E: without it the wing's props show nothing. */
  wing?: WingContext;
  /** V7: what the goods lift's buttons and the vent's grilles offer; null, or without it, nothing. */
  cratePrompt?: (id: HideCrateId) => { prompt: string; actionable: boolean };
  crossingPrompt?: (id: LiftButtonId | VentId) => { prompt: string; actionable: boolean } | null;
}

export interface ParsedRouletteBetId {
  betType: RouletteBetType;
  straightNumber?: number;
  label: string;
}

const MACHINE_ID_SET = new Set<string>(ALL_MACHINE_IDS);

export function isClawMachineId(id: string): id is ClawMachineId {
  return /^claw_machine_[0-2]$/.test(id);
}

export function isSpillId(id: string): id is SpillId {
  return /^spill_\d+$/.test(id);
}

export function isScavengeSpotId(id: string): id is ScavengeSpotId {
  return /^scavenge_\d+$/.test(id);
}

const LIFT_BUTTON_IDS: ReadonlySet<string> = new Set<LiftButtonId>(['lift_call_middle', 'lift_call_basement', 'lift_down', 'lift_up']);

export function isLiftButtonId(id: string): id is LiftButtonId {
  return LIFT_BUTTON_IDS.has(id);
}

export function isVentId(id: string): id is VentId {
  return id === 'vent_restroom' || id === 'vent_storage';
}

export function parseGlassId(id: string): { set: number; index: number } | null {
  const match = /^glass_(\d+)_(\d+)$/.exec(id);
  return match ? { set: Number(match[1]), index: Number(match[2]) } : null;
}

export function isGlassId(id: string): id is GlassId {
  return parseGlassId(id) !== null;
}

/** The index in `prefix + index`, or null for any other id or an index past `count`. */
function parseTargetIndex(id: string, prefix: string, count: number): number | null {
  const digits = id.startsWith(prefix) ? id.slice(prefix.length) : '';
  return /^(0|[1-9]\d*)$/.test(digits) && Number(digits) < count ? Number(digits) : null;
}

export function parseTrashBinId(id: string): number | null {
  return parseTargetIndex(id, 'trash_bin_', TRASH_BINS.length);
}

export function isTrashBinId(id: string): id is TrashBinId {
  return parseTrashBinId(id) !== null;
}

export function parseSoapDispenserId(id: string): number | null {
  return parseTargetIndex(id, 'soap_dispenser_', SOAP_DISPENSERS.length);
}

export function isSoapDispenserId(id: string): id is SoapDispenserId {
  return parseSoapDispenserId(id) !== null;
}

export function parseToiletId(id: string): number | null {
  return parseTargetIndex(id, 'toilet_', TOILET_SPOTS.length);
}

export function isToiletId(id: string): id is ToiletId {
  return parseToiletId(id) !== null;
}

const WING_PROP_IDS: Readonly<Record<WingPropId, true>> = {
  office_safe: true,
  office_desk_drawer: true,
  stockroom_ticket_crate: true,
  stockroom_disguise_crate: true,
  stockroom_boxes: true,
  evidence_locker: true,
};

export function isWingPropId(id: string): id is WingPropId {
  return Object.prototype.hasOwnProperty.call(WING_PROP_IDS, id);
}

export function isElectricalPanelId(id: string): id is ElectricalPanelId {
  return id === 'electrical_main_panel' || id === 'electrical_camera_panel';
}

export function wingContext(state: GameState, playerId: string): WingContext {
  const { safeCracked, drawerTaken, stockroomTaken, evidence } = state.security;
  return {
    safeCracked,
    drawerTaken,
    stockroomTaken,
    stockroomDisguiseRefusal: stockroomRefusal(state, playerId, 'disguise'),
    evidence: { cashCents: evidence.cashCents, tickets: evidence.tickets, wallets: evidence.wallets.length },
  };
}

const TOOL_SPOT_IDS: ReadonlySet<string> = new Set(TOOL_IDS.map((tool) => `tool_spot_${tool}`));

export function isToolSpotId(id: string): id is ToolSpotId {
  return TOOL_SPOT_IDS.has(id);
}

export function toolSpotTool(id: ToolSpotId): ToolId {
  return id.slice('tool_spot_'.length) as ToolId;
}

/**
 * Token text for a tool's home spot: `[E] Return Mop`, or `[E] Take Mop — cleans spills`,
 * with why it cannot be taken in place of what it is for.
 */
export function toolSpotPrompt(tool: ToolId, carried: boolean, refusal: string | null = null): string {
  return carried
    ? `[E] Return ${TOOL_LABELS[tool]}`
    : `[E] Take ${TOOL_LABELS[tool]} — ${refusal ?? TOOL_PURPOSE[tool]}`;
}

/** Where something the player left on a shelf is. */
const onShelf = (bay: ShelfBayId): string => `on a shelf in the basement storage, ${shelfRowName(bay)}`;

/** What a free bay of the storage shelves offers, or null when there is nothing to put there or take. */
export function shelfBayPrompt(
  state: GameState, playerId: string, bay: ShelfBayId,
): { prompt: string; actionable: boolean } | null {
  const there = state.phase === 'shift' ? state.shelves.stored[bay]?.item : undefined;
  const item = there ?? heldItem(state, playerId);
  if (!item || state.phase !== 'shift') return null;
  const reason = there ? handsFullReason(state, playerId) : shelfPutRefusal(state, playerId, bay);
  if (!there && reason) return { prompt: `Shelf — ${reason}`, actionable: false };
  const label = item.kind === 'tool' ? TOOL_LABELS[item.tool]
    : item.kind === 'soap' || item.kind === 'ticket_roll' ? `${JOB_ITEM_LABELS[item.kind]} (Job)` : '';
  const prompt = `[E] ${there ? 'Take' : 'Place'} ${label}`;
  return reason ? { prompt: `${prompt} — ${reason}`, actionable: false } : { prompt, actionable: true };
}

/** Where a job's item is taken from: the storage hall's fridge and its shelves of soap, bottles and ticket rolls. */
const JOB_SUPPLIES: Partial<Record<InteractableId, {
  job: ItemJobType; label: string; item: string;
  /** Null: without the job it says nothing, as the goods on the shelves round it. */
  noneNeeded: string | null;
}>> = {
  maintenance_fridge: {
    job: 'restock_vending', label: 'Drinks Fridge', item: 'crate', noneNeeded: 'No machine needs restocking',
  },
  soap_shelf: {
    job: 'refill_soap', label: 'Soap Shelf', item: 'refill', noneNeeded: 'No dispenser needs a refill',
  },
  bottle_shelf: {
    job: 'restock_bar', label: 'Bottle Shelf', item: 'crate', noneNeeded: null,
  },
  ticket_roll_shelf: {
    job: 'load_ticket_rolls', label: 'Ticket Roll Shelf', item: 'roll', noneNeeded: null,
  },
};

const MACHINE_SLOT_ID_PATTERN = /^cabinet_\d+$/;

export function isMachineInteractableId(id: InteractableId): id is MachineId {
  return MACHINE_ID_SET.has(id);
}

export function isMachineSlotId(id: string): id is MachineSlotInteractableId {
  return MACHINE_SLOT_ID_PATTERN.test(id);
}

export function isOutOfOrderId(id: InteractableId): id is OutOfOrderId {
  return id.startsWith('out_of_order_');
}

export function isDoorInteractableId(
  id: InteractableId,
): id is DoorInteractableId {
  return isOuterDoorId(id) || /^((south_)?stall_door_[0-4]|casino_stall_door_[0-2]|employee_stall_door)$/.test(id);
}

/** A shut keycard door the player may not open: its prompt, and the toast when E is pressed. */
export const KEYCARD_DOOR_LOCKED_PROMPT = 'Staff only — security keycard required';
export const MAINTENANCE_DOOR_LOCKED_PROMPT = 'Staff only — maintenance keycard required';
export const lockedDoorPrompt = (id: KeycardDoorId): string =>
  (KEYCARD_DOORS[id] === 'electrical_room' ? MAINTENANCE_DOOR_LOCKED_PROMPT : KEYCARD_DOOR_LOCKED_PROMPT);

/** The fire exit seen from the hall, shut or open: its prompt, and the toast when E is pressed. */
export const FIRE_EXIT_NO_HANDLE_PROMPT = 'Fire exit — no handle on this side';

/** The shut vault door seen from the hallway: its prompt, and the toast when E is pressed. */
export function vaultDoorLockedPrompt(state: GameState, playerId: string): string {
  return vaultKeypadRefusal(state, playerId) ?? 'Locked — use the keypad';
}

export function isBlackjackSeatId(id: InteractableId): id is BlackjackSeatId {
  return /^blackjack(_1)?_seat_[0-2]$/.test(id);
}

export function isCasinoWarSeatId(id: InteractableId): id is CasinoWarSeatId {
  return id.startsWith('casino_war_seat_');
}

export function isMonteSeatId(id: InteractableId): id is MonteSeatId {
  return id.startsWith('monte_seat_');
}

export function isPlinkoId(id: InteractableId): id is PlinkoId {
  return id === 'plinko_0' || id === 'plinko_1';
}

export function isRouletteSeatId(id: InteractableId): id is RouletteSeatId {
  return (
    id === 'roulette_seat_0' ||
    id === 'roulette_seat_1' ||
    id === 'roulette_seat_2' ||
    id === 'roulette_seat_3' ||
    id === 'roulette_seat_4' ||
    id === 'roulette_seat_5'
  );
}

export function isBaccaratSeatId(id: InteractableId): id is BaccaratSeatId {
  return (
    id === 'baccarat_seat_0' ||
    id === 'baccarat_seat_1' ||
    id === 'baccarat_seat_2'
  );
}

export function isDiceSeatId(id: InteractableId): id is DiceSeatId {
  return id === 'dice_seat_0' || id === 'dice_seat_1' || id === 'dice_seat_2';
}

export function isRouletteBetId(
  id: InteractableId,
): id is RouletteBetInteractableId {
  return id.startsWith('roulette_bet_');
}

export function parseRouletteBetId(
  id: InteractableId,
): ParsedRouletteBetId | null {
  if (!isRouletteBetId(id)) return null;
  const suffix = id.slice('roulette_bet_'.length);
  if (suffix.startsWith('straight_')) {
    const num = Number.parseInt(suffix.slice('straight_'.length), 10);
    if (Number.isInteger(num) && num >= 0 && num <= 36) {
      return {
        betType: 'straight',
        straightNumber: num,
        label: `#${num} (35:1)`,
      };
    }
    return null;
  }

  switch (suffix) {
    case 'red':
      return { betType: 'red', label: 'RED (1:1)' };
    case 'black':
      return { betType: 'black', label: 'BLACK (1:1)' };
    case 'odd':
      return { betType: 'odd', label: 'ODD (1:1)' };
    case 'even':
      return { betType: 'even', label: 'EVEN (1:1)' };
    case 'low':
      return { betType: 'low', label: '1-18 (1:1)' };
    case 'high':
      return { betType: 'high', label: '19-36 (1:1)' };
    case 'dozen_1':
      return { betType: 'dozen_1', label: '1st 12 (2:1)' };
    case 'dozen_2':
      return { betType: 'dozen_2', label: '2nd 12 (2:1)' };
    case 'dozen_3':
      return { betType: 'dozen_3', label: '3rd 12 (2:1)' };
    default:
      return null;
  }
}

const DICE_BET_LABELS: Readonly<Record<DiceBetInteractableId, { target: DiceBetTarget; label: string }>> = {
  dice_bet_under_7: { target: 'under_7', label: 'UNDER 7 (1:1)' },
  dice_bet_exact_7: { target: 'exact_7', label: 'EXACT 7 (4:1)' },
  dice_bet_over_7: { target: 'over_7', label: 'OVER 7 (1:1)' },
};

export function isDiceBetId(id: InteractableId): id is DiceBetInteractableId {
  return Object.prototype.hasOwnProperty.call(DICE_BET_LABELS, id);
}

export function parseDiceBetId(
  id: InteractableId,
): { target: DiceBetTarget; label: string } | null {
  return isDiceBetId(id) ? { ...DICE_BET_LABELS[id] } : null;
}

export function isSlotInteractableId(
  id: InteractableId,
): id is SlotInteractableId {
  return /^slots_[0-7]$/.test(id);
}

const INTERACT_RANGE_METERS = 3.0;
/** Targets with their own reach; every other target keeps INTERACT_RANGE_METERS. */
export const INTERACT_RANGE_OVERRIDES: Partial<Record<InteractableId, number>> = { job_board: 4.5 };
const MAX_INTERACT_RANGE_METERS = Math.max(
  INTERACT_RANGE_METERS,
  ...Object.values(INTERACT_RANGE_OVERRIDES).filter((range): range is number => range !== undefined),
);
const CENTER_NDC = new THREE.Vector2(0, 0);

function formatDollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** What is in the evidence locker, e.g. `$12.50, 80 tickets, 1 wallet`. */
export function evidenceSummary({ cashCents, tickets, wallets }: WingContext['evidence']): string {
  return `${formatDollars(cashCents)}, ${count(tickets, 'ticket')}, ${count(wallets, 'wallet')}`;
}

export function wingPropPrompt(
  id: Exclude<WingPropId, 'stockroom_boxes'>, wing: WingContext,
): { prompt: string; actionable: boolean } {
  const can = (prompt: string) => ({ prompt, actionable: true });
  const cannot = (prompt: string) => ({ prompt, actionable: false });
  const { evidence } = wing;
  switch (id) {
    case 'office_safe':
      return wing.safeCracked ? cannot('Safe (empty)') : can('[E] Crack the Safe');
    case 'office_desk_drawer':
      return wing.drawerTaken ? cannot('Desk drawer (empty)') : can('Hold [E] Search the Desk Drawer');
    case 'stockroom_ticket_crate':
    case 'stockroom_disguise_crate':
      if (wing.stockroomTaken) return cannot('Prize cage already raided this shift');
      if (id === 'stockroom_ticket_crate') return can(`Hold [E] Take ${STOCKROOM_TICKETS} Tickets`);
      return wing.stockroomDisguiseRefusal === null
        ? can('Hold [E] Take an Outfit')
        : cannot(wing.stockroomDisguiseRefusal);
    case 'evidence_locker':
      return evidence.cashCents > 0 || evidence.tickets > 0 || evidence.wallets > 0
        ? can(`Hold [E] Take Evidence (${evidenceSummary(evidence)})`)
        : cannot('Evidence locker (empty)');
  }
}

/**
 * V4 F1–F2: an electrical panel's prompt. Each cut is good for once a shift; in an outage
 * the main panel is where the Restore Power job is done. The holds themselves check the same.
 */
export function electricalPanelPrompt(
  state: GameState, playerId: string, id: ElectricalPanelId,
): { prompt: string; actionable: boolean } {
  const staff = state.phase === 'shift' ? state.players[playerId]?.staff : undefined;
  if (!staff) return { prompt: '', actionable: false };
  const { outage, powerCut, camerasDown, camerasCut } = state.power;
  const [name, cut, cutPrompt] = id === 'electrical_main_panel'
    ? ['Main Power Panel', powerCut, '[Hold E] Cut the Power'] as const
    : ['Camera System Panel', camerasCut, '[Hold E] Cut the Camera Wires'] as const;
  const cannot = (reason: string) => ({ prompt: `${name} — ${reason}`, actionable: false });
  if (id === 'electrical_main_panel' && outage) {
    const missing = missingRequirement(staff, 'restore');
    return missing
      ? { prompt: `Restore Power (Job) — ${missing}`, actionable: false }
      : { prompt: '[Hold F] Restore Power (Job)', actionable: true };
  }
  if (id === 'electrical_camera_panel' && camerasDown) return cannot('NO SIGNAL');
  if (cut) return cannot('Already cut this shift');
  return staff.heldTool === 'wireClippers'
    ? { prompt: cutPrompt, actionable: true }
    : cannot(`Needs the ${TOOL_LABELS.wireClippers}`);
}

const PRIZE_BOX = JOB_ITEM_LABELS.prize_box;
const prizeBoxCount = (delivered: number): string => `${delivered}/${STOCKROOM_BOXES_PER_JOB}`;

/** The stockroom's prize boxes: silent without an open restock job. */
function prizeBoxesPrompt(state: GameState, playerId: string): { prompt: string; actionable: boolean } {
  const job = state.phase === 'shift'
    ? state.jobs.list.find((j) => j.type === 'restock_stockroom' && j.status === 'open')
    : undefined;
  if (!job) return { prompt: '', actionable: false };
  const prompt = `[E] Take ${PRIZE_BOX} (Job) (${prizeBoxCount(prizeBoxesDelivered(job.progress))})`;
  const reason = handsFullReason(state, playerId);
  return reason ? { prompt: `${prompt} — ${reason}`, actionable: false } : { prompt, actionable: true };
}

/** Whether the player holds a crate this SOLD OUT Fizz-O-Matic can take. */
function takesCrate(state: GameState, playerId: string, machine: number): boolean {
  return isVendingSoldOut(state, machine) && heldItem(state, playerId)?.kind === JOB_ITEM_KIND.restock_vending;
}

/**
 * The prompt of a machine that does nothing for want of power, or null while it
 * works. A job on it goes on in the dark: a jammed claw, or a crate for a Fizz-O-Matic.
 * Cabinets are not here: a dark one acts as a broken one.
 */
export function darkMachinePrompt(state: GameState, playerId: string, id: InteractableId): string | null {
  if (!isPowerOut(state)) return null;
  if (isClawMachineId(id)) {
    return isJammedClaw(state, Number(id.slice('claw_machine_'.length))) ? null : 'Prize Claw — OUT OF ORDER';
  }
  if (id === 'deluxe' || deluxeChoice(id)) return 'Fizz-O-Matic Deluxe — Power out';
  const vending = parseVendingId(id);
  if (vending !== null) return takesCrate(state, playerId, vending) ? null : 'Fizz-O-Matic — Power out';
  if (isSlotInteractableId(id)) return 'Slots (Lucky Lounge) — Power out';
  if (id === 'money_wheel') return 'Big Money Wheel — Power out';
  if (id === 'scratch_kiosk') return 'Lucky Scratch-Off — Power out';
  return null;
}

function getSeatNumber(
  id: CasinoWarSeatId | MonteSeatId | BlackjackSeatId | RouletteSeatId | BaccaratSeatId | DiceSeatId,
): number {
  const underscoreIdx = id.lastIndexOf('_');
  const parsed = Number.parseInt(
    underscoreIdx >= 0 ? id.slice(underscoreIdx + 1) : id,
    10,
  );
  return Number.isFinite(parsed) ? parsed + 1 : 1;
}

function findInteractableId(
  object: THREE.Object3D | null,
): InteractableId | null {
  let current: THREE.Object3D | null = object;
  while (current) {
    const id = current.userData?.interactableId as InteractableId | undefined;
    if (id) {
      return id;
    }
    current = current.parent;
  }
  return null;
}

/** The seats on the furniture an object belongs to. */
function findSeats(object: THREE.Object3D): readonly PlayerSeat[] | null {
  for (let current: THREE.Object3D | null = object; current; current = current.parent) {
    const seats = current.userData.playerSeats as readonly PlayerSeat[] | undefined;
    if (seats) return seats;
  }
  return null;
}

/** V6: the prompt of the seat nearest where the player aims. */
function seatHit(seats: readonly PlayerSeat[], at: THREE.Vector3, context?: InteractableContext): InteractableHit | null {
  const off = ({ x, z }: PlayerSeat) => Math.hypot(x - at.x, z - at.z);
  const { id } = seats.reduce((best, seat) => (off(seat) < off(best) ? seat : best));
  const state = context?.playerSeatState ? context.playerSeatState(id) : 'free';
  if (state === null) return null;
  return state === 'free' ? { id, prompt: '[E] Sit', actionable: true } : { id, prompt: 'Taken', actionable: false };
}

/** The middle of a body walking there. */
const bodyMiddle = (p: XZ) => new THREE.Vector3(p.x, groundY(p) + .85, p.z);

export class InteractableManager {
  private readonly raycaster = new THREE.Raycaster();
  private readonly objects = new Map<InteractableId, THREE.Object3D>();
  /** The storage shelves' free bays: only aimed at, and too many for every look and step to go through. */
  private readonly shelfBays = new Map<InteractableId, THREE.Object3D>();
  private readonly slotMachineMap = new Map<
    MachineSlotInteractableId,
    MachineId
  >();
  private readonly occluders = new Set<THREE.Object3D>();
  /** Walls of wire: looked through, but neither walked nor reached through. */
  private readonly fences = new Set<THREE.Object3D>();
  /** Seats that are no occluders. */
  private readonly looseSeats = new Set<THREE.Object3D>();
  private readonly staticBounds = new WeakMap<THREE.Object3D, THREE.Box3>();
  private readonly doorTransforms = new WeakMap<THREE.Object3D, THREE.Matrix4>();
  /** Registered door pivots, and each pivot's subtree, for passDoor skips. */
  private readonly doorObjects = new Map<DoorInteractableId, THREE.Object3D>();
  private readonly doorParts = new WeakMap<THREE.Object3D, readonly THREE.Object3D[]>();

  // Doors move independently of the render loop. Static cabinets are replaced
  // on reshuffle, so key their broad-phase bounds by object, never by slot.
  // Returns a hit test for one root against the from -> to segment, or null
  // for a zero-length segment. `skip` meshes (passable doors) never block.
  private sweep(from: THREE.Vector3, to: THREE.Vector3, walking: boolean,
    skip?: ReadonlySet<THREE.Object3D>) {
    const direction = to.clone().sub(from);
    const length = direction.length();
    if (length < 1e-6) return null;
    const caster = new THREE.Raycaster(from, direction.normalize(), 0, length);
    const segment = new THREE.Box3().setFromPoints([from, to]);
    if (walking) segment.expandByVector(new THREE.Vector3(.22, .78, .22));
    const intersects = (root: THREE.Object3D, dynamic = false) => {
      let bounds = this.staticBounds.get(root);
      if (dynamic) {
        root.updateWorldMatrix(true, false);
        if (!this.doorTransforms.get(root)?.equals(root.matrixWorld)) {
          this.doorTransforms.set(root, root.matrixWorld.clone());
          bounds = undefined;
        }
      }
      if (!bounds) {
        root.updateWorldMatrix(true, true);
        bounds = new THREE.Box3().setFromObject(root);
        this.staticBounds.set(root, bounds);
      }
      if (!bounds.intersectsBox(segment)) return false;
      if (!walking) return caster.intersectObject(root, true).length > 0;

      // Sweep a body along the segment, including below eye level. Test
      // individual meshes so open frames and stall entrances remain passable.
      const box = new THREE.Box3();
      const hit = new THREE.Vector3();
      let blocked = false;
      root.traverse(child => {
        if (blocked || !(child instanceof THREE.Mesh) || skip?.has(child)) return;
        if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
        box.copy(child.geometry.boundingBox).applyMatrix4(child.matrixWorld);
        if (!box.intersectsBox(segment)) return;
        box.expandByVector(new THREE.Vector3(.22, .78, .22));
        blocked = box.containsPoint(from) ||
          (caster.ray.intersectBox(box, hit) !== null && hit.distanceTo(from) <= length);
      });
      return blocked;
    };
    return intersects;
  }

  /** Door objects passDoor accepts are skipped, including inside parent occluders. */
  private blocked(from: THREE.Vector3, to: THREE.Vector3, walking: boolean,
    passDoor?: (id: DoorInteractableId) => boolean): boolean {
    let skip: Set<THREE.Object3D> | undefined;
    if (passDoor) {
      for (const [id, object] of this.doorObjects) {
        if (!passDoor(id)) continue;
        let parts = this.doorParts.get(object);
        if (!parts) {
          const all: THREE.Object3D[] = [];
          object.traverse(child => { all.push(child); });
          this.doorParts.set(object, parts = all);
        }
        skip ??= new Set();
        for (const part of parts) skip.add(part);
      }
    }
    const intersects = this.sweep(from, to, walking, skip);
    if (!intersects) return false;
    // Update moving pivots before testing their parent stall groups.
    for (const [id, object] of this.objects) {
      if (isDoorInteractableId(id)) {
        if (!skip?.has(object) && intersects(object, true)) return true;
      } else if ((isMachineSlotId(id) || id.startsWith('out_of_order_') ||
        id.startsWith('claw_machine_')) && intersects(object)) return true;
    }
    for (const object of this.occluders) {
      if (intersects(object)) return true;
    }
    return walking && [...this.fences].some((fence) => intersects(fence));
  }

  hasLineOfSight(from: THREE.Vector3, to: THREE.Vector3): boolean {
    return !this.blocked(from, to, false);
  }

  /** A hand could get there too: what is in sight may still be behind a fence. */
  canReach(from: THREE.Vector3, to: THREE.Vector3): boolean {
    if (!this.hasLineOfSight(from, to)) return false;
    const intersects = this.sweep(from, to, false);
    return !intersects || ![...this.fences].some((fence) => intersects(fence));
  }

  /** passDoor lets a planner treat doors it can open as passable. Nobody walks through a floor. */
  canWalk(from: XZ, to: XZ, passDoor?: (id: DoorInteractableId) => boolean): boolean {
    const path = groundPath(from, to);
    return path !== null && path.every((p, i) => i === 0 || !this.blocked(bodyMiddle(path[i - 1]), bodyMiddle(p), true, passDoor));
  }

  /** Door ids whose live (possibly swinging) leaf blocks a body walking from -> to. */
  blockingDoors(from: XZ, to: XZ): DoorInteractableId[] {
    const path = groundPath(from, to) ?? [];
    const legs = path.slice(1).flatMap((p, i) => this.sweep(bodyMiddle(path[i]), bodyMiddle(p), true) ?? []);
    if (!legs.length) return [];
    const ids: DoorInteractableId[] = [];
    for (const [id, object] of this.doorObjects) {
      if (legs.some((intersects) => intersects(object, true))) ids.push(id);
    }
    return ids;
  }

  constructor() {
    this.raycaster.near = 0.05;
    this.raycaster.far = MAX_INTERACT_RANGE_METERS;
  }

  register(id: InteractableId, object: THREE.Object3D): void {
    object.userData.interactableId = id;
    (isShelfBayId(id) ? this.shelfBays : this.objects).set(id, object);
    if (isDoorInteractableId(id)) this.doorObjects.set(id, object);
  }

  registerMachineSlot(
    slotId: MachineSlotInteractableId,
    machineId: MachineId,
    object: THREE.Object3D,
  ): void {
    this.register(slotId, object);
    this.slotMachineMap.set(slotId, machineId);
  }

  getSlotMachineId(slotId: MachineSlotInteractableId): MachineId | null {
    return this.slotMachineMap.get(slotId) ?? null;
  }

  unregister(id: InteractableId): void {
    if (isMachineSlotId(id)) {
      this.slotMachineMap.delete(id);
    }
    const objects = isShelfBayId(id) ? this.shelfBays : this.objects;
    const object = objects.get(id);
    if (!object) return;
    if (object.userData) {
      delete object.userData.interactableId;
    }
    objects.delete(id);
    if (isDoorInteractableId(id)) this.doorObjects.delete(id);
  }

  /**
   * Registers solid non-interactable geometry (walls, partition panels, counters,
   * bathroom stall walls, decorative barriers) so rays cannot pierce through them
   * to trigger interactables behind them.
   */
  registerOccluder(object: THREE.Object3D): void {
    this.occluders.add(object);
  }

  /** V7: a solid wall of wire. Sight and witnesses go through it, a body and whoever aims at something do not. */
  registerFence(object: THREE.Object3D): void {
    this.fences.add(object);
  }

  /**
   * V6: furniture the player can sit on. A solid piece hides what is behind it, as it
   * did. Anything else, a stool or a chair, comes after whatever is behind it with a prompt.
   */
  registerSeats(object: THREE.Object3D, seats: readonly PlayerSeat[]): void {
    object.userData.playerSeats = seats;
    if (!this.occluders.has(object)) this.looseSeats.add(object);
  }

  unregisterOccluder(object: THREE.Object3D): void {
    this.occluders.delete(object);
    // The same mesh may come back at another position or on another floor.
    this.staticBounds.delete(object);
  }

  update(
    camera: THREE.Camera,
    state: GameState,
    playerId: string = LOCAL_PLAYER_ID,
    context?: InteractableContext,
  ): InteractableHit | null {
    if (state.phase === 'report' || state.phase === 'fired') {
      return null;
    }

    const targets = [...this.objects.values(), ...this.shelfBays.values()];
    if (targets.length === 0) {
      return null;
    }

    const rayObjects: THREE.Object3D[] = [...targets, ...this.occluders, ...this.fences, ...this.looseSeats];

    this.raycaster.setFromCamera(CENTER_NDC, camera);
    const hits = this.raycaster.intersectObjects(rayObjects, true);

    // Nearest first. A wall or solid occluder blocks everything behind it; a
    // target beyond its own reach is ignored, so one further on with a longer
    // reach (the wall job board) can still win. Whatever is on another floor is behind this one's.
    let seat: InteractableHit | null = null;
    const player = placeOfEye(camera.position);
    for (const hit of hits) {
      if (!floorsMeet(player, { x: hit.point.x, z: hit.point.z, floor: storeyAtY(hit.point.y) })) return seat;
      const id = findInteractableId(hit.object);
      if (!id) {
        const seats = findSeats(hit.object);
        if (seats && !seat && hit.distance <= INTERACT_RANGE_METERS) seat = seatHit(seats, hit.point, context);
        if (seats && this.isLooseSeat(hit.object)) continue;
        return seat;
      }
      if (hit.distance > (INTERACT_RANGE_OVERRIDES[id] ?? INTERACT_RANGE_METERS)) continue;
      if (isShelfBayId(id)) {
        const offer = shelfBayPrompt(state, playerId, id);
        // With nothing to put there or take it is part of the shelf behind it.
        if (!offer) continue;
        return { id, ...offer };
      }
      // Just a wall, but to somebody with the deed in hand.
      if (id === 'front_entrance' && !(state.phase === 'shift' && carriesDeed(state))) return seat;
      return this.buildHit(id, state, playerId, context);
    }
    return seat;
  }

  private isLooseSeat(object: THREE.Object3D): boolean {
    for (let current: THREE.Object3D | null = object; current; current = current.parent) {
      if (this.looseSeats.has(current)) return true;
    }
    return false;
  }

  /** The pay-and-play half of a cabinet prompt, without the record suffix. */
  private playPrompt(
    machineId: MachineId,
    label: string,
    state: GameState,
    playerId: string,
  ): { prompt: string; actionable: boolean } {
    if (carriesDeed(state)) return { prompt: `Play ${label} — ${DEED_IN_HANDS_REFUSAL}`, actionable: false };
    const isJackpot =
      state.activeEvents.includes('jackpot_night') &&
      state.jackpotMachineId === machineId;
    const jackpotSuffix = isJackpot ? ' ★ 2.5x' : '';
    const free = freePlaySource(state, machineId);
    if (free) {
      return { prompt: `[E] Play ${label} — FREE (${FREE_PLAY_LABELS[free]})${jackpotSuffix}`, actionable: true };
    }
    const costCents = getEffectiveMachineCostCents(state, machineId);
    const cashCents = state.players[playerId]?.cashCents ?? 0;
    const price = formatDollars(costCents);
    return cashCents >= costCents
      ? { prompt: `[E] Play ${label} — ${price}${jackpotSuffix}`, actionable: true }
      : { prompt: `Play ${label} — ${price} (Not enough cash)`, actionable: false };
  }

  private buildHit(
    id: InteractableId,
    state: GameState,
    playerId: string,
    context?: InteractableContext,
  ): InteractableHit {
    const dark = darkMachinePrompt(state, playerId, id);
    if (dark !== null) return { id, prompt: dark, actionable: false };
    if (context?.takenSeats?.has(id)) {
      return { id, prompt: 'Seat Taken', actionable: false };
    }
    if (isOutOfOrderId(id)) {
      return {
        id,
        prompt: '[E] Out of Order',
        actionable: true,
      };
    }

    if (isDoorInteractableId(id)) {
      if (context?.lockedDoors?.has(id)) {
        return { id, prompt: 'Stall Occupied', actionable: false };
      }
      if (context?.outOfOrderStalls?.has(id)) {
        return { id, prompt: 'Stall Door — Out of Order', actionable: false };
      }
      const isOpen = context?.doorOpenStates?.[id] ?? false;
      if (isKeycardDoorId(id) && !isOpen && !context?.unlockedKeycardDoors?.has(id)) {
        return { id, prompt: lockedDoorPrompt(id), actionable: false };
      }
      if (id === 'vault_door' && !isOpen && !context?.inVaultRoom) {
        return { id, prompt: vaultDoorLockedPrompt(state, playerId), actionable: false };
      }
      if (id === 'fire_exit_door' && !context?.behindFireExit) {
        return { id, prompt: FIRE_EXIT_NO_HANDLE_PROMPT, actionable: false };
      }
      const doorLabel = isOuterDoorId(id) ? OUTER_DOOR_LABELS[id] : 'Stall Door';
      return {
        id,
        prompt: isOpen ? `[E] Close ${doorLabel}` : `[E] Open ${doorLabel}`,
        actionable: true,
      };
    }

    // It has its own battery, so an outage changes nothing.
    if (id === 'vault_keypad') {
      const refusal = vaultKeypadRefusal(state, playerId);
      return { id, prompt: refusal ?? '[E] Enter the code', actionable: refusal === null };
    }

    if (id === 'vault_dials') {
      const refusal = vaultDialsRefusal(state, playerId);
      return refusal === null
        ? { id, prompt: `[E] Crack dial ${state.heist.dialsOpen + 1} of 3`, actionable: true }
        : { id, prompt: `Deed Safe — ${refusal}`, actionable: false };
    }

    if (id === 'front_entrance') return { id, prompt: '[E] Walk out with the deed', actionable: true };

    // Readable before the shift starts as well as during it.
    if (id === 'job_board') {
      return { id, prompt: '[E] Job Board', actionable: true };
    }
    if (id === 'guidebook') return { id, prompt: '[E] Read the Guidebook', actionable: true };

    if (id === 'employee_locker') {
      return state.phase === 'shift'
        ? { id, prompt: '[E] Open Your Locker', actionable: true }
        : { id, prompt: 'Your Locker — Opens when your shift starts', actionable: false };
    }

    const supply = JOB_SUPPLIES[id];
    // Job props and hiding spots do nothing outside a shift; an empty prompt hides the HUD pill.
    if ((supply || id === 'garbage_disposal' || isSpillId(id) || isGlassId(id) || isScavengeSpotId(id) ||
      isTrashBinId(id) || isSoapDispenserId(id) || isToiletId(id)) && state.phase !== 'shift') {
      return { id, prompt: '', actionable: false };
    }

    if (isHideCrateId(id)) {
      const offer = state.phase === 'shift' ? context?.cratePrompt?.(id) : null;
      return { id, prompt: offer?.prompt ?? '', actionable: offer?.actionable ?? false };
    }

    if (isLiftButtonId(id) || isVentId(id)) {
      const offer = state.phase === 'shift' ? context?.crossingPrompt?.(id) : null;
      return { id, prompt: offer?.prompt ?? '', actionable: offer?.actionable ?? false };
    }

    if (id === 'stockroom_boxes') return { id, ...prizeBoxesPrompt(state, playerId) };

    if (isElectricalPanelId(id)) return { id, ...electricalPanelPrompt(state, playerId, id) };

    if (isWingPropId(id)) {
      const wing = state.phase === 'shift' ? context?.wing : undefined;
      return { id, ...(wing ? wingPropPrompt(id, wing) : { prompt: '', actionable: false }) };
    }

    if (supply) {
      const { job, label, item, noneNeeded } = supply;
      const kind = JOB_ITEM_KIND[job];
      if (heldItem(state, playerId)?.kind === kind) {
        return { id, prompt: `${label} — You're carrying a ${item}`, actionable: false };
      }
      if (openJobTargets(state, job).length === 0) {
        return { id, prompt: noneNeeded === null ? '' : `${label} — ${noneNeeded}`, actionable: false };
      }
      // With none left to fetch here, the one of an open job waits where he put it.
      const open = state.jobs.list.filter((j) => j.type === job && j.status === 'open');
      const [left] = open.every(isJobItemFetched) ? open.flatMap((j) => bayOfJob(state.shelves, j.id) ?? []) : [];
      if (left) return { id, prompt: `${label} — Yours is ${onShelf(left)}`, actionable: false };
      const reason = handsFullReason(state, playerId);
      const prompt = `[E] Take ${JOB_ITEM_LABELS[kind]} (Job)`;
      return reason
        ? { id, prompt: `${prompt} — ${reason}`, actionable: false }
        : { id, prompt, actionable: true };
    }

    if (id === 'garbage_disposal') {
      return heldItem(state, playerId)?.kind === 'trash'
        ? { id, prompt: `[E] Dump ${JOB_ITEM_LABELS.trash} (Job)`, actionable: true }
        : { id, prompt: 'Garbage Disposal', actionable: false };
    }

    if (isTrashBinId(id)) {
      const reason = handsFullReason(state, playerId);
      const prompt = `[Hold E] Pull ${JOB_ITEM_LABELS.trash} (Job)`;
      return reason
        ? { id, prompt: `${prompt} — ${reason}`, actionable: false }
        : { id, prompt, actionable: true };
    }

    if (isSoapDispenserId(id)) {
      return heldItem(state, playerId)?.kind === JOB_ITEM_KIND.refill_soap
        ? { id, prompt: '[E] Refill Soap (Job)', actionable: true }
        : { id, prompt: 'Soap Dispenser — Empty (refills are in the basement storage)', actionable: false };
    }

    if (isToiletId(id)) {
      const staff = state.players[playerId]?.staff;
      const missing = staff ? missingRequirement(staff, 'plunge') : 'Needs the Plunger';
      return missing
        ? { id, prompt: `[Hold F] Unclog Toilet (Job) — ${missing}`, actionable: false }
        : { id, prompt: '[Hold F] Unclog Toilet (Job)', actionable: true };
    }

    if (isScavengeSpotId(id)) {
      return { id, prompt: '[Hold E] Search', actionable: true };
    }

    if (isSpillId(id)) {
      const staff = state.players[playerId]?.staff;
      const missing = staff ? missingRequirement(staff, 'mop') : 'Needs the Mop';
      return missing
        ? { id, prompt: `[Hold F] Mop spill (Job) — ${missing}`, actionable: false }
        : { id, prompt: '[Hold F] Mop spill (Job)', actionable: true };
    }

    if (isGlassId(id)) {
      const reason = glassBlockedReason(state, playerId);
      return reason
        ? { id, prompt: `[E] Pick up glass (Job) — ${reason}`, actionable: false }
        : { id, prompt: '[E] Pick up glass (Job)', actionable: true };
    }

    const soda = deluxeChoice(id);
    if (id === 'deluxe' || soda) {
      const label = 'Fizz-O-Matic Deluxe';
      if (state.phase !== 'shift') return { id, prompt: `${label} — Opens when your shift starts`, actionable: false };
      const price = formatDollars(DELUXE_PRICE_CENTS);
      if ((state.players[playerId]?.cashCents ?? 0) < DELUXE_PRICE_CENTS) {
        return { id, prompt: `${label} — ${price} (Not enough cash)`, actionable: false };
      }
      if (!soda) return { id, prompt: `${label} — Aim at a drink (${price})`, actionable: false };
      const { name, effect } = SODAS[soda];
      const duration = soda === 'lucky_lime' ? '' : ` for ${SODA_BUFF_SECONDS} s`;
      return { id, prompt: `[E] ${name} (${price}) — ${effect}${duration}`, actionable: true };
    }

    const machine = parseVendingId(id);
    if (machine !== null) {
      if (state.phase !== 'shift') {
        return { id, prompt: 'Fizz-O-Matic — Opens when your shift starts', actionable: false };
      }
      if (isVendingSoldOut(state, machine)) {
        return takesCrate(state, playerId, machine)
          ? { id, prompt: '[E] Restock Fizz-O-Matic (Job)', actionable: true }
          : { id, prompt: 'Fizz-O-Matic — SOLD OUT', actionable: false };
      }
      const price = `Fizz-O-Matic — ${formatDollars(VENDING_PRICE_CENTS)}`;
      return (state.players[playerId]?.cashCents ?? 0) >= VENDING_PRICE_CENTS
        ? { id, prompt: `[E] ${price}`, actionable: true }
        : { id, prompt: `${price} (Not enough cash)`, actionable: false };
    }

    if (isJukeboxId(id)) {
      // Only the Token Tap's breaks.
      if (id !== 'jukebox' || state.phase !== 'shift' || openJobTargets(state, 'repair_jukebox').length === 0) {
        return { id, prompt: `Jukebox — ${isPowerOut(state) ? 'Power out' : 'Now Playing'}`, actionable: false };
      }
      const staff = state.players[playerId]?.staff;
      const missing = staff ? missingRequirement(staff, 'jukebox') : 'Needs the Jukebox Key';
      return missing
        ? { id, prompt: `[Hold F] Repair Jukebox (Job) — ${missing}`, actionable: false }
        : { id, prompt: '[Hold F] Repair Jukebox (Job)', actionable: true };
    }

    if (id === 'loan_shark') {
      const debtCents = state.players[playerId]?.loan?.debtCents ?? 0;
      if (debtCents > 0) {
        return {
          id,
          prompt: `[E] Talk to Frank — Debt: ${formatDollars(debtCents)}`,
          actionable: true,
        };
      }
      if (state.phase === 'shift') {
        return {
          id,
          prompt: '[E] Talk to Frank (VIP Cash Loans)',
          actionable: true,
        };
      }
      return {
        id,
        prompt: 'Frank: "Come see me during your shift if you need cash."',
        actionable: false,
      };
    }

    if (id === 'fence') {
      return state.phase === 'shift'
        ? { id, prompt: '[E] Talk to Dez', actionable: true }
        : { id, prompt: 'Dez: "Catch me when you\'re on the clock."', actionable: false };
    }

    if (id === 'lost_and_found') {
      if (state.phase !== 'shift') {
        return { id, prompt: 'Lost & Found — Open during your shift', actionable: false };
      }
      return state.players[playerId]?.pockets.wallets.length
        ? { id, prompt: `[E] Lost & Found — Return Wallet (+${WALLET_RETURN_TICKETS} Tickets)`, actionable: true }
        : { id, prompt: 'Lost & Found — Bring lost wallets here', actionable: false };
    }

    if (id === 'bartender') {
      if (state.phase === 'pre_shift') {
        return {
          id,
          prompt: 'The Token Tap — Opens when Shift starts',
          actionable: false,
        };
      }
      return {
        id,
        prompt: glassesReadyJob(state)
          ? `[E] Hand Over Glasses (${GLASSES_PER_JOB}/${GLASSES_PER_JOB})`
          : heldItem(state, playerId)?.kind === JOB_ITEM_KIND.restock_bar
            ? `[E] Hand Over ${JOB_ITEM_LABELS.bottle_crate} (Job)`
            : '[E] Order Drinks — The Token Tap',
        actionable: true,
      };
    }

    if (state.phase === 'pre_shift') {
      if (id === 'manager') {
        return {
          id,
          prompt: '[E] Clock In — Start Shift',
          actionable: true,
        };
      }
      if (id === 'prize_counter') {
        return {
          id,
          prompt: '[E] Prize Counter — Team Upgrades',
          actionable: true,
        };
      }
      return {
        id,
        prompt: 'Locked until Shift starts',
        actionable: false,
      };
    }

    // state.phase === 'shift'
    if (isToolSpotId(id)) {
      const tool = toolSpotTool(id);
      if (state.players[playerId]?.locker.tool === tool) {
        return { id, prompt: 'In your locker', actionable: false };
      }
      const bay = bayOfTool(state.shelves, tool);
      if (bay) return { id, prompt: `${TOOL_LABELS[tool]} — ${onShelf(bay)}`, actionable: false };
      const carried = state.players[playerId]?.staff.heldTool === tool;
      const reason = carried ? null : handsFullReason(state, playerId);
      return { id, prompt: toolSpotPrompt(tool, carried, reason), actionable: reason === null };
    }

    if (isClawMachineId(id)) {
      if (isJammedClaw(state, Number(id.slice('claw_machine_'.length)))) {
        const staff = state.players[playerId]?.staff;
        const missing = staff ? missingRequirement(staff, 'unjam') : null;
        return { id, prompt: jammedClawPrompt(missing), actionable: missing === null };
      }
      const label = `Play Prize Claw (${CLAW_MACHINE_TICKET_COST} Tickets)`;
      if (carriesDeed(state)) return { id, prompt: `${label} — ${DEED_IN_HANDS_REFUSAL}`, actionable: false };
      const actionable = state.tickets >= CLAW_MACHINE_TICKET_COST;
      return { id, actionable, prompt: actionable ? `[E] ${label}` : `${label} — Not enough tickets` };
    }
    const resolvedMachineId: MachineId | undefined = isMachineSlotId(id)
      ? this.slotMachineMap.get(id)
      : isMachineInteractableId(id)
        ? id
        : undefined;

    if (resolvedMachineId) {
      const label = MACHINES[resolvedMachineId].name;
      const slot = isMachineSlotId(id) ? Number(id.slice('cabinet_'.length)) : null;
      const recordSuffix = slot !== null
        ? cabinetPromptSuffix(state.cabinetRecords[slot], state.dailyChallenge, resolvedMachineId)
        : '';
      const outOfOrder = slot !== null && isCabinetOutOfOrder(state, slot);
      if (!outOfOrder && context?.occupiedMachines?.has(id)) {
        return {
          id,
          prompt: `${label} — Machine in Use${recordSuffix}`,
          actionable: false,
        };
      }
      if (slot !== null && !context?.occupiedMachines?.has(id) && canLoadTicketRoll(state, playerId, slot)) {
        return { id, prompt: `[E] Load ${JOB_ITEM_LABELS.ticket_roll} (Job)`, actionable: true };
      }
      // V3B2: the pill is the play (an out-of-order cabinet opens its panel on a tap);
      // the panel, job and skim lines under a cabinet's pill are `cabinetPromptLines`.
      if (outOfOrder) {
        const staff = state.players[playerId]?.staff;
        return { id, prompt: `OUT OF ORDER${recordSuffix}`, actionable: !!staff && canOpenPanel(staff) };
      }
      const play = this.playPrompt(resolvedMachineId, label, state, playerId);
      return { id, prompt: `${play.prompt}${recordSuffix}`, actionable: play.actionable };
    }

    if (isCasinoWarSeatId(id) || isMonteSeatId(id)) {
      const game = isCasinoWarSeatId(id) ? 'Casino War' : 'Three-Card Monte';
      return {
        id,
        prompt: `[E] Sit at ${game} - Seat ${getSeatNumber(id)}`,
        actionable: true,
      };
    }

    if (id === 'money_wheel' || isPlinkoId(id) || id === 'scratch_kiosk') {
      const game = id === 'money_wheel' ? 'Big Money Wheel'
        : isPlinkoId(id) ? 'Neon Plinko' : 'Lucky Scratch-Off';
      return { id, prompt: `[E] Play ${game}`, actionable: true };
    }

    if (isBlackjackSeatId(id)) {
      return {
        id,
        prompt: `[E] Sit at Blackjack — Seat ${getSeatNumber(id)}`,
        actionable: true,
      };
    }

    if (isRouletteSeatId(id)) {
      return {
        id,
        prompt: `[E] Sit at Roulette — Seat ${getSeatNumber(id)}`,
        actionable: true,
      };
    }

    if (isBaccaratSeatId(id)) {
      return {
        id,
        prompt: `[E] Sit at Baccarat — Seat ${getSeatNumber(id)}`,
        actionable: true,
      };
    }

    if (isDiceSeatId(id)) {
      return {
        id,
        prompt: `[E] Sit at High-Low Dice — Seat ${getSeatNumber(id)}`,
        actionable: true,
      };
    }

    const player = state.players[playerId];
    const rouletteSpinning = context?.rouletteSpinning ?? false;

    if (id === 'roulette_wheel_spin') {
      if (rouletteSpinning) {
        return {
          id,
          prompt: 'Roulette Wheel — Spinning...',
          actionable: false,
        };
      }
      const totalBetCents = (player?.roulette.pendingBets ?? []).reduce(
        (sum, bet) => sum + bet.amountCents,
        0,
      );
      if (totalBetCents > 0) {
        return {
          id,
          prompt: `[E] Spin Roulette Wheel (Total Bet: ${formatDollars(totalBetCents)})`,
          actionable: true,
        };
      }
      return {
        id,
        prompt: 'Roulette Wheel — Place $0.50 bets on the felt first',
        actionable: false,
      };
    }

    if (id === 'roulette_clear_bets') {
      if (rouletteSpinning) {
        return {
          id,
          prompt: 'Clear Roulette Bets — Wheel Spinning...',
          actionable: false,
        };
      }
      const totalBetCents = (player?.roulette.pendingBets ?? []).reduce(
        (sum, bet) => sum + bet.amountCents,
        0,
      );
      if (totalBetCents > 0) {
        return {
          id,
          prompt: `[E] Clear Roulette Bets (${formatDollars(totalBetCents)})`,
          actionable: true,
        };
      }
      return {
        id,
        prompt: 'Clear Roulette Bets — No bets placed',
        actionable: false,
      };
    }

    if (isRouletteBetId(id)) {
      const parsed = parseRouletteBetId(id);
      const label = parsed?.label ?? 'Roulette';
      if (rouletteSpinning) {
        return {
          id,
          prompt: `Betting Closed — Wheel Spinning...`,
          actionable: false,
        };
      }
      const zoneCents = (player?.roulette.pendingBets ?? [])
        .filter(
          (bet) =>
            parsed &&
            bet.betType === parsed.betType &&
            (parsed.betType !== 'straight' ||
              bet.straightNumber === parsed.straightNumber),
        )
        .reduce((sum, bet) => sum + bet.amountCents, 0);
      const stepCents = ROULETTE_CONFIG.minBetCents;
      const cashCents = player?.cashCents ?? 0;
      const currentSuffix =
        zoneCents > 0 ? ` (Current: ${formatDollars(zoneCents)})` : '';
      if (cashCents >= stepCents) {
        return {
          id,
          prompt: `[E] Bet ${formatDollars(stepCents)} on ${label}${currentSuffix}`,
          actionable: true,
        };
      }
      return {
        id,
        prompt: `Bet ${formatDollars(stepCents)} on ${label} (Not enough cash)`,
        actionable: false,
      };
    }

    const diceRolling = context?.diceRolling ?? false;
    const diceBetCents = (player?.highLowDice.pendingBets ?? []).reduce(
      (sum, bet) => sum + bet.amountCents,
      0,
    );

    if (id === 'dice_roll') {
      if (diceRolling) {
        return { id, prompt: 'Dice — Rolling...', actionable: false };
      }
      if (diceBetCents > 0) {
        return {
          id,
          prompt: `[E] Roll Dice (Total Bet: ${formatDollars(diceBetCents)})`,
          actionable: true,
        };
      }
      return {
        id,
        prompt: `Dice — Place ${formatDollars(HIGH_LOW_DICE_CONFIG.minBetCents)} bets on the felt first`,
        actionable: false,
      };
    }

    if (id === 'dice_clear_bets') {
      if (diceRolling) {
        return {
          id,
          prompt: 'Clear Dice Bets — Dice Rolling...',
          actionable: false,
        };
      }
      if (diceBetCents > 0) {
        return {
          id,
          prompt: `[E] Clear Dice Bets (${formatDollars(diceBetCents)})`,
          actionable: true,
        };
      }
      return {
        id,
        prompt: 'Clear Dice Bets — No bets placed',
        actionable: false,
      };
    }

    const diceBet = parseDiceBetId(id);
    if (diceBet) {
      if (diceRolling) {
        return {
          id,
          prompt: 'Betting Closed — Dice Rolling...',
          actionable: false,
        };
      }
      const zoneCents = (player?.highLowDice.pendingBets ?? [])
        .filter((bet) => bet.target === diceBet.target)
        .reduce((sum, bet) => sum + bet.amountCents, 0);
      const stepCents = HIGH_LOW_DICE_CONFIG.minBetCents;
      const currentSuffix =
        zoneCents > 0 ? ` (Current: ${formatDollars(zoneCents)})` : '';
      if ((player?.cashCents ?? 0) >= stepCents) {
        return {
          id,
          prompt: `[E] Bet ${formatDollars(stepCents)} on ${diceBet.label}${currentSuffix}`,
          actionable: true,
        };
      }
      return {
        id,
        prompt: `Bet ${formatDollars(stepCents)} on ${diceBet.label} (Not enough cash)`,
        actionable: false,
      };
    }

    if (isSlotInteractableId(id)) {
      return {
        id,
        prompt: '[E] Play Slots (Lucky Lounge)',
        actionable: true,
      };
    }

    if (id === 'prize_counter') {
      const held = heldItem(state, playerId);
      if (held?.kind === 'prize_box') {
        return { id, prompt: `[E] Deliver ${PRIZE_BOX} (Job) (${prizeBoxCount(held.delivered)})`, actionable: true };
      }
      return { id, prompt: 'Prize Counter — Upgrades open before your shift', actionable: false };
    }

    // id === 'manager'
    if (state.tickets >= state.quota) {
      return {
        id,
        prompt: '[E] Clock Out Early — Quota Met!',
        actionable: true,
      };
    }
    const quotaHint = lockerQuotaHint(state, playerId);
    return {
      id,
      prompt: `[E] Clock Out — Ends Your Run${quotaHint ? ` · ${quotaHint}` : ''}`,
      actionable: true,
    };
  }
}
