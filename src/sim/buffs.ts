/**
 * What the player's drinks do right now. Every system that a buff changes reads
 * its number from `buffEffects`. Pure.
 */
import {
  COLD_BREW_HOLD_SPEEDUP,
  DOUBLE_SHOT_REGEN_MULTIPLIER,
  FIZZ_RUSH_SPRINT_MULTIPLIER,
  GLINT_RANGE_METERS,
  GLOW_GRAPE_GLINT_RANGE_METERS,
  HIGH_ROLLER_WINNINGS_BONUS,
  QUICK_GINGER_HOLD_SPEEDUP,
  STEADY_COLA_MARKER_SCALE,
} from './config';
import type { Action, GameState, PlayerId, PlayerState, RevealTable, SodaId } from './types';

export interface BuffEffects {
  sprintSpeedMultiplier: number;
  staminaDrainFree: boolean;
  staminaRegenMultiplier: number;
  pickpocketMarkerScale: number;
  glintRangeMeters: number;
  /** How fast hold actions fill; 1 is normal speed. */
  holdRate: number;
  loungeLizard: boolean;
}

export const NEUTRAL_BUFFS: BuffEffects = {
  sprintSpeedMultiplier: 1,
  staminaDrainFree: false,
  staminaRegenMultiplier: 1,
  pickpocketMarkerScale: 1,
  glintRangeMeters: GLINT_RANGE_METERS,
  holdRate: 1,
  loungeLizard: false,
};

/** Lucky Lime has no time limit: it waits for the next counted arcade play. */
export function luckyLimePending(player: PlayerState): boolean {
  return player.barBuffs.vending?.soda === 'lucky_lime';
}

export function activeSoda(player: PlayerState, timeRemainingSeconds: number): SodaId | null {
  const { vending } = player.barBuffs;
  if (!vending) return null;
  return luckyLimePending(player) || timeRemainingSeconds > vending.endsAtSeconds ? vending.soda : null;
}

/** Whole seconds left on the soda, or null for Lucky Lime and for no soda. */
export function sodaSecondsLeft(player: PlayerState, timeRemainingSeconds: number): number | null {
  const { vending } = player.barBuffs;
  if (!vending || luckyLimePending(player) || !activeSoda(player, timeRemainingSeconds)) return null;
  return Math.ceil(timeRemainingSeconds - vending.endsAtSeconds);
}

/** Whole seconds left on Lounge Lizard, or null when it isn't running. */
export function loungeLizardSecondsLeft(
  player: PlayerState,
  timeRemainingSeconds: number,
): number | null {
  const endsAt = player.barBuffs.loungeLizardEndsAtSeconds;
  return endsAt !== null && timeRemainingSeconds > endsAt
    ? Math.ceil(timeRemainingSeconds - endsAt)
    : null;
}

export function buffEffects(state: GameState, playerId: PlayerId): BuffEffects {
  const player = state.players[playerId];
  if (state.phase !== 'shift' || !player) return NEUTRAL_BUFFS;
  const soda = activeSoda(player, state.timeRemainingSeconds);
  const { barBuffs } = player;
  return {
    sprintSpeedMultiplier: soda === 'fizz_rush' ? FIZZ_RUSH_SPRINT_MULTIPLIER : 1,
    staminaDrainFree: soda === 'endless_energy',
    staminaRegenMultiplier: barBuffs.doubleShotActive ? DOUBLE_SHOT_REGEN_MULTIPLIER : 1,
    pickpocketMarkerScale: soda === 'steady_cola' ? STEADY_COLA_MARKER_SCALE : 1,
    glintRangeMeters: soda === 'glow_grape' ? GLOW_GRAPE_GLINT_RANGE_METERS : GLINT_RANGE_METERS,
    holdRate:
      (soda === 'quick_ginger' ? 1 + QUICK_GINGER_HOLD_SPEEDUP : 1) *
      (barBuffs.coldBrewActive ? 1 + COLD_BREW_HOLD_SPEEDUP : 1),
    loungeLizard: loungeLizardSecondsLeft(player, state.timeRemainingSeconds) !== null,
  };
}

/** The actions that can settle a casino bet. */
export const CASINO_SETTLING_ACTIONS: ReadonlySet<Action['type']> = new Set<Action['type']>([
  'BJ_PLACE_BET',
  'BJ_HIT',
  'BJ_STAND',
  'BJ_DOUBLE_DOWN',
  'ROULETTE_SPIN',
  'SLOTS_SPIN',
  'BACCARAT_BET',
  'DICE_ROLL',
  'DICE_ROLL_BETS',
  'MONEY_WHEEL_SPIN',
  'CASINO_WAR_BET',
  'CASINO_WAR_SURRENDER',
  'CASINO_WAR_GO_TO_WAR',
  'PLINKO_DROP',
  'MONTE_PICK',
  'SCRATCH_REVEAL',
]);

interface CasinoSettlement {
  stakeCents: number;
  /** Everything returned, stake included. */
  payoutCents: number;
}

function tableSettlement<T extends { phase: string; payoutCents: number }>(
  before: T,
  after: T,
  stakeCents: (table: T) => number,
): CasinoSettlement | null {
  return after !== before && after.phase === 'resolved'
    ? { stakeCents: stakeCents(after), payoutCents: after.payoutCents }
    : null;
}

/** What the bet that `action` settled cost and returned, or null when it settled none. */
export function casinoSettlement(
  before: PlayerState,
  after: PlayerState,
  action: Action,
): CasinoSettlement | null {
  switch (action.type) {
    case 'BJ_PLACE_BET':
    case 'BJ_HIT':
    case 'BJ_STAND':
    case 'BJ_DOUBLE_DOWN':
      return tableSettlement(before.blackjack, after.blackjack, (t) => t.betCents);
    case 'BACCARAT_BET':
      return tableSettlement(before.baccarat, after.baccarat, (t) => t.betCents);
    case 'DICE_ROLL':
    case 'DICE_ROLL_BETS':
      return tableSettlement(before.highLowDice, after.highLowDice, (t) => t.betCents);
    case 'MONEY_WHEEL_SPIN':
      return tableSettlement(before.moneyWheel, after.moneyWheel, (t) => t.betCents);
    case 'CASINO_WAR_BET':
    case 'CASINO_WAR_SURRENDER':
    case 'CASINO_WAR_GO_TO_WAR':
      return tableSettlement(before.casinoWar, after.casinoWar, (t) => t.betCents + t.warBetCents);
    case 'PLINKO_DROP':
      return tableSettlement(before.plinko, after.plinko, (t) => t.betCents);
    case 'MONTE_PICK':
      return tableSettlement(before.threeCardMonte, after.threeCardMonte, (t) => t.betCents);
    case 'SCRATCH_REVEAL':
      return tableSettlement(before.scratchOff, after.scratchOff, (t) => t.ticketCostCents);
    case 'ROULETTE_SPIN':
      return after.roulette === before.roulette
        ? null
        : {
            stakeCents: after.roulette.lastTotalWageredCents,
            payoutCents: after.roulette.lastPayoutCents,
          };
    case 'SLOTS_SPIN':
      return after.lastSlotsResult === null || after.lastSlotsResult === before.lastSlotsResult
        ? null
        : {
            stakeCents: after.lastSlotsResult.betCents,
            payoutCents: after.lastSlotsResult.payoutCents,
          };
    default:
      return null;
  }
}

const REVEAL_TABLE_OF: Partial<Record<Action['type'], RevealTable>> = {
  ROULETTE_SPIN: 'roulette',
  DICE_ROLL: 'dice',
  DICE_ROLL_BETS: 'dice',
  SLOTS_SPIN: 'slots',
};

/** The player's cash without what `tables` just paid: shown while their animations hide the result. */
export function cashBeforeReveal(player: PlayerState, tables: readonly RevealTable[]): number {
  const payoutCents: Record<RevealTable, number> = {
    roulette: player.roulette.lastPayoutCents,
    dice: player.highLowDice.payoutCents,
    slots: player.lastSlotsResult?.payoutCents ?? 0,
  };
  const hiddenCents = tables.reduce(
    (sum, table) => sum + payoutCents[table] + player.barBuffs.highRollerBonusCents[table],
    0,
  );
  return Math.max(0, player.cashCents - hiddenCents);
}

/**
 * High Roller: every settled bet uses one up, and a winning one pays a share of
 * its profit on top. A table that hides its result keeps the bonus it added (or
 * 0, once the bets run out), so its cash readout can hide that too.
 */
export function applyHighRoller(before: GameState, after: GameState, action: Action): GameState {
  if (!('playerId' in action)) return after;
  const playerBefore = before.players[action.playerId];
  const player = after.players[action.playerId];
  if (!playerBefore || !player) return after;
  const settlement = casinoSettlement(playerBefore, player, action);
  if (!settlement) return after;
  const { barBuffs } = player;
  const active = barBuffs.highRollerBetsLeft > 0;
  const profitCents = Math.max(0, settlement.payoutCents - settlement.stakeCents);
  const bonusCents = active ? Math.floor(profitCents * HIGH_ROLLER_WINNINGS_BONUS) : 0;
  const table = REVEAL_TABLE_OF[action.type];
  if (!active && (!table || barBuffs.highRollerBonusCents[table] === 0)) return after;
  return {
    ...after,
    players: {
      ...after.players,
      [action.playerId]: {
        ...player,
        cashCents: player.cashCents + bonusCents,
        barBuffs: {
          ...barBuffs,
          highRollerBetsLeft: active ? barBuffs.highRollerBetsLeft - 1 : 0,
          highRollerBonusCents: table
            ? { ...barBuffs.highRollerBonusCents, [table]: bonusCents }
            : barBuffs.highRollerBonusCents,
        },
        shiftStats: {
          ...player.shiftStats,
          casinoNetCents: player.shiftStats.casinoNetCents + bonusCents,
        },
      },
    },
  };
}
