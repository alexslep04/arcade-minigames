import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { STAFF_AREAS, reporterDestination } from '../../src/reporters';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState, ToolId } from '../../src/sim/types';
import { clearCabinetScreenUpdaters, clearLiveScreenTextures, type AssetRegistry } from '../../src/world/assets';
import { tvMountScreens } from '../../src/world/arcadeTvs';
import { placeOfEye, placeOfFeet } from '../../src/world/floors';
import {
  KEYCARD_DOOR_LOCKED_PROMPT,
  isOuterDoorId,
  type DoorInteractableId,
} from '../../src/world/interactables';
import { keycardDoorUnlocked, type KeycardDoorId } from '../../src/world/lockedRooms';
import { MAINTENANCE_ROOM_BOUNDS } from '../../src/world/maintenanceCloset';
import {
  ARCADE_TV_MOUNTS,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  isGuardOpenableDoor,
} from '../../src/world/scene';
import { SECURITY_CAMERAS } from '../../src/world/securityCameras';
import { SecurityGuardManager } from '../../src/world/securityGuards';
import {
  MONITOR_WALL,
  SECURITY_DESK_SEAT,
  SECURITY_DOOR_CLOSE_SECONDS,
  SECURITY_DOOR_FRONT,
  SECURITY_DOOR_INSIDE,
  SECURITY_ROOM_BOUNDS,
  isInSecurityRoom,
  monitorSpots,
  nearSecurityRoom,
} from '../../src/world/securityRoom';
import { ARCADE_TV_SCREEN_COUNT, buildTvCards, tvFeed } from '../../src/world/tvContent';
import { withTool } from '../sim/testHelpers';
import { buildArcade, realPhysics } from './buildArcade';
import { createMock2dDocument } from './mock2d';

const b = SECURITY_ROOM_BOUNDS;
const DOOR = 'security_door' as const;
const DOORWAY = { x: 13, z: (b.doorZMin + b.doorZMax) / 2 };
const FAR = { x: 0, z: 0 };
const SLOW = 60_000;

type Arcade = Awaited<ReturnType<typeof buildArcade>>;

/** Builds the arcade under a 2D canvas mock; always drops its global screen updaters and the mock. */
async function withArcade(run: (arcade: Arcade) => void | Promise<void>): Promise<void> {
  const mock = createMock2dDocument();
  try {
    await run(await buildArcade());
  } finally {
    clearCabinetScreenUpdaters();
    clearLiveScreenTextures();
    mock.restore();
  }
}

/** Finishes every door's swing. */
function settle({ doors }: Arcade): void {
  for (const door of doors.values()) {
    door.pivot.rotation.y = door.currentAngle = door.isOpen ? door.openAngle : door.closedAngle;
    door.pivot.updateMatrixWorld(true);
  }
}

function aim(eye: THREE.Vector3, target: THREE.Vector3): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera();
  camera.position.copy(eye);
  camera.lookAt(target);
  camera.updateMatrixWorld(true);
  return camera;
}

const centreOf = (object: THREE.Object3D) => new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
const inside = (p: { x: number; z: number }) => p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ;

const shift = () => dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });

/** The shift with these keys in the player's pockets. */
function withKeys(state: GameState, shifts: number[]): GameState {
  const player = state.players[P];
  return {
    ...state,
    players: {
      ...state.players,
      [P]: { ...player, pockets: { ...player.pockets, securityKeys: shifts.map(s => ({ shift: s })) } },
    },
  };
}

function withLockerTool(state: GameState, tool: ToolId | null): GameState {
  const player = state.players[P];
  return { ...state, players: { ...state.players, [P]: { ...player, locker: { ...player.locker, tool } } } };
}

/** The keycard doors open to the player: this one, or none. */
const opens = (unlocked: boolean): ReadonlySet<KeycardDoorId> => new Set(unlocked ? [DOOR] : []);

/** What the player sees aiming at the door from `eye`. */
function doorPrompt(arcade: Arcade, eye: THREE.Vector3, state: GameState, unlocked: boolean) {
  const { world, interactables, registered } = arcade;
  return interactables.update(aim(eye, centreOf(registered(DOOR)!)), state, P,
    { doorOpenStates: world.getDoorOpenStates(), unlockedKeycardDoors: opens(unlocked) });
}

const LOBBY_EYE = new THREE.Vector3(11.6, 1.65, DOORWAY.z);
const ROOM_EYE = new THREE.Vector3(SECURITY_DOOR_INSIDE.x, 1.65, SECURITY_DOOR_INSIDE.z);

describe('security room (V3C2)', () => {
  it('the room fills x 13–17 from the north wall to z = -15, with a floor at y = -0.05 and solid walls', () =>
    withArcade(async ({ staticBoxes, doors, interactables, scene }) => {
      expect(b).toEqual({ minX: 13.18, maxX: 16.82, minZ: -23, maxZ: -15.18, doorZMin: -18.25, doorZMax: -16.75, doorHeight: 2.6 });
      expect(SECURITY_DOOR_CLOSE_SECONDS).toBe(4);
      expect(SECURITY_DESK_SEAT).toEqual({ x: 15.3, z: -20.0, yaw: Math.PI / 2 });
      const floors = staticBoxes.filter(f => Math.abs(f.y + f.hy + 0.05) < 1e-6);
      for (const x of [b.minX + 0.05, 15, b.maxX - 0.05]) {
        for (const z of [b.minZ + 0.05, -19, b.maxZ - 0.05]) {
          expect(floors.some(f => Math.abs(f.x - x) <= f.hx && Math.abs(f.z - z) <= f.hz), `${x},${z}`).toBe(true);
        }
      }
      // The south wall at z = -15: full height, room-wide, a collider and an occluder.
      expect(staticBoxes.some(s => Math.abs(s.z - -15) < 1e-6 && Math.abs(s.hz - 0.18) < 1e-6 &&
        s.x - s.hx <= b.minX && s.x + s.hx >= b.maxX && s.y - s.hy <= 0 && s.y + s.hy >= 5)).toBe(true);
      const south = scene.getObjectByName('security_room_south_wall')!;
      expect(south).toBeDefined();
      const occluders = (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;
      expect(occluders.has(south)).toBe(true);

      const { physics, setDoorCollider } = await realPhysics(staticBoxes);
      try {
        const push = (from: { x: number; z: number }, dx: number, dz: number) => {
          physics.setPlayerPosition(from.x, 0, from.z);
          for (let i = 0; i < 120; i++) {
            expect(physics.movePlayer(new THREE.Vector3(dx * 0.05, 0, dz * 0.05)).y).toBeCloseTo(0);
          }
          return physics.getPlayerPosition();
        };
        const middle = { x: 14.2, z: -19 };
        expect(push(SECURITY_DOOR_FRONT, 1, 0).x).toBeLessThan(13.15); // the closed door stops the player
        expect(push(middle, -1, 0).x).toBeGreaterThan(13.15);
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]]) {
          const p = push(middle, dx, dz);
          expect(inside(p), `${dx},${dz}: ${p.x.toFixed(2)},${p.z.toFixed(2)}`).toBe(true);
        }
        setDoorCollider(doors.get(DOOR), false);
        expect(push(SECURITY_DOOR_FRONT, 1, 0).x).toBeGreaterThan(14.5); // open: straight in...
        expect(push(SECURITY_DOOR_INSIDE, -1, 0).x).toBeLessThan(12.5); // ...and out again
      } finally {
        physics.dispose();
      }
    }), SLOW);

  it('the east pillar and tv_pair_lobby_east are gone; 12 TV screens remain and the rotation shows every card', () =>
    withArcade(({ staticBoxes, scene }) => {
      expect(ARCADE_TV_MOUNTS.map(m => m.id)).not.toContain('tv_pair_lobby_east');
      expect(scene.getObjectByName('tv_pair_lobby_east')).toBeUndefined();
      expect(ARCADE_TV_SCREEN_COUNT).toBe(12);
      expect(ARCADE_TV_MOUNTS.flatMap(m => tvMountScreens(m))).toHaveLength(12);
      for (let i = 0; i < 12; i++) expect(scene.getObjectByName(`tv_${i}`), `tv_${i}`).toBeDefined();
      expect(scene.getObjectByName('tv_12')).toBeUndefined();
      // No pillar collider at (11.2, -17.5); the West lobby pillar stays.
      const pillarAt = (x: number, z: number) => staticBoxes.some(s =>
        Math.abs(s.x - x) < 1e-6 && Math.abs(s.z - z) < 1e-6 && Math.abs(s.hx - 0.32) < 1e-6);
      expect(pillarAt(11.2, -17.5)).toBe(false);
      expect(pillarAt(-13.2, -17.5)).toBe(true);

      // The fullest rotation (help wanted and technical difficulties on, no jackpot): at
      // every moment each card is on some screen, the jackpot card's Prize Counter title included.
      const base = shift();
      const state: GameState = { ...base, jackpotMachineId: null,
        jobs: { ...base.jobs, list: [{ id: 'job_0', type: 'repair', target: 1, status: 'open', progress: 0 }] },
        cabinets: { ...base.cabinets, broken: base.cabinets.broken.map((_, i) => i === 1) } };
      const cards = buildTvCards(state, P);
      expect(cards.map(c => c.kind)).toEqual(expect.arrayContaining(['help_wanted', 'tech_difficulties']));
      expect(cards.map(c => c.title)).toContain('PRIZE COUNTER: TEAM UPGRADES');
      for (let t = 0; t < 120; t += 8) {
        const feed = tvFeed(state, P, { pursued: false, escorted: false, alarm: false, elapsedSeconds: t });
        expect(feed.cards).toHaveLength(12);
        const shown = new Set(feed.cards.map(c => `${c.kind}|${c.title}`));
        for (const card of cards) expect(shown.has(`${card.kind}|${card.title}`), `${card.title} at ${t}s`).toBe(true);
      }
    }));

  it('the lobby wall is whole around the doorway: panels, lintel and colliders', () =>
    withArcade(({ scene, staticBoxes }) => {
      const caster = new THREE.Raycaster();
      /** The first surface a lobby ray at (y, z) meets going East, as a world x. */
      const surface = (z: number, y: number) => {
        caster.set(new THREE.Vector3(12.4, y, z), new THREE.Vector3(1, 0, 0));
        return caster.intersectObject(scene, true)[0]?.point.x ?? Infinity;
      };
      const covered = (z: number, yMin: number) => staticBoxes.some(s => Math.abs(s.x - 13) <= s.hx &&
        Math.abs(s.z - z) <= s.hz && s.y - s.hy <= yMin && s.y + s.hy >= 5);
      for (const z of [-22.9, b.doorZMin - 0.02, b.doorZMax + 0.02, -15, -10, -3.3]) {
        for (const y of [0.05, 1.2, 2.62, 4.9]) {
          const x = surface(z, y);
          expect(x, `${z},${y}`).toBeGreaterThan(12.77);
          expect(x, `${z},${y}`).toBeLessThan(12.84);
        }
        expect(covered(z, 0), `collider at z=${z}`).toBe(true);
      }
      for (const z of [b.doorZMin + 0.02, DOORWAY.z, b.doorZMax - 0.02]) {
        for (const y of [2.62, 4.9]) {
          const x = surface(z, y);
          expect(x, `lintel ${z},${y}`).toBeGreaterThan(12.77);
          expect(x, `lintel ${z},${y}`).toBeLessThan(12.84);
        }
        expect(covered(z, 2.62), `lintel collider at z=${z}`).toBe(true);
        expect(covered(z, 2.5), `no wall collider in the doorway at z=${z}`).toBe(false);
      }
      // In the doorway, below the lintel, only the recessed closed door is there.
      expect(surface(DOORWAY.z, 1.2)).toBeGreaterThan(13.1);
      // The sign over the doorway, on the lobby side.
      const sign = scene.getObjectByName('security_sign')!;
      expect(sign).toBeDefined();
      const at = centreOf(sign);
      expect(at.x).toBeLessThan(12.82);
      expect(at.y).toBeGreaterThan(2.6);
      expect(Math.abs(at.z - DOORWAY.z)).toBeLessThan(0.01);
    }));

  it('the door is locked without a valid key and opens with one', () => withArcade((arcade) => {
    expect(isOuterDoorId(DOOR)).toBe(true);
    expect(isGuardOpenableDoor(DOOR)).toBe(true);
    const lobby = { x: LOBBY_EYE.x, z: LOBBY_EYE.z };
    const state = shift();
    expect(keycardDoorUnlocked(state, P, DOOR, lobby)).toBe(false);
    expect(doorPrompt(arcade, LOBBY_EYE, state, false))
      .toEqual({ id: DOOR, prompt: KEYCARD_DOOR_LOCKED_PROMPT, actionable: false });
    expect(KEYCARD_DOOR_LOCKED_PROMPT).toBe('Staff only — security keycard required');
    // Before the shift there is no key either.
    expect(keycardDoorUnlocked(createInitialState(() => 0.5), P, DOOR, lobby)).toBe(false);

    const keyed = withKeys(state, [state.shift]);
    expect(keycardDoorUnlocked(keyed, P, DOOR, lobby)).toBe(true);
    expect(doorPrompt(arcade, LOBBY_EYE, keyed, true))
      .toEqual({ id: DOOR, prompt: '[E] Open Security Door', actionable: true });
    // A key in the locker opens nothing.
    const player = state.players[P];
    const stored: GameState = { ...state, players: { ...state.players,
      [P]: { ...player, locker: { ...player.locker, securityKeys: [{ shift: state.shift }] } } } };
    expect(keycardDoorUnlocked(stored, P, DOOR, lobby)).toBe(false);

    // An open door can always be closed, key or not.
    arcade.world.toggleDoor(DOOR);
    settle(arcade);
    expect(doorPrompt(arcade, LOBBY_EYE, state, false))
      .toEqual({ id: DOOR, prompt: '[E] Close Security Door', actionable: true });
  }));

  it('an expired key does not open it', () => withArcade((arcade) => {
    const state = shift();
    const expired = withKeys(state, [state.shift - 1, state.shift + 1]);
    expect(keycardDoorUnlocked(expired, P, DOOR, placeOfEye(LOBBY_EYE))).toBe(false);
    expect(doorPrompt(arcade, LOBBY_EYE, expired, keycardDoorUnlocked(expired, P, DOOR, placeOfEye(LOBBY_EYE))))
      .toEqual({ id: DOOR, prompt: KEYCARD_DOOR_LOCKED_PROMPT, actionable: false });
    expect(keycardDoorUnlocked(withKeys(state, [state.shift - 1, state.shift]), P, DOOR, placeOfEye(LOBBY_EYE))).toBe(true);
  }));

  it('opens from the inside without a key', () => withArcade((arcade) => {
    // No key, an expired one, or a shakedown that took them all: inside, it always opens.
    const state = shift();
    for (const s of [state, withKeys(state, [state.shift - 1]), withKeys(state, [])]) {
      for (const p of [SECURITY_DOOR_INSIDE, SECURITY_DESK_SEAT, { x: b.minX + 0.3, z: DOORWAY.z },
        { x: b.maxX - 0.3, z: b.minZ + 0.3 }, { x: 15, z: b.maxZ - 0.3 }]) {
        expect(isInSecurityRoom(p), `${p.x},${p.z}`).toBe(true);
        expect(keycardDoorUnlocked(s, P, DOOR, p), `${p.x},${p.z}`).toBe(true);
      }
    }
    expect(doorPrompt(arcade, ROOM_EYE, state, keycardDoorUnlocked(state, P, DOOR, placeOfEye(ROOM_EYE))))
      .toEqual({ id: DOOR, prompt: '[E] Open Security Door', actionable: true });
    // Just outside, in the doorway or the lobby, it stays locked.
    for (const p of [{ x: 12.9, z: DOORWAY.z }, SECURITY_DOOR_FRONT, { x: 15, z: -14.5 }, { x: 15, z: -23.2 }]) {
      expect(isInSecurityRoom(p), `${p.x},${p.z}`).toBe(false);
    }
    // Near: inside, or within 2.5 m of the doorway centre.
    expect(nearSecurityRoom(SECURITY_DESK_SEAT)).toBe(true);
    expect(nearSecurityRoom({ x: 10.6, z: DOORWAY.z })).toBe(true);
    expect(nearSecurityRoom({ x: 10.4, z: DOORWAY.z })).toBe(false);
    expect(nearSecurityRoom({ x: 9.5, z: -19.5 })).toBe(false);
  }));

  it('closes 4 s after the doorway clears, never on a body', () => withArcade((arcade) => {
    const { world, doors, physics } = arcade;
    const door = doors.get(DOOR);
    const step = (seconds: number, player = FAR, guards: { x: number; z: number }[] = [], unlocked = false) => {
      for (let t = 0; t < seconds - 1e-9; t += 0.25) world.updateOuterDoorTraffic([], player, guards, 0.25, opens(unlocked));
    };
    expect(world.toggleDoor(DOOR)).toBe(true);
    step(3.75);
    expect(world.isDoorOpen(DOOR)).toBe(true);
    step(0.25);
    expect(world.isDoorOpen(DOOR)).toBe(false);
    expect(physics.setColliderEnabled).toHaveBeenLastCalledWith(door.collider, true);

    // A guard in the doorway or the swing holds it, as does the player with a valid key
    // (or inside); the clock restarts after. Ruling R21: a keyless player holds it
    // only from the leaf's swing, so from the lobby side of the doorway it shuts on time.
    const spots = [DOORWAY, { x: DOORWAY.x - 1.1, z: DOORWAY.z }, SECURITY_DOOR_INSIDE, { x: 14.3, z: -16.6 }];
    expect(door.inSweep(spots[1])).toBe(false);
    for (const spot of spots) {
      for (const who of ['player with a key', 'keyless player', 'guard'] as const) {
        expect(world.toggleDoor(DOOR)).toBe(true);
        step(3);
        if (who === 'guard') step(10, FAR, [spot]);
        else step(10, spot, [], who === 'player with a key');
        if (who === 'keyless player' && !door.inSweep(spot)) {
          expect(world.isDoorOpen(DOOR), `${who} at ${spot.x},${spot.z}`).toBe(false);
          continue;
        }
        expect(world.isDoorOpen(DOOR), `${who} at ${spot.x},${spot.z}`).toBe(true);
        step(3.75);
        expect(world.isDoorOpen(DOOR), `${who} left ${spot.x},${spot.z}`).toBe(true);
        step(0.25);
        expect(world.isDoorOpen(DOOR), `${who} left ${spot.x},${spot.z}`).toBe(false);
      }
    }
    // A guard who opened it and walked on to the desk: it shuts behind him.
    world.openDoorForGuard(DOOR);
    step(1, FAR, [SECURITY_DOOR_INSIDE]);
    expect(world.isDoorOpen(DOOR)).toBe(true);
    step(0.25, FAR, [SECURITY_DESK_SEAT]);
    expect(world.isDoorOpen(DOOR)).toBe(false);
    // A guard holding it from 1.5 m out, past the 1.2 m clear zone, still has it shut after 4 s.
    world.openDoorForGuard(DOOR);
    step(3.75, FAR, [{ x: DOORWAY.x - 1.5, z: DOORWAY.z }]);
    expect(world.isDoorOpen(DOOR)).toBe(true);
    step(0.25, FAR, [{ x: DOORWAY.x - 1.5, z: DOORWAY.z }]);
    expect(world.isDoorOpen(DOOR)).toBe(false);

    // Other staff doors are not self-closing.
    world.toggleDoor('closet_door');
    step(20);
    expect(world.isDoorOpen('closet_door')).toBe(true);
    world.toggleDoor('closet_door');

    // Anywhere the leaf sweeps, a body keeps it open whatever the clock says, the
    // keyless player's too: the door never closes on anyone.
    const leafSpots: { x: number; z: number }[] = [];
    for (let k = 0; k <= 6; k++) {
      door.pivot.rotation.y = door.closedAngle + (door.openAngle - door.closedAngle) * k / 6;
      door.pivot.updateMatrixWorld(true);
      const leaf = door.pivot.getObjectByName('door_leaf') as THREE.Mesh;
      const width = (leaf.geometry as THREE.BoxGeometry).parameters.width;
      for (const t of [0.5, 0.25, 0, -0.25, -0.5]) {
        const p = leaf.localToWorld(new THREE.Vector3(width * t, 0, 0));
        leafSpots.push({ x: p.x, z: p.z });
      }
    }
    settle(arcade);
    for (const spot of leafSpots) {
      const at = `${spot.x.toFixed(2)},${spot.z.toFixed(2)}`;
      expect(world.toggleDoor(DOOR)).toBe(true);
      step(8, spot, [], false);
      expect(world.isDoorOpen(DOOR), `player at ${at}`).toBe(true);
      step(8, FAR, [spot]);
      expect(world.isDoorOpen(DOOR), `guard at ${at}`).toBe(true);
      step(4);
      expect(world.isDoorOpen(DOOR), `closes once clear (${at})`).toBe(false);
    }
  }));

  it('a keyless player waiting at the doorway cannot hold it open behind a guard (R21)', () => withArcade((arcade) => {
    const { world, doors } = arcade;
    const door = doors.get(DOOR);
    // Lobby side, within the 1.2 m clear zone of the doorway centre, beside the guard's line.
    const wait = { x: 12.2, z: DOORWAY.z - 0.7 };
    expect(Math.hypot(wait.x - DOORWAY.x, wait.z - DOORWAY.z)).toBeLessThan(1.2);
    expect(door.inSweep(wait)).toBe(false);
    const dt = 1 / 16;
    /** The guard walks front node -> inside -> desk at patrol pace; true each frame he still walks. */
    const walk = (guard: { x: number; z: number }, route: { x: number; z: number }[]) => {
      let budget = 1.8 * dt;
      while (route.length && budget > 1e-12) {
        const d = Math.hypot(route[0].x - guard.x, route[0].z - guard.z);
        if (d <= budget) { Object.assign(guard, route.shift()); budget -= d; } else {
          guard.x += (route[0].x - guard.x) * budget / d;
          guard.z += (route[0].z - guard.z) * budget / d;
          budget = 0;
        }
      }
      return route.length > 0;
    };
    for (const unlocked of [false, true]) {
      world.closeStaffDoors();
      const guard = { ...SECURITY_DOOR_FRONT };
      const route = [{ ...SECURITY_DOOR_INSIDE }, { x: SECURITY_DESK_SEAT.x, z: SECURITY_DESK_SEAT.z }];
      world.openDoorForGuard(DOOR);
      let clearedAt = -1;
      for (let t = 0; walk(guard, route); t += dt) {
        world.updateOuterDoorTraffic([], wait, [guard], dt, opens(unlocked));
        const guardNear = Math.hypot(guard.x - DOORWAY.x, guard.z - DOORWAY.z) <= 2 || door.inSweep(guard);
        if (!guardNear && clearedAt < 0) clearedAt = t;
        // Keyless: shut the moment the guard is clear of the doorway and the swing.
        if (!unlocked && !guardNear) expect(world.isDoorOpen(DOOR), `t=${t.toFixed(2)}`).toBe(false);
      }
      expect(clearedAt, 'the guard got clear before the desk').toBeGreaterThan(0);
      world.updateOuterDoorTraffic([], wait, [guard], dt, opens(unlocked));
      // With a key the player still holds it, until 4 s after he steps away.
      expect(world.isDoorOpen(DOOR)).toBe(unlocked);
      for (let t = 0; t < 4 + dt; t += dt) world.updateOuterDoorTraffic([], FAR, [guard], dt, opens(unlocked));
      expect(world.isDoorOpen(DOOR)).toBe(false);
    }
  }));

  it('guards open it and walk to the desk; customers and reporters never enter', () => withArcade(async (arcade) => {
    const { world, interactables } = arcade;
    const all = createGuardNavigationGraph();
    // Lobby nodes 2 and 4 and the three security room nodes.
    const keep = [2, 4, 53, 54, 55];
    const nodes = keep.map(i => ({ ...all[i],
      neighbors: all[i].neighbors.filter(j => keep.includes(j)).map(j => keep.indexOf(j)) }));
    const assets = { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry;
    const opened: DoorInteractableId[] = [];
    let seed = 7;
    const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, nodes, interactables, vi.fn(),
      undefined, {
        canOpen: isGuardOpenableDoor,
        isOpen: id => world.isDoorOpen(id),
        open: (id) => { opened.push(id); world.openDoorForGuard(id); },
      }, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
    // Ruling R21: only a desk visit takes a guard in; patrols never pick the room's nodes.
    guards.setSecurityDesk(SECURITY_DESK_SEAT);
    const far = new THREE.Vector3(1000, 1.65, 1000);
    const state = createInitialState();
    /** The first guard to sit at the desk, when he got there, and when he was back in the lobby. */
    let seated: string | null = null;
    let atDesk = -1;
    let outAgain = -1;
    /** Guards ever sent to the desk, and guards ever in the room. */
    const sent = new Set<string>();
    const entered = new Set<string>();
    for (let t = 0; t < 180; t += 1 / 16) {
      guards.update(1 / 16, far, false);
      world.updateOuterDoorTraffic([], FAR, guards.getAgents(), 1 / 16);
      world.update(1 / 16, state);
      for (const g of guards.getAgents()) {
        expect(['patrolling', 'visiting', 'monitoring']).toContain(g.mode);
        if (g.mode !== 'patrolling') sent.add(g.id);
        if (inside(g)) entered.add(g.id);
        if (seated === null && Math.hypot(g.x - SECURITY_DESK_SEAT.x, g.z - SECURITY_DESK_SEAT.z) < 0.05) {
          seated = g.id;
          atDesk = t;
        }
        if (g.id === seated && outAgain < 0 && g.x < 12.5) outAgain = t;
      }
    }
    expect(opened).toContain(DOOR);
    expect(atDesk).toBeGreaterThanOrEqual(0);
    expect(outAgain).toBeGreaterThan(atDesk);
    expect([...entered].every(id => sent.has(id))).toBe(true);
    guards.dispose();

    // Customers: no node in or at the room, and they never open or hold the door.
    const customer = createCustomerNavigationGraph();
    expect(customer.some(n => inside(n) || nearSecurityRoom(n))).toBe(false);
    world.closeStaffDoors();
    const crowd = [DOORWAY, SECURITY_DOOR_FRONT, { x: 12.6, z: DOORWAY.z }, { x: 13.6, z: DOORWAY.z }];
    world.updateOuterDoorTraffic(crowd, FAR, [], 1);
    expect(world.isDoorOpen(DOOR)).toBe(false);
    world.openDoorForGuard(DOOR);
    world.updateOuterDoorTraffic(crowd, FAR, [], 1);
    expect(world.isDoorOpen(DOOR)).toBe(false);

    // Reporters wait in the lobby in front of the door, outside the room.
    const area = STAFF_AREAS.find(a => a.bounds.includes(SECURITY_ROOM_BOUNDS))!;
    expect(area.waitPoint).toEqual(SECURITY_DOOR_FRONT);
    expect(reporterDestination({ x: 0, z: -18 }, [SECURITY_DESK_SEAT])).toEqual(SECURITY_DOOR_FRONT);
    expect(reporterDestination({ x: 0, z: -18 }, [SECURITY_DOOR_INSIDE])).toEqual(SECURITY_DOOR_FRONT);
    expect(inside(SECURITY_DOOR_FRONT)).toBe(false);
  }), SLOW);

  it.each(['closed', 'open'])('the Skimmer shelf is in the room, takeable and aimable; the closet has no skimmer spot (door %s)', (doorState) =>
    withArcade((arcade) => {
      const { interactables, registered, staticBoxes, scene, world } = arcade;
      if (doorState === 'open') {
        world.toggleDoor(DOOR);
        settle(arcade);
      }
      const spot = registered('tool_spot_skimmer')!;
      expect(spot.name).toBe('tool_spot_skimmer');
      const centre = centreOf(spot);
      expect(inside(centre)).toBe(true);
      // On the south wall's inside face, clear of the door's swing.
      const box = new THREE.Box3().setFromObject(spot);
      expect(box.max.z).toBeLessThanOrEqual(b.maxZ + 0.001);
      expect(box.max.z).toBeGreaterThan(b.maxZ - 0.05);
      expect(arcade.doors.get(DOOR).inSweep(centre)).toBe(false);
      const occluders = (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;
      expect(occluders.has(spot)).toBe(true);
      expect(staticBoxes.some(s => Math.abs(s.x - centre.x) <= s.hx && Math.abs(s.z - centre.z) <= s.hz &&
        s.y + s.hy > 0.3 && s.y - s.hy < 0.1)).toBe(true);
      // The item shows on the shelf.
      expect(spot.getObjectByName('tool_item_skimmer')).toBeDefined();
      // One skimmer spot in the arcade, none left in the closet.
      const named: THREE.Object3D[] = [];
      scene.traverse(o => { if (o.name === 'tool_spot_skimmer' || o.name === 'tool_item_skimmer') named.push(o); });
      expect(named).toHaveLength(2);
      const c = MAINTENANCE_ROOM_BOUNDS;
      for (const o of named) {
        const p = centreOf(o);
        expect(p.x > c.minX && p.x < c.maxX && p.z > c.minZ && p.z < c.maxZ).toBe(false);
      }

      // In front of the shelf: reachable from the guard nodes, within reach and aimable;
      // it is in reach from just inside the door too. The R5 locker rule holds.
      const stand = new THREE.Vector3(centre.x, 1.6, b.maxZ - 0.75);
      expect(inside(stand)).toBe(true);
      expect(createGuardNavigationGraph().slice(54).some(n => interactables.canWalk(n, placeOfFeet(stand)))).toBe(true);
      expect(stand.distanceTo(centre)).toBeLessThanOrEqual(3);
      expect(ROOM_EYE.distanceTo(centre)).toBeLessThanOrEqual(3);
      expect(interactables.update(aim(ROOM_EYE, centre), shift(), P)?.id).toBe('tool_spot_skimmer');
      const prompt = (state: GameState) => interactables.update(aim(stand, centre), state, P);
      expect(prompt(shift())).toEqual({ id: 'tool_spot_skimmer', prompt: '[E] Take Skimmer — empties coin boxes into your pocket', actionable: true });
      expect(prompt(withTool(shift(), P, 'skimmer')))
        .toEqual({ id: 'tool_spot_skimmer', prompt: '[E] Return Skimmer', actionable: true });
      expect(prompt(withLockerTool(shift(), 'skimmer')))
        .toEqual({ id: 'tool_spot_skimmer', prompt: 'In your locker', actionable: false });
    }));

  it('every nav edge stays walkable, with the door passable for guards', () => withArcade((arcade) => {
    const { interactables, doors } = arcade;
    const guard = createGuardNavigationGraph();
    expect(guard).toHaveLength(151);
    const [front, door, desk] = [guard[53], guard[54], guard[55]];
    expect([front.x, front.z]).toEqual([SECURITY_DOOR_FRONT.x, SECURITY_DOOR_FRONT.z]);
    expect(SECURITY_DOOR_FRONT).toEqual({ x: 11.4, z: -17.5 });
    expect([door.x, door.z]).toEqual([SECURITY_DOOR_INSIDE.x, SECURITY_DOOR_INSIDE.z]);
    expect(SECURITY_DOOR_INSIDE).toEqual({ x: 14.4, z: -17.5 });
    expect([desk.x, desk.z]).toEqual([SECURITY_DESK_SEAT.x, SECURITY_DESK_SEAT.z]);
    expect([...front.neighbors].sort((x, y) => x - y)).toEqual([2, 4, 54]);
    expect([...door.neighbors].sort((x, y) => x - y)).toEqual([53, 55]);
    expect(desk.neighbors).toEqual([54]);
    for (const n of [2, 4]) expect(guard[n].neighbors).toContain(53);
    for (const n of [front, door, desk]) expect(n.zone).toBeUndefined();

    guard.forEach((node, i) => {
      for (const j of node.neighbors) {
        expect(guard[j].neighbors, `${i} <-> ${j}`).toContain(i);
        expect(interactables.canWalk(node, guard[j], isGuardOpenableDoor), `${i} -> ${j}`).toBe(true);
      }
    });
    // Closed: only a planner that can open the door passes, and the door is what blocks.
    for (const [from, to] of [[front, door], [door, front]]) {
      expect(interactables.canWalk(from, to)).toBe(false);
      expect(interactables.blockingDoors(from, to)).toEqual([DOOR]);
    }
    expect(interactables.canWalk(door, desk)).toBe(true);
    // Open: anyone walks through, and the open leaf blocks nothing.
    arcade.world.toggleDoor(DOOR);
    settle(arcade);
    for (const [from, to] of [[front, door], [door, front], [door, desk], [desk, door]]) {
      expect(interactables.canWalk(from, to)).toBe(true);
    }
    // The open leaf stays inside the room, clear of its walls and props.
    const leaf = new THREE.Box3().setFromObject(doors.get(DOOR).pivot);
    expect(leaf.min.x).toBeGreaterThan(13.1);
    expect(leaf.max.x).toBeLessThan(b.maxX);
    expect(leaf.min.z).toBeGreaterThan(b.doorZMin);
    expect(leaf.max.z).toBeLessThan(b.maxZ);
    const own = arcade.staticBoxes[doors.get(DOOR).collider.id - 1];
    for (const s of arcade.staticBoxes) {
      if (s === own || s.y + s.hy <= 0) continue;
      const solid = new THREE.Box3(
        new THREE.Vector3(s.x - s.hx, s.y - s.hy, s.z - s.hz), new THREE.Vector3(s.x + s.hx, s.y + s.hy, s.z + s.hz));
      expect(solid.expandByScalar(-0.015).intersectsBox(leaf), JSON.stringify(s)).toBe(false);
    }
    // The closed leaf's collider fills the opening.
    expect(own.x).toBeGreaterThan(13.1);
    expect(own.x).toBeLessThan(13.2);
    expect(own.z).toBeCloseTo(DOORWAY.z);
    expect(own.hz).toBeGreaterThan(0.65);
  }));

  it('closeStaffDoors shuts it at a new shift', () => withArcade((arcade) => {
    const { world, doors, physics } = arcade;
    const door = doors.get(DOOR);
    world.toggleDoor(DOOR);
    world.updateOuterDoorTraffic([], FAR, [SECURITY_DOOR_INSIDE], 1);
    settle(arcade);
    world.closeStaffDoors();
    expect(world.isDoorOpen(DOOR)).toBe(false);
    expect(physics.setColliderEnabled).toHaveBeenLastCalledWith(door.collider, true);
    expect([door.playerOpen, door.guardOpened, door.guardInSwing]).toEqual([false, false, false]);
    expect([door.currentAngle, door.pivot.rotation.y]).toEqual([door.closedAngle, door.closedAngle]);
    // Held by a guard the same way, and the self-close clock starts afresh after.
    world.openDoorForGuard(DOOR);
    world.closeStaffDoors();
    expect(world.isDoorOpen(DOOR)).toBe(false);
    world.toggleDoor(DOOR);
    for (let t = 0; t < 3.75; t += 0.25) world.updateOuterDoorTraffic([], FAR, [], 0.25);
    expect(world.isDoorOpen(DOOR)).toBe(true);
  }));

  it('the wall has one screen for each camera and none overlaps', () => {
    // As many as there are cameras today, and every number up to a full wall.
    const { screenW, screenH, frame, backing, slots } = MONITOR_WALL;
    expect(slots).toBe(12);
    expect(SECURITY_CAMERAS.length).toBeLessThanOrEqual(slots);
    for (let count = 1; count <= slots; count++) {
      const spots = monitorSpots(count);
      expect(spots).toHaveLength(count);
      spots.forEach((a, i) => {
        // The bezel round it is on the backing.
        expect(Math.abs(a.z - SECURITY_DESK_SEAT.z) + screenW / 2 + frame, `${count}: ${i}`).toBeLessThanOrEqual(backing.d / 2 + 1e-9);
        expect(Math.abs(a.y - backing.y) + screenH / 2 + frame, `${count}: ${i}`).toBeLessThanOrEqual(backing.h / 2 + 1e-9);
        for (const b of spots.slice(i + 1)) {
          expect(Math.abs(a.z - b.z) >= screenW + 2 * frame - 1e-9 || Math.abs(a.y - b.y) >= screenH + 2 * frame - 1e-9,
            `${count}: ${i}`).toBe(true);
        }
      });
      // The middle of every row is before the guard's seat.
      for (const y of new Set(spots.map((s) => s.y))) {
        const row = spots.filter((s) => s.y === y);
        expect(row.reduce((sum, s) => sum + s.z, 0) / row.length).toBeCloseTo(SECURITY_DESK_SEAT.z, 9);
      }
    }
    expect(() => monitorSpots(slots + 1)).toThrow();
  });

  it('has a desk and chair, a monitor for each camera on the east wall facing the desk, and one 6 m light; no cameras', () =>
    withArcade(({ scene, staticBoxes, interactables }) => {
      const occluders = (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;
      for (const name of ['security_room_desk', 'security_room_chair', 'security_room_evidence_locker']) {
        const prop = scene.getObjectByName(name)!;
        expect(prop, name).toBeDefined();
        const c = centreOf(prop);
        expect(inside(c), name).toBe(true);
        expect(staticBoxes.some(s => Math.abs(s.x - c.x) <= s.hx && Math.abs(s.z - c.z) <= s.hz && s.y - s.hy < 0.1),
          name).toBe(true);
      }
      expect(occluders.has(scene.getObjectByName('security_room_desk')!)).toBe(true);
      // The guard sits in the chair: it is solid for the player but no nav occluder.
      const chair = centreOf(scene.getObjectByName('security_room_chair')!);
      expect(Math.hypot(chair.x - SECURITY_DESK_SEAT.x, chair.z - SECURITY_DESK_SEAT.z)).toBeLessThan(0.3);
      for (let i = 0; i < SECURITY_CAMERAS.length; i++) {
        const screen = scene.getObjectByName(`security_monitor_${i}`) as THREE.Mesh;
        expect(screen, `monitor ${i}`).toBeInstanceOf(THREE.Mesh);
        const p = screen.getWorldPosition(new THREE.Vector3());
        expect(p.x).toBeGreaterThan(16.6);
        expect(p.x).toBeLessThan(b.maxX);
        expect(p.y).toBeGreaterThan(1.0);
        expect(inside(p)).toBe(true);
        // Faces -X, towards the seat.
        const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(screen.getWorldQuaternion(new THREE.Quaternion()));
        expect(normal.x).toBeCloseTo(-1);
      }
      expect(scene.getObjectByName(`security_monitor_${SECURITY_CAMERAS.length}`)).toBeUndefined();
      const lights: THREE.PointLight[] = [];
      scene.traverse(o => { if (o instanceof THREE.PointLight && inside(o.position)) lights.push(o); });
      expect(lights.map(l => l.distance)).toEqual([6]);
      const cameras: THREE.Object3D[] = [];
      scene.traverse(o => { if (o.name.startsWith('security_camera') && inside(centreOf(o))) cameras.push(o); });
      expect(cameras).toEqual([]);
    }));
});
