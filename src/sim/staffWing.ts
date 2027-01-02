/**
 * V4 E2/E4/E5: the locked rooms and who may enter them, the trespass alarm, and
 * what the staff wing and the evidence locker pay. Pure; plugs into `dispatch`
 * like crime.ts, which it must not import: a shakedown asks it about the alarm.
 */
import { SAFE_PAYOUT_DOLLARS, STOCKROOM_TICKETS } from './config';
import { hasValidKey } from './contraband';
import { isHeistOpen } from './arcadeDeed';
import { rollVaultCode, vaultKeypadRefusal } from './heist';
import { countCashEarned } from './runTotals';
import { between, draw } from './scavenge';
import { disguiseCarryRefusal, DISGUISES, markWanted } from './wardrobe';
import type { Action, DisguiseId, GameState, JobType, PlayerId, PlayerState, Rng } from './types';

export type LockedRoomId = 'security_room' | 'manager_office' | 'electrical_room' | 'vault_lobby' | 'vault';

/** The locked rooms whose door takes a keycard. The vault's takes its code. */
export const LOCKED_ROOMS: readonly LockedRoomId[] = ['security_room', 'manager_office', 'electrical_room', 'vault_lobby'];

/** The locked room an open job of each type lets you into without a keycard. */
export const JOB_PASSES: Partial<Record<JobType, LockedRoomId>> = { restore_power: 'electrical_room' };

export function hasJobPass(state: GameState, playerId: PlayerId, room: LockedRoomId): boolean {
  return state.players[playerId] !== undefined
    && state.jobs.list.some((job) => job.status === 'open' && JOB_PASSES[job.type] === room);
}

/** With a job pass or a keycard valid this shift, a worker's for the electrical room and a guard's for the rest; the vault instead goes by its code. */
export function canEnterLockedRoom(state: GameState, playerId: PlayerId, room: LockedRoomId): boolean {
  if (room === 'vault') return state.heist.code !== null && vaultKeypadRefusal(state, playerId) === null;
  return hasValidKey(state, playerId, room === 'electrical_room') || hasJobPass(state, playerId, room);
}

/** The alarm is for the outfit seen, as wanted is: changing out of it ends the hunt, unless the deed is in hand (heist.ts). */
export function isAlarmActive({ crime, wardrobe }: Pick<PlayerState, 'crime' | 'wardrobe'>): boolean {
  return crime.alarmOutfit !== null && crime.alarmOutfit === wardrobe.equipped;
}

/** A shift's untouched guards, wing and evidence locker; rolls nothing. */
export function createSecurityState(): GameState['security'] {
  return {
    guardsLifted: [],
    safeCracked: false,
    drawerTaken: false,
    stockroomTaken: false,
    evidence: { cashCents: 0, tickets: 0, wallets: [] },
  };
}

type StockroomChoice = Extract<Action, { type: 'STOCKROOM_TAKE' }>['choice'];

const STOCKROOM_RAIDED_REFUSAL = 'Prize cage already raided this shift';
const NO_NEW_OUTFITS_REFUSAL = 'No new outfits in stock';

function lockedDisguises(player: PlayerState): DisguiseId[] {
  return (Object.keys(DISGUISES) as DisguiseId[]).filter((id) => !player.wardrobe.unlocked.includes(id));
}

/** Why the stockroom gives nothing for `choice`, or null when it does. */
export function stockroomRefusal(
  state: GameState,
  playerId: PlayerId,
  choice: StockroomChoice,
): string | null {
  if (state.security.stockroomTaken) return STOCKROOM_RAIDED_REFUSAL;
  const player = state.players[playerId];
  if (!player || choice === 'tickets') return null;
  return disguiseCarryRefusal(player)
    ?? (lockedDisguises(player).length === 0 ? NO_NEW_OUTFITS_REFUSAL : null);
}

type StaffWingAction = Extract<Action, {
  type: 'SAFE_CRACK' | 'DESK_DRAWER_TAKE' | 'STOCKROOM_TAKE' | 'EVIDENCE_TAKE' | 'TRESPASS_ALARM';
}>;

/** Cash and tickets as loot: counted as stolen, so a shakedown takes them back. */
function withLoot(state: GameState, player: PlayerState, cashCents: number, tickets: number): GameState {
  const { crime } = player;
  const next: PlayerState = {
    ...player,
    cashCents: player.cashCents + cashCents,
    crime: {
      ...crime,
      stolenCashCents: crime.stolenCashCents + cashCents,
      stolenTickets: crime.stolenTickets + tickets,
    },
  };
  return withPlayer({ ...state, tickets: state.tickets + tickets }, next);
}

function withPlayer(state: GameState, player: PlayerState): GameState {
  return { ...state, players: { ...state.players, [player.id]: player } };
}

function withSecurity(state: GameState, change: Partial<GameState['security']>): GameState {
  return { ...state, security: { ...state.security, ...change } };
}

/** Returns `state` itself when the action is not possible. */
export function applyStaffWing(state: GameState, action: StaffWingAction, rng: Rng): GameState {
  const { playerId } = action;
  const current = state.players[playerId];
  if (state.phase !== 'shift' || !current || current.crime.shakedownActive) return state;

  if (action.type === 'TRESPASS_ALARM') {
    if (isAlarmActive(current)) return state;
    const { crime, wardrobe } = current;
    return withPlayer(state, {
      ...current,
      crime: { ...crime, alarmOutfit: wardrobe.equipped },
      wardrobe: markWanted(wardrobe),
    });
  }

  const { security } = state;
  const player = action.witnessed ? { ...current, wardrobe: markWanted(current.wardrobe) } : current;
  switch (action.type) {
    case 'SAFE_CRACK': {
      if (security.safeCracked) return state;
      const cents = 100 * between(rng, SAFE_PAYOUT_DOLLARS);
      const cracked = withSecurity(state, { safeCracked: true });
      // The vault's code lies with the cash, and is drawn after it.
      const opened = isHeistOpen(state) ? { ...cracked, heist: { ...state.heist, code: rollVaultCode(rng) } } : cracked;
      return countCashEarned(withLoot(opened, player, cents, 0), cents);
    }
    case 'DESK_DRAWER_TAKE': {
      if (security.drawerTaken) return state;
      const staff = { ...player.staff, overrideCards: player.staff.overrideCards + 1 };
      return withPlayer(withSecurity(state, { drawerTaken: true }), { ...player, staff });
    }
    case 'STOCKROOM_TAKE': {
      if (stockroomRefusal(state, playerId, action.choice) !== null) return state;
      const raided = withSecurity(state, { stockroomTaken: true });
      if (action.choice === 'tickets') return withLoot(raided, player, 0, STOCKROOM_TICKETS);
      const unlocked = [...player.wardrobe.unlocked, draw(lockedDisguises(player), rng)];
      return withPlayer(raided, { ...player, wardrobe: { ...player.wardrobe, unlocked } });
    }
    case 'EVIDENCE_TAKE': {
      const { cashCents, tickets, wallets } = security.evidence;
      if (cashCents <= 0 && tickets <= 0 && wallets.length === 0) return state;
      const pockets = { ...player.pockets, wallets: [...player.pockets.wallets, ...wallets] };
      const emptied = withSecurity(state, { evidence: createSecurityState().evidence });
      // Not counted as earned: this cash was when the player first got it.
      return withLoot(emptied, { ...player, pockets }, cashCents, tickets);
    }
  }
}
