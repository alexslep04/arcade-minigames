import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { workTargetFor } from '../../src/cabinetActions';
import { JobActions } from '../../src/jobActions';
import { JobPassGrace, witnessRanges } from '../../src/outageRules';
import { OutageResponse, POWER_REPAIR_ID } from '../../src/outageResponse';
import { SabotageActions, type SabotageId } from '../../src/sabotageActions';
import { LOCAL_PLAYER_ID as P } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { isPowerOut } from '../../src/sim/power';
import { canEnterLockedRoom, hasJobPass, type LockedRoomId } from '../../src/sim/staffWing';
import type { Action, GameState, ToolId } from '../../src/sim/types';
import { DOOR_ALARM_TOAST, INTRUDER_ALERT_TOAST, lockedDoorAlarm, lockedRoomTrespass } from '../../src/stealthFlow';
import { AssetRegistry, clearCabinetScreenUpdaters, clearLiveScreenTextures } from '../../src/world/assets';
import type { XZ } from '../../src/world/crowd';
import { followAreas } from '../../src/world/doorRegistry';
import type { InteractableHit } from '../../src/world/interactables';
import {
  HallCameraWatch,
  hallCameraTrespass,
  keycardDoorUnlocked,
  lockedRoomAt,
  unlockedKeycardDoors,
} from '../../src/world/lockedRooms';
import { HALL_CAMERA_ID } from '../../src/world/securityCameras';
import { People } from '../../src/world/people';
import type { PhysicsWorld } from '../../src/world/physics';
import { createGuardNavigationGraph, createWorkerNavigationGraph, isGuardOpenableDoor } from '../../src/world/scene';
import { SecurityGuardManager } from '../../src/world/securityGuards';
import { SECURITY_DESK_SEAT } from '../../src/world/securityRoom';
import { ELECTRICAL_CAMERA_PANEL, ELECTRICAL_DOOR_ID as DOOR, ELECTRICAL_MAIN_PANEL } from '../../src/world/staffWingLayout';
import { WorkerManager } from '../../src/world/workers';
import { buildWorld, realPhysics } from './buildArcade';
import { createMock2dDocument } from './mock2d';
import { DT, NO_JOBS, gap, parkMiller, standAt, workerOpens } from './workerArcade';

/** Lights Out in the real arcade: real doors, capsules, cameras, guards and workers, in main.ts's frame order. */

const LONG = 90_000;
const WALK_MPS = 4.8;
const MAIN = 'electrical_main_panel';
const SPOT = { [MAIN]: ELECTRICAL_MAIN_PANEL, electrical_camera_panel: ELECTRICAL_CAMERA_PANEL };
/** In the corridor before the room's door, past its frame, and just inside. */
const CORRIDOR = { x: -28.5, z: -25.6 };
const DOORWAY = { x: -28.6, z: -26.6 };
const FAR_OFF = { x: 0, z: 10 };
const INSIDE = { x: -29.0, z: -28.0 };

const cleanup: (() => void)[] = [];
beforeEach(() => {
  const mock = createMock2dDocument();
  cleanup.push(() => {
    clearCabinetScreenUpdaters();
    clearLiveScreenTextures();
    mock.restore();
    vi.unstubAllGlobals();
  });
});
afterEach(() => { for (const done of cleanup.splice(0).reverse()) done(); });

async function lightsOut() {
  const { world, staticBoxes, interactables, physics: stub } = await buildWorld();
  clearCabinetScreenUpdaters();
  clearLiveScreenTextures();
  // Rapier times its steps with it.
  Object.assign(window, { performance });
  const { physics, setDoorCollider } = await realPhysics(staticBoxes);
  cleanup.push(() => (physics as PhysicsWorld).dispose());
  stub.getPlayerPosition.mockImplementation(() => physics.getPlayerPosition());
  stub.setColliderEnabled.mockImplementation((collider, enabled) => setDoorCollider({ collider }, enabled));

  let state = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });
  const me = () => state.players[P];
  const patch = (change: Partial<GameState['players'][string]>) => {
    state = { ...state, players: { ...state.players, [P]: { ...me(), ...change } } };
  };
  const setKeycard = (has: boolean) =>
    patch({ pockets: { ...me().pockets, securityKeys: has ? [{ shift: state.shift }] : [] } });
  setKeycard(true);
  const actions: Action['type'][] = [];
  const apply = (action: Action) => {
    actions.push(action.type);
    state = dispatch(state, action, () => 0.5);
    return state;
  };
  const toasts: string[] = [];
  const alarms: string[] = [];
  const toast = (text: string) => { toasts.push(text); };

  const assets = { instantiate: async () => new THREE.Group() } as unknown as AssetRegistry;
  const doors = {
    isOpen: (id: Parameters<typeof world.isDoorOpen>[0]) => world.isDoorOpen(id),
    inDoorway: (p: XZ) => world.isInDoorway(p),
  };
  const caught = vi.fn();
  const guards = await SecurityGuardManager.create(new THREE.Scene(), assets, createGuardNavigationGraph(), interactables,
    caught, undefined, { ...doors, canOpen: isGuardOpenableDoor, open: (id) => { world.openDoorForGuard(id); } }, () => 0.37);
  guards.setSearchAreas(followAreas());
  (guards.getAgents() as unknown[]).splice(1);
  const workers = await WorkerManager.create(new THREE.Scene(), assets, createWorkerNavigationGraph(), interactables,
    { ...doors, canOpen: workerOpens, open: (id) => { world.openDoorForWorker(id); } }, parkMiller(7));
  workers.reset(state.shift, world.getWorkerSites());
  const people = new People(physics, world.getStaticFloor(), world.getChokepoints());

  const player = () => world.getPlayerPosition();
  const eye = () => world.getCamera().position.clone();
  const witnessed = () => {
    const { guardM, bystanderM } = witnessRanges(isPowerOut(state));
    return guards.hasLineOfSight(eye(), guardM) || world.securityCamerasSee(eye()) ||
      workers.findWitness(eye(), interactables, undefined, bystanderM) !== null;
  };
  const onSeen = vi.fn(() => { guards.alert(eye(), null); });
  const sound = {
    playUiClick: vi.fn(), playWrong: vi.fn(), playCoinInsert: vi.fn(), playLose: vi.fn(), playPowerDown: vi.fn(), playPowerBack: vi.fn(),
  };
  const sabotage = new SabotageActions({ getState: () => state, dispatch: apply, witnessed, onSeen, toast, sound });
  const jobs = new JobActions({
    getState: () => state, applyAction: apply, toast, sound, rng: () => 0, playerPosition: player,
    openWiring: vi.fn(), pickGlass: () => false,
  });
  const outage = new OutageResponse({
    world, guards: () => guards, workers: () => workers, desk: SECURITY_DESK_SEAT, dispatch: apply, sound, toast,
    powerOut: vi.fn(), powerBack: vi.fn(),
  });
  const grace = new JobPassGrace();
  const hallWatch = new HallCameraWatch();
  let wasRoom: LockedRoomId | null = null;
  /** As main.ts's own. */
  const checkLockedRooms = () => {
    const room = lockedRoomAt(player());
    const hasPass = grace.step(room, room !== null && hasJobPass(state, P, room));
    hallWatch.step(player(), () => world.securityCamerasSee(eye(), HALL_CAMERA_ID));
    const was = wasRoom;
    wasRoom = room;
    if (!room) return;
    const seenAtDoor = hallWatch.takeSeen();
    const canEnter = hasPass || canEnterLockedRoom(state, P, room);
    if (lockedDoorAlarm({ wasRoom: was, room, canEnter, escorted: false })) alarms.push(DOOR_ALARM_TOAST);
    else if (hallCameraTrespass({ wasRoom: was, room, seenAtDoor, hasPass, escorted: false, alarmActive: alarms.length > 0 })) {
      alarms.push(INTRUDER_ALERT_TOAST);
    } else if (lockedRoomTrespass({ room, hasPass, alarmActive: alarms.length > 0, escorted: false,
      securitySees: () => guards.hasLineOfSight(eye()) || world.securityCamerasSee(eye()) })) alarms.push(INTRUDER_ALERT_TOAST);
  };

  let hit: InteractableHit | null = null;
  const keys = { e: false, f: false };
  let camerasLive = false;
  let look = new THREE.Vector3(0, 1.65, -30);
  const frame = (move: XZ | null = null) => {
    world.updateOuterDoorTraffic([], player(), [...guards.getAgents(), ...workers.getAgents()], DT,
      unlockedKeycardDoors(state, P, player()));
    const bodies = () => [...guards.getBodies(true), ...workers.getBodies()];
    const ctx = people.beginFrame(DT, bodies(), player(), null);
    people.syncBodies(bodies(), player(), new Set());
    if (move) physics.movePlayer(new THREE.Vector3(move.x, 0, move.z));
    const { x, z } = player();
    const camera = world.getCamera();
    camera.position.set(x, 1.65, z);
    camera.lookAt(look);
    camera.updateMatrixWorld(true);
    hit = world.update(DT, state, { unlockedKeycardDoors: unlockedKeycardDoors(state, P, player()) });
    guards.update(DT, eye(), me().wardrobe.wantedOutfitsThisShift.includes(me().wardrobe.equipped), ctx);
    workers.update(DT, NO_JOBS, ctx);
    checkLockedRooms();
    world.setSecurityCamerasLive(camerasLive);
    jobs.updateWorkHold(DT, keys.f, hit?.id ?? null);
    sabotage.update(DT, player(), keys.e && hit?.id === sabotage.active);
    outage.step(state);
  };
  const run = (seconds: number, each?: () => void) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      frame();
      each?.();
    }
  };
  const walkTo = (to: XZ, speed = WALK_MPS) => {
    look = new THREE.Vector3(to.x, 1.65, to.z);
    for (let i = 0; gap(player(), to) > 0.03; i++) {
      expect(i, `on the way to ${to.x}, ${to.z}`).toBeLessThan(400);
      const step = Math.min(1, (speed * DT) / gap(player(), to));
      frame({ x: (to.x - player().x) * step, z: (to.z - player().z) * step });
    }
  };
  const aimAt = (id: SabotageId) => {
    const { x, y, z, h, d } = SPOT[id];
    look = new THREE.Vector3(x, y + h / 2, z + d / 2);
    frame();
    expect(hit?.id).toBe(id);
  };
  /** A press of E on the electrical door, as the keydown does it. */
  const pressDoor = (): boolean => {
    if (!world.isDoorOpen(DOOR) && !keycardDoorUnlocked(state, P, DOOR, player())) return false;
    world.toggleDoor(DOOR);
    return true;
  };
  const watch = (on: boolean) => { camerasLive = on; world.setSecurityCamerasLive(on); };
  const place = (at: XZ) => physics.setPlayerPosition(at.x, 0, at.z);
  return {
    world, guards, workers, sabotage, jobs, outage, keys, toasts, alarms, actions, onSeen, sound, caught, me, player, eye, witnessed,
    apply, setKeycard, frame, run, walkTo, aimAt, pressDoor, place,
    get state() { return state; },
    get hit() { return hit; },
    /** A guard sits at the monitors, or not. */
    watch,
    /** A new run, with a keycard, in the corridor before the shut door; the guard is far off. */
    restart: () => {
      watch(false);
      world.closeStaffDoors();
      apply({ type: 'START_RUN' });
      apply({ type: 'START_SHIFT', playerId: P });
      guards.reset(state.shift);
      (guards.getAgents() as unknown[]).splice(1);
      Object.assign(guards.getAgents()[0], FAR_OFF);
      grace.reset();
      outage.reset();
      workers.reset(state.shift, world.getWorkerSites());
      alarms.length = 0;
      setKeycard(true);
      place(CORRIDOR);
      frame();
    },
    hold: (heldTool: ToolId | null) => patch({ staff: { ...me().staff, heldTool } }),
    pressE(id: SabotageId) { keys.e = true; return sabotage.start(id); },
    pressF() { keys.f = true; return jobs.work(workTargetFor(state, hit?.id ?? null)!); },
  };
}
type Game = Awaited<ReturnType<typeof lightsOut>>;

/** Nobody near, and nobody on duty at the monitors. */
function clearTheWing(t: Game) {
  Object.assign(t.guards.getAgents()[0], FAR_OFF);
}
/** Stands at the panel and cuts it, the clippers in hand. */
function cutAt(t: Game, id: SabotageId) {
  t.hold('wireClippers');
  t.place(SPOT[id].stand);
  t.aimAt(id);
  expect(t.pressE(id)).toBe(true);
  t.run(3.2);
  t.keys.e = false;
}

describe('Lights Out (V4F)', () => {
  it('the whole story: cut, dark, a guard and a worker sent, restored by the job, lights back, out without an alarm', async () => {
    const t = await lightsOut();
    clearTheWing(t);
    const lights = t.world.getLighting().lights;
    const lit = lights.map(({ intensity, color }) => [intensity, color.getHex()]);

    // In with a keycard, clippers in hand.
    t.hold('wireClippers');
    t.place(CORRIDOR);
    t.frame();
    expect(t.pressDoor()).toBe(true);
    t.walkTo(INSIDE);
    t.walkTo(ELECTRICAL_MAIN_PANEL.stand);
    t.aimAt(MAIN);
    expect(t.hit).toMatchObject({ prompt: '[Hold E] Cut the Power', actionable: true });
    t.pressE(MAIN);
    t.run(2.9);
    expect(t.state.power.outage).toBe(false);
    t.run(0.2);

    // Dark, in the frame of the cut.
    expect(t.actions).toEqual(['POWER_CUT']);
    expect(t.toasts).toEqual(['Lights out! You cut the power.']);
    expect(t.onSeen).not.toHaveBeenCalled();
    expect(t.world.getLighting().isPowerOut()).toBe(true);
    expect(lights.map(({ intensity }) => intensity)).not.toEqual(lit.map(([intensity]) => intensity));
    const [guard] = t.guards.getAgents();
    expect(guard.mode).toBe('investigating');
    expect(t.workers.priorityRepairStatus(POWER_REPAIR_ID)).not.toBeNull();
    // The key is still down, and nothing else is cut.
    t.run(4);
    expect(t.actions).toEqual(['POWER_CUT']);
    t.keys.e = false;

    // Out for the kit, the keycard gone, and back in on the job's pass, with the room's camera live.
    t.walkTo(INSIDE);
    if (!t.world.isDoorOpen(DOOR)) t.pressDoor();
    t.walkTo(DOORWAY);
    t.walkTo(CORRIDOR);
    t.setKeycard(false);
    t.hold('repairKit');
    t.watch(true);
    t.run(6);
    if (!t.world.isDoorOpen(DOOR)) expect(t.pressDoor()).toBe(true);
    t.walkTo(DOORWAY);
    t.walkTo(INSIDE);
    t.walkTo(ELECTRICAL_MAIN_PANEL.stand);
    expect(t.world.securityCamerasSee(t.eye())).toBe(true);
    t.aimAt(MAIN);
    expect(t.hit).toMatchObject({ prompt: '[Hold F] Restore Power (Job)', actionable: true });
    const cash = t.me().cashCents;
    expect(t.pressF()).toBe(true);
    t.run(5.1);
    t.keys.f = false;

    // Lit as before, paid once, and the worker called off.
    expect(t.actions).toEqual(['POWER_CUT', 'JOB_COMPLETE']);
    expect(t.toasts).toEqual(['Lights out! You cut the power.', 'Power restored! +$3.00.']);
    expect(t.me().cashCents).toBe(cash + 300);
    expect(t.world.getLighting().isPowerOut()).toBe(false);
    expect(lights.map(({ intensity, color }) => [intensity, color.getHex()])).toEqual(lit);
    expect(t.workers.priorityRepairStatus(POWER_REPAIR_ID)).toBeNull();

    // No pass and no keycard any more: watched all the way out, and let go.
    expect(canEnterLockedRoom(t.state, P, 'electrical_room')).toBe(false);
    t.run(3);
    expect(t.world.securityCamerasSee(t.eye())).toBe(true);
    t.walkTo(INSIDE);
    if (!t.world.isDoorOpen(DOOR)) expect(t.pressDoor()).toBe(true);
    t.walkTo(DOORWAY);
    t.walkTo(CORRIDOR);
    t.run(8);
    expect(t.alarms).toEqual([]);
    expect(t.caught).not.toHaveBeenCalled();
    expect(t.actions).toEqual(['POWER_CUT', 'JOB_COMPLETE']);
  }, LONG);

  it("the room's live camera sees its own cut: the outfit is wanted, the guards come, then the cameras are dead", async () => {
    for (const [id, action, toast] of [
      ['electrical_camera_panel', 'CAMERA_CUT', 'Camera wires cut... but someone saw you! Security has your description.'],
      [MAIN, 'POWER_CUT', 'Lights out... but someone saw you! Security has your description.'],
    ] as const) {
      const t = await lightsOut();
      clearTheWing(t);
      t.watch(true);
      cutAt(t, id);
      expect(t.actions, id).toEqual([action]);
      expect(t.toasts, id).toEqual([toast]);
      expect(t.onSeen, id).toHaveBeenCalledTimes(1);
      expect(t.me().wardrobe.wantedOutfitsThisShift, id).toEqual(['default']);
      expect(t.guards.getAgents()[0].mode, id).toBe('investigating');
      // The cameras are on backup power.
      expect(t.world.securityCamerasSee(t.eye()), id).toBe(id === MAIN);

      // With nobody at the monitors nobody saw it.
      const unseen = await lightsOut();
      clearTheWing(unseen);
      cutAt(unseen, id);
      expect(unseen.onSeen, id).not.toHaveBeenCalled();
      expect(unseen.me().wardrobe.wantedOutfitsThisShift, id).toEqual([]);
    }
  }, LONG);

  it('who sees the cut goes by the ranges before it: a guard 10 m off does, though he sees 6 m the moment after', async () => {
    const t = await lightsOut();
    const { stand } = ELECTRICAL_MAIN_PANEL;
    t.hold('wireClippers');
    t.place(stand);
    t.aimAt(MAIN);
    // Nowhere in the wing is that long a view of the panel, so his sight is made up.
    const los = vi.spyOn(t.guards, 'hasLineOfSight').mockImplementation((_, range = 16) => range >= 10);
    expect(t.witnessed()).toBe(true);
    t.pressE(MAIN);
    t.run(3.2);
    expect(t.onSeen).toHaveBeenCalledTimes(1);
    expect(t.witnessed()).toBe(false);
    los.mockRestore();
  }, LONG);

  it('whoever finishes first restores once: a worker, while the player is holding F', async () => {
    const t = await lightsOut();
    clearTheWing(t);
    // On their feet down the corridor, so that the walk is short.
    t.workers.getAgents().forEach((w, i) => standAt(w, { x: -23.5 + i * 2, z: -25 }));
    cutAt(t, MAIN);
    t.watch(true);
    t.hold('repairKit');
    t.aimAt(MAIN);
    const cash = t.me().cashCents;
    let held = 0;
    for (let s = 0; s < 60 && t.state.power.outage; s += DT) {
      // Lets go before the 5 s are up, over and over.
      t.keys.f = s % 4.5 < 4.4;
      t.frame();
      held = Math.max(held, t.jobs.holdProgress);
    }
    expect(held).toBeGreaterThan(0.8);
    expect(t.state.power.outage).toBe(false);
    t.keys.f = true;
    t.run(8);
    expect(t.actions).toEqual(['POWER_CUT', 'POWER_RESTORED']);
    expect(t.me().cashCents).toBe(cash);
    expect(t.toasts.at(-1)).toBe('The lights are back on.');
    // The worker took the pass with him; the live camera still lets the player go.
    expect(t.alarms).toEqual([]);
  }, LONG);

  it('a pass that ends inside lets him out, by the job, by a worker, or with a keycard on him; not back in', async () => {
    const t = await lightsOut();
    clearTheWing(t);
    const ends: [string, boolean, () => void][] = [
      ['his own job', false, () => { t.hold('repairKit'); t.apply({ type: 'JOB_COMPLETE', playerId: P, jobId: 'restore_power' }); }],
      ['a worker', false, () => { t.apply({ type: 'POWER_RESTORED' }); }],
      ['a worker, a keycard in his pocket', true, () => { t.apply({ type: 'POWER_RESTORED' }); }],
    ];
    for (const [name, keycard, end] of ends) {
      t.restart();
      cutAt(t, MAIN);
      expect(t.state.power.outage, name).toBe(true);
      t.setKeycard(keycard);
      t.watch(true);
      t.run(1);
      end();
      t.run(5);
      expect(hasJobPass(t.state, P, 'electrical_room'), name).toBe(false);
      expect(t.world.securityCamerasSee(t.eye()), name).toBe(true);
      expect(t.alarms, name).toEqual([]);
      t.walkTo(INSIDE);
      if (!t.world.isDoorOpen(DOOR)) expect(t.pressDoor(), name).toBe(true);
      t.walkTo(DOORWAY);
      t.walkTo(CORRIDOR);
      expect(t.alarms, name).toEqual([]);
      // The door is still swinging shut, or somebody holds it: back in is trespass again.
      t.world.openDoorForGuard(DOOR);
      t.frame();
      t.walkTo(DOORWAY);
      t.walkTo(INSIDE);
      t.walkTo(ELECTRICAL_MAIN_PANEL.stand);
      expect(t.alarms, name).toEqual([keycard ? INTRUDER_ALERT_TOAST : DOOR_ALARM_TOAST]);
    }
  }, LONG);

  it('V5C: the hallway camera catches a walk through either watched door, once, keycard or not', async () => {
    const t = await lightsOut();
    const doors = [['electrical_door', -28.5], ['office_door', -22.9]] as const;
    for (const [door, x] of doors) {
      for (const [keycard, watched, alarms] of [
        [true, true, [INTRUDER_ALERT_TOAST]],
        [true, false, []],
        [false, true, [DOOR_ALARM_TOAST]],
      ] as const) {
        // Straight in, and hugging either side of the frame.
        for (const side of [-0.3, 0, 0.3]) {
          const label = `${door}, ${keycard ? 'a keycard' : 'no keycard'}, ${watched ? '' : 'not '}watched, ${side} m`;
          t.restart();
          (t.guards.getAgents() as unknown[]).splice(0);
          t.setKeycard(keycard);
          t.watch(watched);
          t.place({ x: x + side, z: -24.8 });
          t.world.toggleDoor(door);
          t.run(1);
          t.walkTo({ x: x + side, z: -26.45 });
          expect(t.alarms, `${label}, before the door`).toEqual([]);
          // On the first frame inside.
          for (let z = -26.5; lockedRoomAt(t.player()) === null; z -= 0.04) t.walkTo({ x: x + side, z });
          expect(t.player().z, label).toBeGreaterThan(-26.8);
          expect(t.alarms, label).toEqual(alarms);
          t.run(0.5);
          expect(t.alarms, label).toHaveLength(alarms.length);
        }
      }
    }
    // The stockroom is nobody's business.
    t.restart();
    t.watch(true);
    t.place({ x: -19.5, z: -24.8 });
    t.world.toggleDoor('stockroom_door');
    t.run(1);
    t.walkTo({ x: -19.5, z: -27.6 });
    expect(t.alarms).toEqual([]);
  }, LONG);

  it('leaving through the door while it closes sets nothing off, however slow and wherever he stops', async () => {
    const t = await lightsOut();
    for (const speed of [4.8, 0.8]) {
      for (const wait of [0, 3.7]) {
        // Straight, and hugging either side of the frame.
        for (const side of [0, -0.15, 0.35]) {
          const label = `${speed} m/s, ${wait} s, ${side} m`;
          t.restart();
          // Nobody else at the door.
          (t.guards.getAgents() as unknown[]).splice(0);
          cutAt(t, MAIN);
          t.setKeycard(false);
          t.apply({ type: 'POWER_RESTORED' });
          t.watch(true);
          t.walkTo({ x: -29.4, z: -28.2 });
          expect(t.pressDoor(), label).toBe(true);
          t.run(wait);
          t.walkTo({ x: -28.6 + side, z: -27.6 }, speed);
          // It may have shut in his face: from inside it always opens.
          if (!t.world.isDoorOpen(DOOR)) expect(t.pressDoor(), label).toBe(true);
          // On the threshold, half out and out: he stops, and the door does what it likes.
          for (const z of [-26.9, -26.6, -26.2]) {
            t.walkTo({ x: -28.6 + side, z }, speed);
            t.run(z === -26.6 ? 5 : 1);
          }
          t.walkTo(CORRIDOR, speed);
          t.run(5);
          expect(t.world.isDoorOpen(DOOR), label).toBe(false);
          expect(lockedRoomAt(t.player()), label).toBeNull();
          expect(t.alarms, label).toEqual([]);
        }
      }
    }
  }, LONG);
});
