import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../../src/sim/engine';
import { GUARD_LIVE_MODES, jukeboxTuneVolume, workersLive } from '../../src/main';
import { escortAllows } from '../../src/stealthFlow';
import { DEFAULT_KEY_BINDINGS } from '../../src/ui/keybinds';
import { FLOOR_Y, floorOf, sameFloor, type Place } from '../../src/world/floors';
import { SeatOccupancy } from '../../src/world/casinoSeats';
import { PLAYER_RADIUS_M, type PhysicsWorld } from '../../src/world/physics';
import { MAINTENANCE_SEAT_IDS, PLAYER_SEATS, SEAT_FURNITURE, playerSeat, type PlayerSeat } from '../../src/world/playerSeats';
import { ArcadeWorld, createGuardNavigationGraph } from '../../src/world/scene';
import { GUARD_SIGHT_RANGE_M } from '../../src/world/securityGuards';
import { SIT_GLIDE_SECONDS, SeatGlide, SeatingController, seatedKey } from '../../src/world/seating';
import { TOKEN_TAP_LOUNGE_SEATS } from '../../src/world/tokenTapLounge';
import { realPhysics } from './buildArcade';
import { floorWalk } from './floorWalk';
import { DT, guardArcade, leaveOne } from './guardArcade';

type XZ = { x: number; z: number };
const gap = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);

/** The controller over a world that only remembers where he is. */
function controller() {
  // Beside the North couch, its first standing place the nearer.
  let at = { x: -26.3, y: 0, z: 5.2 };
  const blocked: XZ[] = [];
  const bodies: Place[] = [];
  const guards: (XZ & { mode: string })[] = [];
  const workers: (XZ & { seat: number | null })[] = [];
  const occupancy = new SeatOccupancy();
  const world = {
    getPlayerPosition: () => at,
    getStaticFloor: () => ({ blockedDisc: (x: number, z: number) => blocked.some((b) => gap(b, { x, z }) < 0.1) }),
    sitPlayer: vi.fn((seat: PlayerSeat) => { at = { x: seat.x, y: 0, z: seat.z }; }),
    standPlayer: vi.fn((to: { x: number; y: number; z: number }) => { at = to; }),
  };
  const seating = new SeatingController({
    world: () => world, occupancy, bodies: () => bodies, guards: () => guards, workers: () => workers,
  });
  return { seating, world, occupancy, blocked, bodies, guards, workers, at: () => at };
}

describe('sitting down and standing up (V6 B)', () => {
  const seat = playerSeat('lounge_seat_0')!;

  it('sits in a free seat, and gets up at its first standing place', () => {
    const { seating, world, at } = controller();
    expect(seating.sit('jukebox')).toBe(false);
    expect(seating.sit(seat.id)).toBe(true);
    expect(world.sitPlayer).toHaveBeenCalledWith(seat);
    expect(seating.seat).toBe(seat);
    expect(seating.sit('lounge_seat_1')).toBe(false);
    seating.standUp();
    expect(at()).toEqual({ ...seat.stand[0], y: 0 });
    expect(seating.seat).toBeNull();
    seating.standUp();
    expect(world.standPlayer).toHaveBeenCalledTimes(1);
  });

  it('gets up at the free place nearest to where he sat down from', () => {
    const { seating, world, blocked, bodies, at } = controller();
    const booth = playerSeat('south_booth_0_seat_0')!;
    for (const near of booth.stand) {
      world.standPlayer({ x: near.x, y: 0, z: near.z - 0.1 });
      expect(seating.sit(booth.id)).toBe(true);
      seating.standUp();
      expect(at()).toMatchObject(near);
    }
    // Between two, the order of the data settles it; and a place further than he can step is none.
    const bench = playerSeat('waiting_bench_0_seat_0')!;
    world.standPlayer({ x: 8, y: 0, z: bench.stand[0].z });
    seating.sit(bench.id);
    seating.standUp();
    expect(at()).toMatchObject(bench.stand[0]);
    const from = { x: booth.stand[1].x, y: 0, z: booth.stand[1].z - 0.1 };
    world.standPlayer(from);
    seating.sit(booth.id);
    blocked.push(booth.stand[1]);
    bodies.push(booth.stand[2]);
    seating.standUp();
    expect(at()).toEqual(from);
  });

  it('sits only from within 2.5 m of a place to get up at', () => {
    const { seating, world } = controller();
    const [first] = seat.stand;
    for (const [dx, state] of [[2.45, 'free'], [2.55, null]] as const) {
      world.standPlayer({ x: first.x - dx, y: 0, z: first.z });
      expect(seating.state(seat.id)).toBe(state);
      expect(seating.sit(seat.id)).toBe(state === 'free');
      seating.standUp();
    }
    expect(seating.state('jukebox')).toBeNull();
  });

  it('never sits from behind a seat, but from beside it or, on a stool, from its own side', () => {
    const { seating, world } = controller();
    const from = (id: string, dx: number, dz: number) => {
      const { x, z } = playerSeat(id)!;
      world.standPlayer({ x: x + dx, y: 0, z: z + dz });
      return seating.state(id);
    };
    expect([from('waiting_bench_0_seat_0', 0, 0.8), from('waiting_bench_0_seat_0', -1.1, 0), from('waiting_bench_0_seat_0', 0, -0.8)])
      .toEqual(['free', 'free', null]);
    expect([from('waiting_bench_1_seat_0', 0, -0.8), from('waiting_bench_1_seat_0', 0, 0.8)]).toEqual(['free', null]);
    expect([from('lounge_armchair_seat', -0.9, 0), from('lounge_armchair_seat', 0.8, 0)]).toEqual(['free', null]);
    expect(from('bar_stool_1', 0.8, 0)).toBe('free');
  });

  it('takes the next place when the first is built over or has somebody in it, else the one he came from', () => {
    const { seating, blocked, bodies, at } = controller();
    seating.sit(seat.id);
    blocked.push(seat.stand[0]);
    seating.standUp();
    expect(at()).toMatchObject(seat.stand[1]);
    blocked.length = 0;
    seating.sit(seat.id);
    bodies.push({ x: seat.stand[0].x + 0.5, z: seat.stand[0].z });
    seating.standUp();
    expect(at()).toMatchObject(seat.stand[1]);
    bodies.push(seat.stand[1]);
    const from = at();
    seating.sit(seat.id);
    seating.standUp();
    expect(at()).toEqual(from);
  });

  it('every mode but sitting and Pause gets him up: a catch, the report, a window, a restart', () => {
    for (const mode of ['sitting', 'pause']) {
      const { seating } = controller();
      seating.sit(seat.id);
      seating.enterMode(mode);
      expect(seating.seat, mode).toBe(seat);
    }
    for (const mode of ['walking', 'shakedown', 'report', 'ending', 'title', 'wiring', 'inventory', 'minigame']) {
      const { seating, occupancy, at } = controller();
      seating.sit(seat.id);
      seating.enterMode(mode);
      expect(seating.seat, mode).toBeNull();
      expect(at(), mode).toMatchObject(seat.stand[0]);
      expect(occupancy.isPlayerSeat(seat.id)).toBe(false);
    }
  });

  it('interact or a walking key gets him up, and the inventory key does before its window, by his own bindings', () => {
    for (const code of ['KeyE', 'KeyW', 'KeyA', 'KeyS', 'KeyD']) expect(seatedKey(DEFAULT_KEY_BINDINGS, code), code).toBe('stand');
    expect(seatedKey(DEFAULT_KEY_BINDINGS, DEFAULT_KEY_BINDINGS.inventory)).toBe('window');
    for (const code of ['Space', 'ShiftLeft', 'KeyF', 'KeyG', 'KeyC']) expect(seatedKey(DEFAULT_KEY_BINDINGS, code), code).toBeNull();
    const rebound = { ...DEFAULT_KEY_BINDINGS, interact: 'KeyQ', moveForward: 'ArrowUp', inventory: 'KeyB' };
    expect(['KeyQ', 'ArrowUp', 'KeyB', 'KeyE', 'KeyW', 'KeyI'].map((code) => seatedKey(rebound, code)))
      .toEqual(['stand', 'stand', 'window', null, null, null]);
  });

  it('on an escort no seat answers, only the cabinet and the outer doors, and held not even those', () => {
    const escort = { phase: 'walking', slotId: 'cabinet_3' } as const;
    for (const { id } of PLAYER_SEATS) {
      expect(escortAllows(escort, id), id).toBe(false);
      expect(escortAllows({ phase: 'held' }, id), id).toBe(false);
    }
    expect(escortAllows(escort, 'cabinet_3') && escortAllows(escort, 'restroom_door')).toBe(true);
    expect(escortAllows(escort, 'cabinet_4')).toBe(false);
    expect(escortAllows({ phase: 'held' }, 'cabinet_3') || escortAllows({ phase: 'held' }, 'restroom_door')).toBe(false);
  });

  it('a customer keeps the seat he has or heads for, and never picks the player’s', () => {
    const { seating, occupancy } = controller();
    occupancy.reserve('lounge_seat_1', 'npc_1');
    expect(seating.state('lounge_seat_1')).toBe('taken');
    expect(seating.sit('lounge_seat_1')).toBe(false);
    occupancy.occupy('lounge_seat_1', 'npc_1');
    expect(seating.sit('lounge_seat_1')).toBe(false);
    expect(seating.sit('lounge_seat_0')).toBe(true);
    expect(occupancy.reserve('lounge_seat_0', 'npc_2')).toBe(false);
    for (let i = 0; i < 20; i++) expect(occupancy.pickFree(TOKEN_TAP_LOUNGE_SEATS, () => i / 20)?.id).toMatch(/_[23]$/);
    seating.standUp();
    expect(occupancy.reserve('lounge_seat_0', 'npc_2')).toBe(true);
  });

  it('the security chair is a guard’s from when he sets off for it', () => {
    const { seating, guards, world } = controller();
    const chair = playerSeat('security_chair_seat')!;
    world.standPlayer({ ...chair.stand[0], y: 0 });
    guards.push({ x: 0, z: 0, mode: 'patrolling' });
    expect(seating.state(chair.id)).toBe('free');
    guards[0].mode = 'visiting';
    expect(seating.state(chair.id)).toBe('taken');
    guards[0].mode = 'patrolling';
    seating.sit(chair.id);
    expect(seating.wanted()).toBe(false);
    guards[0].mode = 'visiting';
    expect(seating.wanted()).toBe(false); // still far off
    Object.assign(guards[0], { x: chair.x - 1, z: chair.z });
    expect(seating.wanted()).toBe(true);
    guards[0].mode = 'patrolling';
    expect(seating.wanted()).toBe(false);
    guards[0].mode = 'monitoring';
    expect(seating.wanted()).toBe(true);
  });

  it('a bench seat is a worker’s who has set off for it, and the others stay free', () => {
    const { seating, workers, world } = controller();
    world.standPlayer({ x: -7.4, y: 0, z: -25.7 });
    workers.push({ x: 0, z: 0, seat: 1 }, { x: 0, z: 0, seat: null });
    expect(MAINTENANCE_SEAT_IDS.map((id) => seating.state(id))).toEqual(['free', 'taken', 'free']);
    workers[0].seat = null;
    const { x, z } = playerSeat(MAINTENANCE_SEAT_IDS[0])!;
    seating.sit(MAINTENANCE_SEAT_IDS[0]);
    workers[0] = { x: x + 0.6, z, seat: 1 };
    expect(seating.wanted()).toBe(false); // his is the next one along
    workers[0].seat = 0;
    expect(seating.wanted()).toBe(true);
  });

  it('the world goes on around him, as when he walks', () => {
    expect(GUARD_LIVE_MODES.has('sitting')).toBe(true);
    expect(workersLive('shift', 'sitting')).toBe(true);
    const at = { x: -28, z: 5 };
    expect(jukeboxTuneVolume('sitting', at, new Set())).toBe(jukeboxTuneVolume('walking', at, new Set()));
  });

  it('glides for 0.35 s and ends on the seat, turned round exactly once', () => {
    const glide = new SeatGlide({ x: 0, y: 1.65, z: 0 }, { x: 1, y: 1.2, z: 2 }, { yaw: 3, pitch: -0.4 });
    let yaw = 0;
    let pitch = 0;
    let seconds = 0;
    let last = { x: 0, y: 1.65, z: 0 };
    for (let at = glide.step(DT); at; at = glide.step(DT)) {
      seconds += DT;
      yaw += at.yaw;
      pitch += at.pitch;
      expect(at.y).toBeLessThanOrEqual(last.y);
      last = at;
    }
    expect(seconds).toBeGreaterThanOrEqual(SIT_GLIDE_SECONDS);
    expect(seconds).toBeLessThan(SIT_GLIDE_SECONDS + 2 * DT);
    expect(last).toMatchObject({ x: 1, y: 1.2, z: 2 });
    expect(yaw).toBeCloseTo(3, 9);
    expect(pitch).toBeCloseTo(-0.4, 9);
  });
});

describe('in the real arcade', () => {
  let arcade: Awaited<ReturnType<typeof guardArcade>>;
  let physics: PhysicsWorld;
  let player: ArcadeWorld;
  const keys = new Set<string>();
  const state = createInitialState(() => 0.5);
  const camera = new THREE.PerspectiveCamera();
  const inner = () => player as unknown as { yaw: number; pitch: number; stamina: { value: number } };
  /** A frame of the player's world: his movement or his seat, and nothing of the others. */
  const frame = (paused = false) => player.update(DT, state, undefined, { paused });
  const occupancy = new SeatOccupancy();
  const bodies: Place[] = [];
  let seating: SeatingController;

  beforeAll(async () => {
    arcade = await guardArcade({ x: 0, z: 0 });
    physics = (await realPhysics(arcade.staticBoxes)).physics;
    camera.rotation.order = 'YXZ';
    // The same doors, prompts and cameras, with his real body and controls.
    player = Object.assign(Object.create(ArcadeWorld.prototype), arcade.world, {
      physics, keys, camera, keyBindings: DEFAULT_KEY_BINDINGS, yaw: 0, pitch: 0, inputEnabled: true, cameraOverride: false,
      grounded: true, verticalVelocity: 0, stamina: { value: 1, exhausted: false }, desiredDelta: new THREE.Vector3(),
    }) as ArcadeWorld;
    seating = new SeatingController({
      world: () => player, occupancy, bodies: () => bodies, guards: () => [], workers: () => [],
    });
  });
  beforeEach(() => {
    keys.clear();
    bodies.length = 0;
    seating.standUp();
    player.setInputEnabled(true);
  });

  const eyeGap = (seat: PlayerSeat) => Math.hypot(camera.position.x - seat.x, camera.position.y - FLOOR_Y[floorOf(seat)] - seat.eyeY, camera.position.z - seat.z);

  it('every seat: he settles at its eye height facing off it, stays put, and walks away from every way up', () => {
    for (const seat of PLAYER_SEATS) {
      for (let way = 0; way < seat.stand.length; way++) {
        player.setPlayerPose(new THREE.Vector3(seat.stand[way].x, FLOOR_Y[floorOf(seat)], seat.stand[way].z), 1);
        bodies.length = 0;
        bodies.push(...seat.stand.slice(0, way).map(p => ({ ...p, floor: seat.floor })));
        // Held from walking up: it neither moves him nor counts later.
        keys.add('KeyW');
        expect(seating.sit(seat.id), seat.id).toBe(true);
        for (let i = 0; i < 0.5 / DT; i++) expect(frame()).toBeNull();
        expect(eyeGap(seat), seat.id).toBeLessThan(1e-9);
        const look = camera.getWorldDirection(new THREE.Vector3());
        expect(look.x * Math.sin(seat.yaw) + look.z * Math.cos(seat.yaw), seat.id).toBeCloseTo(1, 6);
        expect(gap(player.getPlayerPosition(), seat), seat.id).toBeLessThan(1e-6);
        expect(player.getPlayerMoveSample()).toBeNull();
        keys.clear();
        seating.standUp();
        const spot = seat.stand[way];
        for (let i = 0; i < 5; i++) frame();
        const p = player.getPlayerPosition();
        expect(gap(p, spot), `${seat.id}, way ${way}`).toBeLessThan(0.02);
        expect(Math.abs(p.y - FLOOR_Y[floorOf(seat)]), seat.id).toBeLessThan(0.05);
        expect(camera.position.y).toBeCloseTo(p.y + 1.65, 6);
      }
    }
  });

  it('food court: out of every booth with all the other seats taken, and somebody just up across the middle aisle', () => {
    const diner = PLAYER_SEATS.filter(({ id }) => id.startsWith('diner_bench_'));
    expect(diner).toHaveLength(32);
    for (const seat of diner) {
      const [own] = seat.stand;
      player.setPlayerPose(new THREE.Vector3(own.x, 0, own.z), 1);
      bodies.length = 0;
      bodies.push(...diner.filter((other) => other !== seat).flatMap((other) => [other, ...(gap(other.stand[0], own) > 0.01 ? [other.stand[0]] : [])]));
      expect(seating.sit(seat.id), seat.id).toBe(true);
      for (let i = 0; i < 0.5 / DT; i++) frame();
      seating.standUp();
      for (let i = 0; i < 5; i++) frame();
      expect(gap(player.getPlayerPosition(), own), seat.id).toBeLessThan(0.02);
    }
  });

  it('gets his breath back as when standing, looks round freely, and nothing moves while paused', () => {
    const seat = playerSeat('bar_stool_2')!;
    player.setPlayerPose(new THREE.Vector3(seat.stand[0].x, 0, seat.stand[0].z), Math.PI / 2, -0.5);
    inner().stamina.value = 0.2;
    seating.sit(seat.id);
    keys.add('KeyW');
    keys.add('ShiftLeft');
    frame();
    const paused = camera.position.clone();
    for (let i = 0; i < 20; i++) frame(true);
    expect(camera.position.distanceTo(paused)).toBe(0);
    // Looking round half way down adds to the turn.
    inner().yaw += 0.5;
    for (let i = 0; i < 1 / DT; i++) frame();
    const look = camera.getWorldDirection(new THREE.Vector3());
    expect(Math.atan2(look.x, look.z)).toBeCloseTo(seat.yaw + 0.5, 6);
    expect(inner().stamina.value).toBeGreaterThan(0.2);
    keys.clear();
    seating.standUp();
    // He goes on looking the same way.
    expect(camera.getWorldDirection(new THREE.Vector3()).distanceTo(look)).toBeLessThan(1e-9);
  });

  it('sat down from on top of something with nowhere else to go, he drops back to the floor', () => {
    const seat = playerSeat('waiting_bench_0_seat_0')!;
    player.setPlayerPose(new THREE.Vector3(8, 0.9, -20), 0);
    bodies.push(...seat.stand);
    seating.sit(seat.id);
    frame();
    seating.standUp();
    for (let i = 0; i < 2 / DT; i++) frame();
    expect(player.getPlayerPosition().y).toBeLessThan(0.05);
    expect(gap(player.getPlayerPosition(), { x: 8, z: -20 })).toBeLessThan(0.02);
  });

  it('a new shift or a table finds him on his feet, whatever closed the seat', () => {
    const seat = playerSeat('lounge_armchair_seat')!;
    player.setPlayerPose(new THREE.Vector3(seat.stand[0].x, 0, seat.stand[0].z), 0);
    expect(seating.sit(seat.id)).toBe(true);
    frame();
    player.resetPlayerPosition();
    const spawn = player.getPlayerPosition().clone();
    for (let i = 0; i < 20; i++) frame();
    expect(gap(player.getPlayerPosition(), spawn)).toBeLessThan(1e-6);
    expect(camera.position.y).toBeCloseTo(1.65, 1);
  });

  /** The guard fresh at `start`, looking at `at`. */
  const sendGuard = (start: Place, at: XZ) => {
    const { guards, guard, world, caught } = arcade;
    guards.reset(1);
    leaveOne(guards);
    Object.assign(guard, guards.getAgents()[0]);
    (guards.getAgents() as unknown[])[0] = guard;
    world.closeStaffDoors();
    caught.mockClear();
    Object.assign(guard, { x: start.x, z: start.z, floor: start.floor, yaw: Math.atan2(at.x - start.x, at.z - start.z) });
  };

  /**
   * The most a sit and stand may save him on foot: a guard's own reach. A shorter
   * shortcut leaves a guard on his heels still able to take him from where he sat down.
   */
  const SHORTCUT_M = 1.3;

  it('sitting down and getting up is no way across furniture, from any place a seat can be had', () => {
    const mapOf = (level: 0 | 1) => {
      const floor = player.getStaticFloor(level);
      const walk = floorWalk(floor);
      const reachable = walk.reachableFrom(createGuardNavigationGraph().filter(n => floorOf(n) === level));
      return { floor, walk, reachable };
    };
    const ground = mapOf(0);
    const upstairs = mapOf(1);
    const view = new THREE.PerspectiveCamera(70, 1, 0.05, 50);
    const bad: string[] = [];
    const never: string[] = [];
    for (const seat of PLAYER_SEATS) {
      const { floor, walk, reachable } = seat.floor === 1 ? upstairs : ground;
      const y = FLOOR_Y[floorOf(seat)];
      const onFoot = seat.stand.map((place) => walk.metresFrom(place, 6));
      /** Aimed at his lap or at the back of the seat, it is the seat he is offered. */
      const offered = (at: XZ) => [-0.75, -0.4].some((up) => {
        view.position.set(at.x, y + 1.65, at.z);
        view.lookAt(seat.x, y + seat.eyeY + up, seat.z);
        view.updateMatrixWorld(true);
        return arcade.interactables.update(view, state)?.id === seat.id;
      });
      let had = false;
      for (let dx = -3.3; dx <= 3.3; dx += 0.15) {
        for (let dz = -3.3; dz <= 3.3; dz += 0.15) {
          const at = { x: seat.x + dx, z: seat.z + dz };
          if (floor.blockedDisc(at.x, at.z, PLAYER_RADIUS_M) || !reachable(at)) continue;
          for (const inWay of [null, ...seat.stand]) {
            bodies.length = 0;
            if (inWay) bodies.push({ ...inWay, floor: seat.floor });
            player.setPlayerPose(new THREE.Vector3(at.x, y, at.z), 0);
            if (!seating.sit(seat.id)) break;
            had ||= offered(at);
            seating.standUp();
            const to = player.getPlayerPosition();
            const straight = gap(at, to);
            if (straight < 1e-4) continue;
            const place = seat.stand.findIndex((p) => gap(p, to) < 1e-4);
            const metres = onFoot[place](at);
            if ((straight > 2.5 + 1e-4 || metres - straight > SHORTCUT_M) && offered(at)) {
              bad.push(`${seat.id} from ${at.x.toFixed(2)}, ${at.z.toFixed(2)} to ${to.x.toFixed(2)}, ${to.z.toFixed(2)}: ${straight.toFixed(1)} m, ${metres.toFixed(1)} on foot`);
            }
          }
        }
      }
      if (!had) never.push(seat.id);
    }
    expect(never).toEqual([]);
    expect(bad).toEqual([]);
  }, 120_000);

  it.each(['south_booth_0', 'south_booth_1', 'bar_booth_1', 'bar_booth_2', 'lounge_couch_north', 'lounge_couch_south', 'casino_couch'])(
    'a chasing guard catches him however he hops between the seats of the %s', (name) => {
      const { guard, caught, step } = arcade;
      const { seats } = SEAT_FURNITURE.find((f) => f.name === name)!;
      const y = FLOOR_Y[floorOf(seats[0])];
      const places = seats[0].stand;
      for (const start of places) {
        const nodes = createGuardNavigationGraph().filter(n => sameFloor(n, seats[0])).sort((a, b) => gap(a, start) - gap(b, start));
        const node = nodes.find((n) => gap(n, start) > 2 && arcade.interactables.hasLineOfSight(
          new THREE.Vector3(n.x, y + 1.65, n.z), new THREE.Vector3(start.x, y + 1.65, start.z)))!;
        player.setPlayerPose(new THREE.Vector3(start.x, y, start.z), 0);
        sendGuard(node, start);
        let seconds = 0;
        let hops = 0;
        const eye = (height: number) => {
          const { x, z } = player.getPlayerPosition();
          return new THREE.Vector3(x, y + height, z);
        };
        while (!caught.mock.calls.length && seconds < 25) {
          const here = player.getPlayerPosition().clone();
          let best: { seat: PlayerSeat; away: number } | null = null;
          if (gap(guard, here) < 2.6) {
            // The seat that would put him furthest from the guard, if any is better than staying.
            bodies.length = 0;
            bodies.push(guard);
            for (const seat of seats) {
              player.setPlayerPose(here, 0);
              if (!seating.sit(seat.id)) continue;
              seating.standUp();
              const away = gap(player.getPlayerPosition(), guard);
              if (away > (best?.away ?? gap(here, guard) + 0.05)) best = { seat, away };
            }
            player.setPlayerPose(here, 0);
          }
          if (best) {
            hops++;
            seating.sit(best.seat.id);
            step(eye(best.seat.eyeY), true);
            seconds += DT;
            if (caught.mock.calls.length) break;
            seating.standUp();
          }
          step(eye(1.65), true);
          seconds += DT;
        }
        seating.standUp();
        expect(caught, `from ${start.x}, ${start.z}, after ${hops} hops`).toHaveBeenCalled();
      }
    }, 60_000);

  it('a guard sees him in every seat and catches him there, from two or three sides', () => {
    const nodes = createGuardNavigationGraph();
    const { interactables, caught, step } = arcade;
    let sides = 0;
    const hidden: string[] = [];
    for (const seat of PLAYER_SEATS) {
      const y = FLOOR_Y[floorOf(seat)];
      const eye = new THREE.Vector3(seat.x, y + seat.eyeY, seat.z);
      const starts = nodes.filter((n) => sameFloor(n, seat) && gap(n, seat) > 1.4 && gap(n, seat) <= GUARD_SIGHT_RANGE_M &&
        interactables.hasLineOfSight(new THREE.Vector3(n.x, y + 1.65, n.z), eye))
        .sort((a, b) => gap(a, seat) - gap(b, seat));
      if (starts.length === 0) { hidden.push(seat.id); continue; }
      // The nearest, then up to two more at least 40 degrees round from the others.
      const bearing = (n: XZ) => Math.atan2(n.x - seat.x, n.z - seat.z);
      const picked: XZ[] = [];
      for (const n of starts) {
        if (picked.length < 3 && picked.every((p) => Math.cos(bearing(p) - bearing(n)) < Math.cos(40 * Math.PI / 180))) picked.push(n);
      }
      sides += picked.length;
      for (const start of picked) {
        sendGuard(start, seat);
        let seconds = 0;
        while (!caught.mock.calls.length && seconds < 10) {
          step(eye, true);
          seconds += DT;
        }
        expect(caught, `${seat.id} from ${start.x}, ${start.z}`).toHaveBeenCalled();
      }
    }
    expect(hidden).toEqual([]);
    expect(sides).toBeGreaterThan(PLAYER_SEATS.length);
  }, 120_000);
});
