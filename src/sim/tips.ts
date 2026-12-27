/** V6: what Dez knows: twelve tips, sold two a shift, each kept for the run. Pure; draws no rng. */
import { isHeistOpen } from './arcadeDeed';
import type { GameState, PlayerId, PlayerState, TipId } from './types';

export type { TipId } from './types';

export interface Tip {
  id: TipId;
  title: string;
  /** In Dez's words. No keys and no amounts, which could change under it. */
  text: string;
  priceCents: number;
  heist: boolean;
}

export const TIPS: readonly Tip[] = [
  {
    id: 'skimmer', title: 'Using the Skimmer', priceCents: 200, heist: false,
    text: "It empties a game's coin box into your pocket. More players, more coins. It's on a shelf in the " +
      "security room. The door needs a guard's keycard. Skim when nobody's looking. Never end the shift holding " +
      'it, or a guard follows you next shift.',
  },
  {
    id: 'wire_clippers', title: 'Using the Wire Clippers', priceCents: 300, heist: false,
    text: 'They hang in the maintenance room. Cut panels in the electrical room, behind a keycard door. One kills ' +
      'the lights: people see less, but cameras still work. The other kills the cameras. Workers soon fix both. ' +
      'Leave fast: a guard may come to look.',
  },
  {
    id: 'cabinet_key', title: 'The Cabinet Key and the Override Card', priceCents: 200, heist: false,
    text: "The key hangs in the maintenance room. It opens any game's panel, so you can pull tickets out. They count " +
      "for quota. The Override Card is for the Toolkit's tricks. I sell one a shift; there's another in the " +
      "manager's desk. Don't get seen.",
  },
  {
    id: 'toolkit', title: "The Toolkit's other uses", priceCents: 200, heist: false,
    text: "It's in the maintenance room. Repairs are honest work. With an Override Card it does more: boost a game, " +
      "and its next few paid plays pay extra tickets. Or wipe its record: easier to beat if you're caught. " +
      "Don't get seen.",
  },
  {
    id: 'outfits', title: 'Changing outfits', priceCents: 300, heist: false,
    text: 'Guards look for your clothes, not your face. Wanted? Change in any restroom: shut the stall door and let ' +
      'nobody see you. The old outfit stays wanted. Get new ones from me, the claw or the stockroom. Seen changing? ' +
      "The new one's wanted too.",
  },
  {
    id: 'pockets', title: 'Picking pockets', priceCents: 300, heist: false,
    text: 'Come up from behind. People busy with a game are easiest. Take tickets on the arcade floor and cash in the ' +
      'casino. Stop the marker near the middle. Miss, or let anyone see you, and your outfit is wanted. ' +
      "It's easier in the dark.",
  },
  {
    id: 'keycards', title: "Keycards and the manager's safe", priceCents: 400, heist: false,
    text: "Only guards carry them. Pick a guard's pocket: one try per guard each shift, and a miss means you're caught " +
      "at once. A card opens every keycard door, but only this shift. The manager's office has a safe with cash. " +
      'Seen inside? The alarm rings.',
  },
  {
    id: 'locker', title: 'Your locker', priceCents: 200, heist: false,
    text: "It's in the Break Room. Guards never take what's inside. Stolen cash and tickets come out clean. Cash you " +
      "carry can get cut when the shift ends; in the locker it doesn't. But tickets in there don't count for quota, " +
      'so carry enough.',
  },
  {
    id: 'counterfeits', title: 'Counterfeit tickets', priceCents: 300, heist: false,
    text: 'I sell them. They pay for upgrades at the Prize Counter, between shifts. Mix them with real tickets: up to ' +
      'half the price is safe. Use more, and the clerk may keep them and send a guard after you. They never count ' +
      'for quota.',
  },
  {
    id: 'heist_lobby', title: 'The heist: the lobby', priceCents: 500, heist: true,
    text: "The deed to this place is in the casino's vault. The lobby before it needs a keycard lifted this shift. A " +
      'camera watches inside. If camera lamps flash red, stay out, or cut the camera wires first. Caught there? The ' +
      'vault shuts till next shift.',
  },
  {
    id: 'heist_code', title: 'The heist: the code', priceCents: 500, heist: true,
    text: "The vault's code is in the manager's safe. Use a keycard for his office, off the staff hallway. Stop the " +
      'dial on all three numbers before time runs out. A camera watches that hallway too. The code is good for one ' +
      'shift only.',
  },
  {
    id: 'heist_getaway', title: 'The heist: the dials and the way out', priceCents: 500, heist: true,
    text: 'The safe has three dials, each faster. A mistake makes noise, and a guard may come. Open the last with empty ' +
      'hands. Then the alarm rings, and no outfit hides you. Drink an espresso before you start, then run for the ' +
      "front entrance. Don't stop.",
  },
];

/** The most Dez tells in one shift. */
export const TIPS_PER_SHIFT = 2;

/** The ids bought this run, first bought first. */
function boughtIds(player: PlayerState | undefined): readonly TipId[] {
  return player?.tips ?? [];
}

function soldThisShift(fence: GameState['fence']): number {
  return fence.tipsSold ?? 0;
}

/** What the player has bought this run, in `TIPS` order. */
export function boughtTips(state: GameState, playerId: PlayerId): readonly Tip[] {
  const ids = boughtIds(state.players[playerId]);
  return TIPS.filter(({ id }) => ids.includes(id));
}

/** The same, first bought first. */
export function tipsBoughtOrder(state: GameState, playerId: PlayerId): readonly Tip[] {
  return boughtIds(state.players[playerId]).flatMap((id) => TIPS.filter((tip) => tip.id === id));
}

/** What Dez could still tell the player, next first: the heist's while it is on, and never to the arcade's owner. */
export function unknownTips(state: GameState, playerId: PlayerId): readonly Tip[] {
  const player = state.players[playerId];
  if (!player) return [];
  const ids = boughtIds(player);
  const left = TIPS.filter(({ id, heist }) => !ids.includes(id) && !(heist && state.deed.owner !== null));
  return isHeistOpen(state) ? [...left.filter((tip) => tip.heist), ...left.filter((tip) => !tip.heist)] : left;
}

/** The tips for sale now: the next two, less those sold this shift. */
export function tipOffers(state: GameState, playerId: PlayerId): readonly Tip[] {
  return unknownTips(state, playerId).slice(0, Math.max(0, TIPS_PER_SHIFT - soldThisShift(state.fence)));
}

/** `state` with the tip told to `player`, who has paid for it. */
export function giveTip(state: GameState, player: PlayerState, tipId: TipId): GameState {
  return {
    ...state,
    fence: { ...state.fence, tipsSold: soldThisShift(state.fence) + 1 },
    players: { ...state.players, [player.id]: { ...player, tips: [...boughtIds(player), tipId] } },
  };
}
