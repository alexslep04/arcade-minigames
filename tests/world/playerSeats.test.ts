import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { createInitialState } from '../../src/sim/engine';
import { FLOOR_Y, floorOf } from '../../src/world/floors';
import { StaticObstacleGrid } from '../../src/world/crowd';
import type { InteractableContext } from '../../src/world/interactables';
import { PLAYER_RADIUS_M } from '../../src/world/physics';
import {
  PLAYER_SEATS, SEAT_FURNITURE, SEATED_EYE_ABOVE_SEAT_M, playerSeat, type PlayerSeat,
} from '../../src/world/playerSeats';
import { MAINTENANCE_REST_SPOTS } from '../../src/world/maintenanceCloset';
import { SECURITY_DESK_SEAT } from '../../src/world/securityRoom';
import { createGuardNavigationGraph } from '../../src/world/scene';
import { OFFICE_CHAIR, OFFICE_DESK, OFFICE_DESK_DRAWER, OFFICE_SAFE } from '../../src/world/staffWingLayout';
import { CASINO_COUCH_SEATS } from '../../src/world/casinoFurnishing';
import { TOKEN_TAP_BAR_LAYOUT, TOKEN_TAP_LOUNGE_SEATS, barStoolSeatSpots } from '../../src/world/tokenTapLounge';
import { DOOR_SPECS } from '../../src/world/doorRegistry';
import { buildArcade, realPhysics } from './buildArcade';
import { floorWalk } from './floorWalk';
import { createMock2dDocument } from './mock2d';

/** Seats that aren't his: Frank's armchair, Dez's booth and the casino tables' stools. */
const NOT_OFFERED = /^(frank_armchair|bar_booth_0|(casino_war|monte|blackjack|baccarat|roulette|dice)_.*|restroom_.*)$/;
const NO_BACKREST = /^(bar_stool_\d|employee_room_bench|maintenance_room_bench)$/;

type Arcade = Awaited<ReturnType<typeof buildArcade>>;
let arcade: Arcade;
let floor: StaticObstacleGrid;
const nodes = createGuardNavigationGraph();
const facing = ({ yaw }: PlayerSeat) => new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));

beforeAll(async () => {
  const doc = createMock2dDocument();
  arcade = await buildArcade();
  doc.restore();
  // As the world makes it: the doors are left out.
  const doors = new Set([...arcade.doors.values()].map((door) => door.collider?.id));
  floor = new StaticObstacleGrid(arcade.physics.getStaticBoxes().filter(({ collider }) => !doors.has(collider.id)));
});

const ray = (x: number, y: number, z: number, dir: THREE.Vector3, target: THREE.Object3D, far: number) =>
  new THREE.Raycaster(new THREE.Vector3(x, y, z), dir, 0, far).intersectObject(target, true)[0] ?? null;

describe('the seats the player can take (V6 B)', () => {
  it('has every couch, bench, booth, stool and chair of the design', () => {
    const count = (pattern: RegExp) => PLAYER_SEATS.filter(({ id }) => pattern.test(id)).length;
    expect(PLAYER_SEATS.length).toBe(new Set(PLAYER_SEATS.map(({ id }) => id)).size);
    expect({
      stools: count(/^bar_stool_\d$/), lounge: count(/^lounge_seat_\d$/), armchair: count(/^lounge_armchair_seat$/),
      booths: count(/^bar_booth_/), casino: count(/^casino_couch_seat_\d$/), waiting: count(/^waiting_bench_/),
      south: count(/^south_booth_/), breakCouch: count(/^break_room_couch_/), breakBench: count(/^break_room_bench_/),
      maintenance: count(/^maintenance_bench_/), security: count(/^security_chair_seat$/), office: count(/^office_chair_seat$/),
    }).toEqual({
      stools: 4, lounge: 4, armchair: 1, booths: 4, casino: 3, waiting: 4, south: 6,
      breakCouch: 2, breakBench: 2, maintenance: 3, security: 1, office: 1,
    });
    expect(count(/^diner_bench_/)).toBe(16);
    expect(PLAYER_SEATS.length).toBe(51);
  });

  it('customers and staff sit in the very same places', () => {
    for (const spot of [...barStoolSeatSpots(TOKEN_TAP_BAR_LAYOUT.stoolX, TOKEN_TAP_BAR_LAYOUT.stoolZPositions),
      ...TOKEN_TAP_LOUNGE_SEATS, ...CASINO_COUCH_SEATS]) {
      expect(playerSeat(spot.id)).toMatchObject({ x: spot.x, z: spot.z, yaw: spot.yaw });
    }
    MAINTENANCE_REST_SPOTS.forEach(({ x, z, yaw }, i) =>
      expect(playerSeat(`maintenance_bench_seat_${i}`)).toMatchObject({ x, z, yaw, staff: 'worker' }));
    expect(playerSeat('security_chair_seat')).toMatchObject({ ...SECURITY_DESK_SEAT, staff: 'guard' });
    expect(PLAYER_SEATS.filter(({ staff }) => staff)).toHaveLength(4);
  });

  it('puts one seat every 0.6 to 1.0 m along a wide bench or booth', () => {
    for (const { name, seats } of SEAT_FURNITURE.filter(({ name }) => /booth|waiting|employee_room|diner_bench/.test(name))) {
      for (let i = 1; i < seats.length; i++) {
        const apart = Math.hypot(seats[i].x - seats[i - 1].x, seats[i].z - seats[i - 1].z);
        expect(apart, name).toBeGreaterThanOrEqual(0.6);
        expect(apart, name).toBeLessThanOrEqual(1.0);
      }
    }
  });

  it.each(SEAT_FURNITURE.map(({ name, seats }) => [name, seats] as const))('%s carries its seats, facing off it', (name, seats) => {
    const found: THREE.Object3D[] = [];
    arcade.scene.traverse((o) => { if (o.name === name) found.push(o); });
    expect(found).toHaveLength(1);
    const down = new THREE.Vector3(0, -1, 0);
    for (const seat of seats) {
      const y = FLOOR_Y[floorOf(seat)] + seat.eyeY;
      const under = ray(seat.x, y, seat.z, down, found[0], 3);
      expect(under?.point.y, seat.id).toBeCloseTo(y - SEATED_EYE_ABOVE_SEAT_M, 1);
      // Room on the cushion to every side of him, but for the backrest and the arms.
      const chest = y - SEATED_EYE_ABOVE_SEAT_M + 0.3;
      if (!NO_BACKREST.test(name)) {
        expect(ray(seat.x, chest, seat.z, facing(seat).negate(), found[0], 0.7), seat.id).not.toBeNull();
      }
      expect(ray(seat.x, chest, seat.z, facing(seat), found[0], 0.3), seat.id).toBeNull();
      // His head is in the open.
      expect(arcade.staticBoxes.some((b) => Math.abs(b.x - seat.x) < b.hx + 0.1 && Math.abs(b.y - y) < b.hy + 0.02 &&
        Math.abs(b.z - seat.z) < b.hz + 0.1), seat.id).toBe(false);
    }
  });

  it('the benches without a backrest face the room, and the stools the bar', () => {
    const behind = (seat: PlayerSeat) => arcade.staticBoxes.some((b) => {
      const p = new THREE.Vector3(seat.x, 1.5, seat.z).addScaledVector(facing(seat), -0.5);
      return Math.abs(b.x - p.x) <= b.hx && Math.abs(b.y - p.y) <= b.hy && Math.abs(b.z - p.z) <= b.hz;
    });
    for (const seat of PLAYER_SEATS.filter(({ id }) => /break_room_bench|maintenance_bench/.test(id))) {
      expect(behind(seat), seat.id).toBe(true);
    }
    for (const seat of PLAYER_SEATS.filter(({ id }) => id.startsWith('bar_stool'))) {
      expect(seat.x + facing(seat).x).toBeCloseTo(TOKEN_TAP_BAR_LAYOUT.counterX, 0);
    }
  });

  it('gives every seat at least two places to stand up, on free floor a guard can walk to', async () => {
    const { doors, world, staticBoxes, physics: stub } = arcade;
    const { physics } = await realPhysics(staticBoxes);
    const walkable = floorWalk(floor).reachableFrom(nodes.filter(n => floorOf(n) === 0));
    const upstairs = floorWalk(world.getStaticFloor(1)).reachableFrom(nodes.filter(n => n.floor === 1));
    for (const seat of PLAYER_SEATS) {
      expect(seat.stand.length, seat.id).toBeGreaterThanOrEqual(2);
      for (const spot of seat.stand) {
        const label = `${seat.id} at ${spot.x}, ${spot.z}`;
        expect(world.getStaticFloor(floorOf(seat)).blockedDisc(spot.x, spot.z, PLAYER_RADIUS_M), label).toBe(false);
        expect(Math.hypot(spot.x - seat.x, spot.z - seat.z), label).toBeLessThan(3);
        expect((seat.floor === 1 ? upstairs : walkable)(spot), label).toBe(true);
        // Free to walk off at least two ways, with his real body.
        let ways = 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          physics.setPlayerPosition(spot.x, FLOOR_Y[floorOf(seat)], spot.z);
          for (let i = 0; i < 10; i++) physics.movePlayer(new THREE.Vector3(dx * 0.05, 0, dz * 0.05));
          const p = physics.getPlayerPosition();
          if ((p.x - spot.x) * dx + (p.z - spot.z) * dz > 0.25) ways++;
        }
        expect(ways, label).toBeGreaterThanOrEqual(2);
      }
    }
    // And with every door open: no leaf stands over one.
    stub.getPlayerPosition.mockReturnValue(new THREE.Vector3(500, 0, 500));
    for (const { id } of DOOR_SPECS) if (!world.isDoorOpen(id)) world.toggleDoor(id);
    const state = createInitialState(() => 0.5);
    for (let i = 0; i < 40; i++) world.update(0.1, state);
    const leaves = DOOR_SPECS.map(({ id }) => new THREE.Box3().setFromObject(doors.get(id).pivot));
    for (const seat of PLAYER_SEATS) {
      for (const spot of seat.stand) {
        const near = leaves.findIndex((leaf) => leaf.distanceToPoint(new THREE.Vector3(spot.x, FLOOR_Y[floorOf(seat)] + 1, spot.z)) < PLAYER_RADIUS_M);
        expect(DOOR_SPECS[near]?.id, `${seat.id} at ${spot.x}, ${spot.z}`).toBeUndefined();
      }
    }
  });

  it('leaves no couch, bench, booth, stool or chair out but those of others', () => {
    const offered = new Set(SEAT_FURNITURE.map(({ name }) => name));
    const known = (object: THREE.Object3D) => {
      for (let o: THREE.Object3D | null = object; o; o = o.parent) if (offered.has(o.name) || NOT_OFFERED.test(o.name)) return true;
      return false;
    };
    const missing: string[] = [];
    let sofas = 0;
    arcade.scene.traverse((o) => {
      // buildSofa's shape: a seat group, a back and two mirrored arms.
      const [seat, back, left, right] = o.children;
      const sofa = o.children.length === 4 && (seat as THREE.Group).isGroup && [back, left, right].every((c) => (c as THREE.Mesh).isMesh) &&
        Math.abs(left.position.x + right.position.x) < 1e-6 && left.position.x < 0 && back.position.z < 0;
      if (sofa) sofas++;
      if ((sofa || /couch|sofa|bench|booth|stool|chair/i.test(o.name)) && !/table/.test(o.name) && !known(o)) {
        missing.push(`${o.name || 'a sofa'} at ${o.getWorldPosition(new THREE.Vector3()).toArray()}`);
      }
    });
    expect(missing).toEqual([]);
    expect(sofas).toBe(7);
  });

  it("out of the manager's chair he comes round to the door side of the desk", () => {
    const seat = playerSeat('office_chair_seat')!;
    expect(seat).toMatchObject({ ...OFFICE_CHAIR, yaw: 0 });
    for (const { z } of seat.stand) expect(z).toBeGreaterThan(OFFICE_DESK.z + OFFICE_DESK.d / 2 + PLAYER_RADIUS_M);
  });
});

describe('the prompt at a seat', () => {
  const state = createInitialState(() => 0.5);
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 50);
  const aim = (from: { x: number; z: number }, at: { x: number; y: number; z: number }, context: InteractableContext = {}) => {
    camera.position.set(from.x, (at.y >= FLOOR_Y[1] ? FLOOR_Y[1] : 0) + 1.65, from.z);
    camera.lookAt(at.x, at.y, at.z);
    camera.updateMatrixWorld(true);
    return arcade.interactables.update(camera, state, undefined, context);
  };
  const cushion = (seat: PlayerSeat) => ({ x: seat.x, y: FLOOR_Y[floorOf(seat)] + seat.eyeY - SEATED_EYE_ABOVE_SEAT_M, z: seat.z });

  it('offers every seat from where he would stand up, before a shift and in one', () => {
    for (const seat of PLAYER_SEATS) {
      const hits = seat.stand.map((spot) => aim(spot, cushion(seat)));
      expect(hits, seat.id).toContainEqual({ id: seat.id, prompt: '[E] Sit', actionable: true });
    }
  });

  it('reads Taken with somebody in it or on the way, a customer’s own seat too', () => {
    for (const id of ['lounge_seat_0', 'lounge_armchair_seat']) {
      const seat = playerSeat(id)!;
      const context = { takenSeats: new Set([id]), playerSeatState: (s: string) => (s === id ? 'taken' as const : 'free' as const) };
      expect(aim(seat.stand[0], cushion(seat), context)).toEqual({ id, prompt: 'Taken', actionable: false });
    }
  });

  it('offers the seat nearest the aim', () => {
    const [left, middle, right] = SEAT_FURNITURE.find(({ name }) => name === 'south_booth_0')!.seats;
    const from = { x: middle.x, z: middle.stand[2].z };
    for (const [dx, seat] of [[-1.1, left], [-0.6, left], [-0.3, middle], [0.3, middle], [0.6, right]] as const) {
      expect(aim(from, { x: middle.x + dx, y: 0.8, z: 22.2 })?.id).toBe(seat.id);
    }
  });

  it('is out of reach across the room, and gone on the report', () => {
    const seat = playerSeat('waiting_bench_0_seat_0')!;
    expect(aim({ x: seat.x, z: seat.z + 3.6 }, cushion(seat))).toBeNull();
    camera.position.set(seat.x, 1.65, seat.z + 1);
    camera.lookAt(seat.x, 0.5, seat.z);
    camera.updateMatrixWorld(true);
    expect(arcade.interactables.update(camera, { ...state, phase: 'report' })).toBeNull();
  });

  it('says nothing of a seat he is too far round to take', () => {
    for (const id of ['lounge_armchair_seat', 'bar_stool_0']) {
      const seat = playerSeat(id)!;
      expect(aim(seat.stand[0], cushion(seat), { playerSeatState: () => null })).toBeNull();
    }
  });

  it("the manager's chair takes nothing from the drawer, the safe or the cabinet", () => {
    const chair = arcade.scene.getObjectByName('office_chair')!;
    const { stand, id } = playerSeat('office_chair_seat')!;
    const middle = ({ x, y, z, h }: { x: number; y: number; z: number; h: number }) => ({ x, y: y + h / 2, z });
    let offered = 0;
    const seen = new Set<string>();
    // All over the back of the room, with the chair for sitting on and without.
    for (const from of [OFFICE_DESK_DRAWER.stand, OFFICE_SAFE.stand, ...stand]) {
      for (let x = -26.4; x < -21.6; x += 0.2) {
        for (let y = 0.05; y < 1.6; y += 0.15) {
          for (const z of [-30.25, -29.1, -28.7]) {
            const now = aim(from, { x, y, z });
            const seats = chair.userData.playerSeats;
            delete chair.userData.playerSeats;
            const before = aim(from, { x, y, z });
            chair.userData.playerSeats = seats;
            if (now?.id === id) offered++;
            else if (now) seen.add(now.id);
            expect(now?.id === id ? null : now).toEqual(before);
          }
        }
      }
    }
    expect(offered).toBeGreaterThan(0);
    expect([...seen]).toEqual(expect.arrayContaining([OFFICE_DESK_DRAWER.id, OFFICE_SAFE.id]));
    expect(aim(OFFICE_DESK_DRAWER.stand, middle(OFFICE_DESK_DRAWER))?.id).toBe(OFFICE_DESK_DRAWER.id);
    expect(aim(OFFICE_SAFE.stand, middle(OFFICE_SAFE))?.id).toBe(OFFICE_SAFE.id);
  });

  it('gives way to what stands behind a stool, as before', () => {
    const stool = playerSeat('bar_stool_1')!;
    const hit = aim(stool.stand[0], { x: TOKEN_TAP_BAR_LAYOUT.bartenderX, y: 1.3, z: TOKEN_TAP_BAR_LAYOUT.bartenderZ });
    expect(hit?.id).toBe('bartender');
  });

  it('a stool never hides a prompt behind it', async () => {
    const { InteractableManager } = await import('../../src/world/interactables');
    const mgr = new InteractableManager();
    const box = (z: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 0.2), new THREE.MeshBasicMaterial());
      mesh.position.z = z;
      mesh.updateMatrixWorld(true);
      return mesh;
    };
    const look = () => {
      camera.position.set(0, 0, 1);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld(true);
      return mgr.update(camera, state)?.id ?? null;
    };
    const jukebox = box(-0.8);
    mgr.register('jukebox', jukebox);
    mgr.registerSeats(box(0), [playerSeat('bar_stool_0')!]);
    expect(look()).toBe('jukebox');
    mgr.unregister('jukebox');
    mgr.register('jukebox', box(-9));
    expect(look()).toBe('bar_stool_0');
    // A solid couch does hide it, as every occluder does.
    const couch = box(0.3);
    mgr.registerOccluder(couch);
    mgr.registerSeats(couch, [playerSeat('lounge_seat_0')!]);
    expect(look()).toBe('lounge_seat_0');
    // Neither counts as a wall that a solid one is not.
    const alone = new InteractableManager();
    alone.registerSeats(box(0), [playerSeat('bar_stool_0')!]);
    expect(alone.hasLineOfSight(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1))).toBe(true);
  });
});
