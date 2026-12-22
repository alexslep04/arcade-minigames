import type { EventId, MachineId, PlayerId, UpgradeId } from './types';

export const SHIFT_DURATION_SECONDS = 720;

export const LOCAL_PLAYER_ID: PlayerId = 'local';

export const MIN_BLACKJACK_BET_CENTS = 100;
export const BLACKJACK_BET_PRESETS_CENTS = [100, 200, 500] as const;

export const BLACKJACK_DECK_COUNT = 6;
export const BLACKJACK_RESHUFFLE_THRESHOLD = 0.25;

export interface ShiftScheduleEntry {
  baseBudgetCents: number;
  quota: number;
}

const SHIFT_SCHEDULE_TABLE: readonly ShiftScheduleEntry[] = [
  { baseBudgetCents: 1000, quota: 500 },
  { baseBudgetCents: 1000, quota: 650 },
  { baseBudgetCents: 1100, quota: 850 },
  { baseBudgetCents: 1100, quota: 1100 },
  { baseBudgetCents: 1200, quota: 1500 },
  { baseBudgetCents: 1200, quota: 1900 },
  { baseBudgetCents: 1300, quota: 2400 },
  { baseBudgetCents: 1300, quota: 3000 },
  { baseBudgetCents: 1400, quota: 3800 },
  { baseBudgetCents: 1500, quota: 5000 },
];

/**
 * Returns the baseline daily budget (in cents) and ticket quota for a 1-indexed shift.
 * Shifts 1-10 follow the fixed onboarding/baseline table; shifts 11+ add $1.00 every
 * even shift (12, 14, ...) and scale quota by 1.28x rounded to the nearest 50.
 */
export function getShiftSchedule(shift: number): ShiftScheduleEntry {
  const normalizedShift = Math.max(1, Math.floor(shift));
  if (normalizedShift <= SHIFT_SCHEDULE_TABLE.length) {
    return { ...SHIFT_SCHEDULE_TABLE[normalizedShift - 1] };
  }

  let { baseBudgetCents, quota } =
    SHIFT_SCHEDULE_TABLE[SHIFT_SCHEDULE_TABLE.length - 1];

  for (let s = SHIFT_SCHEDULE_TABLE.length + 1; s <= normalizedShift; s++) {
    if (s % 2 === 0) {
      baseBudgetCents += 100;
    }
    quota = Math.round((quota * 1.28) / 50) * 50;
  }

  return { baseBudgetCents, quota };
}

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
      'Break 5x10 colored brick rows with 3 lives. Clear the board for a +50 ticket bonus.',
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
  lives: 3,
  /** Ticket value per brick from top row (index 0) to bottom row (index 4). */
  rowTickets: [4, 4, 3, 3, 2] as readonly number[],
  boardClearBonus: 50,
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

export interface DeepPocketsConfig extends UpgradeConfig {
  id: 'deep_pockets';
  bonusCentsPerLevel: number;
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

export type AnyUpgradeConfig =
  | TicketPrinterConfig
  | DeepPocketsConfig
  | LoyaltyCardConfig
  | PiggyBankConfig
  | SpareChangeConfig
  | DoubleTroubleConfig;

export const UPGRADES: {
  ticket_printer: TicketPrinterConfig;
  deep_pockets: DeepPocketsConfig;
  loyalty_card: LoyaltyCardConfig;
  piggy_bank: PiggyBankConfig;
  spare_change: SpareChangeConfig;
  double_trouble: DoubleTroubleConfig;
} = {
  ticket_printer: {
    id: 'ticket_printer',
    name: 'Ticket Printer',
    maxLevel: 5,
    costs: [250, 400, 600, 850, 1200],
    bonusPerLevel: 0.15,
    description: '+15% tickets from all arcade machines per level.',
  },
  deep_pockets: {
    id: 'deep_pockets',
    name: 'Deep Pockets',
    maxLevel: 5,
    costs: [200, 350, 550, 800, 1100],
    bonusCentsPerLevel: 200,
    description: '+$2.00 daily operating budget per level.',
  },
  loyalty_card: {
    id: 'loyalty_card',
    name: 'Loyalty Card',
    maxLevel: 3,
    costs: [200, 450, 800],
    everyNthPlayByLevel: [0, 5, 4, 3],
    description: 'Every 5th / 4th / 3rd arcade play is free.',
  },
  piggy_bank: {
    id: 'piggy_bank',
    name: 'Piggy Bank',
    maxLevel: 2,
    costs: [250, 500],
    carryoverRatesByLevel: [0.5, 0.75, 1.0],
    description: 'Unspent cash carryover increases from 50% to 75% / 100%.',
  },
  spare_change: {
    id: 'spare_change',
    name: 'Spare Change',
    maxLevel: 3,
    costs: [150, 350, 650],
    refundChanceByLevel: [0, 0.15, 0.25, 0.35],
    description:
      '15% / 25% / 35% chance to refund an arcade machine entry fee after playing.',
  },
  double_trouble: {
    id: 'double_trouble',
    name: 'Double Trouble',
    maxLevel: 2,
    costs: [350, 700],
    doublePlaysPerShiftByLevel: [0, 1, 2],
    description: 'First 1 / 2 arcade plays each shift pay 2x tickets.',
  },
};

export interface EventConfig {
  id: EventId;
  name: string;
  category: 'positive' | 'negative' | 'wildcard';
  paAnnouncement: string;
  costMultiplier: number;
  ticketMultiplier: number;
}

export const EVENTS: Record<EventId, EventConfig> = {
  happy_hour: {
    id: 'happy_hour',
    name: 'Happy Hour',
    category: 'positive',
    paAnnouncement:
      'Management has accidentally discounted all cabinets. Please do not tell accounting.',
    costMultiplier: 0.5,
    ticketMultiplier: 1,
  },
  inflation: {
    id: 'inflation',
    name: 'Inflation',
    category: 'negative',
    paAnnouncement:
      'Due to market conditions, coin slots now require 50% more optimism and cash.',
    costMultiplier: 1.5,
    ticketMultiplier: 1,
  },
  high_stakes: {
    id: 'high_stakes',
    name: 'High Stakes',
    category: 'wildcard',
    paAnnouncement:
      'Corporate has cranked the voltage. Double the entry fee, 2.5x the tickets.',
    costMultiplier: 2,
    ticketMultiplier: 2.5,
  },
};
