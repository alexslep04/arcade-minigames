/**
 * Pure sprint stamina state & step helper for the 3D first-person player.
 */

export interface StaminaState {
  value: number;
  exhausted: boolean;
}

export interface StaminaStepResult {
  canSprint: boolean;
  speedMultiplier: number;
}

/** What drinks other than Espresso change about sprinting. */
export interface StaminaMods {
  speedMultiplier: number;
  regenMultiplier: number;
  drainFree: boolean;
}

export const NO_STAMINA_MODS: StaminaMods = { speedMultiplier: 1, regenMultiplier: 1, drainFree: false };

export const SPRINT_DRAIN_SECONDS = 3.0;
export const SPRINT_REGEN_SECONDS = 6.0;
export const ESPRESSO_DRAIN_SECONDS = 6.0;
export const ESPRESSO_REGEN_SECONDS = 3.5;
export const ESPRESSO_SPRINT_MULTIPLIER = 1.2;
export const STAMINA_RESUME_THRESHOLD = 0.1;

const FLOAT_EPSILON = 1e-9;

export function createStaminaState(): StaminaState {
  return { value: 1, exhausted: false };
}

/**
 * Advances sprint stamina for a single frame and returns whether sprinting
 * is currently permitted along with any active sprint speed multiplier.
 */
export function stepSprintStamina(
  state: StaminaState,
  wantsSprint: boolean,
  isMoving: boolean,
  dt: number,
  espressoActive?: boolean,
  mods: StaminaMods = NO_STAMINA_MODS,
): StaminaStepResult {
  const safeDt = Number.isFinite(dt) ? Math.max(0, dt) : 0;
  state.value = Math.min(1, Math.max(0, state.value));

  if (wantsSprint && isMoving && !state.exhausted && state.value > 0) {
    const drainSeconds = espressoActive
      ? ESPRESSO_DRAIN_SECONDS
      : SPRINT_DRAIN_SECONDS;
    if (!mods.drainFree) state.value = Math.max(0, state.value - safeDt / drainSeconds);
    if (state.value <= FLOAT_EPSILON) {
      state.value = 0;
      state.exhausted = true;
    }
    return {
      canSprint: true,
      speedMultiplier: (espressoActive ? ESPRESSO_SPRINT_MULTIPLIER : 1) * mods.speedMultiplier,
    };
  }

  const regenSeconds =
    (espressoActive ? ESPRESSO_REGEN_SECONDS : SPRINT_REGEN_SECONDS) / mods.regenMultiplier;
  state.value = Math.min(1, state.value + safeDt / regenSeconds);
  if (state.value >= 1 - FLOAT_EPSILON) {
    state.value = 1;
  }
  if (
    state.exhausted &&
    state.value + FLOAT_EPSILON >= STAMINA_RESUME_THRESHOLD
  ) {
    state.exhausted = false;
  }

  return {
    canSprint: false,
    speedMultiplier: 1,
  };
}
