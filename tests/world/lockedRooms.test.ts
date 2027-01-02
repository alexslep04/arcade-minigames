import * as THREE from 'three';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { JOB_PASSES, LOCKED_ROOMS, type LockedRoomId } from '../../src/sim/staffWing';
import type { GameState } from '../../src/sim/types';
import { LOCKED_ROOM_ALARM_TOASTS, LockedRoomWatch, type LockedRoomFrame } from '../../src/lockedRoomWatch';
import { DOOR_SPECS, areaSpec, doorSpec } from '../../src/world/doorRegistry';
import { lockedDoorPrompt } from '../../src/world/interactables';
import {
  HALL_WATCHED_ROOMS,
  HallCameraWatch,
  KEYCARD_DOORS,
  hallCameraTrespass,
  isKeycardDoorId,
  keycardDoorUnlocked,
  lockedRoomAt,
  unlockedKeycardDoors,
  type KeycardDoorId,
} from '../../src/world/lockedRooms';
import { SECURITY_ROOM_BOUNDS } from '../../src/world/securityRoom';
import { ELECTRICAL_ROOM_BOUNDS } from '../../src/world/basementLayout';
import { groundY, type FloorId, type XZ } from '../../src/world/floors';
import { MANAGER_OFFICE_BOUNDS, STAFF_WING_CORRIDOR, WING_PASSAGE_BOUNDS } from '../../src/world/staffWingLayout';
import { PRIZE_CAGE_BOUNDS } from '../../src/world/storageLayout';
import { VAULT_HALLWAY, VAULT_ROOM_BOUNDS } from '../../src/world/vaultLayout';
import { buildArcade } from './buildArcade';
import { createMock2dDocument } from './mock2d';

type Point = XZ;

const DOORS = Object.keys(KEYCARD_DOORS) as KeycardDoorId[];
const FAR = { x: 0, z: 0 };
const BOUNDS: Record<LockedRoomId, { minX: number; maxX: number; minZ: number; maxZ: number; floor?: FloorId }> = {
  security_room: SECURITY_ROOM_BOUNDS,
  manager_office: MANAGER_OFFICE_BOUNDS,
  electrical_room: ELECTRICAL_ROOM_BOUNDS,
  vault_lobby: VAULT_HALLWAY,
  vault: VAULT_ROOM_BOUNDS,
};
/** Outside each door, in its doorway's hold zone but clear of the leaf's sweep. */
const WAIT: Record<KeycardDoorId, Point> = {
  security_door: { x: 12, z: -17.5 },
  office_door: { x: -22.9, z: -25.7 },
  electrical_door: { x: 2.46, z: 22.85, floor: -1 },
  electrical_storage_door: { x: -0.75, z: 20.95, floor: -1 },
  vault_lobby_door: { x: 28.4, z: -2 },
};
/** Just inside each door, where its leaf swings. */
const SWEPT: Record<KeycardDoorId, Point> = {
  security_door: { x: 13.9, z: -17.5 },
  office_door: { x: -22.9, z: -27.4 },
  electrical_door: { x: 2.46, z: 21.15, floor: -1 },
  electrical_storage_door: { x: 0.95, z: 20.95, floor: -1 },
  vault_lobby_door: { x: 30.1, z: -2 },
};

const shift = (): GameState => dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
/** A guard's keycard and a worker's from each of those shifts. */
const withKeys = (state: GameState, shifts: number[]): GameState => {
  const player = state.players[P];
  return { ...state, players: { ...state.players,
    [P]: { ...player, pockets: { ...player.pockets, securityKeys: shifts.flatMap((s) => [{ shift: s }, { shift: s, maintenance: true as const }]) } } } };
};
/** The corners and the middle of a room, a body's width inside. */
const spotsIn = (room: LockedRoomId): Point[] => {
  const b = BOUNDS[room];
  return [
    { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 },
    { x: b.minX + 0.3, z: b.minZ + 0.3 }, { x: b.maxX - 0.3, z: b.minZ + 0.3 },
    { x: b.minX + 0.3, z: b.maxZ - 0.3 }, { x: b.maxX - 0.3, z: b.maxZ - 0.3 },
  ].map((p) => ({ ...p, floor: b.floor }));
};

describe('the hallway camera and the rooms it watches (V5C)', () => {
  const entry = {
    wasRoom: null, room: 'manager_office' as LockedRoomId | null,
    seenAtDoor: true, hasPass: false, escorted: false, alarmActive: false,
  };
  const keyed = () => withKeys(shift(), [1]);
  /** Walks these points, one a frame, with a keycard unless told; the alarm of each frame. */
  const alarmsOn = (path: readonly Point[], frame: (i: number) => Partial<LockedRoomFrame> = () => ({}), state = keyed()) => {
    const watch = new LockedRoomWatch();
    return path.map((player, i) => watch.step({
      state, playerId: P, player, live: true, catchesHeld: false, escorted: false, alarmActive: false,
      camerasLive: true, hallCameraSees: () => true, securitySees: () => false, ...frame(i),
    }));
  };
  /** The frames the alarm sounds on. */
  const walk = (path: readonly Point[], hallCameraSees: () => boolean) =>
    alarmsOn(path, () => ({ hallCameraSees })).flatMap((alarm, i) => (alarm ? [i] : []));
  const HALL = { x: -22.9, z: -26.4 };
  const DOORWAY = { x: -22.9, z: -26.6 };
  const OFFICE = { x: -22.9, z: -26.8 };

  it('sounds when a keycard holder is seen going in', () => {
    expect(HALL_WATCHED_ROOMS).toEqual(['manager_office']); // the electrical room is downstairs (V7)
    // The keycard is no part of the question.
    for (const room of HALL_WATCHED_ROOMS) expect(hallCameraTrespass({ ...entry, room }), room).toBe(true);
    // On the frame he is inside, by way of the doorway or straight past it; then no more.
    expect(walk([HALL, DOORWAY, DOORWAY, OFFICE, OFFICE], () => true)).toEqual([3]);
    expect(walk([HALL, OFFICE, OFFICE], () => true)).toEqual([1]);
  });

  it('is silent with a job pass, in an escort, unseen, or for the passage to the Break Room', () => {
    for (const no of [{ hasPass: true }, { escorted: true }, { seenAtDoor: false }, { alarmActive: true },
      { room: null }, { room: 'security_room' as const }, { wasRoom: 'manager_office' as const }]) {
      expect(hallCameraTrespass({ ...entry, ...no }), JSON.stringify(no)).toBe(false);
    }
    expect(walk([HALL, DOORWAY, OFFICE], () => false)).toEqual([]);
    expect(walk([{ x: -19.5, z: -26.4 }, { x: -19.5, z: -26.6 }, { x: -19.5, z: -27 }], () => true)).toEqual([]);
    // Along the hallway and into a doorway, and out again.
    expect(walk([{ x: -19.5, z: -25 }, HALL, DOORWAY, HALL, { x: -28.5, z: -25 }], () => true)).toEqual([]);
  });

  it('goes by the last frame on the hallway floor, and only for the entry that follows it', () => {
    // Seen farther back, but not at the end; and the other way round.
    for (const [looks, alarms] of [[[true, false], []], [[false, true], [2]]] as const) {
      const sees = vi.fn(() => false);
      for (const look of looks) sees.mockReturnValueOnce(look);
      expect(walk([HALL, HALL, OFFICE], sees)).toEqual(alarms);
    }
    // In, back as far as the doorway, and in again: he was never back in the hallway.
    expect(walk([HALL, OFFICE, DOORWAY, OFFICE], () => true)).toEqual([1]);
    // Seen, then moved far away (a new shift).
    const watch = new HallCameraWatch();
    watch.step(HALL, true, () => true);
    watch.step(FAR, true, () => true);
    expect(watch.takeSeen()).toBe(false);
  });

  it('with the cameras down or nobody at the monitors, waiting in the doorway forgets what it saw', () => {
    const path = [HALL, DOORWAY, DOORWAY, DOORWAY, OFFICE];
    expect(alarmsOn(path)).toEqual([null, null, null, null, 'intruder']);
    // Down for one frame of the wait, or on the frame he goes in.
    for (const down of [2, 4]) expect(alarmsOn(path, (i) => ({ camerasLive: i !== down })), `${down}`).toEqual(path.map(() => null));
    const sees = vi.fn(() => true);
    new HallCameraWatch().step(HALL, false, sees);
    expect(sees).not.toHaveBeenCalled();
  });

  it('an entry while a shakedown holds the catches is dealt with once that is over', () => {
    const path = [HALL, DOORWAY, OFFICE, OFFICE, OFFICE, OFFICE];
    const held = (i: number) => ({ catchesHeld: i >= 1 && i <= 3 });
    expect(alarmsOn(path, held)).toEqual([null, null, null, null, 'intruder', null]);
    expect(alarmsOn(path, held, shift())).toEqual([null, null, null, null, 'intruder', null]);
    expect(alarmsOn(path, (i) => ({ ...held(i), hallCameraSees: () => false }))).toEqual(path.map(() => null));
  });

  it('an escort through a watched door sounds nothing, nor once it ends in there; guards still see him then', () => {
    const path = [HALL, DOORWAY, OFFICE, OFFICE, OFFICE];
    for (const state of [keyed(), shift()]) {
      expect(alarmsOn(path, () => ({ escorted: true, securitySees: () => true }), state)).toEqual(path.map(() => null));
      expect(alarmsOn(path, (i) => ({ escorted: i < 3 }), state)).toEqual(path.map(() => null));
      expect(alarmsOn(path, (i) => ({ escorted: i < 3, securitySees: () => true }), state)[3]).toBe('intruder');
    }
  });

  it('the vault: seen in its lobby he is an intruder, and coming back out of it he goes in nowhere (V5D)', () => {
    const CASINO = { x: 27.6, z: -2 };
    const LOBBY = { x: 30.4, z: -2 };
    const BETWEEN: Point = { x: 31.4, z: 6.5, floor: -1 };
    const VAULT: Point = { x: 33.5, z: 6.5, floor: -1 };
    const walkIn = [CASINO, LOBBY, BETWEEN, VAULT, VAULT, BETWEEN, LOBBY, CASINO];
    const quiet = walkIn.map(() => null);
    const heist = (state: GameState, code: string | null): GameState =>
      ({ ...state, deed: { ...state.deed, payments: 3 }, heist: { ...state.heist, code } });
    // Unseen, with a keycard and the code: nothing, in or out.
    expect(alarmsOn(walkIn, () => ({}), heist(keyed(), '0417'))).toEqual(quiet);
    // Nor without a keycard, behind somebody who has one.
    expect(alarmsOn(walkIn, () => ({}), heist(shift(), '0417'))).toEqual(quiet);
    // Behind a guard, without the code: the vault's own, which says nothing of keycards.
    expect(alarmsOn(walkIn, () => ({}), heist(keyed(), null))).toEqual([null, null, null, 'vault', ...quiet.slice(4)]);
    expect(LOCKED_ROOM_ALARM_TOASTS.vault).not.toMatch(/keycard/);
    // The camera or a guard sees him in the lobby: a keycard is no pass. In the escort out, nothing.
    const seen = (i: number) => ({ securitySees: () => walkIn[i] === LOBBY });
    expect(alarmsOn(walkIn.slice(0, 3), seen, heist(keyed(), '0417'))).toEqual([null, 'intruder', null]);
    expect(alarmsOn(walkIn, (i) => ({ ...seen(i), escorted: true }), shift())).toEqual(quiet);
    expect(alarmsOn(walkIn, (i) => ({ ...seen(i), alarmActive: true }), keyed()).filter((a) => a === 'intruder')).toEqual([]);
  });

  it('looks once a frame, and only in the hallway within 2 m of a watched door', () => {
    const sees = vi.fn(() => true);
    const looks = (p: Point) => {
      sees.mockClear();
      new HallCameraWatch().step(p, true, sees);
      return sees.mock.calls.length;
    };
    const x = -22.9;
    expect(looks({ x, z: -25 })).toBe(1);
    expect(looks({ x: x + 1.9, z: -26.4 })).toBe(1);
    expect(looks({ x: x + 2.1, z: -26.4 })).toBe(0);
    expect(looks({ x, z: -24.5 })).toBe(0);
    expect(looks({ x, z: -26.6 })).toBe(0);
    expect(looks({ x, z: -27.5 })).toBe(0);
    // Nor at the door of the stairs, which are no locked room.
    for (const p of [{ x: -19.5, z: -26.2 }, { x: -29.86, z: -25 }, { x: -29.86, z: -26.4 }, FAR]) expect(looks(p)).toBe(0);
  });
});

describe('keycard doors (V4E)', () => {
  const passes = { ...JOB_PASSES };
  afterEach(() => {
    for (const key of Object.keys(JOB_PASSES) as (keyof typeof JOB_PASSES)[]) delete JOB_PASSES[key];
    Object.assign(JOB_PASSES, passes);
  });

  it('are the five of the registry, each on its own locked room but the electrical room\'s two', () => {
    const registry = DOOR_SPECS.filter((door) => door.access === 'keycard').map((door) => [door.id, door.area]);
    expect(Object.entries(KEYCARD_DOORS).sort()).toEqual(registry.sort());
    expect(Object.values(KEYCARD_DOORS).sort()).toEqual([...LOCKED_ROOMS, 'electrical_room'].sort());
    for (const { id, access } of DOOR_SPECS) expect(isKeycardDoorId(id), id).toBe(access === 'keycard');
  });

  it('lockedRoomAt names the locked room, and nothing in the corridor, its passage, the prize cage or the lobby', () => {
    for (const room of [...LOCKED_ROOMS, 'vault'] as const) for (const p of spotsIn(room)) expect(lockedRoomAt(p), room).toBe(room);
    for (const b of [STAFF_WING_CORRIDOR, WING_PASSAGE_BOUNDS, PRIZE_CAGE_BOUNDS]) {
      expect(lockedRoomAt({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2, floor: b.floor })).toBeNull();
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
          // Only that room's: he is no nearer to the others.
          expect([...unlockedKeycardDoors(s, P, p)], name).toEqual(DOORS.filter((other) => KEYCARD_DOORS[other] === KEYCARD_DOORS[door]));
        }
      }
    }
  });

  it('outside, a valid keycard opens all five; a pass opens only its room; neither shows the locked prompt', () => {
    const state = shift();
    const doorways = DOORS.map((id) => doorSpec(id)!.doorway);
    // Nobody in a doorway before its shut leaf is inside. The vault side's bounds begin at the leaf of its stairs' door.
    expect(doorways.filter((p) => lockedRoomAt(p) !== null)).toEqual([]);
    expect([...unlockedKeycardDoors(state, P, { x: 29.31, z: -2 })]).toEqual(['vault_lobby_door']);
    const outside = [...Object.values(WAIT), ...doorways, FAR];
    for (const p of outside) {
      expect([...unlockedKeycardDoors(state, P, p)]).toEqual([]);
      expect([...unlockedKeycardDoors(withKeys(state, [state.shift - 1, state.shift + 1]), P, p)]).toEqual([]);
      expect([...unlockedKeycardDoors(withKeys(state, [state.shift]), P, p)].sort()).toEqual([...DOORS].sort());
      expect([...unlockedKeycardDoors(withKeys(state, [state.shift]), 'nobody', p)]).toEqual([]);
      // Alone, each card opens its own doors.
      for (const maintenance of [false, true]) {
        const both = withKeys(state, [state.shift]);
        const { pockets } = both.players[P];
        const one: GameState = { ...both, players: { ...both.players, [P]: { ...both.players[P],
          pockets: { ...pockets, securityKeys: pockets.securityKeys.filter((key) => !!key.maintenance === maintenance) } } } };
        expect([...unlockedKeycardDoors(one, P, p)].sort())
          .toEqual(DOORS.filter((door) => (KEYCARD_DOORS[door] === 'electrical_room') === maintenance).sort());
      }
    }
    // A keycard in the locker opens nothing.
    const player = state.players[P];
    const stored: GameState = { ...state, players: { ...state.players,
      [P]: { ...player, locker: { ...player.locker, securityKeys: [{ shift: state.shift }] } } } };
    expect([...unlockedKeycardDoors(stored, P, FAR)]).toEqual([]);

    JOB_PASSES.repair = 'electrical_room';
    const job = { ...state.jobs.list[0], type: 'repair' as const, status: 'open' as const };
    const passed: GameState = { ...state, jobs: { ...state.jobs, list: [job] } };
    expect([...unlockedKeycardDoors(passed, P, FAR)]).toEqual(['electrical_door', 'electrical_storage_door']);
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
      camera.position.set(from.x, groundY(from) + 1.65, from.z);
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
          .toEqual({ id, prompt: lockedDoorPrompt(id), actionable: false });
        const keyed = prompt(id, WAIT[id], withKeys(state, [state.shift]));
        expect(keyed, id).toMatchObject({ id, actionable: true });
        expect(keyed!.prompt).toMatch(/^\[E\] Open /);
        // From inside, with nothing.
        const inside = id === 'vault_lobby_door' ? { x: 30.6, z: -2 } : areaSpec(KEYCARD_DOORS[id]).searchPoints[0]; // behind that one are the stairs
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
        const swept = SWEPT[id];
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
