import { DRINKS, EVENTS, MACHINES, UPGRADES } from '../sim/config';
import type { DisguiseId, GameState, PlayerId, PlayerState } from '../sim/types';
import { DISGUISES } from '../sim/wardrobe';

/**
 * Pure content for the arcade TVs: the rotating info cards and the WANTED
 * poster. No three.js and no DOM; `ArcadeTvManager` draws what this returns.
 */

export const TV_CARD_SECONDS = 8;

export interface TvCard {
  kind: 'shift' | 'jackpot' | 'specials' | 'news' | 'upgrades' | 'wanted';
  title: string;
  lines: string[];
  accent: string;
  disguiseId?: DisguiseId;
}

export interface TvFeed {
  cards: TvCard[];
  portrait: DisguiseId | null;
}

export const ARCADE_HEADLINES: readonly string[] = [
  'LOCAL MAN STILL BELIEVES CLAW MACHINE IS FAIR',
  'MANAGER DECLARES PIZZA PARTY; PIZZA NOT INCLUDED',
  'SKEE-BALL LANE 3 ACHIEVES SENTIENCE, DEMANDS UNION',
  'TICKET EXCHANGE RATE NOW PEGGED TO VIBES',
  'HR REMINDS STAFF THAT SMILING IS A KPI',
  'PRIZE COUNTER RUBBER DUCKS UP 400% THIS QUARTER',
  'SECURITY GUARD SWEARS HE NEVER FORGETS A HAT',
  'SNAKE HIGH SCORE HOLDER REFUSES TO LEAVE SINCE 1998',
  'CORPORATE ANNOUNCES SYNERGY; NOBODY KNOWS WHAT IT MEANS',
  'TOKEN TAP ESPRESSO RECLASSIFIED AS INDUSTRIAL SOLVENT',
  'MASCOT COSTUME REPORTED MISSING; ALSO, SOMEONE IS WEARING IT',
  'BREAK ROOM MICROWAVE PROMOTED TO SHIFT LEAD',
];

const formatDollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

/** The rotating cards: shift, jackpot, specials, news and upgrades, in that order. */
export function buildTvCards(state: GameState, _playerId: PlayerId): TvCard[] {
  const shift: TvCard = state.phase === 'shift'
    ? {
      kind: 'shift',
      title: `SHIFT ${state.shift}`,
      lines: [
        `${Math.ceil(state.timeRemainingSeconds / 60)} MIN LEFT`,
        `TICKETS ${state.tickets} / ${state.quota}`,
      ],
      accent: '#00e5ff',
    }
    : { kind: 'shift', title: `SHIFT ${state.shift}`, lines: ['CLOCK IN AT THE MANAGER BOOTH'], accent: '#00e5ff' };

  const events = state.activeEvents.slice(0, 2).map(id => EVENTS[id].name);
  const jackpot: TvCard = {
    kind: 'jackpot',
    title: state.jackpotMachineId
      ? `JACKPOT: ${MACHINES[state.jackpotMachineId].name}`
      : 'PRIZE COUNTER: TEAM UPGRADES',
    lines: events.length > 0 ? events : ['NO SPECIAL EVENTS TODAY'],
    accent: '#ffd166',
  };

  const specials: TvCard = {
    kind: 'specials',
    title: 'TOKEN TAP SPECIALS',
    lines: [
      `${DRINKS.espresso.name} ${formatDollars(DRINKS.espresso.costCents)}`,
      `${DRINKS.liquid_luck.name} ${formatDollars(DRINKS.liquid_luck.costCents)}`,
      'CASINO: HIGH-LOW DICE PAYS 4:1 ON 7',
    ],
    accent: '#ffa630',
  };

  const news: TvCard = {
    kind: 'news',
    title: 'ARCADE NEWS',
    lines: [headline(state.shift, 0)],
    accent: '#ff2a9d',
  };

  const upgrades: TvCard = {
    kind: 'upgrades',
    title: 'ON SALE AT THE PRIZE COUNTER',
    lines: Object.values(UPGRADES)
      .filter(u => state.upgrades[u.id] < u.maxLevel)
      .slice(0, 3)
      .map(u => `${u.name} — ${u.costs[state.upgrades[u.id]]} TKT`),
    accent: '#7bff6b',
  };

  return [shift, jackpot, specials, news, upgrades];
}

function headline(shift: number, cycle: number): string {
  return ARCADE_HEADLINES[(shift * 7 + cycle) % ARCADE_HEADLINES.length];
}

/**
 * The card TV `tvIndex` shows at `elapsedSeconds`: TVs are staggered by one
 * card and advance every TV_CARD_SECONDS. News cards resolve their headline
 * for this cycle, offset from the shift's base headline.
 */
export function selectTvCard(cards: TvCard[], tvIndex: number, elapsedSeconds: number): TvCard {
  const cycle = Math.floor(elapsedSeconds / TV_CARD_SECONDS);
  const card = cards[(cycle + tvIndex) % cards.length];
  if (card.kind !== 'news') return card;
  const base = ARCADE_HEADLINES.indexOf(card.lines[0]);
  if (base < 0) return card;
  return { ...card, lines: [ARCADE_HEADLINES[(base + cycle) % ARCADE_HEADLINES.length]] };
}

/** What security knows you look like: the worn outfit if wanted, else the last one spotted. */
export function knownAppearance(wardrobe: PlayerState['wardrobe']): DisguiseId | null {
  const { equipped, wantedOutfitsThisShift } = wardrobe;
  if (wantedOutfitsThisShift.includes(equipped)) return equipped;
  return wantedOutfitsThisShift[wantedOutfitsThisShift.length - 1] ?? null;
}

export function wantedPosterCard(disguiseId: DisguiseId): TvCard {
  return {
    kind: 'wanted',
    title: 'WANTED',
    lines: [DISGUISES[disguiseId].name, 'REWARD: 500 TICKETS', 'REPORT TO ARCADE SECURITY'],
    accent: '#ff2a2a',
    disguiseId,
  };
}

/**
 * Every TV's card for this frame. While the worn outfit is wanted or guards
 * are pursuing, all TVs show the poster of the known look (a pursuit with no
 * wanted entry falls back to the worn outfit); otherwise, and always outside
 * the shift phase, each TV rotates.
 */
export function tvFeed(
  state: GameState,
  playerId: PlayerId,
  ctx: { pursued: boolean; elapsedSeconds: number },
  tvCount = 8,
): TvFeed {
  // The poster is a shift-only alert; the report screen goes back to normal cards.
  const wardrobe = state.phase === 'shift' ? state.players[playerId]?.wardrobe : undefined;
  if (wardrobe) {
    const outfitWanted = wardrobe.wantedOutfitsThisShift.includes(wardrobe.equipped);
    if (outfitWanted || ctx.pursued) {
      const id = knownAppearance(wardrobe) ?? wardrobe.equipped;
      const poster = wantedPosterCard(id);
      return { cards: Array.from({ length: tvCount }, () => poster), portrait: id };
    }
  }
  const cards = buildTvCards(state, playerId);
  return {
    cards: Array.from({ length: tvCount }, (_, i) => selectTvCard(cards, i, ctx.elapsedSeconds)),
    portrait: null,
  };
}

export function tvCardKey(card: TvCard): string {
  return `${card.kind}|${card.title}|${card.lines.join('|')}|${card.disguiseId ?? ''}`;
}
