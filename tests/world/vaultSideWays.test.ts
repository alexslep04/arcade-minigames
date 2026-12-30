import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DeedAlert, FIRE_EXIT_ALARM_TOAST, VAULT_NOISE_RANGE_M, behindFireExit, pushFireExit } from '../../src/heistFlow';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { carriesDeed, isVaultCode } from '../../src/sim/heist';
import type { Action, GameState } from '../../src/sim/types';
import { ESCORT_TIME_LIMIT_S } from '../../src/stealthFlow';
import { CROWD_BODY_RADIUS_M } from '../../src/world/crowd';
import { DOOR_SPECS, areaAt, doorSpec, mayOpen } from '../../src/world/doorRegistry';
import {
  EAST_STAIRS,
  EYE_HEIGHT_M,
  FIRE_STAIRS,
  distanceOnFloor,
  firstStop,
  flatDistance,
  floorAtY,
  floorOf,
  groundY,
  placeOf,
  stairAt,
  stairLine,
  walkTowards,
  type Place,
  type StairSpec,
  type XZ,
} from '../../src/world/floors';
import { KEYCARD_DOOR_LOCKED_PROMPT, type DoorInteractableId } from '../../src/world/interactables';
import { isInVault, unlockedKeycardDoors } from '../../src/world/lockedRooms';
import { planRoute } from '../../src/world/navPlan';
import { PLAYER_RADIUS_M } from '../../src/world/physics';
import { createCustomerNavigationGraph, createGuardNavigationGraph, isGuardOpenableDoor } from '../../src/world/scene';
import { SECURITY_CAMERAS, cameraSeesPoint } from '../../src/world/securityCameras';
import {
  FIRE_EXIT_DOOR_ID,
  VAULT_CORNER,
  VAULT_CRATE_PLACE,
  VAULT_DOOR_FRONT,
  VAULT_HALLWAY,
  VAULT_KEYPAD,
  VAULT_PASSAGE,
  VAULT_ROOM_BOUNDS,
  VAULT_SEARCH_POINT,
} from '../../src/world/vaultLayout';
import { walker } from './basementWalk';
import { buildArcade } from './buildArcade';
import { DT, HIDDEN, guardArcade, startAgain } from './guardArcade';
import { createMock2dDocument } from './mock2d';

const LONG = 90_000;
const EXIT = FIRE_EXIT_DOOR_ID;
const LOBBY_DOOR = 'vault_lobby_door';
const SPRINT = 7.6;
const below = (x: number, z: number): XZ => ({ x, z, floor: -1 });
const eyeOf = (p: XZ) => new THREE.Vector3(p.x, groundY(p) + EYE_HEIGHT_M, p.z);
const up = (stair: StairSpec) => [...stairLine(stair)].reverse();
const down = stairLine;
const inside: XZ = { x: 14.05, z: 13 };
const shift = (): GameState => dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });

const start = async (at: XZ, yaw = 0) => {
  const arcade = await guardArcade(at);
  Object.assign(arcade.guard, placeOf(at), { floor: floorOf(at), yaw });
  return arcade;
};
type Arcade = Awaited<ReturnType<typeof start>>;

/** Pushes the bar of the fire exit as main.ts does; `state` is the shift's. */
function bar({ world, guards }: Arcade) {
  let state = shift();
  const playAlarm = vi.fn();
  const toast = vi.fn();
  const raised = vi.fn();
  const push = (player: XZ, more: { escorted?: boolean; live?: boolean } = {}) => pushFireExit(player, {
    world, live: true, escorted: false, sound: { playAlarm, playWrong: vi.fn(), playUiClick: vi.fn() }, toast,
    applyAction: (action: Action) => (state = dispatch(state, action)),
    raiseAlarm: (at, heading) => { raised(at); guards.raiseAlarm(at, heading); },
    ...more,
  });
  return { push, playAlarm, toast, raised, get state() { return state; } };
}

/** The player's feet along `points` at `mps`, a frame at a time. */
function runner(from: XZ, points: readonly XZ[], mps: number) {
  const at: Place = placeOf(from);
  const left = [...points];
  return {
    at,
    left,
    step() {
      for (let metres = mps * DT; left.length && metres > 0;) {
        const gap = flatDistance(at, left[0]);
        walkTowards(at, left[0], gap > metres ? metres / gap : 1);
        if (gap <= metres) left.shift();
        metres -= gap;
      }
    },
  };
}

describe('the two ways to and from the vault (V7), in the built arcade', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Awaited<ReturnType<typeof buildArcade>>;
  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
  });
  afterAll(() => mock.restore());

  it.each([10, 60, 240])('down and up both at %i Hz, on the ground all the way, the door open or shut', async (hz) => {
    const body = await walker(arcade);
    for (const stair of [EAST_STAIRS, FIRE_STAIRS] as StairSpec[]) {
      const [door] = stair.well!.doors;
      const { head } = stair.well!;
      for (const shut of [false, true]) {
        // Behind the shut door he starts, or ends, at the head.
        const indoors: XZ = stair.corner ?? { x: head.minX + 0.6, z: (head.minZ + head.maxZ) / 2 };
        const line = down(stair).filter((p) => !shut || p !== stair.corner).map((p) => (shut && p === stair.top ? indoors : p));
        body.setDoorCollider(arcade.doors.get(door.id), shut);
        for (const [route, end] of [[line, -4], [[...line].reverse(), 0]] as const) for (const run of [[], ['ShiftLeft']]) {
          body.put(route[0]);
          let off = 0;
          const stuck = body.walk(route, 1 / hz, (feet) => {
            off = Math.max(off, Math.abs(feet.y - groundY({ x: feet.x, z: feet.z, floor: floorAtY(feet.y) })));
            return run;
          });
          const label = `${stair.id} to ${end}, ${shut ? 'shut' : 'open'} ${run}`;
          expect(stuck, label).toBeNull();
          expect(off, label).toBeLessThan(0.12);
          expect(body.physics.getPlayerPosition().y, label).toBeCloseTo(end, 1);
        }
      }
      body.setDoorCollider(arcade.doors.get(door.id), false);
    }
    body.physics.dispose();
  }, LONG);

  it('neither leaf meets anything as it swings, and the fire exit\'s never comes out into the hall', () => {
    for (const { id, wall, outside } of [EAST_STAIRS, FIRE_STAIRS].flatMap(({ well }) => well.doors)) {
      const { pivot, collider, closedAngle, openAngle } = arcade.doors.get(id);
      const own = arcade.staticBoxes[collider.id - 1];
      const solid = arcade.staticBoxes.filter((b) => b !== own && b.y + b.hy > own.y - own.hy + 0.06 && b.y - b.hy < own.y + own.hy - 0.06);
      expect(wall).toBe('east');
      for (let k = 1; k <= 20; k++) {
        pivot.rotation.y = closedAngle + (openAngle - closedAngle) * k / 20;
        pivot.updateWorldMatrix(true, true);
        const leaf = pivot.getObjectByName('door_leaf') as THREE.Mesh;
        const { width } = (leaf.geometry as THREE.BoxGeometry).parameters;
        const hinge = pivot.getWorldPosition(new THREE.Vector3());
        for (let d = -width / 2; d <= width / 2; d += 0.05) {
          const p = leaf.localToWorld(new THREE.Vector3(d, 0, 0));
          if (Math.hypot(p.x - hinge.x, p.z - hinge.z) < 0.12) continue;
          expect(p.x, `${id} ${k}/20`).toBeGreaterThan(outside);
          const hit = solid.find((b) => Math.abs(b.x - p.x) < b.hx && Math.abs(b.z - p.z) < b.hz);
          expect(hit, `${id} ${k}/20 at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`).toBeUndefined();
        }
      }
      pivot.rotation.y = closedAngle;
      pivot.updateWorldMatrix(true, true);
    }
  });

  it('customers are never near the inside of either door, and all that is theirs before the fire exit is as it was', () => {
    const { interactables, world } = arcade;
    const customers = createCustomerNavigationGraph();
    const theirs = (id: DoorInteractableId) => mayOpen('customer', doorSpec(id)!.access);
    for (const stair of [EAST_STAIRS, FIRE_STAIRS]) {
      const id = stair.well.doors[0].id as DoorInteractableId;
      const { doorway } = doorSpec(id)!;
      expect(customers.every((n) => distanceOnFloor(n, doorway) > 1), stair.id).toBe(true);
      const { head } = stair.well;
      const behind = { x: (head.minX + head.maxX) / 2, z: (head.minZ + head.maxZ) / 2 };
      expect(customers.some((n) => interactables.canWalk(n, behind, theirs)), stair.id).toBe(false);
      world.updateOuterDoorTraffic([doorway], { x: 0, z: 0 }, []);
      expect(world.isDoorOpen(id), id).toBe(false);
    }
    // Every walk of theirs is free with the leaf open too, and there is room to come out by it.
    const leaf = arcade.doors.get(EXIT);
    leaf.pivot.rotation.y = leaf.openAngle;
    leaf.pivot.updateWorldMatrix(true, true);
    customers.forEach((node, i) => {
      for (const j of node.neighbors) if (j > i) expect(interactables.blockingDoors(node, customers[j]), `${i} -> ${j}`).not.toContain(EXIT);
    });
    leaf.pivot.rotation.y = leaf.closedAngle;
    leaf.pivot.updateWorldMatrix(true, true);
    const { min, max } = FIRE_STAIRS.well.doors[0];
    for (let x = 11; x <= 12.4; x += 0.1) for (let z = min + 0.4; z <= max - 0.4; z += 0.1) {
      expect(world.getStaticFloor().blockedDisc(x, z, 0.35), `${x}, ${z}`).toBe(false);
    }
    // No cabinet's player stands in the doorway's way either.
    for (const anchor of arcade.populated.cabinetAnchors) {
      expect(Math.hypot(anchor.position.x - FIRE_STAIRS.top.x, anchor.position.z - FIRE_STAIRS.top.z), anchor.slotId).toBeGreaterThan(1);
    }
  });

  it('the crate\'s place in the hallway is free: out of every walk and with room to stand beside it', () => {
    const { minX, maxX, minZ, maxZ, height, stands } = VAULT_CRATE_PLACE;
    expect([maxX - minX, maxZ - minZ, height].map((m) => Number(m.toFixed(3)))).toEqual([1, 1.3, 1.2]);
    const floor = arcade.world.getStaticFloor(-1);
    for (let x = minX + 0.06; x < maxX; x += 0.1) for (let z = minZ + 0.06; z < maxZ; z += 0.1) expect(floor.blockedDisc(x, z, 0.02), `${x}, ${z}`).toBe(false);
    const nearest = (p: XZ) => Math.hypot(p.x - Math.min(maxX, Math.max(minX, p.x)), p.z - Math.min(maxZ, Math.max(minZ, p.z)));
    expect(stands).toHaveLength(2);
    for (const stand of stands) {
      expect(floor.blockedDisc(stand.x, stand.z, 0.35)).toBe(false);
      expect(nearest(stand)).toBeGreaterThanOrEqual(0.36);
      expect(nearest(stand)).toBeLessThan(0.9);
    }
    const nodes = createGuardNavigationGraph();
    nodes.forEach((node, i) => {
      for (const j of node.neighbors) {
        if (j < i || floorOf(node) !== -1 || floorOf(nodes[j]) !== -1) continue;
        for (let k = 0; k <= 50; k++) {
          const p = { x: node.x + (nodes[j].x - node.x) * k / 50, z: node.z + (nodes[j].z - node.z) * k / 50 };
          expect(nearest(p), `${i} -> ${j}`).toBeGreaterThan(CROWD_BODY_RADIUS_M);
        }
      }
    });
  });

  it('no camera upstairs sees any of it, and its own sees nothing upstairs', () => {
    const own = SECURITY_CAMERAS[10];
    for (const { pivot, openAngle } of [LOBBY_DOOR, EXIT, 'vault_door'].map((id) => arcade.doors.get(id))) {
      pivot.rotation.y = openAngle;
      pivot.updateWorldMatrix(true, true);
    }
    for (const r of [VAULT_HALLWAY, VAULT_PASSAGE, VAULT_ROOM_BOUNDS]) {
      for (let x = r.minX + 0.4; x < r.maxX; x += 0.8) for (let z = r.minZ + 0.4; z < r.maxZ; z += 0.8) {
        for (const cam of SECURITY_CAMERAS) {
          if (cam !== own) expect(cameraSeesPoint(cam, eyeOf(below(x, z)), arcade.interactables), `${cam.id} ${x}, ${z}`).toBe(false);
        }
        expect(cameraSeesPoint(own, eyeOf({ x, z }), arcade.interactables), `${x}, ${z}`).toBe(false);
      }
    }
    for (const { pivot, closedAngle } of [LOBBY_DOOR, EXIT, 'vault_door'].map((id) => arcade.doors.get(id))) {
      pivot.rotation.y = closedAngle;
      pivot.updateWorldMatrix(true, true);
    }
  });
});

describe('the fire exit at work (V7)', () => {
  /** With nobody in the doorway until it is shut; the seconds it took. */
  const shuts = ({ step, world }: Arcade): number => {
    let t = 0;
    for (; t < 10 && world.isDoorOpen(EXIT); t += DT) step(HIDDEN, false);
    return t;
  };

  it('sounds its alarm once for each opening, shuts by itself 4 s after, and works again', async () => {
    const arcade = await start(below(29.8, 3));
    const { world, physics } = arcade;
    const rig = bar(arcade);
    const alarms = () => [rig.playAlarm.mock.calls.length, rig.raised.mock.calls.length,
      rig.toast.mock.calls.filter(([text]) => text === FIRE_EXIT_ALARM_TOAST).length];
    for (const opening of [1, 2]) {
      rig.push(inside);
      expect(arcade.world.isDoorOpen(EXIT)).toBe(true);
      expect([rig.playAlarm.mock.calls.length, rig.raised.mock.calls.length]).toEqual([opening, opening]);
      expect(rig.toast.mock.calls.filter(([text]) => text === FIRE_EXIT_ALARM_TOAST)).toHaveLength(opening);
      const seconds = shuts(arcade);
      expect(seconds).toBeGreaterThan(3.5);
      expect(seconds).toBeLessThan(5);
      // Its leaf takes a moment to swing home.
      for (let i = 0; i < 32; i++) arcade.step(HIDDEN, false);
    }
    // Pushed with it open: no second alarm, whether he stands in its leaf's way and holds it or it goes to.
    rig.push(inside);
    expect(alarms()).toEqual([3, 3, 3]);
    physics.getPlayerPosition.mockReturnValue(new THREE.Vector3(inside.x, 0, inside.z));
    rig.push(inside);
    expect([world.isDoorOpen(EXIT), ...alarms()]).toEqual([true, 3, 3, 3]);
    physics.getPlayerPosition.mockReturnValue(new THREE.Vector3(0, 0, 0));
    rig.push(inside);
    expect([world.isDoorOpen(EXIT), ...alarms()]).toEqual([false, 3, 3, 3]);
  }, LONG);

  it('stays open for whoever stands in its doorway, player or guard, and a new shift finds it shut', async () => {
    const arcade = await start(below(29.8, 3));
    const { world } = arcade;
    const { doorway } = doorSpec(EXIT)!;
    const away = { x: 0, z: 0 };
    for (const [player, guard] of [[doorway, away], [away, doorway]]) {
      bar(arcade).push(inside);
      for (let t = 0; t < 6; t += 0.25) world.updateOuterDoorTraffic([], player, [guard], 0.25);
      expect(world.isDoorOpen(EXIT)).toBe(true);
      world.closeStaffDoors();
      expect(world.isDoorOpen(EXIT)).toBe(false);
      expect(arcade.interactables.blockingDoors(inside, FIRE_STAIRS.top)).toEqual([EXIT]);
    }
    // A customer whose body reaches the leaf too, but not one who walks by.
    for (const [x, open] of [[12.76, true], [12.4, false]] as const) {
      world.closeStaffDoors();
      bar(arcade).push(inside);
      for (let t = 0; t < 6; t += 0.25) world.updateOuterDoorTraffic([{ x, z: 13 }], away, [], 0.25);
      expect(world.isDoorOpen(EXIT), `${x}`).toBe(open);
    }
  }, LONG);

  /** The recess in the hall's wall before the shut leaf: his feet can be anywhere up to a body before it. */
  const RECESS = Array.from({ length: 21 }, (_, i) => Number((12.7 + i / 100).toFixed(2)));

  it('the doorway before the shut leaf is the hall: no bar to push from there, and a catch there is none of the vault\'s', async () => {
    const arcade = await start({ x: 0, z: 0 });
    const rig = bar(arcade);
    for (const z of [12.65, 13, 13.35]) {
      for (let x = 12.5; x < 13.139; x += 0.01) {
        const at = { x, z };
        const label = `${x.toFixed(2)}, ${z}`;
        rig.push(at);
        expect(arcade.world.isDoorOpen(EXIT), label).toBe(false);
        expect([behindFireExit(at), isGuardOpenableDoor(EXIT, at), areaAt(at), isInVault(at)], label).toEqual([false, false, null, false]);
      }
      expect(behindFireExit({ x: 13.55, z })).toBe(true);
      // The same before the leaf of the keycard's door, where a camera or a guard would call it trespassing.
      for (let x = 28.8; x < 29.299; x += 0.01) {
        expect([areaAt({ x, z: z - 15 }), unlockedKeycardDoors(shift(), P, { x, z: z - 15 }).size], `${x.toFixed(2)}`).toEqual([null, 0]);
      }
      expect(isInVault({ x: 29.71, z: z - 15 })).toBe(true);
    }
    expect(rig.playAlarm).not.toHaveBeenCalled();
    expect(rig.raised).not.toHaveBeenCalled();
  }, LONG);

  it.each([10, 30, 60, 144, 240])('never shuts on somebody in its doorway, and nobody gets through it shut, at %i Hz', async (hz) => {
    const arcade = await start({ x: 0, z: 0 });
    const { world, physics, staticBoxes } = arcade;
    const doors = (world as unknown as { doors: Map<string, { collider: { id: number } }> }).doors;
    const body = await walker({ staticBoxes, doors } as never);
    body.setDoorCollider(doors.get(EXIT)!, true);
    physics.setColliderEnabled.mockImplementation((collider, enabled) => body.setDoorCollider({ collider }, enabled));
    const rig = bar(arcade);
    const dt = 1 / hz;
    const feet = () => body.physics.getPlayerPosition();
    let shutOnHim = 0;
    /** `early`: he is there this long before it would shut; until then nobody is. */
    for (const x of RECESS) for (const early of [1.5 * dt, 0.3, 4]) for (const pushing of [false, true]) {
      const label = `${x}, ${early.toFixed(3)} s early, ${pushing ? 'pushing' : 'standing'}`;
      world.closeStaffDoors();
      body.put({ x: 9, z: 13 });
      rig.push(inside);
      const alarms = rig.playAlarm.mock.calls.length;
      for (let t = dt; t < 4 - early; t += dt) world.updateOuterDoorTraffic([], { x: 9, z: 13 }, [], dt);
      expect(world.isDoorOpen(EXIT), label).toBe(true);
      body.put({ x, z: 13 });
      for (let t = 0, through = false; t < early + 1 && !through; t += dt) {
        const was = feet();
        world.updateOuterDoorTraffic([], { x: was.x, z: was.z }, [], dt);
        body.physics.stepAgents(); // as main.ts, with everybody's bodies, before he moves
        const now = pushing || t > early + 0.5 ? body.step({ x: 16, z: 13 }, dt) : was;
        if (world.isDoorOpen(EXIT)) {
          through = now.x > 13.6;
          continue;
        }
        shutOnHim++;
        // His body never in the leaf, whichever way he goes.
        expect(now.x, label).toBeLessThan(13.14 - 0.35 + 1e-3);
      }
      if (!world.isDoorOpen(EXIT)) {
        const at = { x: feet().x, z: feet().z };
        rig.push(at);
        expect(world.isDoorOpen(EXIT), label).toBe(false);
        expect(rig.playAlarm.mock.calls.length, label).toBe(alarms);
      }
    }
    // Clear of it, it does shut before him.
    expect(shutOnHim).toBeGreaterThan(0);
    body.physics.dispose();
  }, LONG);

  it('the hall\'s guard comes straight to whoever stands in its doorway, not round by the casino', async () => {
    // The last ones hold it open.
    for (const x of [12.74, 12.79, 12.85, 13, 13.1]) {
      const { guards, guard, step, caught, world } = await start({ x: 5, z: 10 });
      const at = { x, z: 13 };
      if (x > 12.79) world.toggleDoor(EXIT);
      guards.raiseAlarm(at);
      const on = new Set<string>();
      let t = 0;
      for (; t < 10 && !caught.mock.calls.length; t += DT) {
        step(eyeOf(at), true, [at]);
        on.add(stairAt(guard)?.id ?? areaAt(guard)?.id ?? 'hall');
      }
      expect(t, `${x}`).toBeLessThan(5);
      expect([...on], `${x}`).toEqual(['hall']);
    }
    // Reported there, and out of sight.
    for (const x of [12.79, 12.85]) {
      const { guards, guard, step } = await start({ x: 5, z: 10 });
      guards.raiseAlarm({ x, z: 13 });
      let nearest = Infinity;
      for (let t = 0; t < 8; t += DT) {
        step(HIDDEN, true);
        expect(stairAt(guard), `${x}`).toBeNull();
        expect(guard.x, `${x}`).toBeLessThan(17);
        nearest = Math.min(nearest, distanceOnFloor(guard, { x, z: 13 }));
      }
      expect(nearest, `${x}`).toBeLessThan(1.6);
    }
  }, LONG);

  it('no door with a leaf of its own shuts on a player in its doorway, key or no key', async () => {
    const { world, staticBoxes } = await start({ x: 0, z: 0 });
    const doors = (world as unknown as { doors: Map<string, { collider: { id: number }; inSweep?: unknown }> }).doors;
    let tried = 0;
    for (const { id, doorway, access } of DOOR_SPECS) {
      const door = doors.get(id)!;
      if (!door.inSweep) continue;
      const leaf = staticBoxes[door.collider.id - 1];
      const along = leaf.hx > leaf.hz ? 'x' : 'z';
      const across = along === 'x' ? 'z' : 'x';
      const [half, thick] = along === 'x' ? [leaf.hx, leaf.hz] : [leaf.hz, leaf.hx];
      for (const side of [-1, 1]) for (const aside of [-1, 0, 1]) for (let off = 0; off < PLAYER_RADIUS_M + 0.045; off += 0.01) {
        const at: Place = { x: 0, z: 0, floor: floorOf(doorway) };
        at[along] = leaf[along] + aside * (half - PLAYER_RADIUS_M);
        at[across] = leaf[across] + side * (thick + off);
        world.closeStaffDoors();
        if (!world.isDoorOpen(id)) world.toggleDoor(id);
        for (let i = 0; i < 10; i++) world.updateOuterDoorTraffic([], { x: 500, z: 500 }, [], 0.3);
        for (let i = 0; i < 10; i++) world.updateOuterDoorTraffic([], at, [], 1);
        if (access !== 'public' && access !== 'staff') expect(world.isDoorOpen(id), `${id}: ${off.toFixed(2)} m from it, side ${side}, ${aside}`).toBe(true);
        tried++;
      }
    }
    expect(tried).toBeGreaterThan(1000);
  }, LONG);
});

describe('the whole heist (V7)', () => {
  it.each([['back up the East stairs', EAST_STAIRS, []], ['by the fire exit', FIRE_STAIRS, [VAULT_CORNER]]] as const)('from the keycard to the front entrance, %s', async (_, stair, on) => {
    const arcade = await start(below(29.8, 3));
    const { world, interactables } = arcade;
    const doors = (world as unknown as { doors: Map<string, never> }).doors;
    const body = await walker({ staticBoxes: arcade.staticBoxes, doors });
    body.setDoorCollider(doors.get('vault_door')!, false);
    const act = (action: Action) => { const before = state; state = dispatch(state, action, () => 0.5); return state !== before; };
    const base = shift();
    let state: GameState = { ...base, shift: 5, deed: { ...base.deed, payments: 3, quotaStep: 4 } };
    /** What E would act on from where he stands, looking at `to`. */
    const aim = (to: THREE.Vector3) => {
      const { x, y, z } = body.physics.getPlayerPosition();
      const camera = new THREE.PerspectiveCamera();
      camera.position.set(x, y + EYE_HEIGHT_M, z);
      camera.lookAt(to);
      camera.updateMatrixWorld(true);
      return interactables.update(camera, state, P, {
        behindFireExit: y > -1 && x > 13, unlockedKeycardDoors: unlockedKeycardDoors(state, P, { x, z, floor: floorAtY(y) }),
      });
    };
    const lobbyDoor = new THREE.Vector3(29.1, 1.4, -2);
    body.put({ x: 27.9, z: -2 });
    expect(aim(lobbyDoor)).toMatchObject({ id: LOBBY_DOOR, prompt: KEYCARD_DOOR_LOCKED_PROMPT });
    const me = state.players[P];
    state = { ...state, players: { ...state.players, [P]: { ...me, pockets: { ...me.pockets, securityKeys: [{ shift: 5 }] } } } };
    expect(aim(lobbyDoor)).toMatchObject({ id: LOBBY_DOOR, actionable: true });
    // The code, from the manager's safe.
    expect(act({ type: 'SAFE_CRACK', playerId: P })).toBe(true);
    expect(isVaultCode(state, state.heist.code!)).toBe(true);
    expect(body.walk([...down(EAST_STAIRS).slice(1), VAULT_DOOR_FRONT, below(30.6, 7.4)], 1 / 60)).toBeNull();
    expect(aim(new THREE.Vector3(31.27, -4 + VAULT_KEYPAD.y, VAULT_KEYPAD.z))?.id).toBe('vault_keypad');
    expect(body.walk([VAULT_DOOR_FRONT, VAULT_SEARCH_POINT, below(34.2, 6.5)], 1 / 60)).toBeNull();
    expect(aim(new THREE.Vector3(35, -4 + 1.4, 6.5))?.id).toBe('vault_dials');
    for (const dial of [0, 1, 2] as const) expect(act({ type: 'HEIST_DIAL_OPEN', playerId: P, dial })).toBe(true);
    expect(carriesDeed(state)).toBe(true);
    // Out, with the deed in his hands.
    expect(body.walk([VAULT_DOOR_FRONT, ...on, ...up(stair).slice(0, -1)], 1 / 60)).toBeNull();
    if (stair === FIRE_STAIRS) {
      expect(aim(new THREE.Vector3(13, 1.2, 13))).toMatchObject({ id: EXIT, actionable: true });
      const rig = bar(arcade);
      rig.push(inside);
      expect(rig.playAlarm).toHaveBeenCalledOnce();
    }
    const last = stair === FIRE_STAIRS ? { x: 9.5, z: 0 } : { x: 12, z: 0 };
    const hall = planRoute(createGuardNavigationGraph(), last, { x: -1, z: -21.5 }, (a, b) => interactables.canWalk(a, b))!;
    expect(body.walk([stair.top, ...(stair === FIRE_STAIRS ? [{ x: 9.5, z: 12 }] : [{ x: 21, z: 0 }]), last, ...hall], 1 / 60)).toBeNull();
    expect(aim(new THREE.Vector3(-1, 1.6, -22.82))).toMatchObject({ id: 'front_entrance', actionable: true });
    expect(act({ type: 'HEIST_ESCAPE', playerId: P })).toBe(true);
    expect(state.heist.deed).not.toBe('hands');
    body.physics.dispose();
  }, LONG);
});

describe('hunts over the vault\'s two stairs (V7)', () => {
  /** After one report of a player who stands still at `at`: seconds until he is caught. */
  let hunted: Arcade | undefined;
  const found = async (from: XZ, at: XZ, seconds: number, every = Infinity) => {
    startAgain(hunted ??= await start(from), from);
    const { guards, step, caught } = hunted;
    for (let t = 0, next = 0; t < seconds; t += DT) {
      if (t >= next) {
        guards.raiseAlarm(placeOf(at));
        next += every;
      }
      step(eyeOf(at), true);
      if (caught.mock.calls.length) return t;
    }
    return Infinity;
  };

  it.each<[string, XZ]>([
    ['the East stairs, behind the door', { x: 29.75, z: -2.6 }], ['the upper flight', { x: 32.8, z: -1.4 }],
    ['the landing\'s North corner', { x: 35.7, z: -2.6 }], ['the landing\'s South corner', { x: 35.7, z: 0.8 }], ['the lower flight', below(32, 0.8)],
    ['the fire stairs, by the exit', { x: 14.5, z: 12.6 }], ['the upper flight', { x: 13.6, z: 15.5 }],
    ['the landing\'s West corner', { x: 13.6, z: 18.4 }], ['the landing\'s East corner', { x: 16.4, z: 18.4 }], ['the lower flight', below(16.4, 15)],
  ])('nobody is safe standing still on %s', async (_, at) => {
    // From the hallway, from the casino and from the arcade hall; and with the deed he is told of every 10 s.
    expect(await found(VAULT_DOOR_FRONT, at, 25)).toBeLessThan(25);
    expect(await found({ x: 23, z: 0 }, at, 40)).toBeLessThan(40);
    expect(await found({ x: 9.5, z: 8 }, at, 40, 10)).toBeLessThan(40);
  }, LONG);

  it('in by one stair and out by the other with the deed: the guard follows all the way, and it is still open to run', async () => {
    for (const [first, second, from, out] of [
      [EAST_STAIRS, FIRE_STAIRS, { x: 25, z: -2 }, [{ x: 9.5, z: 12 }, { x: 4, z: 10 }]],
      [FIRE_STAIRS, EAST_STAIRS, { x: 14.05, z: 13 }, [{ x: 23, z: 0 }, { x: 19, z: 0 }]],
    ] as const) {
      const arcade = await start(from, first === EAST_STAIRS ? Math.PI / 2 : 0);
      const { guard, guards, step, caught, world } = arcade;
      const rig = bar(arcade);
      const [begin, ...rest] = [...down(first).slice(first === FIRE_STAIRS ? 2 : 0),
        ...(first === EAST_STAIRS ? [VAULT_DOOR_FRONT, VAULT_CORNER] : [VAULT_CORNER, VAULT_DOOR_FRONT]), ...up(second), ...out];
      const player = runner(begin, rest, SPRINT);
      const alert = new DeedAlert();
      const guardOn = new Set<string>();
      let pushed = false;
      const end = out[out.length - 1];
      let t = 0;
      for (; t < 30 && flatDistance(player.at, end) > 0.1 && !caught.mock.calls.length; t += DT) {
        player.step();
        if (second === FIRE_STAIRS && !pushed && floorOf(player.at) === 0 && flatDistance(player.at, inside) < 0.6) {
          rig.push(player.at);
          pushed = true;
        }
        if (second === EAST_STAIRS && !world.isDoorOpen(LOBBY_DOOR) && flatDistance(player.at, { x: 30, z: -2 }) < 1) world.toggleDoor(LOBBY_DOOR);
        if (alert.step(DT, true)) guards.raiseAlarm(placeOf(player.at));
        step(eyeOf(player.at), true, [player.at]);
        guardOn.add(stairAt(guard)?.id ?? areaAt(guard)?.id ?? 'out');
      }
      // One guard alone does not stop a runner.
      expect(caught.mock.calls.length, first.id).toBe(0);
      expect(t).toBeLessThan(30);
      expect(pushed).toBe(second === FIRE_STAIRS);
      // He comes out after him, by either stair.
      for (let i = 0; i < 25 / DT && !(floorOf(guard) === 0 && areaAt(guard) === null); i++) {
        if (alert.step(DT, true)) guards.raiseAlarm(placeOf(end));
        step(eyeOf(end), true);
      }
      expect(guardOn.has(first.id), first.id).toBe(true);
      expect(floorOf(guard), first.id).toBe(0);
      expect(areaAt(guard), first.id).toBeNull();
    }
  }, LONG);

  it('nobody in the casino or the hall straight above sees or hears anybody in it, nor is seen from it', async () => {
    for (const spot of [{ x: 24, z: 12.5 }, { x: 19, z: 12.5 }, { x: 28.2, z: 6.5 }]) {
      const { guards, step, caught, guard } = await start(spot);
      for (const dx of [-0.5, 0, 0.5]) {
        for (let i = 0; i < 16; i++) step(eyeOf(below(spot.x + dx, spot.z)), true);
        expect(guards.isPursuing()).toBe(false);
        expect(caught).not.toHaveBeenCalled();
        // By walking the vault's passage is far, whatever lies between.
        expect(guards.hearNoise(below(spot.x + dx, spot.z), 15)).toBeNull();
        expect(floorOf(guard)).toBe(0);
      }
      const other = await start(below(spot.x, spot.z));
      for (let i = 0; i < 16; i++) other.step(eyeOf({ x: other.guard.x, z: other.guard.z }), true);
      expect(other.guards.isPursuing()).toBe(false);
    }
  });

  it('a noise at the dials is heard in the middle of the casino, and not out in the arcade hall', async () => {
    const { guards } = await start({ x: 0, z: 0 });
    const walk = (at: XZ) => guards.pathDistance(VAULT_SEARCH_POINT, at, true);
    expect(walk({ x: 23, z: 0 })).toBeLessThan(VAULT_NOISE_RANGE_M);
    // All over the casino, and no farther than just past the arch.
    const casino = createGuardNavigationGraph().filter((n) => floorOf(n) === 0 && n.x > 17 && n.x < 28.5 && Math.abs(n.z) < 17 && !n.zone && !stairAt(n) && areaAt(n) === null);
    expect(casino.length).toBeGreaterThan(8);
    expect(Math.max(...casino.map(walk))).toBeLessThanOrEqual(VAULT_NOISE_RANGE_M);
    for (const at of [{ x: 0, z: 0 }, { x: 9.5, z: 12 }, { x: 11.3, z: 13 }]) expect(walk(at), `${at.x}, ${at.z}`).toBeGreaterThan(VAULT_NOISE_RANGE_M);
  });

  it('a thief caught on its far side has time for the way up, and the arrow leads him by the stairs', async () => {
    const { guards } = await start({ x: 0, z: 0 });
    for (const at of [VAULT_SEARCH_POINT, VAULT_CORNER, FIRE_STAIRS.bottom, ...FIRE_STAIRS.via, FIRE_STAIRS.corner, ...EAST_STAIRS.via]) {
      for (const cabinet of [{ x: 0, z: 10 }, { x: -20, z: -10 }]) {
        expect(guards.pathDistance(at, cabinet) / 4.8, `${at.x}, ${at.z}`).toBeLessThan(ESCORT_TIME_LIMIT_S * 0.7);
        // Following the arrow, straight on from stop to stop, he gets off the stairs or to the foot of one of these two.
        const p: Place = placeOf(at);
        const seen: XZ[] = [];
        for (let i = 0; i < 12 && flatDistance(p, cabinet) > 0.5; i++) {
          const stop = firstStop(p, cabinet);
          seen.push(stop);
          walkTowards(p, stop, 1);
        }
        expect(flatDistance(p, cabinet), JSON.stringify(seen)).toBeLessThan(0.5);
        expect(seen.some((s) => s === EAST_STAIRS.top || s === FIRE_STAIRS.top), JSON.stringify(seen)).toBe(true);
      }
    }
  });

  it('the bell and a new shift in the middle of a chase over either stair: every guard is on his own floor again, every door shut', async () => {
    for (const stair of [EAST_STAIRS, FIRE_STAIRS]) {
      const arcade = await start(stair.bottom);
      const { guards, step, world } = arcade;
      const player = runner(stair.via[1], [...up(stair).slice(2)], 5);
      for (let i = 0; i < 24; i++) {
        player.step();
        step(eyeOf(player.at), true, [player.at]);
      }
      expect(guards.getAgents().some((g) => stairAt(g) === stair), stair.id).toBe(true);
      guards.reset(2);
      world.closeStaffDoors();
      for (const g of guards.getAgents()) expect([floorOf(g), stairAt(g), g.mode, areaAt(g)?.kind === 'locked_room']).toEqual([g.home, null, 'patrolling', false]);
      expect(guards.getAgents().map((g) => g.home)).toEqual([0, 0, 0, 0, -1]);
      for (const id of [LOBBY_DOOR, EXIT, 'vault_door'] as const) expect(world.isDoorOpen(id), id).toBe(false);
    }
    expect(isGuardOpenableDoor(EXIT, FIRE_STAIRS.top)).toBe(false);
  });
});
