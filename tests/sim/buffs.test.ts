import { describe, expect, it } from 'vitest';
import {
  activeSoda,
  buffEffects,
  luckyLimePending,
  NEUTRAL_BUFFS,
  sodaSecondsLeft,
  type BuffEffects,
} from '../../src/sim/buffs';
import { GLINT_RANGE_METERS, LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import type { BarBuffState, GameState, SodaId } from '../../src/sim/types';

const playerId = LOCAL_PLAYER_ID;

function withVending(vending: BarBuffState['vending'], overrides: Partial<GameState> = {}): GameState {
  const base = createInitialState(() => 0.5);
  const player = base.players[playerId];
  return {
    ...base,
    phase: 'shift',
    timeRemainingSeconds: 600,
    players: { [playerId]: { ...player, barBuffs: { ...player.barBuffs, vending } } },
    ...overrides,
  };
}

describe('soda buffs', () => {
  it('buffEffects maps each soda to its effect and is neutral outside a shift', () => {
    const changes: Record<SodaId, Partial<BuffEffects>> = {
      fizz_rush: { sprintSpeedMultiplier: 1.2 },
      steady_cola: { pickpocketMarkerScale: 0.85 },
      glow_grape: { glintRangeMeters: 10 },
      quick_ginger: { holdRate: 1.25 },
      endless_energy: { staminaDrainFree: true },
      lucky_lime: {},
    };
    for (const soda of Object.keys(changes) as SodaId[]) {
      const vending = { soda, endsAtSeconds: 540 };
      expect(buffEffects(withVending(vending), playerId), soda)
        .toEqual({ ...NEUTRAL_BUFFS, ...changes[soda] });
      expect(buffEffects(withVending(vending, { phase: 'report' }), playerId), soda).toEqual(NEUTRAL_BUFFS);
      // Run out: the effect stops exactly at the end time.
      expect(buffEffects(withVending(vending, { timeRemainingSeconds: 540 }), playerId), soda)
        .toEqual(NEUTRAL_BUFFS);
    }
  });

  it('is neutral with no soda or no such player', () => {
    expect(NEUTRAL_BUFFS).toEqual({
      sprintSpeedMultiplier: 1,
      staminaDrainFree: false,
      staminaRegenMultiplier: 1,
      pickpocketMarkerScale: 1,
      glintRangeMeters: GLINT_RANGE_METERS,
      holdRate: 1,
      loungeLizard: false,
    });
    expect(buffEffects(withVending(null), playerId)).toEqual(NEUTRAL_BUFFS);
    expect(buffEffects(withVending(null), 'nobody' as typeof playerId)).toEqual(NEUTRAL_BUFFS);
  });

  it('Lucky Lime stays active with no countdown until it is used', () => {
    const lime = withVending({ soda: 'lucky_lime', endsAtSeconds: 540 }).players[playerId];
    expect(activeSoda(lime, 100)).toBe('lucky_lime');
    expect(sodaSecondsLeft(lime, 600)).toBeNull();
    expect(luckyLimePending(lime)).toBe(true);

    const cola = withVending({ soda: 'steady_cola', endsAtSeconds: 540 }).players[playerId];
    expect(luckyLimePending(cola)).toBe(false);
    const none = withVending(null).players[playerId];
    expect(luckyLimePending(none)).toBe(false);
    expect(activeSoda(none, 600)).toBeNull();
    expect(sodaSecondsLeft(none, 600)).toBeNull();
  });
});
