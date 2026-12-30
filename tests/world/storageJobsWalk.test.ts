import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { JobActions } from '../../src/jobActions';
import { LOCAL_PLAYER_ID as P, TOTAL_ARCADE_CABINET_SLOTS as SLOTS } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { heldItem } from '../../src/sim/equipment';
import type { GameState, JobType } from '../../src/sim/types';
import { buildJobBoardView } from '../../src/ui/jobBoardModel';
import { BASE_WALK_SPEED_MPS } from '../../src/world/characterRig';
import { doorSpec } from '../../src/world/doorRegistry';
import { floorGroup } from '../../src/world/floorView';
import { eyeLevelAt, stairAt, type XZ } from '../../src/world/floors';
import type { DoorInteractableId, InteractableContext, InteractableId } from '../../src/world/interactables';
import { JobProps } from '../../src/world/jobProps';
import { planRoute, routeLength } from '../../src/world/navPlan';
import { PLAYER_RADIUS_M } from '../../src/world/physics';
import { createGuardNavigationGraph, MANAGER_BOOTH_BOUNDS, type MachineSlotTransform } from '../../src/world/scene';
import { BOTTLE_SHELF, PRIZE_CAGE_DOOR, STOCKROOM_BOXES, TICKET_ROLL_SHELF } from '../../src/world/storageLayout';
import { WAY_DOWN, WAY_DOWN_WEST, walker } from './basementWalk';
import { buildArcade } from './buildArcade';
import { createMock2dDocument } from './mock2d';

/** V7: Restock the Bar and Load Ticket Rolls in the real building, on the player's own feet. */

const DT = 1 / 60;
/** Before the front counter, where he reads the job board. */
const START: XZ = { x: MANAGER_BOOTH_BOUNDS.managerX, z: MANAGER_BOOTH_BOUNDS.minZ - 0.5 };
const eyeAt = (p: XZ) => new THREE.Vector3(p.x, eyeLevelAt(p), p.z);

/** The player's hands in a shift with these jobs open. */
function jobsOf(...list: [JobType, number][]) {
  let state: GameState = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
  state = {
    ...state,
    jobs: { ...state.jobs, list: list.map(([type, target], i) => ({ id: `job_${i}`, type, target, status: 'open' as const, progress: 0 })) },
  };
  const hands = new JobActions({
    getState: () => state,
    applyAction: (action) => (state = dispatch(state, action)),
    toast: vi.fn(), sound: { playCoinInsert: vi.fn(), playUiClick: vi.fn(), playLose: vi.fn() },
    rng: () => 0, playerPosition: () => START, openWiring: vi.fn(), pickGlass: () => false,
  });
  return {
    hands, get state() { return state; }, set state(next) { state = next; },
    get held() { return heldItem(state, P)?.kind ?? null; },
  };
}

describe('the two jobs from storage, on foot (V7)', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Awaited<ReturnType<typeof buildArcade>>;
  let slots: MachineSlotTransform[];
  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
    slots = (arcade.populated as unknown as { machineSlots: MachineSlotTransform[] }).machineSlots;
  });
  afterAll(() => {
    mock.restore();
    vi.restoreAllMocks();
  });
  beforeEach(() => {
    for (const { pivot, closedAngle } of arcade.doors.values()) {
      pivot.rotation.y = closedAngle;
      pivot.updateWorldMatrix(true, true);
    }
  });

  const graph = createGuardNavigationGraph();
  /** No keycard and no code. */
  const staffDoor = (id: DoorInteractableId) => ['public', 'staff'].includes(doorSpec(id)!.access);
  const way = (from: XZ, to: XZ) => planRoute(graph, from, to, (a, b) => arcade.interactables.canWalk(a, b, staffDoor));
  const objectOf = (id: string) =>
    (arcade.interactables as unknown as { objects: Map<string, THREE.Object3D> }).objects.get(id)!;
  const look = (from: XZ, id: InteractableId, state: GameState, context?: InteractableContext) => {
    const camera = new THREE.PerspectiveCamera();
    camera.position.copy(eyeAt(from));
    const middle = new THREE.Box3().setFromObject(objectOf(id)).getCenter(new THREE.Vector3());
    // The bartender's middle is behind his counter: look him in the face.
    if (id === 'bartender') middle.y = 1.5;
    camera.lookAt(middle);
    camera.updateMatrixWorld(true);
    const hit = arcade.interactables.update(camera, state, P, context);
    return hit && { id: hit.id, prompt: hit.prompt, actionable: hit.actionable };
  };
  const cabinetStand = (slot: number): XZ => {
    const { x, z, rotY } = slots[slot];
    return { x: x + Math.sin(rotY) * 0.95, z: z + Math.cos(rotY) * 0.95 };
  };
  /** Before the counter, across from the bartender. */
  const BAR: XZ = { x: -26.3, z: 12 };
  const CRATE = {
    shelf: BOTTLE_SHELF, handIn: 'bartender', stand: BAR,
    take: '[E] Take Bottle Crate (Job)', give: '[E] Hand Over Bottle Crate (Job)',
  } as const;
  const roll = (slot: number) => ({
    shelf: TICKET_ROLL_SHELF, handIn: `cabinet_${slot}`, stand: cabinetStand(slot),
    take: '[E] Take Ticket Roll (Job)', give: '[E] Load Ticket Roll (Job)',
  }) as const;

  it.each([
    ['restock_bar', 0, 'South', 36, WAY_DOWN], ['restock_bar', 0, 'West', 50, WAY_DOWN_WEST],
    ['load_ticket_rolls', 0, 'South', 36, WAY_DOWN], ['load_ticket_rolls', 0, 'West', 47, WAY_DOWN_WEST],
  ] as const)('%s %i from the board to its pay, by the %s stairs: about %i s at a walk', async (type, target, _, about, down) => {
    const { shelf, handIn, stand, take, give } = type === 'restock_bar' ? CRATE : roll(target);
    const job = jobsOf([type, target], ['repair', 1]);
    expect(buildJobBoardView(job.state).jobs[0].label).toContain('from the basement storage');
    const cash = job.state.players[P].cashCents;
    const body = await walker(arcade);
    for (const id of arcade.doors.keys()) if (staffDoor(id)) body.setDoorCollider(arcade.doors.get(id), false);
    let frames = 0;
    const onStairs = new Set<string | null>();
    const walk = (points: readonly XZ[]) => body.walk(points, DT, ({ x, z }) => {
      frames++;
      if (stairAt({ x, z })) onStairs.add(job.held);
    });
    const up = [...down].reverse();
    const [top, foot] = [down[0], up[0]];

    body.put(START);
    expect(look(START, 'job_board', job.state)?.actionable).toBe(true);
    expect(walk([...way(START, top)!, ...down, ...way(foot, shelf.stand)!]), 'down').toBeNull();
    expect(look(shelf.stand, shelf.id as InteractableId, job.state)).toEqual({ id: shelf.id, prompt: take, actionable: true });
    expect(job.hands.interact(shelf.id)).toBe(true);
    const item = job.held;
    expect(item).not.toBeNull();
    expect(walk([...way(shelf.stand, foot)!, ...up, ...way(top, stand)!]), 'up').toBeNull();
    // In hand all the way up, and not before.
    expect(onStairs).toEqual(new Set([null, item]));
    expect(look(stand, handIn, job.state)).toEqual({ id: handIn, prompt: give, actionable: true });
    expect(job.hands.interact(handIn)).toBe(true);
    expect([job.state.jobs.list[0].status, job.held, job.state.players[P].cashCents - cash]).toEqual(['done', null, 300]);
    body.physics.dispose();
    const seconds = frames * DT;
    expect(Math.abs(seconds - about), `${seconds.toFixed(1)} s`).toBeLessThan(2);
  }, 60_000);

  it('every cabinet can be the one: there is a way to it, and room before it to load the roll', () => {
    let longest = 0;
    const floor = arcade.world.getStaticFloor(0);
    for (let slot = 0; slot < SLOTS; slot++) {
      const { stand, handIn, give } = roll(slot);
      expect(floor.blockedDisc(stand.x, stand.z, PLAYER_RADIUS_M), handIn).toBe(false);
      const job = jobsOf(['load_ticket_rolls', slot]);
      job.hands.interact(TICKET_ROLL_SHELF.id);
      expect(look(stand, handIn, job.state), handIn).toEqual({ id: handIn, prompt: give, actionable: true });
      const route = way(TICKET_ROLL_SHELF.stand, stand);
      expect(route, handIn).not.toBeNull();
      longest = Math.max(longest, routeLength(TICKET_ROLL_SHELF.stand, route!));
    }
    // From the shelf to the furthest.
    expect(longest / BASE_WALK_SPEED_MPS).toBeLessThan(65);
  });

  it.each([
    ['restock_bar', BOTTLE_SHELF, 'Deliver the bottle crate first'], ['load_ticket_rolls', TICKET_ROLL_SHELF, 'Load the ticket roll first'],
  ] as const)('with the load of %s in hand every staff door opens as before, and the cage gives nothing more to carry', (type, shelf, refusal) => {
    const job = jobsOf([type, 0], ['restock_stockroom', 0]);
    const doorsOf = (state: GameState) => new Map([...arcade.doors.keys()].filter((id) => staffDoor(id) && !id.includes('stall')).map((id) => {
      const { x, z, floor } = doorSpec(id)!.doorway as XZ;
      const hits = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([dx, dz]) => look({ x: x + dx, z: z + dz, floor }, id, state));
      return [id, hits.find((hit) => hit?.id === id) ?? null];
    }));
    const empty = doorsOf(job.state);
    job.hands.interact(shelf.id);
    expect(job.held).not.toBeNull();
    const carrying = doorsOf(job.state);
    for (const [id, hit] of empty) expect(hit, id).not.toBeNull();
    expect(carrying).toEqual(empty);
    for (const id of [PRIZE_CAGE_DOOR.id, 'west_stairs_door', 'south_stairs_door', 'staff_wing_west_door']) {
      expect(carrying.get(id)?.actionable, id).toBe(true);
    }
    const before = job.state;
    const boxes = look(STOCKROOM_BOXES.stand, 'stockroom_boxes', job.state)!;
    expect(boxes.actionable).toBe(false);
    expect(boxes.prompt).toContain(refusal);
    job.hands.interact('stockroom_boxes');
    expect(job.state).toBe(before);
  });

  it('at the bar the crate is handed in first, and only then is there a drink', () => {
    const job = jobsOf(['restock_bar', 0], ['repair', 1]);
    const drinks = { id: 'bartender', prompt: '[E] Order Drinks — The Token Tap', actionable: true };
    expect(look(BAR, 'bartender', job.state)).toEqual(drinks);
    job.hands.interact(BOTTLE_SHELF.id);
    expect(look(BAR, 'bartender', job.state)?.prompt).toBe(CRATE.give);
    // True: the press is used up, and the bar's window stays shut.
    expect(job.hands.interact('bartender')).toBe(true);
    expect(job.state.jobs.list[0].status).toBe('done');
    expect(look(BAR, 'bartender', job.state)).toEqual(drinks);
    expect(job.hands.interact('bartender')).toBe(false);
  });

  it('a cabinet taken or broken meanwhile keeps him waiting with the roll in hand, and no longer than that', () => {
    const { stand, handIn, give } = roll(5);
    const job = jobsOf(['load_ticket_rolls', 5], ['repair', 1]);
    job.hands.interact(TICKET_ROLL_SHELF.id);
    const works = job.state;
    const inUse = look(stand, handIn, works, { occupiedMachines: new Set([handIn]) })!;
    expect(inUse.prompt).toContain('Machine in Use');
    expect([inUse.actionable, job.hands.interact(handIn, true), job.state === works]).toEqual([false, false, true]);

    const broken = { ...works, cabinets: { ...works.cabinets, broken: works.cabinets.broken.map((b, slot) => b || slot === 5) } };
    job.state = broken;
    expect(look(stand, handIn, broken)?.prompt).toContain('OUT OF ORDER');
    expect([job.hands.interact(handIn), job.state === broken, job.held]).toEqual([false, true, 'ticket_roll']);
    job.state = dispatch(broken, { type: 'WORKER_REPAIR_CABINET', slotIndex: 5 });
    expect(look(stand, handIn, job.state)).toEqual({ id: handIn, prompt: give, actionable: true });
    expect(job.hands.interact(handIn)).toBe(true);
    expect(job.state.jobs.list[0].status).toBe('done');
  });

  it('at a new shift job, load and mark are gone, and the shelves say nothing', () => {
    const floor = floorGroup(arcade.scene, 0);
    const marks = () => floor.children.filter((o) => o.name.startsWith('ticket_roll_mark_') && o.visible).length;
    for (const [type, target, shelf] of [['restock_bar', 0, BOTTLE_SHELF], ['load_ticket_rolls', 5, TICKET_ROLL_SHELF]] as const) {
      const job = jobsOf([type, target]);
      const props = new JobProps(floor, arcade.interactables, slots);
      props.sync(job.state.jobs);
      expect(marks()).toBe(type === 'load_ticket_rolls' ? 1 : 0);
      job.hands.interact(shelf.id);
      expect(job.held).not.toBeNull();
      job.state = { ...job.state, tickets: job.state.quota };
      job.state = dispatch(job.state, { type: 'CLOCK_OUT', playerId: P });
      // None of the four it draws is from storage.
      job.state = dispatch(job.state, { type: 'NEXT_SHIFT' }, () => 0.5);
      job.state = dispatch(job.state, { type: 'START_SHIFT', playerId: P });
      props.sync(job.state.jobs);
      expect([job.state.phase, job.held, marks()], type).toEqual(['shift', null, 0]);
      expect(look(shelf.stand, shelf.id as InteractableId, job.state)).toEqual({ id: shelf.id, prompt: '', actionable: false });
      const before = job.state;
      expect(job.hands.interact(shelf.id)).toBe(true);
      expect(job.state).toBe(before);
      props.dispose();
    }
  });
});
