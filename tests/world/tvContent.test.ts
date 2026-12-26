import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID, MACHINES, UPGRADES } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import type { GameState, JobStatus, MachineId, ShiftJob } from '../../src/sim/types';
import { DISGUISES } from '../../src/sim/wardrobe';
import {
  ARCADE_HEADLINES,
  ARCADE_TV_SCREEN_COUNT,
  TV_CARD_SECONDS,
  buildTvCards,
  intruderAlertCard,
  knownAppearance,
  powerOutageCard,
  selectTvCard,
  tvCardKey,
  tvFeed,
  wantedPosterCard,
  type TvCard,
} from '../../src/world/tvContent';

function midShift(): GameState {
  const state = createInitialState(() => 0.5);
  state.phase = 'shift';
  state.shift = 3;
  state.timeRemainingSeconds = 301;
  state.tickets = 420;
  state.quota = 900;
  // No open jobs and nothing broken, so the two conditional cards stay out.
  state.jobs = { ...state.jobs, list: [] };
  state.cabinets = { ...state.cabinets, broken: state.cabinets.broken.map(() => false) };
  return state;
}

const wardrobeOf = (state: GameState) => state.players[LOCAL_PLAYER_ID].wardrobe;
const KINDS = ['shift', 'jackpot', 'specials', 'news', 'upgrades', 'challenge', 'records', 'lost_found'];
const ROTATION_12 = [...KINDS, ...KINDS].slice(0, 12);

describe('tvContent cards', () => {
  it('builds the shift, jackpot, specials, news, upgrades, challenge, records and lost & found cards in order', () => {
    expect(TV_CARD_SECONDS).toBe(8);
    const fresh = midShift();
    fresh.phase = 'pre_shift';
    fresh.shift = 1;
    const pre = buildTvCards(fresh, LOCAL_PLAYER_ID);
    expect(pre.map(c => c.kind)).toEqual(KINDS);
    expect(pre[0].title).toBe('SHIFT 1');
    expect(pre[0].lines).toEqual(['CLOCK IN AT THE MANAGER BOOTH']);
    expect(pre[1].title).toBe('PRIZE COUNTER: TEAM UPGRADES');
    expect(pre[2].title).toBe('TOKEN TAP SPECIALS');
    expect(pre[2].lines).toEqual([
      'Corporate Espresso $2.00',
      'Liquid Luck Beer $3.00',
      'CASINO: HIGH-LOW DICE PAYS 4:1 ON 7',
    ]);
    expect(pre[3].title).toBe('ARCADE NEWS');
    expect(pre[4].title).toBe('ON SALE AT THE PRIZE COUNTER');

    const mid = buildTvCards(midShift(), LOCAL_PLAYER_ID);
    expect(mid).toHaveLength(8);
    expect(mid.map(c => c.kind)).toEqual(KINDS);
    expect(mid[0].title).toBe('SHIFT 3');
    expect(mid[0].lines).toEqual(['6 MIN LEFT', 'TICKETS 420 / 900']);
    for (const card of mid) expect(card.accent).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('names the jackpot machine and up to two active events', () => {
    const state = midShift();
    state.jackpotMachineId = 'snake';
    state.activeEvents = ['jackpot_night', 'happy_hour', 'inflation'];
    const jackpot = buildTvCards(state, LOCAL_PLAYER_ID)[1];
    expect(jackpot.title).toBe(`JACKPOT: ${MACHINES.snake.name}`);
    expect(jackpot.lines).toEqual(['Jackpot Night', 'Happy Hour']);
  });

  it('lists up to three upgrades that are not maxed, with the next level cost', () => {
    const state = midShift();
    state.upgrades.sticky_fingers = UPGRADES.sticky_fingers.maxLevel;
    state.upgrades.ticket_printer = 2;
    const upgrades = buildTvCards(state, LOCAL_PLAYER_ID)[4];
    expect(upgrades.lines).toEqual([
      `${UPGRADES.ticket_printer.name} — ${UPGRADES.ticket_printer.costs[2]} TKT`,
      `${UPGRADES.deep_pockets.name} — ${UPGRADES.deep_pockets.costs[0]} TKT`,
      `${UPGRADES.loyalty_card.name} — ${UPGRADES.loyalty_card.costs[0]} TKT`,
    ]);
    expect(upgrades.lines.join()).not.toContain(UPGRADES.sticky_fingers.name);
  });

  it('staggers TVs and advances every 8 seconds', () => {
    const cards = buildTvCards(midShift(), LOCAL_PLAYER_ID);
    expect(selectTvCard(cards, 0, 0).kind).toBe('shift');
    expect(selectTvCard(cards, 1, 0).kind).toBe('jackpot');
    expect(selectTvCard(cards, 0, 7.99).kind).toBe('shift');
    expect(selectTvCard(cards, 0, 8).kind).toBe('jackpot');
    expect(selectTvCard(cards, 1, 8).kind).toBe('specials');
    expect(selectTvCard(cards, 5, 0).kind).toBe('challenge');
    expect(selectTvCard(cards, 6, 0).kind).toBe('records');
    expect(selectTvCard(cards, 7, 0).kind).toBe('lost_found');
    expect(selectTvCard(cards, 8, 0).kind).toBe('shift');
  });

  it('resolves a deterministic news headline per shift and cycle', () => {
    expect(ARCADE_HEADLINES.length).toBeGreaterThanOrEqual(10);
    const cards = buildTvCards(midShift(), LOCAL_PLAYER_ID);
    const newsAt = (elapsed: number) => {
      // Pick whichever TV is on the news card (index 3) during this cycle.
      const cycle = Math.floor(elapsed / TV_CARD_SECONDS);
      const card = selectTvCard(cards, (3 - (cycle % 8) + 8) % 8, elapsed);
      expect(card.kind).toBe('news');
      return card.lines[0];
    };
    const len = ARCADE_HEADLINES.length;
    expect(newsAt(0)).toBe(ARCADE_HEADLINES[(3 * 7) % len]);
    expect(newsAt(4)).toBe(newsAt(0));
    expect(newsAt(8)).toBe(ARCADE_HEADLINES[(3 * 7 + 1) % len]);
    expect(newsAt(16)).not.toBe(newsAt(8));
    // Same inputs, same headline; another shift starts elsewhere in the list.
    const again = buildTvCards(midShift(), LOCAL_PLAYER_ID);
    expect(selectTvCard(again, 3, 0).lines[0]).toBe(newsAt(0));
    const shift4 = midShift();
    shift4.shift = 4;
    expect(selectTvCard(buildTvCards(shift4, LOCAL_PLAYER_ID), 3, 0).lines[0])
      .toBe(ARCADE_HEADLINES[(4 * 7) % len]);
  });
});

describe('tvContent challenge and records cards', () => {
  it('shows the daily challenge, unawarded and awarded', () => {
    const state = midShift();
    state.dailyChallenge = { machineId: 'snake', targetScore: 90, awarded: false };
    const open = buildTvCards(state, LOCAL_PLAYER_ID)[5];
    expect(open).toEqual({
      kind: 'challenge',
      title: 'DAILY CHALLENGE',
      lines: [MACHINES.snake.name, 'SCORE 90+ FOR 200 TICKETS', 'ANY CABINET COUNTS'],
      accent: '#ffd700',
    });
    state.dailyChallenge = { machineId: 'pong_blitz', targetScore: 125, awarded: true };
    const done = buildTvCards(state, LOCAL_PLAYER_ID)[5];
    expect(done.lines).toEqual([MACHINES.pong_blitz.name, 'SCORE 125+ FOR 200 TICKETS', 'COMPLETED ★']);
    expect(tvCardKey(done)).not.toBe(tvCardKey(open));
  });

  it("lists today's top 3 records, one per distinct game, ties to the lower slot", () => {
    const state = midShift();
    const assignment: MachineId[] = Array.from({ length: 42 }, () => 'snake');
    assignment[3] = 'asteroids';
    assignment[7] = 'pong_blitz';
    assignment[9] = 'pong_blitz';
    assignment[12] = 'dino_runner';
    assignment[20] = 'asteroids';
    state.machineSlotAssignment = assignment;
    state.cabinetRecords = Array.from({ length: 42 }, () => 10);
    state.cabinetRecords[0] = 500; // snake: best
    state.cabinetRecords[5] = 480; // snake again: skipped (distinct games)
    state.cabinetRecords[9] = 300; // pong_blitz, tied with asteroids at slot 20...
    state.cabinetRecords[20] = 300; // ...lower slot 9 wins the tie
    state.cabinetRecords[3] = 120; // asteroids' other slot
    state.cabinetRecords[12] = 299; // dino_runner: 4th, cut
    const records = buildTvCards(state, LOCAL_PLAYER_ID)[6];
    expect(records).toEqual({
      kind: 'records',
      title: "TODAY'S RECORDS",
      lines: [
        `${MACHINES.snake.name} — 500`,
        `${MACHINES.pong_blitz.name} — 300`,
        `${MACHINES.asteroids.name} — 300`,
      ],
      accent: '#56f4df',
    });
  });

  it('records card on a fresh run shows three distinct games at their house records', () => {
    const state = createInitialState(() => 0.5);
    const lines = buildTvCards(state, LOCAL_PLAYER_ID)[6].lines;
    expect(lines).toHaveLength(3);
    const names = lines.map(l => l.split(' — ')[0]);
    expect(new Set(names).size).toBe(3);
    // The highest house record is shared by most games, so the three lowest slots with distinct ones win.
    const seen: string[] = [];
    const best = Math.max(...state.cabinetRecords);
    for (const [slot, id] of state.machineSlotAssignment.entries()) {
      if (state.cabinetRecords[slot] !== best) continue;
      const name = MACHINES[id].name;
      if (!seen.includes(name)) seen.push(name);
      if (seen.length === 3) break;
    }
    expect(names).toEqual(seen);
  });
});

const job = (id: string, status: JobStatus): ShiftJob => ({
  id, type: 'clean_spill', target: 0, status, progress: 0,
});
const withJobs = (state: GameState, ...statuses: JobStatus[]): GameState => {
  state.jobs = { ...state.jobs, list: statuses.map((s, i) => job(`job_${i}`, s)) };
  return state;
};
const withBroken = (state: GameState, ...slots: number[]): GameState => {
  state.cabinets = { ...state.cabinets, broken: state.cabinets.broken.map((_, i) => slots.includes(i)) };
  return state;
};
const cardOf = (state: GameState, kind: TvCard['kind']) =>
  buildTvCards(state, LOCAL_PLAYER_ID).find(c => c.kind === kind);

describe('tvContent help wanted and technical difficulties cards', () => {
  it('Help Wanted shows the open job count, only during a shift with open jobs', () => {
    const state = withJobs(midShift(), 'open', 'done', 'open', 'done');
    expect(cardOf(state, 'help_wanted')).toEqual({
      kind: 'help_wanted',
      title: 'HELP WANTED',
      lines: ['2 JOBS OPEN', 'SEE THE JOB BOARD', 'TOOLS IN THE MAINTENANCE ROOM'],
      accent: '#ff8c42',
    });
    expect(cardOf(withJobs(midShift(), 'done', 'done', 'done'), 'help_wanted')).toBeUndefined();
    for (const phase of ['pre_shift', 'report'] as const) {
      const off = withJobs(midShift(), 'open');
      off.phase = phase;
      expect(cardOf(off, 'help_wanted'), phase).toBeUndefined();
    }
  });

  it('Help Wanted reads JOB for one and JOBS for several, with the board and the tools hint on their own lines', () => {
    expect(cardOf(withJobs(midShift(), 'open'), 'help_wanted')!.lines)
      .toEqual(['1 JOB OPEN', 'SEE THE JOB BOARD', 'TOOLS IN THE MAINTENANCE ROOM']);
    expect(cardOf(withJobs(midShift(), 'open', 'open', 'open'), 'help_wanted')!.lines)
      .toEqual(['3 JOBS OPEN', 'SEE THE JOB BOARD', 'TOOLS IN THE MAINTENANCE ROOM']);
  });

  it('Technical Difficulties lists up to three broken cabinets by game, only when any is broken', () => {
    expect(cardOf(midShift(), 'tech_difficulties')).toBeUndefined();
    const state = withBroken(midShift(), 30, 2, 17, 8);
    const name = (slot: number) => `${MACHINES[state.machineSlotAssignment[slot]].name} — OUT OF ORDER`;
    expect(cardOf(state, 'tech_difficulties')).toEqual({
      kind: 'tech_difficulties',
      title: 'TECHNICAL DIFFICULTIES',
      lines: [name(2), name(8), name(17)],
      accent: '#ff5c5c',
    });
    expect(cardOf(withBroken(midShift(), 5), 'tech_difficulties')!.lines).toHaveLength(1);
  });

  it('both cards join the end of the rotation on the TVs', () => {
    const state = withBroken(withJobs(midShift(), 'open'), 2);
    const all = [...KINDS, 'help_wanted', 'tech_difficulties'];
    expect(buildTvCards(state, LOCAL_PLAYER_ID).map(c => c.kind)).toEqual(all);
    const feed = tvFeed(state, LOCAL_PLAYER_ID, { pursued: false, escorted: false, alarm: false, elapsedSeconds: 0 });
    expect(feed.cards.map(c => c.kind)).toEqual(Array.from({ length: 12 }, (_, i) => all[i % all.length]));
  });

  it('the card key changes with the open-job count and the broken set, and only then', () => {
    const state = withBroken(withJobs(midShift(), 'open', 'open'), 2);
    state.machineSlotAssignment = state.machineSlotAssignment.map((id, i) =>
      (i === 2 ? 'snake' : i === 3 ? 'asteroids' : id));
    const keys = () => ['help_wanted', 'tech_difficulties']
      .map(kind => tvCardKey(cardOf(state, kind as TvCard['kind'])!));
    const [jobsKey, brokenKey] = keys();
    state.timeRemainingSeconds -= 60;
    state.tickets += 5;
    expect(keys()).toEqual([jobsKey, brokenKey]);
    withJobs(state, 'open', 'done');
    expect(keys()[0]).not.toBe(jobsKey);
    expect(keys()[1]).toBe(brokenKey);
    withBroken(state, 3);
    expect(keys()[1]).not.toBe(brokenKey);
  });
});

describe('tvContent lost & found card', () => {
  it('adds the LOST & FOUND card to the TV rotation', () => {
    for (const phase of ['pre_shift', 'shift'] as const) {
      const state = midShift();
      state.phase = phase;
      expect(cardOf(state, 'lost_found'), phase).toEqual({
        kind: 'lost_found',
        title: 'LOST & FOUND',
        lines: ['REWARDS FOR HONEST FOLKS', '100 TICKETS PER WALLET', 'AT THE LOST & FOUND'],
        accent: '#c9a2ff',
      });
    }
  });
});

describe('tvContent wanted poster', () => {
  it('knownAppearance prefers the equipped wanted outfit, then the last wanted one', () => {
    const state = midShift();
    const wardrobe = wardrobeOf(state);
    expect(knownAppearance(wardrobe)).toBeNull();
    wardrobe.equipped = 'trench_coat';
    wardrobe.wantedOutfitsThisShift = ['default', 'trench_coat'];
    expect(knownAppearance(wardrobe)).toBe('trench_coat');
    wardrobe.equipped = 'chef_hat';
    expect(knownAppearance(wardrobe)).toBe('trench_coat');
    wardrobe.equipped = 'default';
    expect(knownAppearance(wardrobe)).toBe('default');
  });

  it('builds the red WANTED poster', () => {
    const card = wantedPosterCard('neon_shades');
    expect(card).toEqual({
      kind: 'wanted',
      title: 'WANTED',
      lines: [DISGUISES.neon_shades.name, 'REWARD: 500 TICKETS', 'REPORT TO ARCADE SECURITY'],
      accent: '#ff2a2a',
      disguiseId: 'neon_shades',
    });
    expect(tvCardKey(card)).toBe(
      `wanted|WANTED|${DISGUISES.neon_shades.name}|REWARD: 500 TICKETS|REPORT TO ARCADE SECURITY|neon_shades`,
    );
    expect(tvCardKey(wantedPosterCard('chef_hat'))).not.toBe(tvCardKey(card));
  });

  it('tvFeed shows the poster on every TV while wanted and normal cards once it clears', () => {
    const state = midShift();
    const wardrobe = wardrobeOf(state);
    const clean = tvFeed(state, LOCAL_PLAYER_ID, { pursued: false, escorted: false, alarm: false, elapsedSeconds: 0 });
    expect(clean.portrait).toBeNull();
    expect(clean.cards).toHaveLength(12);
    expect(clean.cards.map(c => c.kind)).toEqual(ROTATION_12);

    wardrobe.equipped = 'tourist_shirt';
    wardrobe.wantedOutfitsThisShift = ['tourist_shirt'];
    const wanted = tvFeed(state, LOCAL_PLAYER_ID, { pursued: false, escorted: false, alarm: false, elapsedSeconds: 40 });
    expect(wanted.portrait).toBe('tourist_shirt');
    expect(wanted.cards).toHaveLength(12);
    for (const card of wanted.cards) expect(card).toEqual(wantedPosterCard('tourist_shirt'));

    // Pursued in a clean outfit with no wanted entries: the poster shows what you wear.
    wardrobe.equipped = 'mascot_head';
    wardrobe.wantedOutfitsThisShift = [];
    const pursued = tvFeed(state, LOCAL_PLAYER_ID, { pursued: true, escorted: false, alarm: false, elapsedSeconds: 0 }, 3);
    expect(pursued.portrait).toBe('mascot_head');
    expect(pursued.cards.map(c => c.kind)).toEqual(['wanted', 'wanted', 'wanted']);

    // Changed clean after being spotted and no longer pursued: the TVs go back to normal.
    wardrobe.wantedOutfitsThisShift = ['tourist_shirt'];
    const cleared = tvFeed(state, LOCAL_PLAYER_ID, { pursued: false, escorted: false, alarm: false, elapsedSeconds: 0 });
    expect(cleared.portrait).toBeNull();
    expect(cleared.cards.some(c => c.kind === 'wanted')).toBe(false);
    // ...but a pursuit in the clean outfit shows the last known look.
    expect(tvFeed(state, LOCAL_PLAYER_ID, { pursued: true, escorted: false, alarm: false, elapsedSeconds: 0 }).portrait).toBe('tourist_shirt');
  });

  it('tvFeed never shows the WANTED poster outside a shift (report screen)', () => {
    const state = midShift();
    const wardrobe = wardrobeOf(state);
    wardrobe.equipped = 'tourist_shirt';
    wardrobe.wantedOutfitsThisShift = ['tourist_shirt'];
    expect(tvFeed(state, LOCAL_PLAYER_ID, { pursued: false, escorted: false, alarm: false, elapsedSeconds: 0 }).portrait).toBe('tourist_shirt');
    state.phase = 'report';
    const report = tvFeed(state, LOCAL_PLAYER_ID, { pursued: true, escorted: false, alarm: false, elapsedSeconds: 0 });
    expect(report.portrait).toBeNull();
    expect(report.cards.some(c => c.kind === 'wanted')).toBe(false);
  });

  it('while escorted every one of the 12 screens shows the BEING ESCORTED poster', () => {
    expect(wantedPosterCard('chef_hat', true).lines).toEqual(
      [DISGUISES.chef_hat.name, 'BEING ESCORTED', 'REPORT TO ARCADE SECURITY']);
    expect(wantedPosterCard('chef_hat').lines[1]).toBe('REWARD: 500 TICKETS');
    expect(tvCardKey(wantedPosterCard('chef_hat', true))).not.toBe(tvCardKey(wantedPosterCard('chef_hat')));

    const state = midShift();
    const wardrobe = wardrobeOf(state);
    wardrobe.equipped = 'neon_shades';
    // Escorted in a clean outfit: the poster still shows, with the escorted subline.
    const escorted = tvFeed(state, LOCAL_PLAYER_ID, { pursued: false, escorted: true, alarm: false, elapsedSeconds: 16 });
    expect(escorted.cards).toHaveLength(12);
    expect(escorted.portrait).toBe('neon_shades');
    for (const card of escorted.cards) expect(card).toEqual(wantedPosterCard('neon_shades', true));

    // Wanted and escorted: the known look, escorted subline.
    wardrobe.wantedOutfitsThisShift = ['trench_coat'];
    wardrobe.equipped = 'trench_coat';
    const both = tvFeed(state, LOCAL_PLAYER_ID, { pursued: true, escorted: true, alarm: false, elapsedSeconds: 0 });
    for (const card of both.cards) expect(card.lines[1]).toBe('BEING ESCORTED');
    expect(both.portrait).toBe('trench_coat');
  });

  it('the TVs show INTRUDER ALERT while the alarm is active, ahead of WANTED', () => {
    expect(intruderAlertCard()).toEqual({
      kind: 'intruder', title: 'INTRUDER ALERT', lines: ['All guards respond'], accent: '#ff2a2a',
    });
    const state = midShift();
    const wardrobe = wardrobeOf(state);
    wardrobe.equipped = 'tourist_shirt';
    wardrobe.wantedOutfitsThisShift = ['tourist_shirt'];
    for (const more of [{}, { pursued: true }, { escorted: true }]) {
      const feed = tvFeed(state, LOCAL_PLAYER_ID, { pursued: false, escorted: false, alarm: true, elapsedSeconds: 40, ...more });
      expect(feed.cards).toHaveLength(12);
      for (const card of feed.cards) expect(card).toEqual(intruderAlertCard());
      expect(feed.portrait).toBeNull();
    }
    // The alarm over, still wanted: back to the poster.
    expect(tvFeed(state, LOCAL_PLAYER_ID, { pursued: false, escorted: false, alarm: false, elapsedSeconds: 40 }).portrait)
      .toBe('tourist_shirt');
    // Never on the report screen.
    state.phase = 'report';
    expect(tvFeed(state, LOCAL_PLAYER_ID, { pursued: false, escorted: false, alarm: true, elapsedSeconds: 0 })
      .cards.some(c => c.kind === 'intruder')).toBe(false);
  });

  it('the TVs show TECHNICAL DIFFICULTIES in an outage; INTRUDER ALERT wins; the wanted poster waits', () => {
    expect(powerOutageCard()).toEqual({
      kind: 'tech_difficulties', title: 'TECHNICAL DIFFICULTIES', lines: ['POWER OUTAGE', 'PLEASE STAND BY'], accent: '#ff5c5c',
    });
    const state = midShift();
    const calm = { pursued: false, escorted: false, alarm: false, elapsedSeconds: 40 };
    const cardsOf = (more: object) => tvFeed(state, LOCAL_PLAYER_ID, { ...calm, ...more });
    const allShow = (feed: ReturnType<typeof tvFeed>, card: TvCard) => {
      expect(feed.cards).toHaveLength(12);
      for (const each of feed.cards) expect(each).toEqual(card);
      expect(feed.portrait).toBeNull();
    };
    allShow(cardsOf({ outage: true }), powerOutageCard());
    allShow(cardsOf({ outage: true, alarm: true }), intruderAlertCard());

    const wardrobe = wardrobeOf(state);
    wardrobe.equipped = 'tourist_shirt';
    wardrobe.wantedOutfitsThisShift = ['tourist_shirt'];
    allShow(cardsOf({ outage: true, pursued: true }), powerOutageCard());
    expect(cardsOf({ outage: false }).portrait).toBe('tourist_shirt');

    state.phase = 'report';
    expect(cardsOf({ outage: true }).cards.map(tvCardKey)).not.toContain(tvCardKey(powerOutageCard()));
  });

  it('defaults to the 12 arcade TV screens (V3C2: the lobby east pair is gone)', () => {
    expect(ARCADE_TV_SCREEN_COUNT).toBe(12);
    const feed = tvFeed(midShift(), LOCAL_PLAYER_ID, { pursued: false, escorted: false, alarm: false, elapsedSeconds: 0 });
    expect(feed.cards).toHaveLength(12);
    expect(tvFeed(midShift(), LOCAL_PLAYER_ID, { pursued: false, escorted: false, alarm: false, elapsedSeconds: 0 }, 5).cards)
      .toHaveLength(5);
  });
});
