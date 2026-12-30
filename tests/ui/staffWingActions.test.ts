import { describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID as P, STOCKROOM_TICKETS, WING_HOLD_RANGE_M, WING_HOLD_SECONDS } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { Action, GameState, PlayerState } from '../../src/sim/types';
import { DISGUISE_CARRY_REFUSAL, DISGUISES } from '../../src/sim/wardrobe';
import { isWingHoldId, StaffWingActions, WING_HOLD_SPOTS, type WingHoldId } from '../../src/staffWingActions';
import { SEEN_SUFFIX } from '../../src/stealthFlow';
import type { XZ } from '../../src/world/crowd';
import { EVIDENCE_LOCKER } from '../../src/world/securityRoom';
import { OFFICE_DESK_DRAWER } from '../../src/world/staffWingLayout';
import { STOCKROOM_DISGUISE_CRATE, STOCKROOM_TICKET_CRATE } from '../../src/world/storageLayout';

const IDS: readonly WingHoldId[] =
  ['office_desk_drawer', 'stockroom_ticket_crate', 'stockroom_disguise_crate', 'evidence_locker'];
const EVIDENCE = {
  cashCents: 1250,
  tickets: 80,
  wallets: [{ id: 'wallet_1_0', cashCents: 500 }, { id: 'wallet_1_1', cashCents: 300 }],
};

function setup(seen = false) {
  let state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
  state = { ...state, security: { ...state.security, evidence: EVIDENCE } };
  const actions: Action[] = [];
  const toasts: string[] = [];
  const sound = { playCoinInsert: vi.fn(), playWrong: vi.fn() };
  const witnessed = vi.fn(() => seen);
  const alertGuards = vi.fn();
  const wing = new StaffWingActions({
    getState: () => state,
    dispatch: (action) => {
      actions.push(action);
      state = dispatch(state, action, () => 0);
    },
    witnessed,
    alertGuards,
    toast: (message) => toasts.push(message),
    sound,
  });
  return {
    wing, actions, toasts, sound, witnessed, alertGuards,
    get state() { return state; },
    set state(next: GameState) { state = next; },
    get me() { return state.players[P]; },
    patch(change: Partial<PlayerState>) {
      state = { ...state, players: { ...state.players, [P]: { ...state.players[P], ...change } } };
    },
    press: (id: WingHoldId) => wing.start(id),
    /** Runs `seconds` of 60 Hz frames at `at`, or `off` metres straight back from the prop's stand. */
    hold(id: WingHoldId, seconds: number, { held = true, off = 0, at }: { held?: boolean; off?: number; at?: XZ } = {}) {
      const { stand } = WING_HOLD_SPOTS[id];
      const player = at ?? { ...stand, z: stand.z + off };
      for (let i = Math.round(seconds * 60); i > 0; i--) wing.update(1 / 60, player, held);
    },
  };
}

describe('StaffWingActions', () => {
  it('holds only at the four props, each where the layout has it', () => {
    expect(IDS.every(isWingHoldId)).toBe(true);
    expect(['office_safe', 'stockroom_boxes', 'cabinet_0', 'toString'].some(isWingHoldId)).toBe(false);
    expect(WING_HOLD_SPOTS).toEqual({
      office_desk_drawer: OFFICE_DESK_DRAWER,
      stockroom_ticket_crate: STOCKROOM_TICKET_CRATE,
      stockroom_disguise_crate: STOCKROOM_DISGUISE_CRATE,
      evidence_locker: EVIDENCE_LOCKER,
    });
  });

  it('a 2 s hold completes once and dispatches the take', () => {
    const disguise = DISGUISES.trench_coat.name;
    const cases = [
      ['office_desk_drawer', { type: 'DESK_DRAWER_TAKE' }, 'Took a Technician Override Card.'],
      ['stockroom_ticket_crate', { type: 'STOCKROOM_TAKE', choice: 'tickets' }, 'Took 150 tickets from the prize cage.'],
      ['stockroom_disguise_crate', { type: 'STOCKROOM_TAKE', choice: 'disguise' }, `Took a new outfit: ${disguise}.`],
      ['evidence_locker', { type: 'EVIDENCE_TAKE' }, 'Took back the evidence: $12.50, 80 tickets, 2 wallets.'],
    ] as const;
    for (const [id, action, toast] of cases) {
      const t = setup();
      const before = t.state;
      t.press(id);
      expect(t.wing.active, id).toBe(id);
      t.hold(id, WING_HOLD_SECONDS / 2);
      expect(t.wing.progress, id).toBeCloseTo(0.5, 5);
      t.hold(id, WING_HOLD_SECONDS / 2 - 0.05);
      expect([t.actions, t.state], id).toEqual([[], before]);
      // The key stays down long after.
      t.hold(id, 5);
      expect(t.actions, id).toEqual([{ ...action, playerId: P, witnessed: false }]);
      expect(t.toasts, id).toEqual([toast]);
      expect(t.sound.playCoinInsert, id).toHaveBeenCalledTimes(1);
      expect([t.wing.active, t.wing.progress], id).toEqual([null, 0]);
      expect(t.alertGuards, id).not.toHaveBeenCalled();
      const was = before.players[P];
      if (id === 'office_desk_drawer') expect(t.me.staff.overrideCards).toBe(was.staff.overrideCards + 1);
      if (id === 'stockroom_ticket_crate') expect(t.state.tickets).toBe(before.tickets + STOCKROOM_TICKETS);
      if (id === 'stockroom_disguise_crate') expect(t.me.wardrobe.unlocked).toEqual([...was.wardrobe.unlocked, 'trench_coat']);
      if (id === 'evidence_locker') {
        expect(t.me.cashCents).toBe(was.cashCents + EVIDENCE.cashCents);
        expect(t.me.pockets.wallets).toEqual(EVIDENCE.wallets);
      }
    }
  });

  it('letting go, walking 1.2 m away or cancel() takes nothing', () => {
    const id = 'office_desk_drawer';
    const breaks: Record<string, (t: ReturnType<typeof setup>) => void> = {
      'let go': (t) => t.hold(id, 1 / 60, { held: false }),
      'walked away': (t) => t.hold(id, 1 / 60, { off: WING_HOLD_RANGE_M + 0.01 }),
      cancelled: (t) => t.wing.cancel(),
    };
    for (const [name, stop] of Object.entries(breaks)) {
      const t = setup();
      t.press(id);
      t.hold(id, WING_HOLD_SECONDS - 0.1, { off: WING_HOLD_RANGE_M - 0.01 });
      expect(t.wing.progress, name).toBeCloseTo(0.95, 5);
      stop(t);
      expect([t.wing.active, t.wing.progress], name).toEqual([null, 0]);
      // Back again with the key down: only a new press starts over, from nothing.
      t.hold(id, 5);
      expect([t.actions, t.toasts], name).toEqual([[], []]);
      t.press(id);
      t.hold(id, WING_HOLD_SECONDS - 0.1);
      expect(t.actions, name).toEqual([]);
      t.hold(id, 0.2);
      expect(t.actions, name).toHaveLength(1);
    }
  });

  it('right against the prop is in reach, however far from its stand', () => {
    const spots: [WingHoldId, XZ][] = [
      ['evidence_locker', { x: 14.88, z: -22.6 }],
      ['stockroom_disguise_crate', { x: -5, z: 11.3, floor: -1 }],
      ['stockroom_ticket_crate', { x: -5.7, z: 11.3, floor: -1 }],
      ['office_desk_drawer', { x: -23.8, z: -28.7 }],
    ];
    for (const [id, at] of spots) {
      // Started there, and drifted there from the stand.
      for (const first of [at, undefined]) {
        const t = setup();
        t.press(id);
        t.hold(id, WING_HOLD_SECONDS / 2, { at: first });
        t.hold(id, WING_HOLD_SECONDS / 2 + 0.05, { at });
        expect(t.actions, id).toHaveLength(1);
        expect(t.toasts, id).toEqual([expect.stringMatching(/^Took /)]);
      }
      // 1.2 m from the prop's East side is the limit, level with its middle and off its corner.
      const { x, z, floor, w, d, stand } = WING_HOLD_SPOTS[id];
      const [east, back] = [x + w / 2, z - d / 2];
      const far = Math.SQRT1_2 * WING_HOLD_RANGE_M;
      for (const past of [-0.01, 0.01]) {
        for (const edge of [{ x: east + WING_HOLD_RANGE_M + past, z, floor }, { x: east + far + past, z: back - far - past, floor }]) {
          expect(Math.hypot(edge.x - stand.x, edge.z - stand.z), id).toBeGreaterThan(WING_HOLD_RANGE_M);
          const t = setup();
          t.press(id);
          t.hold(id, 0.5, { at: edge });
          expect(t.toasts, id).toEqual(past > 0 ? ['Step closer.'] : []);
          expect(t.wing.active, id).toBe(past > 0 ? null : id);
        }
      }
    }
  });

  it('the evidence toast counts what came back, one or none of it included', () => {
    const t = setup();
    t.state = { ...t.state, security: { ...t.state.security, evidence: { cashCents: 1250, tickets: 1, wallets: [] } } };
    t.press('evidence_locker');
    t.hold('evidence_locker', 2.1);
    expect(t.toasts).toEqual(['Took back the evidence: $12.50, 1 ticket, 0 wallets.']);
  });

  it('a new outfit that cannot be named still reads properly', () => {
    let state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
    const toasts: string[] = [];
    const wing = new StaffWingActions({
      getState: () => state,
      dispatch: () => { state = { ...state }; },
      witnessed: () => false,
      alertGuards: vi.fn(),
      toast: (message) => toasts.push(message),
      sound: { playCoinInsert: vi.fn(), playWrong: vi.fn() },
    });
    wing.start('stockroom_disguise_crate');
    wing.update(WING_HOLD_SECONDS, STOCKROOM_DISGUISE_CRATE.stand, true);
    expect(toasts).toEqual(['Took a new outfit.']);
  });

  it('a press from out of reach says so and holds nothing', () => {
    const t = setup();
    t.press('evidence_locker');
    t.hold('evidence_locker', 3, { off: WING_HOLD_RANGE_M + 0.01 });
    expect(t.toasts).toEqual(['Step closer.']);
    expect(t.sound.playWrong).toHaveBeenCalledTimes(1);
    expect([t.wing.active, t.actions]).toEqual([null, []]);
  });

  it('witnessed is sampled at completion', () => {
    const texts: Record<WingHoldId, string> = {
      office_desk_drawer: 'Took a Technician Override Card',
      stockroom_ticket_crate: 'Took 150 tickets from the prize cage',
      stockroom_disguise_crate: `Took a new outfit: ${DISGUISES.trench_coat.name}`,
      evidence_locker: 'Took back the evidence: $12.50, 80 tickets, 2 wallets',
    };
    for (const id of IDS) {
      const t = setup();
      t.press(id);
      t.hold(id, WING_HOLD_SECONDS - 0.05);
      expect(t.witnessed, id).not.toHaveBeenCalled();
      // Asked once, and before the take is made.
      t.witnessed.mockImplementation(() => {
        expect(t.actions, id).toEqual([]);
        return true;
      });
      t.hold(id, 1);
      expect(t.witnessed, id).toHaveBeenCalledTimes(1);
      expect(t.actions, id).toEqual([expect.objectContaining({ witnessed: true })]);
      expect(t.me.wardrobe.wantedOutfitsThisShift, id).toContain(t.me.wardrobe.equipped);
      expect(t.toasts, id).toEqual([texts[id] + SEEN_SUFFIX]);
      expect(t.alertGuards, id).toHaveBeenCalledTimes(1);
    }
    // Seen only while the hold filled: nobody sees the take itself.
    const t = setup(true);
    t.press('office_desk_drawer');
    t.hold('office_desk_drawer', 1);
    t.witnessed.mockReturnValue(false);
    t.hold('office_desk_drawer', 1.1);
    expect(t.toasts).toEqual(['Took a Technician Override Card.']);
    expect(t.alertGuards).not.toHaveBeenCalled();
  });

  it('the disguise crate at the carry limit shows the refusal and starts no hold', () => {
    const t = setup();
    t.patch({ wardrobe: { ...t.me.wardrobe, unlocked: ['default', 'trench_coat', 'neon_shades'] } });
    t.press('stockroom_disguise_crate');
    expect(t.wing.active).toBeNull();
    expect(t.toasts).toEqual([DISGUISE_CARRY_REFUSAL]);
    expect(t.sound.playWrong).toHaveBeenCalledTimes(1);
    t.hold('stockroom_disguise_crate', 3);
    expect(t.actions).toEqual([]);
    // The tickets are still there.
    t.press('stockroom_ticket_crate');
    t.hold('stockroom_ticket_crate', 2.1);
    expect(t.toasts[1]).toBe('Took 150 tickets from the prize cage.');
  });

  it('what is already taken or empty says so and starts no hold', () => {
    const t = setup();
    t.state = { ...t.state, security: {
      ...t.state.security, drawerTaken: true, stockroomTaken: true, evidence: { cashCents: 0, tickets: 0, wallets: [] },
    } };
    for (const id of IDS) {
      t.press(id);
      expect(t.wing.active, id).toBeNull();
      t.hold(id, 3);
    }
    expect(t.toasts).toEqual([
      'Desk drawer (empty)',
      'Prize cage already raided this shift',
      'Prize cage already raided this shift',
      'Evidence locker (empty)',
    ]);
    expect(t.sound.playWrong).toHaveBeenCalledTimes(IDS.length);
    expect(t.actions).toEqual([]);
  });

  it('the hold ends at shift end, restart and a shakedown start', () => {
    const id = 'evidence_locker';
    const ends: Record<string, (t: ReturnType<typeof setup>) => void> = {
      'shift end': (t) => { t.state = { ...t.state, phase: 'report' }; },
      restart: (t) => { t.state = dispatch(t.state, { type: 'START_RUN' }, () => 0.5); },
      shakedown: (t) => {
        t.state = dispatch(t.state, { type: 'MARK_OUTFIT_WANTED', playerId: P });
        t.state = dispatch(t.state, { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId: P });
        expect(t.me.crime.shakedownActive).toBe(true);
      },
    };
    for (const [name, end] of Object.entries(ends)) {
      const t = setup();
      t.press(id);
      t.hold(id, WING_HOLD_SECONDS - 0.05);
      end(t);
      t.hold(id, 1 / 60);
      expect([t.wing.active, t.wing.progress], name).toEqual([null, 0]);
      // Neither the key still down nor a new press does anything, not even say why.
      t.press(id);
      t.hold(id, 5);
      expect([t.wing.active, t.actions, t.toasts], name).toEqual([null, [], []]);
      expect(t.sound.playWrong, name).not.toHaveBeenCalled();
    }
  });
});
