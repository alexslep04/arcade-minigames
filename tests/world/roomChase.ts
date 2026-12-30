import * as THREE from 'three';
import { expect } from 'vitest';
import { DEFAULT_KEY_BINDINGS } from '../../src/ui/keybinds';
import type { XZ } from '../../src/world/crowd';
import { DOOR_SPECS, type AreaId } from '../../src/world/doorRegistry';
import { EAST_STAIRS, FIRE_STAIRS, floorOf, groundY, placeOf, placeOfFeet } from '../../src/world/floors';
import type { PhysicsWorld } from '../../src/world/physics';
import { ArcadeWorld } from '../../src/world/scene';
import { GUARD_SIGHT_RANGE_M } from '../../src/world/securityGuards';
import { realPhysics } from './buildArcade';
import { VAULT_CORNER, VAULT_DOOR_FRONT } from '../../src/world/vaultLayout';
import { DOORS, DT, guardArcade, leaveOne } from './guardArcade';

/** One guard after one player in a room of the real arcade, the player with their real movement. */

/** In front of a room: before its door, or for a room off another one, before that one's. */
const OUTER_DOOR: Partial<Record<AreaId, string>> = {
  employee_restroom: 'employee_door',
  manager_office: 'staff_wing_door',
  vault: 'vault_lobby_door',
};
const gap = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);

/** The doors on the way into the room, outer one first: `inward` metres in from the middle of each. */
function wayIn(room: AreaId) {
  const own = DOOR_SPECS.find((door) => door.area === room)!.id;
  return [OUTER_DOOR[room], own].filter((id) => id !== undefined)
    .map((id) => DOORS.find(([door]) => door === id)!)
    .map(([, at, dir]): [XZ, XZ] => [at, dir])
    .map(([at, dir]) => (inward: number): XZ => ({ x: at.x + dir.x * inward, z: at.z + dir.z * inward, floor: floorOf(at) }));
}

/** From the head of the East stairs to a spot on the vault's side: down them, by the corner, and up the fire stairs as far as he goes. */
function wayBelow(spot: XZ): XZ[] {
  if (floorOf(spot) === 0 && spot.x > 29.34 && spot.z < -0.8) return spot.x > 34.3 ? [EAST_STAIRS.via[0]] : [];
  const foot = [...EAST_STAIRS.via, EAST_STAIRS.bottom];
  if (spot.x > 31.3 && spot.z < 1.5) return EAST_STAIRS.via.slice();
  if (spot.x > 28.3) return foot;
  const passage = [...foot, VAULT_CORNER];
  if (spot.z < 14 && floorOf(spot) === -1) return passage;
  const [last, first] = FIRE_STAIRS.via;
  if (spot.x > 15) return [...passage, FIRE_STAIRS.bottom, ...(spot.z > 17 ? [first] : [])];
  return [...passage, FIRE_STAIRS.bottom, first, last, ...(spot.z < 14 ? [FIRE_STAIRS.corner] : [])];
}

type HuntEnd = 'caught' | 'escaped';

export async function roomChase() {
  const arcade = await guardArcade({ x: 0, z: 0 });
  const { guards, guard, world, interactables, caught, step } = arcade;
  const real = await realPhysics(arcade.staticBoxes);
  const physics: PhysicsWorld = real.physics;
  arcade.physics.setColliderEnabled.mockImplementation((collider: { id: number }, on: boolean) =>
    real.setDoorCollider({ collider }, on));
  arcade.physics.getPlayerPosition.mockImplementation(() => physics.getPlayerPosition());
  const keys = new Set<string>();
  const player = Object.assign(Object.create(ArcadeWorld.prototype), {
    physics, keys, keyBindings: DEFAULT_KEY_BINDINGS, yaw: 0, pitch: 0, camera: new THREE.PerspectiveCamera(),
    grounded: true, verticalVelocity: 0, stamina: { value: 1, exhausted: false }, desiredDelta: new THREE.Vector3(),
  }) as { yaw: number; grounded: boolean; stamina: { value: number }; updateMovement(dt: number): void };
  const here = () => physics.getPlayerPosition();
  const eye = () => { const { x, y, z } = here(); return new THREE.Vector3(x, y + 1.65, z); };

  /** The player for one frame: towards `to`, opening the doors in the way, or standing. */
  const move = (to: XZ | null, ...held: string[]) => {
    keys.clear();
    if (to) {
      const p = here();
      player.yaw = Math.atan2(p.x - to.x, p.z - to.z);
      for (const key of ['KeyW', ...held]) keys.add(key);
      const reach = Math.min(1, 1.2 / gap(placeOfFeet(p), to));
      const ahead = { ...placeOfFeet(p), x: p.x + (to.x - p.x) * reach, z: p.z + (to.z - p.z) * reach };
      for (const id of interactables.blockingDoors(placeOfFeet(p), ahead)) {
        if (!id.includes('stall') && !world.isDoorOpen(id)) world.toggleDoor(id);
      }
    }
    player.stamina.value = 1;
    player.updateMovement(DT);
  };
  const put = (at: XZ) => {
    physics.setPlayerPosition(at.x, groundY(at), at.z);
    Object.assign(player, { grounded: false, verticalVelocity: 0 });
    for (let i = 0; i < 10; i++) move(null);
  };

  const begin = (dark: boolean, from: XZ, facing: XZ) => {
    guards.reset(1);
    leaveOne(guards);
    Object.assign(guard, guards.getAgents()[0]);
    (guards.getAgents() as unknown[])[0] = guard;
    guards.setSightRange(dark ? 6 : GUARD_SIGHT_RANGE_M);
    world.closeStaffDoors();
    caught.mockClear();
    Object.assign(guard, { ...placeOf(from), yaw: Math.atan2(facing.x - from.x, facing.z - from.z) });
  };
  /** The player stands still until he is caught, or the guard has given up on him. */
  const hunt = (dark: boolean): HuntEnd => {
    // A round of the vault's side takes up to 30 s, and the way there 10.
    for (let t = 0; t < 60; t += DT) {
      move(null);
      step(eye(), true);
      if (caught.mock.calls.length) return 'caught';
      if (guard.mode === 'patrolling') return 'escaped';
    }
    throw new Error(`still ${guard.mode} after 60 s ${JSON.stringify(here())} (${dark ? 'dark' : 'lit'})`);
  };

  return {
    here,
    dispose: () => physics.dispose(),
    /**
     * The guard, sent after the player at `spot`, starts `outside` a door of the room; as soon as he
     * opens that door, or is after him, the player runs along `way`. Whether he got to the end of it, and how near the guard came.
     */
    slipsOut(spot: XZ, outside: XZ, door: string, way: readonly XZ[], dark: boolean): { away: boolean; nearest: number } {
      put(spot);
      begin(dark, outside, spot);
      guards.investigateAt(placeOfFeet(here()), 1);
      const left = [...way];
      let nearest = Infinity;
      let seen = false;
      for (let t = 0; t < 12 && left.length && !caught.mock.calls.length; t += DT) {
        seen ||= guard.mode === 'pursuing' || world.isDoorOpen(door as (typeof DOORS)[number][0]);
        if (seen && gap(placeOfFeet(here()), left[0]) < 0.25) {
          left.shift();
          continue;
        }
        move(seen ? left[0] : null, 'ShiftLeft');
        step(eye(), true);
        nearest = Math.min(nearest, gap(guard, placeOfFeet(here())));
      }
      return { away: left.length === 0 && !caught.mock.calls.length, nearest };
    },
    /** He stands there, and an alarm sends the guard from before the room's door. */
    alarmed(room: AreaId, spot: XZ, dark: boolean): HuntEnd {
      const [outer] = wayIn(room);
      put(spot);
      // The passage before the electrical room is 3 m wide, the aisle before the cage 2.5 m, with shelves behind it.
      begin(dark, outer(room === 'electrical_room' ? -2.4 : room === 'prize_cage' ? -1.3 : -4), outer(0));
      guards.raiseAlarm(placeOfFeet(here()));
      return hunt(dark);
    },
    /**
     * With the guard on his heels he runs in from before the room's own door, goes to `spot` and
     * stands there. Null if the guard got him on the way.
     */
    chasedIn(room: AreaId, spot: XZ, dark: boolean): HuntEnd | null {
      // To the vault the chase starts out in the casino, and goes down the stairs.
      const ways = room === 'vault' ? wayIn(room).slice(0, 1) : wayIn(room);
      const door = ways[ways.length - 1];
      const stops = [door(-1.2), door(1.1), ...(room === 'vault' ? [...wayBelow(VAULT_DOOR_FRONT), VAULT_DOOR_FRONT, wayIn(room)[1](1.1)] : room === 'vault_lobby' ? wayBelow(spot) : []), spot];
      // Off the corridor the guard comes along it; elsewhere, from straight behind.
      const nested = ways.length > 1 || room === 'electrical_room' || room === 'prize_cage';
      const start = door(nested ? -1 : -1.5);
      const guardFrom = nested ? { x: start.x + (room === 'prize_cage' ? -2.5 : 2.5), z: start.z, floor: start.floor } : door(-4.5);
      put(start);
      begin(dark, guardFrom, start);
      let stuck = 0;
      for (let t = 0; t < 16 && stops.length && !caught.mock.calls.length; t += DT) {
        const before = { ...here() };
        if (gap(before, stops[0]) < (stops.length > 1 ? 0.3 : 0.12)) {
          stops.shift();
          continue;
        }
        move(stops[0], ...(stops.length > 1 ? ['ShiftLeft'] : []), ...(stuck > 3 ? ['Space'] : []));
        step(eye(), true);
        stuck = gap(before, placeOfFeet(here())) < 0.02 ? stuck + 1 : Math.max(0, stuck - 1);
      }
      if (caught.mock.calls.length) return null;
      // Not stuck on the way, at a shut door say.
      expect(stops, `${JSON.stringify(here())} on the way to ${spot.x}, ${spot.z}`).toEqual([]);
      return hunt(dark);
    },
  };
}
