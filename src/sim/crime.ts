import {
  CUSTOMER_NPC_COUNT, GUARD_KEY_ZONE_PERCENT, MACHINE_SCORE_PROFILES, SHAKEDOWN_FAIL_CUT_RATE,
  SHAKEDOWN_PASS_FEE_RATE, UPGRADES,
} from './config';
import { carriesContraband } from './contraband';
import { returnAllTools } from './equipment';
import { applyRecordScore, maxRunToMatch } from './records';
import { markWanted } from './wardrobe';
import type { Action, CustomerPurse, GameState, NpcPocket, PlayerState, PocketArea, Rng } from './types';

export type { PocketArea } from './types';

export function createCrimeState(): PlayerState['crime'] {
  return {
    stolenCashCents: 0,
    stolenTickets: 0,
    arrestsThisShift: 0,
    shakedownActive: false,
  };
}

export const POCKET_BOUNDS = { cash: [200, 800], tickets: [80, 300] } as const;

export const POCKET_AREAS: readonly PocketArea[] = ['arcade', 'casino', 'restroom', 'bar'];

type PocketKind = CustomerPurse['coin'];

const rollPocket = (rng: Rng, kind: PocketKind): number => {
  const [min, max] = POCKET_BOUNDS[kind];
  return min + Math.floor(rng() * (max - min + 1));
};

/** Spec 3.5: three draws per customer, in order: cash, tickets, then the coin flip. */
export function createPurses(rng: Rng): CustomerPurse[] {
  return Array.from({ length: CUSTOMER_NPC_COUNT }, () => {
    const cash = rollPocket(rng, 'cash');
    const tickets = rollPocket(rng, 'tickets');
    const coin: PocketKind = rng() < 0.5 ? 'cash' : 'tickets';
    return { cash, tickets, cashLeft: cash, ticketsLeft: tickets, coin };
  });
}

/** `customer_${i}` carries `state.purses[i]`; anyone else has no purse. */
export function purseFor(state: GameState, npcId: string): CustomerPurse | null {
  const match = /^customer_(0|[1-9]\d*)$/.exec(npcId);
  return match ? state.purses[Number(match[1])] ?? null : null;
}

const pocketLeft = (purse: CustomerPurse, kind: PocketKind): number =>
  kind === 'cash' ? purse.cashLeft : purse.ticketsLeft;

/**
 * Arcade floor customers are lifted for tickets, casino customers for cash;
 * elsewhere the customer's coin decides. An empty pocket falls back to the
 * other; null when both are empty.
 */
export function liftPocket(purse: CustomerPurse, area: PocketArea): PocketKind | null {
  const first: PocketKind = area === 'arcade' ? 'tickets' : area === 'casino' ? 'cash' : purse.coin;
  const second: PocketKind = first === 'cash' ? 'tickets' : 'cash';
  if (pocketLeft(purse, first) > 0) return first;
  return pocketLeft(purse, second) > 0 ? second : null;
}

export function purseEmpty(purse: CustomerPurse): boolean {
  return purse.cashLeft <= 0 && purse.ticketsLeft <= 0;
}

/** What the minigame shows: the pocket a lift would take from and what is left in it. */
export function pocketToLift(purse: CustomerPurse, area: PocketArea): NpcPocket | null {
  const kind = liftPocket(purse, area);
  return kind ? { kind, amount: pocketLeft(purse, kind) } : null;
}

export const PICKPOCKET_CENTER_PERCENT = 50;
export const PICKPOCKET_BAND_PERCENT = 25;

/** `end` is the zone's right edge in % of the track. */
export interface PickpocketZone { end: number; prize: 0 | 25 | 50 | 100 }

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

/** A guard's key: one small centred zone with no partial band (spec 3.3). */
export function guardKeyZones(stickyFingersLevel: number): { zones: PickpocketZone[]; markerSpeed: number } {
  const { zoneScaleByLevel, markerSpeedScaleByLevel } = UPGRADES.sticky_fingers;
  const width = GUARD_KEY_ZONE_PERCENT * (zoneScaleByLevel[stickyFingersLevel] ?? 1);
  return {
    zones: [
      { end: 50 - width / 2, prize: 0 },
      { end: 50 + width / 2, prize: 100 },
      { end: 100, prize: 0 },
    ],
    markerSpeed: 140 * (markerSpeedScaleByLevel[stickyFingersLevel] ?? 1),
  };
}

/** The corrupt guard's share of current cash, rounded down to a whole cent. */
export function shakedownCutCents(cashCents: number, passed: boolean): number {
  return Math.floor(cashCents * (passed ? SHAKEDOWN_PASS_FEE_RATE : SHAKEDOWN_FAIL_CUT_RATE));
}

/**
 * A shakedown passes only on an unforfeited, finite score that strictly beats
 * the slot's record. A record already at `maxRun`, the most the game can pay,
 * only has to be matched. An invalid slot has no record, so it never passes.
 */
export function isShakedownPass(
  records: readonly number[],
  slotIndex: number,
  baseTickets: number,
  forfeited: boolean | undefined,
  maxRun?: number,
): boolean {
  const record = records[slotIndex];
  if (forfeited || !Number.isFinite(baseTickets) || record === undefined) return false;
  const score = Math.floor(baseTickets);
  const toMatch = maxRunToMatch(record, maxRun);
  return toMatch === null ? score > record : score >= toMatch;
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
  let { tickets, cabinetRecords, purses } = state;
  let next: PlayerState;
  if (action.type === 'SECURITY_SHAKEDOWN_RESOLVE') {
    if (!crime.shakedownActive) return state;
    const { slotIndex, baseTickets } = action;
    const maxRun = MACHINE_SCORE_PROFILES[state.machineSlotAssignment[slotIndex]]?.maxRun;
    const passed = isShakedownPass(cabinetRecords, slotIndex, baseTickets, action.forfeited, maxRun);
    if (passed) cabinetRecords = applyRecordScore(cabinetRecords, slotIndex, baseTickets);
    next = resolveShakedown(player, passed);
  } else if (crime.shakedownActive) {
    return state;
  } else if (action.type === 'SECURITY_SHAKEDOWN_BEGIN') {
    if (!wardrobe.wantedOutfitsThisShift.includes(wardrobe.equipped)) return state;
    tickets = Math.max(0, tickets - crime.stolenTickets);
    next = {
      ...player,
      cashCents: Math.max(0, player.cashCents - crime.stolenCashCents),
      // Contraband tools go back to their spots with the rest.
      staff: returnAllTools(player.staff),
      // Carried wallets and keys are taken; plushies were won fairly.
      pockets: { ...player.pockets, wallets: [], securityKeys: [] },
      penalty: carriesContraband(player) ? { ...player.penalty, pendingNextShift: true } : player.penalty,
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
    const { npcId, area, percent, witnessed } = action;
    if (wardrobe.clawPaid || player.activeMachine || !POCKET_AREAS.includes(area)) return state;
    if (percent !== 0 && percent !== PICKPOCKET_BAND_PERCENT && percent !== PICKPOCKET_CENTER_PERCENT) return state;
    const purse = purseFor(state, npcId);
    const kind = purse && liftPocket(purse, area);
    if (!purse || !kind) return state;
    const start = kind === 'cash' ? purse.cash : purse.tickets;
    const loot = Math.min(pocketLeft(purse, kind), Math.floor(start * percent / 100));
    const cashLoot = kind === 'cash' ? loot : 0;
    const ticketLoot = kind === 'tickets' ? loot : 0;
    tickets += ticketLoot;
    const index = state.purses.indexOf(purse);
    purses = state.purses.map((p, i) => i !== index ? p : {
      ...p, cashLeft: p.cashLeft - cashLoot, ticketsLeft: p.ticketsLeft - ticketLoot,
    });
    next = {
      ...player,
      cashCents: player.cashCents + cashLoot,
      wardrobe: witnessed || percent === 0 ? markWanted(wardrobe) : wardrobe,
      crime: {
        ...crime,
        stolenCashCents: crime.stolenCashCents + cashLoot,
        stolenTickets: crime.stolenTickets + ticketLoot,
      },
    };
  }
  return { ...state, tickets, cabinetRecords, purses, players: { ...state.players, [action.playerId]: next } };
}
