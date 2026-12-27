import { expect, it } from 'vitest';
import { MAX_CARRIED_DISGUISES } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { isShakedownPass, pickpocketZones } from '../../src/sim/crime';
import type { DisguiseId, GameState, MachineId } from '../../src/sim/types';
import {
  carriedDisguises, DISGUISE_CARRY_REFUSAL, disguiseCarryRefusal, DISGUISES, UNIFORM_FIRST_REASON, wearableDisguises,
} from '../../src/sim/wardrobe';
import { withCash } from './testHelpers';

const playerId = 'local';
/** customer_0 carries $4.00 (casino lifts take cash); customer_1 carries 100 tickets (arcade lifts). */
const shift = (tickets = 2000): GameState => {
  const base = withCash(createInitialState(() => 0.5), 1000);
  const purses = [
    { cash: 400, tickets: 80, cashLeft: 400, ticketsLeft: 80, coin: 'cash' as const },
    { cash: 200, tickets: 100, cashLeft: 200, ticketsLeft: 100, coin: 'tickets' as const },
    ...base.purses.slice(2),
  ];
  return { ...base, phase: 'shift', tickets, purses };
};
const pay = { type: 'CLAW_PAY_TICKETS', playerId } as const;
const win = { type: 'CLAW_WIN_PRIZE', playerId } as const;
const mark = { type: 'MARK_OUTFIT_WANTED', playerId } as const;
const equip = { type: 'EQUIP_DISGUISE', playerId, disguiseId: 'trench_coat' } as const;
const theft = {
  type: 'PICKPOCKET_RESOLVE', playerId, npcId: 'customer_0', area: 'casino', percent: 50,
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
    // Two disguises on you at most: with both hands full, one goes in the locker before the next play.
    const carried = carriedDisguises(state.players.local);
    if (carried.length >= MAX_CARRIED_DISGUISES) state = stash(state, carried[0]);
    state = dispatch(dispatch(state, pay), win, () => 0);
    expect(dispatch(state, win)).toBe(state);
    expect(new Set(state.players.local.wardrobe.unlocked).size).toBe(Math.min(i + 1, 7));
    expect(state.tickets).toBe(1050 - i * 150 + (i === 7 ? 75 : 0));
    expect(state.players.local.cashCents).toBe(cash);
    expect(state.players.local.pockets.plushies).toBe(i === 7 ? 1 : 0);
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

it.each([[50, 200], [25, 100]])('pays %i%% of the pocket each lift, whatever the Sticky Fingers level', (percent, loot) => {
  for (const level of [0, 1, 2]) {
    const state = shift();
    state.upgrades = { ...state.upgrades, sticky_fingers: level };
    const result = dispatch(state, { ...theft, percent });
    expect(result.players.local.cashCents).toBe(state.players.local.cashCents + loot);
    expect(result.players.local.crime.stolenCashCents).toBe(loot);
    expect(result.players.local.wardrobe.wantedOutfitsThisShift).toEqual([]);
    // The same customer can be lifted again.
    expect(dispatch(result, { ...theft, percent }).players.local.crime.stolenCashCents).toBe(2 * loot);
  }
});

it('rejects other percents, non-customers and unknown areas', () => {
  const state = shift();
  for (const percent of [10, 100, -25, 49.9, NaN]) expect(dispatch(state, { ...theft, percent })).toBe(state);
  for (const npcId of ['one', 'customer_30', 'customer_00']) expect(dispatch(state, { ...theft, npcId })).toBe(state);
  expect(dispatch(state, { ...theft, area: 'lobby' as 'casino' })).toBe(state);
});

it('a miss burns the outfit without loot and leaves the purse for another try', () => {
  const state = shift();
  const missed = dispatch(state, { ...theft, percent: 0 });
  expect(missed.players.local.cashCents).toBe(state.players.local.cashCents);
  expect(missed.players.local.wardrobe.wantedOutfitsThisShift).toEqual(['default']);
  expect(missed.purses).toEqual(state.purses);
  expect(dispatch(missed, theft).players.local.cashCents).toBe(state.players.local.cashCents + 200);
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
    ...theft, npcId: 'customer_1', area: 'arcade', percent: 25, witnessed: true,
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

it('isShakedownPass: matching the maximum passes only once the record stands there', () => {
  for (const record of [90, 95]) {
    expect(isShakedownPass([record], 0, 90, false, 90)).toBe(true);
    expect(isShakedownPass([record], 0, 90.9, false, 90)).toBe(true);
    expect(isShakedownPass([record], 0, 89.9, false, 90)).toBe(false);
    expect(isShakedownPass([record], 0, 90, true, 90)).toBe(false);
    expect(isShakedownPass([record], 0, Infinity, false, 90)).toBe(false);
  }
  expect(isShakedownPass([89], 0, 89, false, 90)).toBe(false);
  expect(isShakedownPass([89], 0, 90, false, 90)).toBe(true);
  expect(isShakedownPass([90], 1, 90, false, 90)).toBe(false);
  // No maximum: a tie never passes.
  expect(isShakedownPass([90], 0, 90, false)).toBe(false);
});

it.each<[MachineId, number, number, boolean]>([
  ['skee_roll', 900, 900, true],
  ['neon_drift', 708, 708, true],
  ['rhythm_beat', 132, 132, true],
  ['skee_roll', 900, 899, false],
  ['skee_roll', 899, 899, false],
  ['rhythm_beat', 132, 131, false],
  ['rhythm_beat', 131, 131, false],
  ['hoop_shot', 600, 600, false],
  ['wire_runner', 200, 200, false],
  ['snake', 150, 150, false],
])('a shakedown on %s with the record at %i and a run of %i passes: %s', (machineId, record, run, passed) => {
  const start = shift();
  const slotIndex = start.machineSlotAssignment.indexOf(machineId);
  const cabinetRecords = start.cabinetRecords.map((r, i) => (i === slotIndex ? record : r));
  const caught = dispatch(dispatch({ ...start, cabinetRecords }, mark), catchPlayer);
  expect(caught.players.local.crime.shakedownActive).toBe(true);
  const done = dispatch(caught, { ...resolve, slotIndex, baseTickets: run });
  expect(done.players.local.crime.shakedownActive).toBe(false);
  const cash = caught.players.local.cashCents;
  expect(done.players.local.cashCents).toBe(cash - Math.floor(cash * (passed ? 0.1 : 0.5)));
  expect(done.cabinetRecords).toEqual(cabinetRecords);
});

it('a perfect Rhythm Beat run beats a record one short of it', () => {
  const start = shift();
  const slotIndex = start.machineSlotAssignment.indexOf('rhythm_beat');
  const cabinetRecords = start.cabinetRecords.map((r, i) => (i === slotIndex ? 131 : r));
  const caught = dispatch(dispatch({ ...start, cabinetRecords }, mark), catchPlayer);
  const done = dispatch(caught, { ...resolve, slotIndex, baseTickets: 132 });
  const cash = caught.players.local.cashCents;
  expect(done.players.local.cashCents).toBe(cash - Math.floor(cash * 0.1));
  expect(done.cabinetRecords[slotIndex]).toBe(132);
});

it('a claw win or a Dez purchase is carried', () => {
  const start = shift();
  expect(carriedDisguises(start.players.local)).toEqual([]);
  expect(wearableDisguises(start.players.local)).toEqual(['default']);
  const won = dispatch(dispatch(start, pay), win, () => 0);
  expect(carriedDisguises(won.players.local)).toEqual(['trench_coat']);
  expect(wearableDisguises(won.players.local)).toEqual(['default', 'trench_coat']);
  // Worn counts as carried.
  const worn = dispatch(won, equip);
  expect(carriedDisguises(worn.players.local)).toEqual(['trench_coat']);

  const atDez: GameState = {
    ...start,
    fence: { walletPriceCents: 750, stock: [{ disguiseId: 'chef_hat', priceCents: 850 }], cardSold: false, counterfeitsSold: 0 },
    players: { local: { ...start.players.local, cashCents: 5000 } },
  };
  const bought = dispatch(atDez, {
    type: 'FENCE_BUY', playerId, item: { kind: 'disguise', disguiseId: 'chef_hat' }, guardSees: false,
  });
  expect(carriedDisguises(bought.players.local)).toEqual(['chef_hat']);
  expect(wearableDisguises(bought.players.local)).toEqual(['default', 'chef_hat']);
});

/** The trench coat won from the claw, then the chef outfit bought from Dez: two carried. */
const carryingTwo = (): GameState => {
  const won = dispatch(dispatch(shift(), pay), win, () => 0);
  return dispatch({
    ...won,
    fence: {
      walletPriceCents: 750,
      stock: [{ disguiseId: 'chef_hat', priceCents: 850 }, { disguiseId: 'mascot_head', priceCents: 1950 }],
      cardSold: false,
      counterfeitsSold: 0,
    },
    players: { local: { ...won.players.local, cashCents: 5000 } },
  }, { type: 'FENCE_BUY', playerId, item: { kind: 'disguise', disguiseId: 'chef_hat' }, guardSees: false });
};

it('carries up to two disguises from the claw and Dez', () => {
  const both = carryingTwo().players.local;
  expect(both.cashCents).toBe(5000 - 850);
  expect(both.locker.disguises).toEqual([]);
  expect(carriedDisguises(both)).toEqual(['trench_coat', 'chef_hat']);
  expect(wearableDisguises(both)).toEqual(['default', 'trench_coat', 'chef_hat']);

  // The claw gives a second one too.
  const one = dispatch(dispatch(shift(), pay), win, () => 0);
  const two = dispatch(dispatch(one, pay), win, () => 0);
  expect(two.tickets).toBe(one.tickets - 150);
  expect(two.players.local.locker.disguises).toEqual([]);
  expect(carriedDisguises(two.players.local)).toEqual(['trench_coat', 'neon_shades']);
});

it('disguiseCarryRefusal is null below two and the text at two', () => {
  expect(MAX_CARRIED_DISGUISES).toBe(2);
  const two = carryingTwo();
  expect(disguiseCarryRefusal(shift().players.local)).toBeNull();
  expect(disguiseCarryRefusal(two.players.local)).toBe(DISGUISE_CARRY_REFUSAL);
  // Worn or not makes no difference; one in the locker does.
  expect(disguiseCarryRefusal(dispatch(two, equip).players.local)).toBe(DISGUISE_CARRY_REFUSAL);
  expect(disguiseCarryRefusal(stash(two, 'chef_hat').players.local)).toBeNull();
});

it('the claw refuses to start while two disguises are carried and takes no tickets', () => {
  const two = carryingTwo();
  expect(dispatch(two, pay)).toBe(two);
  const worn = dispatch(two, equip);
  expect(dispatch(worn, pay)).toBe(worn);
  // Stored in the locker, one no longer counts: the claw plays again.
  const stored = stash(two, 'trench_coat');
  const again = dispatch(stored, pay);
  expect(again.tickets).toBe(stored.tickets - 150);
  expect(again.players.local.wardrobe.clawPaid).toBe(true);
});

it('a claw already paid still pays out, and never leaves three disguises on you', () => {
  // Not reachable through the game (the claw window is modal); the sim keeps the limit anyway.
  const paid = dispatch(shift(), pay);
  const holding: GameState = {
    ...paid,
    players: { local: { ...paid.players.local, wardrobe: { ...paid.players.local.wardrobe, unlocked: ['default', 'chef_hat', 'neon_shades'] } } },
  };
  const won = dispatch(holding, win, () => 0);
  const me = won.players.local;
  expect(me.wardrobe.unlocked).toEqual(['default', 'chef_hat', 'neon_shades', 'trench_coat']);
  expect(me.locker.disguises).toEqual(['trench_coat']);
  expect(carriedDisguises(me)).toEqual(['chef_hat', 'neon_shades']);
});

it('carriedDisguises keeps unlocked order whatever is worn, and leaves out the locker', () => {
  const p = shift().players.local;
  const both = { ...p, wardrobe: { ...p.wardrobe, unlocked: ['default', 'chef_hat', 'trench_coat'] as DisguiseId[] } };
  expect(carriedDisguises(both)).toEqual(['chef_hat', 'trench_coat']);
  expect(carriedDisguises({ ...both, wardrobe: { ...both.wardrobe, equipped: 'trench_coat' } }))
    .toEqual(['chef_hat', 'trench_coat']);
  expect(carriedDisguises({ ...both, locker: { ...both.locker, disguises: ['chef_hat'] } })).toEqual(['trench_coat']);
  expect(wearableDisguises(both)).toEqual(['default', 'chef_hat', 'trench_coat']);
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
  expect(DISGUISE_CARRY_REFUSAL).toBe("You're already carrying two disguises. Store one in your locker first.");
  expect(UNIFORM_FIRST_REASON).toBe('Change into your uniform first');
});

it('customer zones double in an outage, the success span capped at 96', () => {
  const table = [
    [false, 0, [6, 38, 62, 94, 100]],
    [false, 1, [2, 36.909, 63.091, 98, 100]],
    [false, 2, [2, 36.909, 63.091, 98, 100]],
    [true, 0, [2, 26, 74, 98, 100]],
    [true, 1, [2, 26, 74, 98, 100]],
    [true, 2, [2, 26, 74, 98, 100]],
  ] as const;
  for (const [distracted, level, ends] of table) {
    const dark = pickpocketZones(distracted, level, 2);
    expect(dark.zones.map((z) => z.prize)).toEqual([0, 25, 50, 25, 0]);
    ends.forEach((end, i) => expect(dark.zones[i].end, `distracted ${distracted}, level ${level}, zone ${i}`).toBeCloseTo(end, 3));
    const lit = pickpocketZones(distracted, level);
    expect(dark.markerSpeed).toBe(lit.markerSpeed);
    expect(pickpocketZones(distracted, level, 1)).toEqual(lit);
  }
  // The widest lit bar is not cut down.
  expect(pickpocketZones(true, 2).zones.map((z) => z.end)).toEqual([2, 26, 74, 98, 100]);
});

it('a catch takes every carried fake, keeps none as evidence and brings no penalty for them', () => {
  const start = shift();
  const { local } = start.players;
  const carrying: GameState = {
    ...start,
    players: {
      local: {
        ...local,
        pockets: { ...local.pockets, plushies: 1, counterfeits: 1500 },
        locker: { ...local.locker, counterfeits: 400 },
      },
    },
  };
  const caught = dispatch(dispatch(carrying, mark), catchPlayer);
  expect(caught.players.local.crime.shakedownActive).toBe(true);
  expect(caught.players.local.pockets).toMatchObject({ plushies: 1, counterfeits: 0 });
  expect(caught.players.local.locker.counterfeits).toBe(400);
  expect(caught.security.evidence).toEqual(start.security.evidence);
  expect(caught.players.local.penalty).toEqual(local.penalty);
  // Real tickets and cash that were not stolen stay.
  expect([caught.tickets, caught.players.local.cashCents]).toEqual([start.tickets, local.cashCents]);
});

it('a catch with fakes, a keycard, a wallet and stolen tickets keeps only the last two as evidence', () => {
  const start = shift();
  const { local } = start.players;
  const wallet = { id: 'w1', cashCents: 1200 };
  const carrying: GameState = {
    ...start,
    players: {
      local: {
        ...local,
        crime: { ...local.crime, stolenTickets: 75 },
        pockets: { ...local.pockets, wallets: [wallet], securityKeys: [{ shift: start.shift }], counterfeits: 1500 },
      },
    },
  };
  const caught = dispatch(dispatch(carrying, mark), catchPlayer);
  expect(caught.security.evidence).toEqual({ cashCents: 0, tickets: 75, wallets: [wallet] });
  expect(caught.tickets).toBe(start.tickets - 75);
  expect(caught.players.local.pockets).toMatchObject({ wallets: [], securityKeys: [], counterfeits: 0 });
  expect(caught.players.local.penalty).toEqual({ pendingNextShift: true, activeThisShift: false });
});

it('with the deed in hand the claw takes no tickets and a change of outfit loses nobody', () => {
  const base = shift();
  const deed: GameState = {
    ...base,
    heist: { ...base.heist, deed: 'hands' },
    players: { local: { ...base.players.local, wardrobe: { ...base.players.local.wardrobe, unlocked: ['default', 'trench_coat'] } } },
  };
  expect(dispatch(deed, pay)).toBe(deed);
  const { wardrobe, crime } = dispatch(deed, equip).players.local;
  expect(wardrobe).toMatchObject({ equipped: 'trench_coat', wantedOutfitsThisShift: ['trench_coat'] });
  expect(crime.alarmOutfit).toBe('trench_coat');
});
