import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { XZ } from '../../src/world/crowd';
import { DOOR_SPECS, areaSpec, type AreaId } from '../../src/world/doorRegistry';
import { distanceOnFloor, eyeLevelAt, floorOf, placeOf } from '../../src/world/floors';
import { PLAYER_RADIUS_M } from '../../src/world/physics';
import { GUARD_SIGHT_RANGE_M } from '../../src/world/securityGuards';
import { DOORS, DT, guardArcade, parkOthers } from './guardArcade';

/**
 * V7: rooms with two ways in. A guard after a player in one goes in by the door before him and on
 * to the player, never round by the other door for a clear line from there.
 */

const LONG = 300_000;
const eyeAt = (p: XZ) => new THREE.Vector3(p.x, eyeLevelAt(p), p.z);
/** So far before a door the guard starts: the cage's aisle has shelves behind it. */
const BEFORE_M = 1.3;

/** A grid over the room, and a finer one round the free end of each door's open leaf. */
const PITCH_M = 0.7;
const LEAF_PITCH_M = 0.2;
const LEAF_END_M = 0.6;
/** In the lobby, some way from the Break Room's door. */
const LOBBY: XZ = { x: -10, z: -19 };

describe('a player standing still in a room with two ways in is caught, wherever that is (V7)', () => {
  let arcade: Awaited<ReturnType<typeof guardArcade>>;
  beforeAll(async () => { arcade = await guardArcade({ x: 0, z: 0 }); }, LONG);

  /** Seconds until one guard sent from `from` has him, and how often he changed his mind. */
  const hunt = (from: XZ, spot: XZ, dark: boolean, limit: number): { t: number; turns: number } => {
    const { guards, guard, world, caught, step } = arcade;
    guards.reset(1);
    parkOthers(guards);
    Object.assign(guard, guards.getAgents()[0], { floor: floorOf(from) }, placeOf(from), { yaw: Math.atan2(spot.x - from.x, spot.z - from.z) });
    (guards.getAgents() as unknown[])[0] = guard;
    guards.setSightRange(dark ? 6 : GUARD_SIGHT_RANGE_M);
    world.closeStaffDoors();
    caught.mockClear();
    guards.investigateAt(spot, 1);
    const eye = eyeAt(spot);
    let turns = 0;
    let { mode } = guard;
    for (let t = 0; t < limit; t += DT) {
      step(eye, true);
      if (caught.mock.calls.length) return { t, turns };
      if (guard.mode !== mode) turns++;
      mode = guard.mode;
    }
    return { t: Infinity, turns };
  };

  const doorsOf = (room: AreaId): [string, XZ][] => DOOR_SPECS.filter(({ area }) => area === room).map(({ id }) => {
    const [, at, dir] = DOORS.find(([door]) => door === id)!;
    return [id, { ...at, x: at.x - dir.x * BEFORE_M, z: at.z - dir.z * BEFORE_M }];
  });

  /** Where the free end of the door's leaf is when it stands open. */
  const leafEnd = (id: string): THREE.Vector3 => {
    const { pivot, openAngle } = (arcade.world as unknown as { doors: Map<string, { pivot: THREE.Object3D; openAngle: number }> }).doors.get(id)!;
    const leaf = pivot.getObjectByName('door_leaf') as THREE.Mesh;
    const angle = pivot.rotation.y;
    pivot.rotation.y = openAngle;
    pivot.updateWorldMatrix(true, true);
    // The leaf hangs beside its pivot: twice its middle is its end.
    const end = pivot.localToWorld(new THREE.Vector3(leaf.position.x * 2, 0, 0));
    pivot.rotation.y = angle;
    pivot.updateWorldMatrix(true, true);
    return end;
  };

  it.each<[AreaId, string, boolean, readonly [string, XZ][]]>([
    ['employee_room', 'lit', false, [['the lobby', LOBBY]]],
    ['employee_room', 'dark', true, [['the lobby', LOBBY]]],
    ['electrical_room', 'lit', false, []],
    ['electrical_room', 'dark', true, []],
    ['prize_cage', 'lit', false, []],
    ['prize_cage', 'dark', true, []],
  ])('%s, %s, from before either door', (room, _, dark, others) => {
    const starts = [...doorsOf(room), ...others];
    expect(starts).toHaveLength(2 + others.length);
    const { world } = arcade;
    const [{ minX, maxX, minZ, maxZ, floor }] = areaSpec(room).bounds;
    const ground = world.getStaticFloor(floor ?? 0);
    const spots: XZ[] = [];
    const cover = (fromX: number, toX: number, fromZ: number, toZ: number, pitch: number) => {
      for (let x = fromX; x <= toX + 1e-6; x += pitch) {
        for (let z = fromZ; z <= toZ + 1e-6; z += pitch) {
          if (x > minX + 0.36 && x < maxX - 0.36 && z > minZ + 0.36 && z < maxZ - 0.36 && !ground.blockedDisc(x, z, PLAYER_RADIUS_M)) spots.push(placeOf({ x, z, floor }));
        }
      }
    };
    cover(minX + 0.4, maxX, minZ + 0.4, maxZ, PITCH_M);
    for (const [id] of doorsOf(room)) {
      const end = leafEnd(id);
      cover(end.x - LEAF_END_M, end.x + LEAF_END_M, end.z - LEAF_END_M, end.z + LEAF_END_M, LEAF_PITCH_M);
    }
    const missed: string[] = [];
    for (const spot of spots) {
      for (const [name, from] of starts) {
        // He walks there, looks round, and has him: with no way round and back.
        const { t, turns } = hunt(from, spot, dark, distanceOnFloor(from, spot) / 6 + 20);
        if (t === Infinity) missed.push(`${spot.x.toFixed(2)}, ${spot.z.toFixed(2)} from ${name}: ${turns} changes of mode`);
      }
    }
    expect(spots.length).toBeGreaterThan(40);
    expect(missed).toEqual([]);
  }, LONG);
});
