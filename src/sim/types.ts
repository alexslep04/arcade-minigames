/**
 * Pure, engine-agnostic simulation types for Pay to Work.
 * Zero Three.js, Rapier, or DOM dependencies so src/sim/ can run on a server in V2B.
 */

export type PlayerId = string;

export type Rng = () => number;

export type Phase = 'pre_shift' | 'shift' | 'report' | 'fired';

export type EventId =
  | 'happy_hour'
  | 'inflation'
  | 'high_stakes'
  | 'jackpot_night'
  | 'free_samples'
  | 'corporate_greed'
  | 'one_hit_wonder'
  | 'ticket_flood';

export type UpgradeId =
  | 'sticky_fingers'
  | 'ticket_printer'
  | 'deep_pockets'
  | 'loyalty_card'
  | 'piggy_bank'
  | 'spare_change'
  | 'double_trouble';

export type MachineId =
  | 'snake'
  | 'brick_breaker'
  | 'space_shooter'
  | 'whack_a_mole'
  | 'stack_attack'
  | 'laser_dodge'
  | 'pong_blitz'
  | 'asteroids'
  | 'flappy_neon'
  | 'pac_maze'
  | 'crossy_lane'
  | 'missile_command'
  | 'reaction_rush'
  | 'dino_runner'
  | 'memory_matrix'
  | 'target_gallery'
  | 'rhythm_beat'
  | 'pinball_blitz'
  | 'air_hockey'
  | 'centipede_zap'
  | 'skee_roll'
  | 'hoop_shot'
  | 'neon_drift'
  | 'wire_runner';

export type DrinkId =
  | 'espresso'
  | 'liquid_luck'
  | 'double_shot'
  | 'cold_brew'
  | 'lounge_lizard'
  | 'high_roller'
  | 'tap_water';

/** The six Fizz-O-Matic drinks, also available by choice at the Deluxe. */
export type SodaId =
  | 'fizz_rush'
  | 'steady_cola'
  | 'glow_grape'
  | 'quick_ginger'
  | 'endless_energy'
  | 'lucky_lime';

export interface LoanSharkState {
  debtCents: number;
  overdueShifts: number;
  borrowedThisShift: boolean;
  lastGarnishedCents: number;
}

/** The tables whose settled bet stays hidden while their animation runs. */
export type RevealTable = 'roulette' | 'dice' | 'slots';

export interface BarBuffState {
  espressoActive: boolean;
  liquidLuckPlaysRemaining: number;
  doubleShotActive: boolean;
  coldBrewActive: boolean;
  /** The `timeRemainingSeconds` at which Lounge Lizard ends; null when not bought. */
  loungeLizardEndsAtSeconds: number | null;
  highRollerBetsLeft: number;
  /** What High Roller added to each table's last settled bet; 0 when it added nothing. */
  highRollerBonusCents: Readonly<Record<RevealTable, number>>;
  boughtDrinksThisShift: DrinkId[];
  /** The last soda bought. `endsAtSeconds` is the `timeRemainingSeconds` at which it ends. */
  vending: { soda: SodaId; endsAtSeconds: number } | null;
}

export type Suit = 'spades' | 'hearts' | 'diamonds' | 'clubs';

export type Rank =
  | 'A'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '10'
  | 'J'
  | 'Q'
  | 'K';

export interface Card {
  suit: Suit;
  rank: Rank;
}

export type BlackjackPhase = 'betting' | 'player_turn' | 'resolved';

export type BlackjackOutcome = 'win' | 'lose' | 'push' | 'blackjack' | null;

export interface BlackjackHandState {
  phase: BlackjackPhase;
  shoe: Card[];
  playerHand: Card[];
  dealerHand: Card[];
  betCents: number;
  outcome: BlackjackOutcome;
  payoutCents: number;
}

export type RouletteBetType =
  | 'red'
  | 'black'
  | 'odd'
  | 'even'
  | 'low'
  | 'high'
  | 'dozen_1'
  | 'dozen_2'
  | 'dozen_3'
  | 'straight';

export interface RouletteBet {
  id: string;
  betType: RouletteBetType;
  straightNumber?: number;
  amountCents: number;
}

export interface RouletteState {
  pendingBets: RouletteBet[];
  lastWinningNumber: number | null;
  lastWinningColor: 'green' | 'red' | 'black' | null;
  lastPayoutCents: number;
  lastTotalWageredCents: number;
}

export type SlotSymbol =
  | 'cherry'
  | 'lemon'
  | 'bell'
  | 'star'
  | 'seven'
  | 'ticket_trap';

export interface SlotsSpinResult {
  reels: [SlotSymbol, SlotSymbol, SlotSymbol];
  betCents: number;
  payoutCents: number;
  label: string;
}

export type BaccaratBetTarget = 'player' | 'banker' | 'tie';

export type BaccaratOutcome = 'player_win' | 'banker_win' | 'tie' | null;

export interface BaccaratState {
  phase: 'betting' | 'resolved';
  shoe: Card[];
  playerHand: Card[];
  bankerHand: Card[];
  betTarget: BaccaratBetTarget | null;
  betCents: number;
  outcome: BaccaratOutcome;
  payoutCents: number;
  playerTotal: number;
  bankerTotal: number;
}

export type DiceBetTarget = 'under_7' | 'over_7' | 'exact_7';

export interface DiceBet {
  target: DiceBetTarget;
  amountCents: number;
}

export interface HighLowDiceState {
  phase: 'betting' | 'resolved';
  betTarget: DiceBetTarget | null;
  betCents: number;
  dice: [number, number] | null;
  total: number | null;
  won: boolean | null;
  payoutCents: number;
  /** Walk-up felt chips (stakes already deducted from cash), settled by `DICE_ROLL_BETS`. */
  pendingBets: DiceBet[];
}

export type MoneyWheelTier = 1 | 2 | 5 | 10 | 20 | 40;

export interface MoneyWheelState {
  phase: 'betting' | 'resolved';
  betTier: MoneyWheelTier | null;
  betCents: number;
  landedSegmentIndex: number | null;
  landedTier: MoneyWheelTier | null;
  won: boolean | null;
  payoutCents: number;
}

export type CasinoWarOutcome =
  | 'win'
  | 'lose'
  | 'surrender'
  | 'war_win'
  | 'war_lose'
  | null;

export interface CasinoWarState {
  phase: 'betting' | 'tie' | 'resolved';
  shoe: Card[];
  playerCard: Card | null;
  dealerCard: Card | null;
  warPlayerCard: Card | null;
  warDealerCard: Card | null;
  betCents: number;
  warBetCents: number;
  outcome: CasinoWarOutcome;
  payoutCents: number;
}

export type PlinkoDirection = 'L' | 'R';

export interface PlinkoState {
  phase: 'betting' | 'resolved';
  column: number | null;
  betCents: number;
  path: PlinkoDirection[];
  bucketIndex: number | null;
  multiplier: number | null;
  payoutCents: number;
}

export type MonteCup = 0 | 1 | 2;

export interface ThreeCardMonteState {
  phase: 'betting' | 'picking' | 'resolved';
  betCents: number;
  initialCup: MonteCup | null;
  swaps: [MonteCup, MonteCup][];
  winningCup: MonteCup | null;
  pickedCup: MonteCup | null;
  won: boolean | null;
  payoutCents: number;
}

export type ScratchTierId = 'employee_appreciation' | 'tax_refund' | 'executive_bonus';

export type ScratchPanelIndex = 0 | 1 | 2;

export interface ScratchOffState {
  phase: 'idle' | 'scratching' | 'resolved';
  tierId: ScratchTierId | null;
  ticketCostCents: number;
  /** Multiplier symbol printed under each panel (3 matching = win). */
  panels: [number, number, number] | null;
  revealed: [boolean, boolean, boolean];
  multiplier: number;
  payoutCents: number;
  credited: boolean;
}

export interface ActiveMachinePlay {
  machineId: MachineId;
  paidCents: number;
  wasFree: boolean;
  isDoubleTrouble: boolean;
  priorMachinePlaysThisShift?: number;
  /** Cabinet slot being played, when known; its daily record is at stake. */
  slotIndex?: number;
}

export interface DailyChallenge {
  machineId: MachineId;
  targetScore: number;
  awarded: boolean;
}

export interface PlayerShiftStats {
  ticketsEarned: number;
  machinePlays: Record<MachineId, number>;
  machineTickets: Record<MachineId, number>;
  blackjackHandsPlayed: number;
  blackjackNetCents: number;
  rouletteSpins: number;
  rouletteNetCents: number;
  slotsSpins: number;
  slotsNetCents: number;
  casinoNetCents: number;
  freePlaysTriggered: number;
  refundsTriggered: number;
  cashSpentCents: number;
}

export type DisguiseId = 'default' | 'trench_coat' | 'neon_shades' | 'chef_hat'
  | 'tourist_shirt' | 'fake_mustache' | 'mascot_head';

/** The pickpocket minigame's display: the pocket a lift would take from and what is left in it. */
export interface NpcPocket {
  kind: 'cash' | 'tickets';
  amount: number;
}

/** Where a customer stands decides which pocket a lift tries first. */
export type PocketArea = 'arcade' | 'casino' | 'restroom' | 'bar';

/** Spec 3.5: one per customer per shift; lifts drain it until both pockets are empty. */
export interface CustomerPurse {
  cash: number;
  tickets: number;
  cashLeft: number;
  ticketsLeft: number;
  /** The pocket tried first away from the arcade floor and the casino. */
  coin: 'cash' | 'tickets';
}

/** Per-cabinet economy; every array is parallel to `machineSlotAssignment`. */
export interface CabinetEconomyState {
  coinBoxCents: number[];
  hopperTickets: number[];
  hopperPulledTickets: number[];
  broken: boolean[];
  boostRunsLeft: number[];
  /** `timeRemainingSeconds` at which the next breakdown is due. */
  nextBreakdownAtSeconds: number;
}

/** A physical item taken from, and returned to, its home spot. */
export type ToolId =
  | 'cabinetKey'
  | 'toolkit'
  | 'mop'
  | 'skimmer'
  | 'jukeboxKey'
  | 'plunger'
  | 'wireClippers'
  | 'repairKit';

/** The one tool in hand (reset every shift) and run-persistent Override Cards. */
export interface StaffState {
  heldTool: ToolId | null;
  overrideCards: number;
}

/** An item carried from one spot to another to finish a job. */
export type JobItemKind = 'trash' | 'crate' | 'soap' | 'prize_box' | 'bottle_crate' | 'ticket_roll';

/** The one thing in the player's hands: a tool, collected glasses, a carried job item or the deed. */
export type HeldItem =
  | { kind: 'tool'; tool: ToolId }
  | { kind: 'glasses'; jobId: string; count: number }
  /** `delivered`: how many boxes of the job are already at the Prize Counter. */
  | { kind: 'prize_box'; jobId: string; delivered: number }
  | { kind: Exclude<JobItemKind, 'prize_box'>; jobId: string }
  /** V5D D5: the stolen deed; only a catch or the shift's end takes it from you. */
  | { kind: 'deed' };

/** A bay of the storage hall's shelves: rack, side, tier and column. */
export type ShelfBayId = `shelf_${number}_${number}_${number}_${number}`;

/** What fits on a shelf: any tool, or a small job supply, which stays its job's. */
export type ShelfItem = Extract<HeldItem, { kind: 'tool' }> | { kind: 'soap' | 'ticket_roll'; jobId: string };

/** V9: today's shelves in the storage hall. Plain data; see shelves.ts. */
export interface ShelvesState {
  /** Which bays are free all day, and what the rest hold. */
  seed: number;
  /** What was put in the free ones, by bay, and by whom. Emptied at shift end. */
  stored: Partial<Record<ShelfBayId, { item: ShelfItem; playerId: PlayerId }>>;
}

export type TamperAction = 'skim' | 'pull' | 'boost' | 'wipe';

export type JobType =
  | 'repair'
  | 'clean_spill'
  | 'unjam_claw'
  | 'collect_glasses'
  | 'take_trash'
  | 'repair_jukebox'
  | 'restock_vending'
  | 'refill_soap'
  | 'unclog_toilet'
  | 'restock_stockroom'
  | 'restore_power'
  | 'restock_bar'
  | 'load_ticket_rolls';

export type JobStatus = 'open' | 'done';

/** What a job of this type is done on; see `ShiftJob.target`. */
export interface JobTarget {
  type: JobType;
  target: number;
}

export interface ShiftJob {
  id: string;
  type: JobType;
  /** Cabinet slot (repair and ticket rolls), or an index into the job type's own spots. */
  target: number;
  status: JobStatus;
  /**
   * Glasses picked so far, or 1 while an item job's item is in hand or on a shelf; 0 for other
   * job types. `restock_stockroom` counts every take and every delivery, so it is
   * odd while a box is in hand.
   */
  progress: number;
}

export interface ShiftJobsState {
  /** The current board's four, then the extra job if there is one. */
  list: ShiftJob[];
  /** For the current board. */
  bonusAwarded: boolean;
  /** The repair targets of the board before this one, last shift's included. */
  previousRepairSlots: number[];
  /** Which board of the shift this is. Absent on the first, which is board 0: read it with `boardNumber`. */
  board?: number;
  /** Counted jobs only. Absent on the first board, meaning none. */
  doneOnEarlierBoards?: number;
}

export type ScavengeZone = 'lobby' | 'hall' | 'west' | 'snack' | 'bar' | 'restroom' | 'casino';

export type Find =
  | { kind: 'cash'; cents: number }
  | { kind: 'tickets'; tickets: number }
  | { kind: 'wallet'; walletId: string; cashCents: number };

/** An active hiding spot this shift; `spot` indexes `SCAVENGE_SPOT_ZONES`. */
export interface ScavengeSpot {
  spot: number;
  find: Find;
  found: boolean;
}

export interface Wallet {
  id: string;
  cashCents: number;
}

/**
 * A keycard, good only in `shift`. Lifted from a guard it opens the security room, the manager's
 * office and the way to the vault; from a maintenance worker, the electrical room.
 */
export interface SecurityKey {
  shift: number;
  /** A worker's. Absent on a guard's. */
  maintenance?: true;
}

/** V4 E3: the guard bar's zones: what a lift on a guard takes, or a bust. */
export type GuardLoot = 'bust' | 'radio' | 'keycard' | 'cash';
/** The same on a maintenance worker, who has no radio. */
export type WorkerLoot = Exclude<GuardLoot, 'radio'>;

export type LockerItem =
  | { kind: 'tool' }
  | { kind: 'wallet'; walletId: string }
  | { kind: 'plushie' }
  | { kind: 'disguise'; disguiseId: DisguiseId }
  | { kind: 'key' } & SecurityKey
  | { kind: 'cash'; cents: number }
  | { kind: 'tickets'; count: number }
  | { kind: 'counterfeits'; count: number };

/** V6: what Dez can tell; see tips.ts. */
export type TipId = 'skimmer' | 'wire_clippers' | 'cabinet_key' | 'toolkit' | 'outfits' | 'pockets'
  | 'keycards' | 'locker' | 'counterfeits' | 'heist_lobby' | 'heist_code' | 'heist_getaway';

export interface PlayerState {
  staff: StaffState;
  /**
   * Small items, kept across shifts until a new run; they never fill your hands.
   * Only half the counterfeits (fake tickets) carried are kept at shift end.
   */
  pockets: {
    wallets: Wallet[];
    plushies: number;
    securityKeys: SecurityKey[];
    radios: number;
    counterfeits: number;
  };
  /**
   * The employee room locker: kept like pockets, and a shakedown never touches it.
   * `disguises` is always a subset of `wardrobe.unlocked` (still "owned").
   * Its cash, tickets and counterfeits stay whole at shift end; its tickets never count toward quota.
   */
  locker: {
    tool: ToolId | null;
    wallets: Wallet[];
    plushies: number;
    disguises: DisguiseId[];
    securityKeys: SecurityKey[];
    cashCents: number;
    tickets: number;
    counterfeits: number;
  };
  wardrobe: {
    unlocked: DisguiseId[];
    equipped: DisguiseId;
    wantedOutfitsThisShift: DisguiseId[];
    clawPaid: boolean;
  };
  crime: {
    stolenCashCents: number;
    stolenTickets: number;
    arrestsThisShift: number;
    shakedownActive: boolean;
    /** The outfit the trespass alarm is for; it is active only while that outfit is worn. */
    alarmOutfit: DisguiseId | null;
  };
  id: PlayerId;
  /** Dez's tips bought this run, first bought first. Absent before the first one. */
  tips?: readonly TipId[];
  cashCents: number;
  /** Taken next shift, after Frank, from the carried cash and then the locker's, for tools still out at shift end. */
  nextShiftDeductionCents: number;
  /**
   * Spec 3.4: one shift with a tail guard; never stacks. NEXT_SHIFT turns `pendingNextShift` into
   * `activeThisShift`; fakes spotted between shifts set `activeThisShift` for the shift about to start.
   */
  penalty: { pendingNextShift: boolean; activeThisShift: boolean };
  blackjack: BlackjackHandState;
  roulette: RouletteState;
  baccarat: BaccaratState;
  highLowDice: HighLowDiceState;
  moneyWheel: MoneyWheelState;
  casinoWar: CasinoWarState;
  plinko: PlinkoState;
  threeCardMonte: ThreeCardMonteState;
  scratchOff: ScratchOffState;
  lastSlotsResult: SlotsSpinResult | null;
  activeMachine: ActiveMachinePlay | null;
  loan: LoanSharkState;
  barBuffs: BarBuffState;
  shiftStats: PlayerShiftStats;
}

export type UpgradeLevels = Record<UpgradeId, number>;

export interface ShiftReport {
  shift: number;
  quota: number;
  quotaMet: boolean;
  /** Set when the player walked out with the deed: the shift passed and no quota was taken. */
  quotaWaived?: true;
  ticketsBeforeDeduction: number;
  /** Tickets above quota at clock-out; every carried ticket when the quota was waived. */
  excessTickets: number;
  /** The part of `excessTickets` that starts the next shift. */
  ticketsCarriedOver: number;
  cashCarriedOverCents: number;
  /** The part of the carried counterfeits that starts the next shift; the locker's are not in it. */
  counterfeitsCarriedOver: number;
  /** What the locker keeps whole; all 0 when the run ended. */
  lockerCashCents: number;
  lockerTickets: number;
  lockerCounterfeits: number;
  timeRemainingSeconds: number;
  ticketsEarned: number;
  machinePlays: Record<MachineId, number>;
  machineTickets: Record<MachineId, number>;
  casinoNetCents: number;
  blackjackNetCents: number;
  rouletteNetCents: number;
  slotsNetCents: number;
  freePlaysTriggered: number;
  refundsTriggered: number;
  title: string;
  remark: string;
  hrNote: string;
  /** On every board of the shift. */
  jobsCompleted: number;
  /** Charged next shift, to the carried cash and then the locker's, for tools still out when a passed shift ended. */
  equipmentFineCents: number;
  unreturnedTools: ToolId[];
  /** What security confiscated at shift end, and whether next shift is a penalty shift. */
  contraband: { skimmerTaken: boolean; clippersTaken: boolean; keysTaken: number; penaltyNextShift: boolean };
}

/** V4 F1/F2: what is off now, and which cuts this shift has used. */
export interface PowerState {
  outage: boolean;
  powerCut: boolean;
  camerasDown: boolean;
  camerasCut: boolean;
}

/** V5D D1: how far the player is in buying the arcade. */
export interface DeedState {
  payments: 0 | 1 | 2 | 3 | 4;
  /** At most one payment between two shifts. */
  paidThisBreak: boolean;
  /** Which step of the quota schedule this shift is on; 1 is the first. */
  quotaStep: number;
  owner: 'bought' | 'stolen' | null;
}

/** V5D D5: the vault this shift; a new one every shift, with no draw. */
export interface HeistState {
  /** Four digits, known once the manager's safe is open. This shift only. */
  code: string | null;
  /** How many of the three dials are open. */
  dialsOpen: 0 | 1 | 2 | 3;
  /** `gone`: walked out with this shift. */
  deed: 'vault' | 'hands' | 'gone';
  /** Shut for the rest of the shift after a catch. */
  sealed: boolean;
}

export interface GameState {
  phase: Phase;
  shift: number;
  timeRemainingSeconds: number;
  tickets: number;
  quota: number;
  deed: DeedState;
  heist: HeistState;
  activeEvents: EventId[];
  lastEvents: EventId[];
  jackpotMachineId: MachineId | null;
  machineSlotAssignment: MachineId[];
  /** Today's best raw score per cabinet slot, parallel to `machineSlotAssignment`. */
  cabinetRecords: number[];
  cabinets: CabinetEconomyState;
  jobs: ShiftJobsState;
  shelves: ShelvesState;
  scavenge: { spots: ScavengeSpot[] };
  /** Dez's prices and stock, fixed for the shift. */
  fence: {
    walletPriceCents: number;
    stock: { disguiseId: DisguiseId; priceCents: number }[];
    cardSold: boolean;
    /** Fake tickets sold this shift, up to COUNTERFEITS_PER_SHIFT. */
    counterfeitsSold: number;
    /** Tips sold this shift, up to TIPS_PER_SHIFT. Absent before the first one. */
    tipsSold?: number;
  };
  /** Index i belongs to `customer_${i}`; re-rolled every shift. */
  purses: CustomerPurse[];
  /** This shift's thefts from security and the staff wing; reset every shift with no roll. */
  security: {
    /** The guards and workers a lift was tried on this shift, by id, busts included. */
    guardsLifted: string[];
    safeCracked: boolean;
    drawerTaken: boolean;
    stockroomTaken: boolean;
    /** The loot shakedowns confiscated: never the guard's cut, never contraband. */
    evidence: { cashCents: number; tickets: number; wallets: Wallet[] };
  };
  /** Reset every shift with no roll; an outage never outlives its shift. */
  power: PowerState;
  dailyChallenge: DailyChallenge;
  upgrades: UpgradeLevels;
  teamArcadePlaysThisRun: number;
  teamArcadePlaysThisShift: number;
  teamMachinePlaysThisShift: Record<MachineId, number>;
  players: Record<PlayerId, PlayerState>;
  lastReport: ShiftReport | null;
  totalTicketsEarned: number;
  totalCashGambledCents: number;
  /** For the ending screens; see runTotals.ts. */
  runTotals: {
    cashEarnedCents: number;
    /** Board jobs, as on the shift report: restoring the power is not one. */
    jobsDone: number;
    timesCaught: number;
  };
}

export type Action =
  | { type: 'CLAW_PAY_TICKETS'; playerId: PlayerId }
  | { type: 'CLAW_WIN_PRIZE'; playerId: PlayerId }
  | { type: 'CLAW_CANCEL'; playerId: PlayerId }
  | { type: 'EQUIP_DISGUISE'; playerId: PlayerId; disguiseId: DisguiseId }
  /** `outfit` flags that outfit (a witness report of an earlier look) instead of the equipped one. */
  | { type: 'MARK_OUTFIT_WANTED'; playerId: PlayerId; outfit?: DisguiseId }
  | {
      type: 'PICKPOCKET_RESOLVE';
      playerId: PlayerId;
      npcId: string;
      /** Where the customer stood when the lift began. */
      area: PocketArea;
      percent: number;
      witnessed?: boolean;
    }
  /** `loot` is the zone the press landed on; the world starts the shakedown on a bust. */
  | { type: 'PICKPOCKET_GUARD'; playerId: PlayerId; guardId: string; loot: GuardLoot; witnessed?: boolean }
  | { type: 'PICKPOCKET_WORKER'; playerId: PlayerId; workerId: string; loot: WorkerLoot; witnessed?: boolean }
  /** `witnessed` on a staff wing theft marks the outfit wanted. */
  | { type: 'SAFE_CRACK'; playerId: PlayerId; witnessed?: boolean }
  | { type: 'DESK_DRAWER_TAKE'; playerId: PlayerId; witnessed?: boolean }
  | { type: 'STOCKROOM_TAKE'; playerId: PlayerId; choice: 'tickets' | 'disguise'; witnessed?: boolean }
  | { type: 'EVIDENCE_TAKE'; playerId: PlayerId; witnessed?: boolean }
  /** Security saw the player in a locked room without a job pass. */
  | { type: 'TRESPASS_ALARM'; playerId: PlayerId }
  /** The two cuts, once a shift each, with the wire clippers; `witnessed` marks the outfit wanted. */
  | { type: 'POWER_CUT'; playerId: PlayerId; witnessed?: boolean }
  | { type: 'CAMERA_CUT'; playerId: PlayerId; witnessed?: boolean }
  | { type: 'POWER_RESTORED' }
  | { type: 'CAMERAS_RESTORED' }
  /** `inVault`: caught anywhere on the vault's side of the basement, which seals the vault. */
  | { type: 'SECURITY_SHAKEDOWN_BEGIN'; playerId: PlayerId; inVault?: boolean }
  | {
      type: 'SECURITY_SHAKEDOWN_RESOLVE';
      playerId: PlayerId;
      slotIndex: number;
      baseTickets: number;
      forfeited?: boolean;
    }
  | { type: 'NPC_MACHINE_SESSION'; slotIndex: number }
  /** A maintenance worker fixed the random breakdown at this slot. */
  | { type: 'WORKER_REPAIR_CABINET'; slotIndex: number }
  | { type: 'CABINET_TAMPER'; playerId: PlayerId; slotIndex: number; tamper: TamperAction }
  | { type: 'TAKE_TOOL'; playerId: PlayerId; tool: ToolId }
  | { type: 'RETURN_TOOL'; playerId: PlayerId; tool: ToolId }
  /** Puts what is in hand in a free bay, or takes what was put there; see shelves.ts. */
  | { type: 'SHELF_PUT' | 'SHELF_TAKE'; playerId: PlayerId; bay: ShelfBayId }
  | { type: 'LOCKER_STORE'; playerId: PlayerId; item: LockerItem }
  | { type: 'LOCKER_TAKE'; playerId: PlayerId; item: LockerItem }
  | { type: 'JOB_COMPLETE'; playerId: PlayerId; jobId: string }
  | { type: 'JOB_PICK_GLASS'; playerId: PlayerId }
  | { type: 'JOB_TAKE_ITEM'; playerId: PlayerId; jobId: string }
  | { type: 'JOB_DELIVER_ITEM'; playerId: PlayerId; jobId: string }
  /** Four new jobs for a finished board. `busyTargets`: what is in use, and so must not break now. */
  | { type: 'JOBS_REFRESH'; playerId: PlayerId; busyTargets: readonly JobTarget[] }
  | { type: 'SEARCH_SPOT'; playerId: PlayerId; spot: number }
  | { type: 'RETURN_WALLET'; playerId: PlayerId; walletId: string }
  | { type: 'EMPTY_WALLET'; playerId: PlayerId; walletId: string }
  /** `guardSees` is the world's line-of-sight check at the moment of the deal. */
  | {
      type: 'FENCE_SELL';
      playerId: PlayerId;
      item:
        | { kind: 'wallet'; walletId: string }
        | { kind: 'plushie' }
        | { kind: 'key' } & SecurityKey
        | { kind: 'radio' };
      guardSees: boolean;
    }
  | {
      type: 'FENCE_BUY';
      playerId: PlayerId;
      item:
        | { kind: 'disguise'; disguiseId: DisguiseId }
        | { kind: 'card' }
        /** Only a count from COUNTERFEIT_BATCHES is sold. */
        | { kind: 'counterfeits'; count: number }
        | { kind: 'tip'; tipId: TipId };
      guardSees: boolean;
    }
  | { type: 'START_RUN' }
  /** `counterfeits`: how many of the price's tickets are fake, 0 when missing. Over half risks being caught. */
  | { type: 'BUY_UPGRADE'; playerId: PlayerId; upgradeId: UpgradeId; counterfeits?: number }
  /** One of the four payments for the arcade, before a shift; see `deedPaymentRefusal`. */
  | { type: 'DEED_PAY'; playerId: PlayerId }
  /** The vault's dials, in order; the third puts the deed in empty hands. */
  | { type: 'HEIST_DIAL_OPEN'; playerId: PlayerId; dial: 0 | 1 | 2 }
  /** Out of the front entrance with the deed: ends the shift as a pass, with no quota taken. */
  | { type: 'HEIST_ESCAPE'; playerId: PlayerId }
  | { type: 'START_SHIFT'; playerId: PlayerId }
  | { type: 'PAY_MACHINE_ENTRY'; playerId: PlayerId; machineId: MachineId; slotIndex?: number }
  /** Leaving a cabinet game before its start: undoes PAY_MACHINE_ENTRY exactly. */
  | { type: 'CANCEL_MACHINE_ENTRY'; playerId: PlayerId }
  | {
      type: 'RECORD_ARCADE_RESULT';
      playerId: PlayerId;
      machineId: MachineId;
      baseTickets: number;
      forfeited?: boolean;
    }
  | { type: 'CLOCK_OUT'; playerId: PlayerId }
  | { type: 'TICK_TIMER'; deltaSeconds: number }
  | { type: 'NEXT_SHIFT' }
  | { type: 'BJ_PLACE_BET'; playerId: PlayerId; amountCents: number }
  | { type: 'BJ_HIT'; playerId: PlayerId }
  | { type: 'BJ_STAND'; playerId: PlayerId }
  | { type: 'BJ_DOUBLE_DOWN'; playerId: PlayerId }
  | { type: 'BJ_CANCEL_ACTIVE_HAND'; playerId: PlayerId }
  | {
      type: 'ROULETTE_PLACE_BET';
      playerId: PlayerId;
      betType: RouletteBetType;
      straightNumber?: number;
      amountCents: number;
    }
  | { type: 'ROULETTE_CLEAR_BETS'; playerId: PlayerId }
  | { type: 'ROULETTE_SPIN'; playerId: PlayerId }
  | { type: 'ROULETTE_CANCEL_BETS'; playerId: PlayerId }
  | { type: 'SLOTS_SPIN'; playerId: PlayerId; amountCents: number }
  | {
      type: 'BACCARAT_BET';
      playerId: PlayerId;
      target: BaccaratBetTarget;
      betCents: number;
    }
  | { type: 'BACCARAT_RESET'; playerId: PlayerId }
  | {
      type: 'DICE_ROLL';
      playerId: PlayerId;
      target: DiceBetTarget;
      betCents: number;
    }
  | { type: 'DICE_RESET'; playerId: PlayerId }
  | {
      type: 'DICE_PLACE_BET';
      playerId: PlayerId;
      target: DiceBetTarget;
      amountCents: number;
    }
  | { type: 'DICE_CLEAR_BETS'; playerId: PlayerId }
  | { type: 'DICE_ROLL_BETS'; playerId: PlayerId }
  | {
      type: 'MONEY_WHEEL_SPIN';
      playerId: PlayerId;
      tier: MoneyWheelTier;
      betCents: number;
    }
  | { type: 'MONEY_WHEEL_RESET'; playerId: PlayerId }
  | { type: 'CASINO_WAR_BET'; playerId: PlayerId; betCents: number }
  | { type: 'CASINO_WAR_SURRENDER'; playerId: PlayerId }
  | { type: 'CASINO_WAR_GO_TO_WAR'; playerId: PlayerId }
  | { type: 'CASINO_WAR_RESET'; playerId: PlayerId }
  | {
      type: 'PLINKO_DROP';
      playerId: PlayerId;
      column: number;
      betCents: number;
    }
  | { type: 'PLINKO_RESET'; playerId: PlayerId }
  | { type: 'MONTE_START'; playerId: PlayerId; betCents: number }
  | { type: 'MONTE_PICK'; playerId: PlayerId; cupIndex: MonteCup }
  | { type: 'MONTE_RESET'; playerId: PlayerId }
  | { type: 'SCRATCH_BUY'; playerId: PlayerId; tierId: ScratchTierId }
  | {
      type: 'SCRATCH_REVEAL';
      playerId: PlayerId;
      panelIndex: ScratchPanelIndex;
    }
  | { type: 'SCRATCH_RESET'; playerId: PlayerId }
  | { type: 'LOAN_BORROW'; playerId: PlayerId; principalCents: number }
  | { type: 'LOAN_REPAY'; playerId: PlayerId; amountCents: number }
  | { type: 'BAR_BUY_DRINK'; playerId: PlayerId; drinkId: DrinkId }
  | { type: 'VEND_BUY'; playerId: PlayerId; machine: number }
  | { type: 'VEND_BUY'; playerId: PlayerId; machine: 'deluxe'; soda: SodaId };
