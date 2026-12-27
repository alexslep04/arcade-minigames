import { CLAW_MACHINE_TICKET_COST, CLAW_PLUSHIE_REFUND, MAX_CARRIED_DISGUISES } from './config';
import { carriesDeed, huntOutfitWorn } from './heist';
import type { Action, DisguiseId, GameState, PlayerState, Rng } from './types';

/** Outfit colours for the player's character, shared by every disguise view. */
export interface DisguisePalette {
  shirt: number;
  pants: number;
  hat: number;
  accent: number;
}

export const DISGUISES: Record<DisguiseId, { name: string; icon: string; palette: DisguisePalette }> = {
  default: {
    name: 'Arcade Uniform', icon: '👕',
    palette: { shirt: 0xd62839, pants: 0x1d2433, hat: 0xd62839, accent: 0xffd166 },
  },
  trench_coat: {
    name: 'Suspicious Trench Coat & Fedora', icon: '🧥',
    palette: { shirt: 0x8a6a3f, pants: 0x2b2b2b, hat: 0x4a3b2a, accent: 0x1a1a1a },
  },
  neon_shades: {
    name: '80s Neon Tracksuit & Shades', icon: '🕶️',
    palette: { shirt: 0xff2bd6, pants: 0x7b2cff, hat: 0x00e5ff, accent: 0x111111 },
  },
  chef_hat: {
    name: 'Food Court Chef Apron & Toque', icon: '🧑‍🍳',
    palette: { shirt: 0xf5f5f5, pants: 0x3c3c3c, hat: 0xffffff, accent: 0xe63946 },
  },
  tourist_shirt: {
    name: 'Hawaiian Tourist Shirt & Bucket Hat', icon: '🌺',
    palette: { shirt: 0xff9f1c, pants: 0xd9c48f, hat: 0xf2e3b3, accent: 0x2ec4b6 },
  },
  fake_mustache: {
    name: 'Executive Blazer & Fake Mustache', icon: '🥸',
    palette: { shirt: 0x1f2a44, pants: 0x14161f, hat: 0x3b2414, accent: 0x3b2414 },
  },
  mascot_head: {
    name: 'Giant Token Mascot Head', icon: '🪙',
    palette: { shirt: 0xffd700, pants: 0xffd700, hat: 0xffc300, accent: 0xb8860b },
  },
};

type Wardrobe = PlayerState['wardrobe'];

/** Why a new disguise cannot be had while you carry all you can (`disguiseCarryRefusal`). */
export const DISGUISE_CARRY_REFUSAL = "You're already carrying two disguises. Store one in your locker first.";
/** Why a worn disguise cannot go in the locker. */
export const UNIFORM_FIRST_REASON = 'Change into your uniform first';

type Outfits = Pick<PlayerState, 'wardrobe' | 'locker'>;

/**
 * The disguises on the player, worn or not: owned, not the uniform and not in
 * the locker, in `unlocked` order.
 */
export function carriedDisguises({ wardrobe, locker }: Outfits): DisguiseId[] {
  return wardrobe.unlocked.filter((id) => id !== 'default' && !locker.disguises.includes(id));
}

/** Why the player cannot be given another disguise, or null when there is room for one. */
export function disguiseCarryRefusal(player: Outfits): string | null {
  return carriedDisguises(player).length >= MAX_CARRIED_DISGUISES ? DISGUISE_CARRY_REFUSAL : null;
}

/** What the player can change into: the uniform, plus the carried disguises. */
export function wearableDisguises(player: Outfits): DisguiseId[] {
  return ['default', ...carriedDisguises(player)];
}

export function createWardrobe(): Wardrobe {
  return { unlocked: ['default'], equipped: 'default', wantedOutfitsThisShift: [], clawPaid: false };
}

/** Flags `outfit` (the equipped one by default) as wanted for the rest of the shift. */
export function markWanted(wardrobe: Wardrobe, outfit: DisguiseId = wardrobe.equipped): Wardrobe {
  const { wantedOutfitsThisShift } = wardrobe;
  if (wantedOutfitsThisShift.includes(outfit)) return wardrobe;
  return { ...wardrobe, wantedOutfitsThisShift: [...wantedOutfitsThisShift, outfit] };
}

type WardrobeAction = Extract<Action, {
  type: 'CLAW_PAY_TICKETS' | 'CLAW_CANCEL' | 'CLAW_WIN_PRIZE' | 'EQUIP_DISGUISE' | 'MARK_OUTFIT_WANTED';
}>;

export function applyWardrobe(state: GameState, action: WardrobeAction, rng: Rng): GameState {
  const player = state.players[action.playerId];
  if (state.phase !== 'shift' || !player || player.crime.shakedownActive) return state;
  let { wardrobe, pockets, locker, crime } = player;
  let { tickets } = state;
  switch (action.type) {
    case 'CLAW_PAY_TICKETS':
      if (wardrobe.clawPaid || tickets < CLAW_MACHINE_TICKET_COST || player.activeMachine) return state;
      if (carriesDeed(state)) return state;
      if (disguiseCarryRefusal(player) !== null) return state;
      tickets -= CLAW_MACHINE_TICKET_COST;
      wardrobe = { ...wardrobe, clawPaid: true };
      break;
    case 'CLAW_CANCEL':
    case 'CLAW_WIN_PRIZE': {
      if (!wardrobe.clawPaid) return state;
      wardrobe = { ...wardrobe, clawPaid: false };
      if (action.type === 'CLAW_CANCEL') break;
      const ids = Object.keys(DISGUISES) as DisguiseId[];
      const remaining = ids.filter(id => !wardrobe.unlocked.includes(id));
      if (remaining.length === 0) {
        tickets += CLAW_PLUSHIE_REFUND;
        pockets = { ...pockets, plushies: pockets.plushies + 1 };
      } else {
        const prize = remaining[Math.floor(rng() * remaining.length)];
        wardrobe.unlocked = [...wardrobe.unlocked, prize];
        // Paid with room for the prize, so this cannot happen in play; never over the limit.
        if (disguiseCarryRefusal(player) !== null) locker = { ...locker, disguises: [...locker.disguises, prize] };
      }
      break;
    }
    case 'EQUIP_DISGUISE':
      if (!wearableDisguises(player).includes(action.disguiseId)) return state;
      wardrobe = { ...wardrobe, equipped: action.disguiseId };
      // No outfit is clean with the deed in hand: the alarm goes over to this one.
      if (carriesDeed(state)) ({ wardrobe, crime } = huntOutfitWorn({ ...player, wardrobe }));
      break;
    case 'MARK_OUTFIT_WANTED':
      wardrobe = markWanted(wardrobe, action.outfit);
      break;
  }
  return { ...state, tickets, players: { ...state.players, [action.playerId]: { ...player, wardrobe, pockets, locker, crime } } };
}
