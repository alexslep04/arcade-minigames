import type {
  DrinkId,
  EventId,
  JobType,
  MachineId,
  MoneyWheelTier,
  PlayerId,
  ScavengeZone,
  ScratchTierId,
  SodaId,
  UpgradeId,
} from './types';

export const SHIFT_DURATION_SECONDS = 720;
/** Share of the tickets above quota that carries into the next shift. */
export const TICKET_CARRYOVER_RATE = 0.5;
export const COIN_BOX_START_CENTS = 200;
export const COIN_BOX_NPC_SESSION_CENTS = 100;
export const HOPPER_START_TICKETS = 120;
export const HOPPER_PULL_CAP_RATE = 0.4;
export const BOOST_RUNS = 3;
export const BOOST_PAYOUT_MULTIPLIER = 1.5;
export const BREAKDOWN_INTERVAL_SECONDS = [120, 180] as const;
export const MAX_BROKEN_CABINETS = 3;
export const JOBS_PER_SHIFT = 4;
export const MAX_JOBS_PER_TYPE = 2;
export const JOB_REWARD_CENTS: Record<JobType, number> = {
  repair: 400,
  clean_spill: 300,
  unjam_claw: 300,
  collect_glasses: 300,
  take_trash: 300,
  repair_jukebox: 400,
  restock_vending: 300,
  refill_soap: 300,
  unclog_toilet: 300,
  restock_stockroom: 300,
  restore_power: 300,
  restock_bar: 300,
  load_ticket_rolls: 300,
};
/** For every finished board. */
export const ALL_JOBS_BONUS_CENTS = 500;
/** With the shift's first finished board only. */
export const ALL_JOBS_BONUS_OVERRIDE_CARDS = 1;
/** Shift time a finished board stays up before four new jobs replace it. */
export const JOB_BOARD_REFRESH_SECONDS = 2.5;
export const SPILL_SPOT_COUNT = 9;
/** Layouts of glasses spread over the Token Tap; a glasses job's target picks one. */
export const GLASSES_SET_COUNT = 4;
export const GLASSES_PER_JOB = 3;
/** Prize boxes a restock job carries from the basement prize cage to the Prize Counter, one at a time. */
export const STOCKROOM_BOXES_PER_JOB = 1;
export const CLAW_MACHINE_COUNT = 3;
export const TRASH_BIN_COUNT = 6;
export const JUKEBOX_COUNT = 1;
export const VENDING_MACHINE_COUNT = 6;
export const SOAP_DISPENSER_COUNT = 6;
export const TOILET_COUNT = 10;
/** Hold times for the odd jobs done on the spot. */
export const TRASH_PULL_HOLD_SECONDS = 1;
export const JUKEBOX_REPAIR_HOLD_SECONDS = 3;
export const UNCLOG_HOLD_SECONDS = 3;
/** Hold time for each cabinet panel action; repair is the wiring puzzle's limit. */
export const PANEL_HOLD_SECONDS = {
  repair: 10,
  unjam: 3,
  skim: 3,
  pull: 3,
  boost: 3,
  wipe: 3,
} as const;
/** The zone of each candidate hiding spot, by spot index. */
export const SCAVENGE_SPOT_ZONES: readonly ScavengeZone[] = [
  'lobby', 'lobby', 'lobby', 'lobby',
  'hall', 'hall', 'hall', 'hall',
  'west', 'west', 'west', 'west',
  'snack', 'snack', 'snack',
  'bar', 'bar', 'bar', 'bar',
  'restroom', 'restroom', 'restroom',
  'casino', 'casino',
  'restroom', // the casino's
];
export const ACTIVE_SPOTS_PER_SHIFT = 8;
export const GLINT_RANGE_METERS = 6;
export const SEARCH_HOLD_SECONDS = 1;
export const FIND_WEIGHTS = { cash: 60, tickets: 35 } as const;
export const CASH_FIND_CENTS = [50, 150] as const;
export const TICKET_FIND_RANGE = [50, 300] as const;
/** Every shift hides one wallet; this is the chance of a second. */
export const SECOND_WALLET_CHANCE = 0.5;
export const WALLET_CASH_CENTS = [400, 1000] as const;
export const WALLET_RETURN_TICKETS = 100;
export const WALLET_SALE_PRICE_CENTS = [600, 1200] as const;
export const PLUSHIE_PRICE_CENTS = 200;
export const FENCE_CARD_PRICE_CENTS = 1000;
/** Fake tickets: they buy upgrades and never count toward quota. */
export const COUNTERFEIT_LABEL = 'Counterfeit Tickets';
/** The only amounts Dez sells them in. */
export const COUNTERFEIT_BATCHES: readonly { count: number; priceCents: number }[] = [
  { count: 500, priceCents: 500 },
  { count: 1000, priceCents: 1000 },
];
export const COUNTERFEITS_PER_SHIFT = 2000;
/** How many disguises can be on the player at once, worn or not. */
export const MAX_CARRIED_DISGUISES = 2;
export const FENCE_DISGUISE_STOCK_SIZE = 3;
export const FENCE_REFUSAL = "Not now — you're hot.";
/** Roaming customers `customer_0` … `customer_29`; each carries a purse per shift. */
export const CUSTOMER_NPC_COUNT = 30;
/** V4 E3: the guard bar's loot zones (% of the track), before Sticky Fingers. */
export const GUARD_BAR_ZONE_PERCENT = { radio: 8, keycard: 6, cash: 8 } as const;
/** The bust gap between two loot zones; Sticky Fingers never shrinks it. */
export const GUARD_BAR_BUST_GAP_PERCENT = 6;
/** Whole dollars lifted from a guard's cash zone. */
export const GUARD_CASH_DOLLARS = [3, 12] as const;
/** A maintenance worker's bar: his keycard, for the electrical room, and his cash. */
export const WORKER_BAR_ZONE_PERCENT = { keycard: 12, cash: 10 } as const;
export const WORKER_CASH_DOLLARS = [2, 8] as const;
/** What Dez pays for a guard's radio. */
export const RADIO_PRICE_CENTS = 800;
/** What Dez pays for a keycard, a guard's or a worker's, valid this shift or expired. */
export const KEY_PRICE_VALID_CENTS = 200;
export const KEY_PRICE_EXPIRED_CENTS = 100;
export const CLAW_MACHINE_TICKET_COST = 150;
export const CLAW_PLUSHIE_REFUND = 75;
export const SHAKEDOWN_PASS_FEE_RATE = 0.10;
export const SHAKEDOWN_FAIL_CUT_RATE = 0.50;
/** V4 E5: what a failed shakedown takes while the trespass alarm is on. */
export const SHAKEDOWN_ALARM_CUT_RATE = 1;
/** Whole dollars in the manager's safe, once a shift. */
export const SAFE_PAYOUT_DOLLARS = [15, 40] as const;
export const STOCKROOM_TICKETS = 150;
/** The hold on the desk drawer, the stockroom crates and the evidence locker. */
export const WING_HOLD_SECONDS = 2;
/** The hold breaks further than this from both the prop and the spot it is used from. */
export const WING_HOLD_RANGE_M = 1.2;
/** V4 F1/F2: the hold that cuts the power or the camera wires. */
export const SABOTAGE_HOLD_SECONDS = 3;
/** V4 F3: the hold that finishes the Restore Power job. */
export const RESTORE_POWER_HOLD_SECONDS = 5;
/** How long a maintenance worker takes to repair either cut. */
export const OUTAGE_REPAIR_SECONDS = 30;
/** How far a customer or a worker sees a crime: with the power on, and in an outage (V4 F3). */
export const BYSTANDER_WITNESS_M = 8;
export const OUTAGE_BYSTANDER_WITNESS_M = 3;
/** How far a guard sees: with the power on, and in an outage. */
export const GUARD_SIGHT_M = 16;
export const OUTAGE_GUARD_SIGHT_M = 6;
/** An outage widens a lift's prize zones this much. */
export const OUTAGE_POCKET_ZONE_SCALE = 2;
/** The most of the track a customer lift's prize zones may take: what Sticky Fingers II reaches on a distracted customer. */
export const POCKET_MAX_SUCCESS_SPAN_PERCENT = 96;
export const DAILY_CHALLENGE_REWARD_TICKETS = 200;
export const DAILY_CHALLENGE_TARGET_MULTIPLIER = 1.5;

export const LOCAL_PLAYER_ID: PlayerId = 'local';

export const MIN_BLACKJACK_BET_CENTS = 100;
export const BLACKJACK_BET_PRESETS_CENTS = [100, 200, 500] as const;

export const BLACKJACK_DECK_COUNT = 6;
export const BLACKJACK_RESHUFFLE_THRESHOLD = 0.25;

export const ROULETTE_CONFIG = {
  minBetCents: 50,
  chipPresetsCents: [50, 100, 200, 500] as readonly number[],
} as const;

export const SLOTS_CONFIG = {
  betPresetsCents: [50, 100, 200] as readonly number[],
} as const;

export const BACCARAT_CONFIG = {
  minBetCents: 100,
  betPresetsCents: [100, 200, 500] as const,
} as const;

export const HIGH_LOW_DICE_CONFIG = {
  minBetCents: 50,
  betPresetsCents: [50, 100, 200, 500] as const,
} as const;

// ---------------------------------------------------------------------------
// V2C-3A Cash-only casino games (canonical tables shared by sim, 3D, and views)
// ---------------------------------------------------------------------------

export const MONEY_WHEEL_TIERS: readonly MoneyWheelTier[] = [1, 2, 5, 10, 20, 40];

/** 24 painted segments, clockwise from index 0 (11x1, 7x2, 3x5, 1x10, 1x20, 1x40 JACKPOT). */
export const MONEY_WHEEL_SEGMENTS: readonly MoneyWheelTier[] = [
  1, 2, 1, 5, 1, 2, 1, 10, 1, 2, 1, 5, 1, 2, 40, 1, 2, 1, 5, 1, 2, 20, 1, 2,
];

export const MONEY_WHEEL_BETS: readonly number[] = [100, 200, 500];

export const CASINO_WAR_BETS: readonly number[] = [100, 200, 500];
export const CASINO_WAR_DECK_COUNT = 6;

/** Symmetric multiplier buckets, left (index 0) to right (index 10). */
export const PLINKO_BUCKETS: readonly number[] = [10, 5, 2, 1, 0.5, 0, 0.5, 1, 2, 5, 10];
export const PLINKO_BETS: readonly number[] = [50, 100, 200, 500];
/** Drop columns 0..4; column c starts above bucket position c+3. */
export const PLINKO_COLUMNS = 5;
/** Peg rows; each row bounces the chip half a bucket left or right. */
export const PLINKO_ROWS = 10;

export const MONTE_CUPS = 3;
export const MONTE_BETS: readonly number[] = [100, 200, 500];
export const MONTE_SWAP_COUNT = 11;
/** Shuffle tempo: the first and last swap of a linear speed-up ramp. */
export const MONTE_SWAP_START_SECONDS = 0.19;
export const MONTE_SWAP_END_SECONDS = 0.13;
export const MONTE_PAYOUT_MULTIPLIER = 2.5;

export interface ScratchTierConfig {
  id: ScratchTierId;
  name: string;
  costCents: number;
}

export const SCRATCH_TIERS: readonly ScratchTierConfig[] = [
  { id: 'employee_appreciation', name: 'Employee Appreciation', costCents: 100 },
  { id: 'tax_refund', name: 'Tax Refund', costCents: 200 },
  { id: 'executive_bonus', name: 'Executive Bonus', costCents: 500 },
];

/** Weighted instant-prize table (weights total 200, ~87% RTP). */
export const SCRATCH_PAYOUT_TABLE: readonly { multiplier: number; weight: number }[] = [
  { multiplier: 0, weight: 110 },
  { multiplier: 0.5, weight: 30 },
  { multiplier: 1, weight: 28 },
  { multiplier: 2, weight: 18 },
  { multiplier: 5, weight: 10 },
  { multiplier: 10, weight: 3 },
  { multiplier: 15, weight: 1 },
];

export interface ShiftScheduleEntry {
  quota: number;
}

const SHIFT_SCHEDULE_TABLE: readonly ShiftScheduleEntry[] = [
  { quota: 500 },
  { quota: 750 },
  { quota: 1150 },
  { quota: 1700 },
  { quota: 2450 },
  { quota: 3500 },
  { quota: 5000 },
  { quota: 7000 },
  { quota: 9800 },
  { quota: 13500 },
];

/** V5D D1: the arcade costs this much, this many times. */
export const DEED_PAYMENT_CENTS = 25_000;
export const DEED_PAYMENTS = 4;
/** The first payment's perk: arcade games each shift that cost nothing. */
export const DEED_FREE_GAMES = 3;
/** The second payment's perk, added to Overtime Pay's percentage. */
export const DEED_JOB_PAY_BONUS = 0.25;

/**
 * Returns the ticket quota for a 1-indexed step of the schedule. A run climbs one
 * step a shift; a deed payment sends it back to step 1 (`GameState.deed.quotaStep`).
 * Steps 1-10 follow the fixed V2C steeper table; steps 11+ scale it by
 * 1.38x, rounded to the nearest 50.
 */
export function getShiftSchedule(step: number): ShiftScheduleEntry {
  const normalizedStep = Math.max(1, Math.floor(step));
  if (normalizedStep <= SHIFT_SCHEDULE_TABLE.length) {
    return { ...SHIFT_SCHEDULE_TABLE[normalizedStep - 1] };
  }

  let { quota } = SHIFT_SCHEDULE_TABLE[SHIFT_SCHEDULE_TABLE.length - 1];

  for (let s = SHIFT_SCHEDULE_TABLE.length + 1; s <= normalizedStep; s++) {
    quota = Math.round((quota * 1.38) / 50) * 50;
  }

  return { quota };
}

export const ALL_MACHINE_IDS: readonly MachineId[] = [
  'snake',
  'brick_breaker',
  'space_shooter',
  'whack_a_mole',
  'stack_attack',
  'laser_dodge',
  'pong_blitz',
  'asteroids',
  'flappy_neon',
  'pac_maze',
  'crossy_lane',
  'missile_command',
  'reaction_rush',
  'dino_runner',
  'memory_matrix',
  'target_gallery',
  'rhythm_beat',
  'pinball_blitz',
  'air_hockey',
  'centipede_zap',
  'skee_roll',
  'hoop_shot',
  'neon_drift',
  'wire_runner',
] as const;

export const CABINETS_PER_MACHINE = 2;
/** So many different games have a third cabinet (V9). */
export const EXTRA_CABINET_SLOTS = 2;
export const TOTAL_ARCADE_CABINET_SLOTS =
  ALL_MACHINE_IDS.length * CABINETS_PER_MACHINE + EXTRA_CABINET_SLOTS;

export interface MachineScoreProfile {
  /** Every cabinet's record at the start of a shift, in raw base tickets. */
  houseRecord: number;
  /** Ceiling for NPC session scores. */
  skilledRun: number;
  /** The most a perfect run can pay. A shakedown accepts a tie with a record that stands there. */
  maxRun?: number;
}

// Most games were tuned to ~60-140 base tickets per skilled run; retune per game after playtest.
// The games listed by name pay more, or cap a perfect run: Skee-Roll, Neon Drift and Rhythm Beat
// have a `maxRun`, and their skilled runs sit below it.
export const MACHINE_SCORE_PROFILES: Record<MachineId, MachineScoreProfile> = {
  ...(Object.fromEntries(
    ALL_MACHINE_IDS.map((id) => [id, { houseRecord: 60, skilledRun: 120 }]),
  ) as Record<MachineId, MachineScoreProfile>),
  brick_breaker: { houseRecord: 180, skilledRun: 360 },
  skee_roll: { houseRecord: 400, skilledRun: 700, maxRun: 900 },
  hoop_shot: { houseRecord: 600, skilledRun: 1200 },
  neon_drift: { houseRecord: 330, skilledRun: 590, maxRun: 708 },
  wire_runner: { houseRecord: 200, skilledRun: 340 },
  rhythm_beat: { houseRecord: 60, skilledRun: 120, maxRun: 132 },
};

export interface MachineConfig {
  id: MachineId;
  name: string;
  baseCostCents: number;
  description: string;
}

export const MACHINES: Record<MachineId, MachineConfig> = {
  snake: {
    id: 'snake',
    name: 'Snake',
    baseCostCents: 100,
    description:
      'Classic 20x20 grid Snake. Eat food for tickets and hit 10/20 food milestones.',
  },
  brick_breaker: {
    id: 'brick_breaker',
    name: 'Brick Breaker',
    baseCostCents: 100,
    description:
      'Break 5x10 colored brick rows with 1 life. Clear the board for a +150 ticket bonus.',
  },
  space_shooter: {
    id: 'space_shooter',
    name: 'Space Shooter',
    baseCostCents: 100,
    description:
      'Blast descending alien waves with 1 life. Clear waves for bonus tickets.',
  },
  whack_a_mole: {
    id: 'whack_a_mole',
    name: 'Whack-a-Mole',
    baseCostCents: 100,
    description:
      '30-second reflex frenzy. Build streaks on pop-up moles and avoid bombs.',
  },
  stack_attack: {
    id: 'stack_attack',
    name: 'Stack Attack',
    baseCostCents: 100,
    description:
      'One-button timing stacker. Higher floors pay escalating tickets; miss once and it ends.',
  },
  laser_dodge: {
    id: 'laser_dodge',
    name: 'Laser Dodge',
    baseCostCents: 100,
    description:
      'Top-down survival dodger. Evade telegraphed laser sweeps and grab bonus orbs.',
  },
  pong_blitz: {
    id: 'pong_blitz',
    name: 'Pong Blitz',
    baseCostCents: 100,
    description:
      'High-speed 1-life rally against an escalating AI paddle. Every return pays tickets.',
  },
  asteroids: {
    id: 'asteroids',
    name: 'Asteroids',
    baseCostCents: 100,
    description:
      'Vector space shooter. Split drifting asteroids and clear waves with 1 life.',
  },
  flappy_neon: {
    id: 'flappy_neon',
    name: 'Flappy Neon',
    baseCostCents: 100,
    description:
      'One-button neon flyer. Thread through glowing laser gates for escalating tickets.',
  },
  pac_maze: {
    id: 'pac_maze',
    name: 'Pac-Maze',
    baseCostCents: 100,
    description:
      'Retro neon maze runner. Gobble dots, grab power pellets, and outrun patrolling ghosts.',
  },
  crossy_lane: {
    id: 'crossy_lane',
    name: 'Crossy Lane',
    baseCostCents: 100,
    description:
      'Hop across neon highways and rushing river logs. Every new lane pays tickets.',
  },
  missile_command: {
    id: 'missile_command',
    name: 'Missile Command',
    baseCostCents: 100,
    description:
      'Defend three arcade bases from falling warheads with timed interceptor blasts.',
  },
  reaction_rush: {
    id: 'reaction_rush',
    name: 'Reaction Rush',
    baseCostCents: 100,
    description:
      'High-speed reflex duel. Strike on the neon green signal; jump the gun and you are out.',
  },
  dino_runner: {
    id: 'dino_runner',
    name: 'Dino Runner',
    baseCostCents: 100,
    description:
      'Endless neon side-scroller. Jump over cyber-cacti and duck under swooping drones.',
  },
  memory_matrix: {
    id: 'memory_matrix',
    name: 'Memory Matrix',
    baseCostCents: 100,
    description:
      'Simon-style 4x4 neon grid. Replay escalating flash sequences without a single misstep.',
  },
  target_gallery: {
    id: 'target_gallery',
    name: 'Target Gallery',
    baseCostCents: 100,
    description:
      '30-second carnival sharpshooter. Nail moving bullseyes and golden targets while dodging bombs.',
  },
  rhythm_beat: {
    id: 'rhythm_beat',
    name: 'Rhythm Beat',
    baseCostCents: 100,
    description:
      '4-lane synthwave beat matcher. Hit notes on the bar to stack combos; miss too many and it ends.',
  },
  pinball_blitz: {
    id: 'pinball_blitz',
    name: 'Neon Pinball',
    baseCostCents: 100,
    description:
      '1-ball neon pinball table. Hit bumpers, ramps, and drop targets for tickets.',
  },
  air_hockey: {
    id: 'air_hockey',
    name: 'Neon Air Hockey',
    baseCostCents: 100,
    description:
      'Fast-paced 45s arcade air hockey vs AI. Score goals for tickets; 1 goal allowed ends the match.',
  },
  centipede_zap: {
    id: 'centipede_zap',
    name: 'Centipede Zap',
    baseCostCents: 100,
    description:
      'Blast winding neon centipedes and mushroom fields with 1 life.',
  },
  skee_roll: {
    id: 'skee_roll',
    name: 'Skee-Roll',
    baseCostCents: 100,
    description:
      'Time the power meter and aim nine balls up the ramp. Rings score 10–100, and every point is a ticket.',
  },
  hoop_shot: {
    id: 'hoop_shot',
    name: 'Hoop Shot',
    baseCostCents: 100,
    description:
      '45 seconds of free throws on a power meter. 30 tickets a basket, +50 for every 5 in a row; the hoop slides after 10.',
  },
  neon_drift: {
    id: 'neon_drift',
    name: 'Neon Drift',
    baseCostCents: 100,
    description:
      'Top-down neon racer. Three laps against the clock: 15 tickets a ring, 100 a lap, +2 per clean drift. Crashes cost time.',
  },
  wire_runner: {
    id: 'wire_runner',
    name: 'Wire Runner',
    baseCostCents: 100,
    description:
      "Steer a spark along an endless circuit that speeds up and narrows. 5 tickets a second; one touch and it's over.",
  },
};

export interface SnakeMilestone {
  food: number;
  bonus: number;
}

export const SNAKE_CONFIG = {
  gridSize: 20,
  ticketsPerFood: 15,
  milestones: [
    { food: 10, bonus: 50 },
    { food: 20, bonus: 100 },
  ] as readonly SnakeMilestone[],
} as const;

export const BRICK_BREAKER_CONFIG = {
  rows: 5,
  cols: 10,
  lives: 1,
  /** Ticket value per brick from top row (index 0) to bottom row (index 4). */
  rowTickets: [12, 12, 9, 9, 6] as readonly number[],
  boardClearBonus: 150,
} as const;

export const SPACE_SHOOTER_CONFIG = {
  ticketsPerAlien: 8,
  waveClearBonus: 45,
} as const;

export const WHACK_A_MOLE_CONFIG = {
  durationSeconds: 30,
  ticketsPerMole: 8,
  streakBonusStep: 1,
  maxTicketsPerStrike: 15,
} as const;

export const STACK_ATTACK_CONFIG = {
  baseTicketsPerFloor: 4,
  floorIncrement: 2,
  perfectBonus: 6,
} as const;

export const LASER_DODGE_CONFIG = {
  ticketsPerOrb: 20,
  ticketsPerSecond: 3,
} as const;

export const PONG_BLITZ_CONFIG = {
  ticketsPerReturn: 18,
  scorePointBonus: 60,
} as const;

export const SKEE_ROLL_CONFIG = {
  balls: 9,
  pocketScore: 100,
} as const;

export const HOOP_SHOT_CONFIG = {
  durationSeconds: 45,
  ticketsPerBasket: 30,
  streakLength: 5,
  streakBonus: 50,
  slideAfterBaskets: 10,
} as const;

export const NEON_DRIFT_CONFIG = {
  laps: 3,
  ticketsPerRing: 15,
  ticketsPerLap: 100,
  ticketsPerCleanDrift: 2,
  timeLimitSeconds: 60,
  crashStallSeconds: 1.5,
} as const;

export const WIRE_RUNNER_CONFIG = {
  ticketsPerSecond: 5,
} as const;

export interface UpgradeConfig {
  id: UpgradeId;
  name: string;
  maxLevel: number;
  costs: readonly number[];
  description: string;
}

export interface TicketPrinterConfig extends UpgradeConfig {
  id: 'ticket_printer';
  bonusPerLevel: number;
}

export interface OvertimePayConfig extends UpgradeConfig {
  id: 'deep_pockets';
  jobPayBonusPerLevel: number;
}

export interface LoyaltyCardConfig extends UpgradeConfig {
  id: 'loyalty_card';
  everyNthPlayByLevel: readonly number[];
}

export interface PiggyBankConfig extends UpgradeConfig {
  id: 'piggy_bank';
  carryoverRatesByLevel: readonly number[];
}

export interface SpareChangeConfig extends UpgradeConfig {
  id: 'spare_change';
  refundChanceByLevel: readonly number[];
}

export interface DoubleTroubleConfig extends UpgradeConfig {
  id: 'double_trouble';
  doublePlaysPerShiftByLevel: readonly number[];
}

export interface StickyFingersConfig extends UpgradeConfig {
  id: 'sticky_fingers';
  zoneScaleByLevel: readonly number[];
  markerSpeedScaleByLevel: readonly number[];
}

export type AnyUpgradeConfig =
  | StickyFingersConfig
  | TicketPrinterConfig
  | OvertimePayConfig
  | LoyaltyCardConfig
  | PiggyBankConfig
  | SpareChangeConfig
  | DoubleTroubleConfig;

export const UPGRADES: {
  sticky_fingers: StickyFingersConfig;
  ticket_printer: TicketPrinterConfig;
  deep_pockets: OvertimePayConfig;
  loyalty_card: LoyaltyCardConfig;
  piggy_bank: PiggyBankConfig;
  spare_change: SpareChangeConfig;
  double_trouble: DoubleTroubleConfig;
} = {
  sticky_fingers: {
    id: 'sticky_fingers',
    name: 'Sticky Fingers',
    maxLevel: 2,
    costs: [600, 1600],
    zoneScaleByLevel: [1, 1.25, 1.5],
    markerSpeedScaleByLevel: [1, 0.85, 0.7],
    description: 'Wider pickpocket grab zones (+25% / +50%) and a slower marker (−15% / −30%).',
  },
  ticket_printer: {
    id: 'ticket_printer',
    name: 'Ticket Printer',
    maxLevel: 5,
    costs: [500, 1200, 2600, 5500, 11000],
    bonusPerLevel: 0.15,
    description: '+15% tickets from all arcade machines per level.',
  },
  deep_pockets: {
    id: 'deep_pockets',
    name: 'Overtime Pay',
    maxLevel: 5,
    costs: [450, 1100, 2400, 5000, 10000],
    jobPayBonusPerLevel: 0.2,
    description: '+20% job pay per level.',
  },
  loyalty_card: {
    id: 'loyalty_card',
    name: 'Loyalty Card',
    maxLevel: 3,
    costs: [600, 1600, 4000],
    everyNthPlayByLevel: [0, 5, 4, 3],
    description: 'Every 5th / 4th / 3rd arcade play is free.',
  },
  piggy_bank: {
    id: 'piggy_bank',
    name: 'Piggy Bank',
    maxLevel: 2,
    costs: [700, 1800],
    carryoverRatesByLevel: [0.5, 0.75, 1.0],
    description: 'Unspent cash carryover increases from 50% to 75% / 100%.',
  },
  spare_change: {
    id: 'spare_change',
    name: 'Spare Change',
    maxLevel: 3,
    costs: [450, 1200, 3000],
    refundChanceByLevel: [0, 0.15, 0.25, 0.35],
    description:
      '15% / 25% / 35% chance to refund an arcade machine entry fee after playing.',
  },
  double_trouble: {
    id: 'double_trouble',
    name: 'Double Trouble',
    maxLevel: 2,
    costs: [800, 2200],
    doublePlaysPerShiftByLevel: [0, 1, 2],
    description: 'First 1 / 2 arcade plays each shift pay 2x tickets.',
  },
};

export interface DrinkConfig {
  id: DrinkId;
  name: string;
  costCents: number;
  description: string;
  limitPerShift: number | null;
  toast: string;
}

export const DRINKS: Record<DrinkId, DrinkConfig> = {
  espresso: {
    id: 'espresso',
    name: 'Corporate Espresso',
    costCents: 200,
    description:
      '+20% sprint speed, half stamina drain & faster recovery for this shift.',
    limitPerShift: 1,
    toast:
      'Burnt bean juice acquired. Your heart rate now meets quarterly KPIs.',
  },
  liquid_luck: {
    id: 'liquid_luck',
    name: 'Liquid Luck Beer',
    costCents: 300,
    description:
      '+25% bonus tickets on your next 3 arcade plays this shift.',
    limitPerShift: 1,
    toast: 'Cheers! Your next 3 arcade plays pay +25% bonus tickets.',
  },
  double_shot: {
    id: 'double_shot',
    name: 'Double Shot',
    costCents: 250,
    description:
      'Stamina recovers twice as fast for the rest of the shift.',
    limitPerShift: 1,
    toast: 'Two shots, no chaser. Your lungs have filed a complaint with HR.',
  },
  cold_brew: {
    id: 'cold_brew',
    name: 'Cold Brew',
    costCents: 150,
    description:
      'Hold actions are 15% faster for the rest of the shift.',
    limitPerShift: 1,
    toast: 'Cold brew acquired. Your hands are now 15% more efficient.',
  },
  lounge_lizard: {
    id: 'lounge_lizard',
    name: 'Lounge Lizard',
    costCents: 200,
    description:
      'Customers are distracted twice as often for 3 minutes — easier pickings.',
    limitPerShift: 1,
    toast: "Smooth. For the next 3 minutes everybody's attention is somewhere else.",
  },
  high_roller: {
    id: 'high_roller',
    name: 'High Roller',
    costCents: 400,
    description:
      '+10% casino winnings on your next 5 bets.',
    limitPerShift: 1,
    toast: 'High Roller: the house pays you a little extra on your next 5 bets.',
  },
  tap_water: {
    id: 'tap_water',
    name: 'House Tap Water',
    costCents: 0,
    description:
      'Lukewarm corporate hydration. Zero stat buffs; 100% legal compliance.',
    limitPerShift: null,
    toast: 'Refreshing lukewarm tap water! HR confirms you are legally hydrated.',
  },
};

export const LIQUID_LUCK_TICKET_MULTIPLIER = 1.25;
export const LIQUID_LUCK_PLAYS = 3;
export const DOUBLE_SHOT_REGEN_MULTIPLIER = 2;
export const COLD_BREW_HOLD_SPEEDUP = 0.15;
/** How long Lounge Lizard lasts, in shift time. */
export const LOUNGE_LIZARD_SECONDS = 180;
export const HIGH_ROLLER_BETS = 5;
/** Share of a winning bet's profit that High Roller adds. */
export const HIGH_ROLLER_WINNINGS_BONUS = 0.1;

export const VENDING_PRICE_CENTS = 50;
export const DELUXE_PRICE_CENTS = 100;
/** How long a soda lasts, in shift time. */
export const SODA_BUFF_SECONDS = 60;
export const SODAS: Record<SodaId, { name: string; effect: string }> = {
  fizz_rush: { name: 'Fizz Rush', effect: 'Sprint speed +20%' },
  steady_cola: { name: 'Steady Cola', effect: 'Pickpocket marker 15% slower' },
  glow_grape: { name: 'Glow Grape', effect: 'Hidden finds glint from 10 m' },
  quick_ginger: { name: 'Quick Ginger', effect: 'Hold actions 25% faster' },
  endless_energy: { name: 'Endless Energy', effect: "Sprinting doesn't drain stamina" },
  lucky_lime: { name: 'Lucky Lime', effect: 'Your next arcade play pays +10% tickets' },
};
export const FIZZ_RUSH_SPRINT_MULTIPLIER = 1.2;
export const STEADY_COLA_MARKER_SCALE = 0.85;
export const GLOW_GRAPE_GLINT_RANGE_METERS = 10;
export const QUICK_GINGER_HOLD_SPEEDUP = 0.25;
export const LUCKY_LIME_TICKET_MULTIPLIER = 1.1;

export const LOAN_SHARK_CONFIG = {
  loanPresetsCents: [500, 1000, 1500] as readonly number[],
  initialDebtMultiplier: 2,
  overdueInterestRate: 0.5,
  garnishAfterOverdueShifts: 2,
  garnishCashRate: 0.5,
} as const;

export interface EventConfig {
  id: EventId;
  name: string;
  category: 'positive' | 'negative' | 'wildcard';
  paAnnouncement: string;
  costMultiplier: number;
  ticketMultiplier: number;
  quotaMultiplier?: number;
}

export const EVENTS: Record<EventId, EventConfig> = {
  happy_hour: {
    id: 'happy_hour',
    name: 'Happy Hour',
    category: 'positive',
    paAnnouncement:
      'PA: Happy Hour! Management slashed cabinet prices 50% to fake a busy floor for the local news van. Do not tell accounting.',
    costMultiplier: 0.5,
    ticketMultiplier: 1,
  },
  inflation: {
    id: 'inflation',
    name: 'Inflation',
    category: 'negative',
    paAnnouncement:
      'PA: Due to overdue rent and "market synergy," all coin slots now demand 50% more cash. Please smile while paying.',
    costMultiplier: 1.5,
    ticketMultiplier: 1,
  },
  high_stakes: {
    id: 'high_stakes',
    name: 'High Stakes',
    category: 'wildcard',
    paAnnouncement:
      'PA: Corporate cranked the cabinet voltage for a viral promo: 2x entry fees, 2.5x tickets. Fire waivers are at the front desk.',
    costMultiplier: 2,
    ticketMultiplier: 2.5,
  },
  jackpot_night: {
    id: 'jackpot_night',
    name: 'Jackpot Night',
    category: 'positive',
    paAnnouncement:
      'PA: Jackpot Night! One featured cabinet is rigged for 2.5x tickets so marketing can photograph a "big winner" for flyers.',
    costMultiplier: 1,
    ticketMultiplier: 2.5,
  },
  free_samples: {
    id: 'free_samples',
    name: 'Free Samples',
    category: 'positive',
    paAnnouncement:
      'PA: Free Samples! First play on every cabinet is on the house today—make the ticket counters scream for the brochure.',
    costMultiplier: 1,
    ticketMultiplier: 1,
  },
  corporate_greed: {
    id: 'corporate_greed',
    name: 'Corporate Greed',
    category: 'negative',
    paAnnouncement:
      'PA: Surprise investor walkthrough! Today\'s ticket quota has been raised 20% to prove this arcade is thriving.',
    costMultiplier: 1,
    ticketMultiplier: 1,
    quotaMultiplier: 1.2,
  },
  one_hit_wonder: {
    id: 'one_hit_wonder',
    name: 'One-Hit Wonder',
    category: 'wildcard',
    paAnnouncement:
      'PA: One-Hit Wonder Promo! First play per cabinet pays 2x tickets, repeats pay 0.75x—keep rotating so the floor looks packed!',
    costMultiplier: 1,
    ticketMultiplier: 1,
  },
  ticket_flood: {
    id: 'ticket_flood',
    name: 'Ticket Flood',
    category: 'positive',
    paAnnouncement:
      'PA: Ticket Flood! The dispensers are jammed wide open at 1.5x payout. Milk them before corporate sends a technician.',
    costMultiplier: 1,
    ticketMultiplier: 1.5,
  },
};

export const EVENT_CONFLICTS: readonly [EventId, EventId][] = [
  ['happy_hour', 'inflation'],
  ['happy_hour', 'high_stakes'],
  ['inflation', 'high_stakes'],
  ['free_samples', 'happy_hour'],
  ['ticket_flood', 'high_stakes'],
];

export const MANAGER_QUIPS = {
  clockIn: [
    'Get out there and inflate those ticket numbers—our landlord thinks this place is booming!',
    'Remember: marketing promised "everyone wins tons of tickets." Make it look true on your own dime.',
    'Clock in and start feeding coins. If the floor looks dead, we are both updating our resumes.',
    'Nobody hands you money here. Work a job off the board, then turn it into a mountain of tickets before five o\'clock.',
  ],
  clockOutPass: [
    'Quota met! Marketing is printing the fake testimonials now—expect a generous "thank you" and a bigger target tomorrow.',
    'Impressive ticket inflation! I\'ll reward your competence with a slightly larger quota next shift.',
    'Solid hustle. The landlord bought our story for another day—clock out and check your HR review.',
    'Great work faking foot traffic! Enjoy your microscopic pat on the back and steeper target tomorrow.',
  ],
} as const;

export const HR_PRODUCTIVITY_REMARKS: readonly string[] = [
  'Congratulations on your Competency-Based Commendation! To celebrate, HR has enacted a Mandatory Productivity Adjustment to your ticket quota.',
  'Your heroic ticket inflation kept the neon signs powered another day. Please accept a nominal round of applause alongside a steeper target.',
  'Marketing reports record-breaking "organic" hype! In recognition, management is rewarding your efficiency with significantly harder expectations.',
  'Exceptional compliance! Your performance has been reviewed for generosity while your quota has been aggressively right-sized for shareholder morale.',
];
