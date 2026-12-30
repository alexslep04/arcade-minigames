import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FIRE_EXIT_ALARM_TOAST, VAULT_NOISE_RANGE_M, heistCatchLine, pushFireExit } from '../../src/heistFlow';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { isAlarmActive } from '../../src/sim/staffWing';
import type { Action, GameState } from '../../src/sim/types';
import { BASEMENT_EAST_BOUNDS, BASEMENT_OPEN, BASEMENT_WEST_BOUNDS } from '../../src/world/basementLayout';
import { areaAt, areaSpec, doorSpec, mayOpen, opensFrom } from '../../src/world/doorRegistry';
import {
  EAST_STAIRS,
  EYE_HEIGHT_M,
  FIRE_STAIRS,
  distanceOnFloor,
  flatDistance,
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
import { FIRE_EXIT_NO_HANDLE_PROMPT } from '../../src/world/interactables';
import { isInVault } from '../../src/world/lockedRooms';
import { planRoute } from '../../src/world/navPlan';
import { createGuardNavigationGraph, isGuardOpenableDoor } from '../../src/world/scene';
import { FIRE_EXIT_DOOR_ID, VAULT_HALLWAY, VAULT_PASSAGE, VAULT_ROOM_BOUNDS, VAULT_SEARCH_POINT } from '../../src/world/vaultLayout';
import { walker } from './basementWalk';
import { buildArcade } from './buildArcade';
import { floorWalk } from './floorWalk';
import { DT, HIDDEN, guardArcade } from './guardArcade';
import { createMock2dDocument } from './mock2d';

const LONG = 90_000;
const below = (x: number, z: number): XZ => ({ x, z, floor: -1 });
const eyeOf = (p: XZ) => new THREE.Vector3(p.x, groundY(p) + EYE_HEIGHT_M, p.z);
const up = (stair: StairSpec) => [...stairLine(stair)].reverse();
const middle = (r: { minX: number; maxX: number; minZ: number; maxZ: number }): XZ => below((r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2);
/** In the hallway: before the vault's door, and where the passage begins. */
const [BEFORE_VAULT, CORNER] = [below(29.8, 6.5), below(29.8, 12.5)];
const CASINO: XZ = { x: 23, z: 0 };
const HALL: XZ = { x: 9.5, z: 12 };
const ENTRANCE = { x: -1, z: -21.5 };
const EXIT = FIRE_EXIT_DOOR_ID;

const shift = (): GameState => dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
const start = async (at: XZ, yaw = 0) => {
  const arcade = await guardArcade(at);
  Object.assign(arcade.guard, placeOf(at), { floor: floorOf(at), yaw });
  return arcade;
};
/** The deed on him, or not, and everything that pushing the bar does. */
function exitRig(arcade: Awaited<ReturnType<typeof guardArcade>>) {
  let state = shift();
  const sound = { playAlarm: vi.fn(), playWrong: vi.fn(), playUiClick: vi.fn() };
  const toast = vi.fn();
  const push = (player: XZ, more: { escorted?: boolean; live?: boolean } = {}) => pushFireExit(player, {
    world: arcade.world, live: true, escorted: false, sound, toast,
    applyAction: (action: Action) => (state = dispatch(state, action)),
    raiseAlarm: (at, heading) => { arcade.guards.raiseAlarm(at, heading); },
    ...more,
  });
  return { push, sound, toast, get state() { return state; } };
}

describe("the vault's side of the basement (V7)", () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Awaited<ReturnType<typeof buildArcade>>;
  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
  });
  afterAll(() => mock.restore());

  /** The way there with only these doors to open. */
  const way = (from: XZ, to: XZ, ...doors: string[]) => planRoute(createGuardNavigationGraph(), from, to,
    (a, b) => arcade.interactables.canWalk(a, b, (id) => doors.includes(id)));

  it('there is no way from the vault side to the West side of the basement', () => {
    const west = BASEMENT_OPEN.filter((r) => r.maxX - r.minX > 1 && r.maxZ - r.minZ > 1).map(middle);
    // On foot, by the ground alone; and each side is whole.
    const reaches = floorWalk(arcade.world.getStaticFloor(-1)).reachableFrom([BEFORE_VAULT]);
    for (const p of [CORNER, EAST_STAIRS.bottom, FIRE_STAIRS.bottom, middle(VAULT_PASSAGE)]) expect(reaches(p), `${p.x}, ${p.z}`).toBe(true);
    for (const p of west) expect(reaches(p), `${p.x}, ${p.z}`).toBe(false);
    // Through any door down there, only over the middle floor.
    for (const p of west) {
      const route = way(BEFORE_VAULT, p, 'vault_door', 'electrical_door', 'electrical_storage_door', 'prize_cage_door', 'vault_lobby_door', 'south_stairs_door');
      expect(route!.some((at) => floorOf(at) === 0 && !stairAt(at)), `${p.x}, ${p.z}`).toBe(true);
      expect(way(BEFORE_VAULT, p, 'vault_door', 'electrical_door', 'electrical_storage_door', 'prize_cage_door')).toBeNull();
    }
    // Nor sight, from anywhere on one side to anywhere on the other, at any height under the ceiling.
    const vaultSide = [BEFORE_VAULT, CORNER, middle(VAULT_PASSAGE), below(16, 11.6), FIRE_STAIRS.bottom, FIRE_STAIRS.via[1], EAST_STAIRS.bottom];
    for (const a of vaultSide) for (const b of [...west, below(8, 23), below(8, 24.5)]) for (const h of [0.2, 1.65, 3]) {
      expect(arcade.interactables.hasLineOfSight(new THREE.Vector3(a.x, groundY(a) + h, a.z), new THREE.Vector3(b.x, -4 + h, b.z))).toBe(false);
    }
    // More than a metre of solid ground between the two, all along and all the way up.
    const solidAt = (x: number, y: number, z: number) => arcade.staticBoxes.some((b) =>
      Math.abs(b.x - x) <= b.hx && Math.abs(b.y - y) <= b.hy && Math.abs(b.z - z) <= b.hz);
    expect(BASEMENT_EAST_BOUNDS.minX - BASEMENT_WEST_BOUNDS.maxX).toBeGreaterThan(1);
    for (let z = BASEMENT_EAST_BOUNDS.minZ + 0.1; z < BASEMENT_EAST_BOUNDS.maxZ; z += 0.5) {
      for (const x of [12.1, 12.6, 13.05]) for (const y of [-3.9, -2, -0.6]) expect(solidAt(x, y, z), `${x}, ${y}, ${z}`).toBe(true);
    }
  });

  it('the vault side has two ways out', async () => {
    expect(way(BEFORE_VAULT, CASINO)).toBeNull();
    expect(way(BEFORE_VAULT, CASINO, 'vault_lobby_door')!.some((p) => stairAt(p) === EAST_STAIRS)).toBe(true);
    expect(way(BEFORE_VAULT, HALL, EXIT)!.some((p) => stairAt(p) === FIRE_STAIRS)).toBe(true);
    // And out of the vault itself, by its own door.
    for (const id of ['vault_lobby_door', EXIT]) expect(way(VAULT_SEARCH_POINT, HALL, 'vault_door', id), id).not.toBeNull();
    // With the player's own body, from the vault to the casino and to the hall.
    const body = await walker(arcade);
    body.setDoorCollider(arcade.doors.get('vault_door'), false);
    for (const [stair, on, end] of [[EAST_STAIRS, [], CASINO], [FIRE_STAIRS, [CORNER], HALL]] as const) {
      body.put(VAULT_SEARCH_POINT);
      expect(body.walk([BEFORE_VAULT, ...on, ...up(stair), end], 1 / 60), stair.id).toBeNull();
      expect(body.physics.getPlayerPosition().y).toBeCloseTo(0, 1);
    }
    body.physics.dispose();
  });
});

describe('the fire exit (V7)', () => {
  const inside: XZ = { x: 14.05, z: 13 };
  const outside: Place = { x: 11.9, z: 13 };

  it('the fire exit marks the outfit and sends the guards', async () => {
    const arcade = await start({ x: 0, z: 0 });
    const rig = exitRig(arcade);
    expect(isAlarmActive(rig.state.players[P])).toBe(false);
    rig.push(inside);
    expect(arcade.world.isDoorOpen(EXIT)).toBe(true);
    expect(isAlarmActive(rig.state.players[P])).toBe(true);
    expect(rig.state.players[P].wardrobe.wantedOutfitsThisShift).toEqual([rig.state.players[P].wardrobe.equipped]);
    expect(rig.sound.playAlarm).toHaveBeenCalledTimes(1);
    expect(rig.toast.mock.calls.map(([text]) => text)).toEqual([FIRE_EXIT_ALARM_TOAST]);
    expect(arcade.guards.getAgents().every((g) => g.mode === 'investigating')).toBe(true);
    // To the hall's side of it, where whoever opened it comes out.
    let nearest = Infinity;
    for (let t = 0; t < 8; t += DT) {
      arcade.step(HIDDEN, true);
      nearest = Math.min(nearest, distanceOnFloor(arcade.guard, FIRE_STAIRS.top));
    }
    expect(nearest).toBeLessThan(2.5);
  });

  it('it does not open from the hall', async () => {
    const arcade = await start({ x: 0, z: 0 });
    const spec = doorSpec(EXIT)!;
    expect([spec.access, spec.area, spec.autoCloseSeconds]).toEqual(['exit', 'vault_lobby', 4]);
    expect((['customer', 'worker', 'guard'] as const).map((user) => mayOpen(user, 'exit'))).toEqual([false, false, true]);
    expect([opensFrom(spec, inside), opensFrom(spec, outside), opensFrom(spec, HALL)]).toEqual([true, false, false]);
    expect([isGuardOpenableDoor(EXIT, inside), isGuardOpenableDoor(EXIT, outside)]).toEqual([true, false]);
    const rig = exitRig(arcade);
    // Nor from the doorway's recess, right before the shut leaf.
    for (const x of [outside.x, 12.6, 12.79, 12.83, 13, 13.13]) {
      expect([opensFrom(spec, { x, z: 13 }), isGuardOpenableDoor(EXIT, { x, z: 13 })], `${x}`).toEqual([false, false]);
      rig.toast.mockClear();
      rig.push({ x, z: 13 });
      expect(arcade.world.isDoorOpen(EXIT), `${x}`).toBe(false);
      expect(rig.toast.mock.calls.map(([text]) => text), `${x}`).toEqual([FIRE_EXIT_NO_HANDLE_PROMPT]);
    }
    expect(rig.sound.playAlarm).not.toHaveBeenCalled();
    expect(isAlarmActive(rig.state.players[P])).toBe(false);
    // Nor for a guard who is called to the passage behind it: he goes round by the East stairs.
    Object.assign(arcade.guard, HALL, { floor: 0 });
    arcade.guards.investigateAt(FIRE_STAIRS.bottom, 5);
    const climbed = new Set<string>();
    for (let t = 0; t < 40 && arcade.guard.mode === 'investigating' && floorOf(arcade.guard) === 0; t += DT) {
      arcade.step(HIDDEN, false);
      climbed.add(stairAt(arcade.guard)?.id ?? '');
    }
    expect(floorOf(arcade.guard)).toBe(-1);
    expect([climbed.has('east_stairs'), climbed.has('fire_stairs')]).toEqual([true, false]);
    expect(arcade.opened).not.toContain(EXIT);
  }, LONG);

  it('guards follow through it', async () => {
    const arcade = await start(below(24, 12.5), -Math.PI / 2);
    const rig = exitRig(arcade);
    const at: Place = placeOf(below(19, 12.5));
    const route = [...up(FIRE_STAIRS), HALL, { x: 0, z: 10 }, { x: -9, z: 10 }];
    let through = false;
    for (let t = 0; t < 30 && route.length && !arcade.caught.mock.calls.length; t += DT) {
      if (!through && flatDistance(at, route[0]) < 0.3 && route[0].x > 13 && floorOf(route[0]) === 0 && route[0].z === 13) { rig.push(at); through = true; }
      const gap = flatDistance(at, route[0]);
      walkTowards(at, route[0], Math.min(1, 6 * DT / Math.max(gap, 1e-9)));
      if (gap < 0.2) route.shift();
      arcade.step(eyeOf(at), true, [at]);
    }
    expect(through).toBe(true);
    // Out after him by the same stairs, up in the hall.
    expect(floorOf(arcade.guard)).toBe(0);
    expect(arcade.guard.x).toBeLessThan(13);
    expect(areaAt(arcade.guard)).toBeNull();
  }, LONG);
});

describe('the heist downstairs (V7)', () => {
  it('a mistake at a dial brings the guard nearest by walking, over the stairs', async () => {
    const arcade = await start(CASINO);
    const { guards, guard, step, search } = arcade;
    const [, other] = guards.getAgents();
    // Straight up over the vault, but far on foot: he is not the one.
    Object.assign(other, { x: 14.9, z: 0 });
    expect(flatDistance(other, VAULT_SEARCH_POINT)).toBeGreaterThan(0);
    expect(guards.pathDistance(guard, VAULT_SEARCH_POINT)).toBeLessThan(guards.pathDistance(other, VAULT_SEARCH_POINT));
    expect(guards.hearNoise(VAULT_SEARCH_POINT, VAULT_NOISE_RANGE_M)).toBe(guard.id);
    const climbed = new Set<string>();
    for (let t = 0; t < 30 && areaAt(guard)?.id !== 'vault'; t += DT) {
      step(HIDDEN, false);
      climbed.add(stairAt(guard)?.id ?? '');
    }
    expect(climbed.has('east_stairs')).toBe(true);
    expect(search(areaSpec('vault').searchPoints).looked).toEqual([0]);
  }, LONG);

  it("a catch in the vault or its hallway is the heist's", () => {
    const heist: GameState = { ...shift(), deed: { ...shift().deed, payments: 3 } };
    const spots = [middle(VAULT_ROOM_BOUNDS), below(31.4, 6.5), middle(VAULT_HALLWAY), middle(VAULT_PASSAGE), CORNER,
      ...[EAST_STAIRS, FIRE_STAIRS].flatMap((stair) => [...stair.via, stair.bottom, middle(stair.well!.foot), { ...middle(stair.well!.head), floor: 0 as const },
        ...stair.via.map((p) => ({ ...p, floor: -1 as const }))]),
      // In both doorways too, from the shut leaf on.
      { x: 29.31, z: -2 }, { x: 13.15, z: 13 }];
    for (const spot of spots) {
      expect(isInVault(spot), `${spot.x}, ${spot.z}, ${floorOf(spot)}`).toBe(true);
      expect(heistCatchLine(heist, isInVault(spot))).toBe('The vault is sealed until next shift.');
    }
    // Not out in the casino or the hall, nor straight over the hallway and the vault, nor on the West side.
    for (const spot of [CASINO, HALL, { x: 27.6, z: -2 }, { x: 11.9, z: 13 }, { x: 28.95, z: -2 }, { x: 29.17, z: -2 }, { x: 12.79, z: 13 }, { x: 13, z: 13 }, { x: 28.5, z: 6.5 }, { x: 33, z: 6.5 }, { x: 22, z: 12.5 }, below(-1.5, 12)]) {
      expect(isInVault(spot), `${spot.x}, ${spot.z}`).toBe(false);
    }
  });

  it('the deed can be carried out by either stair to the front entrance', async () => {
    const mock = createMock2dDocument();
    const arcade = await buildArcade();
    mock.restore();
    const body = await walker(arcade);
    body.setDoorCollider(arcade.doors.get('vault_door'), false);
    for (const [stair, on, out] of [
      [EAST_STAIRS, [], [{ x: 21, z: 0 }, { x: 12, z: 0 }]],
      [FIRE_STAIRS, [CORNER], [HALL, { x: 9.5, z: 0 }]],
    ] as const) {
      const from = [...on, ...up(stair), ...out];
      const last = from[from.length - 1];
      const hall = planRoute(createGuardNavigationGraph(), last, ENTRANCE, (a, b) => arcade.interactables.canWalk(a, b))!;
      expect(hall).not.toBeNull();
      body.put(VAULT_SEARCH_POINT);
      expect(body.walk([BEFORE_VAULT, ...from, ...hall], 1 / 60), stair.id).toBeNull();
      const at = body.physics.getPlayerPosition();
      const camera = new THREE.PerspectiveCamera();
      camera.position.set(at.x, 1.65, at.z);
      camera.lookAt(-1, 1.6, -22.82);
      camera.updateMatrixWorld(true);
      const state = { ...shift(), heist: { ...shift().heist, deed: 'hands' as const } };
      expect(arcade.interactables.update(camera, state, P)?.id, stair.id).toBe('front_entrance');
    }
    body.physics.dispose();
  }, LONG);
});
