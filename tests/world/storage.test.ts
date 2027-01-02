import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { JobActions } from '../../src/jobActions';
import { LOCAL_PLAYER_ID as P, STOCKROOM_TICKETS, WING_HOLD_SECONDS } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { heldItem, TOOL_IDS } from '../../src/sim/equipment';
import { createShelves, openBays, SHELF_BAY_IDS, SHELF_RACKS, SHELF_TIERS, shelfLayout } from '../../src/sim/shelves';
import type { GameState, JobType, ShelfBayId, ShelfItem, ShelvesState } from '../../src/sim/types';
import { pressShelfBay } from '../../src/shelfActions';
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
  BOTTLE_SHELF,
  DRINKS_FRIDGE,
  PRIZE_CAGE_BOUNDS,
  shelfBaySpot,
  SOAP_SHELF,
  STOCKROOM_BOXES,
  STOCKROOM_DISGUISE_CRATE,
  STOCKROOM_SHELVES,
  STOCKROOM_TICKET_CRATE,
  STORAGE_AISLES,
  STORAGE_RACKS,
  STORAGE_RACK_HEIGHT_M,
  TICKET_ROLL_SHELF,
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
      { type: 'restock_stockroom', supply: STOCKROOM_BOXES, prompt: null, handIn: 'prize_counter', times: 1 },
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
    const inside = below(-8.4, 12.4);
    for (const outside of [below(-9.6, 12.4), below(-7, 15)]) {
      expect(interactables.hasLineOfSight(eyeAt(outside), eyeAt(inside))).toBe(true);
      expect(interactables.canWalk(outside, inside)).toBe(false);
      expect(interactables.canWalk(outside, inside, () => true)).toBe(false);
    }
    const job = jobsOf(['restock_stockroom', 0]);
    const boxes = new THREE.Vector3(STOCKROOM_BOXES.x, STOCKROOM_BOXES.y + 0.6, STOCKROOM_BOXES.z);
    expect(interactables.update(aim(below(-9.55, 12.4), boxes), job.state, P)).toBeNull();
    expect(interactables.update(aim(STOCKROOM_BOXES.stand, boxes), job.state, P)?.id).toBe('stockroom_boxes');

    // An arm's length off on the other side of it he has nobody: he has to go round by the door.
    Object.assign(guard, below(-9.55, 12.2), { yaw: Math.PI / 2 });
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
    // Everything stands to the North and the East wall as it did in the stockroom, which was 4.1 m wide; the cage has 1.6 m more to the West of it.
    const { maxX, minZ } = PRIZE_CAGE_BOUNDS;
    const minX = maxX - 4.1;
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
    const RAIDED = 'Prize cage already raided this shift';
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

  describe('the bays of the shelves (V9)', () => {
    const SHELF_Y = groundY(below(-8, 20));
    const goods = () => {
      let mesh: THREE.Mesh | null = null;
      arcade.scene.traverse((o) => { if (o.name === 'storage_goods') mesh = o as THREE.Mesh; });
      return mesh!;
    };
    const show = (shelves: ShelvesState) => arcade.populated.shelfStock.sync(shelves);
    const day = (seed: number): ShelvesState => ({ seed, stored: {} });
    const bayOf = (id: ShelfBayId) => shelfLayout(0).find((bay) => bay.id === id)!;
    /** A point of a bay: so far along, up and behind its front, as shares of it. */
    const pointIn = (id: ShelfBayId, along = 0.5, up = 0.5, deep = 0): THREE.Vector3 => {
      const { alongZ, from, to, low, high, face, out } = shelfBaySpot(bayOf(id));
      const [a, c] = [from + (to - from) * along, face - out * deep];
      return new THREE.Vector3(alongZ ? c : a, SHELF_Y + low + (high - low) * up, alongZ ? a : c);
    };
    /** In the aisle before it, or behind the rack. */
    const before = (id: ShelfBayId, off = 0.8, aside = 0): XZ => {
      const { alongZ, from, to, face, out } = shelfBaySpot(bayOf(id));
      const a = (from + to) / 2 + aside;
      return alongZ ? below(face + out * off, a) : below(a, face + out * off);
    };
    const hold = (state: GameState, tool: 'mop' | 'toolkit' | 'repairKit') => dispatch(state, { type: 'TAKE_TOOL', playerId: P, tool });
    const look = (from: XZ, at: THREE.Vector3, state: GameState) => {
      const hit = arcade.interactables.update(aim(from, at), state, P);
      return hit && [hit.id, hit.prompt, hit.actionable];
    };
    const shiftOn = (seed: number): GameState => {
      const { state } = jobsOf();
      return { ...state, shelves: day(seed) };
    };

    it('fill both long sides of every rack from end to end, the jobs pickups in the full ones', () => {
      expect(SHELF_RACKS.length).toBe(STORAGE_RACKS.length);
      for (const [rack, { minX, maxX, minZ, maxZ }] of STORAGE_RACKS.entries()) {
        for (const side of [0, 1] as const) {
          for (let tier = 0; tier < SHELF_TIERS; tier++) {
            const row = shelfLayout(0).filter((b) => b.rack === rack && b.side === side && b.tier === tier).map(shelfBaySpot);
            const [min, max] = row[0].alongZ ? [minZ, maxZ] : [minX, maxX];
            expect([row[0].from, row[row.length - 1].to].map((v) => Math.round(v * 1e3) / 1e3)).toEqual([min + 0.05, max - 0.05].map((v) => Math.round(v * 1e3) / 1e3));
            row.slice(1).forEach((spot, i) => expect(spot.from).toBeCloseTo(row[i].to, 6));
            for (const spot of row) {
              expect(spot.to - spot.from).toBeGreaterThan(0.75);
              expect(spot.high - spot.low).toBeGreaterThan(0.5);
              expect(spot.high).toBeLessThan(STORAGE_RACK_HEIGHT_M);
              expect(spot.face).toBe(row[0].alongZ ? [minX, maxX][side] : [minZ, maxZ][side]);
            }
          }
        }
      }
      const reserved = SHELF_RACKS[4].reserved[1].map((column) => shelfBaySpot({ rack: 4, side: 1, tier: 1, column }));
      expect([BOTTLE_SHELF, TICKET_ROLL_SHELF].map(({ x }, i) => reserved[i].from + 0.3 < x && x < reserved[i].to - 0.3)).toEqual([true, true]);
    });

    it.each([11, 977])('on day %i the gaps one sees are the bays one can use, and the rest have goods in them', (seed) => {
      show(day(seed));
      const mesh = goods();
      const open = openBays(seed);
      const caster = new THREE.Raycaster();
      /** How far behind the rack's front a look straight in gets. */
      const depth = (id: ShelfBayId, along: number, up: number) => {
        const from = pointIn(id, along, up, -0.3);
        caster.set(from, pointIn(id, along, up, 0).sub(from).normalize());
        return caster.intersectObject(mesh)[0].distance - 0.3;
      };
      for (const id of SHELF_BAY_IDS) {
        if (open.has(id)) for (const along of [0.06, 0.5, 0.94]) for (const up of [0.06, 0.5]) expect(depth(id, along, up), `${id} at ${along}, ${up}`).toBeCloseTo(0.58, 2);
        else expect(Math.min(...[0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9].map((along) => depth(id, along, 0.06))), id).toBeLessThan(0.3);
      }
    });

    it('every bay that is ever free is in reach from its own aisle, and from nowhere behind', () => {
      const floor = arcade.world.getStaticFloor(-1);
      const reached = new Set<ShelfBayId>();
      const usable = SHELF_BAY_IDS.filter((id) => {
        const { rack, side, column } = bayOf(id);
        return !SHELF_RACKS[rack].reserved[side].includes(column);
      });
      for (let seed = 1; reached.size < usable.length && seed < 200; seed++) {
        const fresh = [...openBays(seed)].filter((id) => !reached.has(id));
        if (fresh.length === 0) continue;
        show(day(seed));
        const state = hold(shiftOn(seed), 'mop');
        for (const id of fresh) {
          reached.add(id);
          const stand = before(id);
          expect(floor.blockedDisc(stand.x, stand.z, PLAYER_RADIUS_M), id).toBe(false);
          for (const [along, up] of [[0.5, 0.5], [0.15, 0.2], [0.85, 0.8]]) {
            expect(look(stand, pointIn(id, along, up), state), id).toEqual([id, '[E] Place Mop', true]);
          }
          // From the next bays too, and right up to the rack.
          for (const aside of [-0.8, 0.8]) expect(look(before(id, 0.8, aside), pointIn(id), state)?.[0], id).toBe(id);
          expect(look(before(id, PLAYER_RADIUS_M + 0.02), pointIn(id), state)?.[0], id).toBe(id);
          // Through the boards between them nobody gets a hand, whichever side the gap is on.
          expect(look(before(id, -1.9), pointIn(id), state)?.[0], id).not.toBe(id);
          expect(arcade.interactables.canReach(eyeAt(before(id, -1.9)), pointIn(id, 0.5, 0.5, 0.1)), id).toBe(false);
        }
      }
      expect(reached.size).toBe(usable.length);
    });

    it('a free bay stands clearly before the pickup behind it, not level with it', () => {
      for (const seed of [11, 977]) {
        show(day(seed));
        const fronts = [...openBays(seed)].filter((id) => id.startsWith('shelf_4_1_'));
        expect(fronts.length).toBeGreaterThan(0);
        const front = (id: string) => new THREE.Box3().setFromObject(arcade.scene.getObjectByName(id)!).max.z;
        const plates = Math.max(front(BOTTLE_SHELF.id), front(TICKET_ROLL_SHELF.id));
        for (const id of fronts) expect(front(id) - plates, id).toBeGreaterThan(0.003);
      }
    });

    it('with nothing to put down, the job supplies are fetched through the gaps before them as ever', () => {
      for (const seed of [11, 977, 5, 6]) {
        show(day(seed));
        const job = jobsOf(['restock_bar', 0], ['load_ticket_rolls', 5]);
        const state = { ...job.state, shelves: day(seed) };
        for (const shelf of [BOTTLE_SHELF, TICKET_ROLL_SHELF]) {
          for (let x = shelf.x - shelf.w / 2 + 0.05; x < shelf.x + shelf.w / 2; x += 0.2) {
            for (const y of [0.3, 1.1, 1.8]) {
              const hit = look(shelf.stand, new THREE.Vector3(x, SHELF_Y + y, shelf.z), state);
              expect([hit?.[0], hit?.[2]], `${seed}: ${x}, ${y}`).toEqual([shelf.id, true]);
            }
          }
          // And its middle is never anything else, whatever is in hand.
          expect(look(shelf.stand, new THREE.Vector3(shelf.x, shelf.y + shelf.h / 2, shelf.z), hold(state, 'mop'))?.[0]).toBe(shelf.id);
        }
      }
    });

    it.each([['along z', 0], ['along x', 4]] as const)('a tool left on a rack %s is there after a walk upstairs and back, and another can be fetched meanwhile', async (_, rack) => {
      const seed = 977;
      show(day(seed));
      let state = hold(shiftOn(seed), 'toolkit');
      const toasts: string[] = [];
      const press = (bay: ShelfBayId) => pressShelfBay(bay, {
        getState: () => state, applyAction: (action) => (state = dispatch(state, action)),
        toast: (message) => toasts.push(message), sound: { playUiClick: vi.fn() },
      });
      const sync = () => {
        show(state.shelves);
        arcade.populated.toolSpots.sync(state.players[P].staff, null, ['toolkit', 'mop', 'repairKit'].filter((tool) =>
          JSON.stringify(state.shelves.stored).includes(`"${tool}"`)) as 'mop'[]);
      };
      const shown = () => {
        const names: string[] = [];
        arcade.scene.traverse((o) => { if (o.name.startsWith('shelf_item_') && o.visible) names.push(o.name); });
        return names.sort();
      };
      const mesh = goods().geometry;
      const player = await body();
      for (let tier = 0; tier < SHELF_TIERS; tier++) {
        const [bay, other] = [0, 1].map((side) => [...openBays(seed)].find((id) => id.startsWith(`shelf_${rack}_${side}_${tier}_`))!);
        const stand = before(bay);
        player.put(stand);
        expect(look(stand, pointIn(bay), state)).toEqual([bay, '[E] Place Toolkit', true]);
        press(bay);
        sync();
        expect([heldItem(state, P), shown(), toasts.pop()]).toEqual([null, ['shelf_item_toolkit'], 'Left the Toolkit on the shelf.']);
        // It stands in its bay, clear of the boards and of the next ones.
        const box = new THREE.Box3().setFromObject(arcade.scene.getObjectByName('shelf_item_toolkit')!);
        const [a, b] = [pointIn(bay, 0, 0, 0), pointIn(bay, 1, 1, 0.57)];
        expect(new THREE.Box3().setFromPoints([a, b]).expandByScalar(1e-4).containsBox(box), bay).toBe(true);

        // Off to the middle of the hall by the aisle's end, and home with another tool.
        const home = objectOf('tool_spot_toolkit').getObjectByName('tool_item_toolkit')!;
        expect(home.visible).toBe(false);
        if (tier === 0) {
          const away = { x: -12.65, z: -24.6 };
          expect(player.walk(way(stand, away), 1 / 60)).toBeNull();
          expect(player.walk(way(away, stand), 1 / 60)).toBeNull();
        }
        state = hold(state, 'mop');
        expect(look(stand, pointIn(bay), state)).toEqual([bay, '[E] Take Toolkit — Put back the Mop first', false]);
        press(bay);
        expect(toasts).toEqual([]);
        press(other);
        sync();
        expect(shown()).toEqual(['shelf_item_mop', 'shelf_item_toolkit']);
        expect(look(before(other), pointIn(other), state)).toEqual([other, '[E] Take Mop', true]);
        press(other);
        state = dispatch(state, { type: 'RETURN_TOOL', playerId: P, tool: 'mop' });
        expect(look(stand, pointIn(bay), state)).toEqual([bay, '[E] Take Toolkit', true]);
        press(bay);
        sync();
        expect([shown(), toasts.splice(0), home.visible, state.shelves.stored]).toEqual([[], ['Left the Mop on the shelf.', 'Took the Mop.', 'Took the Toolkit.'], false, {}]);
        expect(look(stand, pointIn(bay), state)).toEqual([bay, '[E] Place Toolkit', true]);
      }
      // What came and went never had the goods drawn again.
      expect(goods().geometry).toBe(mesh);
      player.physics.dispose();
    }, 60_000);

    it('all that fits on a shelf fits in any bay', () => {
      const items: ShelfItem[] = [...TOOL_IDS.map((tool) => ({ kind: 'tool' as const, tool })), { kind: 'soap', jobId: 'a' }, { kind: 'soap', jobId: 'b' },
        { kind: 'ticket_roll', jobId: 'c' }, { kind: 'ticket_roll', jobId: 'd' }];
      const seed = 11;
      for (const rack of SHELF_RACKS.keys()) {
        const bays = [...openBays(seed)].filter((id) => bayOf(id).rack === rack);
        for (const [i, item] of items.entries()) {
          for (const bay of bays.slice(i % 2, 8)) {
            show({ seed, stored: { [bay]: { item, playerId: P } } });
            const mesh: THREE.Object3D[] = [];
            arcade.scene.traverse((o) => { if (o.name.startsWith('shelf_item_') && o.visible) mesh.push(o); });
            expect(mesh.length).toBe(1);
            const inside = new THREE.Box3().setFromPoints([pointIn(bay, 0.03, 0, 0), pointIn(bay, 0.97, 1, 0.57)]).expandByScalar(1e-4);
            expect(inside.containsBox(new THREE.Box3().setFromObject(mesh[0])), `${mesh[0].name} in ${bay}`).toBe(true);
          }
        }
      }
      // All at once, two of a supply among them.
      const bays = [...openBays(seed)];
      show({ seed, stored: Object.fromEntries(items.map((item, i) => [bays[i], { item, playerId: P }])) });
      const shown = new Set<string>();
      arcade.scene.traverse((o) => { if (o.name.startsWith('shelf_item_') && o.visible) shown.add(o.uuid); });
      expect(shown.size).toBe(items.length);
    });

    it('a new day, and a new run, have their own layout, and only then is anything built', () => {
      const targets = () => {
        const names = new Set<string>();
        arcade.scene.traverse((o) => { if (/^shelf_\d/.test(o.name)) names.add(o.name); });
        return names;
      };
      let state = jobsOf().state;
      const shownDays: string[] = [];
      const check = () => {
        show(state.shelves);
        expect(targets()).toEqual(openBays(state.shelves.seed));
        const { geometry } = goods();
        show({ ...state.shelves });
        expect(goods().geometry).toBe(geometry);
        shownDays.push([...targets()].join());
      };
      check();
      state = dispatch({ ...state, tickets: state.quota }, { type: 'CLOCK_OUT', playerId: P });
      state = dispatch(state, { type: 'NEXT_SHIFT' }, () => 0.5);
      check();
      state = dispatch(state, { type: 'START_RUN' }, () => 0.3);
      expect(state.shelves).toEqual(createShelves(1, state.machineSlotAssignment));
      check();
      expect(new Set(shownDays).size).toBe(3);
    });
  });
});
