import {
  CUSTOMER_NPC_COUNT, GUARD_BAR_BUST_GAP_PERCENT, GUARD_BAR_ZONE_PERCENT,
  WORKER_BAR_ZONE_PERCENT, MACHINE_SCORE_PROFILES,
  POCKET_MAX_SUCCESS_SPAN_PERCENT,
  SHAKEDOWN_ALARM_CUT_RATE, SHAKEDOWN_FAIL_CUT_RATE, SHAKEDOWN_PASS_FEE_RATE, UPGRADES,
} from './config';
import { carriesContraband, isContrabandTool } from './contraband';
import { returnAllTools } from './equipment';
import { isHeistCatch, sealVault } from './heist';
import { applyRecordScore, maxRunToMatch } from './records';
import { countCashEarned } from './runTotals';
import { isAlarmActive } from './staffWing';
import { markWanted } from './wardrobe';
import type { Action, CustomerPurse, GameState, GuardLoot, NpcPocket, PlayerState, PocketArea, Rng } from './types';

export type { PocketArea } from './types';

export function createCrimeState(): PlayerState['crime'] {
  return {
    stolenCashCents: 0,
    stolenTickets: 0,
    arrestsThisShift: 0,
    shakedownActive: false,
    alarmOutfit: null,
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
export interface PickpocketZone { end: number; prize: 0 | 25 | 50 }

/** The marker's speed (% of track per second); a guard's bar runs at the undistracted speed. */
export function pickpocketMarkerSpeed(distracted: boolean, stickyFingersLevel: number): number {
  return (distracted ? 90 : 140) * (UPGRADES.sticky_fingers.markerSpeedScaleByLevel[stickyFingersLevel] ?? 1);
}

/**
 * Track layout and marker speed for one grab attempt on a customer. `zoneScale` widens the prize
 * zones, all in the same proportion, up to POCKET_MAX_SUCCESS_SPAN_PERCENT together.
 */
export function pickpocketZones(
  distracted: boolean,
  stickyFingersLevel: number,
  zoneScale = 1,
): { zones: PickpocketZone[]; markerSpeed: number } {
  const scale = (UPGRADES.sticky_fingers.zoneScaleByLevel[stickyFingersLevel] ?? 1) * zoneScale;
  const span = ((distracted ? 32 : 12) + 2 * 16) * scale;
  const fit = span > POCKET_MAX_SUCCESS_SPAN_PERCENT ? POCKET_MAX_SUCCESS_SPAN_PERCENT / span : 1;
  const center = (distracted ? 32 : 12) * scale * fit;
  const band = 16 * scale * fit;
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
    markerSpeed: pickpocketMarkerSpeed(distracted, stickyFingersLevel),
  };
}

/** `end` is the zone's right edge in % of the track. */
export interface GuardBarZone { end: number; loot: GuardLoot }

/**
 * V4 E3: a guard's one bar, `bust | radio | bust | keycard | bust | cash | bust`.
 * Sticky Fingers and `zoneScale` widen the loot, the gaps stay, and the edge busts split the rest.
 */
export function guardBarZones(stickyLevel: number, zoneScale = 1): GuardBarZone[] {
  const scale = (UPGRADES.sticky_fingers.zoneScaleByLevel[stickyLevel] ?? 1) * zoneScale;
  const radio = GUARD_BAR_ZONE_PERCENT.radio * scale;
  const keycard = GUARD_BAR_ZONE_PERCENT.keycard * scale;
  const cash = GUARD_BAR_ZONE_PERCENT.cash * scale;
  const gap = GUARD_BAR_BUST_GAP_PERCENT;
  const edge = (100 - radio - keycard - cash - 2 * gap) / 2;
  const widths: [GuardLoot, number][] = [
    ['bust', edge], ['radio', radio], ['bust', gap], ['keycard', keycard], ['bust', gap], ['cash', cash], ['bust', edge],
  ];
  return zonesOf(widths);
}

function zonesOf(widths: [GuardLoot, number][]): GuardBarZone[] {
  let end = 0;
  return widths.map(([loot, width]) => ({ end: end += width, loot }));
}

/** A maintenance worker's bar, `bust | keycard | bust | cash | bust`, made like a guard's. */
export function workerBarZones(stickyLevel: number, zoneScale = 1): GuardBarZone[] {
  const scale = (UPGRADES.sticky_fingers.zoneScaleByLevel[stickyLevel] ?? 1) * zoneScale;
  const keycard = WORKER_BAR_ZONE_PERCENT.keycard * scale;
  const cash = WORKER_BAR_ZONE_PERCENT.cash * scale;
  const gap = GUARD_BAR_BUST_GAP_PERCENT;
  const edge = (100 - keycard - cash - gap) / 2;
  return zonesOf([['bust', edge], ['keycard', keycard], ['bust', gap], ['cash', cash], ['bust', edge]]);
}

/**
 * The corrupt guard's share of current cash, rounded down to a whole cent.
 * A failure under the trespass alarm costs all of it; a pass, the usual fee.
 */
export function shakedownCutCents(cashCents: number, passed: boolean, alarm: boolean): number {
  const failRate = alarm ? SHAKEDOWN_ALARM_CUT_RATE : SHAKEDOWN_FAIL_CUT_RATE;
  return Math.floor(cashCents * (passed ? SHAKEDOWN_PASS_FEE_RATE : failRate));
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

/** `alarm`: the trespass alarm was on (`isAlarmActive`). Any resolve ends it. */
export function resolveShakedown(player: PlayerState, passed: boolean, alarm: boolean): PlayerState {
  const { wardrobe } = player;
  return {
    ...player,
    cashCents: player.cashCents - shakedownCutCents(player.cashCents, passed, alarm),
    crime: { ...player.crime, shakedownActive: false, alarmOutfit: null },
    wardrobe: {
      ...wardrobe,
      wantedOutfitsThisShift: wardrobe.wantedOutfitsThisShift.filter(id => id !== wardrobe.equipped),
    },
  };
}

/**
 * Whether a catch now brings the guard who follows next shift: for contraband carried, but in the
 * heist (`isHeistCatch`) not for keycards, so that it can be tried again.
 */
export function catchBringsPenalty(state: GameState, player: PlayerState, inVault = false): boolean {
  return isHeistCatch(state, inVault) ? isContrabandTool(player.staff.heldTool) : carriesContraband(player);
}

type CrimeAction = Extract<Action, {
  type: 'PICKPOCKET_RESOLVE' | 'SECURITY_SHAKEDOWN_BEGIN' | 'SECURITY_SHAKEDOWN_RESOLVE';
}>;

export function applyCrime(state: GameState, action: CrimeAction): GameState {
  const player = state.players[action.playerId];
  if (state.phase !== 'shift' || !player) return state;
  const { crime, wardrobe } = player;
  let { tickets, cabinetRecords, purses, security, runTotals, heist } = state;
  let liftedCents = 0;
  let next: PlayerState;
  if (action.type === 'SECURITY_SHAKEDOWN_RESOLVE') {
    if (!crime.shakedownActive) return state;
    const { slotIndex, baseTickets } = action;
    const maxRun = MACHINE_SCORE_PROFILES[state.machineSlotAssignment[slotIndex]]?.maxRun;
    const passed = isShakedownPass(cabinetRecords, slotIndex, baseTickets, action.forfeited, maxRun);
    if (passed) cabinetRecords = applyRecordScore(cabinetRecords, slotIndex, baseTickets);
    next = resolveShakedown(player, passed, isAlarmActive(player));
  } else if (crime.shakedownActive) {
    return state;
  } else if (action.type === 'SECURITY_SHAKEDOWN_BEGIN') {
    if (!wardrobe.wantedOutfitsThisShift.includes(wardrobe.equipped)) return state;
    // Loot already spent is gone: only what is still in hand can be taken.
    const takenCents = Math.min(player.cashCents, crime.stolenCashCents);
    const takenTickets = Math.min(tickets, crime.stolenTickets);
    const { evidence } = security;
    security = {
      ...security,
      evidence: {
        cashCents: evidence.cashCents + takenCents,
        tickets: evidence.tickets + takenTickets,
        wallets: [...evidence.wallets, ...player.pockets.wallets],
      },
    };
    tickets -= takenTickets;
    if (isHeistCatch(state, action.inVault)) heist = sealVault(heist);
    runTotals = { ...runTotals, timesCaught: runTotals.timesCaught + 1 };
    next = {
      ...player,
      cashCents: player.cashCents - takenCents,
      // Contraband tools go back to their spots with the rest.
      staff: returnAllTools(player.staff),
      // Carried wallets go to the evidence locker; keycards and counterfeits are taken for
      // good. Plushies were won fairly, and radios are no contraband.
      pockets: { ...player.pockets, wallets: [], securityKeys: [], counterfeits: 0 },
      penalty: catchBringsPenalty(state, player, action.inVault) ? { ...player.penalty, pendingNextShift: true } : player.penalty,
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
    liftedCents = cashLoot;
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
  return countCashEarned({
    ...state, tickets, cabinetRecords, purses, security, runTotals, heist,
    players: { ...state.players, [action.playerId]: next },
  }, liftedCents);
}
