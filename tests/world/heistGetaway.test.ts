import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEED_ALERT_SECONDS, DeedAlert, VAULT_NOISE_RANGE_M } from '../../src/heistFlow';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import { DEFAULT_KEY_BINDINGS } from '../../src/ui/keybinds';
import { areaAt, areaSpec } from '../../src/world/doorRegistry';
import { placeOfFeet } from '../../src/world/floors';
import { MAINTENANCE_ROOM_BOUNDS } from '../../src/world/maintenanceCloset';
import { ArcadeWorld, MANAGER_BOOTH_BOUNDS } from '../../src/world/scene';
import { VAULT_SEARCH_POINT } from '../../src/world/vaultLayout';
import { realPhysics } from './buildArcade';
import { DT, HIDDEN, guardArcade } from './guardArcade';

type Point = { x: number; z: number };

/** V5D: a noise at the vault's dials, and the front entrance, in the real arcade. */
describe('the heist in the arcade (V5D)', () => {
  let arcade: Awaited<ReturnType<typeof guardArcade>>;
  beforeAll(async () => { arcade = await guardArcade({ x: 26, z: 0 }); }, 60_000);
  afterAll(() => arcade.guards.dispose());

  const shift = (deed: GameState['heist']['deed'] = 'hands'): GameState => {
    const base = createInitialState(() => 0.5);
    return { ...base, phase: 'shift', heist: { ...base.heist, deed } };
  };
  const aim = (from: Point, to: THREE.Vector3, state: GameState) => {
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(from.x, 1.65, from.z);
    camera.lookAt(to);
    camera.updateMatrixWorld(true);
    return arcade.interactables.update(camera, state, P);
  };
  const DOORS = new THREE.Vector3(-1, 1.6, -22.82);

  it('a noise is heard through the shut doors: the guard opens both and checks the vault', () => {
    const { guards, guard, world, opened, search } = arcade;
    world.closeStaffDoors();
    opened.length = 0;
    Object.assign(guard, { x: 26, z: 0 });
    expect(guards.hearNoise(VAULT_SEARCH_POINT, VAULT_NOISE_RANGE_M)).toBe(guard.id);
    const { searchPoints } = areaSpec('vault');
    expect(search(searchPoints).looked).toEqual([0]);
    expect(opened).toEqual(expect.arrayContaining(['vault_lobby_door', 'vault_door']));
    // Then he goes back to his patrol, by himself.
    expect(guard.mode).toBe('patrolling');
    for (let i = 0; i < 40 / DT && areaAt(guard); i++) arcade.step(HIDDEN, false); // over the stairs now
    expect(areaAt(guard)).toBeNull();
  });

  it('is not heard on the far side of the casino', () => {
    const { guards, guard } = arcade;
    Object.assign(guard, { x: 0, z: 0, floor: 0 });
    expect(guards.pathDistance(VAULT_SEARCH_POINT, guard)).toBeGreaterThan(VAULT_NOISE_RANGE_M);
    expect(guards.hearNoise(VAULT_SEARCH_POINT, VAULT_NOISE_RANGE_M)).toBeNull();
    expect(guard.mode).toBe('patrolling');
  });

  it('told every 10 s where the player is, a guard who lost him comes for him again', () => {
    const { guards, guard, caught, step, world } = arcade;
    guards.clearPursuit();
    world.closeStaffDoors();
    caught.mockClear();
    Object.assign(guard, { x: 26, z: 6.6, floor: 0 });
    const alert = new DeedAlert();
    const spot = new THREE.Vector3(-1, 1.65, -20);
    // He was last told of the vault, and finds nobody in it.
    guards.raiseAlarm({ x: 33.5, z: 6.5, floor: -1 });
    let t = 0;
    let calls = 0;
    while (t < 3 * DEED_ALERT_SECONDS && !caught.mock.calls.length) {
      step(spot, true);
      t += DT;
      if (!alert.step(DT, true)) continue;
      calls++;
      guards.raiseAlarm(placeOfFeet(spot));
    }
    expect(calls).toBeGreaterThan(0);
    expect(caught).toHaveBeenCalled();
    guards.endEscort();
    guards.clearPursuit();
  });

  it('the front entrance has a prompt only while the deed is in hand, from anywhere in reach before its doors', () => {
    for (const x of [-2.8, -1, 0.8]) {
      for (const z of [-22, -21, -20.2]) {
        const from = { x, z };
        const at = DOORS.clone().setX(x);
        expect(aim(from, at, shift()), `${x}, ${z}`)
          .toEqual({ id: 'front_entrance', prompt: '[E] Walk out with the deed', actionable: true });
        for (const state of [shift('vault'), shift('gone'), { ...shift(), phase: 'pre_shift' as const }, { ...shift(), phase: 'report' as const }]) {
          expect(aim(from, at, state)).toBeNull();
        }
      }
    }
    // Out of reach.
    expect(aim({ x: -1, z: -18 }, DOORS, shift())).toBeNull();
    // Nor through the wall from the maintenance room, the one place behind it.
    const { minX, maxX, minZ, maxZ } = MAINTENANCE_ROOM_BOUNDS;
    let stood = 0;
    for (let x = minX + 0.4; x < maxX; x += 0.4) {
      for (let z = minZ + 0.4; z < maxZ; z += 0.4) {
        if (arcade.world.getStaticFloor().blockedDisc(x, z, 0.3)) continue;
        stood++;
        for (const target of [-3.2, -2, -1]) {
          expect(aim({ x, z }, DOORS.clone().setX(target), shift())?.id, `${x}, ${z}`).not.toBe('front_entrance');
        }
      }
    }
    expect(stood).toBeGreaterThan(20);
  });

  it("the manager's clock-out and the entrance never answer for one another", () => {
    const { managerX, managerZ, minZ } = MANAGER_BOOTH_BOUNDS;
    const counter = { x: managerX, z: minZ - 1 };
    expect(aim(counter, new THREE.Vector3(managerX, 1.3, managerZ), shift())?.id).toBe('manager');
    // From the counter the doors are too far off, whichever way he looks at them.
    for (const x of [-3.3, -2, -1]) expect(aim(counter, DOORS.clone().setX(x), shift())?.id).not.toBe('front_entrance');
  });

  it('the player gets there on foot from the hall', async () => {
    const { physics } = await realPhysics(arcade.staticBoxes);
    const player = Object.assign(Object.create(ArcadeWorld.prototype), {
      physics, keys: new Set(['KeyW']), keyBindings: DEFAULT_KEY_BINDINGS, yaw: 0, pitch: 0,
      camera: new THREE.PerspectiveCamera(), grounded: true, verticalVelocity: 0,
      stamina: { value: 1, exhausted: false }, desiredDelta: new THREE.Vector3(),
    }) as { updateMovement(dt: number): void };
    for (const x of [-3, -1, 1]) {
      physics.setPlayerPosition(x, 0, -11);
      for (let i = 0; i < 4 * 60; i++) player.updateMovement(1 / 60);
      const at = physics.getPlayerPosition();
      expect(at.z, `${x}`).toBeLessThan(-22);
      expect(aim(at, DOORS.clone().setX(x), shift())?.id).toBe('front_entrance');
    }
    physics.dispose();
  });
});
