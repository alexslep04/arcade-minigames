import {
  addNpcSessionCoins,
  applyTamper,
  applyWorkerRepair,
  boostedTickets,
  consumeBoostRun,
  createCabinetEconomy,
  stepBreakdowns,
} from './cabinets';
import {
  applyStaffPickpocket,
  confiscateAtShiftEnd,
  type Contraband,
  createPenalty,
  isContrabandTool,
  NO_CONTRABAND,
} from './contraband';
import { applyCrime, createCrimeState, createPurses, resolveShakedown } from './crime';
import { applyWardrobe, createWardrobe } from './wardrobe';
import {
  createInitialBaccaratState,
  resetBaccaratTable,
  resolveBaccaratBet,
} from './baccarat';
import { buyBarDrink, createInitialBarBuffs } from './bar';
import { applyHighRoller, CASINO_SETTLING_ACTIONS, luckyLimePending } from './buffs';
import { applyVending } from './vending';
import {
  clearCasinoWarTable,
  createInitialCasinoWarState,
  goToWarCasinoWar,
  placeCasinoWarBet,
  resetCasinoWarTable,
  surrenderCasinoWar,
} from './casinoWar';
import {
  createInitialMoneyWheelState,
  resetMoneyWheel,
  spinMoneyWheel,
} from './moneyWheel';
import {
  createInitialPlinkoState,
  dropPlinko,
  resetPlinko,
} from './plinko';
import {
  buyScratchTicket,
  createInitialScratchOffState,
  resetScratchOff,
  revealScratchPanel,
  settleScratchTicket,
} from './scratchOff';
import {
  createInitialThreeCardMonteState,
  pickThreeCardMonte,
  resetThreeCardMonte,
  startThreeCardMonte,
} from './threeCardMonte';
import {
  cancelActiveBlackjackHand,
  doubleDownBlackjack,
  hitBlackjack,
  placeBlackjackBet,
  standBlackjack,
} from './blackjack';
import { createDeedState, hasPerk, payDeed, shiftQuota } from './arcadeDeed';
import {
  ALL_MACHINE_IDS,
  DAILY_CHALLENGE_REWARD_TICKETS,
  DEED_FREE_GAMES,
  EXTRA_CABINET_SLOTS,
  LIQUID_LUCK_TICKET_MULTIPLIER,
  LOCAL_PLAYER_ID,
  LUCKY_LIME_TICKET_MULTIPLIER,
  MACHINES,
  SHIFT_DURATION_SECONDS,
  UPGRADES,
} from './config';
import {
  applyToolAction,
  toolsOut,
  MISSING_EQUIPMENT_FINE_CENTS,
  returnAllTools,
} from './equipment';
import { carriesDeed, createHeistState, openVaultDial, returnDeed } from './heist';
import { applyFence, createFence } from './fence';
import { getCombinedEventModifiers, rollShiftEvents } from './events';
import {
  clearDiceBets,
  createInitialHighLowDiceState,
  placeDiceBet,
  resetHighLowDiceTable,
  resolveHighLowDiceRoll,
  rollDiceBets,
} from './highLowDice';
import {
  applyJob,
  createShiftJobs,
  jobProtectedSlots,
  repairSlots,
} from './jobs';
import {
  borrowFromLoanShark,
  collectLoan,
  createInitialLoanState,
  repayLoanShark,
} from './loanShark';
import {
  applyRecordScore,
  createCabinetRecords,
  pickDailyChallenge,
  rollNpcSessionScore,
} from './records';
import { buildShiftReport, carriedOverCounterfeits, carriedOverTickets } from './report';
import {
  clearRouletteBets,
  createInitialRouletteState,
  placeRouletteBet,
  spinRoulette,
} from './roulette';
import { applyLocker, createLocker } from './locker';
import { countCasinoWinnings, createRunTotals } from './runTotals';
import { applyPower, createPowerState, refusedInTheDark } from './power';
import {
  cashCarryoverRate, counterfeitRisk, extraTickets, ownedCashCents, spendCash, spendCounterfeits, spendTickets,
} from './savings';
import { applyShelf, clearShelves, createShelves, dropClosedJobItems } from './shelves';
import { applyScavenge, createPockets, generateScavenge } from './scavenge';
import { spinSlots } from './slots';
import { applyStaffWing, createSecurityState, isAlarmActive } from './staffWing';
import type {
  Action,
  BlackjackHandState,
  GameState,
  MachineId,
  PlayerId,
  PlayerShiftStats,
  PlayerState,
  ToolId,
} from './types';

export function roundToNearestHalfDollar(cents: number): number {
  return Math.round(cents / 50) * 50;
}

export function floorToHalfDollar(cents: number): number {
  return Math.floor(cents / 50) * 50;
}

/**
 * Draws the slot assignment throws away. Up to V4B eight picked third copies of games. V9 takes
 * four of them back, two to pick and two to shuffle; the count leaves every later seeded roll in its place.
 */
const RETIRED_EXTRA_CABINET_DRAWS = 4;

/** Two cabinets of every game and a third of `EXTRA_CABINET_SLOTS` different ones, shuffled over the slots. */
export function createShuffledMachineSlotAssignment(
  rng: () => number = Math.random,
): MachineId[] {
  const roll = (n: number) => Math.max(0, Math.min(n - 1, Math.floor(rng() * n)));
  for (let i = 0; i < RETIRED_EXTRA_CABINET_DRAWS; i++) rng();
  const games = [...ALL_MACHINE_IDS];
  const thirdCopies = Array.from({ length: EXTRA_CABINET_SLOTS }, () => games.splice(roll(games.length), 1)[0]);
  const slots: MachineId[] = [...ALL_MACHINE_IDS, ...ALL_MACHINE_IDS, ...thirdCopies];
  for (let i = slots.length - 1; i > 0; i--) {
    const j = roll(i + 1);
    const tmp = slots[i];
    slots[i] = slots[j];
    slots[j] = tmp;
  }
  return slots;
}

export function shuffleMachineSlots(
  rng: () => number = Math.random,
): MachineId[] {
  return createShuffledMachineSlotAssignment(rng);
}

function createEmptyMachineRecord(): Record<MachineId, number> {
  return {
    snake: 0,
    brick_breaker: 0,
    space_shooter: 0,
    whack_a_mole: 0,
    stack_attack: 0,
    laser_dodge: 0,
    pong_blitz: 0,
    asteroids: 0,
    flappy_neon: 0,
    pac_maze: 0,
    crossy_lane: 0,
    missile_command: 0,
    reaction_rush: 0,
    dino_runner: 0,
    memory_matrix: 0,
    target_gallery: 0,
    rhythm_beat: 0,
    pinball_blitz: 0,
    air_hockey: 0,
    centipede_zap: 0,
    skee_roll: 0,
    hoop_shot: 0,
    neon_drift: 0,
    wire_runner: 0,
  };
}

export function createEmptyShiftStats(): PlayerShiftStats {
  return {
    ticketsEarned: 0,
    machinePlays: createEmptyMachineRecord(),
    machineTickets: createEmptyMachineRecord(),
    blackjackHandsPlayed: 0,
    blackjackNetCents: 0,
    rouletteSpins: 0,
    rouletteNetCents: 0,
    slotsSpins: 0,
    slotsNetCents: 0,
    casinoNetCents: 0,
    freePlaysTriggered: 0,
    refundsTriggered: 0,
    cashSpentCents: 0,
  };
}

export function createInitialBlackjackState(): BlackjackHandState {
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

function createPlayerState(
  id: PlayerId,
  rng: () => number = Math.random,
): PlayerState {
  return {
    id,
    cashCents: 0,
    nextShiftDeductionCents: 0,
    penalty: createPenalty(),
    staff: {
      heldTool: null,
      overrideCards: 0,
    },
    pockets: createPockets(),
    locker: createLocker(),
    blackjack: createInitialBlackjackState(),
    wardrobe: createWardrobe(),
    crime: createCrimeState(),
    roulette: createInitialRouletteState(),
    baccarat: createInitialBaccaratState(rng),
    highLowDice: createInitialHighLowDiceState(),
    moneyWheel: createInitialMoneyWheelState(),
    casinoWar: createInitialCasinoWarState(),
    plinko: createInitialPlinkoState(),
    threeCardMonte: createInitialThreeCardMonteState(),
    scratchOff: createInitialScratchOffState(),
    lastSlotsResult: null,
    activeMachine: null,
    loan: createInitialLoanState(),
    barBuffs: createInitialBarBuffs(),
    shiftStats: createEmptyShiftStats(),
  };
}

export function createInitialState(rng: () => number = Math.random): GameState {
  const deed = createDeedState();
  const machineSlotAssignment = createShuffledMachineSlotAssignment(rng);
  const cabinetRecords = createCabinetRecords(machineSlotAssignment);
  const dailyChallenge = pickDailyChallenge(null, rng);
  const player = createPlayerState(LOCAL_PLAYER_ID, rng);
  // Drawn after every other roll so seeded runs keep their values.
  const { jobs, cabinets } = createShiftJobs(
    rng, createCabinetEconomy(machineSlotAssignment.length, rng), [],
  );
  const scavenge = generateScavenge(rng, 1);
  const fence = createFence(rng, player.wardrobe.unlocked);
  const purses = createPurses(rng);
  return {
    phase: 'pre_shift',
    shift: 1,
    timeRemainingSeconds: SHIFT_DURATION_SECONDS,
    tickets: 0,
    quota: shiftQuota(deed.quotaStep, []),
    deed,
    heist: createHeistState(),
    activeEvents: [],
    lastEvents: [],
    jackpotMachineId: null,
    machineSlotAssignment,
    cabinetRecords,
    cabinets,
    jobs,
    shelves: createShelves(1, machineSlotAssignment),
    scavenge,
    fence,
    purses,
    security: createSecurityState(),
    power: createPowerState(),
    dailyChallenge,
    upgrades: {
      ticket_printer: 0,
      deep_pockets: 0,
      loyalty_card: 0,
      piggy_bank: 0,
      spare_change: 0,
      double_trouble: 0,
      sticky_fingers: 0,
    },
    teamArcadePlaysThisRun: 0,
    teamArcadePlaysThisShift: 0,
    teamMachinePlaysThisShift: createEmptyMachineRecord(),
    players: {
      [LOCAL_PLAYER_ID]: player,
    },
    lastReport: null,
    totalTicketsEarned: 0,
    totalCashGambledCents: 0,
    runTotals: createRunTotals(),
  };
}

export type FreePlaySource = 'loyalty_card' | 'free_samples' | 'deed';

/** How the prompt and the toast name each. */
export const FREE_PLAY_LABELS: Record<FreePlaySource, string> = {
  loyalty_card: 'Loyalty Card',
  free_samples: 'Free Samples',
  deed: 'Deed Perk',
};

/** What makes the next arcade game free, or null when it costs cash. */
export function freePlaySource(
  state: GameState,
  machineId?: MachineId,
): FreePlaySource | null {
  const level = state.upgrades.loyalty_card;
  if (level > 0) {
    const everyNth = UPGRADES.loyalty_card.everyNthPlayByLevel[level] ?? 0;
    if (everyNth > 0 && (state.teamArcadePlaysThisRun + 1) % everyNth === 0) {
      return 'loyalty_card';
    }
  }
  if (
    machineId !== undefined &&
    state.activeEvents.includes('free_samples') &&
    (state.teamMachinePlaysThisShift[machineId] ?? 0) === 0
  ) {
    return 'free_samples';
  }
  if (hasPerk(state, 'free_games') && state.teamArcadePlaysThisShift < DEED_FREE_GAMES) {
    return 'deed';
  }
  return null;
}

export function isNextArcadePlayFree(
  state: GameState,
  machineId?: MachineId,
): boolean {
  return freePlaySource(state, machineId) !== null;
}

export function getEffectiveMachineCostCents(
  state: GameState,
  machineId: MachineId,
): number {
  if (isNextArcadePlayFree(state, machineId)) {
    return 0;
  }
  const baseCost = MACHINES[machineId].baseCostCents;
  const { costMultiplier, freeFirstPlay } = getCombinedEventModifiers(
    state.activeEvents,
    {
      machineId,
      jackpotMachineId: state.jackpotMachineId,
      machinePlaysThisShift: state.teamMachinePlaysThisShift[machineId] ?? 0,
    },
  );
  if (freeFirstPlay) {
    return 0;
  }
  return Math.max(50, roundToNearestHalfDollar(baseCost * costMultiplier));
}

export function calculateTicketPayout(
  state: GameState,
  baseTickets: number,
  isDoubleTrouble = false,
  machineId?: MachineId,
  priorMachinePlaysThisShift?: number,
): number {
  if (baseTickets <= 0) {
    return 0;
  }
  const printerMultiplier =
    1 + state.upgrades.ticket_printer * UPGRADES.ticket_printer.bonusPerLevel;
  const machinePlays =
    priorMachinePlaysThisShift !== undefined
      ? priorMachinePlaysThisShift
      : machineId !== undefined
        ? (state.teamMachinePlaysThisShift[machineId] ?? 0)
        : undefined;
  const { ticketMultiplier } = getCombinedEventModifiers(state.activeEvents, {
    machineId,
    jackpotMachineId: state.jackpotMachineId,
    machinePlaysThisShift: machinePlays,
  });
  const doubleMultiplier = isDoubleTrouble ? 2 : 1;
  return Math.round(
    baseTickets * printerMultiplier * ticketMultiplier * doubleMultiplier,
  );
}

/**
 * Settles wagers left open when the shift ends (clock expiry or CLOCK_OUT):
 * pending Roulette / walk-up Dice chips, Casino War tie and Three-Card Monte
 * stakes are refunded; a bought scratch
 * ticket has a predetermined prize, so it is auto-scratched and credited once.
 */
function settleUnresolvedCasinoWagers(player: PlayerState): PlayerState {
  let next = settleScratchTicket(player);
  if (next.casinoWar.phase === 'tie') {
    const refund = next.casinoWar.betCents;
    next = {
      ...next,
      cashCents: next.cashCents + refund,
      casinoWar: clearCasinoWarTable(next.casinoWar),
      shiftStats: {
        ...next.shiftStats,
        casinoNetCents: next.shiftStats.casinoNetCents + refund,
      },
    };
  }
  // Walk-up Roulette and Dice chips still on the felt go back to the pocket
  // (same as DICE_CLEAR_BETS / ROULETTE_CLEAR_BETS) before carryover is computed.
  const rouletteRefund = next.roulette.pendingBets.reduce(
    (sum, bet) => sum + bet.amountCents,
    0,
  );
  if (rouletteRefund > 0) {
    next = {
      ...next,
      cashCents: next.cashCents + rouletteRefund,
      roulette: { ...next.roulette, pendingBets: [] },
    };
  }
  const diceRefund = next.highLowDice.pendingBets.reduce(
    (sum, bet) => sum + bet.amountCents,
    0,
  );
  if (diceRefund > 0) {
    next = {
      ...next,
      cashCents: next.cashCents + diceRefund,
      highLowDice: { ...next.highLowDice, pendingBets: [] },
    };
  }
  if (next.threeCardMonte.phase === 'picking') {
    const refund = next.threeCardMonte.betCents;
    next = {
      ...next,
      cashCents: next.cashCents + refund,
      threeCardMonte: createInitialThreeCardMonteState(),
      shiftStats: {
        ...next.shiftStats,
        casinoNetCents: next.shiftStats.casinoNetCents + refund,
      },
    };
  }
  return next;
}

/** Every tool goes back to its home spot, except contraband kept in the locker. */
function returnEveryonesItems(players: GameState['players']): GameState['players'] {
  return Object.fromEntries(
    Object.entries(players).map(([id, p]) => [
      id,
      {
        ...p,
        staff: returnAllTools(p.staff),
        locker: { ...p.locker, tool: isContrabandTool(p.locker.tool) ? p.locker.tool : null },
      },
    ]),
  );
}

/**
 * Settles an open shakedown, ends the trespass alarm, then confiscates
 * contraband. Returns each player and what was taken from `playerId`.
 */
function settleEveryone(
  { players, shelves }: GameState,
  playerId: PlayerId,
): { players: Record<PlayerId, PlayerState>; contraband: Contraband } {
  const settled: Record<PlayerId, PlayerState> = {};
  let contraband: Contraband = { ...NO_CONTRABAND };
  for (const [id, player] of Object.entries(players)) {
    const result = confiscateAtShiftEnd(
      player.crime.shakedownActive
        ? resolveShakedown(player, false, isAlarmActive(player))
        : { ...player, crime: { ...player.crime, alarmOutfit: null } },
      shelves,
    );
    settled[id] = result.player;
    if (id === playerId) contraband = result.contraband;
  }
  return { players: settled, contraband };
}

/**
 * Every way a shift ends comes through here once, with its open bets settled. With `quotaWaived`
 * it is a pass and no quota is taken.
 */
function evaluateShift(ended: GameState, playerId: PlayerId, quotaWaived = false): GameState {
  const counted = countCasinoWinnings(ended);
  const state: GameState = { ...counted, heist: returnDeed(counted.heist) };
  const passed = quotaWaived || state.tickets >= state.quota;
  const { players, contraband } = settleEveryone(state, playerId);
  const power = { ...state.power, outage: false, camerasDown: false };

  if (passed) {
    let unreturnedTools: ToolId[] = [];
    const excessTickets = quotaWaived ? state.tickets : extraTickets(state);
    const carryoverRate = cashCarryoverRate(state);

    const updatedPlayers: Record<PlayerId, PlayerState> = {};
    for (const [id, settled] of Object.entries(players)) {
      const out = toolsOut(settled, state.shelves);
      if (id === playerId) unreturnedTools = out;
      // The full Piggy Bank keeps every cent.
      const carriedCash = carryoverRate >= 1
        ? settled.cashCents
        : floorToHalfDollar(settled.cashCents * carryoverRate);
      updatedPlayers[id] = {
        ...settled,
        wardrobe: { ...settled.wardrobe, clawPaid: false },
        cashCents: carriedCash,
        pockets: { ...settled.pockets, counterfeits: carriedOverCounterfeits(settled.pockets.counterfeits) },
        nextShiftDeductionCents: out.length * MISSING_EQUIPMENT_FINE_CENTS,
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
      unreturnedTools.length * MISSING_EQUIPMENT_FINE_CENTS,
      unreturnedTools,
      contraband,
    );

    return {
      ...clearShelves(state),
      phase: 'report',
      power,
      tickets: carriedOverTickets(excessTickets),
      players: returnEveryonesItems(updatedPlayers),
      lastReport: quotaWaived ? { ...report, quotaWaived } : report,
    };
  }

  const updatedPlayers: Record<PlayerId, PlayerState> = {};
  for (const [id, player] of Object.entries(players)) {
    updatedPlayers[id] = {
      ...player,
      wardrobe: createWardrobe(),
      // The outfits and savings are gone, so the locker holds none of them.
      locker: { ...player.locker, disguises: [], cashCents: 0, tickets: 0, counterfeits: 0 },
      activeMachine: null,
    };
  }

  const report = buildShiftReport(state, playerId, false, 0, 0, 0, [], contraband);

  return {
    ...clearShelves(state),
    phase: 'fired',
    power,
    players: returnEveryonesItems(updatedPlayers),
    lastReport: report,
  };
}

/** Ends the shift at once at the player's own choice, by clocking out or with the deed. */
function leaveShift(state: GameState, playerId: PlayerId, quotaWaived = false): GameState {
  const players: Record<PlayerId, PlayerState> = {};
  for (const [id, player] of Object.entries(state.players)) players[id] = settleUnresolvedCasinoWagers(player);
  return evaluateShift({ ...state, players }, playerId, quotaWaived);
}

/** `HEIST_ESCAPE`: the arcade is the player's, and the next shift is on the quota's first step. */
function escapeWithDeed(state: GameState, playerId: PlayerId): GameState {
  const player = state.players[playerId];
  if (state.phase !== 'shift' || !player || player.crime.shakedownActive || !carriesDeed(state)) return state;
  return leaveShift({
    ...state,
    heist: { ...state.heist, deed: 'gone' },
    // NEXT_SHIFT adds one.
    deed: { ...state.deed, owner: 'stolen', quotaStep: 0 },
  }, playerId, true);
}

export function dispatch(
  state: GameState,
  action: Action,
  rng: () => number = Math.random,
): GameState {
  if (refusedInTheDark(state, action)) return state;
  const reduced = reduce(state, action, rng);
  const next = reduced === state ? state : dropClosedJobItems(reduced);
  return CASINO_SETTLING_ACTIONS.has(action.type) ? applyHighRoller(state, next, action) : next;
}

function reduce(state: GameState, action: Action, rng: () => number): GameState {
  switch (action.type) {
    case 'CLAW_PAY_TICKETS':
    case 'CLAW_WIN_PRIZE':
    case 'CLAW_CANCEL':
    case 'MARK_OUTFIT_WANTED':
    case 'EQUIP_DISGUISE':
      return applyWardrobe(state, action, rng);

    case 'PICKPOCKET_GUARD':
    case 'PICKPOCKET_WORKER':
      return applyStaffPickpocket(state, action, rng);

    case 'PICKPOCKET_RESOLVE':
    case 'SECURITY_SHAKEDOWN_BEGIN':
    case 'SECURITY_SHAKEDOWN_RESOLVE':
      return applyCrime(state, action);

    case 'SAFE_CRACK':
    case 'DESK_DRAWER_TAKE':
    case 'STOCKROOM_TAKE':
    case 'EVIDENCE_TAKE':
    case 'TRESPASS_ALARM':
      return applyStaffWing(state, action, rng);

    case 'POWER_CUT':
    case 'CAMERA_CUT':
    case 'POWER_RESTORED':
    case 'CAMERAS_RESTORED':
      return applyPower(state, action);

    case 'CABINET_TAMPER':
      return applyTamper(state, action);

    case 'WORKER_REPAIR_CABINET':
      return applyWorkerRepair(state, action.slotIndex);

    case 'TAKE_TOOL':
    case 'RETURN_TOOL':
      return applyToolAction(state, action);

    case 'SHELF_PUT':
    case 'SHELF_TAKE':
      return applyShelf(state, action);

    case 'LOCKER_STORE':
    case 'LOCKER_TAKE':
      return applyLocker(state, action);

    case 'JOB_COMPLETE':
    case 'JOB_PICK_GLASS':
    case 'JOB_TAKE_ITEM':
    case 'JOB_DELIVER_ITEM':
    case 'JOBS_REFRESH':
      return applyJob(state, action, rng);

    case 'SEARCH_SPOT':
    case 'RETURN_WALLET':
    case 'EMPTY_WALLET':
      return applyScavenge(state, action);

    case 'FENCE_SELL':
    case 'FENCE_BUY':
      return applyFence(state, action);

    case 'START_RUN':
      return createInitialState(rng);

    case 'BUY_UPGRADE': {
      if (state.phase !== 'pre_shift') {
        return state;
      }
      const player = state.players[action.playerId];
      if (!player) {
        return state;
      }
      const config = UPGRADES[action.upgradeId];
      const currentLevel = state.upgrades[action.upgradeId];
      if (currentLevel >= config.maxLevel) {
        return state;
      }
      const cost = config.costs[currentLevel];
      const fakes = action.counterfeits ?? 0;
      const withoutFakes = spendCounterfeits(player, fakes);
      if (!withoutFakes) {
        return state;
      }
      const offered: GameState = {
        ...state,
        players: { ...state.players, [action.playerId]: withoutFakes },
      };
      // Null too when more fakes are offered than the price.
      const paid = spendTickets(offered, action.playerId, cost - fakes);
      if (!paid) {
        return state;
      }
      const risk = counterfeitRisk(cost, fakes);
      if (risk > 0 && rng() < risk) {
        // Caught: only the fakes are gone, and a guard follows for the whole shift about to start.
        const penalty = { ...withoutFakes.penalty, activeThisShift: true };
        return {
          ...offered,
          players: { ...offered.players, [action.playerId]: { ...withoutFakes, penalty } },
        };
      }
      return {
        ...paid,
        upgrades: {
          ...state.upgrades,
          [action.upgradeId]: currentLevel + 1,
        },
      };
    }

    case 'DEED_PAY':
      return payDeed(state, action.playerId);

    case 'HEIST_DIAL_OPEN':
      return openVaultDial(state, action);

    case 'HEIST_ESCAPE':
      return escapeWithDeed(state, action.playerId);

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
        players: returnEveryonesItems(state.players),
      };
    }

    case 'PAY_MACHINE_ENTRY': {
      if (state.phase !== 'shift') {
        return state;
      }
      const player = state.players[action.playerId];
      if (
        !player ||
        carriesDeed(state) ||
        player.activeMachine !== null ||
        player.blackjack.phase === 'player_turn' ||
        player.roulette.pendingBets.length > 0 ||
        player.highLowDice.pendingBets.length > 0 ||
        (action.slotIndex !== undefined && state.cabinets.broken[action.slotIndex])
      ) {
        return state;
      }

      const costCents = getEffectiveMachineCostCents(state, action.machineId);
      const wasFree = costCents === 0;
      if (player.cashCents < costCents) {
        return state;
      }

      const doubleTroubleCount =
        UPGRADES.double_trouble.doublePlaysPerShiftByLevel[
          state.upgrades.double_trouble
        ] ?? 0;
      const isDoubleTrouble =
        state.teamArcadePlaysThisShift < doubleTroubleCount;
      const priorMachinePlaysThisShift =
        state.teamMachinePlaysThisShift[action.machineId] ?? 0;

      const updatedPlayer: PlayerState = {
        ...player,
        cashCents: player.cashCents - costCents,
        activeMachine: {
          machineId: action.machineId,
          paidCents: costCents,
          wasFree,
          isDoubleTrouble,
          priorMachinePlaysThisShift,
          slotIndex:
            action.slotIndex !== undefined &&
            state.machineSlotAssignment[action.slotIndex] === action.machineId
              ? action.slotIndex
              : undefined,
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
        teamMachinePlaysThisShift: {
          ...state.teamMachinePlaysThisShift,
          [action.machineId]: priorMachinePlaysThisShift + 1,
        },
        players: {
          ...state.players,
          [action.playerId]: updatedPlayer,
        },
      };
    }

    case 'CANCEL_MACHINE_ENTRY': {
      if (state.phase !== 'shift') {
        return state;
      }
      const player = state.players[action.playerId];
      const active = player?.activeMachine;
      if (!player || !active) {
        return state;
      }
      // Undoes exactly what PAY_MACHINE_ENTRY changed, so a free play or a
      // Double Trouble play is still due on the next real play.
      return {
        ...state,
        teamArcadePlaysThisRun: state.teamArcadePlaysThisRun - 1,
        teamArcadePlaysThisShift: state.teamArcadePlaysThisShift - 1,
        teamMachinePlaysThisShift: {
          ...state.teamMachinePlaysThisShift,
          [active.machineId]:
            active.priorMachinePlaysThisShift ??
            Math.max(0, (state.teamMachinePlaysThisShift[active.machineId] ?? 1) - 1),
        },
        players: {
          ...state.players,
          [action.playerId]: {
            ...player,
            cashCents: player.cashCents + active.paidCents,
            activeMachine: null,
            shiftStats: {
              ...player.shiftStats,
              cashSpentCents: player.shiftStats.cashSpentCents - active.paidCents,
              freePlaysTriggered:
                player.shiftStats.freePlaysTriggered - (active.wasFree ? 1 : 0),
            },
          },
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
      const priorPlays =
        active.priorMachinePlaysThisShift ??
        Math.max(0, (state.teamMachinePlaysThisShift[action.machineId] ?? 1) - 1);
      const useLiquidLuck =
        !forfeited && player.barBuffs.liquidLuckPlaysRemaining > 0;
      const useLuckyLime = !forfeited && luckyLimePending(player);
      const rawTickets = forfeited
        ? 0
        : calculateTicketPayout(
            state,
            Math.max(0, action.baseTickets),
            active.isDoubleTrouble,
            action.machineId,
            priorPlays,
          );
      const luckTickets = useLiquidLuck
        ? Math.round(rawTickets * LIQUID_LUCK_TICKET_MULTIPLIER)
        : rawTickets;
      const luckyTickets = useLuckyLime
        ? Math.round(luckTickets * LUCKY_LIME_TICKET_MULTIPLIER)
        : luckTickets;
      const boostSlot =
        !forfeited &&
        !active.wasFree &&
        active.slotIndex !== undefined &&
        state.cabinets.boostRunsLeft[active.slotIndex] > 0
          ? active.slotIndex
          : undefined;
      const ticketsAwarded =
        boostSlot === undefined ? luckyTickets : boostedTickets(luckyTickets);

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

      // Records and the daily challenge use the raw score, never the boosted payout.
      const rawScore = forfeited ? 0 : Math.max(0, Math.floor(action.baseTickets));
      const cabinetRecords =
        !forfeited && active.slotIndex !== undefined
          ? applyRecordScore(state.cabinetRecords, active.slotIndex, rawScore)
          : state.cabinetRecords;
      const { dailyChallenge } = state;
      const challengeWon =
        !forfeited &&
        !dailyChallenge.awarded &&
        action.machineId === dailyChallenge.machineId &&
        rawScore >= dailyChallenge.targetScore;
      const challengeTickets = challengeWon ? DAILY_CHALLENGE_REWARD_TICKETS : 0;

      const updatedPlayer: PlayerState = {
        ...player,
        cashCents: player.cashCents + refundCents,
        activeMachine: null,
        barBuffs: {
          ...player.barBuffs,
          liquidLuckPlaysRemaining: useLiquidLuck
            ? player.barBuffs.liquidLuckPlaysRemaining - 1
            : player.barBuffs.liquidLuckPlaysRemaining,
          vending: useLuckyLime ? null : player.barBuffs.vending,
        },
        shiftStats: {
          ...stats,
          ticketsEarned: stats.ticketsEarned + ticketsAwarded + challengeTickets,
          machinePlays: {
            ...stats.machinePlays,
            [action.machineId]: (stats.machinePlays[action.machineId] ?? 0) + 1,
          },
          machineTickets: {
            ...stats.machineTickets,
            [action.machineId]:
              (stats.machineTickets[action.machineId] ?? 0) + ticketsAwarded,
          },
          refundsTriggered: stats.refundsTriggered + (shouldRefund ? 1 : 0),
        },
      };

      return {
        ...state,
        tickets: state.tickets + ticketsAwarded + challengeTickets,
        totalTicketsEarned: state.totalTicketsEarned + ticketsAwarded + challengeTickets,
        cabinetRecords,
        cabinets:
          boostSlot === undefined
            ? state.cabinets
            : consumeBoostRun(state.cabinets, boostSlot),
        dailyChallenge: challengeWon ? { ...dailyChallenge, awarded: true } : dailyChallenge,
        players: {
          ...state.players,
          [action.playerId]: updatedPlayer,
        },
      };
    }

    case 'NPC_MACHINE_SESSION': {
      const machineId = state.machineSlotAssignment[action.slotIndex];
      if (state.phase !== 'shift' || !machineId) {
        return state;
      }
      const cabinetRecords = applyRecordScore(
        state.cabinetRecords,
        action.slotIndex,
        rollNpcSessionScore(machineId, rng),
      );
      const cabinets = addNpcSessionCoins(state.cabinets, action.slotIndex);
      return { ...state, cabinetRecords, cabinets };
    }

    case 'CLOCK_OUT': {
      if (state.phase !== 'shift') {
        return state;
      }
      if (!state.players[action.playerId]) {
        return state;
      }
      return leaveShift(state, action.playerId);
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
        const protectedSlots = jobProtectedSlots(state);
        for (const player of Object.values(state.players)) {
          const slot = player.activeMachine?.slotIndex;
          if (slot !== undefined) protectedSlots.add(slot);
        }
        return {
          ...state,
          timeRemainingSeconds: nextTime,
          cabinets: stepBreakdowns(state, nextTime, protectedSlots, rng),
        };
      }

      // Timer hit 0: return any unfinished Blackjack bet and evaluate the shift
      // (Roulette / walk-up Dice chips are refunded in settleUnresolvedCasinoWagers).
      // V2C-3A: refund a Casino War tie / Monte stake; auto-scratch a bought ticket.
      const settledPlayers: Record<PlayerId, PlayerState> = {};
      for (const [id, rawPlayer] of Object.entries(state.players)) {
        const player = settleUnresolvedCasinoWagers(rawPlayer);
        const bjRefund =
          player.blackjack.phase === 'player_turn' && player.blackjack.betCents > 0
            ? player.blackjack.betCents
            : 0;
        settledPlayers[id] = {
          ...player,
          cashCents: player.cashCents + bjRefund,
          blackjack:
            bjRefund > 0
              ? {
                  ...player.blackjack,
                  phase: 'betting',
                  playerHand: [],
                  dealerHand: [],
                  betCents: 0,
                  outcome: null,
                  payoutCents: 0,
                }
              : player.blackjack,
          activeMachine: null,
        };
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
      const quotaStep = state.deed.quotaStep + 1;
      const previousEvents =
        state.activeEvents.length > 0 ? state.activeEvents : state.lastEvents;
      const nextEvents = rollShiftEvents(nextShift, previousEvents, rng);
      const jackpotMachineId = nextEvents.includes('jackpot_night')
        ? ALL_MACHINE_IDS[
            Math.max(
              0,
              Math.min(
                ALL_MACHINE_IDS.length - 1,
                Math.floor(rng() * ALL_MACHINE_IDS.length),
              ),
            )
          ]
        : null;

      const updatedPlayers: Record<PlayerId, PlayerState> = {};
      for (const [id, player] of Object.entries(state.players)) {
        // No shift adds cash. Frank first, then the tool fine: each from the pockets, then the locker.
        const collected = collectLoan(player);
        const fineCents = Math.min(player.nextShiftDeductionCents, ownedCashCents(collected));
        // Never null: the fine is at most what is owned.
        const fined = spendCash(collected, fineCents) ?? collected;
        const { pendingNextShift } = player.penalty;
        updatedPlayers[id] = {
          ...fined,
          nextShiftDeductionCents: 0,
          penalty: { pendingNextShift: false, activeThisShift: pendingNextShift },
          crime: createCrimeState(),
          wardrobe: { ...player.wardrobe, wantedOutfitsThisShift: [], clawPaid: false },
          blackjack: {
            ...player.blackjack,
            phase: 'betting',
            playerHand: [],
            dealerHand: [],
            betCents: 0,
            outcome: null,
            payoutCents: 0,
          },
          roulette: createInitialRouletteState(),
          baccarat: {
            ...player.baccarat,
            phase: 'betting',
            playerHand: [],
            bankerHand: [],
            betTarget: null,
            betCents: 0,
            outcome: null,
            payoutCents: 0,
            playerTotal: 0,
            bankerTotal: 0,
          },
          highLowDice: createInitialHighLowDiceState(),
          moneyWheel: createInitialMoneyWheelState(),
          casinoWar: createInitialCasinoWarState(),
          plinko: createInitialPlinkoState(),
          threeCardMonte: createInitialThreeCardMonteState(),
          scratchOff: createInitialScratchOffState(),
          lastSlotsResult: null,
          activeMachine: null,
          barBuffs: createInitialBarBuffs(),
          shiftStats: createEmptyShiftStats(),
        };
      }

      const machineSlotAssignment = createShuffledMachineSlotAssignment(rng);
      const dailyChallenge = pickDailyChallenge(state.dailyChallenge.machineId, rng);
      // Drawn after every other roll so seeded runs keep their values.
      const { jobs, cabinets } = createShiftJobs(
        rng,
        createCabinetEconomy(machineSlotAssignment.length, rng),
        repairSlots(state.jobs.list),
      );
      const scavenge = generateScavenge(rng, nextShift);
      const fence = createFence(rng, updatedPlayers[LOCAL_PLAYER_ID].wardrobe.unlocked);
      const purses = createPurses(rng);

      return {
        ...state,
        phase: 'pre_shift',
        shift: nextShift,
        timeRemainingSeconds: SHIFT_DURATION_SECONDS,
        quota: shiftQuota(quotaStep, nextEvents),
        deed: { ...state.deed, paidThisBreak: false, quotaStep },
        heist: createHeistState(),
        activeEvents: nextEvents,
        lastEvents: [...previousEvents],
        jackpotMachineId,
        machineSlotAssignment,
        cabinetRecords: createCabinetRecords(machineSlotAssignment),
        cabinets,
        jobs,
        shelves: createShelves(nextShift, machineSlotAssignment),
        scavenge,
        fence,
        purses,
        security: createSecurityState(),
        power: createPowerState(),
        dailyChallenge,
        teamArcadePlaysThisShift: 0,
        teamMachinePlaysThisShift: createEmptyMachineRecord(),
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

    case 'ROULETTE_PLACE_BET':
      return placeRouletteBet(
        state,
        action.playerId,
        action.betType,
        action.amountCents,
        action.straightNumber,
      );

    case 'ROULETTE_CLEAR_BETS':
    case 'ROULETTE_CANCEL_BETS':
      return clearRouletteBets(state, action.playerId);

    case 'ROULETTE_SPIN':
      return spinRoulette(state, action.playerId, rng);

    case 'SLOTS_SPIN':
      return spinSlots(state, action.playerId, action.amountCents, rng);

    case 'BACCARAT_BET':
      return resolveBaccaratBet(
        state,
        action.playerId,
        action.target,
        action.betCents,
        rng,
      );

    case 'BACCARAT_RESET':
      return resetBaccaratTable(state, action.playerId);

    case 'DICE_ROLL':
      return resolveHighLowDiceRoll(
        state,
        action.playerId,
        action.target,
        action.betCents,
        rng,
      );

    case 'DICE_RESET':
      return resetHighLowDiceTable(state, action.playerId);

    case 'DICE_PLACE_BET':
      return placeDiceBet(
        state,
        action.playerId,
        action.target,
        action.amountCents,
      );

    case 'DICE_CLEAR_BETS':
      return clearDiceBets(state, action.playerId);

    case 'DICE_ROLL_BETS':
      return rollDiceBets(state, action.playerId, rng);

    case 'MONEY_WHEEL_SPIN':
      return spinMoneyWheel(state, action.playerId, action.tier, action.betCents, rng);

    case 'MONEY_WHEEL_RESET':
      return resetMoneyWheel(state, action.playerId);

    case 'CASINO_WAR_BET':
      return placeCasinoWarBet(state, action.playerId, action.betCents, rng);

    case 'CASINO_WAR_SURRENDER':
      return surrenderCasinoWar(state, action.playerId);

    case 'CASINO_WAR_GO_TO_WAR':
      return goToWarCasinoWar(state, action.playerId, rng);

    case 'CASINO_WAR_RESET':
      return resetCasinoWarTable(state, action.playerId);

    case 'PLINKO_DROP':
      return dropPlinko(state, action.playerId, action.column, action.betCents, rng);

    case 'PLINKO_RESET':
      return resetPlinko(state, action.playerId);

    case 'MONTE_START':
      return startThreeCardMonte(state, action.playerId, action.betCents, rng);

    case 'MONTE_PICK':
      return pickThreeCardMonte(state, action.playerId, action.cupIndex);

    case 'MONTE_RESET':
      return resetThreeCardMonte(state, action.playerId);

    case 'SCRATCH_BUY':
      return buyScratchTicket(state, action.playerId, action.tierId, rng);

    case 'SCRATCH_REVEAL':
      return revealScratchPanel(state, action.playerId, action.panelIndex);

    case 'SCRATCH_RESET':
      return resetScratchOff(state, action.playerId);

    case 'LOAN_BORROW':
      return borrowFromLoanShark(state, action.playerId, action.principalCents);

    case 'LOAN_REPAY':
      return repayLoanShark(state, action.playerId, action.amountCents);

    case 'BAR_BUY_DRINK':
      return buyBarDrink(state, action.playerId, action.drinkId);

    case 'VEND_BUY':
      return applyVending(state, action, rng);

    default:
      return state;
  }
}
