import { expect, it } from 'vitest';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { rollNpcPocket, stealCapPercent } from '../../src/sim/crime';
import type { DisguiseId, GameState } from '../../src/sim/types';
import { DISGUISES } from '../../src/sim/wardrobe';

const playerId = 'local';
const shift = (tickets = 2000): GameState => ({ ...createInitialState(), phase: 'shift', tickets });
const pay = { type: 'CLAW_PAY_TICKETS', playerId } as const;
const win = { type: 'CLAW_WIN_PRIZE', playerId } as const;
const mark = { type: 'MARK_OUTFIT_WANTED', playerId } as const;
const equip = { type: 'EQUIP_DISGUISE', playerId, disguiseId: 'trench_coat' } as const;
const theft = {
  type: 'PICKPOCKET_RESOLVE', playerId, npcId: 'one',
  pocket: { kind: 'cash', amount: 400 }, percent: 100,
} as const;
const catchPlayer = { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId } as const;
const resolve = { type: 'SECURITY_SHAKEDOWN_RESOLVE', playerId, baseTickets: 60 } as const;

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
    state = dispatch(dispatch(state, pay), win, () => 0);
    expect(dispatch(state, win)).toBe(state);
    expect(new Set(state.players.local.wardrobe.unlocked).size).toBe(Math.min(i + 1, 7));
    expect(state.tickets).toBe(1050 - i * 150 + (i === 7 ? 75 : 0));
    expect(state.players.local.cashCents).toBe(cash);
  }
});

it('rolls cash or ticket pockets within the specified bounds', () => {
  for (const [roll, cash, tickets] of [[0, 100, 40], [0.99999, 400, 150]]) {
    for (const [kind, amount, first] of [['cash', cash, 0], ['tickets', tickets, 0.9]] as const) {
      const rolls = [first, roll];
      expect(rollNpcPocket(() => rolls.shift()!)).toEqual({ kind, amount });
    }
  }
});

it('caps theft by purchased level and prevents retries', () => {
  let state = { ...createInitialState(), tickets: 2200 };
  for (const [level, cap] of [10, 25, 50].entries()) {
    expect(stealCapPercent(level)).toBe(cap);
    const result = dispatch(dispatch(state, { type: 'START_SHIFT', playerId }), theft);
    expect(result.players.local.cashCents).toBe(state.players.local.cashCents + 4 * cap);
    expect(result.players.local.wardrobe.wantedOutfitsThisShift).toEqual([]);
    expect(dispatch(result, theft)).toBe(result);
    state = dispatch(state, { type: 'BUY_UPGRADE', playerId, upgradeId: 'sticky_fingers' });
    expect(state.tickets).toBe(level === 0 ? 1600 : 0);
  }
});

it('a miss burns the outfit and consumes the attempt without loot', () => {
  const state = shift();
  const missed = dispatch(state, { ...theft, percent: 0 });
  expect(missed.players.local.cashCents).toBe(state.players.local.cashCents);
  expect(missed.players.local.wardrobe.wantedOutfitsThisShift).toEqual(['default']);
  expect(dispatch(missed, theft)).toBe(missed);
});

function wanted() {
  const unlocked = dispatch(dispatch(shift(), pay), win, () => 0);
  const changed = dispatch(dispatch(unlocked, mark), equip);
  return dispatch(dispatch(changed, theft), {
    ...theft, npcId: 'two', pocket: { kind: 'tickets', amount: 100 }, percent: 5, witnessed: true,
  });
}

it.each([[60, false], [61, false], [100, false], [59, false], [100, true]] as const)(
  'confiscates once before scoring %i (forfeit %s)', (baseTickets, forfeited) => {
    const state = wanted();
    expect(state.tickets).toBe(1855);
    expect(dispatch(state, resolve)).toBe(state);
    const caught = dispatch(state, catchPlayer);
    expect(dispatch(caught, catchPlayer)).toBe(caught);
    expect(caught.players.local.cashCents).toBe(state.players.local.cashCents - 40);
    expect(caught.tickets).toBe(1850);
    expect(caught.players.local.crime).toMatchObject({ stolenCashCents: 0, stolenTickets: 0, arrestsThisShift: 1 });
    const end = dispatch(caught, { ...resolve, baseTickets, forfeited });
    expect(end.players.local.cashCents).toBe(baseTickets >= 60 && !forfeited ? shift().players.local.cashCents : 0);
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
  expect(ended.players.local.cashCents).toBe(0);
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
