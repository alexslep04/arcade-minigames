import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createInitialState } from '../../src/sim/engine';
import { areaAt } from '../../src/world/doorRegistry';
import { MANAGER_OFFICE_BOUNDS, OFFICE_DESK } from '../../src/world/staffWingLayout';
import { DT, HIDDEN, guardArcade } from './guardArcade';

/**
 * V4F: while a room's door swings, a guard can get into none of it. Sent after a player seen where
 * he can't walk to, he tries the room again until he can, and doesn't just look round outside it.
 */
describe('a player seen where no guard can walk, while the door of the room swings (V4F)', () => {
  let arcade: Awaited<ReturnType<typeof guardArcade>>;
  beforeAll(async () => { arcade = await guardArcade({ x: 0, z: 0 }); });
  const state = createInitialState(() => 0.5);
  const OUTSIDE = { x: -22.9, z: -24.5 };
  const settle = (seconds: number) => {
    for (let i = 0; i < seconds / DT; i++) arcade.world.update(DT, state);
  };
  beforeEach(() => {
    const { guards, world } = arcade;
    guards.reset(1);
    (guards.getAgents() as unknown[]).splice(1);
    world.closeStaffDoors();
    settle(1);
  });

  it.each([
    ['on the desk', { x: OFFICE_DESK.x, z: OFFICE_DESK.z }],
    ['in the corner', { x: MANAGER_OFFICE_BOUNDS.minX + 0.1, z: MANAGER_OFFICE_BOUNDS.minZ + 0.1 }],
  ])('%s: the guard searches the room', (_, spot) => {
    const { guards, world, interactables, nodes } = arcade;
    const guard = guards.getAgents()[0];
    expect(areaAt(spot)?.id).toBe('manager_office');
    expect(nodes.some((n) => interactables.canWalk(n, spot))).toBe(false);
    Object.assign(guard, { ...OUTSIDE, yaw: 0 });
    // Somebody else has just opened the door.
    world.toggleDoor('office_door');
    settle(DT * 2);
    guards.investigateAt(spot, 1);
    expect(guard.areaSearch).toBeNull(); // none of it can be reached
    expect(guard.missedArea?.area.id).toBe('manager_office');
    const looked = new Set<number>();
    for (let i = 0; i < 30 / DT && guard.mode === 'investigating'; i++) {
      const from = { x: guard.x, z: guard.z };
      guards.update(DT, HIDDEN, true);
      expect(interactables.canWalk(from, guard)).toBe(true);
      world.updateOuterDoorTraffic([], { x: 0, z: 0 }, [guard], DT);
      world.update(DT, state);
      if (guard.areaSearch?.points.some((p) => new THREE.Vector2(p.x - guard.x, p.z - guard.z).length() < 1e-6)) {
        looked.add(guard.areaSearch.at);
      }
    }
    expect(guard.mode).toBe('patrolling');
    expect([...looked].sort()).toEqual([0, 1]);
  });
});
