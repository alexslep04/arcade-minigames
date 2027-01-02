/**
 * Keycards, lifts on guards and maintenance workers, contraband and the next-shift penalty.
 * Contraband is the Skimmer or the Wire Clippers in hand and any keycard in pockets, and at
 * shift end such a tool on a storage shelf; the locker is never contraband. Pure; plugs into `dispatch` like crime.ts.
 */
import { GUARD_CASH_DOLLARS, WORKER_CASH_DOLLARS } from './config';
import { countCashEarned } from './runTotals';
import { between } from './scavenge';
import { shelvedTools } from './shelves';
import { markWanted } from './wardrobe';
import type { Action, GameState, PlayerId, PlayerState, Rng, SecurityKey, ShelvesState, ShiftReport, ToolId } from './types';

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

/** Whether the two are alike: of the same shift, and both a guard's or both a worker's. */
export function isSameKey(a: SecurityKey, b: SecurityKey): boolean {
  return a.shift === b.shift && !!a.maintenance === !!b.maintenance;
}

/** A guard's keycard, or a worker's (`maintenance`). Pockets only: one in the locker opens nothing. */
export function hasValidKey(state: GameState, playerId: PlayerId, maintenance = false): boolean {
  return state.players[playerId]?.pockets.securityKeys
    .some((key) => isKeyValid(key, state.shift) && !!key.maintenance === maintenance) ?? false;
}

export function carriesContraband(player: PlayerState): boolean {
  return isContrabandTool(player.staff.heldTool) || player.pockets.securityKeys.length > 0;
}

/** A contraband tool where shift end finds it: in a hand, or on a storage shelf. */
export interface ContrabandOut { tool: ToolId; onShelf: boolean }

/** The contraband tools shift end would find: the one in hand, then any he left on the shelves. */
export function contrabandToolsOut({ id, staff }: PlayerState, shelves: ShelvesState): ContrabandOut[] {
  return [
    ...(staff.heldTool ? [{ tool: staff.heldTool, onShelf: false }] : []),
    ...shelvedTools(shelves, id).map((tool) => ({ tool, onShelf: true })),
  ].filter(({ tool }) => isContrabandTool(tool));
}

/**
 * Shift end: a contraband tool in hand or left on the `shelves` is confiscated and brings
 * the penalty (the caller clears the shelves); pocket keycards are confiscated without one. The locker keeps its tool and
 * keycards, and radios are no contraband.
 */
export function confiscateAtShiftEnd(player: PlayerState, shelves: ShelvesState): { player: PlayerState; contraband: Contraband } {
  const taken = contrabandToolsOut(player, shelves).map(({ tool }) => tool);
  const pendingNextShift = player.penalty.pendingNextShift || taken.length > 0;
  return {
    player: {
      ...player,
      staff: isContrabandTool(player.staff.heldTool) ? { ...player.staff, heldTool: null } : player.staff,
      pockets: { ...player.pockets, securityKeys: [] },
      penalty: { ...player.penalty, pendingNextShift },
    },
    contraband: {
      skimmerTaken: taken.includes('skimmer'),
      clippersTaken: taken.includes('wireClippers'),
      keysTaken: player.pockets.securityKeys.length,
      penaltyNextShift: pendingNextShift,
    },
  };
}

/**
 * `PICKPOCKET_GUARD` (V4 E3) and `PICKPOCKET_WORKER`: one lift per guard or worker per shift, a bust
 * included. Only the cash zone draws. A bust or a witnessed lift marks the outfit wanted;
 * on a guard's bust the world starts the shakedown.
 */
export function applyStaffPickpocket(
  state: GameState,
  action: Extract<Action, { type: 'PICKPOCKET_GUARD' | 'PICKPOCKET_WORKER' }>,
  rng: Rng,
): GameState {
  const { playerId, loot, witnessed } = action;
  const worker = action.type === 'PICKPOCKET_WORKER';
  const id = worker ? action.workerId : action.guardId;
  const player = state.players[playerId];
  if (state.phase !== 'shift' || !player) return state;
  if (player.crime.shakedownActive || player.wardrobe.clawPaid || player.activeMachine) return state;
  const { guardsLifted } = state.security;
  if (guardsLifted.includes(id)) return state;
  const { crime, pockets, wardrobe } = player;
  const cashCents = loot === 'cash' ? 100 * between(rng, worker ? WORKER_CASH_DOLLARS : GUARD_CASH_DOLLARS) : 0;
  const next: PlayerState = {
    ...player,
    cashCents: player.cashCents + cashCents,
    crime: { ...crime, stolenCashCents: crime.stolenCashCents + cashCents },
    pockets: {
      ...pockets,
      radios: pockets.radios + (loot === 'radio' ? 1 : 0),
      securityKeys: loot === 'keycard'
        ? [...pockets.securityKeys, { shift: state.shift, ...(worker ? { maintenance: true as const } : {}) }]
        : pockets.securityKeys,
    },
    wardrobe: witnessed || loot === 'bust' ? markWanted(wardrobe) : wardrobe,
  };
  return countCashEarned({
    ...state,
    security: { ...state.security, guardsLifted: [...guardsLifted, id] },
    players: { ...state.players, [playerId]: next },
  }, cashCents);
}
