import './style.css';
import { Vector3 } from 'three';
import { MoneyWheelView } from './minigames/moneyWheelView';
import { CasinoWarView } from './minigames/casinoWarView';
import { PlinkoView } from './minigames/plinkoView';
import { MonteView } from './minigames/monteView';
import { ScratchOffView } from './minigames/scratchOffView';

import { SoundManager, silenceJukeboxWhenHidden, silenceLiftWhenHidden } from './audio/sfx';
import { AirHockeyMinigame } from './minigames/airHockey';
import { AsteroidsMinigame } from './minigames/asteroids';
import { BaccaratView } from './minigames/baccaratView';
import { BlackjackView } from './minigames/blackjackView';
import { BrickBreakerMinigame } from './minigames/brickBreaker';
import { ClawMachineMinigame } from './minigames/clawMachine';
import { CentipedeZapMinigame } from './minigames/centipedeZap';
import { CrossyLaneMinigame } from './minigames/crossyLane';
import { DiceView } from './minigames/diceView';
import { DinoRunnerMinigame } from './minigames/dinoRunner';
import { FlappyNeonMinigame } from './minigames/flappyNeon';
import { HoopShotMinigame } from './minigames/hoopShot';
import { LaserDodgeMinigame } from './minigames/laserDodge';
import { MemoryMatrixMinigame } from './minigames/memoryMatrix';
import { MissileCommandMinigame } from './minigames/missileCommand';
import { NeonDriftMinigame } from './minigames/neonDrift';
import { PacMazeMinigame } from './minigames/pacMaze';
import { PickpocketMinigame } from './minigames/pickpocket';
import { PinballBlitzMinigame } from './minigames/pinballBlitz';
import { PongBlitzMinigame } from './minigames/pongBlitz';
import { ReactionRushMinigame } from './minigames/reactionRush';
import { RhythmBeatMinigame } from './minigames/rhythmBeat';
import { RouletteView } from './minigames/rouletteView';
import { SkeeRollMinigame } from './minigames/skeeRoll';
import { SlotsView } from './minigames/slotsView';
import { SnakeMinigame } from './minigames/snake';
import { SpaceShooterMinigame } from './minigames/spaceShooter';
import { StackAttackMinigame } from './minigames/stackAttack';
import { TargetGalleryMinigame } from './minigames/targetGallery';
import type { ArcadeMinigame, MinigameResult } from './minigames/types';
import { WhackAMoleMinigame } from './minigames/whackAMole';
import { WireRunnerMinigame } from './minigames/wireRunner';
import {
  CLAW_MACHINE_TICKET_COST,
  CLAW_PLUSHIE_REFUND,
  DAILY_CHALLENGE_REWARD_TICKETS,
  DRINKS,
  EVENTS,
  LOCAL_PLAYER_ID,
  MACHINE_SCORE_PROFILES,
  MACHINES,
  MANAGER_QUIPS,
  HIGH_LOW_DICE_CONFIG,
  ROULETTE_CONFIG,
} from './sim/config';
import { describeDailyChallenge } from './sim/records';
import { buffEffects, cashBeforeReveal } from './sim/buffs';
import { catchBringsPenalty, guardBarZones, isShakedownPass, pocketToLift, purseFor, workerBarZones, type PocketArea } from './sim/crime';
import {
  createInitialState,
  dispatch,
  FREE_PLAY_LABELS,
  freePlaySource,
  getEffectiveMachineCostCents,
} from './sim/engine';
import {
  boardNumber,
  countedJobs,
  isJammedClaw,
  isLegitimateAction,
  jobsDoneCount,
  openJobTargets,
  panelEntries,
  type PanelActionKind,
  type PanelTarget,
} from './sim/jobs';
import { isCabinetOutOfOrder, isPowerOut } from './sim/power';
import { getRouletteColor } from './sim/roulette';
import { lockerQuotaHint } from './sim/savings';
import { isAlarmActive } from './sim/staffWing';
import { soldOutMachines } from './sim/vending';
import { disguiseCarryRefusal, DISGUISES, wearableDisguises } from './sim/wardrobe';
import { createCabinetStatusSelector } from './world/cabinetStatus';
import { pocketAreaAt } from './world/areas';
import { distanceOnFloor, groundY, firstStop, placeOf, placeOfEye, placeOfFeet } from './world/floors';
import type {
  Action,
  BaccaratBetTarget,
  DiceBetTarget,
  DisguiseId,
  DrinkId,
  GameState,
  GuardLoot,
  WorkerLoot,
  MachineId,
  Phase,
  RevealTable,
  SodaId,
  TamperAction,
  UpgradeId,
} from './sim/types';
import { BarModal } from './ui/barModal';
import { HudView } from './ui/hud';
import { InventoryModal, type InventoryChoice } from './ui/inventoryModal';
import { LockerModal } from './ui/lockerModal';
import { buildLockerView } from './ui/lockerModel';
import { allJobsBonusToast, buildJobBoardView, jobBoardChanged, NEW_JOBS_TOAST, type JobBoardSource } from './ui/jobBoardModel';
import { JobBoardModal } from './ui/jobBoardModal';
import { PanelMenu } from './ui/panelMenu';
import { JobActions } from './jobActions';
import { pressShelfBay } from './shelfActions';
import { savingsNotice } from './savingsNotice';
import { boardRefreshDue, busyJobTargets, JobBoardRefreshClock } from './jobBoardRefresh';
import { SabotageActions } from './sabotageActions';
import { ScavengeActions } from './scavengeActions';
import { browserStorage, createBrowserRunSaves } from './runSaves';
import { RunSession, type SessionScreen } from './runSession';
import { Crossings } from './crossingPorts';
import { isWingHoldId, StaffWingActions } from './staffWingActions';
import { FenceOverlay } from './fenceActions';
import {
  PANEL_NO_ACCESS_TOAST,
  arcadeExitAction,
  arcadeTimeUpAction,
  cabinetPromptLines,
  panelHoldOutcome,
  workTargetFor,
  type PromptLine,
} from './cabinetActions';
import { DEED_IN_HANDS_REFUSAL, heldItem, TOOL_LABELS } from './sim/equipment';
import { carriesDeed, isVaultCode, vaultDialsRefusal, vaultKeypadRefusal } from './sim/heist';
import { contrabandToolsOut } from './sim/contraband';
import { isShelfBayId, shelvedTools } from './sim/shelves';
import { buildInventoryView, INVENTORY_EQUIP_HINT, restroomChangeHint, withLongRunHint } from './ui/inventoryModel';
import { bossStallToast } from './ui/deedModel';
import { GuidebookModal } from './ui/guidebookModal';
import { buildGuidebook, guidebookToast } from './ui/guidebookModel';
import { LoanSharkModal } from './ui/loanSharkModal';
import {
  DEFAULT_KEY_BINDINGS,
  controlsSummary,
  formatPrompt,
  keyLabel,
  loadKeyBindings,
  matchesAction,
  rebind,
  saveKeyBindings,
  type KeyBindings,
} from './ui/keybinds';
import { buffChips } from './ui/buffChips';
import { ConfirmDialog } from './ui/confirmDialog';
import type { EndingKind } from './ui/endingModel';
import { EndingScreen } from './ui/endingScreen';
import { HomeScreen } from './ui/homeScreen';
import { PauseMenuModal } from './ui/pauseMenu';
import { SafeDial, type SafeDialEnd } from './ui/safeDial';
import { VaultKeypad, type VaultKeypadEnd } from './ui/vaultKeypad';
import { ShiftReportModal } from './ui/shiftReport';
import { hudHint } from './ui/toolbarModel';
import { upgradeOutcome, upgradeOutcomeSound } from './ui/upgradePaymentModel';
import { UpgradeShopModal } from './ui/upgradeShop';
import { WardrobeModal } from './ui/wardrobeModal';
import {
  HoldToAct,
  clawNoPrizeMessage,
  clawPrizeToast,
  createStealthSession,
  escortBearingRad,
  escortAllows,
  escortBlockedToast,
  clockOutConfirm,
  finedEquipment,
  collectionsToast,
  confiscationToast,
  hudObjective,
  shakedownToast,
  escortCabinetPrompt,
  escortObjectiveText,
  escortCabinetFor,
  pickpocketOutcome,
  slotNumber,
  pickpocketPrompt,
  choosePickpocketTarget,
  pickpocketTargetEmpty,
  workerLiftOutcome,
  guardLiftOutcome,
  SEEN_SUFFIX,
  alarmNotice,
  type PickpocketTarget,
  shakedownBannerText,
  shakedownResultLine,
  shakedownLeavesFollower,
  shakedownSettledToast,
  stallChangeOutcome,
  startEscortWalk,
  stepEscortWalk,
  TapOrHold,
  liveArmedEntry,
  panelTargetFor,
  tamperOutcome,
  sodaSaleToast,
  tamperSuccessToast,
  type ClockOutWarnedAt,
  type EscortWalk,
  type StealthOverlay,
} from './stealthFlow';
import {
  DeedAlert,
  VAULT_NOISE_RANGE_M,
  deedBackToast,
  heistCatchLine,
  behindFireExit,
  pushFireExit,
  settleVaultDials,
  showEnding,
  vaultDialSeries,
  walkOutWithDeed,
} from './heistFlow';
import { OutageResponse } from './outageResponse';
import {
  HELD_IN_THE_DARK_OBJECTIVE,
  HELD_IN_THE_DARK_TOAST,
  POWER_OUT_TOAST,
  escortStartPhase,
  guardSightRange,
  pickpocketWitnessed,
  pocketZoneScale,
  witnessRanges,
} from './outageRules';
import {
  REPORT_WITNESS_TOAST,
  clearReports,
  dropReports,
  nearestGuardDistance,
  reporterDestination,
  rerouteReporters,
  queueReport,
  stepReports,
  tamperReported,
  type PendingReport,
} from './reporters';
import { BlackjackTable3D } from './world/blackjackTable3d';
import {
  isCasinoWarSeatId,
  isMonteSeatId,
  isPlinkoId,
  isBaccaratSeatId,
  isBlackjackSeatId,
  isClawMachineId,
  type ClawMachineId,
  isDiceBetId,
  isDiceSeatId,
  isDoorInteractableId,
  isMachineInteractableId,
  isMachineSlotId,
  isOutOfOrderId,
  isRouletteBetId,
  isRouletteSeatId,
  isHideCrateId,
  isScavengeSpotId,
  darkMachinePrompt,
  isElectricalPanelId,
  isSlotInteractableId,
  isToolSpotId,
  isTrashBinId,
  isLiftButtonId,
  isVentId,
  toolSpotTool,
  parseDiceBetId,
  parseRouletteBetId,
  lockedDoorPrompt,
  vaultDoorLockedPrompt,
  wingContext,
  type BlackjackSeatId,
  type InteractableHit,
  type InteractableId,
  type MachineSlotInteractableId,
  type RouletteSeatId,
  type SlotInteractableId,
} from './world/interactables';
import type { CrowdBody, CrowdContext, XZ } from './world/crowd';
import { NpcManager, type NpcCasinoContext, type NpcRestroomContext } from './world/npcs';
import { CAMERA_REPORT_GUARDS, CameraSightingClock, cameraReportDue } from './world/guardSearch';
import type { People } from './world/people';
import { createBystanders, type Bystanders } from './world/bystanders';
import { doorSpec, followAreas, mayOpen } from './world/doorRegistry';
import { isInLiftCar } from './world/storageLayout';
import { workerJobOptions } from './world/workerBrain';
import { WorkerManager } from './world/workers';
import { SeatOccupancy } from './world/casinoSeats';
import { jukeboxesVolumeAt, type JukeboxId } from './world/jukeboxes';
import { deluxeChoice, parseVendingId } from './world/vendingMachines';
import {
  ALL_STALL_DOOR_IDS,
  STALL_DOOR_PLAYER_CLEAR_M,
  StallOccupancy,
  type StallDoorId,
} from './world/restroomTraffic';
import { RouletteTable3D } from './world/rouletteTable3d';
import { ArcadeWorld, isGuardOpenableDoor, type PlayerStallState } from './world/scene';
import { tvFeed } from './world/tvContent';
import { buildLoungeSlides, type LoungeSlide } from './world/loungeTvContent';
import { SeatedTableController } from './world/seatedTable';
import { SecurityGuardManager } from './world/securityGuards';
import { isInVault, isKeycardDoorId, keycardDoorUnlocked, lockedRoomAt, unlockedKeycardDoors } from './world/lockedRooms';
import { FIRE_EXIT_DOOR_ID, VAULT_SEARCH_POINT } from './world/vaultLayout';
import { LOCKED_ROOM_ALARM_TOASTS, LockedRoomWatch } from './lockedRoomWatch';
import { HALL_CAMERA_ID } from './world/securityCameras';
import { SECURITY_DESK_SEAT } from './world/securityRoom';
import { playerSeat } from './world/playerSeats';
import { HidingController, HIDE_PROMPT, CLIMB_OUT_PROMPT } from './hiding';
import { TROLLEY_ID } from './world/rollingCrate';
import { HIDE_CRATES } from './world/hideCrates';
import { SEAT_WANTED_TOAST, STAND_UP_PROMPT, SeatingController, seatedKey } from './world/seating';

type LoungeMode = 'money_wheel' | 'casino_war' | 'plinko' | 'three_card_monte' | 'scratch_off';

type AppMode =
  | LoungeMode
  | 'title'
  | 'walking'
  /** V6: in a seat of the building's own, free to look round. */
  | 'hiding'
  | 'sitting'
  /** V7: in the vent, under a dark screen: the guards go on, and he comes out by himself. */
  | 'crawling'
  | 'minigame'
  | 'blackjack'
  | 'roulette'
  | 'baccarat'
  | 'high_low_dice'
  | 'slots'
  | 'shop'
  | 'bar'
  | 'loan_shark'
  | StealthMode
  | 'report'
  /** An ending screen: only its two buttons leave it, never Esc or a key. */
  | 'ending'
  | 'pause';

type StealthMode =
  | 'claw_machine'
  | 'pickpocket'
  | 'wardrobe'
  | 'shakedown'
  | 'inventory'
  | 'locker'
  | 'job_board'
  | 'guidebook'
  | 'cabinet_panel'
  | 'fence'
  /** The manager's safe, or the vault's dials. */
  | 'safe'
  | 'vault_keypad'
  | 'wiring';

/** Modes the guards keep moving in: a catch closes the overlay ones first. */
export const GUARD_LIVE_MODES: ReadonlySet<AppMode> = new Set<AppMode>(['walking', 'sitting', 'hiding', 'crawling', 'cabinet_panel', 'fence', 'safe', 'vault_keypad']);

/**
 * Whether time stands still: the shift clock, the board, the guards, the workers and every timed effect.
 * Customers walk on, though their clocks stop. The music has its own rule: it plays on for a reader.
 */
export function isTimeStopped(mode: AppMode): boolean {
  return mode === 'pause' || mode === 'title' || mode === 'guidebook';
}

/** Modes in which the player is sitting at, or standing at, a casino seat spot. */
const PLAYER_SEAT_MODES: ReadonlySet<AppMode> = new Set<AppMode>([
  'blackjack', 'roulette', 'baccarat', 'high_low_dice', 'slots',
  'casino_war', 'three_card_monte', 'plinko',
]);

/** Views whose dock or cabinet fills the bottom strip, so the toolbar moves top left. */
const CASINO_VIEW_MODES: ReadonlySet<AppMode> = new Set<AppMode>([
  ...PLAYER_SEAT_MODES, 'money_wheel', 'scratch_off',
]);

/** The first-unlock disguise tip shows once per page session (not persisted). */
let disguiseTipShown = false;

type MinigameFactory = (
  sound: SoundManager,
  onComplete: (result: MinigameResult) => void,
) => ArcadeMinigame;

export const BASE_MOUSE_SENSITIVITY = 0.0011;

const MINIGAME_FACTORIES: Record<MachineId, MinigameFactory> = {
  snake: (sound, onComplete) => new SnakeMinigame(sound, onComplete),
  brick_breaker: (sound, onComplete) =>
    new BrickBreakerMinigame(sound, onComplete),
  space_shooter: (sound, onComplete) =>
    new SpaceShooterMinigame(sound, onComplete),
  whack_a_mole: (sound, onComplete) =>
    new WhackAMoleMinigame(sound, onComplete),
  stack_attack: (sound, onComplete) =>
    new StackAttackMinigame(sound, onComplete),
  laser_dodge: (sound, onComplete) => new LaserDodgeMinigame(sound, onComplete),
  pong_blitz: (sound, onComplete) => new PongBlitzMinigame(sound, onComplete),
  asteroids: (sound, onComplete) => new AsteroidsMinigame(sound, onComplete),
  flappy_neon: (sound, onComplete) => new FlappyNeonMinigame(sound, onComplete),
  pac_maze: (sound, onComplete) => new PacMazeMinigame(sound, onComplete),
  crossy_lane: (sound, onComplete) => new CrossyLaneMinigame(sound, onComplete),
  missile_command: (sound, onComplete) =>
    new MissileCommandMinigame(sound, onComplete),
  reaction_rush: (sound, onComplete) => new ReactionRushMinigame(sound, onComplete),
  dino_runner: (sound, onComplete) => new DinoRunnerMinigame(sound, onComplete),
  memory_matrix: (sound, onComplete) => new MemoryMatrixMinigame(sound, onComplete),
  target_gallery: (sound, onComplete) => new TargetGalleryMinigame(sound, onComplete),
  rhythm_beat: (sound, onComplete) => new RhythmBeatMinigame(sound, onComplete),
  pinball_blitz: (sound, onComplete) => new PinballBlitzMinigame(sound, onComplete),
  air_hockey: (sound, onComplete) => new AirHockeyMinigame(sound, onComplete),
  centipede_zap: (sound, onComplete) => new CentipedeZapMinigame(sound, onComplete),
  skee_roll: (sound, onComplete) => new SkeeRollMinigame(sound, onComplete),
  hoop_shot: (sound, onComplete) => new HoopShotMinigame(sound, onComplete),
  neon_drift: (sound, onComplete) => new NeonDriftMinigame(sound, onComplete),
  wire_runner: (sound, onComplete) => new WireRunnerMinigame(sound, onComplete),
};

function createMinigame(
  machineId: MachineId,
  sound: SoundManager,
  onComplete: (result: MinigameResult) => void,
): ArcadeMinigame {
  return MINIGAME_FACTORIES[machineId](sound, onComplete);
}

function parseSeatIndex(id: BlackjackSeatId | RouletteSeatId): number {
  const parsed = Number.parseInt(id.slice(id.lastIndexOf('_') + 1), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function loungeEntryWarning(pendingBets: number, spinning: boolean) {
  if (spinning) return 'Wait for the roulette spin to finish first.';
  if (pendingBets) return 'Spin or clear your table bets first.';
  return null;
}

/**
 * What E does at the lobby counters: the Prize Counter opens Team Upgrades
 * before a shift; the Lost & Found bin takes a wallet during one.
 */
export function lobbyCounterAction(
  id: 'prize_counter' | 'lost_and_found',
  phase: Phase,
): 'open_shop' | 'return_wallet' | null {
  if (id === 'prize_counter') return phase === 'pre_shift' ? 'open_shop' : null;
  return phase === 'shift' ? 'return_wallet' : null;
}

/** What E does at a Fizz-O-Matic: one soda and its toast, or the buzzer when the sale is refused. */
export function buySoda(machine: number | SodaId, deps: {
  getState(): GameState;
  applyAction(action: Action): GameState;
  toast(message: string, durationMs?: number): void;
  sound: Pick<SoundManager, 'playCoinInsert' | 'playWrong'>;
}): void {
  const before = deps.getState();
  const after = deps.applyAction(typeof machine === 'number'
    ? { type: 'VEND_BUY', playerId: LOCAL_PLAYER_ID, machine }
    : { type: 'VEND_BUY', playerId: LOCAL_PLAYER_ID, machine: 'deluxe', soda: machine });
  const bought = after.players[LOCAL_PLAYER_ID]?.barBuffs.vending;
  if (after === before || !bought) {
    deps.sound.playWrong();
    return;
  }
  deps.sound.playCoinInsert();
  deps.toast(sodaSaleToast(bought.soda), 3500);
}

/** E on a machine without power: the buzzer and why, and true. False where it works. */
export function refuseInTheDark(state: GameState, hitId: InteractableId, deps: {
  toast(message: string, durationMs?: number): void;
  sound: Pick<SoundManager, 'playWrong'>;
}): boolean {
  if (darkMachinePrompt(state, LOCAL_PLAYER_ID, hitId) === null) return false;
  deps.sound.playWrong();
  deps.toast(POWER_OUT_TOAST, 2500);
  return true;
}

/** V4 E5: what a finished safe dial does. Only an opened safe pays; a cancel is silent. */
export function settleSafe(result: SafeDialEnd, deps: {
  getState(): GameState;
  applyAction(action: Action): GameState;
  toast(message: string, durationMs?: number): void;
  sound: Pick<SoundManager, 'playWin' | 'playLose'>;
  /** Security or a bystander sees the player now. */
  witnessed(): boolean;
  alertGuards(): void;
}): void {
  if (result === 'cancel') return;
  if (result === 'timeout') {
    deps.sound.playLose();
    deps.toast('The safe stayed shut.', 3000);
    return;
  }
  const before = deps.getState();
  const witnessed = deps.witnessed();
  const after = deps.applyAction({ type: 'SAFE_CRACK', playerId: LOCAL_PLAYER_ID, witnessed });
  if (after === before) return;
  const paid = after.players[LOCAL_PLAYER_ID].cashCents - before.players[LOCAL_PLAYER_ID].cashCents;
  const cracked = `Safe cracked! +${dollars(paid)} (stolen)`;
  deps.sound.playWin();
  if (witnessed) {
    deps.alertGuards();
    deps.toast(`${cracked}${SEEN_SUFFIX}`, 4500);
  } else {
    deps.toast(`${cracked}.`, 3500);
  }
  // As in the Inventory: of no use once a catch has sealed the vault.
  const { code, sealed } = after.heist;
  if (code !== null && !sealed) deps.toast(withLongRunHint(`You found the vault code: ${code}.`, after.players[LOCAL_PLAYER_ID]), 10000);
}

/** V5D: what a finished keypad does: the right code opens the vault's door, leaving it is silent. */
export function settleVaultKeypad(result: VaultKeypadEnd, deps: {
  world: Pick<ArcadeWorld, 'openVaultDoor'>;
  toast(message: string, durationMs?: number): void;
}): void {
  if (result === 'cancel') return;
  deps.world.openVaultDoor();
  deps.toast('The vault door swings open.', 2500);
}

/**
 * Whether the maintenance workers go about their work: all through a shift, whatever the
 * player is doing, unless time stands still.
 */
export function workersLive(phase: Phase, mode: AppMode): boolean {
  return phase === 'shift' && !isTimeStopped(mode);
}

/**
 * The power has gone: a play that runs on it ends as at time-up, and the player is on their feet
 * again. True if one did. Nothing else closes: the live tables, plinko, the bar, a lift, a window,
 * the safe.
 */
export function endPlayInTheDark(mode: AppMode, end: {
  arcadePlay(): void;
  claw(): void;
  slots(): void;
  lounge(): void;
  walk(): void;
}): boolean {
  switch (mode) {
    case 'minigame': end.arcadePlay(); break;
    case 'claw_machine': end.claw(); break;
    case 'slots': end.slots(); break;
    case 'money_wheel':
    case 'scratch_off': end.lounge(); break;
    default: return false;
  }
  end.walk();
  return true;
}

/** Modes without music. The guidebook is not one, though time stands still in it. */
const SILENT_MODES: ReadonlySet<AppMode> = new Set<AppMode>(['pause', 'title', 'report', 'ending']);

/** How loud the jukeboxes play at a point: by the nearest working one, and silent without power, paused, on the title, on the report or on an ending. */
export function jukeboxTuneVolume(
  mode: AppMode, at: XZ, broken: ReadonlySet<JukeboxId>, powerOut = false,
): number {
  return powerOut || SILENT_MODES.has(mode) ? 0 : jukeboxesVolumeAt(at, broken);
}

/** What is said as a shift starts, with the state after START_SHIFT, each in a toast of its own. */
export function announceShiftStart(
  state: GameState, quip: string, toast: (message: string, durationMs: number) => void,
): void {
  toast(`${quip} ${describeDailyChallenge(state.dailyChallenge)}`, 5500);
  for (const message of [bossStallToast(state), guidebookToast(state)]) {
    if (message) toast(message, 10000);
  }
}

/** The stalls whose toilet a running shift's open job is to unclog. */
export function outOfOrderStalls(state: GameState): StallDoorId[] {
  return state.phase === 'shift'
    ? openJobTargets(state, 'unclog_toilet').map((target) => ALL_STALL_DOOR_IDS[target])
    : [];
}

/** The customer stall the player is in, or null: customers never use the employees' one. */
export function playerStallDoor(stall: PlayerStallState): StallDoorId | null {
  return ALL_STALL_DOOR_IDS.find((id) => id === stall.doorId) ?? null;
}

/** Every Fizz-O-Matic in stock, as shown outside a shift. */
const NONE_SOLD_OUT: readonly boolean[] = [];
/** The jukeboxes silent for being broken: none, or the only one that breaks. */
const NO_JUKEBOX: ReadonlySet<JukeboxId> = new Set();
const TOKEN_TAP_JUKEBOX: ReadonlySet<JukeboxId> = new Set(['jukebox']);

const dollars = (cents: number) => `$${(Math.abs(cents) / 100).toFixed(2)}`;

/**
 * Walk-up dice result toast. Reports the net result: a hedged roll that pays
 * back no more than was staked is neutral, never "YOU WIN".
 */
export function walkUpDiceToast(
  d1: number,
  d2: number,
  total: number,
  stakeCents: number,
  payoutCents: number,
): { outcome: 'win' | 'push' | 'lose'; text: string } {
  const head = `DICE: ${d1} + ${d2} = ${total}`;
  if (payoutCents <= 0) return { outcome: 'lose', text: `${head} — No Win.` };
  const net = payoutCents - stakeCents;
  if (net > 0) return { outcome: 'win', text: `${head} — YOU WIN +${dollars(net)}!` };
  if (net === 0) {
    return { outcome: 'push', text: `${head} — Paid ${dollars(payoutCents)} (net $0.00) — broke even.` };
  }
  return { outcome: 'push', text: `${head} — Paid ${dollars(payoutCents)} (net -${dollars(net)}).` };
}

export function createLounge(
  fixtures: ArcadeWorld['casinoFixtures'],
  container: HTMLElement,
  read: () => GameState,
  act: (action: Action) => GameState,
  onExit: () => void,
  sound: SoundManager,
) {
  const playerId = LOCAL_PLAYER_ID;
  const { moneyWheel, casinoWar, monte, plinko } = fixtures;
  let board = plinko[0];
  let active: LoungeMode | undefined;
  let maskedPlayer: GameState['players'][string] | undefined;

  function play(action: Action) {
    if (!active || maskedPlayer) return;
    const before = read();
    const next = act(action);
    if (next === before) return;
    const player = next.players[playerId];
    const wheel = player.moneyWheel;
    const drop = player.plinko;
    const cups = player.threeCardMonte;
    switch (action.type) {
      case 'MONEY_WHEEL_SPIN':
        moneyWheel.spinToSegment(wheel.landedSegmentIndex!);
        break;
      case 'PLINKO_DROP':
        // The `active` check keeps the skip-to-the-end on leaving the table silent.
        board.dropChip(action.column, drop.path, drop.bucketIndex!, undefined,
          () => { if (active) sound.playPegTick(); });
        break;
      case 'MONTE_START':
        monte.startShuffle(cups.initialCup!, cups.swaps, cups.winningCup!);
        break;
      case 'MONTE_PICK':
        monte.revealCup(action.cupIndex, cups.winningCup!);
        break;
      case 'MONTE_RESET':
        monte.resetCups();
        break;
    }
    // Keep the shown cash independent of the hidden result.
    if (animating()) maskedPlayer = before.players[playerId];
    render();
  }

  const views = {
    money_wheel: new MoneyWheelView({
      sound,
      onExit,
      onSpin: (tier, betCents) => play({ type: 'MONEY_WHEEL_SPIN', playerId, tier, betCents }),
      onReset: () => play({ type: 'MONEY_WHEEL_RESET', playerId }),
    }),
    plinko: new PlinkoView({
      sound,
      onExit,
      onDrop: (column, betCents) => play({ type: 'PLINKO_DROP', playerId, column, betCents }),
      onReset: () => play({ type: 'PLINKO_RESET', playerId }),
    }),
    casino_war: new CasinoWarView({
      sound,
      onExit,
      onDeal: betCents => play({ type: 'CASINO_WAR_BET', playerId, betCents }),
      onSurrender: () => play({ type: 'CASINO_WAR_SURRENDER', playerId }),
      onWar: () => play({ type: 'CASINO_WAR_GO_TO_WAR', playerId }),
      onReset: () => play({ type: 'CASINO_WAR_RESET', playerId }),
    }),
    three_card_monte: new MonteView({
      sound,
      onExit,
      onStart: betCents => play({ type: 'MONTE_START', playerId, betCents }),
      onPick: cupIndex => play({ type: 'MONTE_PICK', playerId, cupIndex }),
      onReset: () => play({ type: 'MONTE_RESET', playerId }),
    }),
    scratch_off: new ScratchOffView({
      sound,
      onExit,
      onBuy: tierId => play({ type: 'SCRATCH_BUY', playerId, tierId }),
      onReveal: panelIndex => play({ type: 'SCRATCH_REVEAL', playerId, panelIndex }),
      onReset: () => play({ type: 'SCRATCH_RESET', playerId }),
    }),
  };

  function animating() {
    return moneyWheel.isAnimating() || board.isAnimating() || monte.isAnimating();
  }

  function render() {
    const p = read().players[playerId];
    const busy = animating();
    switch (active) {
      case 'money_wheel': views.money_wheel.update(p.moneyWheel, p.cashCents, busy); break;
      case 'plinko': views.plinko.update(p.plinko, p.cashCents, busy); break;
      case 'three_card_monte': views.three_card_monte.update(p.threeCardMonte, p.cashCents, busy); break;
      case 'casino_war':
        casinoWar.syncState(p.casinoWar);
        views.casino_war.update(p.casinoWar, p.cashCents);
        break;
      case 'scratch_off': views.scratch_off.update(p.scratchOff, p.cashCents); break;
    }
  }

  return {
    isOpen: () => !!active,
    open(game: LoungeMode, boardIndex: number) {
      active = game;
      board = plinko[boardIndex];
      const player = read().players[playerId];
      const cups = player.threeCardMonte;
      if (game === 'three_card_monte' && cups.phase === 'picking') {
        monte.startShuffle(cups.initialCup!, cups.swaps, cups.winningCup!);
        maskedPlayer = player;
      }
      views[game].mount(container);
      render();
    },
    update(dt: number) {
      if (!maskedPlayer) return;
      const segment = moneyWheel.getCurrentSegmentIndex();
      moneyWheel.update(dt);
      if (active === 'money_wheel' && moneyWheel.getCurrentSegmentIndex() !== segment) {
        sound.playWheelTick();
      }
      board.update(dt);
      monte.update(dt);
      if (!animating()) {
        maskedPlayer = undefined;
        render();
      }
    },
    hudState() {
      const state = read();
      return maskedPlayer
        ? { ...state, players: { ...state.players, [playerId]: maskedPlayer } }
        : state;
    },
    unmount() {
      if (!active) return;
      views[active].unmount();
      active = undefined;
      maskedPlayer = undefined;
      // Finish paid outcomes in place. No detached callbacks or replayed wagers.
      moneyWheel.update(Infinity);
      board.update(Infinity);
      monte.resetCups();
      casinoWar.syncState(null);
    },
  };
}

async function bootstrap(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) {
    throw new Error('Missing #app root element.');
  }

  const worldContainer = document.createElement('div');
  worldContainer.className = 'world-container';
  const minigameContainer = document.createElement('div');
  const ventDark = document.createElement('div');
  ventDark.className = 'vent-dark';
  app.append(worldContainer, ventDark, minigameContainer);

  const sound = new SoundManager();
  silenceJukeboxWhenHidden(sound, document);
  silenceLiftWhenHidden(sound, document);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) sound.updateBasementHum(false);
  });
  const hud = new HudView();
  const upgradeShop = new UpgradeShopModal();
  const barModal = new BarModal();
  const loanSharkModal = new LoanSharkModal();
  const shiftReportModal = new ShiftReportModal();
  const endingScreen = new EndingScreen(app);
  const runSaves = createBrowserRunSaves();
  const homeScreen = new HomeScreen(runSaves);
  const confirmDialog = new ConfirmDialog(app);
  const pauseMenu = new PauseMenuModal();
  const wardrobeModal = new WardrobeModal();
  const inventoryModal = new InventoryModal();
  const lockerModal = new LockerModal();
  const jobBoardModal = new JobBoardModal();
  const guidebookModal = new GuidebookModal((code) => matchesAction(keyBindings, 'interact', code));
  const blackjackView = new BlackjackView(sound);
  const rouletteView = new RouletteView(sound);
  const slotsView = new SlotsView(sound);
  const baccaratView = new BaccaratView({
    sound,
    onBet: (target: BaccaratBetTarget, betCents: number) => {
      if (state.phase !== 'shift') return;
      const prevPhase = state.players[LOCAL_PLAYER_ID]?.baccarat.phase;
      applyAction({
        type: 'BACCARAT_BET',
        playerId: LOCAL_PLAYER_ID,
        target,
        betCents,
      });
      const player = state.players[LOCAL_PLAYER_ID];
      if (!player) return;
      world?.getBaccaratTable().syncHand(player.baccarat);
      // The view sounds the deal and its result; this is only the refusal beep.
      if (prevPhase !== 'betting' || player.baccarat.phase !== 'resolved') {
        sound.playLose();
      }
      baccaratView.update(player.baccarat, player.cashCents);
    },
    onReset: () => {
      applyAction({ type: 'BACCARAT_RESET', playerId: LOCAL_PLAYER_ID });
      const player = state.players[LOCAL_PLAYER_ID];
      if (!player) return;
      sound.playUiClick();
      world?.getBaccaratTable().syncHand(player.baccarat);
      baccaratView.update(player.baccarat, player.cashCents);
    },
    onExit: () => {
      sound.playUiClick();
      closeBaccarat(true);
    },
  });
  const diceView = new DiceView({
    sound,
    onRoll: (target: DiceBetTarget, betCents: number) => {
      if (state.phase !== 'shift') return;
      const diceTable = world?.getDiceTable();
      if (diceTable?.isRolling()) return;

      const prevPhase = state.players[LOCAL_PLAYER_ID]?.highLowDice.phase;
      applyAction({
        type: 'DICE_ROLL',
        playerId: LOCAL_PLAYER_ID,
        target,
        betCents,
      });
      const updatedPlayer = state.players[LOCAL_PLAYER_ID];
      if (!updatedPlayer) return;

      if (
        prevPhase !== 'betting' ||
        updatedPlayer.highLowDice.phase !== 'resolved' ||
        !updatedPlayer.highLowDice.dice
      ) {
        sound.playLose();
        diceView.update(
          updatedPlayer.highLowDice,
          updatedPlayer.cashCents,
          diceTable?.isRolling() ?? false,
        );
        return;
      }

      const rolledDice = updatedPlayer.highLowDice.dice;
      if (diceTable) {
        diceTable.startRoll(rolledDice, () => {
          if (mode !== 'high_low_dice') return;
          const latestPlayer = state.players[LOCAL_PLAYER_ID];
          if (!latestPlayer) return;
          diceView.update(
            latestPlayer.highLowDice,
            latestPlayer.cashCents,
            false,
          );
        });
        diceView.update(
          updatedPlayer.highLowDice,
          cashBeforeReveal(updatedPlayer, ['dice']),
          true,
        );
      } else {
        diceView.update(
          updatedPlayer.highLowDice,
          updatedPlayer.cashCents,
          false,
        );
      }
    },
    onReset: () => {
      const diceTable = world?.getDiceTable();
      if (diceTable?.isRolling()) return;
      applyAction({ type: 'DICE_RESET', playerId: LOCAL_PLAYER_ID });
      diceTable?.reset();
      const player = state.players[LOCAL_PLAYER_ID];
      if (!player) return;
      sound.playUiClick();
      diceView.update(player.highLowDice, player.cashCents, false);
    },
    onExit: () => {
      sound.playUiClick();
      closeHighLowDice(true);
    },
  });

  let state: GameState = createInitialState();
  let mode: AppMode = 'title';
  let currentHit: InteractableHit | null = null;
  /** What the wall job board last drew from: its view is rebuilt only when these change. */
  let boardShown: JobBoardSource | null = null;
  let activeMinigame: ArcadeMinigame | null = null;
  let activeMachineId: MachineId | null = null;
  let activeCabinetSlotId: MachineSlotInteractableId | null = null;
  /** The claw being played. */
  let activeClawId: ClawMachineId | null = null;
  /** The cabinet or claw whose panel is open. */
  let openPanelId: string | null = null;
  const jobBoardClock = new JobBoardRefreshClock();
  let activeSlotId: SlotInteractableId | null = null;
  let activeBlackjackSeatIndex = 1;
  let sensitivityMultiplier = 1.0;

  let world: ArcadeWorld | null = null;
  let seatedTable: SeatedTableController | null = null;
  let blackjackTable3d: BlackjackTable3D | null = null;
  let rouletteTable3d: RouletteTable3D | null = null;
  let npcManager: NpcManager | null = null;
  const selectCabinetStatus = createCabinetStatusSelector();
  let guards: SecurityGuardManager | null = null;
  let people: People | null = null;
  let workers: WorkerManager | null = null;
  let outage: OutageResponse | null = null;
  /** The customers and the workers, as witnesses and reporters. */
  let bystanders: Bystanders | null = null;
  const cameraClock = new CameraSightingClock();
  /** The people who never stop the player, refilled each frame. */
  const nonSolid = new Set<string>();
  // Customer stall use: which stalls NPCs have reserved or locked, and the player's stall.
  const stallOccupancy = new StallOccupancy();
  // Spec 3.8: Lucky Lounge seats customers gamble in, and the one the player is using.
  const seatOccupancy = new SeatOccupancy();
  let npcCasino: NpcCasinoContext | null = null;
  let playerSeatId: string | null = null;
  /** Records the casino seat/stand the player is using (null when they leave it). */
  const setPlayerSeat = (id: string | null): void => {
    playerSeatId = id !== null && npcCasino?.spots.some((spot) => spot.id === id) ? id : null;
    seatOccupancy.setPlayerSeat(playerSeatId);
  };
  const npcRestroom: NpcRestroomContext = {
    occupancy: stallOccupancy,
    canCloseStall: (id) => {
      if (!world) return false;
      const pos = world.getPlayerPlace();
      const stall = world.getPlayerStallState(pos);
      if (stall.insideStall && stall.doorId === id) return false;
      return distanceOnFloor(pos, world.getStallDoorCenter(id)) > STALL_DOOR_PLAYER_CLEAR_M;
    },
    setStallDoor: (id, open, locked) => world?.setStallDoorState(id, open, locked),
    isStallDoorOpen: (id) => world?.getDoorOpenStates()[id] ?? false,
    // Before the world exists nothing is near any door (canCloseStall is false then).
    stallDoorCenter: (id) => world?.getStallDoorCenter(id) ?? { x: Infinity, z: Infinity },
  };

  // V2C-3B stealth overlays: one session per play, resolved exactly once.
  let stealth: {
    mode: StealthMode;
    overlay: StealthOverlay;
    open: () => boolean;
    escape: () => void;
    forfeit: () => void;
  } | null = null;
  const pickpocketHold = new HoldToAct();
  /**
   * Spec 3.7: a caught player walking (then playing) the escort cabinet. V4 F3: caught in an
   * outage, held on the spot first. It resolves exactly once through `resolveEscort`.
   */
  let escort: { guardId: string; phase: 'held' } | {
    guardId: string;
    slotId: MachineSlotInteractableId;
    slotIndex: number;
    machineId: MachineId;
    /** The cabinet's standing spot, for the HUD bearing arrow. */
    target: { x: number; z: number };
    walk: EscortWalk;
    phase: 'walking' | 'playing';
  } | null = null;
  /** The cabinet the caught player has to play; null while held, when there is none yet. */
  const escortSlotId = (): MachineSlotInteractableId | null =>
    (escort && escort.phase !== 'held' ? escort.slotId : null);
  /** `empty`: a spent purse or a lifted key, so the prompt says so and no hold starts. */
  let pickpocketTarget: PickpocketTarget | null = null;
  /** Spec 4.4: tamper witnesses walking to Security. */
  let pendingReports: PendingReport[] = clearReports();
  let eKeyHeld = false;
  /** The work (F) and skim (G) keys, for their holds. */
  let workKeyHeld = false;
  let skimKeyHeld = false;
  const keyStorage = browserStorage();
  let keyBindings: KeyBindings = loadKeyBindings(keyStorage);
  // V3B cabinet panel: a tap plays, a 0.6 s hold opens the panel, and a
  // chosen action arms its own hold, which fills while E is held on it.
  // V3B2: F (unjam) and G (skim) arm the same kind of hold on their own key,
  // which disarms as soon as that key is released.
  const panelPress = new TapOrHold();
  const panelMenu = new PanelMenu((code) => matchesAction(keyBindings, 'interact', code));
  type HoldKey = 'interact' | 'work' | 'skim';
  let armedAction: {
    kind: PanelActionKind;
    hitId: string;
    target: PanelTarget;
    hold: HoldToAct;
    key: HoldKey;
  } | null = null;
  const holdKeyDown = (key: HoldKey): boolean =>
    key === 'interact' ? eKeyHeld : key === 'work' ? workKeyHeld : skimKeyHeld;
  /** Drops a pending tap/hold press, any armed panel/F/G action and a job, search, staff wing or sabotage hold. */
  const clearPanelInput = (): void => {
    panelPress.cancel();
    armedAction = null;
    jobActions.cancel();
    scavengeActions.cancel();
    staffWingActions.cancel();
    sabotageActions.cancel();
  };
  let lastGuardShoutAt = -Infinity;
  /** The manager's last clock-out warning, about equipment still out or the run ending (null: not armed). */
  let clockOutWarnedAt: ClockOutWarnedAt | null = null;

  let wasPointerLocked = false;
  let suppressNextPointerLock = false;
  // Set when a stealth overlay releases the lock itself. The async
  // pointerlockchange may land after a quick Esc has already returned to
  // walking, which must not open Pause.
  let overlayReleasedLock = false;

  const quipCounters: Record<keyof typeof MANAGER_QUIPS, number> = {
    clockIn: 0,
    clockOutPass: 0,
  };

  const nextManagerQuip = (category: keyof typeof MANAGER_QUIPS): string => {
    const pool = MANAGER_QUIPS[category];
    const quip = pool[quipCounters[category] % pool.length];
    quipCounters[category] += 1;
    return `Manager: "${quip}"`;
  };

  /** V6: his seat on the building's own couches, benches, stools and chairs. */
  const seating = new SeatingController({
    world: () => world,
    occupancy: seatOccupancy,
    bodies: () => crowdBodies(),
    guards: () => guards?.getAgents() ?? [],
    workers: () => workers?.getAgents() ?? [],
  });

  /** V7: the goods lift and the vent. Its `floor` tells where the player can be put down. */
  const crossings = new Crossings({
    world: () => world,
    guards: () => guards,
    getState: () => state,
    bodies: () => crowdBodies(),
    escorted: () => escort !== null,
    alarmed: () => alarmActive(),
    onIn: () => {
      // As on sitting down: the press that got him in does nothing more.
      eKeyHeld = false;
      setMode('crawling');
    },
    onOut: () => { if (mode === 'crawling') setMode('walking'); },
    toast: (message, durationMs) => hud.showToast(message, durationMs),
    sound,
  });

  const { trolley } = crossings;
  const hiding = new HidingController({
    crates: () => [...HIDE_CRATES, trolley.crate],
    sealed: id => id === TROLLEY_ID && trolley.sealed,
    player: {
      place: () => world!.getPlayerPlace(),
      putIn: crate => world!.putInCrate(crate),
      putOut: at => world!.standPlayer({ ...at, y: groundY(at) }),
      look: () => world!.look(),
      turn: look => world!.turn(look),
    },
    floor: crossings.floor,
    distance: (crate, from) => guards?.crateDistance(crate, from) ?? Infinity,
    guards: {
      bodies: () => guards?.getBodies(true) ?? [],
      isOpening: id => guards?.isOpening(id) ?? false,
      watchCrate: (id, at) => {
        guards?.watchCrate(id, at);
        if (id === TROLLEY_ID) crossings.rider.watchTrolley(true);
      },
      sawHimLeave: id => guards?.sawHimLeave(id, world!.getPlayerPlace()),
    },
    escorted: () => escort !== null,
    hunt: () => ({ wanted: isOutfitWanted(), alarm: alarmActive(), deed: carriesDeed(state) }),
    catchPlayer: id => guards?.foundInCrate(id, world!.getPlayerPlace()),
    onOut: () => { if (mode === 'hiding') setMode('walking'); },
    toast: (message, duration) => hud.showToast(message, duration),
    sound,
    looks: {
      openLid: id => world!.crateModel(id).openLid(id),
      showInside: id => {
        if (id) world!.crateModel(id).showInside(id);
        else {
          crossings.rider.watchTrolley(false);
          world!.clearCrateView();
        }
      },
    },
  });

  /** V7: he is where nobody sees him or bumps into him, whoever asks: guards, cameras, customers and workers. */
  const playerHidden = (): boolean => crossings.vent.playerHidden() || hiding.playerHidden();

  const setMode = (nextMode: AppMode): void => {
    hiding.enterMode(nextMode);
    seating.enterMode(nextMode);
    crossings.vent.enterMode(nextMode);
    mode = nextMode;
    // An overlay or a seat cuts a job, staff wing or sabotage hold off: it needs a new press afterwards.
    if (mode !== 'walking') {
      jobActions.cancel();
      staffWingActions.cancel();
      sabotageActions.cancel();
    }
    world?.setInputEnabled(mode === 'walking' || mode === 'sitting' || mode === 'hiding');
  };

  /** Walking, or sitting with the view his own: no window is open. */
  const onHisOwn = (): boolean => mode === 'walking' || mode === 'sitting' || mode === 'hiding';
  /** The pointer is the game's: letting go of it is Pause. */
  const holdsPointer = (): boolean => onHisOwn() || mode === 'crawling';

  const applyAction = (action: Action): GameState => {
    const hadJobsBonus = state.jobs.bonusAwarded;
    state = dispatch(state, action);
    // Here so every job completion path announces the all-jobs bonus, once a board.
    if (!hadJobsBonus && state.jobs.bonusAwarded) hud.showToast(allJobsBonusToast(boardNumber(state.jobs)), 5000);
    return state;
  };

  /** Settles the open cabinet play: records its result, or cancels a play that never started. */
  const applyArcadeExit = (action: Action): void => {
    const wasAwarded = state.dailyChallenge.awarded;
    applyAction(action);
    if (!wasAwarded && state.dailyChallenge.awarded) {
      sound.playWin();
      hud.showToast(`★ DAILY CHALLENGE COMPLETE! +${DAILY_CHALLENGE_REWARD_TICKETS} Tickets`, 5000);
    }
  };

  const showActiveEventAnnouncement = (): void => {
    if (state.activeEvents.length === 0) return;
    sound.playPaChime();
    for (const eventId of state.activeEvents) {
      let message = EVENTS[eventId].paAnnouncement;
      if (eventId === 'jackpot_night' && state.jackpotMachineId) {
        message += ` Featured cabinet: ${MACHINES[state.jackpotMachineId].name}!`;
      }
      hud.showToast(message, 6000);
    }
  };

  const unmountActiveMinigame = (): void => {
    const liveScreenTarget = activeCabinetSlotId ?? activeMachineId;
    if (liveScreenTarget) {
      world?.setLiveCabinetScreen(liveScreenTarget, null);
    }
    if (activeMinigame) {
      activeMinigame.unmount();
      activeMinigame = null;
    }
    activeMachineId = null;
    activeCabinetSlotId = null;
  };

  const unmountActiveSlots = (): void => {
    setPlayerSeat(null);
    if (activeSlotId) {
      world?.setLiveCabinetScreen(activeSlotId, null);
      activeSlotId = null;
    }
    slotsView.unmount();
  };

  const standUpFromTable = (): void => {
    setPlayerSeat(null);
    if (!seatedTable?.isSeated()) return;
    const stand = seatedTable.standUp();
    world?.setCameraOverride(false);
    if (stand) {
      world?.setPlayerPose(stand.position, stand.yaw, 0);
    }
  };

  const closeShop = (requestLock = true): void => {
    if (mode !== 'shop') return;
    sound.playUiClick();
    upgradeShop.close();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const closeBar = (requestLock = true): void => {
    if (mode !== 'bar') return;
    sound.playUiClick();
    barModal.close();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const closeLoanShark = (requestLock = true): void => {
    if (mode !== 'loan_shark') return;
    sound.playUiClick();
    loanSharkModal.close();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const syncDailyCabinetLayout = async (): Promise<void> => {
    if (!world) return;
    try {
      const applied = await world.applyMachineSlotAssignment(
        state.machineSlotAssignment,
      );
      if (applied) {
        npcManager?.setCabinetAnchors(world.getCabinetAnchors());
      }
    } catch (err) {
      console.error('Failed to sync daily cabinet layout:', err);
    }
  };

  const closeBlackjack = (requestLock = true): void => {
    if (mode !== 'blackjack') return;
    if (!blackjackView.canClose(state, LOCAL_PLAYER_ID)) return;
    blackjackView.unmount();
    standUpFromTable();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const closeRoulette = (requestLock = true): void => {
    if (mode !== 'roulette') return;
    if (!rouletteView.canClose(rouletteTable3d?.isSpinning() ?? false)) return;

    const pendingBets =
      state.players[LOCAL_PLAYER_ID]?.roulette.pendingBets ?? [];
    if (pendingBets.length > 0) {
      applyAction({ type: 'ROULETTE_CLEAR_BETS', playerId: LOCAL_PLAYER_ID });
      rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
    }

    rouletteView.unmount();
    standUpFromTable();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const closeSlots = (requestLock = true): void => {
    if (mode !== 'slots') return;
    if (!slotsView.canClose()) return;
    unmountActiveSlots();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const closeBaccarat = (requestLock = true): void => {
    if (mode !== 'baccarat') return;
    const player = state.players[LOCAL_PLAYER_ID];
    if (player?.baccarat.phase === 'resolved') {
      applyAction({ type: 'BACCARAT_RESET', playerId: LOCAL_PLAYER_ID });
    }
    const updatedPlayer = state.players[LOCAL_PLAYER_ID];
    if (updatedPlayer) {
      world?.getBaccaratTable().syncHand(updatedPlayer.baccarat);
    }
    baccaratView.unmount();
    standUpFromTable();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const closeHighLowDice = (requestLock = true): void => {
    if (mode !== 'high_low_dice') return;
    diceView.unmount();
    world?.getDiceTable().reset();
    if (state.players[LOCAL_PLAYER_ID]?.highLowDice.phase === 'resolved') {
      applyAction({ type: 'DICE_RESET', playerId: LOCAL_PLAYER_ID });
    }
    standUpFromTable();
    setMode('walking');
    if (requestLock) {
      world?.requestPointerLock();
    }
  };

  const resumeFloor = (): void => {
    setMode(crossings.vent.crawling ? 'crawling' : hiding.crateId ? 'hiding' : seating.seat ? 'sitting' : 'walking');
    world?.requestPointerLock();
  };

  /** Persists a new binding map and pushes it to every live consumer. */
  const applyKeyBindings = (next: KeyBindings): void => {
    if (next === keyBindings) return;
    keyBindings = next;
    eKeyHeld = false;
    workKeyHeld = false;
    skimKeyHeld = false;
    saveKeyBindings(keyStorage, keyBindings);
    world?.setKeyBindings(keyBindings);
    pauseMenu.setKeyBindings(keyBindings);
    homeScreen.setControls(controlsSummary(keyBindings));
  };

  const isOutfitWanted = (): boolean => {
    const wardrobe = state.players[LOCAL_PLAYER_ID]?.wardrobe;
    return !!wardrobe && wardrobe.wantedOutfitsThisShift.includes(wardrobe.equipped);
  };

  /**
   * Opens a claw, pickpocket, shakedown or wardrobe overlay. `resolve` runs
   * exactly once: from the overlay's own finish callback (then the player
   * returns to walking), or forced via `forfeitStealth` on timer expiry, shift
   * end or restart (the caller owns the next mode). Late callbacks are dropped.
   */
  const openStealth = <T>(
    nextMode: StealthMode,
    forfeitValue: T,
    build: (finish: (value: T) => void) => StealthOverlay,
    resolve: (value: T, forced: boolean) => void,
  ): void => {
    let overlay: StealthOverlay | null = null;
    const session = createStealthSession<T>(forfeitValue, (value, forced) => {
      if (stealth?.overlay === overlay) stealth = null;
      overlay?.unmount();
      resolve(value, forced);
      if (forced || mode !== nextMode) return;
      setMode(hiding.crateId ? 'hiding' : 'walking');
      if (!suppressNextPointerLock) world?.requestPointerLock();
    });
    overlay = build(session.finish);
    stealth = {
      mode: nextMode,
      overlay,
      open: () => session.open,
      escape: () => session.finish(forfeitValue),
      forfeit: () => session.forfeit(),
    };
    pickpocketHold.cancel();
    scavengeActions.cancel();
    pickpocketTarget = null;
    setMode(nextMode);
    overlayReleasedLock = world?.isPointerLocked() ?? false;
    world?.exitPointerLock();
    overlay.mount(minigameContainer);
  };

  const forfeitStealth = (): void => {
    stealth?.forfeit();
  };

  const settleClaw = (grabbed: boolean, forced: boolean, forfeited: boolean): void => {
    if (!grabbed) {
      applyAction({ type: 'CLAW_CANCEL', playerId: LOCAL_PLAYER_ID });
      if (!forced) {
        sound.playLose();
        hud.showToast(clawNoPrizeMessage(forfeited), 3000);
      }
      return;
    }
    const before = state.players[LOCAL_PLAYER_ID]?.wardrobe.unlocked ?? [];
    const lockerBefore = state.players[LOCAL_PLAYER_ID]?.locker.disguises.length ?? 0;
    const ticketsBefore = state.tickets;
    applyAction({ type: 'CLAW_WIN_PRIZE', playerId: LOCAL_PLAYER_ID });
    const prize = state.players[LOCAL_PLAYER_ID]?.wardrobe.unlocked.find(
      (id) => !before.includes(id),
    );
    if (prize) {
      sound.playWin();
      const toLocker = (state.players[LOCAL_PLAYER_ID]?.locker.disguises.length ?? 0) > lockerBefore;
      hud.showToast(clawPrizeToast(prize, toLocker), 5500);
      // The tip says to change into it, so it waits for a prize you carry.
      if (!disguiseTipShown && !toLocker) {
        disguiseTipShown = true;
        window.setTimeout(session.whileThisRun(() => {
          const change = keyLabel(keyBindings.changeDisguise);
          const inventory = keyLabel(keyBindings.inventory);
          hud.showToast(
            `New disguise! Step into any restroom and press [${change}] or open your Inventory [${inventory}] to change.`,
            7000,
          );
        }), 5600);
      }
    } else if (state.tickets > ticketsBefore) {
      sound.playTicketPayout();
      hud.showToast(
        `PRIZE CLAW: You own every disguise, so here's +${CLAW_PLUSHIE_REFUND} Tickets back and a plushie. Dez buys those!`,
        5000,
      );
    }
  };

  /** Whether a lift is seen: by a customer or worker other than its target, or by Security close by. */
  const liftWitnessed = (eye: Vector3, targetId?: string): boolean => {
    const outage = isPowerOut(state);
    return pickpocketWitnessed({
      outage,
      bystanders: () => !!world && !!bystanders && !playerHidden() &&
        bystanders.hasWitness(eye, world.getInteractableManager(), targetId, witnessRanges(outage).bystanderM),
      security: () => securitySees(eye, 8),
    });
  };

  const settlePickpocket = (npcId: string, area: PocketArea, percent: number): void => {
    if (!world) return;
    const eye = world.getCamera().position.clone();
    const witnessed = liftWitnessed(eye, npcId);
    const before = state;
    const cashBefore = before.players[LOCAL_PLAYER_ID]?.cashCents ?? 0;
    applyAction({
      type: 'PICKPOCKET_RESOLVE',
      playerId: LOCAL_PLAYER_ID,
      npcId,
      area,
      percent,
      witnessed,
    });
    if (state === before) return;
    const outcome = pickpocketOutcome(percent, witnessed);
    if (outcome.markWanted) applyAction({ type: 'MARK_OUTFIT_WANTED', playerId: LOCAL_PLAYER_ID });
    if (outcome.alertGuards) alertGuards(eye);
    if (outcome.busted) {
      bystanders?.turnToward(npcId, eye);
      hud.showToast('BUSTED! "HEY! THIEF!" Your outfit is now Wanted by Security.', 4500);
      return;
    }
    const cashLoot = (state.players[LOCAL_PLAYER_ID]?.cashCents ?? 0) - cashBefore;
    const ticketLoot = state.tickets - before.tickets;
    const loot = cashLoot > 0 ? `$${(cashLoot / 100).toFixed(2)}` : `${ticketLoot} Tickets`;
    if (witnessed) {
      // The overlay's coin sound has just started; the sting follows it.
      sound.playLose(0.15);
      hud.showToast(`Lifted ${loot}${SEEN_SUFFIX}`, 4500);
    } else {
      hud.showToast(`Lifted ${loot} without a trace.`, 3000);
    }
  };

  const startPickpocket = (npcId: string, distracted: boolean): void => {
    const agent = npcManager?.getAgents().find((a) => a.id === npcId);
    // The area is fixed when the lift begins, so the title and the take agree.
    const area: PocketArea = agent ? pocketAreaAt(agent.x, agent.z, agent.floor) : 'arcade';
    const purse = purseFor(state, npcId);
    const pocket = purse && pocketToLift(purse, area);
    if (!pocket) return;
    sound.playUiClick();
    openStealth<number | GuardLoot | null>(
      'pickpocket',
      null,
      (finish) => new PickpocketMinigame(
        sound,
        {
          target: { kind: 'customer', pocket, distracted },
          stickyFingersLevel: state.upgrades.sticky_fingers,
          markerSpeedScale: buffEffects(state, LOCAL_PLAYER_ID).pickpocketMarkerScale,
          zoneScale: pocketZoneScale(isPowerOut(state)),
        },
        finish,
      ),
      (percent, forced) => {
        if (typeof percent === 'number' && !forced) settlePickpocket(npcId, area, percent);
      },
    );
  };

  /**
   * V4 E3: a lift on a guard takes the zone's loot; on a bust he notices, and
   * the shakedown starts at once. A witnessed success follows the customers'
   * witness rules.
   */
  const settleGuardPickpocket = (guardId: string, loot: GuardLoot): void => {
    if (!world) return;
    const eye = world.getCamera().position.clone();
    const witnessed = loot !== 'bust' && liftWitnessed(eye);
    const before = state;
    applyAction({
      type: 'PICKPOCKET_GUARD',
      playerId: LOCAL_PLAYER_ID,
      guardId,
      loot,
      witnessed,
    });
    if (state === before) return;
    const cashLifted = (state.players[LOCAL_PLAYER_ID]?.cashCents ?? 0) - (before.players[LOCAL_PLAYER_ID]?.cashCents ?? 0);
    const outcome = guardLiftOutcome(loot, cashLifted, witnessed);
    if (outcome.shakedown) {
      startShakedown(guardId, true);
      return;
    }
    if (outcome.wanted) {
      alertGuards(eye);
      // The overlay's coin sound has just started; the sting follows it.
      sound.playLose(0.15);
    }
    hud.showToast(outcome.toast, outcome.wanted ? 4500 : 3000);
  };

  /** On a bust he shouts and Security comes; the rest goes by the customers' witness rules. */
  const settleWorkerPickpocket = (workerId: string, loot: WorkerLoot): void => {
    if (!world) return;
    const eye = world.getCamera().position.clone();
    const witnessed = loot !== 'bust' && liftWitnessed(eye, workerId);
    const before = state;
    applyAction({ type: 'PICKPOCKET_WORKER', playerId: LOCAL_PLAYER_ID, workerId, loot, witnessed });
    if (state === before) return;
    const cashLifted = (state.players[LOCAL_PLAYER_ID]?.cashCents ?? 0) - (before.players[LOCAL_PLAYER_ID]?.cashCents ?? 0);
    const outcome = workerLiftOutcome(loot, cashLifted, witnessed);
    if (loot === 'bust') bystanders?.turnToward(workerId, eye);
    else if (outcome.wanted) sound.playLose(0.15);
    if (outcome.wanted) alertGuards(eye);
    hud.showToast(outcome.toast, outcome.wanted ? 4500 : 3000);
  };

  const startStaffPickpocket = (kind: 'guard' | 'worker', id: string): void => {
    const barZones = kind === 'guard' ? guardBarZones : workerBarZones;
    sound.playUiClick();
    openStealth<number | GuardLoot | null>(
      'pickpocket',
      null,
      (finish) => new PickpocketMinigame(
        sound,
        {
          target: { kind, zones: barZones(state.upgrades.sticky_fingers, pocketZoneScale(isPowerOut(state))) },
          stickyFingersLevel: state.upgrades.sticky_fingers,
          markerSpeedScale: buffEffects(state, LOCAL_PLAYER_ID).pickpocketMarkerScale,
        },
        finish,
      ),
      (loot, forced) => {
        // Esc is null and spends nothing; a percent only comes from a customer's bar.
        if (loot === null || typeof loot === 'number' || forced) return;
        // Back to walking first: a bust's shakedown starts from there, at once.
        setMode('walking');
        if (!suppressNextPointerLock) world?.requestPointerLock();
        if (kind === 'guard') settleGuardPickpocket(id, loot);
        else if (loot !== 'radio') settleWorkerPickpocket(id, loot);
      },
    );
  };

  /**
   * The one sight check for every crime: a guard (within `range`, if given, and
   * no farther than they see in an outage) or a live security camera (its own
   * range) sees the eye. V3C2 §3.2, V4 F3.
   */
  const securitySees = (eye: Vector3, range?: number): boolean =>
    (guards?.hasLineOfSight(eye, guardSightRange(isPowerOut(state), range)) ?? false) || camerasSee(eye);

  /** A live camera, or that one, sees the player's eye. */
  const camerasSee = (eye: Vector3, only?: string): boolean => !playerHidden() && (world?.securityCamerasSee(eye, only) ?? false);

  /** The local player's trespass alarm is on. */
  const alarmActive = (): boolean => {
    const player = state.players[LOCAL_PLAYER_ID];
    return !!player && isAlarmActive(player);
  };

  /** V4 E4: the outfit is marked wanted, the siren sounds and every guard who can comes running. */
  const raiseTrespassAlarm = (eye: Vector3, toast: string): void => {
    // Before the dispatch, which turns it on.
    const notice = alarmNotice(alarmActive(), toast);
    applyAction({ type: 'TRESPASS_ALARM', playerId: LOCAL_PLAYER_ID });
    guards?.raiseAlarm(placeOfEye(eye), world?.getPlayerHeading() ?? null);
    if (!notice) return;
    sound.playAlarm();
    hud.showToast(notice, 4000);
  };

  const lockedRoomWatch = new LockedRoomWatch();

  /** Every frame. `live`: guards run this frame (a shift, in a live mode). */
  const checkLockedRooms = (live: boolean): void => {
    if (!world) return;
    const eye = world.getCamera().position;
    const alarm = lockedRoomWatch.step({
      state,
      playerId: LOCAL_PLAYER_ID,
      player: world.getPlayerPlace(),
      live,
      catchesHeld: guards?.catchesHeld() ?? false,
      escorted: escort !== null,
      alarmActive: alarmActive(),
      camerasLive: world.areSecurityCamerasWatching(),
      hallCameraSees: () => camerasSee(eye, HALL_CAMERA_ID),
      securitySees: () => securitySees(eye),
    });
    if (alarm) raiseTrespassAlarm(eye.clone(), LOCKED_ROOM_ALARM_TOASTS[alarm]);
  };

  /**
   * Guards run only while walking a shift, at the cabinet panel, in Dez's window, at a safe's dial or the vault's keypad;
   * other overlays and modals pause them.
   */
  const guardsLive = (): boolean => !!guards && GUARD_LIVE_MODES.has(mode) && state.phase === 'shift';

  /** Everyone's body: customers, then guards, then workers. The workers walk on while an overlay pauses the guards. */
  const crowdBodies = (): CrowdBody[] => [
    ...(npcManager?.getBodies() ?? []),
    ...(guards?.getBodies(guardsLive()) ?? []),
    ...(workers?.getBodies(workersLive(state.phase, mode)) ?? []),
  ];

  /** This shift's workers sit down to rest: no job, repair or report of theirs lands afterwards. */
  const resetWorkers = (): void => {
    if (world) workers?.reset(state.shift, world.getWorkerSites());
  };

  /** The bell, a restart and a new shift: nobody keeps a turn, a step aside or a block, and no worker a job. */
  const resetCrowd = (): void => {
    people?.reset();
    npcManager?.resetSteering();
    resetWorkers();
  };

  /** Somebody saw the player do it, his eye at `eye`: the guards come, and look on the way they were going. */
  const alertGuards = (eye: Vector3): void => {
    guards?.alert(placeOfEye(eye), world?.getPlayerHeading() ?? null);
  };

  const deedAlert = new DeedAlert();
  /** V5D D5: every guard learns where the player with the deed is. */
  const tellGuardsOfDeed = (): void => {
    if (world) guards?.raiseAlarm(placeOfEye(world.getCamera().position), world.getPlayerHeading() ?? null);
  };

  /** A live camera sees the wanted player: the two nearest free guards go to look. */
  const reportCameraSighting = (eye: Vector3): void => {
    guards?.investigateAt(placeOfEye(eye), CAMERA_REPORT_GUARDS, world?.getPlayerHeading() ?? null);
  };

  /** The tail follows a penalised player for the whole shift (V3C2 §3.4), fakes spotted at the shop included. The power and the cameras are back on. */
  const resetGuards = (): void => {
    guards?.reset(state.shift, { tail: state.players[LOCAL_PLAYER_ID]?.penalty.activeThisShift ?? false });
    cameraClock.reset();
    lockedRoomWatch.reset();
    outage?.reset();
  };

  /**
   * Any customer or worker within 8 m (3 m in an outage) whose facing cone
   * and raycast LOS reach the eye, seated ones included; only machine players,
   * stall users and reporters are excluded. Walls and closed doors already
   * block LOS, so an open stall door can be seen through from outside the
   * restroom.
   */
  const findBystanderWitness = (eye: Vector3): string | null => {
    if (!world || !bystanders || playerHidden()) return null;
    const { bystanderM } = witnessRanges(isPowerOut(state));
    return bystanders.findWitness(eye, world.getInteractableManager(), undefined, bystanderM);
  };

  const settleWardrobe = (disguiseId: DisguiseId): void => {
    if (!world) return;
    // Re-check the restroom at selection time.
    if (!world.getPlayerRestroom(world.getPlayerPlace())) return;
    const eye = world.getCamera().position.clone();
    const witnessId = findBystanderWitness(eye);
    const outcome = stallChangeOutcome({
      guardSees: securitySees(eye),
      customerWitness: witnessId !== null,
    });
    applyAction({ type: 'EQUIP_DISGUISE', playerId: LOCAL_PLAYER_ID, disguiseId });
    if (state.players[LOCAL_PLAYER_ID]?.wardrobe.equipped !== disguiseId) return;
    if (outcome.markWanted) applyAction({ type: 'MARK_OUTFIT_WANTED', playerId: LOCAL_PLAYER_ID });
    if (outcome.alertGuards) alertGuards(eye);
    if (witnessId) bystanders?.turnToward(witnessId, eye);
    const name = `${DISGUISES[disguiseId].icon} ${DISGUISES[disguiseId].name}`;
    if (outcome.seenBy === 'security') {
      sound.playLose();
      hud.showToast('Security saw you change! This look is burned.', 4500);
    } else if (outcome.seenBy === 'customer') {
      sound.playLose();
      hud.showToast('Someone saw you change! Security has your new look.', 4500);
    } else if (isOutfitWanted()) {
      sound.playUiClick();
      hud.showToast(`Changed into ${name}. Security still remembers this one.`, 4000);
    } else {
      sound.playUiClick();
      hud.showToast(`Changed into ${name}. Fresh look: Security won't recognise you.`, 4000);
    }
  };

  const openWardrobe = (): void => {
    if (!world || state.phase !== 'shift') return;
    const pos = world.getPlayerPlace();
    const player = state.players[LOCAL_PLAYER_ID];
    if (!world.getPlayerRestroom(pos) || !player) return;
    const stall = world.getPlayerStallState(pos);
    const eye = world.getCamera().position.clone();
    const witnessed = securitySees(eye) || findBystanderWitness(eye) !== null;
    sound.playUiClick();
    openStealth<DisguiseId | null>(
      'wardrobe',
      null,
      (finish) => ({
        mount: (container) => wardrobeModal.mount(
          container,
          {
            wardrobe: player.wardrobe,
            wearable: wearableDisguises(player),
            inStall: stall.insideStall,
            doorOpen: !stall.insideStall || !stall.doorClosed,
            witnessed,
            hunted: carriesDeed(state),
          },
          finish,
        ),
        handleEscape: () => wardrobeModal.handleEscape(),
        unmount: () => wardrobeModal.unmount(),
      }),
      (disguiseId, forced) => {
        if (disguiseId && !forced) settleWardrobe(disguiseId);
      },
    );
  };

  /**
   * Inventory (I): items, worn outfit and disguise collection. Equipping is
   * only offered in a restroom and settles through `settleWardrobe`, so the
   * witness rules match the Change Disguise wardrobe exactly.
   */
  const openInventory = (): void => {
    if ((mode !== 'walking' && mode !== 'hiding') || !world) return;
    const view = buildInventoryView(state, LOCAL_PLAYER_ID, {
      insideRestroom: world.getPlayerRestroom(world.getPlayerPlace()) !== null,
      pursued: state.phase === 'shift' && (guards?.isPursuing() ?? false),
    });
    sound.playUiClick();
    openStealth<InventoryChoice | null>(
      'inventory',
      null,
      (finish) => ({
        mount: (container) => inventoryModal.mount(container, view, keyLabel(keyBindings.inventory), finish),
        handleEscape: () => inventoryModal.handleEscape(),
        unmount: () => inventoryModal.unmount(),
      }),
      (choice, forced) => {
        if (!choice || forced) return;
        if (choice.kind === 'equip') settleWardrobe(choice.id);
        else scavengeActions.emptyWallet(choice.walletId);
      },
    );
  };

  /** Your locker: each move refreshes the open window. */
  const openLocker = (): void => {
    if (mode !== 'walking' || state.phase !== 'shift') return;
    sound.playUiClick();
    openStealth<null>(
      'locker',
      null,
      (finish) => ({
        mount: (container) => lockerModal.mount(
          container,
          buildLockerView(state, LOCAL_PLAYER_ID),
          (direction, item) => {
            const type = direction === 'store' ? 'LOCKER_STORE' : 'LOCKER_TAKE';
            const before = state;
            if (applyAction({ type, playerId: LOCAL_PLAYER_ID, item }) !== before) sound.playUiClick();
            return buildLockerView(state, LOCAL_PLAYER_ID);
          },
          () => finish(null),
        ),
        handleEscape: () => lockerModal.handleEscape(),
        unmount: () => lockerModal.unmount(),
      }),
      () => {},
    );
  };

  const jobActions = new JobActions({
    getState: () => state,
    applyAction,
    toast: (message, durationMs) => hud.showToast(message, durationMs),
    sound,
    rng: Math.random,
    playerPosition: () => world ? world.getPlayerPlace() : { x: Infinity, z: Infinity },
    openWiring: (build, resolve) => openStealth<boolean>('wiring', false, build, resolve),
    pickGlass: (set, index) => world?.pickGlass(set, index) ?? false,
  });

  const scavengeActions = new ScavengeActions({
    getState: () => state,
    applyAction,
    toast: (message, durationMs) => hud.showToast(message, durationMs),
    sound,
    securitySees: () => !!world && securitySees(world.getCamera().position),
    alertGuards: () => {
      if (world) alertGuards(world.getCamera().position);
    },
  });

  /** Dez's window (world-live: a guard can walk in on a deal). Each deal settles as it is struck. */
  const openFence = (): void => {
    if (mode !== 'walking' || state.phase !== 'shift' || escort) return;
    sound.playUiClick();
    openStealth<null>(
      'fence',
      null,
      (finish) => new FenceOverlay({
        getState: () => state,
        applyAction,
        guardSees: () => !!world && securitySees(world.getCamera().position),
        toast: (message, durationMs) => hud.showToast(message, durationMs),
        sound,
      }, () => finish(null)),
      () => {},
    );
  };

  /** V4 E5, F1–F2: who sees the player steal or cut wires behind the staff doors, and what comes of it. */
  const theftWitness = {
    witnessed: (): boolean => {
      const eye = world?.getCamera().position.clone();
      return !!eye && (securitySees(eye) || findBystanderWitness(eye) !== null);
    },
    alertGuards: (): void => {
      if (world) alertGuards(world.getCamera().position.clone());
    },
  };

  const staffWingActions = new StaffWingActions({
    getState: () => state,
    dispatch: applyAction,
    toast: (message, durationMs) => hud.showToast(message, durationMs),
    sound,
    ...theftWitness,
  });

  const sabotageActions = new SabotageActions({
    getState: () => state,
    dispatch: applyAction,
    toast: (message, durationMs) => hud.showToast(formatPrompt(message, keyBindings), durationMs),
    sound,
    witnessed: theftWitness.witnessed,
    onSeen: () => {
      theftWitness.alertGuards();
      sound.playLose(0.15);
    },
  });

  const safeDial = new SafeDial(minigameContainer, sound, () => keyBindings);

  /** V4 E5: the manager's safe (world-live: a guard can walk in on it). */
  const openSafe = (): void => {
    if (mode !== 'walking' || state.phase !== 'shift' || escort || state.security.safeCracked) return;
    sound.playUiClick();
    openStealth<SafeDialEnd>(
      'safe',
      'cancel',
      (finish) => ({
        mount: () => safeDial.open(Math.random, finish),
        update: (dt) => safeDial.update(dt),
        handleEscape: () => safeDial.handleEscape(),
        unmount: () => safeDial.close(),
      }),
      (result, forced) => {
        if (forced) return;
        // The key may still be down from the last press: it must not start a hold.
        pickpocketHold.cancel();
        clearPanelInput();
        settleSafe(result, {
          getState: () => state,
          applyAction,
          toast: (message, durationMs) => hud.showToast(message, durationMs),
          sound,
          ...theftWitness,
        });
      },
    );
  };

  /** V5D D5: the deed's safe in the vault, dial after dial (world-live, as the manager's safe is). */
  const openVaultDials = (): void => {
    if (mode !== 'walking' || escort) return;
    const refusal = vaultDialsRefusal(state, LOCAL_PLAYER_ID);
    if (refusal !== null) {
      sound.playWrong();
      hud.showToast(refusal, 2500);
      return;
    }
    sound.playUiClick();
    const heistDeps = {
      getState: () => state,
      applyAction,
      toast: (message: string, durationMs?: number) => hud.showToast(message, durationMs),
    };
    const series = vaultDialSeries({
      ...heistDeps,
      makeNoise: () => { guards?.hearNoise(VAULT_SEARCH_POINT, VAULT_NOISE_RANGE_M); },
    });
    openStealth<SafeDialEnd>(
      'safe',
      'cancel',
      (finish) => ({
        mount: () => safeDial.open(Math.random, finish, series),
        update: (dt) => safeDial.update(dt),
        handleEscape: () => safeDial.handleEscape(),
        unmount: () => safeDial.close(),
      }),
      (result, forced) => {
        if (forced) return;
        // The key may still be down from the last press: it must not start a hold.
        pickpocketHold.cancel();
        clearPanelInput();
        settleVaultDials(result, { ...heistDeps, sound, alertGuards: tellGuardsOfDeed });
      },
    );
  };

  const vaultKeypad = new VaultKeypad(minigameContainer, sound);

  /** V5D: the vault's keypad (world-live, as the manager's safe is). */
  const openVaultKeypad = (): void => {
    if (mode !== 'walking' || escort || !world) return;
    const refusal = vaultKeypadRefusal(state, LOCAL_PLAYER_ID);
    if (refusal !== null) {
      sound.playWrong();
      hud.showToast(refusal, 2500);
      return;
    }
    const arcade = world;
    sound.playUiClick();
    openStealth<VaultKeypadEnd>(
      'vault_keypad',
      'cancel',
      (finish) => ({
        mount: () => vaultKeypad.open((digits) => isVaultCode(state, digits), finish),
        handleEscape: () => vaultKeypad.handleEscape(),
        unmount: () => vaultKeypad.close(),
      }),
      (result, forced) => {
        if (forced) return;
        settleVaultKeypad(result, { world: arcade, toast: (message, durationMs) => hud.showToast(message, durationMs) });
      },
    );
  };

  /** Job Board: shows the jobs on the current board. */
  const openJobBoard = (): void => {
    if (mode !== 'walking' || (state.phase !== 'pre_shift' && state.phase !== 'shift')) return;
    const view = buildJobBoardView(state);
    sound.playUiClick();
    openStealth<null>(
      'job_board',
      null,
      (finish) => ({
        mount: (container) => jobBoardModal.mount(container, view, () => finish(null)),
        handleEscape: () => jobBoardModal.handleEscape(),
        unmount: () => jobBoardModal.unmount(),
      }),
      () => {},
    );
  };

  /** The Break Room's guidebook: time stands still while it is read. */
  const openGuidebook = (): void => {
    if (mode !== 'walking' || escort || (state.phase !== 'pre_shift' && state.phase !== 'shift')) return;
    const pages = buildGuidebook(state, LOCAL_PLAYER_ID, keyBindings);
    sound.playUiClick();
    openStealth<null>(
      'guidebook',
      null,
      (finish) => ({
        mount: (container) =>
          guidebookModal.mount(container, pages, keyLabel(keyBindings.interact), () => finish(null)),
        handleEscape: () => guidebookModal.handleEscape(),
        unmount: () => guidebookModal.unmount(),
      }),
      () => {},
    );
  };

  /** Replaces a finished job board once it has been up a moment; an escort or a shakedown puts it off. */
  const stepJobBoard = (dt: number): void => {
    if (!boardRefreshDue(jobBoardClock, dt, state, LOCAL_PLAYER_ID, escort !== null)) return;
    const before = state;
    // A repair puzzle needs no entry: its job is still open, so the board is not finished.
    const busyTargets = busyJobTargets({
      customerCabinets: npcManager?.getClaimedMachines() ?? new Set(),
      playedCabinet: activeCabinetSlotId,
      openPanel: openPanelId,
      heldPanel: armedAction?.hitId ?? null,
      escortCabinet: escortSlotId(),
      playedClaw: activeClawId,
      playerStall: world ? playerStallDoor(world.getPlayerStallState(world.getPlayerPlace())) : null,
    });
    applyAction({ type: 'JOBS_REFRESH', playerId: LOCAL_PLAYER_ID, busyTargets });
    if (state !== before) hud.showToast(NEW_JOBS_TOAST, 4000);
  };

  /** A customer is playing this cabinet: no panel, and an armed action disarms. */
  const isBusyCabinet = (hitId: string): boolean => npcManager?.getOccupiedMachines().has(hitId) ?? false;

  /** A customer is playing this cabinet: say so and refuse (true). */
  const refuseBusyCabinet = (hitId: string): boolean => {
    if (!isBusyCabinet(hitId)) return false;
    const target = panelTargetFor(hitId);
    const machineId = target?.kind === 'cabinet' ? state.machineSlotAssignment[target.slot] : null;
    sound.playLose();
    hud.showToast(`${machineId ? MACHINES[machineId].name : 'Cabinet'} — Machine in Use!`, 2500);
    return true;
  };

  /** The current menu entry for an armed action; undefined means disarm. */
  const livePanelEntry = (hitId: string, target: PanelTarget, kind: PanelActionKind, onTarget: boolean) =>
    liveArmedEntry(panelEntries(state, LOCAL_PLAYER_ID, target), kind, {
      onTarget,
      busy: isBusyCabinet(hitId),
      escorted: escort !== null,
      inShift: state.phase === 'shift',
    });

  /** The cabinet panel (world-live: guards and customers keep moving). A pick arms its hold. */
  const openCabinetPanel = (hitId: string): void => {
    const target = panelTargetFor(hitId);
    if (!target || mode !== 'walking' || state.phase !== 'shift' || escort) return;
    const machineId = target.kind === 'cabinet' ? state.machineSlotAssignment[target.slot] : null;
    if (refuseBusyCabinet(hitId)) return;
    const staff = state.players[LOCAL_PLAYER_ID]?.staff;
    if (!staff) return;
    // No panel tool (Cabinet Key, Toolkit or Skimmer) and no Override Card: the panel stays shut (and nothing plays).
    if (panelHoldOutcome(staff) === 'no-access') {
      sound.playLose();
      hud.showToast(PANEL_NO_ACCESS_TOAST, 3500);
      return;
    }
    const entries = panelEntries(state, LOCAL_PLAYER_ID, target);
    if (entries.length === 0) {
      sound.playLose();
      hud.showToast(target.kind === 'claw' ? "JAMMED — someone's been assigned to fix it." : 'OUT OF ORDER', 2500);
      return;
    }
    const title = target.kind === 'claw'
      ? `Prize Claw ${target.claw + 1}`
      : `${machineId ? MACHINES[machineId].name : 'Cabinet'} (cabinet ${target.slot + 1})`;
    clearPanelInput();
    sound.playUiClick();
    openPanelId = hitId;
    openStealth<PanelActionKind | null>(
      'cabinet_panel',
      null,
      (finish) => ({
        mount: (container) => panelMenu.mount(container, title, entries, finish),
        handleEscape: () => panelMenu.handleEscape(),
        unmount: () => panelMenu.unmount(),
      }),
      (kind, forced) => {
        openPanelId = null;
        const entry = kind && !forced ? livePanelEntry(hitId, target, kind, true) : undefined;
        // The puzzle is the repair action itself, so it gets no armed hold.
        if (entry?.kind === 'repair' && target.kind === 'cabinet') {
          jobActions.openRepair(target.slot);
        } else if (entry?.enabled) {
          armedAction = { kind: entry.kind, hitId, target, hold: new HoldToAct(entry.holdSeconds), key: 'interact' };
        }
      },
    );
  };

  /** Arms a hold on `key` for this panel entry; a disabled one toasts its reason. */
  const armKeyHold = (hitId: string, target: PanelTarget, kind: PanelActionKind, key: HoldKey): void => {
    if (refuseBusyCabinet(hitId)) return;
    const entry = panelEntries(state, LOCAL_PLAYER_ID, target).find((e) => e.kind === kind);
    if (!entry) return;
    if (!entry.enabled) {
      sound.playLose();
      if (entry.reason) hud.showToast(entry.reason, 2500);
      return;
    }
    panelPress.cancel();
    armedAction = { kind, hitId, target, hold: new HoldToAct(entry.holdSeconds), key };
  };

  /** `F`: the legitimate job on what is aimed at; nothing where there is no job. */
  const startWork = (hitId: InteractableId): void => {
    const target = workTargetFor(state, hitId);
    if (!target) return;
    // Repair happens here; mop, jukebox, plunge and the power panel fill in the tick while F stays down.
    if (!jobActions.work(target) || target.kind !== 'unjam') return;
    armKeyHold(hitId, { kind: 'claw', claw: target.claw }, 'unjam', 'work');
  };

  /** A reporter's distance to its nearest guard, for stepReports. */
  const reporterGuardDistance = (npcId: string): number | null => {
    const npc = bystanders?.getAgent(npcId);
    return npc ? nearestGuardDistance(npc, guards?.getAgents() ?? []) : null;
  };

  /**
   * Spec 4.4: witness `npcId` walks to the nearest guard to report the outfit
   * worn now; it lands in stepPendingReports. False (nothing queued) when the
   * NPC cannot set off.
   */
  const startReporter = (npcId: string, eye: Vector3): boolean => {
    const outfit = state.players[LOCAL_PLAYER_ID]?.wardrobe.equipped;
    const npc = bystanders?.getAgent(npcId);
    if (!outfit || !npc || !bystanders) return false;
    const destination = reporterDestination(npc, guards?.getAgents() ?? []) ?? placeOf(npc);
    if (!bystanders.startReport(npcId, destination)) return false;
    pendingReports = queueReport(pendingReports, npcId, outfit, placeOfEye(eye));
    return true;
  };

  /** Ages reports in flight; a landed one flags its outfit and sends the guards to the scene. */
  const stepPendingReports = (dt: number): void => {
    const { pending, landed } = stepReports(pendingReports, dt, reporterGuardDistance);
    pendingReports = pending;
    for (const report of landed) {
      applyAction({ type: 'MARK_OUTFIT_WANTED', playerId: LOCAL_PLAYER_ID, outfit: report.outfit });
      guards?.alert(report.at);
      bystanders?.endReport(report.npcId);
    }
    if (bystanders) rerouteReporters(pending, bystanders, guards?.getAgents() ?? []);
  };

  /** Shift end, run restart or a catch: reports in flight never land. */
  const cancelReporter = (npcId: string): void => bystanders?.cancelReport(npcId);

  /** A finished tamper hold: the one-rule witness check runs only if the sim took the action. */
  const settleTamper = (tamper: TamperAction, slot: number): void => {
    if (!world) return;
    const eye = world.getCamera().position.clone();
    const legitimate = isLegitimateAction(state.jobs, tamper, slot);
    const before = state;
    applyAction({ type: 'CABINET_TAMPER', playerId: LOCAL_PLAYER_ID, slotIndex: slot, tamper });
    const success = tamperSuccessToast(tamper, before, state, slot);
    if (!success) {
      sound.playLose();
      return;
    }
    const witnessId = findBystanderWitness(eye);
    const guardSees = securitySees(eye);
    // A customer or worker alone walks off to report. A guard's line of sight is
    // immediate, as is a witness that cannot set off (the instant rule).
    const reported = witnessId !== null && tamperReported(legitimate, guardSees, true) &&
      startReporter(witnessId, eye);
    const outcome = tamperOutcome(legitimate, guardSees || (witnessId !== null && !reported));
    if (outcome.markWanted) applyAction({ type: 'MARK_OUTFIT_WANTED', playerId: LOCAL_PLAYER_ID });
    if (outcome.alertGuards) alertGuards(eye);
    if (outcome.markWanted && witnessId) bystanders?.turnToward(witnessId, eye);
    const warning = outcome.toast ?? (reported ? REPORT_WITNESS_TOAST : null);
    if (warning) {
      sound.playLose();
      hud.showToast(`${success} ${warning}`, 4500);
    } else {
      if (tamper === 'pull') sound.playTicketPayout();
      else sound.playCoinInsert();
      hud.showToast(success, 3500);
    }
  };

  const completeArmedAction = (): void => {
    const armed = armedAction;
    armedAction = null;
    if (!armed) return;
    if (armed.kind === 'repair' || armed.kind === 'unjam') {
      jobActions.complete(armed.kind, armed.target);
    } else if (armed.target.kind === 'cabinet') {
      settleTamper(armed.kind, armed.target.slot);
    }
  };

  /**
   * Dispatches the shakedown resolve (while the shift runs), has the guard who caught the
   * player follow them from here on (`shakedownLeavesFollower`), and, unless `toast` is false,
   * reports the cut. `lead` prefixes the guard's line. Call it before `guards.endEscort()`.
   */
  const settleShakedown = (
    guardId: string,
    slotIndex: number,
    baseTickets: number,
    forfeited: boolean,
    toast: boolean,
    lead = '',
  ): void => {
    if (state.phase !== 'shift') return;
    const cashBefore = state.players[LOCAL_PLAYER_ID]?.cashCents ?? 0;
    // Before the resolve, which ends it.
    const alarm = alarmActive();
    const maxRun = MACHINE_SCORE_PROFILES[state.machineSlotAssignment[slotIndex]]?.maxRun;
    const passed = isShakedownPass(state.cabinetRecords, slotIndex, baseTickets, forfeited, maxRun);
    applyAction({
      type: 'SECURITY_SHAKEDOWN_RESOLVE',
      playerId: LOCAL_PLAYER_ID,
      slotIndex,
      baseTickets,
      forfeited,
    });
    const followed = shakedownLeavesFollower(state, LOCAL_PLAYER_ID, forfeitingEscort) && (guards?.followPlayer(guardId) ?? false);
    if (!toast) return;
    const cashAfter = state.players[LOCAL_PLAYER_ID]?.cashCents ?? 0;
    const cut = `(−$${((cashBefore - cashAfter) / 100).toFixed(2)})`;
    if (passed) sound.playWin();
    else sound.playLose();
    hud.showToast(shakedownSettledToast(`${lead}${shakedownResultLine(passed, alarm)} ${cut}`, followed), 5000);
  };

  /**
   * Ends the escort exactly once: settles the shakedown, then returns every
   * guard to his duty and frees a held player. A forced end (timer, shift end, restart) is silent;
   * `lead` explains a flight or timeout.
   */
  const resolveEscort = (result: MinigameResult, forced: boolean, lead?: string): void => {
    if (!escort) return;
    const { guardId, phase } = escort;
    const slotIndex = escort.phase === 'held' ? -1 : escort.slotIndex;
    escort = null;
    world?.setMovementHeld(false);
    settleShakedown(
      guardId,
      slotIndex,
      result.baseTickets,
      forced || !result.completedNaturally,
      !forced || lead !== undefined,
      lead,
    );
    guards?.endEscort();
    guards?.clearPursuit();
    // No game was played for it: a catch or an alarm must not follow on its heels.
    if (phase !== 'playing') guards?.holdCatches();
  };

  /** The bell or a restart is ending the escort (`forfeitEscort` is running), so nobody is left to follow. */
  let forfeitingEscort = false;
  /** Lead for a forced end of a playing escort, set only inside forfeitEscort. */
  let escortForfeitLead: string | undefined;

  /**
   * Ends a held, walking or playing escort as a fail: timer expiry (toasted with
   * `lead`, spec 3.7), shift end and restart (silent).
   */
  const forfeitEscort = (lead?: string): void => {
    if (!escort) return;
    escortForfeitLead = lead;
    forfeitingEscort = true;
    try {
      // A playing escort settles through its overlay, exactly once.
      if (escort.phase === 'playing' && stealth?.mode === 'shakedown') stealth.forfeit();
      resolveEscort({ baseTickets: 0, completedNaturally: false }, true, lead);
    } finally {
      escortForfeitLead = undefined;
      forfeitingEscort = false;
    }
  };

  /** How far the escort is from the player, and whether he could walk straight to them. */
  const escortGap = (player: XZ): { meters: number; clear: boolean } => {
    const guard = guards?.getEscortGuard();
    if (!guard || !world) return { meters: Infinity, clear: false };
    return {
      meters: distanceOnFloor(guard, player),
      clear: world.getInteractableManager().canWalk(guard, player),
    };
  };

  /** `guardLift`: a bust lifting from this guard started it, and the toast says so first. */
  const startShakedown = (guardId: string, guardLift = false): void => {
    if (mode === 'sitting' || mode === 'hiding') setMode('walking');
    // A catch closes an open cabinet panel, Dez's window, a safe's dial or the vault's keypad first, settling nothing.
    if (GUARD_LIVE_MODES.has(mode) && stealth?.mode === mode) {
      forfeitStealth();
      setMode('walking');
      world?.requestPointerLock();
    }
    const player = state.players[LOCAL_PLAYER_ID];
    if (!player || state.phase !== 'shift' || mode !== 'walking' || escort || !world || !guards) {
      guards?.clearPursuit();
      return;
    }
    const cashBefore = player.cashCents;
    const ticketsBefore = state.tickets;
    const toolsBefore = player.staff.heldTool ? [player.staff.heldTool] : [];
    const walletsBefore = player.pockets.wallets.length;
    const counterfeitsBefore = player.pockets.counterfeits;
    // The shakedown takes the keycards and any contraband tool, and a penalty comes with them. One
    // for the vault, caught where he stands now, brings none for the keycards while the heist is open.
    const inVault = isInVault(world.getPlayerPlace());
    const contraband = { keys: player.pockets.securityKeys.length, penalty: catchBringsPenalty(state, player, inVault) };
    const heistLine = heistCatchLine(state, inVault);
    applyAction({ type: 'SECURITY_SHAKEDOWN_BEGIN', playerId: LOCAL_PLAYER_ID, inVault });
    const caught = state.players[LOCAL_PLAYER_ID];
    if (!caught?.crime.shakedownActive) {
      guards.clearPursuit();
      return;
    }
    // A catch drops any armed panel action and any report in flight, whether or not an escort follows.
    clearPanelInput();
    pendingReports = dropReports(pendingReports, cancelReporter);
    const returnedCash = cashBefore - caught.cashCents;
    const returnedTickets = ticketsBefore - state.tickets;
    sound.playLose();
    const confiscated = shakedownToast(
      guardLift,
      confiscationToast(returnedCash, returnedTickets, toolsBefore, walletsBefore, contraband, counterfeitsBefore),
    );
    const phase = escortStartPhase(isPowerOut(state));
    const said = [confiscated, heistLine, phase === 'held' ? HELD_IN_THE_DARK_TOAST : null].filter((line) => line !== null);
    if (said.length > 0) hud.showToast(said.join(' '), heistLine ? 7000 : 5000);
    if (phase === 'held') {
      guards.beginEscort(guardId, { hold: true });
      world.setMovementHeld(true);
      escort = { guardId, phase };
      return;
    }
    beginEscortWalk(guardId);
  };

  /** Picks the cabinet for a caught player, who walks there with the guard. In an outage none works, so it waits for the power. */
  const beginEscortWalk = (guardId: string): void => {
    if (!world || !guards) return;
    const playerPos = world.getPlayerPlace();
    const anchors = world.getCabinetAnchors();
    const slotId = escortCabinetFor(
      (from, to) => guards!.pathDistance(from, to),
      playerPos,
      guards.escortStart(guardId),
      anchors.map(({ slotId, position }) => ({ slotId, position: placeOfFeet(position) })),
      selectCabinetStatus(state).blockedSlots,
    );
    const anchor = anchors.find((a) => a.slotId === slotId);
    if (!slotId || !anchor) {
      // Nowhere to play: an immediate fail, never a stuck escort.
      settleShakedown(guardId, -1, 0, true, true);
      guards.endEscort();
      guards.clearPursuit();
      guards.holdCatches();
      return;
    }
    npcManager?.shooFromCabinet(slotId);
    guards.beginEscort(guardId);
    const guardGap = escortGap(playerPos);
    escort = {
      guardId,
      slotId,
      slotIndex: slotNumber(slotId),
      machineId: anchor.machineId,
      target: { x: anchor.position.x, z: anchor.position.z },
      walk: startEscortWalk(guardGap.meters, guardGap.clear),
      phase: 'walking',
    };
  };

  /** The power is back: a player held in the dark is led off to a cabinet. */
  const releaseHeldEscort = (): void => {
    if (escort?.phase !== 'held') return;
    const { guardId } = escort;
    escort = null;
    world?.setMovementHeld(false);
    beginEscortWalk(guardId);
  };

  /** E on the escort cabinet: a free run on the record, settled by resolveEscort. */
  const startEscortGame = (): void => {
    if (!escort || escort.phase !== 'walking' || state.phase !== 'shift') return;
    const { slotId, slotIndex, machineId } = escort;
    escort.phase = 'playing';
    sound.playUiClick();
    openStealth<MinigameResult>(
      'shakedown',
      { baseTickets: 0, completedNaturally: false },
      (finish) => {
        const game = createMinigame(machineId, sound, finish);
        // The target banner stays up for the whole shakedown game.
        const banner = document.createElement('div');
        banner.className = 'shakedown-banner';
        banner.setAttribute('role', 'status');
        banner.textContent = shakedownBannerText(
          MACHINES[machineId].name,
          state.cabinetRecords[slotIndex],
          MACHINE_SCORE_PROFILES[machineId].maxRun,
          alarmActive(),
        );
        return {
          mount: (container) => {
            game.mount(container);
            container.append(banner);
            world?.setLiveCabinetScreen(slotId, game.getDisplayCanvas());
          },
          update: (dt) => game.update(dt),
          handleEscape: () => game.handleEscape(),
          unmount: () => {
            world?.setLiveCabinetScreen(slotId, null);
            banner.remove();
            game.unmount();
          },
        };
      },
      (result, forced) => resolveEscort(result, forced, forced ? escortForfeitLead : undefined),
    );
  };

  const shoutOnPursuit = (): void => {
    const now = performance.now();
    if (now - lastGuardShoutAt < 4000) return;
    lastGuardShoutAt = now;
    sound.playLose();
    hud.showToast('Security: "HEY! STOP RIGHT THERE!"', 3000);
  };

  /** The shift is over: everything of it stops and closes, the siren and the pursuit included. */
  const closeShift = (): void => {
    hiding.forceOut();
    seating.standUp();
    crossings.reset();
    world?.showTrolley(trolley.crate, false);
    // "The shift ends soon" has no place over the report.
    hud.clearWindowNotices();
    jobBoardClock.reset();
    sound.stopAlarm();
    forfeitStealth();
    forfeitEscort();
    outage?.reset();
    pickpocketHold.cancel();
    clearPanelInput();
    pendingReports = dropReports(pendingReports, cancelReporter);
    clockOutWarnedAt = null;
    pickpocketTarget = null;
    guards?.clearPursuit();
    guards?.releaseCatches();
    resetCrowd();
    unmountActiveMinigame();
    teardownLounge();
    rouletteTable3d?.cancelSpinAnimation();
    world?.getDiceTable().reset();
    blackjackView.unmount();
    rouletteView.unmount();
    baccaratView.unmount();
    diceView.unmount();
    unmountActiveSlots();
    standUpFromTable();
    blackjackTable3d?.syncState(
      state,
      activeBlackjackSeatIndex,
      LOCAL_PLAYER_ID,
    );
    rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
    world?.getDiceTable().syncBets(state, LOCAL_PLAYER_ID);
    const playerAfter = state.players[LOCAL_PLAYER_ID];
    if (playerAfter) {
      world?.getBaccaratTable().syncHand(playerAfter.baccarat);
    }

    if (upgradeShop.isOpen()) {
      upgradeShop.close();
    }
    if (barModal.isOpen()) {
      barModal.close();
    }
    if (loanSharkModal.isOpen()) {
      loanSharkModal.close();
    }
    if (pauseMenu.isOpen()) {
      pauseMenu.close();
    }

    sound.playShiftBell();
  };

  const openReport = (): void => {
    setMode('report');
    world?.exitPointerLock();
    if (state.phase === 'report' && state.lastReport) shiftReportModal.showReport(state.lastReport);
    else shiftReportModal.showFired(state, LOCAL_PLAYER_ID);
  };

  const showShiftReport = (): void => {
    if (state.phase === 'report') sound.playWin();
    else sound.playLose();
    session.refreshSave();
    openReport();
  };

  /** `before`: the state the shift ended in. */
  const handleShiftEnded = (before: GameState): void => {
    closeShift();
    showShiftReport();
    const deedBack = deedBackToast(before);
    if (deedBack) hud.showToast(deedBack, 6000, { overWindows: true });
  };

  const handleMinigameComplete = (
    machineId: MachineId,
    result: MinigameResult,
  ): void => {
    if (!activeMinigame) return;

    // Read before the unmount: Esc on the start screen cancels the entry (no charge, no play).
    const started = activeMinigame.hasStarted();
    unmountActiveMinigame();

    const playerBefore = state.players[LOCAL_PLAYER_ID];
    const refundsBefore = playerBefore?.shiftStats.refundsTriggered ?? 0;
    const ticketsBefore = state.tickets;

    applyArcadeExit(arcadeExitAction(LOCAL_PLAYER_ID, machineId, result, started));

    const earned = state.tickets - ticketsBefore;
    if (earned > 0) {
      sound.playTicketPayout();
      hud.showToast(`+${earned} Tickets! (${MACHINES[machineId].name})`);
    }

    const refundsAfter =
      state.players[LOCAL_PLAYER_ID]?.shiftStats.refundsTriggered ?? 0;
    if (refundsAfter > refundsBefore) {
      hud.showToast('Spare Change: Entry fee refunded!');
    }

    if (state.phase === 'shift') {
      setMode('walking');
      if (!suppressNextPointerLock) {
        world?.requestPointerLock();
      }
      suppressNextPointerLock = false;
    }
  };

  /** The open cabinet play ends now with the score it has; a game still on its start screen costs nothing. */
  const endArcadePlayAsTimeUp = (): void => {
    if (!activeMinigame || !activeMachineId) return;
    const machineId = activeMachineId;
    // Read before the unmount.
    const started = activeMinigame.hasStarted();
    const forced = activeMinigame.forceEnd();
    unmountActiveMinigame();
    applyArcadeExit(arcadeTimeUpAction(LOCAL_PLAYER_ID, machineId, forced, started));
  };

  /** The state has a new day, or another run's: the guards, the crowd, the cabinets and the tables follow. */
  const followNewDay = (): void => {
    resetGuards();
    resetCrowd();
    void syncDailyCabinetLayout();
    blackjackTable3d?.syncState(
      state,
      activeBlackjackSeatIndex,
      LOCAL_PLAYER_ID,
    );
    rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
    world?.getDiceTable().reset();
    world?.getDiceTable().syncBets(state, LOCAL_PLAYER_ID);
    const player = state.players[LOCAL_PLAYER_ID];
    if (player) world?.getBaccaratTable().syncHand(player.baccarat);
  };

  const showNextDay = (): void => {
    // Before the guards reset, so their start nodes never depend on a door left open.
    world?.closeStaffDoors();
    followNewDay();
    shiftReportModal.hide();
    const loan = state.players[LOCAL_PLAYER_ID]?.loan;
    const collections = loan ? collectionsToast(loan) : null;
    if (collections) hud.showToast(collections, 6000);
  };

  const showRun = (): void => {
    world?.closeAllDoors((id) => stallOccupancy.holderOf(id as StallDoorId) !== null);
    followNewDay();
  };

  /**
   * The run being played is over, whatever it was doing: nothing of it is left running, open, heard
   * or still to come. What the state holds goes with the state, and `showRun` does the rest.
   */
  const closeRun = (): void => {
    hiding.forceOut();
    seating.standUp();
    crossings.reset();
    world?.showTrolley(trolley.crate, false);
    jobBoardClock.reset();
    sound.stopAlarm();
    forfeitStealth();
    guidebookModal.startOver();
    // Before the state goes: the guard and escort always clear (the dispatch only runs mid-shift).
    forfeitEscort();
    pickpocketHold.cancel();
    clearPanelInput();
    pendingReports = dropReports(pendingReports, cancelReporter);
    clockOutWarnedAt = null;
    lastGuardShoutAt = -Infinity;
    pickpocketTarget = null;
    unmountActiveMinigame();
    teardownLounge();
    rouletteTable3d?.cancelSpinAnimation();
    world?.getDiceTable().reset();
    blackjackView.unmount();
    rouletteView.unmount();
    baccaratView.unmount();
    diceView.unmount();
    unmountActiveSlots();
    standUpFromTable();
    upgradeShop.close();
    barModal.close();
    loanSharkModal.close();
    shiftReportModal.hide();
    endingScreen.close();
    pauseMenu.close();
    hud.clearToasts();
  };

  /** With no key held yet: the one that pressed the button does nothing on the floor. */
  const putPlayerAtStart = (): void => {
    eKeyHeld = workKeyHeld = skimKeyHeld = false;
    world?.setMovementHeld(false);
    world?.resetPlayerPosition();
  };

  const sessionScreen = (): SessionScreen => {
    switch (mode) {
      case 'title': return 'home';
      case 'report': case 'pause': case 'ending': return mode;
      default: return 'play';
    }
  };

  /** New Game, loading, saving, restarting, Pause and the way Home. */
  const session = new RunSession({
    saves: runSaves,
    home: homeScreen,
    question: confirmDialog,
    getState: () => state,
    screen: sessionScreen,
    dispatch: applyAction,
    replaceState: (next) => { state = next; },
    closeRun,
    showRun,
    showNextDay,
    play: () => {
      hud.setVisible(true);
      putPlayerAtStart();
      setMode('walking');
      world?.requestPointerLock();
      showActiveEventAnnouncement();
    },
    openReport: () => {
      hud.setVisible(true);
      putPlayerAtStart();
      openReport();
    },
    openHome: () => {
      hud.setVisible(false);
      putPlayerAtStart();
      setMode('title');
      world?.exitPointerLock();
      homeScreen.open();
    },
    openPause: () => {
      shiftReportModal.setCovered(true);
      setMode('pause');
      pauseMenu.open(sensitivityMultiplier, sound.getVolume(), keyBindings);
    },
    closePause: (over) => {
      sound.playUiClick();
      pauseMenu.close();
      shiftReportModal.setCovered(false);
      if (over === 'report') setMode('report');
      else resumeFloor();
    },
    isRebinding: () => pauseMenu.isCapturingKey(),
    showSave: (view) => {
      pauseMenu.showSave(view);
      shiftReportModal.showSave(view);
    },
  });
  /** A press of one of its buttons. */
  const sessionPress = <A extends unknown[]>(act: (...args: A) => void) => (...args: A): void => {
    sound.unlock();
    sound.playUiClick();
    act(...args);
  };
  const restartRun = sessionPress(() => session.restart());
  const saveActions = {
    onSaveRun: sessionPress(() => session.save()),
    onReturnHome: sessionPress(() => session.returnHome()),
  };

  /** The run is won. The caller has closed what was open, and `onKeepPlaying` picks the next mode. `again`: it is back after a No to a new run. */
  const openEnding = (how: EndingKind, onKeepPlaying: () => void, again = false): void => showEnding(how, state, onKeepPlaying, {
    screen: endingScreen,
    enterEndingMode: () => setMode('ending'),
    releasePointer: () => world?.exitPointerLock(),
    sound: { playWin: () => { if (!again) sound.playWin(); }, playUiClick: () => sound.playUiClick() },
    onNewRun: sessionPress(() => session.restart(() => openEnding(how, onKeepPlaying, true))),
  });

  homeScreen.mount(app, controlsSummary(keyBindings), {
    onNewGame: sessionPress(() => session.newGame()),
    onLoadDay: sessionPress((day: number) => session.loadDay(day)),
  });

  hud.mount(app);
  hud.setVisible(false);

  upgradeShop.mount(
    app,
    (upgradeId: UpgradeId, counterfeits: number) => {
      const before = state;
      applyAction({
        type: 'BUY_UPGRADE',
        playerId: LOCAL_PLAYER_ID,
        upgradeId,
        counterfeits,
      });
      const outcome = upgradeOutcome(before, state, upgradeId);
      sound[upgradeOutcomeSound(outcome)]();
      upgradeShop.showOutcome(state, LOCAL_PLAYER_ID, upgradeId, outcome);
    },
    closeShop,
    () => sound.playUiClick(),
    () => {
      const before = state;
      applyAction({ type: 'DEED_PAY', playerId: LOCAL_PLAYER_ID });
      if (state === before) return;
      sound.playCoinInsert();
      const { owner } = state.deed;
      if (owner === null) {
        upgradeShop.showDeedPaid(state, LOCAL_PLAYER_ID);
        return;
      }
      upgradeShop.close();
      openEnding(owner, () => {
        setMode('shop');
        upgradeShop.open(state, LOCAL_PLAYER_ID);
        upgradeShop.showDeedPaid(state, LOCAL_PLAYER_ID);
      });
    },
  );

  barModal.mount(
    app,
    (drinkId: DrinkId) => {
      const playerBefore = state.players[LOCAL_PLAYER_ID];
      const cashBefore = playerBefore?.cashCents ?? 0;
      const boughtBefore =
        playerBefore?.barBuffs.boughtDrinksThisShift.includes(drinkId) ?? false;
      applyAction({
        type: 'BAR_BUY_DRINK',
        playerId: LOCAL_PLAYER_ID,
        drinkId,
      });
      const playerAfter = state.players[LOCAL_PLAYER_ID];
      const cashAfter = playerAfter?.cashCents ?? 0;
      const boughtAfter =
        playerAfter?.barBuffs.boughtDrinksThisShift.includes(drinkId) ?? false;
      const purchased =
        (drinkId === 'tap_water' && state.phase === 'shift') ||
        cashAfter < cashBefore ||
        (!boughtBefore && boughtAfter);
      if (purchased) {
        if (drinkId === 'tap_water') {
          sound.playUiClick();
        } else {
          sound.playCoinInsert();
        }
        hud.showToast(DRINKS[drinkId].toast, 4500);
        barModal.update(state, LOCAL_PLAYER_ID);
      } else {
        sound.playLose();
      }
    },
    () => closeBar(true),
  );

  loanSharkModal.mount(
    app,
    (principalCents: number) => {
      const debtBefore = state.players[LOCAL_PLAYER_ID]?.loan.debtCents ?? 0;
      applyAction({
        type: 'LOAN_BORROW',
        playerId: LOCAL_PLAYER_ID,
        principalCents,
      });
      const debtAfter = state.players[LOCAL_PLAYER_ID]?.loan.debtCents ?? 0;
      if (debtAfter > debtBefore) {
        sound.playCoinInsert();
        hud.showToast(
          `Frank: "Here's $${(principalCents / 100).toFixed(2)}. Owe me $${(debtAfter / 100).toFixed(2)} next shift."`,
          5000,
        );
        loanSharkModal.update(state, LOCAL_PLAYER_ID);
      } else {
        sound.playLose();
      }
    },
    (amountCents: number) => {
      const debtBefore = state.players[LOCAL_PLAYER_ID]?.loan.debtCents ?? 0;
      applyAction({
        type: 'LOAN_REPAY',
        playerId: LOCAL_PLAYER_ID,
        amountCents,
      });
      const debtAfter = state.players[LOCAL_PLAYER_ID]?.loan.debtCents ?? 0;
      if (debtAfter < debtBefore) {
        if (debtAfter === 0) {
          sound.playWin();
          hud.showToast(
            'Frank: "Pleasure doing business. Debt cleared."',
            4500,
          );
        } else {
          sound.playCoinInsert();
          hud.showToast(
            `Paid Frank $${((debtBefore - debtAfter) / 100).toFixed(2)}.`,
            4000,
          );
        }
        loanSharkModal.update(state, LOCAL_PLAYER_ID);
      } else {
        sound.playLose();
      }
    },
    () => closeLoanShark(true),
  );

  shiftReportModal.mount(app, sessionPress(() => session.continueDay()), restartRun, saveActions);

  pauseMenu.mount(app, {
    ...saveActions,
    onResume: () => session.resume(),
    onRestart: restartRun,
    onSensitivityChange: (value: number) => {
      sensitivityMultiplier = value;
      world?.setMouseSensitivity(BASE_MOUSE_SENSITIVITY * sensitivityMultiplier);
    },
    onVolumeChange: (value: number) => {
      sound.setVolume(value);
    },
    onRebind: (action, code) => applyKeyBindings(rebind(keyBindings, action, code)),
    onResetKeybinds: () => applyKeyBindings(DEFAULT_KEY_BINDINGS),
  });

  world = await ArcadeWorld.create(worldContainer);
  world.showTrolley(trolley.crate, false);
  world.setKeyBindings(keyBindings);
  world.setMouseSensitivity(BASE_MOUSE_SENSITIVITY * sensitivityMultiplier);
  world.setInputEnabled(false);

  seatedTable = new SeatedTableController();
  const blackjackTables = [
    new BlackjackTable3D(world.getBlackjackTableObject()),
    new BlackjackTable3D(world.getBlackjackTableObject(1)),
  ];
  blackjackTable3d = blackjackTables[0];
  const fixtures = world.casinoFixtures;
  const lounge = createLounge(fixtures, minigameContainer, () => state, applyAction, () => closeLounge(), sound);

  function teardownLounge() {
    setPlayerSeat(null);
    if (!lounge.isOpen()) return;
    lounge.unmount();
    world?.setCameraOverride(false);
  }

  function closeLounge(requestLock = true) {
    teardownLounge();
    standUpFromTable();
    setMode('walking');
    if (requestLock) world?.requestPointerLock();
  }
  rouletteTable3d = new RouletteTable3D(world.getRouletteTableObject());
  rouletteTable3d.registerDirectInteractables(world.getInteractableManager());
  world.getDiceTable().registerDirectInteractables(world.getInteractableManager());
  // Customers get every restroom node; guards get the common areas, never stall interiors.
  npcManager = await NpcManager.create(
    world.getFloorGroup(0),
    world.assetRegistry,
    world.getCustomerNavigationGraph(),
    world.getCabinetAnchors(),
    world.getLoanSharkObject(),
  );
  // Spec 4.8: the bar stools and every couch seat share the casino seat machinery.
  npcCasino = {
    occupancy: seatOccupancy,
    spots: [...world.getCasinoSeatSpots(), ...world.getBarSeatSpots(), ...world.getCasinoCouchSeatSpots()],
  };
  await syncDailyCabinetLayout();
  guards = await SecurityGuardManager.create(
    world.getFloorGroup(0),
    world.assetRegistry,
    world.getGuardNavigationGraph(),
    world.getInteractableManager(),
    startShakedown,
    shoutOnPursuit,
    {
      canOpen: isGuardOpenableDoor,
      isOpen: (id) => world?.isDoorOpen(id) ?? false,
      open: (id) => { world?.openDoorForGuard(id); },
      inDoorway: (point) => world?.isInDoorway(point) ?? false,
      inShutStall: (point) => world?.isInShutStall(point) ?? false,
      keepsOut: isInLiftCar,
      playerHidden,
      crates: () => trolley.moving ? HIDE_CRATES : [...HIDE_CRATES, trolley.crate],
      knock: id => hiding.knock(id),
      openLid: (id, guard) => {
        world!.crateModel(id).openLid(id);
        hiding.lidOpened(id, guard);
      },
    },
    Math.random,
    Math.random,
  );
  outage = new OutageResponse({
    world,
    guards: () => guards,
    workers: () => workers,
    desk: SECURITY_DESK_SEAT,
    dispatch: applyAction,
    sound,
    toast: (message) => hud.showToast(message, 3500),
    powerOut: () => {
      endPlayInTheDark(mode, {
        arcadePlay: endArcadePlayAsTimeUp,
        claw: forfeitStealth,
        slots: unmountActiveSlots,
        lounge: () => {
          teardownLounge();
          standUpFromTable();
        },
        walk: () => {
          setMode('walking');
          world?.requestPointerLock();
        },
      });
    },
    // The state has the power on by now, so the cabinets work again.
    powerBack: releaseHeldEscort,
  });
  guards.setSearchAreas(followAreas());
  resetGuards();
  workers = await WorkerManager.create(
    world.getFloorGroup(0),
    world.assetRegistry,
    world.getWorkerNavigationGraph(),
    world.getInteractableManager(),
    {
      canOpen: (id) => mayOpen('worker', doorSpec(id)?.access ?? 'stall'),
      isOpen: (id) => world?.isDoorOpen(id) ?? false,
      open: (id) => { world?.openDoorForWorker(id); },
      inDoorway: (point) => world?.isInDoorway(point) ?? false,
    },
  );
  resetWorkers();
  bystanders = createBystanders(npcManager, workers);
  people = world.createPeople();
  window.addEventListener('pagehide', () => {
    people?.dispose();
    people = null;
    workers?.dispose();
    workers = null;
    guards?.dispose();
    guards = null;
  });

  const triggerRouletteSpin = (): void => {
    if (state.phase !== 'shift') return;
    if (rouletteTable3d?.isSpinning()) return;
    const pendingBets =
      state.players[LOCAL_PLAYER_ID]?.roulette.pendingBets ?? [];
    if (pendingBets.length === 0) return;

    applyAction({ type: 'ROULETTE_SPIN', playerId: LOCAL_PLAYER_ID });
    const rouletteAfter = state.players[LOCAL_PLAYER_ID]?.roulette;
    const winningNumber = rouletteAfter?.lastWinningNumber ?? 0;
    const payoutCents = rouletteAfter?.lastPayoutCents ?? 0;
    const color = getRouletteColor(winningNumber).toUpperCase();
    sound.playCoinInsert();

    if (rouletteTable3d) {
      rouletteTable3d.startSpinAnimation(winningNumber, () => {
        rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
        if (mode === 'roulette') {
          rouletteView.render(state, LOCAL_PLAYER_ID, false);
        } else {
          if (payoutCents > 0) {
            sound.playWin();
            hud.showToast(
              `ROULETTE: ${winningNumber} ${color} — YOU WIN +$${(payoutCents / 100).toFixed(2)}!`,
              5000,
            );
          } else {
            sound.playLose();
            hud.showToast(
              `ROULETTE: ${winningNumber} ${color} — No Win.`,
              4000,
            );
          }
        }
      });
      if (mode === 'roulette') {
        rouletteView.render(state, LOCAL_PLAYER_ID, true);
      } else {
        hud.showToast('Roulette wheel spinning — No more bets!', 3000);
      }
    } else if (mode === 'roulette') {
      rouletteView.render(state, LOCAL_PLAYER_ID, false);
    }
  };

  homeScreen.ready();

  // Clicking the 3D canvas while walking or sitting re-acquires Pointer Lock if needed
  worldContainer.addEventListener('click', () => {
    if (holdsPointer() && world && !world.isPointerLocked()) {
      sound.unlock();
      world.requestPointerLock();
    }
  });

  // Pointer Lock exit while walking or sitting opens Pause Menu (only when actually transitioning from locked -> unlocked)
  document.addEventListener('pointerlockchange', () => {
    const isLocked = world?.isPointerLocked() ?? false;
    if (wasPointerLocked && !isLocked && holdsPointer() && !overlayReleasedLock) {
      session.pause();
    }
    // Granted late, after the player had already gone Home.
    if (isLocked && mode === 'title') world?.exitPointerLock();
    if (!isLocked) overlayReleasedLock = false;
    wasPointerLocked = isLocked;
  });

  /** Says why no game can be played with the deed in hand; false without it. */
  const refuseForDeed = (): boolean => {
    if (!carriesDeed(state)) return false;
    sound.playWrong();
    hud.showToast(DEED_IN_HANDS_REFUSAL);
    return true;
  };

  /** Pays for and opens an arcade cabinet (a tap on a slot, or E on a legacy machine). */
  const playCabinet = (hitId: InteractableId): void => {
    if (!isMachineSlotId(hitId) && !isMachineInteractableId(hitId)) return;
    if (state.phase !== 'shift') return;

    const machineId = isMachineSlotId(hitId)
      ? world?.getSlotMachineId(hitId) ?? null
      : hitId;
    if (!machineId) return;

    const slotId: MachineSlotInteractableId | null = isMachineSlotId(hitId)
      ? hitId
      : null;

    // An out-of-order cabinet (even one that went out during the press) opens its panel on a tap.
    if (slotId !== null && isCabinetOutOfOrder(state, slotNumber(slotId))) {
      openCabinetPanel(slotId);
      return;
    }

    if (npcManager?.getOccupiedMachines().has(hitId)) {
      sound.playLose();
      hud.showToast(`${MACHINES[machineId].name} — Machine in Use!`, 2500);
      return;
    }
    if (refuseForDeed()) return;

    const player = state.players[LOCAL_PLAYER_ID];
    const free = freePlaySource(state, machineId);
    const costCents = getEffectiveMachineCostCents(state, machineId);

    if (!free && (!player || player.cashCents < costCents)) {
      sound.playLose();
      hud.showToast('Not enough cash!');
      return;
    }

    applyAction({
      type: 'PAY_MACHINE_ENTRY',
      playerId: LOCAL_PLAYER_ID,
      machineId,
      slotIndex: slotId ? slotNumber(slotId) : undefined,
    });

    if (!state.players[LOCAL_PLAYER_ID]?.activeMachine) {
      sound.playLose();
      hud.showToast('Not enough cash!');
      return;
    }

    sound.playCoinInsert();
    if (free) hud.showToast(`${FREE_PLAY_LABELS[free]}: FREE PLAY!`);

    setMode('minigame');
    world?.exitPointerLock();

    activeMachineId = machineId;
    activeCabinetSlotId = slotId;
    activeMinigame = createMinigame(machineId, sound, session.whileThisRun((res: MinigameResult) =>
      handleMinigameComplete(machineId, res),
    ));
    activeMinigame.mount(minigameContainer);
    world?.setLiveCabinetScreen(
      activeCabinetSlotId ?? machineId,
      activeMinigame.getDisplayCanvas(),
    );
  };

  // Global keyboard handler for Esc and E interactions
  window.addEventListener('keyup', (event: KeyboardEvent) => {
    if (matchesAction(keyBindings, 'work', event.code)) workKeyHeld = false;
    if (matchesAction(keyBindings, 'skim', event.code)) skimKeyHeld = false;
    if (!matchesAction(keyBindings, 'interact', event.code)) return;
    eKeyHeld = false;
    // Key-up under 0.6 s on the pressed cabinet is a tap: play it, exactly once.
    const hitId = currentHit?.id ?? null;
    if (panelPress.release(hitId) === 'tap' && hitId && mode === 'walking' && !escort) {
      playCabinet(hitId);
    }
  });
  window.addEventListener('blur', () => {
    eKeyHeld = false;
    workKeyHeld = false;
    skimKeyHeld = false;
  });

  window.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.repeat) return;
    if (matchesAction(keyBindings, 'interact', event.code)) {
      eKeyHeld = true;
      const aimed = mode === 'walking' && !escort && !pickpocketTarget;
      jobActions.pressInteract(aimed ? (currentHit?.id ?? null) : null);
    }
    if (matchesAction(keyBindings, 'work', event.code)) workKeyHeld = true;
    if (matchesAction(keyBindings, 'skim', event.code)) skimKeyHeld = true;

    if (event.key === 'Escape') {
      clearPanelInput();
      // A question, Home, Pause and the report; the windows on the floor follow.
      if (session.handleEscape()) {
        event.preventDefault();
        return;
      }
      if (stealth && mode === stealth.mode) {
        event.preventDefault();
        const active = stealth;
        suppressNextPointerLock = true;
        active.overlay.handleEscape();
        // Fallback: an overlay that ignored Esc still resolves as a forfeit.
        if (active.open()) active.escape();
        suppressNextPointerLock = false;
        return;
      }
      if (lounge.isOpen()) {
        event.preventDefault();
        closeLounge(false);
        return;
      }
      if (mode === 'minigame') {
        event.preventDefault();
        suppressNextPointerLock = true;
        activeMinigame?.handleEscape();
        suppressNextPointerLock = false;
        return;
      }
      if (mode === 'blackjack') {
        event.preventDefault();
        if (blackjackView.canClose(state, LOCAL_PLAYER_ID)) {
          sound.playUiClick();
          closeBlackjack(false);
        }
        return;
      }
      if (mode === 'roulette') {
        event.preventDefault();
        if (rouletteView.canClose(rouletteTable3d?.isSpinning() ?? false)) {
          sound.playUiClick();
          closeRoulette(false);
        }
        return;
      }
      if (mode === 'baccarat') {
        event.preventDefault();
        sound.playUiClick();
        closeBaccarat(false);
        return;
      }
      if (mode === 'high_low_dice') {
        event.preventDefault();
        sound.playUiClick();
        closeHighLowDice(false);
        return;
      }
      if (mode === 'slots') {
        event.preventDefault();
        if (slotsView.canClose()) {
          sound.playUiClick();
          closeSlots(false);
        }
        return;
      }
      if (mode === 'shop') {
        event.preventDefault();
        if (upgradeShop.leavePayment()) sound.playUiClick();
        else closeShop(false);
        return;
      }
      if (mode === 'bar') {
        event.preventDefault();
        closeBar(false);
        return;
      }
      if (mode === 'loan_shark') {
        event.preventDefault();
        closeLoanShark(false);
        return;
      }
      if (holdsPointer() && world && !world.isPointerLocked()) {
        event.preventDefault();
        session.pause();
      }
      return;
    }

    // The cabinet panel owns Digit1..6, the arrows and the interact key.
    if (mode === 'cabinet_panel') {
      if (panelMenu.handleKey(event.code)) event.preventDefault();
      return;
    }
    // The safe dial owns the interact key; the others wait until it is closed.
    if (mode === 'safe') {
      if (safeDial.handleKey(event.code)) event.preventDefault();
      return;
    }
    // The vault's keypad owns the digits.
    if (mode === 'vault_keypad') {
      if (vaultKeypad.handleKey(event.code)) event.preventDefault();
      return;
    }

    // The guidebook owns the left and right arrows and the interact key.
    if (mode === 'guidebook') {
      if (guidebookModal.handleKey(event.code)) event.preventDefault();
      // The press that shuts it holds nothing he then looks at.
      eKeyHeld = false;
      return;
    }

    const seated = mode === 'sitting' ? seatedKey(keyBindings, event.code) : null;
    if (seated) setMode('walking');
    if (seated === 'stand') {
      event.preventDefault();
      // The same press holds nothing he then looks at.
      eKeyHeld = false;
      return;
    }

    if (matchesAction(keyBindings, 'inventory', event.code)) {
      // No outfit changes while Security walks you to the machine.
      if (escort) return;
      if (mode === 'walking' || mode === 'hiding') {
        event.preventDefault();
        openInventory();
        return;
      }
      if (mode === 'inventory' && stealth?.mode === 'inventory') {
        // Toggle close: same path as Esc, so Pause never opens.
        event.preventDefault();
        stealth.escape();
        return;
      }
    }

    if (matchesAction(keyBindings, 'changeDisguise', event.code)) {
      // No outfit changes while Security walks you to the machine.
      if (!onHisOwn() || mode === 'hiding' || escort || !world || state.phase !== 'shift') return;
      event.preventDefault();
      if (world.getPlayerRestroom(world.getPlayerPlace())) {
        setMode('walking');
        openWardrobe();
      } else hud.showToast(INVENTORY_EQUIP_HINT, 2500);
      return;
    }

    const work = matchesAction(keyBindings, 'work', event.code);
    if (work || matchesAction(keyBindings, 'skim', event.code)) {
      // F and G act only on what is aimed at while walking a shift, never escorted.
      if (mode !== 'walking' || escort || state.phase !== 'shift' || !currentHit) return;
      event.preventDefault();
      const hitId = currentHit.id;
      if (work) {
        startWork(hitId);
      } else if (isMachineSlotId(hitId)) {
        armKeyHold(hitId, { kind: 'cabinet', slot: slotNumber(hitId) }, 'skim', 'skim');
      }
      return;
    }

    if (!matchesAction(keyBindings, 'interact', event.code)) return;
    if (mode === 'hiding') {
      event.preventDefault();
      hiding.leave();
      return;
    }
    // A pickpocket target is acted on by holding E (see tick), not by a tap.
    if (mode !== 'walking' || pickpocketTarget || !currentHit) return;
    pickpocketHold.cancel();

    const hitId = currentHit.id;
    // A press on a hiding spot fills its search hold (see tick); any other press drops one.
    if ((isHideCrateId(hitId) || isScavengeSpotId(hitId)) && !escort) return;
    scavengeActions.cancel();
    // A press on a marked trash bin fills its own hold there.
    if (isTrashBinId(hitId) && !escort) return;
    // And one on the vent the hold to crawl into it.
    if (isVentId(hitId) && !escort) return;

    if (escort?.phase === 'held') {
      sound.playLose();
      hud.showToast(HELD_IN_THE_DARK_TOAST, 2500);
      return;
    }
    if (escort) {
      // Only the escort cabinet and the outer doors (restrooms, maintenance room, employee room) respond.
      if (hitId === escort.slotId) {
        startEscortGame();
        return;
      }
      if (!escortAllows(escort, hitId)) {
        sound.playLose();
        hud.showToast(escortBlockedToast(), 2500);
        return;
      }
    }

    // E on an armed panel action's target fills its hold (see tick).
    if (armedAction?.key === 'interact' && armedAction.hitId === hitId) return;

    if (refuseInTheDark(state, hitId, { toast: (message, durationMs) => hud.showToast(message, durationMs), sound })) return;

    // A customer holds this casino seat: the player can never take it.
    if (seatOccupancy.takenIds().has(hitId)) return;
    if (playerSeat(hitId)) {
      if (seating.sit(hitId)) {
        eKeyHeld = false;
        setMode('sitting');
      }
      return;
    }

    if (isLiftButtonId(hitId)) {
      if (state.phase === 'shift') crossings.rider.press(hitId);
      return;
    }

    if (hitId === 'office_safe') {
      openSafe();
      return;
    }
    if (hitId === 'vault_keypad') {
      openVaultKeypad();
      return;
    }
    if (hitId === 'vault_dials') {
      openVaultDials();
      return;
    }
    if (hitId === 'front_entrance') {
      walkOutWithDeed({ getState: () => state, applyAction, closeShift, openEnding, showReport: showShiftReport });
      return;
    }
    // The drawer, the crates and the evidence locker take a hold (see tick).
    if (isWingHoldId(hitId)) {
      staffWingActions.start(hitId);
      return;
    }
    // So do the cuts; restoring the power is the work key's (see `startWork`).
    if (isElectricalPanelId(hitId)) {
      sabotageActions.start(hitId);
      return;
    }

    // Job props and supplies, a full set of glasses for the bartender, and restocking a Fizz-O-Matic
    // or the Prize Counter, the bar or a cabinet that waits for a ticket roll.
    if (jobActions.interact(hitId, isBusyCabinet(hitId))) return;

    if (hitId === 'deluxe') return;
    const vendingMachine = deluxeChoice(hitId) ?? parseVendingId(hitId);
    if (vendingMachine !== null) {
      buySoda(vendingMachine, {
        getState: () => state,
        applyAction,
        toast: (message, durationMs) => hud.showToast(message, durationMs),
        sound,
      });
      return;
    }

    if (isClawMachineId(hitId)) {
      if (state.phase !== 'shift') return;
      // A jammed claw cannot be played: a tap opens its panel.
      if (isJammedClaw(state, Number(hitId.slice('claw_machine_'.length)))) {
        openCabinetPanel(hitId);
        return;
      }
      if (refuseForDeed()) return;
      // No room for another disguise: refused before any tickets are taken.
      const player = state.players[LOCAL_PLAYER_ID];
      const carryRefusal = player ? disguiseCarryRefusal(player) : null;
      if (carryRefusal !== null) {
        sound.playWrong();
        hud.showToast(carryRefusal);
        return;
      }
      if (state.tickets < CLAW_MACHINE_TICKET_COST) {
        sound.playLose();
        hud.showToast(`The Prize Claw costs ${CLAW_MACHINE_TICKET_COST} Tickets!`);
        return;
      }
      applyAction({ type: 'CLAW_PAY_TICKETS', playerId: LOCAL_PLAYER_ID });
      if (!state.players[LOCAL_PLAYER_ID]?.wardrobe.clawPaid) {
        sound.playLose();
        hud.showToast(`The Prize Claw costs ${CLAW_MACHINE_TICKET_COST} Tickets!`);
        return;
      }
      sound.playCoinInsert();
      // A real miss only reports from inside update() once the drop ends;
      // Esc and the Forfeit button report from outside it.
      let inUpdate = false;
      let forfeited = false;
      activeClawId = hitId;
      openStealth<boolean>(
        'claw_machine',
        false,
        (finish) => {
          const game = new ClawMachineMinigame(sound, (grabbed) => {
            forfeited = !grabbed && !inUpdate;
            finish(grabbed);
          }, Math.random);
          return {
            mount: (container) => game.mount(container),
            update: (dt) => {
              inUpdate = true;
              try {
                game.update(dt);
              } finally {
                inUpdate = false;
              }
            },
            handleEscape: () => game.handleEscape(),
            unmount: () => game.unmount(),
          };
        },
        (grabbed, forced) => {
          activeClawId = null;
          settleClaw(grabbed, forced, forfeited);
        },
      );
      return;
    }

    if (isOutOfOrderId(hitId)) {
      sound.playUiClick();
      hud.showToast(
        'Out of Order — Management refuses to pay for repairs.',
        3000,
      );
      return;
    }

    if (isDoorInteractableId(hitId)) {
      if (world?.isDoorLocked(hitId)) {
        sound.playLose();
        hud.showToast("Occupied! Someone's in there.", 2500);
        return;
      }
      // Held open until its toilet is unclogged.
      if (outOfOrderStalls(state).some((id) => id === hitId)) return;
      // Escorted or not. An open keycard door can always be closed.
      if (isKeycardDoorId(hitId) && world && !world.isDoorOpen(hitId) &&
        !keycardDoorUnlocked(state, LOCAL_PLAYER_ID, hitId, world.getPlayerPlace())) {
        sound.playWrong();
        hud.showToast(lockedDoorPrompt(hitId), 2500);
        return;
      }
      // The vault's opens to its keypad, and from inside always.
      if (hitId === 'vault_door' && world && !world.isDoorOpen(hitId) && lockedRoomAt(world.getPlayerPlace()) !== 'vault') {
        sound.playWrong();
        hud.showToast(vaultDoorLockedPrompt(state, LOCAL_PLAYER_ID), 2500);
        return;
      }
      if (hitId === FIRE_EXIT_DOOR_ID) {
        if (!world) return;
        pushFireExit(world.getPlayerPlace(), {
          world, sound, applyAction,
          live: guardsLive(),
          escorted: escort !== null,
          raiseAlarm: (at, heading) => { guards?.raiseAlarm(at, heading); },
          toast: (message, durationMs) => hud.showToast(message, durationMs),
        });
        return;
      }
      sound.playUiClick();
      world?.toggleDoor(hitId);
      return;
    }

    if (hitId === 'job_board') {
      openJobBoard();
      return;
    }

    if (hitId === 'guidebook') {
      // Else an interact key of Enter would press the button that opening it focuses.
      event.preventDefault();
      openGuidebook();
      return;
    }

    if (hitId === 'employee_locker') {
      openLocker();
      return;
    }

    if (hitId === 'fence') {
      openFence();
      return;
    }

    if (isShelfBayId(hitId)) {
      pressShelfBay(hitId, { getState: () => state, applyAction, toast: (message, durationMs) => hud.showToast(message, durationMs), sound });
      return;
    }

    // Tool spots: take the tool off its spot, or put the carried one back.
    if (isToolSpotId(hitId)) {
      if (state.phase !== 'shift') return;
      const tool = toolSpotTool(hitId);
      const carried = state.players[LOCAL_PLAYER_ID]?.staff.heldTool === tool;
      const before = state;
      const after = applyAction({ type: carried ? 'RETURN_TOOL' : 'TAKE_TOOL', playerId: LOCAL_PLAYER_ID, tool });
      if (after === before) return;
      sound.playUiClick();
      hud.showToast(`${carried ? 'Returned' : 'Took'} the ${TOOL_LABELS[tool]}.`, 2500);
      return;
    }

    if (hitId === 'bartender') {
      if (state.phase === 'shift') {
        sound.playUiClick();
        setMode('bar');
        world?.exitPointerLock();
        barModal.open(state, LOCAL_PLAYER_ID);
      } else if (state.phase === 'pre_shift') {
        sound.playUiClick();
        hud.showToast('The Token Tap opens once your shift starts!');
      }
      return;
    }

    if (hitId === 'loan_shark') {
      const debtCents = state.players[LOCAL_PLAYER_ID]?.loan.debtCents ?? 0;
      if (
        state.phase === 'shift' ||
        (state.phase === 'pre_shift' && debtCents > 0)
      ) {
        sound.playUiClick();
        setMode('loan_shark');
        world?.exitPointerLock();
        loanSharkModal.open(state, LOCAL_PLAYER_ID);
      } else {
        sound.playUiClick();
        hud.showToast(
          'Frank: "Come see me during your shift if you need cash."',
          4000,
        );
      }
      return;
    }

    if (hitId === 'manager') {
      if (state.phase === 'pre_shift') {
        applyAction({ type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
        resetGuards();
        resetCrowd();
        sound.playShiftBell();
        announceShiftStart(state, nextManagerQuip('clockIn'), (message, durationMs) => hud.showToast(message, durationMs));
      } else if (state.phase === 'shift') {
        const player = state.players[LOCAL_PLAYER_ID];
        const confirm = clockOutConfirm(
          finedEquipment(state.tickets, state.quota, player, state.shelves),
          state.tickets < state.quota,
          clockOutWarnedAt,
          performance.now(),
          player ? contrabandToolsOut(player, state.shelves) : [],
          lockerQuotaHint(state, LOCAL_PLAYER_ID),
          carriesDeed(state),
        );
        // A press too soon after the warning leaves it as it was, toast included.
        if (confirm.warning && confirm.warnedAt === clockOutWarnedAt) return;
        clockOutWarnedAt = confirm.warnedAt;
        if (confirm.warning) {
          sound.playUiClick();
          hud.showToast(formatPrompt(confirm.warning, keyBindings), 5000);
          return;
        }
        const before = state;
        const next = applyAction({
          type: 'CLOCK_OUT',
          playerId: LOCAL_PLAYER_ID,
        });
        if (next.phase === 'report') {
          hud.showToast(nextManagerQuip('clockOutPass'), 5000);
          handleShiftEnded(before);
        } else if (next.phase === 'fired') {
          handleShiftEnded(before);
        }
      }
      return;
    }

    if (hitId === 'prize_counter' || hitId === 'lost_and_found') {
      const action = lobbyCounterAction(hitId, state.phase);
      if (action === 'open_shop') {
        sound.playUiClick();
        setMode('shop');
        world?.exitPointerLock();
        upgradeShop.open(state, LOCAL_PLAYER_ID);
      } else if (action === 'return_wallet') {
        scavengeActions.returnWallet();
      }
      return;
    }

    if (isMachineSlotId(hitId) || isMachineInteractableId(hitId)) {
      if (state.phase !== 'shift') return;
      if (isMachineSlotId(hitId)) {
        // An out-of-order cabinet cannot be played: a tap opens its panel.
        if (isCabinetOutOfOrder(state, slotNumber(hitId))) {
          openCabinetPanel(hitId);
          return;
        }
        // Tap plays on key-up, a 0.6 s hold opens the panel if the player can
        // (see tick and openCabinetPanel). A busy machine plays (or refuses) now.
        if (!npcManager?.getOccupiedMachines().has(hitId)) {
          panelPress.press(hitId);
          return;
        }
      }
      playCabinet(hitId);
      return;
    }

    const game = isCasinoWarSeatId(hitId) ? 'casino_war'
      : isMonteSeatId(hitId) ? 'three_card_monte'
      : isPlinkoId(hitId) ? 'plinko'
      : hitId === 'money_wheel' ? 'money_wheel'
      : hitId === 'scratch_kiosk' ? 'scratch_off' : null;
    if (game && world && state.phase === 'shift') {
      const tablePlayer = state.players[LOCAL_PLAYER_ID];
      const warning = loungeEntryWarning(
        tablePlayer.roulette.pendingBets.length +
          tablePlayer.highLowDice.pendingBets.length,
        rouletteTable3d?.isSpinning() ?? false,
      );
      if (warning) {
        hud.showToast(warning);
        return;
      }
      sound.playUiClick();
      setMode(game);
      world.exitPointerLock();
      const boardIndex = hitId === 'plinko_1' ? 1 : 0;
      const camera = world.getCamera();
      if (game === 'casino_war' || game === 'three_card_monte') {
        const table = game === 'casino_war' ? fixtures.casinoWar : fixtures.monte;
        const seatIndex = Number(hitId.slice(-1));
        const pose = table.getSeatPose(seatIndex);
        world.setCameraOverride(true);
        seatedTable?.sitAt({
          ...pose, id: hitId, seatIndex, cardOrigin: pose.lookAt,
          cardForward: pose.lookAt.clone().sub(pose.cameraPos).normalize(),
          cardRight: pose.lookAt.clone().sub(pose.cameraPos).cross(camera.up).normalize(),
        }, camera);
      } else if (game === 'money_wheel' || game === 'plinko') {
        const machine = game === 'money_wheel' ? fixtures.moneyWheel : fixtures.plinko[boardIndex];
        const pose = machine.getViewPose();
        world.setCameraOverride(true);
        camera.position.copy(pose.cameraPos);
        camera.lookAt(pose.lookAt);
      }
      setPlayerSeat(hitId);
      lounge.open(game, boardIndex);
      return;
    }

    if (isBlackjackSeatId(hitId)) {
      if (state.phase !== 'shift') return;

      const seatIndex = parseSeatIndex(hitId);
      const selectedTable = blackjackTables[hitId.startsWith('blackjack_1_') ? 1 : 0];
      if (blackjackTable3d !== selectedTable) {
        // The previous table no longer has a seated player or a hand to display.
        blackjackTable3d?.syncState({ ...state, players: {} }, activeBlackjackSeatIndex, LOCAL_PLAYER_ID);
        blackjackTable3d = selectedTable;
      }
      const anchor = blackjackTable3d?.getSeatByIndex(seatIndex);
      activeBlackjackSeatIndex = seatIndex;

      sound.playUiClick();
      setMode('blackjack');
      setPlayerSeat(hitId);
      world?.exitPointerLock();

      if (anchor && seatedTable && world) {
        world.setCameraOverride(true);
        seatedTable.sitAt(anchor, world.getCamera());
      }

      blackjackView.mount(
        minigameContainer,
        (action: Action) => {
          applyAction(action);
          blackjackTable3d?.syncState(
            state,
            activeBlackjackSeatIndex,
            LOCAL_PLAYER_ID,
          );
          blackjackView.render(state, LOCAL_PLAYER_ID);
        },
        () => closeBlackjack(true),
      );
      blackjackTable3d?.syncState(
        state,
        activeBlackjackSeatIndex,
        LOCAL_PLAYER_ID,
      );
      blackjackView.render(state, LOCAL_PLAYER_ID);
      return;
    }

    if (hitId === 'roulette_wheel_spin') {
      if (state.phase !== 'shift') return;
      if (rouletteTable3d?.isSpinning()) return;
      const pendingBets =
        state.players[LOCAL_PLAYER_ID]?.roulette.pendingBets ?? [];
      if (pendingBets.length === 0) {
        sound.playUiClick();
        hud.showToast('Place at least one $0.50 bet on the felt first!');
        return;
      }
      triggerRouletteSpin();
      return;
    }

    if (hitId === 'roulette_clear_bets') {
      if (state.phase !== 'shift') return;
      if (rouletteTable3d?.isSpinning()) return;
      const pendingBets =
        state.players[LOCAL_PLAYER_ID]?.roulette.pendingBets ?? [];
      if (pendingBets.length === 0) return;
      applyAction({ type: 'ROULETTE_CLEAR_BETS', playerId: LOCAL_PLAYER_ID });
      sound.playUiClick();
      rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
      hud.showToast('Roulette bets cleared & refunded.', 2500);
      return;
    }

    if (isRouletteBetId(hitId)) {
      if (state.phase !== 'shift') return;
      if (rouletteTable3d?.isSpinning()) return;
      const parsed = parseRouletteBetId(hitId);
      if (!parsed) return;

      const player = state.players[LOCAL_PLAYER_ID];
      const betAmount = ROULETTE_CONFIG.minBetCents;
      if (!player || player.cashCents < betAmount) {
        sound.playLose();
        hud.showToast('Not enough cash ($0.50 per chip)!');
        return;
      }

      applyAction({
        type: 'ROULETTE_PLACE_BET',
        playerId: LOCAL_PLAYER_ID,
        betType: parsed.betType,
        straightNumber: parsed.straightNumber,
        amountCents: betAmount,
      });
      sound.playCoinInsert();
      rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
      return;
    }

    if (isDiceBetId(hitId)) {
      const diceTable = world?.getDiceTable();
      const parsed = parseDiceBetId(hitId);
      if (state.phase !== 'shift' || !diceTable || diceTable.isRolling() || !parsed) return;
      const player = state.players[LOCAL_PLAYER_ID];
      const betAmount = HIGH_LOW_DICE_CONFIG.minBetCents;
      if (!player || player.cashCents < betAmount) {
        sound.playLose();
        hud.showToast('Not enough cash ($0.50 per chip)!');
        return;
      }
      applyAction({
        type: 'DICE_PLACE_BET',
        playerId: LOCAL_PLAYER_ID,
        target: parsed.target,
        amountCents: betAmount,
      });
      sound.playCoinInsert();
      diceTable.syncBets(state, LOCAL_PLAYER_ID);
      return;
    }

    if (hitId === 'dice_clear_bets') {
      const diceTable = world?.getDiceTable();
      if (state.phase !== 'shift' || !diceTable || diceTable.isRolling()) return;
      if ((state.players[LOCAL_PLAYER_ID]?.highLowDice.pendingBets.length ?? 0) === 0) return;
      applyAction({ type: 'DICE_CLEAR_BETS', playerId: LOCAL_PLAYER_ID });
      sound.playUiClick();
      diceTable.syncBets(state, LOCAL_PLAYER_ID);
      hud.showToast('Dice bets cleared & refunded.', 2500);
      return;
    }

    if (hitId === 'dice_roll') {
      const diceTable = world?.getDiceTable();
      if (state.phase !== 'shift' || !diceTable || diceTable.isRolling()) return;
      if ((state.players[LOCAL_PLAYER_ID]?.highLowDice.pendingBets.length ?? 0) === 0) {
        sound.playUiClick();
        hud.showToast('Place at least one $0.50 bet on the felt first!');
        return;
      }
      const stakeCents = (state.players[LOCAL_PLAYER_ID]?.highLowDice.pendingBets ?? [])
        .reduce((sum, bet) => sum + bet.amountCents, 0);
      applyAction({ type: 'DICE_ROLL_BETS', playerId: LOCAL_PLAYER_ID });
      const rolled = state.players[LOCAL_PLAYER_ID]?.highLowDice;
      if (!rolled?.dice || rolled.total === null) return;
      const [d1, d2] = rolled.dice;
      const { total, payoutCents } = rolled;
      sound.playDiceRoll();
      // Chips stay on the felt until the dice land; syncBets then clears them.
      diceTable.startRoll(rolled.dice, () => {
        diceTable.syncBets(state, LOCAL_PLAYER_ID);
        // The player sat down while the dice were still rolling.
        const seated = mode === 'high_low_dice' ? state.players[LOCAL_PLAYER_ID] : undefined;
        if (seated) diceView.update(seated.highLowDice, seated.cashCents, false);
        const toast = walkUpDiceToast(d1, d2, total, stakeCents, payoutCents);
        if (toast.outcome === 'win') {
          sound.playWin();
          hud.showToast(toast.text, 5000);
        } else if (toast.outcome === 'push') {
          sound.playUiClick();
          hud.showToast(toast.text, 4500);
        } else {
          sound.playLose();
          hud.showToast(toast.text, 4000);
        }
      });
      return;
    }

    if (isRouletteSeatId(hitId)) {
      if (state.phase !== 'shift') return;

      const seatIndex = parseSeatIndex(hitId);
      const anchor = rouletteTable3d?.getSeatByIndex(seatIndex);

      sound.playUiClick();
      setMode('roulette');
      setPlayerSeat(hitId);
      world?.exitPointerLock();

      if (anchor && seatedTable && world) {
        world.setCameraOverride(true);
        seatedTable.sitAt(anchor, world.getCamera());
      }

      rouletteView.mount(
        minigameContainer,
        (action: Action) => {
          applyAction(action);
          rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
          rouletteView.render(
            state,
            LOCAL_PLAYER_ID,
            rouletteTable3d?.isSpinning() ?? false,
          );
        },
        () => {
          triggerRouletteSpin();
        },
        () => closeRoulette(true),
      );
      rouletteTable3d?.syncBets(state, LOCAL_PLAYER_ID);
      rouletteView.render(
        state,
        LOCAL_PLAYER_ID,
        rouletteTable3d?.isSpinning() ?? false,
      );
      return;
    }

    if (isBaccaratSeatId(hitId)) {
      if (state.phase !== 'shift') return;
      const anchor = world?.getBaccaratSeatAnchor(hitId);
      const player = state.players[LOCAL_PLAYER_ID];
      if (!player) return;

      sound.playUiClick();
      setMode('baccarat');
      setPlayerSeat(hitId);
      world?.exitPointerLock();

      if (anchor && seatedTable && world) {
        world.setCameraOverride(true);
        seatedTable.sitAt(anchor, world.getCamera());
      }

      baccaratView.mount(minigameContainer);
      world?.getBaccaratTable().syncHand(player.baccarat);
      baccaratView.update(player.baccarat, player.cashCents);
      return;
    }

    if (isDiceSeatId(hitId)) {
      if (state.phase !== 'shift') return;
      const anchor = world?.getDiceSeatAnchor(hitId);
      const player = state.players[LOCAL_PLAYER_ID];
      if (!player) return;
      if (player.highLowDice.pendingBets.length > 0) {
        hud.showToast('Roll or clear your dice bets first.');
        return;
      }

      sound.playUiClick();
      setMode('high_low_dice');
      setPlayerSeat(hitId);
      world?.exitPointerLock();

      if (anchor && seatedTable && world) {
        world.setCameraOverride(true);
        seatedTable.sitAt(anchor, world.getCamera());
      }

      diceView.mount(minigameContainer);
      const rolling = world?.getDiceTable().isRolling() ?? false;
      diceView.update(
        player.highLowDice,
        rolling ? cashBeforeReveal(player, ['dice']) : player.cashCents,
        rolling,
      );
      return;
    }

    if (isSlotInteractableId(hitId)) {
      if (state.phase !== 'shift') return;

      activeSlotId = hitId;
      sound.playUiClick();
      setMode('slots');
      setPlayerSeat(hitId);
      world?.exitPointerLock();

      slotsView.mount(
        minigameContainer,
        (action: Action) => {
          applyAction(action);
          slotsView.render(state, LOCAL_PLAYER_ID);
        },
        () => closeSlots(true),
      );
      slotsView.render(state, LOCAL_PLAYER_ID);
      world?.setLiveCabinetScreen(activeSlotId, slotsView.getDisplayCanvas());
    }
  });

  // Main requestAnimationFrame loop
  let lastTime = performance.now();
  // Drives the arcade TV card rotation; frozen while paused.
  let tvElapsed = 0;
  // The lounge TV slides, rebuilt only when the records or the cabinet layout change.
  let loungeSlides: LoungeSlide[] = [];
  let loungeSlidesFor: { records: number[]; assignment: GameState['machineSlotAssignment'] } | null = null;
  // The escort's HUD objective line, refreshed each walking frame.
  let escortObjective: { text: string; bearingRad: number | null } | null = null;

  /**
   * The cabinet tap-vs-hold press and the armed action's hold. An armed action
   * disarms when the player leaves walking, looks away or the entry goes
   * stale. Returns the armed prompt while aimed at its target. `holdDt` is `dt`
   * at the player's hold rate: drinks speed the armed hold, never the opener.
   */
  const updatePanelHolds = (dt: number, holdDt: number): string | null => {
    const hitId = mode === 'walking' ? (currentHit?.id ?? null) : null;
    const pressing = eKeyHeld && mode === 'walking' && !escort && state.phase === 'shift';
    if (panelPress.update(dt, pressing, hitId) === 'hold' && hitId) openCabinetPanel(hitId);
    if (!armedAction) return null;
    const entry = livePanelEntry(armedAction.hitId, armedAction.target, armedAction.kind, hitId === armedAction.hitId);
    const held = holdKeyDown(armedAction.key);
    // An F or G hold is one continuous press: letting go disarms it.
    if (!entry || (!held && armedAction.key !== 'interact')) {
      armedAction = null;
      return null;
    }
    if (armedAction.hold.update(holdDt, held, armedAction.hitId)) {
      completeArmedAction();
      return null;
    }
    const token = armedAction.key === 'interact' ? '[Hold E]' : armedAction.key === 'work' ? '[Hold F]' : '[Hold G]';
    return `${token} ${entry.label}`;
  };

  const tick = (now: number): void => {
    const dt = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    // Where the job item in hand goes, or the restroom's change hint; set below while walking a shift.
    let walkingHint: string | null = null;
    // `[Hold E] <action>` while aimed at an armed panel action's target.
    let armedPrompt: string | null = null;

    if (activeMinigame && mode === 'minigame') {
      activeMinigame.update(dt);
    }

    if (mode === 'slots') {
      slotsView.update(dt);
    }

    if (stealth && mode === stealth.mode) {
      stealth.overlay.update?.(dt);
    }

    if (state.phase === 'shift' && !isTimeStopped(mode)) {
      // Critical timer-expiry ordering: finalize active arcade/casino state before TICK_TIMER hits 0
      if (state.timeRemainingSeconds - dt <= 0) {
        // The escort (held, walking or playing) fails with its toast while the shift
        // still runs; then the claw cancels before the shift settles.
        forfeitEscort("Shift's over! ");
        forfeitStealth();
        endArcadePlayAsTimeUp();

        teardownLounge();
        rouletteTable3d?.cancelSpinAnimation();
        world?.getDiceTable().reset();
        blackjackView.unmount();
        rouletteView.unmount();
        baccaratView.unmount();
        diceView.unmount();
        unmountActiveSlots();
        standUpFromTable();
        if (barModal.isOpen()) {
          barModal.close();
        }
        if (loanSharkModal.isOpen()) {
          loanSharkModal.close();
        }
      }

      const beforeTick = state;
      const secondsBefore = state.timeRemainingSeconds;
      const next = applyAction({ type: 'TICK_TIMER', deltaSeconds: dt });
      const notice = savingsNotice(secondsBefore, next, LOCAL_PLAYER_ID);
      if (notice) hud.showToast(notice, 8000, { overWindows: true });

      if (
        beforeTick.phase === 'shift' &&
        (next.phase === 'report' || next.phase === 'fired')
      ) {
        handleShiftEnded(beforeTick);
      }
      if (state.phase === 'shift') stepJobBoard(dt);
    }

    const player = state.players[LOCAL_PLAYER_ID];
    const espressoActive = player?.barBuffs.espressoActive ?? false;
    const effects = buffEffects(state, LOCAL_PLAYER_ID);
    /** Hold actions fill on this clock. */
    const holdDt = dt * effects.holdRate;

    if (world) {
      const outOfOrder = outOfOrderStalls(state);
      if (seatedTable?.isSeated()) {
        seatedTable.updateCamera(dt, world.getCamera());
      }
      lounge.update(dt);
      blackjackTable3d?.update(dt);
      rouletteTable3d?.update(dt);
      /** What everybody steers by this frame, the guards further down included. */
      let crowd: CrowdContext | undefined;
      if (npcManager) {
        // The crowd's clocks stop with Pause and the title, like the shift clock.
        const liveDt = isTimeStopped(mode) ? 0 : dt;
        // Off the walkable map while hidden, for door sweeps and capsule contacts alike.
        const playerPos = playerHidden() ? { x: -1000, z: -1000 } : world.getPlayerPlace();
        // Belt and braces: whatever closed the seat, the player only holds it while seated.
        if (playerSeatId !== null && !PLAYER_SEAT_MODES.has(mode)) setPlayerSeat(null);
        stallOccupancy.setPlayerStall(playerStallDoor(world.getPlayerStallState(playerPos)));
        stallOccupancy.setOutOfOrder(outOfOrder);
        world.updateOuterDoorTraffic(
          npcManager.getAgents(),
          playerPos,
          [...(guards?.getAgents() ?? []), ...(workers?.getAgents() ?? [])],
          // The locked rooms' doors' self-close clock.
          liveDt,
          // Ruling R21: near its doorway, the player holds a keycard door only if he may open it.
          unlockedKeycardDoors(state, LOCAL_PLAYER_ID, playerPos),
        );
        npcManager.setBlockedSlots(selectCabinetStatus(state).blockedSlots);
        npcManager.setLoungeLizard(effects.loungeLizard);
        crowd = people?.beginFrame(liveDt, crowdBodies(), playerPos, world.getPlayerMoveSample(), dt);
        // In a seat, or in the vent, he is off the floor they walk on.
        if (crowd && (seating.seat || playerHidden())) crowd = { ...crowd, player: null };
        const finishedSlots = npcManager.update(
          dt,
          // The escort cabinet stays clear for the caught player.
          activeCabinetSlotId ?? activeMachineId ?? escortSlotId(),
          npcRestroom,
          npcCasino ?? undefined,
          crowd,
        );
        nonSolid.clear();
        const escortGuard = guards?.getEscortGuard();
        if (escortGuard) nonSolid.add(escortGuard.id);
        people?.syncBodies(crowdBodies(), playerPos, nonSolid);
        if (state.phase === 'shift') {
          for (const slotId of finishedSlots) {
            applyAction({
              type: 'NPC_MACHINE_SESSION',
              slotIndex: slotNumber(slotId),
            });
          }
        }
      }

      world.setCabinetRecords(
        state.cabinetRecords,
        state.machineSlotAssignment,
        state.dailyChallenge.awarded ? null : state.dailyChallenge.machineId,
      );
      const status = selectCabinetStatus(state);
      world.setCabinetStatus(status.cabinets);
      world.setClawStatus(status.jammedClaws, status.clawJobTargets, status.clawsOut);
      world.setJobProps(state.jobs);
      // After the customers moved, so a door one just closed behind them never swings.
      world.setOutOfOrderStalls(outOfOrder);
      // Outside a shift the prompts say nothing is broken, so nothing looks it.
      const inShift = state.phase === 'shift';
      const jukeboxBroken = inShift && openJobTargets(state, 'repair_jukebox').length > 0;
      world.setVendingSoldOut(inShift ? soldOutMachines(state) : NONE_SOLD_OUT);
      world.setJukeboxBroken(jukeboxBroken, isPowerOut(state));
      world.updateScavengeSpots(dt, state, effects.glintRangeMeters);
      const localPlayer = state.players[LOCAL_PLAYER_ID];
      if (localPlayer) world.setToolSpots(localPlayer.staff, localPlayer.locker.tool, shelvedTools(state.shelves));
      world.setShelves(state.shelves);
      if (jobBoardChanged(boardShown, state)) {
        boardShown = state;
        const view = buildJobBoardView(state);
        world.setJobBoardView(view);
        // An open window follows the wall.
        jobBoardModal.update(view);
      }

      currentHit = world.update(
        dt,
        state,
        {
          occupiedMachines: npcManager?.getOccupiedMachines(),
          takenSeats: seatOccupancy.takenIds(),
          playerSeatState: (id) => seating.state(id),
          outOfOrderStalls: new Set(outOfOrder),
          rouletteSpinning: rouletteTable3d?.isSpinning() ?? false,
          diceRolling: world.getDiceTable().isRolling(),
          wing: wingContext(state, LOCAL_PLAYER_ID),
          unlockedKeycardDoors: unlockedKeycardDoors(state, LOCAL_PLAYER_ID, world.getPlayerPlace()),
          inVaultRoom: lockedRoomAt(world.getPlayerPlace()) === 'vault',
          behindFireExit: behindFireExit(world.getPlayerPlace()),
          cratePrompt: id => {
            const refusal = hiding.refusal(id);
            return { prompt: refusal ?? HIDE_PROMPT, actionable: !refusal };
          },
          crossingPrompt: (id) => crossings.prompt(id),
        },
        {
          espressoActive,
          paused: isTimeStopped(mode),
          stamina: {
            speedMultiplier: effects.sprintSpeedMultiplier,
            regenMultiplier: effects.staminaRegenMultiplier,
            drainFree: effects.staminaDrainFree,
          },
        },
      );

      const eye = world.getCamera().position;
      sound.updateBasementHum(!document.hidden && !SILENT_MODES.has(mode) &&
        !isPowerOut(state) && world.getPlayerPlace().floor === -1);
      sound.updateJukebox(document.hidden ? 0 : jukeboxTuneVolume(
        mode, placeOfEye(eye), jukeboxBroken ? TOKEN_TAP_JUKEBOX : NO_JUKEBOX, isPowerOut(state),
      ));

      // A catch opens the shakedown and leaves walking mode, closing the overlay first.
      const live = guardsLive();
      // Before the guards, who see by its doors as they are now.
      const shiftLive = workersLive(state.phase, mode);
      const liftEvent = crossings.stepLift(dt, live, shiftLive);
      const riding = hiding.crateId === TROLLEY_ID;
      if (workers && shiftLive && (!riding || live)) {
        trolley.step(dt, liftEvent, workers, isPowerOut(state), guards?.isOpening(TROLLEY_ID) ?? false,
          playerHidden() ? null : world.getPlayerPlace());
        world.showTrolley(trolley.crate, riding);
      }
      if (guards && live) {
        if (cameraReportDue(cameraClock, dt, {
          wanted: isOutfitWanted(),
          escorted: escort !== null,
          camerasSee: () => camerasSee(eye),
        })) reportCameraSighting(eye);
        guards.update(dt, eye, isOutfitWanted(), crowd);
      }
      if (live && mode === 'crawling') crossings.vent.step(dt);
      if (live && mode === 'hiding') hiding.step(dt);
      if (deedAlert.step(live ? dt : 0, carriesDeed(state), playerHidden())) tellGuardsOfDeed();
      if (workers && workersLive(state.phase, mode)) {
        for (const e of workers.update(dt, workerJobOptions(state), crowd)) {
          // At once: the next step picks its jobs from the state.
          if (e.kind === 'repaired_cabinet') applyAction({ type: 'WORKER_REPAIR_CABINET', slotIndex: e.slot });
        }
      }
      if (mode === 'sitting' && seating.wanted()) {
        setMode('walking');
        hud.showToast(SEAT_WANTED_TOAST);
      }
      checkLockedRooms(live);
      // V3C2 §3.2: the cameras are live while a guard sits at the monitors. Set
      // here, after the guards moved, so a click before the next frame already asks them.
      world.setSecurityCamerasLive(state.phase === 'shift' && (guards?.isMonitoring() ?? false));
      // Reports age on the shift clock (which Pause stops), like the timer above.
      if (pendingReports.length > 0 && state.phase === 'shift' && !isTimeStopped(mode)) {
        stepPendingReports(dt);
      }

      // Escort walk: Pause and overlays freeze the clock; fleeing or the
      // clock running out fails the shakedown.
      // Held, he has neither: only the power or the bell ends that.
      escortObjective = escort?.phase === 'held' ? { text: HELD_IN_THE_DARK_OBJECTIVE, bearingRad: null } : null;
      if (escort && escort.phase === 'walking' && mode === 'walking' && state.phase === 'shift') {
        const playerPos = world.getPlayerPlace();
        const { meters, clear } = escortGap(playerPos);
        const status = stepEscortWalk(escort.walk, dt, meters, clear);
        if (status === 'fled') {
          resolveEscort({ baseTickets: 0, completedNaturally: false }, true, 'You walked away from Security! ');
        } else if (status === 'timeout') {
          resolveEscort({ baseTickets: 0, completedNaturally: false }, true, 'Too slow — Security lost patience. ');
        } else {
          escortObjective = {
            text: formatPrompt(escortObjectiveText(MACHINES[escort.machineId].name), keyBindings),
            bearingRad: escortBearingRad(
              world.getCamera().getWorldDirection(new Vector3()),
              playerPos,
              // Caught downstairs, he is led to the stairs first.
              firstStop(playerPos, escort.target),
            ),
          };
        }
      }

      pickpocketTarget = null;
      if (onHisOwn() && state.phase === 'shift') {
        const inRestroom = world.getPlayerRestroom(world.getPlayerPlace()) !== null;
        const me = state.players[LOCAL_PLAYER_ID];
        const changeHint = me ? restroomChangeHint(inRestroom, me) : null;
        // Outfit changes are locked during an escort, so no change hint.
        const restroomHint = changeHint && !escort ? formatPrompt(changeHint, keyBindings) : null;
        walkingHint = hudHint(heldItem(state, LOCAL_PLAYER_ID), restroomHint);
        // No pickpocketing while escorted. Spec 3.5: the same customer can be lifted
        // until their purse runs dry; an emptied one stays aimed but is not actionable.
        // V4 E3: a guard can be tried once a shift; so can a worker; the nearest in reach is the target.
        // R23: one with something to take wins over a nearer empty one.
        // V6: somebody by a couch comes before a seat on it, unless they have nothing.
        const seatAimed = currentHit !== null && playerSeat(currentHit.id) !== null;
        if (me && mode === 'walking' && !escort && (!currentHit?.actionable || seatAimed)) {
          const forward = world.getCamera().getWorldDirection(new Vector3());
          const customer = npcManager?.findPickpocketTarget(eye, forward, world.getInteractableManager(),
            (id) => pickpocketTargetEmpty(state, 'customer', id)) ?? null;
          pickpocketTarget = choosePickpocketTarget(
            state,
            customer && {
              id: customer.id,
              distracted: customer.distracted,
              distance: Math.hypot(customer.position.x - eye.x, customer.position.z - eye.z),
            },
            guards?.findPickpocketTarget(eye, forward, (id) => pickpocketTargetEmpty(state, 'guard', id)) ?? null,
            workers?.findPickpocketTarget(eye, forward, world.getInteractableManager(),
              (id) => pickpocketTargetEmpty(state, 'worker', id)) ?? null,
          );
          if (pickpocketTarget?.empty && seatAimed && currentHit?.actionable) pickpocketTarget = null;
        }
      }
      const holdTarget = pickpocketTarget?.empty ? null : pickpocketTarget;
      if (pickpocketHold.update(holdDt, eKeyHeld && mode === 'walking' && !escort, holdTarget?.id ?? null) && holdTarget) {
        if (holdTarget.kind !== 'customer') startStaffPickpocket(holdTarget.kind, holdTarget.id);
        else startPickpocket(holdTarget.id, holdTarget.distracted);
      }
      // The raw key, so a hold cancelled by an overlay or the shift ending waits for the key-up.
      scavengeActions.updateHold(holdDt, eKeyHeld, mode === 'walking' ? (currentHit?.id ?? null) : null);
      // Nothing to hold for outside a shift, while escorted, when the press itself is answered, or with a pocket to pick.
      hiding.updateHold(holdDt, eKeyHeld,
        mode === 'walking' && state.phase === 'shift' && !escort && !pickpocketTarget ? (currentHit?.id ?? null) : null);
      if (mode === 'walking' && hiding.crateId) setMode('hiding');
      crossings.vent.updateHold(holdDt, eKeyHeld,
        mode === 'walking' && state.phase === 'shift' && !escort && !pickpocketTarget ? (currentHit?.id ?? null) : null);
      ventDark.style.opacity = String(crossings.vent.darkness);
      armedPrompt = updatePanelHolds(dt, holdDt);
      // Raw keys here too; nothing can be worked on from an overlay, a seat or an escort.
      const jobHitId = mode === 'walking' && !escort ? (currentHit?.id ?? null) : null;
      jobActions.updateItemHold(holdDt, eKeyHeld, jobHitId);
      jobActions.updateWorkHold(holdDt, workKeyHeld, jobHitId);
      staffWingActions.update(holdDt, world.getPlayerPlace(), eKeyHeld && jobHitId === staffWingActions.active);
      sabotageActions.update(holdDt, world.getPlayerPlace(), eKeyHeld && jobHitId === sabotageActions.active);
      // After everything this frame that may cut or restore something, so the next guards.update already sees by the new range.
      outage?.step(state);
      rouletteTable3d?.setHighlightedBetId(
        mode === 'walking' ? (currentHit?.id ?? null) : null,
      );
      world.getDiceTable().setHighlightedBetId(
        mode === 'walking' ? (currentHit?.id ?? null) : null,
      );
      const tvDt = isTimeStopped(mode) ? 0 : dt;
      tvElapsed += tvDt;
      if (loungeSlidesFor?.records !== state.cabinetRecords ||
        loungeSlidesFor.assignment !== state.machineSlotAssignment) {
        loungeSlides = buildLoungeSlides(state);
        loungeSlidesFor = { records: state.cabinetRecords, assignment: state.machineSlotAssignment };
      }
      // Without power it stays on its slide.
      world.updateLoungeTv(isPowerOut(state) ? 0 : tvDt, loungeSlides);
      world.setTvFeed(tvFeed(state, LOCAL_PLAYER_ID, {
        pursued: state.phase === 'shift' && (guards?.isPursuing() ?? false),
        escorted: escort !== null,
        alarm: alarmActive(),
        outage: isPowerOut(state),
        elapsedSeconds: tvElapsed,
      }));
      world.render();
    }

    // While escorted, the escort cabinet shows the record to beat or match and every
    // other target except the outer doors is muted. Held, the doors are too.
    const escortCabinet = escort && escort.phase !== 'held' && currentHit?.id === escort.slotId ? escort : null;
    const escortHit = escortCabinet !== null;
    const escortBlocked = !!escort && !!currentHit && !escortAllows(escort, currentHit.id);
    const rawPrompt =
      mode === 'walking'
        ? (pickpocketTarget ? pickpocketPrompt(pickpocketTarget.distracted, pickpocketTarget.empty, pickpocketTarget.kind) : null) ??
          armedPrompt ??
          (escortCabinet
            ? escortCabinetPrompt(
              state.cabinetRecords[escortCabinet.slotIndex] ?? 0,
              MACHINE_SCORE_PROFILES[escortCabinet.machineId].maxRun,
            )
            : null) ??
          currentHit?.prompt ??
          (world && !world.isPointerLocked() ? 'Click to look around' : null)
        : mode === 'hiding' ? (!world?.isPointerLocked() ? 'Click to look around'
          : hiding.crateId === TROLLEY_ID && trolley.sealed ? 'Wait for the lift doors to open' : CLIMB_OUT_PROMPT)
        : mode === 'sitting' ? (world?.isPointerLocked() ? STAND_UP_PROMPT : 'Click to look around') : null;
    const promptText = rawPrompt === null ? null : formatPrompt(rawPrompt, keyBindings);
    // V3B2: a cabinet's panel, job and skim lines sit under its play pill.
    const cabinetHit = mode === 'walking' && state.phase === 'shift' && !escort && !pickpocketTarget &&
      armedPrompt === null && currentHit && isMachineSlotId(currentHit.id) && !isBusyCabinet(currentHit.id)
      ? currentHit.id
      : null;
    const cabinetLines: PromptLine[] = cabinetHit
      ? cabinetPromptLines(state, LOCAL_PLAYER_ID, slotNumber(cabinetHit)).map((line) => ({
        text: formatPrompt(line.text, keyBindings),
        enabled: line.enabled,
      }))
      : [];
    const promptActionable =
      mode === 'walking'
        ? pickpocketTarget
          ? !pickpocketTarget.empty
          : armedPrompt !== null || escortHit || (!escortBlocked && (currentHit?.actionable ?? false))
        : mode === 'sitting' || mode === 'hiding';

    // The cash readout hides what every table still animating has paid.
    const hudState = lounge.hudState();
    const hudPlayer = hudState.players[LOCAL_PLAYER_ID];
    const unrevealed: RevealTable[] = [];
    if (rouletteTable3d?.isSpinning()) unrevealed.push('roulette');
    if (world?.getDiceTable().isRolling()) unrevealed.push('dice');
    if (mode === 'slots' && slotsView.isSpinning()) unrevealed.push('slots');
    const cashOverrideCents = hudPlayer && unrevealed.length > 0
      ? cashBeforeReveal(hudPlayer, unrevealed)
      : undefined;

    hud.update(hudState, LOCAL_PLAYER_ID, promptText, promptActionable, {
      showCrosshair: mode === 'walking',
      cashOverrideCents,
      toolbarPosition: CASINO_VIEW_MODES.has(mode) ? 'top-left' : 'bottom',
      stamina: world?.getStaminaState(),
      showStamina: onHisOwn(),
      espressoActive,
      buffChips: buffChips(state, LOCAL_PLAYER_ID),
      pursued: state.phase === 'shift' && (guards?.isPursuing() ?? false),
      holdProgress: Math.max(
        pickpocketHold.progress,
        panelPress.progress,
        armedAction?.hold.progress ?? 0,
        jobActions.holdProgress,
        scavengeActions.progress,
        hiding.progress,
        crossings.vent.progress,
        staffWingActions.progress,
        sabotageActions.progress,
      ),
      hint: cabinetLines.length > 0 ? cabinetLines : walkingHint,
      objective: onHisOwn() ? hudObjective(escortObjective, state, guards?.hasTail() ?? false, carriesDeed(state)) : null,
      jobs: state.phase === 'shift'
        ? { done: jobsDoneCount(state), total: countedJobs(state.jobs).length }
        : null,
    });

    requestAnimationFrame(tick);
  };

  requestAnimationFrame(tick);
}

if (typeof document !== 'undefined') void bootstrap().catch((err: unknown) => {
  console.error('Failed to initialize Pay to Work:', err);
  const message =
    err instanceof Error && err.message
      ? err.message
      : 'WebGL or graphics initialization failed.';
  const startBtn = document.querySelector<HTMLButtonElement>('.title-start-btn');
  if (startBtn) {
    startBtn.textContent = 'Failed to Initialize';
    startBtn.disabled = true;
  }
  const controlsEl = document.querySelector<HTMLElement>('.title-controls');
  if (controlsEl) {
    controlsEl.textContent = `Error: ${message} — Ensure WebGL is enabled and reload.`;
    controlsEl.style.color = '#ff6b6b';
  } else {
    const app = document.getElementById('app');
    if (app) {
      app.textContent = `Failed to initialize Pay to Work: ${message}`;
    }
  }
});
