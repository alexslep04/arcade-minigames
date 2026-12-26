import * as THREE from 'three';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { JOB_PASSES, LOCKED_ROOMS, type LockedRoomId } from '../../src/sim/staffWing';
import type { GameState } from '../../src/sim/types';
import { lockedDoorAlarm } from '../../src/stealthFlow';
import { DOOR_SPECS, areaSpec, doorSpec } from '../../src/world/doorRegistry';
import { KEYCARD_DOOR_LOCKED_PROMPT } from '../../src/world/interactables';
import {
  KEYCARD_DOORS,
  isKeycardDoorId,
  keycardDoorUnlocked,
  lockedRoomAt,
  unlockedKeycardDoors,
  type KeycardDoorId,
} from '../../src/world/lockedRooms';
import { SECURITY_ROOM_BOUNDS } from '../../src/world/securityRoom';
import { ELECTRICAL_ROOM_BOUNDS, MANAGER_OFFICE_BOUNDS, PRIZE_STOCKROOM_BOUNDS, STAFF_WING_CORRIDOR } from '../../src/world/staffWingLayout';
import { buildArcade } from './buildArcade';
import { createMock2dDocument } from './mock2d';

type Point = { x: number; z: number };

const DOORS = Object.keys(KEYCARD_DOORS) as KeycardDoorId[];
const FAR = { x: 0, z: 0 };
const BOUNDS: Record<LockedRoomId, { minX: number; maxX: number; minZ: number; maxZ: number }> = {
  security_room: SECURITY_ROOM_BOUNDS,
  manager_office: MANAGER_OFFICE_BOUNDS,
  electrical_room: ELECTRICAL_ROOM_BOUNDS,
};
/** Outside each door, in its doorway's hold zone but clear of the leaf's sweep. */
const WAIT: Record<KeycardDoorId, Point> = {
  security_door: { x: 12, z: -17.5 },
  office_door: { x: -22.9, z: -24.7 },
  electrical_door: { x: -28.5, z: -24.7 },
};

const shift = (): GameState => dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
const withKeys = (state: GameState, shifts: number[]): GameState => {
  const player = state.players[P];
  return { ...state, players: { ...state.players,
    [P]: { ...player, pockets: { ...player.pockets, securityKeys: shifts.map((s) => ({ shift: s })) } } } };
};
/** The corners and the middle of a room, a body's width inside. */
const spotsIn = (room: LockedRoomId): Point[] => {
  const b = BOUNDS[room];
  return [
    { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 },
    { x: b.minX + 0.3, z: b.minZ + 0.3 }, { x: b.maxX - 0.3, z: b.minZ + 0.3 },
    { x: b.minX + 0.3, z: b.maxZ - 0.3 }, { x: b.maxX - 0.3, z: b.maxZ - 0.3 },
  ];
};

describe('keycard doors (V4E)', () => {
  const passes = { ...JOB_PASSES };
  afterEach(() => {
    for (const key of Object.keys(JOB_PASSES) as (keyof typeof JOB_PASSES)[]) delete JOB_PASSES[key];
    Object.assign(JOB_PASSES, passes);
  });

  it('are the three of the registry, each on its own locked room', () => {
    const registry = DOOR_SPECS.filter((door) => door.access === 'keycard').map((door) => [door.id, door.area]);
    expect(Object.entries(KEYCARD_DOORS).sort()).toEqual(registry.sort());
    expect(Object.values(KEYCARD_DOORS).sort()).toEqual([...LOCKED_ROOMS].sort());
    for (const { id, access } of DOOR_SPECS) expect(isKeycardDoorId(id), id).toBe(access === 'keycard');
  });

  it('lockedRoomAt names the locked room, and nothing in the corridor, the stockroom or the lobby', () => {
    for (const room of LOCKED_ROOMS) for (const p of spotsIn(room)) expect(lockedRoomAt(p), room).toBe(room);
    for (const b of [STAFF_WING_CORRIDOR, PRIZE_STOCKROOM_BOUNDS]) {
      expect(lockedRoomAt({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 })).toBeNull();
    }
    for (const p of [FAR, { x: 11.4, z: -17.5 }]) expect(lockedRoomAt(p)).toBeNull();
  });

  it('a keycard door always opens from inside', () => {
    const state = shift();
    // A keycard once, and a shakedown that takes it while he stands in there.
    const keyed = withKeys(state, [state.shift]);
    const searched = dispatch(dispatch(keyed, { type: 'MARK_OUTFIT_WANTED', playerId: P }),
      { type: 'SECURITY_SHAKEDOWN_BEGIN', playerId: P });
    expect(searched.players[P].pockets.securityKeys).toEqual([]);
    const states = { none: state, expired: withKeys(state, [state.shift - 1]), searched, preShift: createInitialState(() => 0.5) };
    for (const [name, s] of Object.entries(states)) {
      for (const door of DOORS) {
        for (const p of spotsIn(KEYCARD_DOORS[door])) {
          expect(keycardDoorUnlocked(s, P, door, p), `${name}, ${door} from ${p.x}, ${p.z}`).toBe(true);
          // Only that one: he is no nearer to the others.
          expect([...unlockedKeycardDoors(s, P, p)], name).toEqual([door]);
        }
      }
    }
    // Walking out sets nothing off; walking back in without a card does.
    const out = { canEnter: false, escorted: false };
    expect(lockedDoorAlarm({ ...out, wasRoom: 'manager_office', room: 'manager_office' })).toBe(false);
    expect(lockedDoorAlarm({ ...out, wasRoom: 'manager_office', room: null })).toBe(false);
    expect(lockedDoorAlarm({ ...out, wasRoom: null, room: 'manager_office' })).toBe(true);
  });

  it('outside, a valid keycard opens all three; a pass opens only its room; neither shows the locked prompt', () => {
    const state = shift();
    const outside = [...Object.values(WAIT), ...DOORS.map((id) => doorSpec(id)!.doorway), FAR];
    for (const p of outside) {
      expect([...unlockedKeycardDoors(state, P, p)]).toEqual([]);
      expect([...unlockedKeycardDoors(withKeys(state, [state.shift - 1, state.shift + 1]), P, p)]).toEqual([]);
      expect([...unlockedKeycardDoors(withKeys(state, [state.shift]), P, p)].sort()).toEqual([...DOORS].sort());
      expect([...unlockedKeycardDoors(withKeys(state, [state.shift]), 'nobody', p)]).toEqual([]);
    }
    // A keycard in the locker opens nothing.
    const player = state.players[P];
    const stored: GameState = { ...state, players: { ...state.players,
      [P]: { ...player, locker: { ...player.locker, securityKeys: [{ shift: state.shift }] } } } };
    expect([...unlockedKeycardDoors(stored, P, FAR)]).toEqual([]);

    JOB_PASSES.repair = 'electrical_room';
    const job = { ...state.jobs.list[0], type: 'repair' as const, status: 'open' as const };
    const passed: GameState = { ...state, jobs: { ...state.jobs, list: [job] } };
    expect([...unlockedKeycardDoors(passed, P, FAR)]).toEqual(['electrical_door']);
    expect([...unlockedKeycardDoors({ ...passed, jobs: { ...passed.jobs, list: [{ ...job, status: 'done' }] } }, P, FAR)])
      .toEqual([]);
  });

  describe('in the arcade', () => {
    let mock: ReturnType<typeof createMock2dDocument>;
    let arcade: Awaited<ReturnType<typeof buildArcade>>;
    beforeAll(async () => {
      mock = createMock2dDocument();
      arcade = await buildArcade();
    });
    afterAll(() => mock.restore());
    beforeEach(() => arcade.world.closeStaffDoors());

    /** What the player at `from` sees, aiming at the door's leaf. */
    const prompt = (id: KeycardDoorId, from: Point, state: GameState) => {
      const leaf = new THREE.Box3().setFromObject(arcade.doors.get(id).pivot.getObjectByName('door_leaf'));
      const camera = new THREE.PerspectiveCamera();
      camera.position.set(from.x, 1.65, from.z);
      camera.lookAt(leaf.getCenter(new THREE.Vector3()));
      camera.updateMatrixWorld(true);
      return arcade.interactables.update(camera, state, P, {
        doorOpenStates: arcade.world.getDoorOpenStates(),
        unlockedKeycardDoors: unlockedKeycardDoors(state, P, from),
      });
    };

    it('no door offers to open to a player it would refuse', () => {
      const state = shift();
      for (const id of DOORS) {
        expect(prompt(id, WAIT[id], state), id)
          .toEqual({ id, prompt: KEYCARD_DOOR_LOCKED_PROMPT, actionable: false });
        const keyed = prompt(id, WAIT[id], withKeys(state, [state.shift]));
        expect(keyed, id).toMatchObject({ id, actionable: true });
        expect(keyed!.prompt).toMatch(/^\[E\] Open /);
        // From inside, with nothing.
        const inside = areaSpec(KEYCARD_DOORS[id]).searchPoints[0];
        expect(prompt(id, id === 'security_door' ? { x: 14.4, z: -17.5 } : inside, state), id)
          .toMatchObject({ id, actionable: true });
      }
    });

    it('the player holds a keycard door open only if he may open it (R21)', async () => {
      const { world, doors } = arcade;
      const state = shift();
      for (const id of DOORS) {
        const wait = WAIT[id];
        expect(doors.get(id).inSweep(wait), id).toBe(false);
        for (const [s, held] of [[state, false], [withKeys(state, [state.shift - 1]), false],
          [withKeys(state, [state.shift]), true]] as const) {
          world.toggleDoor(id);
          for (let t = 0; t < 5; t++) world.updateOuterDoorTraffic([], wait, [], 1, unlockedKeycardDoors(s, P, wait));
          expect(world.isDoorOpen(id), id).toBe(held);
          world.closeStaffDoors();
        }
        // Another door's access holds nothing here.
        world.toggleDoor(id);
        const others = new Set(DOORS.filter((other) => other !== id));
        for (let t = 0; t < 5; t++) world.updateOuterDoorTraffic([], wait, [], 1, others);
        expect(world.isDoorOpen(id), id).toBe(false);
      }
    });

    it('an auto-closing keycard door waits while anyone stands in its sweep', async () => {
      const { world, doors } = arcade;
      for (const id of DOORS) {
        const door = doors.get(id);
        const { doorway } = doorSpec(id)!;
        // Just inside, where the leaf swings.
        const swept = id === 'security_door' ? { x: 13.9, z: doorway.z } : { x: doorway.x, z: -26.4 };
        expect(door.inSweep(swept), id).toBe(true);
        const none: ReadonlySet<KeycardDoorId> = new Set();
        for (const who of ['player', 'guard'] as const) {
          world.toggleDoor(id);
          for (let t = 0; t < 10; t++) {
            world.updateOuterDoorTraffic([], who === 'player' ? swept : FAR, who === 'guard' ? [swept] : [], 1, none);
          }
          expect(world.isDoorOpen(id), `${id}, ${who}`).toBe(true);
          for (let t = 0; t < 4; t++) world.updateOuterDoorTraffic([], FAR, [], 1, none);
          expect(world.isDoorOpen(id), `${id}, ${who} gone`).toBe(false);
        }
      }
    });
  });
});
