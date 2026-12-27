import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../../src/sim/engine';
import { GUARD_LIVE_MODES, jukeboxTuneVolume, workersLive } from '../../src/main';
import { DEFAULT_KEY_BINDINGS } from '../../src/ui/keybinds';
import { SeatOccupancy } from '../../src/world/casinoSeats';
import type { PhysicsWorld } from '../../src/world/physics';
import { MAINTENANCE_SEAT_IDS, PLAYER_SEATS, playerSeat, type PlayerSeat } from '../../src/world/playerSeats';
import { ArcadeWorld, createGuardNavigationGraph } from '../../src/world/scene';
import { GUARD_SIGHT_RANGE_M } from '../../src/world/securityGuards';
import { SIT_GLIDE_SECONDS, SeatGlide, SeatingController, standsUpOn } from '../../src/world/seating';
import { TOKEN_TAP_LOUNGE_SEATS } from '../../src/world/tokenTapLounge';
import { realPhysics } from './buildArcade';
import { DT, guardArcade, parkOthers } from './guardArcade';

type XZ = { x: number; z: number };
const gap = (a: XZ, b: XZ) => Math.hypot(a.x - b.x, a.z - b.z);

/** The controller over a world that only remembers where he is. */
function controller() {
  let at = { x: 3, y: 0, z: 4 };
  const blocked: XZ[] = [];
  const bodies: XZ[] = [];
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

  it('interact or a walking key gets him up, by his own bindings', () => {
    for (const code of ['KeyE', 'KeyW', 'KeyA', 'KeyS', 'KeyD']) expect(standsUpOn(DEFAULT_KEY_BINDINGS, code), code).toBe(true);
    for (const code of ['Space', 'ShiftLeft', 'KeyF', 'KeyG', 'KeyC']) expect(standsUpOn(DEFAULT_KEY_BINDINGS, code), code).toBe(false);
    const rebound = { ...DEFAULT_KEY_BINDINGS, interact: 'KeyQ', moveForward: 'ArrowUp' };
    expect(standsUpOn(rebound, 'KeyQ') && standsUpOn(rebound, 'ArrowUp')).toBe(true);
    expect(standsUpOn(rebound, 'KeyE') || standsUpOn(rebound, 'KeyW')).toBe(false);
  });

  it('a customer keeps the seat he has or heads for, and never picks the player’s', () => {
    const { seating, occupancy } = controller();
    occupancy.reserve('lounge_seat_1', 'npc_1');
    expect(seating.isTaken('lounge_seat_1')).toBe(true);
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
    const { seating, guards } = controller();
    const chair = playerSeat('security_chair_seat')!;
    guards.push({ x: 0, z: 0, mode: 'patrolling' });
    expect(seating.isTaken(chair.id)).toBe(false);
    guards[0].mode = 'visiting';
    expect(seating.isTaken(chair.id)).toBe(true);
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
    const { seating, workers } = controller();
    workers.push({ x: 0, z: 0, seat: 1 }, { x: 0, z: 0, seat: null });
    expect(MAINTENANCE_SEAT_IDS.map((id) => seating.isTaken(id))).toEqual([false, true, false]);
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
  const bodies: XZ[] = [];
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

  const eyeGap = (seat: PlayerSeat) => Math.hypot(camera.position.x - seat.x, camera.position.y - seat.eyeY, camera.position.z - seat.z);

  it('every seat: he settles at its eye height facing off it, stays put, and walks away from every way up', () => {
    for (const seat of PLAYER_SEATS) {
      for (let way = 0; way < seat.stand.length; way++) {
        player.setPlayerPose(new THREE.Vector3(seat.stand[way].x, 0, seat.stand[way].z), 1);
        bodies.length = 0;
        bodies.push(...seat.stand.slice(0, way));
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
        // Two people standing close together may leave only the place he came from, which is this one.
        expect(gap(p, spot), `${seat.id}, way ${way}`).toBeLessThan(0.02);
        expect(p.y, seat.id).toBeLessThan(0.05);
        expect(camera.position.y).toBeCloseTo(p.y + 1.65, 6);
      }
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
    player.setPlayerPose(new THREE.Vector3(8, 0.9, -19.5), 0);
    bodies.push(...seat.stand);
    seating.sit(seat.id);
    frame();
    seating.standUp();
    for (let i = 0; i < 2 / DT; i++) frame();
    expect(player.getPlayerPosition().y).toBeLessThan(0.05);
    expect(gap(player.getPlayerPosition(), { x: 8, z: -19.5 })).toBeLessThan(0.02);
  });

  it('a new shift or a table finds him on his feet, whatever closed the seat', () => {
    const seat = playerSeat('lounge_armchair_seat')!;
    seating.sit(seat.id);
    frame();
    player.resetPlayerPosition();
    const spawn = player.getPlayerPosition().clone();
    for (let i = 0; i < 20; i++) frame();
    expect(gap(player.getPlayerPosition(), spawn)).toBeLessThan(1e-6);
    expect(camera.position.y).toBeCloseTo(1.65, 1);
  });

  it('a guard sees him in every seat and catches him there, from across the room', () => {
    const nodes = createGuardNavigationGraph();
    const { guards, guard, world, interactables, caught, step } = arcade;
    const hidden: string[] = [];
    for (const seat of PLAYER_SEATS) {
      const eye = new THREE.Vector3(seat.x, seat.eyeY, seat.z);
      const starts = nodes.filter((n) => gap(n, seat) > 1.4 && gap(n, seat) <= GUARD_SIGHT_RANGE_M &&
        interactables.hasLineOfSight(new THREE.Vector3(n.x, 1.65, n.z), eye))
        .sort((a, b) => gap(a, seat) - gap(b, seat));
      if (starts.length === 0) { hidden.push(seat.id); continue; }
      guards.reset(1);
      parkOthers(guards);
      Object.assign(guard, guards.getAgents()[0]);
      (guards.getAgents() as unknown[])[0] = guard;
      world.closeStaffDoors();
      caught.mockClear();
      const start = starts[0];
      Object.assign(guard, { x: start.x, z: start.z, yaw: Math.atan2(seat.x - start.x, seat.z - start.z) });
      let seconds = 0;
      while (!caught.mock.calls.length && seconds < 8) {
        step(eye, true);
        seconds += DT;
      }
      expect(caught, `${seat.id} from ${start.x}, ${start.z}`).toHaveBeenCalled();
    }
    expect(hidden).toEqual([]);
  }, 120_000);
});
