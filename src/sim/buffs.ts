/**
 * What the player's drinks do right now. Every system that a buff changes reads
 * its number from `buffEffects`. Pure.
 */
import {
  FIZZ_RUSH_SPRINT_MULTIPLIER,
  GLINT_RANGE_METERS,
  GLOW_GRAPE_GLINT_RANGE_METERS,
  QUICK_GINGER_HOLD_SPEEDUP,
  STEADY_COLA_MARKER_SCALE,
} from './config';
import type { GameState, PlayerId, PlayerState, SodaId } from './types';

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

export function buffEffects(state: GameState, playerId: PlayerId): BuffEffects {
  const player = state.players[playerId];
  if (state.phase !== 'shift' || !player) return NEUTRAL_BUFFS;
  const soda = activeSoda(player, state.timeRemainingSeconds);
  return {
    ...NEUTRAL_BUFFS,
    sprintSpeedMultiplier: soda === 'fizz_rush' ? FIZZ_RUSH_SPRINT_MULTIPLIER : 1,
    staminaDrainFree: soda === 'endless_energy',
    pickpocketMarkerScale: soda === 'steady_cola' ? STEADY_COLA_MARKER_SCALE : 1,
    glintRangeMeters: soda === 'glow_grape' ? GLOW_GRAPE_GLINT_RANGE_METERS : GLINT_RANGE_METERS,
    holdRate: soda === 'quick_ginger' ? 1 + QUICK_GINGER_HOLD_SPEEDUP : 1,
  };
}
