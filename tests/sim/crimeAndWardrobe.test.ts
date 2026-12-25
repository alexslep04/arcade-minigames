import { expect, it } from 'vitest';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { isShakedownPass, pickpocketZones, POCKET_BOUNDS, rollNpcPocket, type PocketArea } from '../../src/sim/crime';
import type { DisguiseId, GameState } from '../../src/sim/types';
import {
  carriedDisguise, DISGUISE_CARRY_REFUSAL, DISGUISES, UNIFORM_FIRST_REASON, wearableDisguises,
} from '../../src/sim/wardrobe';

const playerId = 'local';
const shift = (tickets = 2000): GameState => ({ ...createInitialState(() => 0.5), phase: 'shift', tickets });
const pay = { type: 'CLAW_PAY_TICKETS', playerId } as const;
const win = { type: 'CLAW_WIN_PRIZE', playerId } as const;
const mark = { type: 'MARK_OUTFIT_WANTED', playerId } as const;
const equip = { type: 'EQUIP_DISGUISE', playerId, disguiseId: 'trench_coat' } as const;
const theft = {
  type: 'PICKPOCKET_RESOLVE', playerId, npcId: 'one',
  pocket: { kind: 'cash', amount: 400 }, percent: 50,
} as const;
const catchPlayer = { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId } as const;
const resolve = { type: 'SECURITY_SHAKEDOWN_RESOLVE', playerId, slotIndex: 0, baseTickets: 61 } as const;
const stash = (state: GameState, disguiseId: DisguiseId) =>
  dispatch(state, { type: 'LOCKER_STORE', playerId, item: { kind: 'disguise', disguiseId } });

it('requires one ticket payment per claw attempt, including misses', () => {
  const poor = shift(149);
  expect(dispatch(poor, pay)).toBe(poor);
  expect(dispatch(poor, win)).toBe(poor);
  const paid = dispatch(shift(300), pay);
  expect(dispatch(paid, pay)).toBe(paid);
  const missed = dispatch(paid, { type: 'CLAW_CANCEL', playerId });
  expect(dispatch(missed, win)).toBe(missed);
  expect(dispatch(missed, pay).tickets).toBe(0);
});

it('awards every disguise before plushie refunds and never charges cash', () => {
  let state = shift(1050);
  const cash = state.players.local.cashCents;
  expect(dispatch(state, equip)).toBe(state);
  for (let i = 1; i <= 7; i++) {
    // One disguise on you at a time: each prize goes in the locker before the next play.
    const carried = carriedDisguise(state.players.local);
    if (carried) state = stash(state, carried);
    state = dispatch(dispatch(state, pay), win, () => 0);
    expect(dispatch(state, win)).toBe(state);
    expect(new Set(state.players.local.wardrobe.unlocked).size).toBe(Math.min(i + 1, 7));
    expect(state.tickets).toBe(1050 - i * 150 + (i === 7 ? 75 : 0));
    expect(state.players.local.cashCents).toBe(cash);
    expect(state.players.local.pockets.plushies).toBe(i === 7 ? 1 : 0);
  }
});

it.each([
  ['arcade', [0], { kind: 'tickets', amount: 80 }],
  ['casino', [0.999999], { kind: 'cash', amount: 800 }],
  ['bar', [0.4, 0], { kind: 'cash', amount: 200 }],
  ['restroom', [0.6, 0.999999], { kind: 'tickets', amount: 300 }],
] as const)('rolls a %s pocket', (area, script, expected) => {
  const rolls: number[] = [...script];
  expect(rollNpcPocket(() => rolls.shift()!, area)).toEqual(expected);
  expect(rolls).toEqual([]);
});

it('keeps every seeded pocket roll within its bounds', () => {
  let seed = 1;
  const rng = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (const area of ['arcade', 'casino', 'restroom', 'bar'] as PocketArea[]) {
    for (let i = 0; i < 1000; i++) {
      const { kind, amount } = rollNpcPocket(rng, area);
      const [min, max] = POCKET_BOUNDS[kind];
      expect(Number.isInteger(amount)).toBe(true);
      expect(amount).toBeGreaterThanOrEqual(min);
      expect(amount).toBeLessThanOrEqual(max);
    }
  }
});

it.each([
  [false, 0, [28, 44, 56, 72, 100], 140],
  [true, 0, [18, 34, 66, 82, 100], 90],
  [false, 2, [17, 41, 59, 83, 100], 98],
  [true, 2, [2, 26, 74, 98, 100], 63],
] as const)('lays out pickpocket zones (distracted %s, level %i)', (distracted, level, ends, speed) => {
  const { zones, markerSpeed } = pickpocketZones(distracted, level);
  expect(zones.map(z => z.end)).toEqual(ends);
  expect(zones.map(z => z.prize)).toEqual([0, 25, 50, 25, 0]);
  expect(markerSpeed).toBeCloseTo(speed);
});

it('slows the level 1 marker', () => {
  expect(pickpocketZones(false, 1).markerSpeed).toBeCloseTo(119);
});

it.each([[50, 200], [25, 100]])('pays %i%% of the pocket once, whatever the Sticky Fingers level', (percent, loot) => {
  for (const level of [0, 1, 2]) {
    const state = shift();
    state.upgrades = { ...state.upgrades, sticky_fingers: level };
    const result = dispatch(state, { ...theft, percent });
    expect(result.players.local.cashCents).toBe(state.players.local.cashCents + loot);
    expect(result.players.local.crime.stolenCashCents).toBe(loot);
    expect(result.players.local.wardrobe.wantedOutfitsThisShift).toEqual([]);
    expect(dispatch(result, { ...theft, percent })).toBe(result);
  }
});

it('rejects other percents and out-of-bounds pockets', () => {
  const state = shift();
  for (const percent of [10, 100, -25, 49.9, NaN]) expect(dispatch(state, { ...theft, percent })).toBe(state);
  for (const pocket of [
    { kind: 'cash', amount: 150 }, { kind: 'cash', amount: 801 },
    { kind: 'tickets', amount: 79 }, { kind: 'tickets', amount: 301 },
  ] as const) expect(dispatch(state, { ...theft, pocket })).toBe(state);
});

it('a miss burns the outfit and consumes the attempt without loot', () => {
  const state = shift();
  const missed = dispatch(state, { ...theft, percent: 0 });
  expect(missed.players.local.cashCents).toBe(state.players.local.cashCents);
  expect(missed.players.local.wardrobe.wantedOutfitsThisShift).toEqual(['default']);
  expect(dispatch(missed, theft)).toBe(missed);
});

it('MARK_OUTFIT_WANTED with outfit flags that outfit, not the equipped one', () => {
  // A witness saw the default outfit; the player changed before the report landed.
  const changed = dispatch(dispatch(dispatch(shift(), pay), win, () => 0), equip);
  expect(changed.players.local.wardrobe.equipped).toBe('trench_coat');
  const reported = dispatch(changed, { ...mark, outfit: 'default' });
  expect(reported.players.local.wardrobe.equipped).toBe('trench_coat');
  expect(reported.players.local.wardrobe.wantedOutfitsThisShift).toEqual(['default']);
  // Flagging it again changes nothing; omitting outfit still flags the equipped one.
  expect(dispatch(reported, { ...mark, outfit: 'default' }).players.local.wardrobe.wantedOutfitsThisShift)
    .toEqual(['default']);
  expect(dispatch(reported, mark).players.local.wardrobe.wantedOutfitsThisShift)
    .toEqual(['default', 'trench_coat']);
});

function wanted() {
  const unlocked = dispatch(dispatch(shift(), pay), win, () => 0);
  const changed = dispatch(dispatch(unlocked, mark), equip);
  return dispatch(dispatch(changed, theft), {
    ...theft, npcId: 'two', pocket: { kind: 'tickets', amount: 100 }, percent: 25, witnessed: true,
  });
}

it.each([[60, false], [61, false], [100, false], [59, false], [100, true]] as const)(
  'confiscates once before scoring %i (forfeit %s)', (baseTickets, forfeited) => {
    const state = wanted();
    expect(state.tickets).toBe(1875);
    expect(dispatch(state, resolve)).toBe(state);
    const caught = dispatch(state, catchPlayer);
    expect(dispatch(caught, catchPlayer)).toBe(caught);
    expect(caught.players.local.cashCents).toBe(state.players.local.cashCents - 200);
    expect(caught.tickets).toBe(1850);
    expect(caught.players.local.crime).toMatchObject({ stolenCashCents: 0, stolenTickets: 0, arrestsThisShift: 1 });
    const end = dispatch(caught, { ...resolve, baseTickets, forfeited });
    const held = caught.players.local.cashCents;
    const cut = Math.floor(held * (baseTickets > 60 && !forfeited ? 0.1 : 0.5));
    expect(end.players.local.cashCents).toBe(held - cut);
    expect(end.tickets).toBe(1850);
    expect(end.players.local.wardrobe.wantedOutfitsThisShift).toEqual(['default']);
    expect(end.phase).toBe('shift');
    expect(dispatch(end, resolve)).toBe(end);
  },
);

it('limits confiscation to available balances and rejects stale callbacks after firing', () => {
  const state = wanted();
  state.tickets = 1;
  state.players.local.cashCents = 2;
  const caught = dispatch(state, catchPlayer);
  expect(caught.tickets).toBe(0);
  expect(caught.players.local.cashCents).toBe(0);
  const fired = dispatch(caught, { type: 'TICK_TIMER', deltaSeconds: 999 });
  expect(fired.phase).toBe('fired');
  expect(fired.players.local.wardrobe).toEqual(shift().players.local.wardrobe);
  expect(dispatch(fired, resolve)).toBe(fired);
});

it('expires pending challenges and keeps only wardrobe ownership and selection across shifts', () => {
  const state = wanted();
  const ended = dispatch(dispatch(state, catchPlayer), { type: 'TICK_TIMER', deltaSeconds: 999 });
  const caughtCash = state.players.local.cashCents - state.players.local.crime.stolenCashCents;
  // $10.00 caught, 50% cut to $5.00, then 50% carryover floored to a half dollar.
  expect(caughtCash).toBe(1000);
  expect(ended.players.local.cashCents).toBe(250);
  const next = dispatch(ended, { type: 'NEXT_SHIFT' });
  expect(next.players.local.wardrobe).toEqual({ ...state.players.local.wardrobe, wantedOutfitsThisShift: [] });
  expect(next.players.local.crime).toEqual(shift().players.local.crime);
  expect(dispatch(next, { type: 'START_RUN' }).players.local.wardrobe).toEqual(shift().players.local.wardrobe);
});

it('gives every disguise a distinct four-colour palette', () => {
  const ids = Object.keys(DISGUISES) as DisguiseId[];
  expect(ids).toHaveLength(7);
  for (const id of ids) {
    const { palette } = DISGUISES[id];
    const values = [palette.shirt, palette.pants, palette.hat, palette.accent];
    for (const value of values) {
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(0xffffff);
    }
  }
  expect(new Set(ids.map(id => DISGUISES[id].palette.shirt)).size).toBe(7);
  expect(DISGUISES.default.palette).toEqual({ shirt: 0xd62839, pants: 0x1d2433, hat: 0xd62839, accent: 0xffd166 });
});

it('isShakedownPass: only a finite, unforfeited strict beat on a valid slot passes', () => {
  const records = [60, 40];
  expect(isShakedownPass(records, 0, 61, false)).toBe(true);
  expect(isShakedownPass(records, 0, 61.9, false)).toBe(true);
  expect(isShakedownPass(records, 0, 60.9, false)).toBe(false); // floors to a tie
  expect(isShakedownPass(records, 0, 60, false)).toBe(false);
  expect(isShakedownPass(records, 0, 99, true)).toBe(false);
  expect(isShakedownPass(records, 1, 41, false)).toBe(true);
  expect(isShakedownPass(records, 2, 999, false)).toBe(false);
  expect(isShakedownPass(records, -1, 999, false)).toBe(false);
  expect(isShakedownPass(records, 0, Infinity, false)).toBe(false);
  expect(isShakedownPass(records, 0, NaN, false)).toBe(false);
});

it('a claw win or a Dez purchase is carried', () => {
  const start = shift();
  expect(carriedDisguise(start.players.local)).toBeNull();
  expect(wearableDisguises(start.players.local)).toEqual(['default']);
  const won = dispatch(dispatch(start, pay), win, () => 0);
  expect(carriedDisguise(won.players.local)).toBe('trench_coat');
  expect(wearableDisguises(won.players.local)).toEqual(['default', 'trench_coat']);
  // Worn counts as carried.
  const worn = dispatch(won, equip);
  expect(carriedDisguise(worn.players.local)).toBe('trench_coat');

  const atDez: GameState = {
    ...start,
    fence: { walletPriceCents: 750, stock: [{ disguiseId: 'chef_hat', priceCents: 850 }], cardSold: false },
    players: { local: { ...start.players.local, cashCents: 5000 } },
  };
  const bought = dispatch(atDez, {
    type: 'FENCE_BUY', playerId, item: { kind: 'disguise', disguiseId: 'chef_hat' }, guardSees: false,
  });
  expect(carriedDisguise(bought.players.local)).toBe('chef_hat');
  expect(wearableDisguises(bought.players.local)).toEqual(['default', 'chef_hat']);
});

it('the claw refuses to start while a disguise is carried and takes no tickets', () => {
  const won = dispatch(dispatch(shift(), pay), win, () => 0);
  expect(dispatch(won, pay)).toBe(won);
  const worn = dispatch(won, equip);
  expect(dispatch(worn, pay)).toBe(worn);
  // Stored in the locker, it no longer counts: the claw plays again.
  const stored = stash(won, 'trench_coat');
  const again = dispatch(stored, pay);
  expect(again.tickets).toBe(stored.tickets - 150);
  expect(again.players.local.wardrobe.clawPaid).toBe(true);
});

it('a claw already paid still pays out, and never leaves two disguises on you', () => {
  // Not reachable through the game (the claw window is modal); the sim keeps the limit anyway.
  const paid = dispatch(shift(), pay);
  const holding: GameState = {
    ...paid,
    players: { local: { ...paid.players.local, wardrobe: { ...paid.players.local.wardrobe, unlocked: ['default', 'chef_hat'] } } },
  };
  const won = dispatch(holding, win, () => 0);
  const me = won.players.local;
  expect(me.wardrobe.unlocked).toEqual(['default', 'chef_hat', 'trench_coat']);
  expect(me.locker.disguises).toEqual(['trench_coat']);
  expect(carriedDisguise(me)).toBe('chef_hat');
});

it('carriedDisguise is the worn one, else the first in unlocked order, if state ever holds several', () => {
  const p = shift().players.local;
  const odd = { ...p, wardrobe: { ...p.wardrobe, unlocked: ['default', 'chef_hat', 'trench_coat'] as DisguiseId[] } };
  expect(carriedDisguise(odd)).toBe('chef_hat');
  expect(carriedDisguise({ ...odd, wardrobe: { ...odd.wardrobe, equipped: 'trench_coat' } })).toBe('trench_coat');
  expect(carriedDisguise({ ...odd, locker: { ...odd.locker, disguises: ['chef_hat'] } })).toBe('trench_coat');
  expect(wearableDisguises(odd)).toEqual(['default', 'chef_hat']);
});

it('equipping a locker disguise is refused', () => {
  const won = dispatch(dispatch(shift(), pay), win, () => 0);
  const stored = stash(won, 'trench_coat');
  expect(stored.players.local.locker.disguises).toEqual(['trench_coat']);
  expect(wearableDisguises(stored.players.local)).toEqual(['default']);
  expect(dispatch(stored, equip)).toBe(stored);
  expect(dispatch(won, equip).players.local.wardrobe.equipped).toBe('trench_coat');
});

it('exports the carry refusal and the uniform-first reason verbatim', () => {
  expect(DISGUISE_CARRY_REFUSAL).toBe("You're already carrying a disguise. Store it in your locker first.");
  expect(UNIFORM_FIRST_REASON).toBe('Change into your uniform first');
});
