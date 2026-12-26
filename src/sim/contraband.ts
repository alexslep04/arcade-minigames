/**
 * Security Keycards, lifts on guards, contraband and the next-shift penalty.
 * Contraband is the Skimmer or the Wire Clippers in hand and any keycard in pockets;
 * the locker is never contraband. Pure; plugs into `dispatch` like crime.ts.
 */
import { GUARD_CASH_DOLLARS } from './config';
import { between } from './scavenge';
import { markWanted } from './wardrobe';
import type { Action, GameState, PlayerId, PlayerState, Rng, SecurityKey, ShiftReport, ToolId } from './types';

export type Contraband = ShiftReport['contraband'];

export const NO_CONTRABAND: Readonly<Contraband> = {
  skimmerTaken: false, clippersTaken: false, keysTaken: 0, penaltyNextShift: false,
};

/** Tools no employee should have: never fined, but confiscated from a hand with the penalty. */
export const CONTRABAND_TOOLS: readonly ToolId[] = ['skimmer', 'wireClippers'];

export function isContrabandTool(tool: ToolId | null): boolean {
  return tool !== null && CONTRABAND_TOOLS.includes(tool);
}

export function createPenalty(): PlayerState['penalty'] {
  return { pendingNextShift: false, activeThisShift: false };
}

/** A keycard opens the door only in the shift it was lifted; after that it is expired. */
export function isKeyValid(key: SecurityKey, shift: number): boolean {
  return key.shift === shift;
}

/** Pockets only: a keycard in the locker opens nothing. */
export function hasValidSecurityKey(state: GameState, playerId: PlayerId): boolean {
  return state.players[playerId]?.pockets.securityKeys.some((key) => isKeyValid(key, state.shift)) ?? false;
}

export function carriesContraband(player: PlayerState): boolean {
  return isContrabandTool(player.staff.heldTool) || player.pockets.securityKeys.length > 0;
}

/** Halved after the garnish, then the usual deductions, never below $0. */
export function penaltyStartingCash(carriedCents: number, budgetCents: number, deductionCents: number): number {
  return Math.max(0, Math.floor((carriedCents + budgetCents) / 2) - deductionCents);
}

/**
 * Shift end: a contraband tool in hand is confiscated and brings the penalty;
 * pocket keycards are confiscated without one. The locker keeps its tool and
 * keycards, and radios are no contraband.
 */
export function confiscateAtShiftEnd(player: PlayerState): { player: PlayerState; contraband: Contraband } {
  const { heldTool } = player.staff;
  const toolTaken = isContrabandTool(heldTool);
  const pendingNextShift = player.penalty.pendingNextShift || toolTaken;
  return {
    player: {
      ...player,
      staff: toolTaken ? { ...player.staff, heldTool: null } : player.staff,
      pockets: { ...player.pockets, securityKeys: [] },
      penalty: { ...player.penalty, pendingNextShift },
    },
    contraband: {
      skimmerTaken: heldTool === 'skimmer',
      clippersTaken: heldTool === 'wireClippers',
      keysTaken: player.pockets.securityKeys.length,
      penaltyNextShift: pendingNextShift,
    },
  };
}

/**
 * `PICKPOCKET_GUARD` (V4 E3): one lift per guard per shift, a bust included.
 * Only the cash zone draws. A bust or a witnessed lift marks the outfit wanted;
 * on a bust the world starts the shakedown.
 */
export function applyGuardPickpocket(
  state: GameState,
  action: Extract<Action, { type: 'PICKPOCKET_GUARD' }>,
  rng: Rng,
): GameState {
  const { playerId, guardId, loot, witnessed } = action;
  const player = state.players[playerId];
  if (state.phase !== 'shift' || !player) return state;
  if (player.crime.shakedownActive || player.wardrobe.clawPaid || player.activeMachine) return state;
  const { guardsLifted } = state.security;
  if (guardsLifted.includes(guardId)) return state;
  const { crime, pockets, wardrobe } = player;
  const cashCents = loot === 'cash' ? 100 * between(rng, GUARD_CASH_DOLLARS) : 0;
  const next: PlayerState = {
    ...player,
    cashCents: player.cashCents + cashCents,
    crime: { ...crime, stolenCashCents: crime.stolenCashCents + cashCents },
    pockets: {
      ...pockets,
      radios: pockets.radios + (loot === 'radio' ? 1 : 0),
      securityKeys: loot === 'keycard' ? [...pockets.securityKeys, { shift: state.shift }] : pockets.securityKeys,
    },
    wardrobe: witnessed || loot === 'bust' ? markWanted(wardrobe) : wardrobe,
  };
  return {
    ...state,
    security: { ...state.security, guardsLifted: [...guardsLifted, guardId] },
    players: { ...state.players, [playerId]: next },
  };
}
