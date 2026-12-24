import { SHAKEDOWN_TARGET_TICKETS, UPGRADES } from './config';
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

export function stealCapPercent(level: number): number {
  const caps = UPGRADES.sticky_fingers.capPercentByLevel;
  return caps[level] ?? caps[0];
}

const bounds = { cash: [100, 400], tickets: [40, 150] } as const;

export function rollNpcPocket(rng: Rng): NpcPocket {
  const kind = rng() < 0.5 ? 'cash' : 'tickets';
  const [min, max] = bounds[kind];
  return { kind, amount: min + Math.floor(rng() * (max - min + 1)) };
}

export function resolveShakedown(player: PlayerState, passed: boolean): PlayerState {
  const { wardrobe } = player;
  return {
    ...player,
    cashCents: passed ? player.cashCents : 0,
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
  let { tickets } = state;
  let next: PlayerState;
  if (action.type === 'SECURITY_SHAKEDOWN_RESOLVE') {
    if (!crime.shakedownActive) return state;
    const passed = !action.forfeited && Number.isFinite(action.baseTickets)
      && action.baseTickets >= SHAKEDOWN_TARGET_TICKETS;
    next = resolveShakedown(player, passed);
  } else if (crime.shakedownActive) {
    return state;
  } else if (action.type === 'SECURITY_SHAKEDOWN_BEGIN') {
    if (!wardrobe.wantedOutfitsThisShift.includes(wardrobe.equipped)) return state;
    tickets = Math.max(0, tickets - crime.stolenTickets);
    next = {
      ...player,
      cashCents: Math.max(0, player.cashCents - crime.stolenCashCents),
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
    const [min, max] = bounds[kind];
    if (!Number.isInteger(amount) || amount < min || amount > max || !Number.isFinite(percent) || percent < 0) return state;
    const capped = Math.min(percent, stealCapPercent(state.upgrades.sticky_fingers));
    const loot = Math.floor(amount * capped / 100);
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
  return { ...state, tickets, players: { ...state.players, [action.playerId]: next } };
}
