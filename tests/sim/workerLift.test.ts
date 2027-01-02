import { describe, expect, it, vi } from 'vitest';
import { PickpocketMinigame } from '../../src/minigames/pickpocket';
import { LOCAL_PLAYER_ID, WORKER_CASH_DOLLARS } from '../../src/sim/config';
import { guardBarZones, workerBarZones } from '../../src/sim/crime';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { canEnterLockedRoom } from '../../src/sim/staffWing';
import type { Action, GameState, PlayerState, SecurityKey } from '../../src/sim/types';
import {
  choosePickpocketTarget, pickpocketPrompt, pickpocketTargetEmpty, SEEN_SUFFIX, WORKER_LIFTED_PROMPT, workerLiftOutcome,
} from '../../src/stealthFlow';
import { buildFenceView } from '../../src/ui/fenceModel';
import { securityKeyLabel } from '../../src/ui/inventoryModel';
import { buildLockerView } from '../../src/ui/lockerModel';
import { mockSound } from '../minigames/sfxHarness';
import { createContainer } from '../ui/mockDom';

const P = LOCAL_PLAYER_ID;
const me = (s: GameState): PlayerState => s.players[P];
const shift = (): GameState => ({ ...createInitialState(() => 0.5), phase: 'shift' });
const withKeys = (s: GameState, ...securityKeys: SecurityKey[]): GameState =>
  ({ ...s, players: { ...s.players, [P]: { ...me(s), pockets: { ...me(s).pockets, securityKeys } } } });
type Lift = Extract<Action, { type: 'PICKPOCKET_WORKER' }>;
const lift = (s: GameState, loot: Lift['loot'], workerId = 'worker_0', witnessed = false, rng = () => 0.5) =>
  dispatch(s, { type: 'PICKPOCKET_WORKER', playerId: P, workerId, loot, witnessed }, rng);

describe('lifting from a maintenance worker', () => {
  it('his bar has a keycard and cash, and his keycard is easier than a guard\'s', () => {
    const width = (zones: { end: number; loot: string }[], loot: string) => {
      const i = zones.findIndex((zone) => zone.loot === loot);
      return zones[i].end - zones[i - 1].end;
    };
    for (const level of [0, 1, 2, 3]) {
      const zones = workerBarZones(level);
      expect(zones.map(({ loot }) => loot)).toEqual(['bust', 'keycard', 'bust', 'cash', 'bust']);
      expect(zones.at(-1)!.end).toBeCloseTo(100);
      expect(zones[0].end).toBeGreaterThan(0);
      expect(width(zones, 'keycard')).toBeGreaterThan(width(guardBarZones(level), 'keycard'));
    }
  });

  it('takes a maintenance keycard, or cash that counts as stolen; once a worker and shift', () => {
    const carded = lift(shift(), 'keycard');
    expect(me(carded).pockets.securityKeys).toEqual([{ shift: 1, maintenance: true }]);
    expect(me(carded).wardrobe.wantedOutfitsThisShift).toEqual([]);
    expect(lift(carded, 'cash')).toBe(carded);
    const paid = lift(carded, 'cash', 'worker_1');
    const cents = me(paid).cashCents - me(carded).cashCents;
    expect(cents).toBeGreaterThanOrEqual(100 * WORKER_CASH_DOLLARS[0]);
    expect(cents).toBeLessThanOrEqual(100 * WORKER_CASH_DOLLARS[1]);
    expect(me(paid).crime.stolenCashCents).toBe(cents);
  });

  it('a miss or a witness marks the outfit wanted; only between shifts nothing happens', () => {
    for (const state of [lift(shift(), 'bust'), lift(shift(), 'keycard', 'worker_0', true)]) {
      expect(me(state).wardrobe.wantedOutfitsThisShift).toEqual([me(state).wardrobe.equipped]);
    }
    expect(me(lift(shift(), 'bust')).pockets.securityKeys).toEqual([]);
    const before = createInitialState(() => 0.5);
    expect(lift(before, 'keycard')).toBe(before);
  });

  it('his keycard opens the electrical room alone, this shift; a guard\'s all the others', () => {
    const rooms = ['security_room', 'manager_office', 'electrical_room', 'vault_lobby'] as const;
    const open = (...keys: SecurityKey[]) => rooms.filter((room) => canEnterLockedRoom(withKeys(shift(), ...keys), P, room));
    expect(open({ shift: 1, maintenance: true })).toEqual(['electrical_room']);
    expect(open({ shift: 1 })).toEqual(['security_room', 'manager_office', 'vault_lobby']);
    expect(open({ shift: 1 }, { shift: 1, maintenance: true })).toEqual([...rooms]);
    expect(open({ shift: 0, maintenance: true })).toEqual([]);
  });

  it('the two cards are told apart in the pockets, the locker and Dez\'s window', () => {
    expect(securityKeyLabel({ shift: 2, maintenance: true }, 2)).toBe('Maintenance Keycard (valid)');
    const both = withKeys(shift(), { shift: 1 }, { shift: 1, maintenance: true });
    const label = 'Maintenance Keycard (valid)';
    const sell = buildFenceView(both, P, false).sell.find((deal) => deal.label === label)!;
    const sold = dispatch(both, { ...sell.action, playerId: P, guardSees: false } as Action);
    expect(me(sold).pockets.securityKeys).toEqual([{ shift: 1 }]);
    const row = buildLockerView(both, P).carrying.find((r) => r.label === label)!;
    const stored = dispatch(both, { type: 'LOCKER_STORE', playerId: P, item: row.item } as Action);
    expect(me(stored).pockets.securityKeys).toEqual([{ shift: 1 }]);
    expect(me(stored).locker.securityKeys).toEqual([{ shift: 1, maintenance: true }]);
  });

  it('is aimed at like a guard, and says when he was tried', () => {
    const [customer, guard, worker] = [
      { id: 'customer_0', distracted: false, distance: 1.5 }, { id: 'guard_0', distance: 1.2 }, { id: 'worker_0', distance: 1 },
    ];
    const state = shift();
    expect(choosePickpocketTarget(state, customer, guard, worker)).toEqual({ kind: 'worker', id: 'worker_0', distracted: false, empty: false });
    expect(choosePickpocketTarget(state, null, null, worker)?.kind).toBe('worker');
    const tried = lift(state, 'bust');
    expect(pickpocketTargetEmpty(tried, 'worker', 'worker_0')).toBe(true);
    expect(choosePickpocketTarget(tried, customer, guard, worker)?.kind).toBe('guard');
    expect(pickpocketPrompt(false, true, 'worker')).toBe(WORKER_LIFTED_PROMPT);
  });

  it('says what was lifted; a miss calls Security but starts no shakedown', () => {
    expect(workerLiftOutcome('keycard', 0, false)).toEqual({ toast: 'Lifted a Maintenance Keycard. It opens the electrical room.', wanted: false });
    expect(workerLiftOutcome('keycard', 0, true)).toEqual({ toast: `Lifted a Maintenance Keycard${SEEN_SUFFIX}`, wanted: true });
    expect(workerLiftOutcome('cash', 500, false)).toEqual({ toast: 'Lifted $5.00 from the worker.', wanted: false });
    expect(workerLiftOutcome('bust', 0, false).wanted).toBe(true);
  });

  it('his lift is the same game, with his own title and legend', () => {
    const { doc, container } = createContainer();
    Object.assign(doc, { defaultView: new EventTarget() });
    new PickpocketMinigame(mockSound(), { target: { kind: 'worker', zones: workerBarZones(0) }, stickyFingersLevel: 0 }, vi.fn())
      .mount(container as unknown as HTMLElement);
    expect(container.textContent).toContain('Maintenance Worker');
    expect(container.textContent).toContain('Keycard · Cash');
    expect(container.textContent).not.toContain('Radio');
  });
});
