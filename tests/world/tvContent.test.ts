import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID, MACHINES, UPGRADES } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import { DISGUISES } from '../../src/sim/wardrobe';
import {
  ARCADE_HEADLINES,
  TV_CARD_SECONDS,
  buildTvCards,
  knownAppearance,
  selectTvCard,
  tvCardKey,
  tvFeed,
  wantedPosterCard,
} from '../../src/world/tvContent';

function midShift(): GameState {
  const state = createInitialState(() => 0.5);
  state.phase = 'shift';
  state.shift = 3;
  state.timeRemainingSeconds = 301;
  state.tickets = 420;
  state.quota = 900;
  return state;
}

const wardrobeOf = (state: GameState) => state.players[LOCAL_PLAYER_ID].wardrobe;

describe('tvContent cards', () => {
  it('builds the shift, jackpot, specials, news and upgrades cards in order', () => {
    expect(TV_CARD_SECONDS).toBe(8);
    const pre = buildTvCards(createInitialState(() => 0.5), LOCAL_PLAYER_ID);
    expect(pre.map(c => c.kind)).toEqual(['shift', 'jackpot', 'specials', 'news', 'upgrades']);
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
    expect(mid.map(c => c.kind)).toEqual(['shift', 'jackpot', 'specials', 'news', 'upgrades']);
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
    expect(selectTvCard(cards, 5, 0).kind).toBe('shift');
  });

  it('resolves a deterministic news headline per shift and cycle', () => {
    expect(ARCADE_HEADLINES.length).toBeGreaterThanOrEqual(10);
    const cards = buildTvCards(midShift(), LOCAL_PLAYER_ID);
    const newsAt = (elapsed: number) => {
      // Pick whichever TV is on the news card (index 3) during this cycle.
      const cycle = Math.floor(elapsed / TV_CARD_SECONDS);
      const card = selectTvCard(cards, (3 - (cycle % 5) + 5) % 5, elapsed);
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
    const clean = tvFeed(state, LOCAL_PLAYER_ID, { pursued: false, elapsedSeconds: 0 });
    expect(clean.portrait).toBeNull();
    expect(clean.cards).toHaveLength(8);
    expect(clean.cards.map(c => c.kind)).toEqual(
      ['shift', 'jackpot', 'specials', 'news', 'upgrades', 'shift', 'jackpot', 'specials']);

    wardrobe.equipped = 'tourist_shirt';
    wardrobe.wantedOutfitsThisShift = ['tourist_shirt'];
    const wanted = tvFeed(state, LOCAL_PLAYER_ID, { pursued: false, elapsedSeconds: 40 });
    expect(wanted.portrait).toBe('tourist_shirt');
    expect(wanted.cards).toHaveLength(8);
    for (const card of wanted.cards) expect(card).toEqual(wantedPosterCard('tourist_shirt'));

    // Pursued in a clean outfit with no wanted entries: the poster shows what you wear.
    wardrobe.equipped = 'mascot_head';
    wardrobe.wantedOutfitsThisShift = [];
    const pursued = tvFeed(state, LOCAL_PLAYER_ID, { pursued: true, elapsedSeconds: 0 }, 3);
    expect(pursued.portrait).toBe('mascot_head');
    expect(pursued.cards.map(c => c.kind)).toEqual(['wanted', 'wanted', 'wanted']);

    // Changed clean after being spotted and no longer pursued: the TVs go back to normal.
    wardrobe.wantedOutfitsThisShift = ['tourist_shirt'];
    const cleared = tvFeed(state, LOCAL_PLAYER_ID, { pursued: false, elapsedSeconds: 0 });
    expect(cleared.portrait).toBeNull();
    expect(cleared.cards.some(c => c.kind === 'wanted')).toBe(false);
    // ...but a pursuit in the clean outfit shows the last known look.
    expect(tvFeed(state, LOCAL_PLAYER_ID, { pursued: true, elapsedSeconds: 0 }).portrait).toBe('tourist_shirt');
  });

  it('tvFeed never shows the WANTED poster outside a shift (report screen)', () => {
    const state = midShift();
    const wardrobe = wardrobeOf(state);
    wardrobe.equipped = 'tourist_shirt';
    wardrobe.wantedOutfitsThisShift = ['tourist_shirt'];
    expect(tvFeed(state, LOCAL_PLAYER_ID, { pursued: false, elapsedSeconds: 0 }).portrait).toBe('tourist_shirt');
    state.phase = 'report';
    const report = tvFeed(state, LOCAL_PLAYER_ID, { pursued: true, elapsedSeconds: 0 });
    expect(report.portrait).toBeNull();
    expect(report.cards.some(c => c.kind === 'wanted')).toBe(false);
  });
});
