/**
 * Pure, engine-agnostic simulation types for Pay to Work.
 * Zero Three.js, Rapier, or DOM dependencies so src/sim/ can run on a server in V2.
 */

export type PlayerId = string;

export type Phase = 'pre_shift' | 'shift' | 'report' | 'fired';

export type EventId = 'happy_hour' | 'inflation' | 'high_stakes';

export type UpgradeId =
  | 'ticket_printer'
  | 'deep_pockets'
  | 'loyalty_card'
  | 'piggy_bank'
  | 'spare_change'
  | 'double_trouble';

export type MachineId = 'snake' | 'brick_breaker';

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

export interface ActiveMachinePlay {
  machineId: MachineId;
  paidCents: number;
  wasFree: boolean;
  isDoubleTrouble: boolean;
}

export interface PlayerShiftStats {
  ticketsEarned: number;
  snakePlays: number;
  brickBreakerPlays: number;
  snakeTickets: number;
  brickBreakerTickets: number;
  blackjackHandsPlayed: number;
  blackjackNetCents: number;
  freePlaysTriggered: number;
  refundsTriggered: number;
  cashSpentCents: number;
}

export interface PlayerState {
  id: PlayerId;
  cashCents: number;
  blackjack: BlackjackHandState;
  activeMachine: ActiveMachinePlay | null;
  shiftStats: PlayerShiftStats;
}

export type UpgradeLevels = Record<UpgradeId, number>;

export interface ShiftReport {
  shift: number;
  quota: number;
  quotaMet: boolean;
  ticketsBeforeDeduction: number;
  excessTicketsBanked: number;
  cashCarriedOverCents: number;
  timeRemainingSeconds: number;
  ticketsEarned: number;
  snakePlays: number;
  brickBreakerPlays: number;
  snakeTickets: number;
  brickBreakerTickets: number;
  blackjackNetCents: number;
  freePlaysTriggered: number;
  refundsTriggered: number;
  title: string;
  remark: string;
}

export interface GameState {
  phase: Phase;
  shift: number;
  timeRemainingSeconds: number;
  tickets: number;
  quota: number;
  baseBudgetCents: number;
  activeEvent: EventId | null;
  lastEvent: EventId | null;
  upgrades: UpgradeLevels;
  teamArcadePlaysThisRun: number;
  teamArcadePlaysThisShift: number;
  players: Record<PlayerId, PlayerState>;
  lastReport: ShiftReport | null;
  totalTicketsEarned: number;
  totalCashGambledCents: number;
}

export type Action =
  | { type: 'START_RUN' }
  | { type: 'BUY_UPGRADE'; playerId: PlayerId; upgradeId: UpgradeId }
  | { type: 'START_SHIFT'; playerId: PlayerId }
  | { type: 'PAY_MACHINE_ENTRY'; playerId: PlayerId; machineId: MachineId }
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
  | { type: 'BJ_CANCEL_ACTIVE_HAND'; playerId: PlayerId };
