import { SHAKEDOWN_FAIL_CUT_RATE, SHAKEDOWN_PASS_FEE_RATE, UPGRADES } from './config';
import { returnAllTools } from './equipment';
import { failCarryingJobs } from './jobs';
import { applyRecordScore } from './records';
import { markWanted } from './wardrobe';
import type { Action, GameState, NpcPocket, PlayerState, Rng } from './types';

export function createCrimeState(): PlayerState['crime'] {
  return {
    stolenCashCents: 0,
    stolenTickets: 0,
    pickpocketedNpcIds: [],
    arrestsThisShift: 0,
    shakedownActive: false,
  };
}

export const POCKET_BOUNDS = { cash: [200, 800], tickets: [80, 300] } as const;

export type PocketArea = 'arcade' | 'casino' | 'restroom' | 'bar';

/** Arcade floor customers carry tickets, casino customers cash; elsewhere it is a coin flip. */
export function rollNpcPocket(rng: Rng, area: PocketArea): NpcPocket {
  const kind = area === 'arcade' ? 'tickets'
    : area === 'casino' ? 'cash'
    : rng() < 0.5 ? 'cash' : 'tickets';
  const [min, max] = POCKET_BOUNDS[kind];
  return { kind, amount: min + Math.floor(rng() * (max - min + 1)) };
}

export const PICKPOCKET_CENTER_PERCENT = 50;
export const PICKPOCKET_BAND_PERCENT = 25;

/** `end` is the zone's right edge in % of the track. */
export interface PickpocketZone { end: number; prize: 0 | 25 | 50 }

/** Track layout and marker speed (% of track per second) for one grab attempt. */
export function pickpocketZones(
  distracted: boolean,
  stickyFingersLevel: number,
): { zones: PickpocketZone[]; markerSpeed: number } {
  const { zoneScaleByLevel, markerSpeedScaleByLevel } = UPGRADES.sticky_fingers;
  const scale = zoneScaleByLevel[stickyFingersLevel] ?? 1;
  const center = (distracted ? 32 : 12) * scale;
  const band = 16 * scale;
  const left = 50 - center / 2;
  const right = 50 + center / 2;
  return {
    zones: [
      { end: left - band, prize: 0 },
      { end: left, prize: PICKPOCKET_BAND_PERCENT },
      { end: right, prize: PICKPOCKET_CENTER_PERCENT },
      { end: right + band, prize: PICKPOCKET_BAND_PERCENT },
      { end: 100, prize: 0 },
    ],
    markerSpeed: (distracted ? 90 : 140) * (markerSpeedScaleByLevel[stickyFingersLevel] ?? 1),
  };
}

/** The corrupt guard's share of current cash, rounded down to a whole cent. */
export function shakedownCutCents(cashCents: number, passed: boolean): number {
  return Math.floor(cashCents * (passed ? SHAKEDOWN_PASS_FEE_RATE : SHAKEDOWN_FAIL_CUT_RATE));
}

/**
 * A shakedown passes only on an unforfeited, finite score that strictly beats
 * the slot's record. An invalid slot has no record, so it never passes.
 */
export function isShakedownPass(
  records: readonly number[],
  slotIndex: number,
  baseTickets: number,
  forfeited: boolean | undefined,
): boolean {
  const record = records[slotIndex];
  return !forfeited && Number.isFinite(baseTickets) && record !== undefined
    && Math.floor(baseTickets) > record;
}

export function resolveShakedown(player: PlayerState, passed: boolean): PlayerState {
  const { wardrobe } = player;
  return {
    ...player,
    cashCents: player.cashCents - shakedownCutCents(player.cashCents, passed),
    crime: { ...player.crime, shakedownActive: false },
    wardrobe: {
      ...wardrobe,
      wantedOutfitsThisShift: wardrobe.wantedOutfitsThisShift.filter(id => id !== wardrobe.equipped),
    },
  };
}

type CrimeAction = Extract<Action, {
  type: 'PICKPOCKET_RESOLVE' | 'SECURITY_SHAKEDOWN_BEGIN' | 'SECURITY_SHAKEDOWN_RESOLVE';
}>;

export function applyCrime(state: GameState, action: CrimeAction): GameState {
  const player = state.players[action.playerId];
  if (state.phase !== 'shift' || !player) return state;
  const { crime, wardrobe } = player;
  let { tickets, cabinetRecords, jobs } = state;
  let next: PlayerState;
  if (action.type === 'SECURITY_SHAKEDOWN_RESOLVE') {
    if (!crime.shakedownActive) return state;
    const { slotIndex, baseTickets } = action;
    const passed = isShakedownPass(cabinetRecords, slotIndex, baseTickets, action.forfeited);
    if (passed) cabinetRecords = applyRecordScore(cabinetRecords, slotIndex, baseTickets);
    next = resolveShakedown(player, passed);
  } else if (crime.shakedownActive) {
    return state;
  } else if (action.type === 'SECURITY_SHAKEDOWN_BEGIN') {
    if (!wardrobe.wantedOutfitsThisShift.includes(wardrobe.equipped)) return state;
    tickets = Math.max(0, tickets - crime.stolenTickets);
    jobs = failCarryingJobs(jobs);
    next = {
      ...player,
      cashCents: Math.max(0, player.cashCents - crime.stolenCashCents),
      staff: { ...returnAllTools(player.staff), jobCashCents: 0 },
      // Carried wallets are taken; plushies were won fairly.
      pockets: { ...player.pockets, wallets: [] },
      wardrobe: { ...wardrobe, clawPaid: false },
      crime: {
        ...crime,
        stolenCashCents: 0,
        stolenTickets: 0,
        arrestsThisShift: crime.arrestsThisShift + 1,
        shakedownActive: true,
      },
    };
  } else {
    const { npcId, pocket, percent, witnessed } = action;
    if (!npcId || crime.pickpocketedNpcIds.includes(npcId) || wardrobe.clawPaid || player.activeMachine) return state;
    const { kind, amount } = pocket;
    if (kind !== 'cash' && kind !== 'tickets') return state;
    const [min, max] = POCKET_BOUNDS[kind];
    if (!Number.isInteger(amount) || amount < min || amount > max) return state;
    if (percent !== 0 && percent !== PICKPOCKET_BAND_PERCENT && percent !== PICKPOCKET_CENTER_PERCENT) return state;
    const loot = Math.floor(amount * percent / 100);
    const cashLoot = kind === 'cash' ? loot : 0;
    const ticketLoot = kind === 'tickets' ? loot : 0;
    tickets += ticketLoot;
    next = {
      ...player,
      cashCents: player.cashCents + cashLoot,
      wardrobe: witnessed || percent === 0 ? markWanted(wardrobe) : wardrobe,
      crime: {
        ...crime,
        stolenCashCents: crime.stolenCashCents + cashLoot,
        stolenTickets: crime.stolenTickets + ticketLoot,
        pickpocketedNpcIds: [...crime.pickpocketedNpcIds, npcId],
      },
    };
  }
  return { ...state, tickets, cabinetRecords, jobs, players: { ...state.players, [action.playerId]: next } };
}
