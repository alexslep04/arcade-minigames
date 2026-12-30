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
    text: "It empties a game's coin box into your pocket. It's on a shelf in the security room. A guard's keycard " +
      'opens it. Seen in there, the alarm rings, keycard or not, and a guard often sits inside. Go when the ' +
      "cameras' lamps are dark. Skim unseen. Never end the shift holding it, or a guard follows you next shift.",
  },
  {
    id: 'wire_clippers', title: 'Using the Wire Clippers', priceCents: 300, heist: false,
    text: 'They hang in the maintenance room. Use them in the electrical room, behind a keycard door. One panel ' +
      'kills the lights, not the cameras; the other kills the cameras. A camera watches both, so cut while its ' +
      "lamp is dark, then leave fast. Workers soon fix it. Holding them at shift end? They're taken, and a " +
      'guard follows next shift.',
  },
  {
    id: 'cabinet_key', title: 'Cabinet Key and Override Card', priceCents: 200, heist: false,
    text: "The key hangs in the maintenance room. It opens any game's panel, so you can pull tickets out for your " +
      'quota. Do it where no person or camera sees you. Put the key back before the shift ends, or pay for it. ' +
      "The Toolkit's tricks take an Override Card: I sell one a shift.",
  },
  {
    id: 'toolkit', title: "The Toolkit's other uses", priceCents: 200, heist: false,
    text: "It's in the maintenance room. Repairs are honest work. With an Override Card it does more: boost a game, " +
      "and its next few paid plays pay extra tickets. Or wipe its record: easier to beat if you're caught. Do " +
      'both where no person or camera sees you. Put it back before the shift ends, or pay for it.',
  },
  {
    id: 'outfits', title: 'Changing outfits', priceCents: 300, heist: false,
    text: 'Guards look for your clothes, not your face. Wanted? Lose the guards, then change in any restroom: shut ' +
      "the stall door and let nobody see you. Seen changing, the new one's wanted too. The old one stays " +
      'wanted. Get new ones from me or the claw, or take one from the stockroom unseen.',
  },
  {
    id: 'pockets', title: 'Picking pockets', priceCents: 300, heist: false,
    text: 'Come up from behind. People busy with a game are easiest. Take tickets on the arcade floor and cash in ' +
      'the casino. Stop the marker near the middle. Miss, or let a person or camera see you, and your outfit is ' +
      "wanted. It's easier in the dark, but cameras still work.",
  },
  {
    id: 'keycards', title: "Keycards and the manager's safe", priceCents: 400, heist: false,
    text: "Guards carry them. Pick a guard's pocket from behind: one try each a shift, and a miss gets you caught. " +
      "A card opens every keycard door, but only this shift. The manager's safe has cash, but seen in his " +
      "office, the alarm rings. Go when the cameras' lamps are dark. Caught with a card, a guard follows you " +
      'next shift.',
  },
  {
    id: 'locker', title: 'Your locker', priceCents: 200, heist: false,
    text: "It's in the Break Room. Guards never take what's inside. Stolen cash and tickets come out clean. Cash " +
      "you carry can get cut when the shift ends; in the locker it isn't. Keep fakes and the Skimmer there too. " +
      "Tickets in there don't count for quota, so carry enough: miss it and you lose the locker as well.",
  },
  {
    id: 'counterfeits', title: 'Counterfeit tickets', priceCents: 300, heist: false,
    text: 'I sell them. They pay for upgrades at the Prize Counter, between shifts. Put them in your locker: half ' +
      "of those you carry are lost at shift end, all if you're caught. Paying up to half the price with them is " +
      'safe. Use more, and the clerk may keep them and send a guard after you. No use for quota.',
  },
  {
    id: 'heist_lobby', title: 'The heist: the way in', priceCents: 500, heist: true,
    text: "The heist opens after your third payment on this arcade. The deed is in the casino's vault, downstairs. " +
      'Its stairs need a keycard lifted this shift, and a camera watches the hallway. Camera lamps flash ' +
      "red? Somebody's watching: wait. When they're dark, go in, or cut the camera wires to be sure. Caught " +
      'there, the vault shuts till next shift.',
  },
  {
    id: 'heist_code', title: 'The heist: the code', priceCents: 500, heist: true,
    text: "Once the heist is on, the vault's code is in the manager's safe. His office needs a keycard. A camera " +
      'watches the staff hallway: go when its lamp is dark, and let nobody see you inside. Stop the dial on ' +
      "three numbers in time. Type the code into the keypad at the vault's door. It's good for one shift.",
  },
  {
    id: 'heist_getaway', title: 'The heist: the way out', priceCents: 500, heist: true,
    text: 'The safe in the vault has three dials, each faster. Go in with empty hands and an espresso in you. A ' +
      'mistake makes noise, and a guard may come. When the last dial opens, the alarm rings, every guard comes, ' +
      'and no outfit hides you. Run out through the front entrance: caught or out of time, the deed goes back.',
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
