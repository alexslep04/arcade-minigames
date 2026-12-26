import {
  DAILY_CHALLENGE_REWARD_TICKETS,
  DRINKS,
  EVENTS,
  MACHINES,
  UPGRADES,
  WALLET_RETURN_TICKETS,
} from '../sim/config';
import { openJobCount } from '../sim/jobs';
import type { DisguiseId, GameState, MachineId, PlayerId, PlayerState } from '../sim/types';
import { DISGUISES } from '../sim/wardrobe';

/**
 * Pure content for the arcade TVs: the rotating info cards and the WANTED
 * poster. No three.js and no DOM; `ArcadeTvManager` draws what this returns.
 */

export const TV_CARD_SECONDS = 8;

/**
 * Screens on the arcade's TV mounts (V3C2: 12, the lobby's east pair gone).
 * At most 10 cards rotate, so every card is always on some screen.
 */
export const ARCADE_TV_SCREEN_COUNT = 12;

export interface TvCard {
  kind:
    | 'shift' | 'jackpot' | 'specials' | 'news' | 'upgrades' | 'challenge' | 'records'
    | 'lost_found' | 'help_wanted' | 'tech_difficulties' | 'wanted' | 'intruder';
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

/**
 * The rotating cards: shift, jackpot, specials, news, upgrades, challenge,
 * records and Lost & Found, in that order, then Help Wanted (open jobs during a shift) and
 * Technical Difficulties (broken cabinets) while they apply.
 */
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

  const { machineId, targetScore, awarded } = state.dailyChallenge;
  const challenge: TvCard = {
    kind: 'challenge',
    title: 'DAILY CHALLENGE',
    lines: [
      MACHINES[machineId].name,
      `SCORE ${targetScore}+ FOR ${DAILY_CHALLENGE_REWARD_TICKETS} TICKETS`,
      awarded ? 'COMPLETED ★' : 'ANY CABINET COUNTS',
    ],
    accent: '#ffd700',
  };

  const records: TvCard = {
    kind: 'records',
    title: "TODAY'S RECORDS",
    lines: topRecords(state, 3).map(({ machineId: id, record }) => `${MACHINES[id].name} — ${record}`),
    accent: '#56f4df',
  };

  const lostFound: TvCard = {
    kind: 'lost_found',
    title: 'LOST & FOUND',
    lines: ['REWARDS FOR HONEST FOLKS', `${WALLET_RETURN_TICKETS} TICKETS PER WALLET`, 'AT THE LOST & FOUND'],
    accent: '#c9a2ff',
  };

  const cards = [shift, jackpot, specials, news, upgrades, challenge, records, lostFound];

  const openJobs = state.phase === 'shift' ? openJobCount(state) : 0;
  if (openJobs > 0) {
    cards.push({
      kind: 'help_wanted',
      title: 'HELP WANTED',
      lines: [
        `${openJobs} ${openJobs === 1 ? 'JOB' : 'JOBS'} OPEN`,
        'SEE THE JOB BOARD',
        'TOOLS IN THE MAINTENANCE ROOM',
      ],
      accent: '#ff8c42',
    });
  }

  const broken = state.machineSlotAssignment
    .filter((_, slot) => state.cabinets.broken[slot])
    .slice(0, 3);
  if (broken.length > 0) {
    cards.push({
      kind: 'tech_difficulties',
      title: 'TECHNICAL DIFFICULTIES',
      lines: broken.map(id => `${MACHINES[id].name} — OUT OF ORDER`),
      accent: '#ff5c5c',
    });
  }

  return cards;
}

/** The best `count` cabinet records, one per distinct game; ties go to the lower slot. */
export function topRecords(state: GameState, count: number): Array<{ machineId: MachineId; record: number }> {
  const slots = state.cabinetRecords
    .map((record, slot) => ({ record, slot, machineId: state.machineSlotAssignment[slot] }))
    .filter(s => s.machineId !== undefined)
    .sort((a, b) => b.record - a.record || a.slot - b.slot);
  const seen = new Set<MachineId>();
  const top: Array<{ machineId: MachineId; record: number }> = [];
  for (const s of slots) {
    if (seen.has(s.machineId)) continue;
    seen.add(s.machineId);
    top.push({ machineId: s.machineId, record: s.record });
    if (top.length === count) break;
  }
  return top;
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

/** The WANTED poster; while the player is escorted the reward line reads BEING ESCORTED. */
export function wantedPosterCard(disguiseId: DisguiseId, escorted = false): TvCard {
  return {
    kind: 'wanted',
    title: 'WANTED',
    lines: [
      DISGUISES[disguiseId].name,
      escorted ? 'BEING ESCORTED' : 'REWARD: 500 TICKETS',
      'REPORT TO ARCADE SECURITY',
    ],
    accent: '#ff2a2a',
    disguiseId,
  };
}

/** V4 E4: on every TV while the trespass alarm is active. */
export function intruderAlertCard(): TvCard {
  return { kind: 'intruder', title: 'INTRUDER ALERT', lines: ['All guards respond'], accent: '#ff2a2a' };
}

/** V4 F3: on every TV in a power outage; the TVs run on backup power. */
export function powerOutageCard(): TvCard {
  return {
    kind: 'tech_difficulties',
    title: 'TECHNICAL DIFFICULTIES',
    lines: ['POWER OUTAGE', 'PLEASE STAND BY'],
    accent: '#ff5c5c',
  };
}

/**
 * Every TV's card for this frame. The intruder alert comes first, while the
 * alarm is active, then the power outage card. While the worn outfit is wanted, guards are
 * pursuing or the player is being escorted, all TVs show the poster of the
 * known look (falling back to the worn outfit), with a BEING ESCORTED subline
 * during an escort; otherwise, and always outside the shift phase, each TV
 * rotates.
 */
export function tvFeed(
  state: GameState,
  playerId: PlayerId,
  ctx: { pursued: boolean; escorted: boolean; alarm: boolean; outage?: boolean; elapsedSeconds: number },
  tvCount = ARCADE_TV_SCREEN_COUNT,
): TvFeed {
  // The alerts are for the shift only; the report screen goes back to normal cards.
  if (state.phase === 'shift' && (ctx.alarm || ctx.outage)) {
    const alert = ctx.alarm ? intruderAlertCard() : powerOutageCard();
    return { cards: Array.from({ length: tvCount }, () => alert), portrait: null };
  }
  const wardrobe = state.phase === 'shift' ? state.players[playerId]?.wardrobe : undefined;
  if (wardrobe) {
    const outfitWanted = wardrobe.wantedOutfitsThisShift.includes(wardrobe.equipped);
    if (outfitWanted || ctx.pursued || ctx.escorted) {
      const id = knownAppearance(wardrobe) ?? wardrobe.equipped;
      const poster = wantedPosterCard(id, ctx.escorted);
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
