import { CLAW_MACHINE_TICKET_COST, CLAW_PLUSHIE_REFUND } from './config';
import type { Action, DisguiseId, GameState, PlayerState, Rng } from './types';

export const DISGUISES: Record<DisguiseId, { name: string; icon: string }> = {
  default: { name: 'Arcade Uniform', icon: '👕' },
  trench_coat: { name: 'Suspicious Trench Coat & Fedora', icon: '🧥' },
  neon_shades: { name: '80s Neon Tracksuit & Shades', icon: '🕶️' },
  chef_hat: { name: 'Food Court Chef Apron & Toque', icon: '🧑‍🍳' },
  tourist_shirt: { name: 'Hawaiian Tourist Shirt & Bucket Hat', icon: '🌺' },
  fake_mustache: { name: 'Executive Blazer & Fake Mustache', icon: '🥸' },
  mascot_head: { name: 'Giant Token Mascot Head', icon: '🪙' },
};

type Wardrobe = PlayerState['wardrobe'];

export function createWardrobe(): Wardrobe {
  return { unlocked: ['default'], equipped: 'default', wantedOutfitsThisShift: [], clawPaid: false };
}

export function markWanted(wardrobe: Wardrobe): Wardrobe {
  const { equipped, wantedOutfitsThisShift } = wardrobe;
  if (wantedOutfitsThisShift.includes(equipped)) return wardrobe;
  return { ...wardrobe, wantedOutfitsThisShift: [...wantedOutfitsThisShift, equipped] };
}

type WardrobeAction = Extract<Action, {
  type: 'CLAW_PAY_TICKETS' | 'CLAW_CANCEL' | 'CLAW_WIN_PRIZE' | 'EQUIP_DISGUISE' | 'MARK_OUTFIT_WANTED';
}>;

export function applyWardrobe(state: GameState, action: WardrobeAction, rng: Rng): GameState {
  const player = state.players[action.playerId];
  if (state.phase !== 'shift' || !player || player.crime.shakedownActive) return state;
  let { wardrobe } = player;
  let { tickets } = state;
  switch (action.type) {
    case 'CLAW_PAY_TICKETS':
      if (wardrobe.clawPaid || tickets < CLAW_MACHINE_TICKET_COST || player.activeMachine) return state;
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
      if (remaining.length === 0) tickets += CLAW_PLUSHIE_REFUND;
      else wardrobe.unlocked = [...wardrobe.unlocked, remaining[Math.floor(rng() * remaining.length)]];
      break;
    }
    case 'EQUIP_DISGUISE':
      if (!wardrobe.unlocked.includes(action.disguiseId)) return state;
      wardrobe = { ...wardrobe, equipped: action.disguiseId };
      break;
    case 'MARK_OUTFIT_WANTED':
      wardrobe = markWanted(wardrobe);
      break;
  }
  return { ...state, tickets, players: { ...state.players, [action.playerId]: { ...player, wardrobe } } };
}
