import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { AssetRegistry } from '../../src/world/assets';
import { InteractableManager } from '../../src/world/interactables';
import { SecurityGuardManager, TAIL_DISTANCE_M, TAIL_GUARD_ID, type GuardDoorControl } from '../../src/world/securityGuards';

/** V7: what the guards tell whoever sends them (`near`), being sent (`send`), and a player who is hidden. */
const assets = { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry;
const DT = 1 / 32;
const eye = (z: number, x = 0) => new THREE.Vector3(x, 1.65, z);
const FAR = eye(1000);

/** A long open floor; the guard looked at stands at its North end, looking South along it. */
async function open(control: Partial<GuardDoorControl> = {}, tail = false) {
  const nodes = [0, 6, 12, 18].map((z, i) => ({ x: 0, z, neighbors: [i - 1, i + 1].filter((j) => j >= 0 && j < 4) }));
  const caught = vi.fn();
  const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, new InteractableManager(), caught, undefined,
    { canOpen: () => true, isOpen: () => true, open: () => {}, ...control }, () => 0);
  guards.reset(1, { tail });
  const all = guards.getAgents();
  const guard = (tail ? all.find((g) => g.id === TAIL_GUARD_ID) : all[0])!;
  all.filter((g) => g !== guard).forEach((g, i) => Object.assign(g, { x: 1000 + 10 * i, z: -1000 }));
  Object.assign(guard, { x: 0, z: 0, yaw: 0 });
  const run = (seconds: number, at: THREE.Vector3, wanted: boolean, each: () => void = () => {}) => {
    for (let t = 0; t < seconds; t += DT) {
      guards.update(DT, at, wanted);
      each();
    }
  };
  const me = () => guards.near().find(({ id }) => id === guard.id)!;
  return { guards, guard, caught, run, me };
}

describe('what a guard is asked and told (V7)', () => {
  it('tells how long ago he saw the player, wanted or not, and whether he is after him', async () => {
    const { run, me, guards } = await open();
    expect(me()).toMatchObject({ after: false, sinceSeen: null });
    run(DT, eye(5), false);
    expect(me()).toMatchObject({ after: false, sinceSeen: 0 });
    run(1, FAR, false);
    expect(me().sinceSeen).toBeCloseTo(1, 1);
    guards.reset(1);
    expect(guards.near().every(({ sinceSeen, after }) => sinceSeen === null && !after)).toBe(true);
  });

  it('is after him while he chases him, and while he looks for him', async () => {
    const { run, me, guard } = await open();
    run(0.2, eye(9), true);
    expect([guard.mode, me().after]).toEqual(['pursuing', true]);
    run(0.2, FAR, true);
    expect([guard.mode, me().after]).toEqual(['investigating', true]);
  });

  it('sent, he runs there, faces the way he is told, and goes back on his round when it is over', async () => {
    const { run, guards, guard } = await open();
    const to = { x: 1, z: 15, yaw: 2 };
    expect(guards.send(guard.id, to, 5)).toBe(true);
    let there = 0;
    let turned = Infinity;
    let left = Infinity;
    let t = 0;
    run(12, FAR, true, () => {
      t += DT;
      if (Math.hypot(guard.x - to.x, guard.z - to.z) < 1e-6) {
        there ||= t;
        if (Math.abs(guard.yaw - to.yaw) < 1e-6) turned = Math.min(turned, t);
      }
      if (guard.mode === 'patrolling') left = Math.min(left, t);
    });
    expect(there).toBeGreaterThan(2);
    expect(there).toBeLessThan(3.5);
    expect(turned - there).toBeLessThan(1.5);
    expect(left - there).toBeGreaterThan(4.8);
    expect(left - there).toBeLessThan(5.2);
  });

  it('sees the player there as ever, and drops his post for him', async () => {
    const { run, guards, guard, caught } = await open();
    guards.send(guard.id, { x: 0, z: 6, yaw: 0 }, 20);
    run(3, FAR, true);
    run(3, eye(11), true);
    expect(caught).toHaveBeenCalled();
    expect([guard.mode, guard.postYaw]).toEqual(['pursuing', null]);
    // And an ordinary report after it has him look round again.
    guards.send(guard.id, { x: 0, z: 6, yaw: 0 }, 20);
    guards.investigateAt({ x: 0, z: 12 }, 3);
    run(3, FAR, true);
    expect(guard.postYaw).toBeNull();
  });

  it('neither an escort nor a stranger can be sent, and an escort is not near', async () => {
    const { guards, guard } = await open();
    expect(guards.send('nobody', { x: 0, z: 6, yaw: 0 }, 1)).toBe(false);
    guards.beginEscort(guard.id);
    expect(guards.send(guard.id, { x: 0, z: 6, yaw: 0 }, 1)).toBe(false);
    expect(guard.mode).toBe('escorting');
    expect(guards.near().some(({ id }) => id === guard.id)).toBe(false);
  });

  it('nobody sees or catches a hidden player, right beside him or not', async () => {
    let hidden = true;
    const { run, guard, caught, me, guards } = await open({ playerHidden: () => hidden });
    run(2, eye(0.8), true, () => {
      Object.assign(guard, { x: 0, z: 0, yaw: 0 });
      expect(guards.hasLineOfSight(eye(0.8))).toBe(false);
    });
    expect([caught.mock.calls.length, me().after, me().sinceSeen]).toEqual([0, false, null]);
    hidden = false;
    run(1, eye(0.8), true);
    expect(caught).toHaveBeenCalled();
  });

  it('his tail knows only where he was before he hid', async () => {
    let hidden = false;
    const { run, guard } = await open({ playerHidden: () => hidden }, true);
    run(4, eye(9), false);
    const { z } = guard;
    expect(z).toBeGreaterThan(9 - TAIL_DISTANCE_M[1] - 0.1);
    hidden = true;
    run(4, eye(18), false);
    expect(guard.z).toBeLessThan(9);
    hidden = false;
    run(6, eye(18), false);
    expect(guard.z).toBeGreaterThan(9);
  });

  it('sets no foot where nobody lets him', async () => {
    const { run, guard, guards, caught } = await open({ keepsOut: ({ z }) => z > 8 });
    run(4, eye(10), true, () => expect(guard.z).toBeLessThanOrEqual(8));
    expect(guard.z).toBeGreaterThan(5);
    expect(caught).not.toHaveBeenCalled();
    guards.send(guard.id, { x: 0, z: 12, yaw: 0 }, 1);
    run(4, FAR, true, () => expect(guard.z).toBeLessThanOrEqual(8));
  });
});
