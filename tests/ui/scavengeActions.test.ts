import { describe, expect, it, vi } from 'vitest';
import { findToast, ScavengeActions } from '../../src/scavengeActions';
import { LOCAL_PLAYER_ID as P, SEARCH_HOLD_SECONDS } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { Action, Find, GameState } from '../../src/sim/types';
import { SCAVENGE_SPOTS } from '../../src/world/scavengeSpots';

const CASH: Find = { kind: 'cash', cents: 85 };

function setup(finds: Record<number, Find> = { 0: CASH, 1: CASH }, seen = false) {
  const withFinds = (from: GameState): GameState => ({
    ...from,
    scavenge: { spots: Object.entries(finds).map(([spot, find]) => ({ spot: Number(spot), find, found: false })) },
  });
  let state = withFinds(dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P }));
  const actions: Action[] = [];
  const toasts: string[] = [];
  const sound = { playCoinInsert: vi.fn(), playTicketPayout: vi.fn(), playCorrect: vi.fn(), playLose: vi.fn() };
  const securitySees = vi.fn(() => seen);
  const alertGuards = vi.fn();
  const search = new ScavengeActions({
    getState: () => state,
    applyAction: (action) => {
      actions.push(action);
      return (state = dispatch(state, action));
    },
    toast: (message) => toasts.push(message),
    sound,
    securitySees,
    alertGuards,
  });
  return {
    search, actions, toasts, sound, withFinds, securitySees, alertGuards,
    get state() { return state; },
    set state(next) { state = next; },
    /** Runs `seconds` of 60 Hz frames. */
    hold(seconds: number, hitId: string | null, held = true) {
      for (let i = Math.round(seconds * 60); i > 0; i--) search.updateHold(1 / 60, held, hitId);
    },
  };
}

describe('findToast', () => {
  it('findToast wording', () => {
    expect(findToast({ kind: 'cash', cents: 85 }, 'under the bench')).toBe('Found 85¢ under the bench.');
    expect(findToast({ kind: 'cash', cents: 125 }, 'by the sink')).toBe('Found $1.25 by the sink.');
    expect(findToast({ kind: 'cash', cents: 150 }, 'by the sink')).toBe('Found $1.50 by the sink.');
    expect(findToast({ kind: 'tickets', tickets: 40 }, 'by the sink')).toBe('Found 40 tickets by the sink.');
    expect(findToast({ kind: 'wallet', walletId: 'wallet_1_0', cashCents: 500 }, 'by the sink'))
      .toBe('Found a lost wallet by the sink. Return it at the Lost & Found, sell it to Dez, or empty it.');
  });
});

describe('ScavengeActions', () => {
  it('a full hold searches the spot once: pays, toasts and plays the coin sound', () => {
    const t = setup();
    const cash = t.state.players[P].cashCents;
    t.hold(SEARCH_HOLD_SECONDS - 0.1, 'scavenge_0');
    expect(t.search.progress).toBeCloseTo(0.9, 1);
    expect(t.actions).toEqual([]);
    t.hold(3, 'scavenge_0');
    expect(t.actions).toEqual([{ type: 'SEARCH_SPOT', playerId: P, spot: 0 }]);
    expect(t.state.players[P].cashCents).toBe(cash + 85);
    expect(t.toasts).toEqual([`Found 85¢ ${SCAVENGE_SPOTS[0].where}.`]);
    expect(t.sound.playCoinInsert).toHaveBeenCalledTimes(1);
    expect(t.search.progress).toBe(0);
  });

  it('plays the ticket sound for tickets and the chime for a wallet', () => {
    const t = setup({ 0: { kind: 'tickets', tickets: 40 }, 1: { kind: 'wallet', walletId: 'w', cashCents: 500 } });
    t.hold(1.1, 'scavenge_0');
    expect(t.sound.playTicketPayout).toHaveBeenCalledTimes(1);
    t.hold(0.1, null, false);
    t.hold(1.1, 'scavenge_1');
    expect(t.sound.playCorrect).toHaveBeenCalledTimes(1);
    expect(t.state.players[P].pockets.wallets).toEqual([{ id: 'w', cashCents: 500 }]);
    expect(t.sound.playCoinInsert).not.toHaveBeenCalled();
  });

  it('a tap does nothing, and letting go or looking away starts over', () => {
    const t = setup();
    t.hold(0.1, 'scavenge_0');
    t.hold(0.1, 'scavenge_0', false);
    expect(t.search.progress).toBe(0);
    for (const [hitId, held] of [['scavenge_0', false], [null, true], ['cabinet_3', true], ['scavenge_1', true]] as const) {
      t.hold(0.9, 'scavenge_0');
      t.hold(0.05, hitId, held);
      expect(t.search.progress, String(hitId)).toBeLessThan(0.1);
      t.hold(0.05, null, false);
    }
    expect(t.actions).toEqual([]);
  });

  it('is muted while Security escorts the player', () => {
    const t = setup();
    t.hold(0.9, 'scavenge_0');
    t.state = dispatch(t.state, { type: 'MARK_OUTFIT_WANTED', playerId: P });
    t.state = dispatch(t.state, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId: P });
    expect(t.state.players[P].crime.shakedownActive).toBe(true);
    t.hold(2, 'scavenge_0');
    expect(t.search.progress).toBe(0);
    expect(t.actions).toEqual([]);
  });

  it('an empty or already searched spot gives no toast and no sound', () => {
    const t = setup();
    t.hold(1.1, 'scavenge_7');
    expect(t.toasts).toEqual([]);
    expect(t.sound.playCoinInsert).not.toHaveBeenCalled();
  });

  it('a search hold cut off by shift end or restart never dispatches', () => {
    const t = setup();
    // Shift end: E stays down through the report and into the next shift.
    t.hold(0.9, 'scavenge_0');
    t.search.cancel();
    t.state = { ...t.state, phase: 'report' };
    t.hold(2, null);
    t.state = t.withFinds({ ...t.state, phase: 'shift' });
    t.hold(5, 'scavenge_0');
    expect(t.search.progress).toBe(0);
    // Restart: the same, straight into a new run.
    t.hold(0.05, null, false);
    t.hold(0.9, 'scavenge_0');
    t.search.cancel();
    t.state = t.withFinds(dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P }));
    t.hold(5, 'scavenge_0');
    expect(t.actions).toEqual([]);
    // Letting go and pressing again is a new search.
    t.hold(0.05, 'scavenge_0', false);
    t.hold(1.1, 'scavenge_0');
    expect(t.actions).toHaveLength(1);
  });
});

describe('lost wallets', () => {
  const carrying = (...cents: number[]) => carryingSeen(false, ...cents);
  const carryingSeen = (seen: boolean, ...cents: number[]) => {
    const t = setup(undefined, seen);
    t.state.players[P].pockets = {
      wallets: cents.map((cashCents, n) => ({ id: `wallet_1_${n}`, cashCents })),
      plushies: 0,
      securityKeys: [],
      radios: 0,
      counterfeits: 0,
    };
    return t;
  };
  const ids = (t: ReturnType<typeof setup>) => t.state.players[P].pockets.wallets.map((w) => w.id);

  it('returns the oldest wallet, one per press, with the clerk line', () => {
    const t = carrying(500, 700);
    const tickets = t.state.tickets;
    t.search.returnWallet();
    expect(ids(t)).toEqual(['wallet_1_1']);
    expect(t.state.tickets).toBe(tickets + 100);
    expect(t.sound.playTicketPayout).toHaveBeenCalledTimes(1);
    expect(t.toasts).toEqual(['Lost & Found: "Aren\'t you a sweetheart!" +100 Tickets.']);
  });

  it('empties the chosen wallet into hot cash', () => {
    const t = carrying(500, 725);
    const cash = t.state.players[P].cashCents;
    t.search.emptyWallet('wallet_1_1');
    expect(ids(t)).toEqual(['wallet_1_0']);
    expect(t.state.players[P].cashCents).toBe(cash + 725);
    expect(t.sound.playCoinInsert).toHaveBeenCalledTimes(1);
    expect(t.toasts).toEqual(["Emptied the wallet: +$7.25. That's hot cash."]);
  });

  it('stays quiet when there is nothing to do or the sim refuses', () => {
    const none = carrying();
    none.search.returnWallet();
    none.search.emptyWallet('wallet_1_0');
    const off = carrying(500);
    off.state = { ...off.state, phase: 'report' };
    off.search.returnWallet();
    off.search.emptyWallet('wallet_1_0');
    for (const t of [none, off]) {
      expect(t.toasts).toEqual([]);
      expect(t.sound.playTicketPayout).not.toHaveBeenCalled();
      expect(t.sound.playCoinInsert).not.toHaveBeenCalled();
    }
  });
  it('emptying a wallet in sight of a guard marks the outfit wanted', () => {
    const t = carryingSeen(true, 500);
    const cash = t.state.players[P].cashCents;
    t.search.emptyWallet('wallet_1_0');
    expect(t.state.players[P].cashCents).toBe(cash + 500);
    expect(t.state.players[P].wardrobe.wantedOutfitsThisShift).toContain(t.state.players[P].wardrobe.equipped);
    expect(t.alertGuards).toHaveBeenCalledTimes(1);
    expect(t.sound.playLose).toHaveBeenCalledTimes(1);
    expect(t.toasts).toEqual(['Emptied the wallet: +$5.00. Security saw you empty that wallet!']);
    // Unseen: no flag, no alert (the other tests' default).
    const unseen = carrying(500);
    unseen.search.emptyWallet('wallet_1_0');
    expect(unseen.state.players[P].wardrobe.wantedOutfitsThisShift).toEqual([]);
    expect(unseen.alertGuards).not.toHaveBeenCalled();
    expect(unseen.securitySees).toHaveBeenCalledTimes(1);
  });

  it('returning a wallet is never a crime, even in sight of a guard', () => {
    const t = carryingSeen(true, 500);
    t.search.returnWallet();
    expect(t.state.players[P].wardrobe.wantedOutfitsThisShift).toEqual([]);
    expect(t.alertGuards).not.toHaveBeenCalled();
  });
});
