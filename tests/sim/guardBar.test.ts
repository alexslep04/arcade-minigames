import { describe, expect, it, vi } from 'vitest';
import { PickpocketMinigame } from '../../src/minigames/pickpocket';
import {
  GUARD_BAR_BUST_GAP_PERCENT,
  GUARD_BAR_ZONE_PERCENT,
  GUARD_CASH_DOLLARS,
  LOCAL_PLAYER_ID,
  RADIO_PRICE_CENTS,
} from '../../src/sim/config';
import { carriesContraband } from '../../src/sim/contraband';
import { guardBarZones, pickpocketMarkerSpeed } from '../../src/sim/crime';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { createSecurityState } from '../../src/sim/staffWing';
import type { GameState, GuardLoot, PlayerState } from '../../src/sim/types';
import { confiscationToast, GUARD_LIFT_BUSTED_TOAST, guardLiftOutcome, SEEN_SUFFIX } from '../../src/stealthFlow';
import { buildFenceView } from '../../src/ui/fenceModel';
import { buildInventoryView, securityKeyLabel } from '../../src/ui/inventoryModel';
import { InventoryModal } from '../../src/ui/inventoryModal';
import { buildLockerView } from '../../src/ui/lockerModel';
import { contrabandReportLines } from '../../src/ui/shiftReport';
import { mockSound } from '../minigames/sfxHarness';
import { createContainer } from '../ui/mockDom';

const playerId = LOCAL_PLAYER_ID;
const LOOTS: readonly GuardLoot[] = ['bust', 'radio', 'keycard', 'cash'];
const me = (s: GameState): PlayerState => s.players[playerId];
const patch = (s: GameState, p: Partial<PlayerState>): GameState =>
  ({ ...s, players: { ...s.players, [playerId]: { ...me(s), ...p } } });
const shift = (): GameState => ({ ...createInitialState(() => 0.5), phase: 'shift' });
const lift = (s: GameState, loot: GuardLoot, guardId = 'guard_0', witnessed?: boolean, rng = () => 0.5) =>
  dispatch(s, { type: 'PICKPOCKET_GUARD', playerId, guardId, loot, witnessed }, rng);
const nextShift = (s: GameState) =>
  dispatch(dispatch({ ...s, tickets: s.quota }, { type: 'CLOCK_OUT', playerId }), { type: 'NEXT_SHIFT' }, () => 0.5);

/** Mounts a guard lift at Sticky Fingers `level` and presses Space after each step in `steps` (seconds). */
function play(steps: number[], level = 0) {
  const { doc, container } = createContainer();
  const view = new EventTarget();
  Object.assign(doc, { defaultView: view });
  const finish = vi.fn();
  const sound = mockSound();
  const game = new PickpocketMinigame(
    sound, { target: { kind: 'guard', zones: guardBarZones(level) }, stickyFingersLevel: level }, finish,
  );
  game.mount(container as unknown as HTMLElement);
  for (const step of steps) game.update(step);
  const press = () => view.dispatchEvent(Object.assign(new Event('keydown'), { code: 'Space' }));
  return { container, finish, game, press, sound };
}

describe('the guard bar', () => {
  it('guardBarZones: the value-table ends at each Sticky Fingers level', () => {
    expect(GUARD_BAR_ZONE_PERCENT).toEqual({ radio: 8, keycard: 6, cash: 8 });
    expect(GUARD_BAR_BUST_GAP_PERCENT).toBe(6);
    const table = [
      [0, [33, 41, 47, 53, 59, 67, 100], 140],
      [1, [30.25, 40.25, 46.25, 53.75, 59.75, 69.75, 100], 119],
      [2, [27.5, 39.5, 45.5, 54.5, 60.5, 72.5, 100], 98],
    ] as const;
    for (const [level, ends, speed] of table) {
      const zones = guardBarZones(level);
      expect(zones.map((z) => z.loot)).toEqual(['bust', 'radio', 'bust', 'keycard', 'bust', 'cash', 'bust']);
      expect(zones).toHaveLength(ends.length);
      ends.forEach((end, i) => expect(zones[i].end, `level ${level} zone ${i}`).toBeCloseTo(end));
      expect(pickpocketMarkerSpeed(false, level)).toBeCloseTo(speed);
    }
  });

  it("the guard bar's loot zones double in an outage", () => {
    const table = [
      [0, [22, 38, 44, 56, 62, 78, 100]],
      [1, [16.5, 36.5, 42.5, 57.5, 63.5, 83.5, 100]],
      [2, [11, 35, 41, 59, 65, 89, 100]],
    ] as const;
    for (const [level, ends] of table) {
      const zones = guardBarZones(level, 2);
      expect(zones.map((z) => z.loot)).toEqual(['bust', 'radio', 'bust', 'keycard', 'bust', 'cash', 'bust']);
      ends.forEach((end, i) => expect(zones[i].end, `level ${level} zone ${i}`).toBeCloseTo(end));
      expect(guardBarZones(level, 1)).toEqual(guardBarZones(level));
    }
  });

  it.each([0, 1, 2])('pressing in the middle of each zone takes its loot (level %i)', (level) => {
    let start = 0;
    for (const { end, loot } of guardBarZones(level)) {
      // Small steps, so the swept span stays inside the zone.
      const centre = (start + end) / 2;
      const seconds = centre / pickpocketMarkerSpeed(false, level);
      const { finish, press } = play([seconds - 0.001, 0.001], level);
      press();
      expect(finish, `${loot} at ${centre} %`).toHaveBeenCalledExactlyOnceWith(loot);
      start = end;
    }
  });

  it('the swept press takes the best zone it touches: keycard > cash > radio > bust', () => {
    const speed = pickpocketMarkerSpeed(false, 0);
    /** A press whose last frame swept `from` to `to` %. */
    const sweep = (from: number, to: number) => {
      const { finish, press } = play([from / speed, (to - from) / speed]);
      press();
      expect(finish).toHaveBeenCalledOnce();
      return finish.mock.calls[0][0];
    };
    expect(sweep(40, 46)).toBe('radio'); // radio, bust
    expect(sweep(40.5, 47.4)).toBe('keycard'); // radio, bust, keycard
    expect(sweep(52.5, 59.4)).toBe('keycard'); // keycard, bust, cash
    expect(sweep(58, 61)).toBe('cash'); // bust, cash
    expect(sweep(66, 70)).toBe('cash'); // cash, bust
    expect(sweep(42, 46)).toBe('bust');
    expect(sweep(54, 58)).toBe('bust');
    // On the way back too, and a zone left more than 50 ms ago no longer counts.
    expect(sweep(146, 149)).toBe('keycard'); // 54 back to 51 %
    expect(sweep(60, 80)).toBe('bust');
  });

  it('the overlay names the guard and his loot, and classes each zone', () => {
    const { container, finish, game, press, sound } = play([]);
    expect(container.findOne((el) => el.tagName === 'STRONG')?.textContent).toBe('Pickpocket / Security Guard');
    expect(container.findOne((el) => el.className === 'pocket-legend')?.textContent).toBe('Radio · Keycard · Cash');
    const spans = container.findOne((el) => el.className === 'pocket-track')!.children.slice(0, 7);
    expect(spans.map((el) => el.className)).toEqual(
      ['bust', 'radio', 'bust', 'keycard', 'bust', 'cash', 'bust'].map((loot) => `pocket-zone--${loot}`),
    );
    expect(spans.map((el) => parseFloat(el.style.width))).toEqual([33, 8, 6, 6, 6, 8, 33]);
    // Only the edge busts have room for a label.
    expect(spans.map((el) => el.textContent)).toEqual(['Busted', '', '', '', '', '', 'Busted']);
    game.handleEscape();
    press();
    expect(finish).toHaveBeenCalledExactlyOnceWith(null);
    expect(sound.playFumble).not.toHaveBeenCalled();
    expect(sound.playCoinInsert).not.toHaveBeenCalled();
  });

  it('loot plays the coin, a bust the fumble', () => {
    const loot = play([50 / 140]);
    loot.press();
    expect(loot.sound.playCoinInsert).toHaveBeenCalledOnce();
    expect(loot.sound.playFumble).not.toHaveBeenCalled();
    const bust = play([0.1]);
    bust.press();
    expect(bust.sound.playFumble).toHaveBeenCalledOnce();
    expect(bust.sound.playCoinInsert).not.toHaveBeenCalled();
  });
});

describe('PICKPOCKET_GUARD', () => {
  it('once per guard per shift, whichever zone', () => {
    for (const first of LOOTS) {
      const start = shift();
      const once = lift(start, first);
      expect(once, first).not.toBe(start);
      expect(once.security.guardsLifted).toEqual(['guard_0']);
      for (const second of LOOTS) expect(lift(once, second), `${first} then ${second}`).toBe(once);
      // Another guard is still there to lift.
      expect(lift(once, 'radio', 'guard_1').security.guardsLifted).toEqual(['guard_0', 'guard_1']);
    }
  });

  it('a bust gives nothing and marks wanted; a witnessed success marks wanted; an unseen success does not', () => {
    const start = shift();
    const bust = lift(start, 'bust');
    expect(me(bust)).toEqual({
      ...me(start), wardrobe: { ...me(start).wardrobe, wantedOutfitsThisShift: ['default'] },
    });
    for (const loot of ['radio', 'keycard', 'cash'] as const) {
      const seen = lift(start, loot, 'guard_0', true);
      expect(me(seen).wardrobe.wantedOutfitsThisShift, loot).toEqual(['default']);
      const unseen = lift(start, loot);
      expect(me(unseen).wardrobe.wantedOutfitsThisShift, loot).toEqual([]);
      // Seen or not, the loot is the same.
      expect(me(seen).pockets).toEqual(me(unseen).pockets);
      expect(me(seen).cashCents).toBe(me(unseen).cashCents);
    }
    expect(me(lift(start, 'radio')).pockets).toEqual({ ...me(start).pockets, radios: 1 });
    expect(me(lift(start, 'keycard')).pockets).toEqual({ ...me(start).pockets, securityKeys: [{ shift: 1 }] });
  });

  it('cash draws once and lands as stolen cash; radio and keycard draw nothing', () => {
    expect(GUARD_CASH_DOLLARS).toEqual([3, 12]);
    const start = patch(shift(), { cashCents: 1000, crime: { ...me(shift()).crime, stolenCashCents: 50 } });
    for (const [roll, cents] of [[0, 300], [0.5, 800], [0.9999, 1200]] as const) {
      const rng = vi.fn(() => roll);
      const next = lift(start, 'cash', 'guard_0', false, rng);
      expect(rng).toHaveBeenCalledTimes(1);
      expect(me(next).cashCents).toBe(1000 + cents);
      expect(me(next).crime.stolenCashCents).toBe(50 + cents);
      expect(me(next).pockets).toEqual(me(start).pockets);
    }
    for (const loot of ['bust', 'radio', 'keycard'] as const) {
      const rng = vi.fn(() => 0.5);
      const next = lift(start, loot, 'guard_0', false, rng);
      expect(rng, loot).not.toHaveBeenCalled();
      expect(me(next).cashCents).toBe(1000);
      expect(me(next).crime.stolenCashCents).toBe(50);
    }
    // A refused lift draws nothing either.
    const rng = vi.fn(() => 0.5);
    lift(lift(start, 'bust'), 'cash', 'guard_0', false, rng);
    expect(rng).not.toHaveBeenCalled();
  });

  it('a shakedown takes the keycard and guard-lift cash, keeps radios, and sets the penalty for the keycard', () => {
    const caught = (s: GameState) =>
      dispatch(dispatch(s, { type: 'MARK_OUTFIT_WANTED', playerId }), { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId });
    const start = patch(shift(), { cashCents: 1000 });
    const loaded = lift(lift(lift(start, 'radio', 'guard_0'), 'keycard', 'guard_1'), 'cash', 'guard_2');
    expect(me(loaded).cashCents).toBe(1800);
    const taken = caught(loaded);
    expect(me(taken).crime).toMatchObject({ shakedownActive: true, stolenCashCents: 0 });
    expect(me(taken).cashCents).toBe(1000);
    expect(me(taken).pockets).toMatchObject({ securityKeys: [], radios: 1 });
    expect(me(taken).penalty.pendingNextShift).toBe(true);

    // A radio and the cash are no contraband: no penalty without the keycard.
    const clean = lift(lift(start, 'radio', 'guard_0'), 'cash', 'guard_2');
    expect(carriesContraband(me(clean))).toBe(false);
    expect(me(caught(clean)).penalty.pendingNextShift).toBe(false);
    expect(me(caught(clean)).pockets.radios).toBe(1);
  });

  it('Dez buys a radio for $8.00 clean and keycards at $2.00 / $1.00', () => {
    expect(RADIO_PRICE_CENTS).toBe(800);
    const base = { ...shift(), shift: 2 };
    const start = patch(base, {
      cashCents: 0,
      pockets: { ...me(base).pockets, radios: 2, securityKeys: [{ shift: 2 }, { shift: 1 }] },
    });
    const { sell } = buildFenceView(start, playerId, false);
    expect(sell.map((d) => [d.label, d.priceCents, d.enabled])).toEqual([
      ['Security Keycard (valid)', 200, true],
      ['Security Keycard (expired)', 100, true],
      ['Guard Radio ×2', 800, true],
    ]);
    // Each row pays what it says, as clean cash.
    for (const deal of sell) {
      const after = dispatch(start, { ...deal.action, playerId, guardSees: false });
      expect(me(after).cashCents, deal.label).toBe(deal.priceCents);
      expect(me(after).crime.stolenCashCents).toBe(0);
    }
    const sellRadio = (s: GameState, guardSees = false) =>
      dispatch(s, { type: 'FENCE_SELL', playerId, item: { kind: 'radio' }, guardSees });
    const one = sellRadio(start);
    expect(me(one).pockets).toEqual({ ...me(start).pockets, radios: 1 });
    const none = sellRadio(one);
    expect(me(none).cashCents).toBe(1600);
    expect(me(none).pockets.radios).toBe(0);
    expect(buildFenceView(none, playerId, false).sell.filter((d) => d.label.startsWith('Guard Radio'))).toEqual([]);
    expect(sellRadio(none)).toBe(none);
    expect(sellRadio(start, true)).toBe(start);
  });

  it('radios survive NEXT_SHIFT; guardsLifted resets', () => {
    const start = shift();
    expect(me(start).pockets.radios).toBe(0);
    expect(start.security).toEqual(createSecurityState());
    const loaded = lift(lift(start, 'radio', 'guard_0'), 'radio', 'guard_1');
    expect(me(loaded).pockets.radios).toBe(2);
    const next = nextShift(loaded);
    expect(next.shift).toBe(2);
    expect(me(next).pockets.radios).toBe(2);
    expect(next.security).toEqual(createSecurityState());
    const run = dispatch(next, { type: 'START_RUN' }, () => 0.5);
    expect(me(run).pockets.radios).toBe(0);
    expect(run.security).toEqual(createSecurityState());
  });
});

describe('Security Keycard and radio copy', () => {
  it('copy: Security Keycard labels, confiscation, lift toasts', () => {
    expect(securityKeyLabel({ shift: 2 }, 2)).toBe('Security Keycard (valid)');
    expect(securityKeyLabel({ shift: 1 }, 2)).toBe('Security Keycard (expired)');
    const taken = (keys: number) => confiscationToast(0, 0, [], 0, { keys, penalty: false });
    expect(taken(1)).toBe('Security took 1 security keycard.');
    expect(taken(2)).toBe('Security took 2 security keycards.');
    const atShiftEnd = (keysTaken: number) => contrabandReportLines(
      { skimmerTaken: false, clippersTaken: false, keysTaken, penaltyNextShift: false }, true);
    expect(atShiftEnd(1)).toEqual(['Security confiscated 1 security keycard.']);
    expect(atShiftEnd(2)).toEqual(['Security confiscated 2 security keycards.']);

    const SEEN = '... but someone saw you! Security has your description.';
    expect(SEEN_SUFFIX).toBe(SEEN);
    for (const [loot, cents, toast, seenToast] of [
      ['keycard', 0, 'Lifted a Security Keycard.', `Lifted a Security Keycard${SEEN}`],
      ['radio', 0, 'Lifted a guard radio. Dez pays $8.00 for it.', `Lifted a guard radio${SEEN}`],
      ['cash', 700, 'Lifted $7.00 from the guard.', `Lifted $7.00 from the guard${SEEN}`],
    ] as const) {
      expect(guardLiftOutcome(loot, cents, false)).toEqual({ toast, wanted: false, shakedown: false });
      expect(guardLiftOutcome(loot, cents, true)).toEqual({ toast: seenToast, wanted: true, shakedown: false });
    }
    expect(GUARD_LIFT_BUSTED_TOAST).toBe('Busted lifting from a guard!');
    for (const witnessed of [false, true]) {
      expect(guardLiftOutcome('bust', 0, witnessed))
        .toEqual({ toast: GUARD_LIFT_BUSTED_TOAST, wanted: true, shakedown: true });
    }
  });

  it('the Inventory lists radios with what Dez pays; the locker does not take them', () => {
    const start = shift();
    const view = (s: GameState) => buildInventoryView(s, playerId, { insideRestroom: false, pursued: false });
    const text = (s: GameState) => {
      const { container } = createContainer();
      new InventoryModal().mount(container as unknown as HTMLElement, view(s), 'I', vi.fn());
      return container.textContent;
    };
    expect(view(start)).toMatchObject({ empty: true, pockets: { radios: 0 } });
    expect(text(start)).not.toContain('Guard Radio');
    const loaded = patch(start, { pockets: { ...me(start).pockets, radios: 2 } });
    expect(view(loaded)).toMatchObject({ empty: false, pockets: { radios: 2 } });
    expect(text(loaded)).toContain('Guard Radio ×2');
    expect(text(loaded)).toContain('Dez pays $8.00 each');
    expect(buildLockerView(loaded, playerId).carrying).toEqual([]);
  });
});
