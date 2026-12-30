import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { JobActions } from '../../src/jobActions';
import { LOCAL_PLAYER_ID as P, STOCKROOM_TICKETS, WING_HOLD_SECONDS } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { heldItem } from '../../src/sim/equipment';
import type { GameState, JobType } from '../../src/sim/types';
import { StaffWingActions, type WingHoldId } from '../../src/staffWingActions';
import { areaAt, doorSpec } from '../../src/world/doorRegistry';
import { eyeLevelAt, groundY, type XZ } from '../../src/world/floors';
import { wingContext, type DoorInteractableId, type InteractableId } from '../../src/world/interactables';
import { VENDING_MACHINES } from '../../src/world/jobSpots';
import { JobProps } from '../../src/world/jobProps';
import { planRoute } from '../../src/world/navPlan';
import { PLAYER_RADIUS_M } from '../../src/world/physics';
import { createGuardNavigationGraph } from '../../src/world/scene';
import {
  DRINKS_FRIDGE,
  PRIZE_CAGE_BOUNDS,
  SOAP_SHELF,
  STOCKROOM_BOXES,
  STOCKROOM_DISGUISE_CRATE,
  STOCKROOM_SHELVES,
  STOCKROOM_TICKET_CRATE,
  STORAGE_AISLES,
  STORAGE_RACKS,
} from '../../src/world/storageLayout';
import { walker } from './basementWalk';
import { buildArcade } from './buildArcade';
import { floorWalk } from './floorWalk';
import { DT, guardArcade } from './guardArcade';
import { createMock2dDocument } from './mock2d';

const LOBBY: XZ = { x: -4, z: -14 };
const below = (x: number, z: number): XZ => ({ x, z, floor: -1 });
const eyeAt = (p: XZ) => new THREE.Vector3(p.x, eyeLevelAt(p), p.z);

/** The player's camera there, looking at a point. */
function aim(from: XZ, target: THREE.Vector3): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera();
  camera.position.copy(eyeAt(from));
  camera.lookAt(target);
  camera.updateMatrixWorld(true);
  return camera;
}

/** A shift with these jobs open, and the player's own hands in it. */
function jobsOf(...list: [JobType, number][]) {
  let state: GameState = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
  state = {
    ...state,
    jobs: { ...state.jobs, list: list.map(([type, target], i) => ({ id: `job_${i}`, type, target, status: 'open' as const, progress: 0 })) },
  };
  const toasts: string[] = [];
  const hands = new JobActions({
    getState: () => state,
    applyAction: (action) => (state = dispatch(state, action)),
    toast: (message) => toasts.push(message),
    sound: { playCoinInsert: vi.fn(), playUiClick: vi.fn(), playLose: vi.fn() },
    rng: () => 0, playerPosition: () => LOBBY, openWiring: vi.fn(), pickGlass: () => false,
  });
  return { hands, toasts, get state() { return state; } };
}

/** The player's hold on a theft; `seen` decides whether anybody watches. */
function thief(seen: () => boolean = () => false) {
  let state: GameState = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
  const toasts: string[] = [];
  const alertGuards = vi.fn();
  const wing = new StaffWingActions({
    getState: () => state,
    dispatch: (action) => { state = dispatch(state, action, () => 0); },
    witnessed: seen, alertGuards, toast: (message) => toasts.push(message), sound: { playCoinInsert: vi.fn(), playWrong: vi.fn() },
  });
  const hold = (id: WingHoldId, at: XZ, seconds = WING_HOLD_SECONDS + 0.1) => {
    wing.start(id);
    for (let t = 0; t < seconds; t += 1 / 60) wing.update(1 / 60, at, true);
  };
  return { hold, toasts, alertGuards, get state() { return state; } };
}

describe('the storage hall and the prize cage (V7)', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Awaited<ReturnType<typeof buildArcade>>;
  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
  });
  afterAll(() => {
    mock.restore();
    vi.restoreAllMocks();
  });
  const swing = (id: string, share: number) => {
    const { pivot, openAngle, closedAngle } = arcade.doors.get(id);
    pivot.rotation.y = closedAngle + (openAngle - closedAngle) * share;
    pivot.updateWorldMatrix(true, true);
  };
  beforeEach(() => {
    for (const id of arcade.doors.keys()) swing(id, 0);
  });

  const graph = createGuardNavigationGraph();
  const objectOf = (id: string) =>
    (arcade.interactables as unknown as { objects: Map<string, THREE.Object3D> }).objects.get(id)!;
  const middleOf = (id: string) => new THREE.Box3().setFromObject(objectOf(id)).getCenter(new THREE.Vector3());
  /** No keycard and no code. */
  const staffDoor = (id: DoorInteractableId) => ['public', 'staff'].includes(doorSpec(id)!.access);
  const way = (from: XZ, to: XZ) => planRoute(graph, from, to, (a, b) => arcade.interactables.canWalk(a, b, staffDoor))!;
  /** The player's body, with every door open that needs no keycard. */
  const body = async () => {
    const made = await walker(arcade);
    for (const id of arcade.doors.keys()) if (staffDoor(id)) made.setDoorCollider(arcade.doors.get(id), false);
    return made;
  };
  /** Somewhere with room to stand from where aiming at the thing offers it. */
  const standFor = (id: string, state: GameState): XZ => {
    const target = middleOf(id);
    const floor = target.y < -0.4 ? -1 : 0;
    for (const out of [0.8, 1, 1.2, 1.4]) {
      for (let k = 0; k < 16; k++) {
        const at: XZ = { x: target.x + Math.cos(k * Math.PI / 8) * out, z: target.z + Math.sin(k * Math.PI / 8) * out, floor };
        if (arcade.world.getStaticFloor(floor).blockedDisc(at.x, at.z, PLAYER_RADIUS_M)) continue;
        if (arcade.interactables.update(aim(at, target), state, P)?.id === id) return at;
      }
    }
    throw new Error(`Nowhere to use ${id} from`);
  };

  it('soap, drinks and prize boxes are fetched from the basement and handed in upstairs', async () => {
    const player = await body();
    const rounds = [
      { type: 'refill_soap', supply: SOAP_SHELF, prompt: '[E] Take Soap Refill (Job)', handIn: 'soap_dispenser_0', times: 1 },
      { type: 'restock_vending', supply: DRINKS_FRIDGE, prompt: '[E] Take Drinks Crate (Job)', handIn: VENDING_MACHINES[0].id, times: 1 },
      { type: 'restock_stockroom', supply: STOCKROOM_BOXES, prompt: null, handIn: 'prize_counter', times: 2 },
    ] as const;
    for (const { type, supply, prompt, handIn, times } of rounds) {
      const job = jobsOf([type, 0]);
      const cash = job.state.players[P].cashCents;
      new JobProps(arcade.scene, arcade.interactables).sync(job.state.jobs);
      arcade.scene.updateMatrixWorld(true);
      expect(supply.floor, type).toBe(-1);
      const counter = standFor(handIn, job.state);
      let at = counter;
      for (let i = 0; i < times; i++) {
        player.put(at);
        expect(player.walk(way(at, supply.stand), 1 / 60), `${type}, down`).toBeNull();
        expect(player.physics.getPlayerPosition().y).toBeCloseTo(groundY(supply.stand), 2);
        const hit = arcade.interactables.update(aim(supply.stand, middleOf(supply.id)), job.state, P)!;
        expect([hit.id, hit.actionable], type).toEqual([supply.id, true]);
        if (prompt) expect(hit.prompt).toBe(prompt);
        expect(job.hands.interact(hit.id)).toBe(true);
        expect(heldItem(job.state, P), type).not.toBeNull();
        expect(player.walk(way(supply.stand, counter), 1 / 60), `${type}, up`).toBeNull();
        at = counter;
        const there = arcade.interactables.update(aim(counter, middleOf(handIn)), job.state, P)!;
        expect([there.id, there.actionable], type).toEqual([handIn, true]);
        job.hands.interact(there.id);
        expect(heldItem(job.state, P), type).toBeNull();
      }
      expect(job.state.jobs.list[0].status, type).toBe('done');
      // The job's $3, and $5 for the board it finishes.
      expect(job.state.players[P].cashCents - cash, type).toBe(800);
    }
    player.physics.dispose();
    // Nothing of them is left in the maintenance room.
    for (const { id } of [DRINKS_FRIDGE, SOAP_SHELF]) expect(middleOf(id).y, id).toBeLessThan(-1);
  }, 60_000);

  it("a guard sees a theft through the cage's wire", async () => {
    const watch = below(-9, 12.9);
    const { guards, guard, interactables, caught, step } = await guardArcade(watch);
    const at = STOCKROOM_DISGUISE_CRATE.stand;
    Object.assign(guard, { yaw: Math.atan2(at.x - watch.x, at.z - watch.z) });
    expect(guards.hasLineOfSight(eyeAt(at))).toBe(true);
    const t = thief(() => guards.hasLineOfSight(eyeAt(at)));
    t.hold('stockroom_ticket_crate', STOCKROOM_TICKET_CRATE.stand);
    expect(t.state.tickets).toBe(STOCKROOM_TICKETS);
    expect(t.alertGuards).toHaveBeenCalledTimes(1);
    expect(t.state.players[P].wardrobe.wantedOutfitsThisShift.length > 0).toBe(true);

    // The wire lets a look through, but neither a body nor a hand, from either of its sides.
    const inside = below(-7, 13.2);
    for (const outside of [below(-8, 13.2), below(-7, 14.6)]) {
      expect(interactables.hasLineOfSight(eyeAt(outside), eyeAt(inside))).toBe(true);
      expect(interactables.canWalk(outside, inside)).toBe(false);
      expect(interactables.canWalk(outside, inside, () => true)).toBe(false);
    }
    const job = jobsOf(['restock_stockroom', 0]);
    const boxes = new THREE.Vector3(STOCKROOM_BOXES.x, STOCKROOM_BOXES.y + 0.6, STOCKROOM_BOXES.z);
    expect(interactables.update(aim(below(-7.95, 12.8), boxes), job.state, P)).toBeNull();
    expect(interactables.update(aim(STOCKROOM_BOXES.stand, boxes), job.state, P)?.id).toBe('stockroom_boxes');

    // An arm's length off on the other side of it he has nobody: he has to go round by the door.
    Object.assign(guard, below(-7.95, 13.2), { yaw: Math.PI / 2 });
    const player = eyeAt(inside);
    let round = 0;
    for (let i = 0; i < 20 / DT && caught.mock.calls.length === 0; i++) {
      step(player, true);
      if (areaAt(guard)?.id === 'prize_cage') round = 1;
      else expect(caught).not.toHaveBeenCalled();
    }
    expect(caught).toHaveBeenCalled();
    expect(round).toBe(1);
  }, 60_000);

  it('raiding the stock keeps every old rule', () => {
    // Everything stands to the walls as it did in the stockroom: 4.1 m by 3.6 m, its door in the middle of the South side.
    const { minX, maxX, minZ, maxZ } = PRIZE_CAGE_BOUNDS;
    expect([maxX - minX, maxZ - minZ]).toEqual([expect.closeTo(4.1, 6), expect.closeTo(3.6, 6)]);
    expect([STOCKROOM_SHELVES, STOCKROOM_TICKET_CRATE, STOCKROOM_DISGUISE_CRATE, STOCKROOM_BOXES].map((s) => [
      s.id, s.x - minX, s.z - minZ, s.stand.x - minX, s.stand.z - minZ].map((v) => (typeof v === 'number' ? Math.round(v * 1e3) / 1e3 : v)))).toEqual([
      ['stockroom_shelves', 2.05, 0.25, 2.05, 1.3],
      ['stockroom_ticket_crate', 0.7, 0.85, 0.7, 1.6],
      ['stockroom_disguise_crate', 3.3, 0.85, 3.3, 1.7],
      ['stockroom_boxes', 0.4, 2.4, 1.1, 2.3],
    ]);
    expect(doorSpec('prize_cage_door')).toMatchObject({ access: 'staff', area: 'prize_cage', from: 'storage_hall' });
    expect(doorSpec('stockroom_door')).toBeNull();

    const read = (id: InteractableId, state: GameState, from: XZ) =>
      arcade.interactables.update(aim(from, middleOf(id)), state, P, { wing: wingContext(state, P) });
    const RAIDED = 'Stockroom already raided this shift';
    for (const [first, second, label] of [
      [STOCKROOM_TICKET_CRATE, STOCKROOM_DISGUISE_CRATE, 'Hold [E] Take 150 Tickets'],
      [STOCKROOM_DISGUISE_CRATE, STOCKROOM_TICKET_CRATE, 'Hold [E] Take an Outfit'],
    ] as const) {
      const id = first.id as WingHoldId;
      const t = thief();
      const before = t.state;
      expect(read(first.id, t.state, first.stand)).toMatchObject({ id, prompt: label, actionable: true });
      // Neither from the room right over it, nor before the 2 s are up.
      t.hold(id, { x: first.stand.x, z: first.stand.z });
      t.hold(id, first.stand, WING_HOLD_SECONDS - 0.1);
      expect(t.state).toBe(before);
      t.hold(id, first.stand);
      expect(t.state.security.stockroomTaken).toBe(true);
      expect(t.state.players[P].wardrobe.wantedOutfitsThisShift.length > 0).toBe(false);
      const outfits = t.state.players[P].wardrobe.unlocked.length - before.players[P].wardrobe.unlocked.length;
      expect([t.state.tickets, outfits]).toEqual(first === STOCKROOM_TICKET_CRATE ? [150, 0] : [0, 1]);
      // One of the two a shift.
      const raided = t.state;
      for (const spot of [first, second]) {
        expect(read(spot.id, raided, spot.stand)).toMatchObject({ prompt: RAIDED, actionable: false });
        t.hold(spot.id as WingHoldId, spot.stand);
        expect(t.toasts[t.toasts.length - 1]).toBe(RAIDED);
        expect(t.state).toBe(raided);
      }
      const seen = thief(() => true);
      seen.hold(id, first.stand);
      expect(seen.state.players[P].wardrobe.wantedOutfitsThisShift.length > 0).toBe(true);
      expect(seen.alertGuards).toHaveBeenCalledTimes(1);
    }
    // The boxes are nothing to anybody without the job.
    expect(read('stockroom_boxes', thief().state, STOCKROOM_BOXES.stand)).toMatchObject({ prompt: '', actionable: false });
  });

  it('from the lobby one can walk through the Break Room and the hallway to the West wing', async () => {
    const stops: XZ[] = [
      { x: -12.65, z: -21.2 }, { x: -12.65, z: -24.6 }, { x: -15.2, z: -27.65 }, { x: -19.5, z: -27.65 },
      { x: -19.5, z: -25 }, { x: -28, z: -25 }, { x: -28, z: -21.2 },
    ];
    expect(stops.map((p) => areaAt(p)?.id ?? null)).toEqual(
      [null, 'employee_room', 'employee_room', 'staff_wing', 'staff_wing', 'staff_wing', null]);
    const doors: string[][] = stops.slice(1).map((to, i) => arcade.interactables.blockingDoors(stops[i], to));
    expect(doors).toEqual([['employee_door'], [], ['break_room_wing_door'], [], [], ['staff_wing_west_door']]);
    for (const id of doors.flat()) expect(doorSpec(id)!.access, id).toBe('staff');
    const player = await body();
    for (const dt of [1 / 10, 1 / 60, 1 / 240]) {
      for (const line of [stops, [...stops].reverse()]) {
        player.put(line[0]);
        expect(player.walk(line.slice(1), dt), `${dt}`).toBeNull();
        expect(player.physics.getPlayerPosition().y).toBeCloseTo(0, 2);
      }
    }
    player.physics.dispose();
  }, 60_000);

  it('every aisle has two ends', () => {
    const floor = arcade.world.getStaticFloor(-1);
    for (const aisle of STORAGE_AISLES) {
      const { minX, maxX, minZ, maxZ, axis } = aisle;
      const label = `${minX}..${maxX}, ${minZ}..${maxZ}`;
      const middle = below((minX + maxX) / 2, (minZ + maxZ) / 2);
      expect(axis === 'z' ? maxX - minX : maxZ - minZ, label).toBeGreaterThanOrEqual(1.8 - 1e-6);
      // With either end walled up one still gets out by the other.
      for (const end of ['min', 'max'] as const) {
        const [ex, ez] = axis === 'z' ? [middle.x, end === 'min' ? minZ : maxZ] : [end === 'min' ? minX : maxX, middle.z];
        const across = (axis === 'z' ? maxX - minX : maxZ - minZ) / 2 + 0.2;
        const [hx, hz] = axis === 'z' ? [across, 0.2] : [0.2, across];
        const shut = Object.assign(Object.create(floor), {
          blockedDisc: (x: number, z: number, r: number) =>
            (Math.abs(x - ex) < hx + r && Math.abs(z - ez) < hz + r) || floor.blockedDisc(x, z, r),
        }) as typeof floor;
        expect(floorWalk(shut).reachableFrom([middle])(below(-1.5, 27.2)), `${label}, ${end} shut`).toBe(true);
      }
    }
    // Between them nobody sees through the shelves, over them, or stands on them.
    for (const rack of STORAGE_RACKS) {
      const [x, z] = [(rack.minX + rack.maxX) / 2, (rack.minZ + rack.maxZ) / 2];
      expect(floor.blockedDisc(x, z, 0.1)).toBe(true);
      const long = rack.maxZ - rack.minZ > rack.maxX - rack.minX;
      const [a, b] = long ? [below(rack.minX - 0.5, z), below(rack.maxX + 0.5, z)] : [below(x, rack.minZ - 0.5), below(x, rack.maxZ + 0.5)];
      for (const y of [0.3, 1, 1.65, 2.4]) {
        const [from, to] = [a, b].map((p) => new THREE.Vector3(p.x, groundY(p) + y, p.z));
        expect(arcade.interactables.hasLineOfSight(from, to), `${x}, ${z} at ${y} m`).toBe(false);
      }
    }
  });
});
