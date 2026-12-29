import * as THREE from 'three';
import { DEFAULT_KEY_BINDINGS } from '../../src/ui/keybinds';
import type { XZ } from '../../src/world/crowd';
import { SOUTH_STAIRS, STAIRS, WEST_STAIRS, groundY } from '../../src/world/floors';
import type { PhysicsWorld } from '../../src/world/physics';
import { ArcadeWorld } from '../../src/world/scene';
import { realPhysics, type buildArcade } from './buildArcade';

/** From before the door of the South stairs to their foot, and on into the corridor. */
export const WAY_DOWN: readonly XZ[] = [SOUTH_STAIRS.top, ...SOUTH_STAIRS.via, SOUTH_STAIRS.bottom];
/** And from the staff hallway down the West stairs. */
export const WAY_DOWN_WEST: readonly XZ[] = [WEST_STAIRS.top, ...WEST_STAIRS.via, WEST_STAIRS.bottom];

const gap = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** Not in a `buildWorld` arcade: Rapier's clock is lost without the real `window`. The player's own body and movement against the built arcade's colliders, with both stairs' doors open. */
export async function walker(arcade: Pick<Awaited<ReturnType<typeof buildArcade>>, 'staticBoxes' | 'doors'>) {
  const { physics, setDoorCollider } = await realPhysics(arcade.staticBoxes);
  for (const door of STAIRS.flatMap(({ well }) => well?.doors ?? [])) setDoorCollider(arcade.doors.get(door.id), false);
  const keys = new Set<string>();
  const player: {
    yaw: number; grounded: boolean; verticalVelocity: number; stamina: { value: number; exhausted: boolean };
    camera: THREE.Camera; updateMovement(dt: number): void;
  } = Object.assign(Object.create(ArcadeWorld.prototype), {
    physics, keys, keyBindings: DEFAULT_KEY_BINDINGS, yaw: 0, pitch: 0, camera: new THREE.PerspectiveCamera(),
    grounded: true, verticalVelocity: 0, stamina: { value: 1, exhausted: false }, desiredDelta: new THREE.Vector3(),
  });
  const put = (at: XZ) => {
    physics.setPlayerPosition(at.x, groundY(at), at.z);
    Object.assign(player, { grounded: true, verticalVelocity: 0 });
  };
  /** One frame towards `to`; `held` keys besides W. */
  const step = (to: XZ, dt: number, ...held: string[]) => {
    const at = physics.getPlayerPosition();
    player.yaw = Math.atan2(at.x - to.x, at.z - to.z);
    player.stamina.value = 1;
    keys.clear();
    for (const key of ['KeyW', ...held]) keys.add(key);
    player.updateMovement(dt);
    return physics.getPlayerPosition();
  };
  /** Along the points, each reached to 0.25 m, or half a sprinter's step; `each` sees every frame. Where he got stuck, or null. */
  const walk = (points: readonly XZ[], dt: number, each: (feet: THREE.Vector3) => readonly string[] | void = () => {}): string | null => {
    let held: readonly string[] = [];
    for (const to of points) {
      for (let t = 0; gap(physics.getPlayerPosition(), to) > Math.max(0.25, 4 * dt); t += dt) {
        const feet = physics.getPlayerPosition();
        if (t > 12) return `stands at ${feet.x.toFixed(2)}, ${feet.y.toFixed(2)}, ${feet.z.toFixed(2)} on the way to ${to.x}, ${to.z}`;
        held = each(step(to, dt, ...held)) ?? [];
      }
    }
    return null;
  };
  return { physics: physics as PhysicsWorld, setDoorCollider, player, put, step, walk };
}
