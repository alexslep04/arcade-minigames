import {
  cancelActiveBlackjackHand,
  doubleDownBlackjack,
  hitBlackjack,
  placeBlackjackBet,
  standBlackjack,
} from './blackjack';
import {
  getShiftSchedule,
  LOCAL_PLAYER_ID,
  MACHINES,
  MIN_BLACKJACK_BET_CENTS,
  SHIFT_DURATION_SECONDS,
  UPGRADES,
} from './config';
import { getEventModifiers, rollShiftEvent } from './events';
import { buildShiftReport } from './report';
import type {
  Action,
  BlackjackHandState,
  GameState,
  MachineId,
  PlayerId,
  PlayerShiftStats,
  PlayerState,
} from './types';

const MACHINE_IDS = Object.keys(MACHINES) as MachineId[];

export function roundToNearestHalfDollar(cents: number): number {
  return Math.round(cents / 50) * 50;
}

export function floorToHalfDollar(cents: number): number {
  return Math.floor(cents / 50) * 50;
}

function createEmptyShiftStats(): PlayerShiftStats {
  return {
    ticketsEarned: 0,
    snakePlays: 0,
    brickBreakerPlays: 0,
    snakeTickets: 0,
    brickBreakerTickets: 0,
    blackjackHandsPlayed: 0,
    blackjackNetCents: 0,
    freePlaysTriggered: 0,
    refundsTriggered: 0,
    cashSpentCents: 0,
  };
}

function createInitialBlackjackState(): BlackjackHandState {
  return {
    phase: 'betting',
    shoe: [],
    playerHand: [],
    dealerHand: [],
    betCents: 0,
    outcome: null,
    payoutCents: 0,
  };
}

function createPlayerState(id: PlayerId, cashCents: number): PlayerState {
  return {
    id,
    cashCents,
    blackjack: createInitialBlackjackState(),
    activeMachine: null,
    shiftStats: createEmptyShiftStats(),
  };
}

export function createInitialState(_rng?: () => number): GameState {
  const schedule = getShiftSchedule(1);
  return {
    phase: 'pre_shift',
    shift: 1,
    timeRemainingSeconds: SHIFT_DURATION_SECONDS,
    tickets: 0,
    quota: schedule.quota,
    baseBudgetCents: schedule.baseBudgetCents,
    activeEvent: null,
    lastEvent: null,
    upgrades: {
      ticket_printer: 0,
      deep_pockets: 0,
      loyalty_card: 0,
      piggy_bank: 0,
      spare_change: 0,
      double_trouble: 0,
    },
    teamArcadePlaysThisRun: 0,
    teamArcadePlaysThisShift: 0,
    players: {
      [LOCAL_PLAYER_ID]: createPlayerState(LOCAL_PLAYER_ID, schedule.baseBudgetCents),
    },
    lastReport: null,
    totalTicketsEarned: 0,
    totalCashGambledCents: 0,
  };
}

export function isNextArcadePlayFree(state: GameState): boolean {
  const level = state.upgrades.loyalty_card;
  if (level <= 0) {
    return false;
  }
  const everyNth = UPGRADES.loyalty_card.everyNthPlayByLevel[level] ?? 0;
  if (everyNth <= 0) {
    return false;
  }
  return (state.teamArcadePlaysThisRun + 1) % everyNth === 0;
}

export function getEffectiveMachineCostCents(
  state: GameState,
  machineId: MachineId,
): number {
  if (isNextArcadePlayFree(state)) {
    return 0;
  }
  const baseCost = MACHINES[machineId].baseCostCents;
  const { costMultiplier } = getEventModifiers(state.activeEvent);
  return Math.max(50, roundToNearestHalfDollar(baseCost * costMultiplier));
}

export function calculateTicketPayout(
  state: GameState,
  baseTickets: number,
  isDoubleTrouble = false,
): number {
  if (baseTickets <= 0) {
    return 0;
  }
  const printerMultiplier =
    1 + state.upgrades.ticket_printer * UPGRADES.ticket_printer.bonusPerLevel;
  const { ticketMultiplier } = getEventModifiers(state.activeEvent);
  const doubleMultiplier = isDoubleTrouble ? 2 : 1;
  return Math.round(
    baseTickets * printerMultiplier * ticketMultiplier * doubleMultiplier,
  );
}

export function isBankrupt(state: GameState, playerId: PlayerId): boolean {
  const player = state.players[playerId];
  if (!player) {
    return false;
  }
  if (state.tickets >= state.quota) {
    return false;
  }
  if (player.activeMachine !== null) {
    return false;
  }
  if (player.blackjack.phase === 'player_turn') {
    return false;
  }
  if (isNextArcadePlayFree(state)) {
    return false;
  }

  let cheapestCost = MIN_BLACKJACK_BET_CENTS;
  for (const machineId of MACHINE_IDS) {
    const cost = getEffectiveMachineCostCents(state, machineId);
    if (cost < cheapestCost) {
      cheapestCost = cost;
    }
  }
  return player.cashCents < cheapestCost;
}

function evaluateShift(state: GameState, playerId: PlayerId): GameState {
  const passed = state.tickets >= state.quota;

  if (passed) {
    const excessTickets = state.tickets - state.quota;
    const carryoverRate =
      UPGRADES.piggy_bank.carryoverRatesByLevel[state.upgrades.piggy_bank] ?? 0.5;

    const updatedPlayers: Record<PlayerId, PlayerState> = {};
    for (const [id, player] of Object.entries(state.players)) {
      const carriedCash = floorToHalfDollar(player.cashCents * carryoverRate);
      updatedPlayers[id] = {
        ...player,
        cashCents: carriedCash,
        activeMachine: null,
      };
    }

    const reportPlayerCash = updatedPlayers[playerId]?.cashCents ?? 0;
    const report = buildShiftReport(
      state,
      playerId,
      true,
      reportPlayerCash,
      excessTickets,
    );

    return {
      ...state,
      phase: 'report',
      tickets: excessTickets,
      players: updatedPlayers,
      lastReport: report,
    };
  }

  const updatedPlayers: Record<PlayerId, PlayerState> = {};
  for (const [id, player] of Object.entries(state.players)) {
    updatedPlayers[id] = {
      ...player,
      activeMachine: null,
    };
  }

  const report = buildShiftReport(state, playerId, false, 0, 0);

  return {
    ...state,
    phase: 'fired',
    players: updatedPlayers,
    lastReport: report,
  };
}

export function dispatch(
  state: GameState,
  action: Action,
  rng: () => number = Math.random,
): GameState {
  switch (action.type) {
    case 'START_RUN':
      return createInitialState(rng);

    case 'BUY_UPGRADE': {
      if (state.phase !== 'pre_shift') {
        return state;
      }
      if (!state.players[action.playerId]) {
        return state;
      }
      const config = UPGRADES[action.upgradeId];
      const currentLevel = state.upgrades[action.upgradeId];
      if (currentLevel >= config.maxLevel) {
        return state;
      }
      const cost = config.costs[currentLevel];
      if (state.tickets < cost) {
        return state;
      }
      return {
        ...state,
        tickets: state.tickets - cost,
        upgrades: {
          ...state.upgrades,
          [action.upgradeId]: currentLevel + 1,
        },
      };
    }

    case 'START_SHIFT': {
      if (state.phase !== 'pre_shift') {
        return state;
      }
      if (!state.players[action.playerId]) {
        return state;
      }
      return {
        ...state,
        phase: 'shift',
      };
    }

    case 'PAY_MACHINE_ENTRY': {
      if (state.phase !== 'shift') {
        return state;
      }
      const player = state.players[action.playerId];
      if (
        !player ||
        player.activeMachine !== null ||
        player.blackjack.phase === 'player_turn'
      ) {
        return state;
      }

      const wasFree = isNextArcadePlayFree(state);
      const costCents = getEffectiveMachineCostCents(state, action.machineId);
      if (player.cashCents < costCents) {
        return state;
      }

      const doubleTroubleCount =
        UPGRADES.double_trouble.doublePlaysPerShiftByLevel[
          state.upgrades.double_trouble
        ] ?? 0;
      const isDoubleTrouble =
        state.teamArcadePlaysThisShift < doubleTroubleCount;

      const updatedPlayer: PlayerState = {
        ...player,
        cashCents: player.cashCents - costCents,
        activeMachine: {
          machineId: action.machineId,
          paidCents: costCents,
          wasFree,
          isDoubleTrouble,
        },
        shiftStats: {
          ...player.shiftStats,
          cashSpentCents: player.shiftStats.cashSpentCents + costCents,
          freePlaysTriggered:
            player.shiftStats.freePlaysTriggered + (wasFree ? 1 : 0),
        },
      };

      return {
        ...state,
        teamArcadePlaysThisRun: state.teamArcadePlaysThisRun + 1,
        teamArcadePlaysThisShift: state.teamArcadePlaysThisShift + 1,
        players: {
          ...state.players,
          [action.playerId]: updatedPlayer,
        },
      };
    }

    case 'RECORD_ARCADE_RESULT': {
      if (state.phase !== 'shift' || !Number.isFinite(action.baseTickets)) {
        return state;
      }
      const player = state.players[action.playerId];
      if (
        !player ||
        !player.activeMachine ||
        player.activeMachine.machineId !== action.machineId
      ) {
        return state;
      }

      const active = player.activeMachine;
      const forfeited = Boolean(action.forfeited);
      const ticketsAwarded = forfeited
        ? 0
        : calculateTicketPayout(
            state,
            Math.max(0, action.baseTickets),
            active.isDoubleTrouble,
          );

      const refundChance =
        UPGRADES.spare_change.refundChanceByLevel[state.upgrades.spare_change] ??
        0;
      const shouldRefund =
        !forfeited &&
        !active.wasFree &&
        active.paidCents > 0 &&
        refundChance > 0 &&
        rng() < refundChance;
      const refundCents = shouldRefund ? active.paidCents : 0;

      const stats = player.shiftStats;
      const isSnake = action.machineId === 'snake';
      const isBrickBreaker = action.machineId === 'brick_breaker';

      const updatedPlayer: PlayerState = {
        ...player,
        cashCents: player.cashCents + refundCents,
        activeMachine: null,
        shiftStats: {
          ...stats,
          ticketsEarned: stats.ticketsEarned + ticketsAwarded,
          snakePlays: stats.snakePlays + (isSnake ? 1 : 0),
          brickBreakerPlays: stats.brickBreakerPlays + (isBrickBreaker ? 1 : 0),
          snakeTickets: stats.snakeTickets + (isSnake ? ticketsAwarded : 0),
          brickBreakerTickets:
            stats.brickBreakerTickets + (isBrickBreaker ? ticketsAwarded : 0),
          refundsTriggered: stats.refundsTriggered + (shouldRefund ? 1 : 0),
        },
      };

      return {
        ...state,
        tickets: state.tickets + ticketsAwarded,
        totalTicketsEarned: state.totalTicketsEarned + ticketsAwarded,
        players: {
          ...state.players,
          [action.playerId]: updatedPlayer,
        },
      };
    }

    case 'CLOCK_OUT': {
      if (state.phase !== 'shift') {
        return state;
      }
      const player = state.players[action.playerId];
      if (!player) {
        return state;
      }
      const canClockOut =
        state.tickets >= state.quota || isBankrupt(state, action.playerId);
      if (!canClockOut) {
        return state;
      }
      return evaluateShift(state, action.playerId);
    }

    case 'TICK_TIMER': {
      if (
        state.phase !== 'shift' ||
        !Number.isFinite(action.deltaSeconds) ||
        action.deltaSeconds <= 0
      ) {
        return state;
      }
      const nextTime = Math.max(0, state.timeRemainingSeconds - action.deltaSeconds);
      if (nextTime > 0) {
        return {
          ...state,
          timeRemainingSeconds: nextTime,
        };
      }

      // Timer hit 0: return any unfinished Blackjack bets and evaluate the shift.
      const settledPlayers: Record<PlayerId, PlayerState> = {};
      for (const [id, player] of Object.entries(state.players)) {
        if (player.blackjack.phase === 'player_turn' && player.blackjack.betCents > 0) {
          settledPlayers[id] = {
            ...player,
            cashCents: player.cashCents + player.blackjack.betCents,
            blackjack: {
              ...player.blackjack,
              phase: 'betting',
              playerHand: [],
              dealerHand: [],
              betCents: 0,
              outcome: null,
              payoutCents: 0,
            },
            activeMachine: null,
          };
        } else {
          settledPlayers[id] = {
            ...player,
            activeMachine: null,
          };
        }
      }

      const expiredState: GameState = {
        ...state,
        timeRemainingSeconds: 0,
        players: settledPlayers,
      };

      const reportPlayerId = expiredState.players[LOCAL_PLAYER_ID]
        ? LOCAL_PLAYER_ID
        : Object.keys(expiredState.players)[0];
      return evaluateShift(expiredState, reportPlayerId);
    }

    case 'NEXT_SHIFT': {
      if (state.phase !== 'report') {
        return state;
      }
      const nextShift = state.shift + 1;
      const schedule = getShiftSchedule(nextShift);
      const deepPocketsBonusCents =
        state.upgrades.deep_pockets * UPGRADES.deep_pockets.bonusCentsPerLevel;
      const dailyBudgetCents = schedule.baseBudgetCents + deepPocketsBonusCents;
      const previousEvent = state.activeEvent ?? state.lastEvent;
      const nextEvent = rollShiftEvent(nextShift, previousEvent, rng);

      const updatedPlayers: Record<PlayerId, PlayerState> = {};
      for (const [id, player] of Object.entries(state.players)) {
        updatedPlayers[id] = {
          ...player,
          cashCents: player.cashCents + dailyBudgetCents,
          blackjack: {
            ...player.blackjack,
            phase: 'betting',
            playerHand: [],
            dealerHand: [],
            betCents: 0,
            outcome: null,
            payoutCents: 0,
          },
          activeMachine: null,
          shiftStats: createEmptyShiftStats(),
        };
      }

      return {
        ...state,
        phase: 'pre_shift',
        shift: nextShift,
        timeRemainingSeconds: SHIFT_DURATION_SECONDS,
        quota: schedule.quota,
        baseBudgetCents: schedule.baseBudgetCents,
        activeEvent: nextEvent,
        lastEvent: previousEvent,
        teamArcadePlaysThisShift: 0,
        players: updatedPlayers,
      };
    }

    case 'BJ_PLACE_BET':
      return placeBlackjackBet(state, action.playerId, action.amountCents, rng);

    case 'BJ_HIT':
      return hitBlackjack(state, action.playerId, rng);

    case 'BJ_STAND':
      return standBlackjack(state, action.playerId, rng);

    case 'BJ_DOUBLE_DOWN':
      return doubleDownBlackjack(state, action.playerId, rng);

    case 'BJ_CANCEL_ACTIVE_HAND':
      return cancelActiveBlackjackHand(state, action.playerId);

    default:
      return state;
  }
}
