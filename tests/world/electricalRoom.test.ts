import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID as P, WING_HOLD_RANGE_M } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { Action, GameState, ToolId } from '../../src/sim/types';
import { workTargetFor } from '../../src/cabinetActions';
import { DEFAULT_KEY_BINDINGS, formatPrompt, rebind } from '../../src/ui/keybinds';
import { clearCabinetScreenUpdaters, clearLiveScreenTextures } from '../../src/world/assets';
import { areaSpec } from '../../src/world/doorRegistry';
import { EMERGENCY_PANEL_SIZE, LightingController } from '../../src/world/lighting';
import { darkMachinePrompt, isElectricalPanelId } from '../../src/world/interactables';
import { PLAYER_RADIUS_M } from '../../src/world/physics';
import {
  SECURITY_CAMERAS,
  SecurityMonitors,
  cameraSeesPoint,
  createFeedCamera,
} from '../../src/world/securityCameras';
import {
  EVIDENCE_LOCKER,
  SECURITY_DESK_SEAT,
  SECURITY_DOOR_INSIDE,
} from '../../src/world/securityRoom';
import {
  BASEMENT_LIGHTS,
  ELECTRICAL_CAMERA_MOUNT,
  ELECTRICAL_CAMERA_PANEL,
  ELECTRICAL_MAIN_PANEL,
  ELECTRICAL_ROOM_BOUNDS,
} from '../../src/world/basementLayout';
import { FLOOR_Y, distanceOnFloor, groundY, type XZ } from '../../src/world/floors';
import { buildArcade } from './buildArcade';
import { DT, HIDDEN, guardArcade } from './guardArcade';
import { createMock2dDocument } from './mock2d';
import { walkGap } from './walkClearance';

const EYE_M = 1.65;
const PANELS = [ELECTRICAL_MAIN_PANEL, ELECTRICAL_CAMERA_PANEL];
const CAMERA = SECURITY_CAMERAS[8];
const LONG = 60_000;

/** The basement's floor and its ceiling (V7). */
const FLOOR = FLOOR_Y[-1];
const CEILING = FLOOR + 3.2;
const below = (x: number, z: number): XZ => ({ x, z, floor: -1 });
const eyeAt = (p: XZ, y = EYE_M) => new THREE.Vector3(p.x, groundY(p) + y, p.z);
const shift = () => dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: P });

function holding(state: GameState, heldTool: ToolId | null): GameState {
  const player = state.players[P];
  return { ...state, players: { ...state.players, [P]: { ...player, staff: { ...player.staff, heldTool } } } };
}
const act = (state: GameState, type: 'POWER_CUT' | 'CAMERA_CUT' | 'POWER_RESTORED' | 'CAMERAS_RESTORED') =>
  dispatch(state, { type, playerId: P, witnessed: false } as Action);

describe('the electrical room (V4F)', () => {
  let mock: ReturnType<typeof createMock2dDocument>;
  let arcade: Awaited<ReturnType<typeof buildArcade>>;

  beforeAll(async () => {
    mock = createMock2dDocument();
    arcade = await buildArcade();
  }, LONG);
  afterAll(() => {
    clearCabinetScreenUpdaters();
    clearLiveScreenTextures();
    mock.restore();
  });
  beforeEach(() => swing(0));

  /** Every door this share of the way open. */
  const swing = (share: number) => {
    for (const { pivot, openAngle, closedAngle } of arcade.doors.values()) {
      pivot.rotation.y = closedAngle + (openAngle - closedAngle) * share;
      pivot.updateMatrixWorld(true);
    }
  };
  const aimAt = (from: XZ, target: THREE.Vector3): THREE.PerspectiveCamera => {
    const camera = new THREE.PerspectiveCamera();
    camera.position.copy(eyeAt(from));
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    return camera;
  };
  /** What the 9th camera's monitor takes in. */
  const feedFrustum = (): THREE.Frustum => {
    const feed = createFeedCamera(CAMERA);
    return new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(feed.projectionMatrix, feed.matrixWorldInverse));
  };
  const read = (panel: typeof PANELS[number], state: GameState) => arcade.interactables.update(
    aimAt(panel.stand, new THREE.Vector3(panel.x, panel.y + panel.h / 2, panel.z + panel.d / 2)), state, P);

  it('the 9th camera hangs at the electrical mount, its rod up to the 3.2 m ceiling, live like the others', () => {
    expect(CAMERA).toEqual({ id: 'camera_electrical', zone: 'electrical', ...ELECTRICAL_CAMERA_MOUNT, ceilingY: CEILING });
    const top = (i: number) => new THREE.Box3().setFromObject(arcade.scene.getObjectByName(`security_camera_${i}`)!).max.y;
    expect(top(8)).toBeCloseTo(CEILING, 6);
    for (let i = 0; i < 8; i++) expect(top(i), `camera ${i}`).toBeCloseTo(i >= 6 ? 10 : 5, 6);

    const { securityCameras } = arcade.populated;
    const atPanel = eyeAt(ELECTRICAL_MAIN_PANEL.stand);
    expect(securityCameras.sees(atPanel)).toBe(false);
    securityCameras.setLive(true);
    expect(securityCameras.sees(atPanel)).toBe(true);
    securityCameras.setLive(false);
  });

  it('tips wire_clippers, heist_lobby, heist_code: live cameras see both panels and the staff hallway, dark ones nothing', () => {
    const { securityCameras } = arcade.populated;
    const hallway = { x: -27.6, z: -25 };
    for (const [i, spot] of [...PANELS.map(({ stand }) => stand), hallway].entries()) {
      expect(securityCameras.sees(eyeAt(spot)), `dark, spot ${i}`).toBe(false);
      securityCameras.setLive(true);
      expect(securityCameras.sees(eyeAt(spot)), `live, spot ${i}`).toBe(true);
      securityCameras.setLive(false);
    }
  });

  it('it sees both panel stands past the door, however far open that is, and its feed shows them', () => {
    const frustum = feedFrustum();
    for (let k = 0; k <= 20; k++) {
      swing(k / 20);
      for (const { id, stand } of PANELS) {
        expect(cameraSeesPoint(CAMERA, eyeAt(stand), arcade.interactables), `${id}, ${k}/20 open`).toBe(true);
        expect(frustum.containsPoint(eyeAt(stand)), id).toBe(true);
      }
    }
  });

  it('it sees a player wherever he can hold a panel, with the door shut, half open and wide open', () => {
    // An open door has no collider, so its leaf keeps nobody out of a spot.
    const leaves = new Set([...arcade.doors.values()].map((d) => d.collider.id - 1));
    const solids = arcade.staticBoxes.filter((b, i) => !leaves.has(i) && b.y + b.hy > FLOOR + 0.1 && b.y - b.hy < FLOOR + 1.8);
    const { minX, maxX, minZ, maxZ } = ELECTRICAL_ROOM_BOUNDS;
    // Within a hold's reach of the stand or of the panel, with room for the player's body.
    const spots = ({ x, z, w, d, stand }: typeof PANELS[number]) => {
      const found: XZ[] = [];
      for (let px = minX; px <= maxX; px += 0.1) {
        for (let pz = minZ; pz <= maxZ; pz += 0.1) {
          const p = below(px, pz);
          const toPanel = Math.hypot(Math.max(0, Math.abs(px - x) - w / 2), Math.max(0, Math.abs(pz - z) - d / 2));
          if (Math.min(toPanel, Math.hypot(px - stand.x, pz - stand.z)) > WING_HOLD_RANGE_M) continue;
          if (walkGap(p, p, solids) >= PLAYER_RADIUS_M) found.push(p);
        }
      }
      expect(found.length).toBeGreaterThan(200);
      return found;
    };
    const hidden = (at: readonly XZ[]) =>
      at.filter((p) => !cameraSeesPoint(CAMERA, eyeAt(p), arcade.interactables));
    const [main, wires] = PANELS.map(spots);
    for (const share of [0, 0.5, 1]) {
      swing(share);
      expect(hidden(main), `main panel, ${share} open`).toEqual([]);
      expect(hidden(wires), `camera panel, ${share} open`).toEqual([]);
    }
  });

  it('it fits under the 3.2 m ceiling, clear of the partition, the ceiling panels and the door all the way open', () => {
    const group = arcade.scene.getObjectByName('security_camera_8')!;
    const parts = group.children.map((part) => new THREE.Box3().setFromObject(part));
    const [head, rod] = parts;
    expect(head.max.y).toBeLessThan(CEILING - 0.02);
    expect(rod.max.y).toBeCloseTo(CEILING, 6);
    expect(rod.min.y).toBeLessThan(head.max.y);
    // The wall it hangs beside, the glowing panel and the outage's red one.
    for (const part of parts) expect(part.min.x).toBeGreaterThan(ELECTRICAL_ROOM_BOUNDS.minX + 0.02);
    const lighting = new LightingController(arcade.scene);
    try {
      const slab = new THREE.BoxGeometry(EMERGENCY_PANEL_SIZE.w, EMERGENCY_PANEL_SIZE.h, EMERGENCY_PANEL_SIZE.d);
      slab.computeBoundingBox();
      const lamp = BASEMENT_LIGHTS.find(({ name }) => name === 'electrical_light_0')!;
      const fittings = [new THREE.Box3().setFromCenterAndSize(
        new THREE.Vector3(lamp.x, CEILING - 0.03, lamp.z), new THREE.Vector3(0.9, 0.06, 0.2))];
      const [, panels] = lighting.allPanels;
      for (let i = 0; i < panels.count; i++) {
        const place = new THREE.Matrix4();
        panels.getMatrixAt(i, place);
        fittings.push(slab.boundingBox!.clone().applyMatrix4(place));
      }
      // Both kinds hang in this room.
      const { minX, maxX, minZ, maxZ } = ELECTRICAL_ROOM_BOUNDS;
      expect(fittings.filter(({ min, max }) => min.x > minX && max.x < maxX && min.z > minZ && max.z < maxZ)).toHaveLength(2);
      for (const part of parts) {
        for (const fitting of fittings) expect(part.intersectsBox(fitting)).toBe(false);
      }
    } finally {
      lighting.dispose();
    }
    for (const id of ['electrical_door', 'electrical_storage_door']) {
      const leaf = arcade.doors.get(id).pivot.getObjectByName('door_leaf')!;
      for (let k = 0; k <= 20; k++) {
        swing(k / 20);
        const box = new THREE.Box3().setFromObject(leaf);
        for (const part of parts) expect(part.intersectsBox(box), `${id}, ${k}/20 open`).toBe(false);
      }
    }
  });

  it('it sees, and its feed shows, nothing outside the electrical room, doors shut or open', () => {
    const { minX, maxX, minZ, maxZ } = ELECTRICAL_ROOM_BOUNDS;
    const lens = new THREE.Vector3(CAMERA.x, CAMERA.y, CAMERA.z);
    const frustum = feedFrustum();
    const seen: string[] = [];
    let inside = 0;
    for (const share of [0, 0.5, 1]) {
      swing(share);
      // The corridor, the passage and the storage hall's side round it, a wall's thickness and more beyond the room.
      for (let x = minX - 7; x <= maxX + 6; x += 0.25) {
        for (let z = minZ - 5; z <= maxZ + 8; z += 0.25) {
          for (const y of [0.1, 1, EYE_M, 2.3]) {
            const p = new THREE.Vector3(x, FLOOR + y, z);
            const visible = cameraSeesPoint(CAMERA, p, arcade.interactables) ||
              (frustum.containsPoint(p) && arcade.interactables.hasLineOfSight(lens, p));
            if (!visible) continue;
            if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) inside++;
            else seen.push(`(${x}, ${y} up, ${z}), ${share} open`);
          }
        }
      }
    }
    expect(seen).toEqual([]);
    expect(inside).toBeGreaterThan(100);
  }, LONG);

  it('the 9th monitor, in the row above the grid, shows the electrical feed, on a backing 1.15 to 2.75 m up', () => {
    const screens = SECURITY_CAMERAS.map((_, i) => arcade.scene.getObjectByName(`security_monitor_${i}`) as THREE.Mesh);
    expect(arcade.scene.getObjectByName(`security_monitor_${SECURITY_CAMERAS.length}`)).toBeUndefined();
    const at = screens[8].getWorldPosition(new THREE.Vector3());
    expect([at.x, at.y, at.z].map((v) => +v.toFixed(6))).toEqual([16.758, 2.45, -21.17]);
    const boxOf = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);
    for (let i = 0; i < 8; i++) expect(boxOf(screens[i]).intersectsBox(boxOf(screens[8])), `${i}`).toBe(false);

    const wall = arcade.scene.getObjectByName('security_room_monitor_wall')!;
    const { min, max } = boxOf(wall);
    expect([min.y, max.y].map((v) => +v.toFixed(6))).toEqual([1.15, 2.75]);
    const collider = arcade.staticBoxes.find((s) => Math.abs(s.x - 16.785) < 1e-6 && s.z === SECURITY_DESK_SEAT.z)!;
    expect([collider.y - collider.hy, collider.y + collider.hy].map((v) => +v.toFixed(6))).toEqual([1.15, 2.75]);
    expect(collider.z - collider.hz).toBeCloseTo(min.z, 6);
    expect(collider.z + collider.hz).toBeCloseTo(max.z, 6);

    // Screen i shows camera i, one render a frame.
    const target: { current: THREE.WebGLRenderTarget | null } = { current: null };
    const shown: [THREE.WebGLRenderTarget | null, THREE.Camera][] = [];
    const renderer = {
      getRenderTarget: () => target.current,
      setRenderTarget: (t: THREE.WebGLRenderTarget | null) => { target.current = t; },
      render: (_: THREE.Object3D, camera: THREE.Camera) => { shown.push([target.current, camera]); },
    };
    const monitors = new SecurityMonitors(screens, SECURITY_CAMERAS);
    for (let i = 0; i < SECURITY_CAMERAS.length; i++) monitors.update(renderer as never, arcade.scene, true, true);
    expect(shown).toHaveLength(SECURITY_CAMERAS.length);
    expect((screens[8].material as THREE.MeshBasicMaterial).map).toBe(shown[8][0]!.texture);
    const { x, y, z } = ELECTRICAL_CAMERA_MOUNT;
    expect(shown[8][1].position.toArray()).toEqual([x, y, z]);
    monitors.dispose();
  });

  it('the taller backing blocks no view of the locker, the desk seat or a search point, and no walk', () => {
    const { interactables } = arcade;
    const points = areaSpec('security_room').searchPoints;
    const spots = [...points, SECURITY_DESK_SEAT, EVIDENCE_LOCKER.stand, SECURITY_DOOR_INSIDE];
    // From high up on a jump too, where the wall is new.
    for (const y of [1.0, EYE_M, 2.3]) {
      for (const p of points) {
        for (const spot of spots) {
          expect(interactables.hasLineOfSight(eyeAt(p), eyeAt(spot, y)), `${p.x},${p.z} to ${spot.x},${spot.z} at ${y}`).toBe(true);
        }
      }
    }
    for (const p of points) {
      for (const spot of [SECURITY_DOOR_INSIDE, EVIDENCE_LOCKER.stand]) expect(interactables.canWalk(p, spot)).toBe(true);
    }
  });

  it('both panels are registered and aimable from their stands, with the door open too', () => {
    const state = holding(shift(), 'wireClippers');
    for (const share of [0, 1]) {
      swing(share);
      for (const panel of PANELS) {
        expect(isElectricalPanelId(panel.id)).toBe(true);
        expect(arcade.scene.getObjectByName(panel.id)!.userData.interactableId).toBe(panel.id);
        expect(read(panel, state), panel.id).toMatchObject({ id: panel.id, actionable: true });
      }
    }
    expect(isElectricalPanelId('electrical_door')).toBe(false);
    expect(isElectricalPanelId('toString')).toBe(false);
  });

  it('panel prompts follow the power, the cuts, the tool in hand and the job', () => {
    const prompt = (panel: typeof PANELS[number], state: GameState) => {
      const hit = read(panel, state)!;
      expect(hit.id).toBe(panel.id);
      return [hit.prompt, hit.actionable];
    };
    const main = (state: GameState) => prompt(ELECTRICAL_MAIN_PANEL, state);
    const wires = (state: GameState) => prompt(ELECTRICAL_CAMERA_PANEL, state);

    const lit = shift();
    const clippers = holding(lit, 'wireClippers');
    for (const state of [createInitialState(() => 0.5), { ...clippers, phase: 'pre_shift' as const }]) {
      expect(main(state)).toEqual(['', false]);
      expect(wires(state)).toEqual(['', false]);
    }
    for (const state of [lit, holding(lit, 'repairKit')]) {
      expect(main(state)).toEqual(['Main Power Panel — Needs the Wire Clippers', false]);
      expect(wires(state)).toEqual(['Camera System Panel — Needs the Wire Clippers', false]);
    }
    expect(main(clippers)).toEqual(['[Hold E] Cut the Power', true]);
    expect(wires(clippers)).toEqual(['[Hold E] Cut the Camera Wires', true]);

    // The power is out: the panel offers the job, whatever else is in hand. The cameras are on backup power.
    const dark = act(clippers, 'POWER_CUT');
    expect(main(dark)).toEqual(['Restore Power (Job) — Needs the Electrical Kit', false]);
    expect(main(holding(dark, null))).toEqual(['Restore Power (Job) — Needs the Electrical Kit', false]);
    expect(main(holding(dark, 'repairKit'))).toEqual(['[Hold F] Restore Power (Job)', true]);
    expect(wires(dark)).toEqual(['[Hold E] Cut the Camera Wires', true]);
    // A worker, or the player, brought it back: not again this shift.
    const byJob = dispatch(holding(dark, 'repairKit'), { type: 'JOB_COMPLETE', playerId: P, jobId: 'restore_power' });
    expect(byJob.power.outage).toBe(false);
    for (const back of [act(dark, 'POWER_RESTORED'), holding(byJob, 'wireClippers'), byJob]) {
      expect(main(back)).toEqual(['Main Power Panel — Already cut this shift', false]);
    }

    const blind = act(clippers, 'CAMERA_CUT');
    expect(wires(blind)).toEqual(['Camera System Panel — NO SIGNAL', false]);
    expect(wires(holding(blind, null))).toEqual(['Camera System Panel — NO SIGNAL', false]);
    expect(main(blind)).toEqual(['[Hold E] Cut the Power', true]);
    expect(wires(act(blind, 'CAMERAS_RESTORED'))).toEqual(['Camera System Panel — Already cut this shift', false]);

    // Shown with the key bound now.
    const rebound = rebind(rebind(DEFAULT_KEY_BINDINGS, 'interact', 'KeyQ'), 'work', 'KeyT');
    expect(formatPrompt(main(clippers)[0] as string, rebound)).toBe('[Hold Q] Cut the Power');
    expect(formatPrompt(main(holding(dark, 'repairKit'))[0] as string, rebound)).toBe('[Hold T] Restore Power (Job)');
  });

  it('the work key restores the power at the main panel only, and no panel is a dark machine', () => {
    const dark = act(holding(shift(), 'wireClippers'), 'POWER_CUT');
    for (const { id } of PANELS) {
      if (!isElectricalPanelId(id)) throw new Error(id);
      expect(workTargetFor(dark, id)?.kind).toBe(id === 'electrical_main_panel' ? 'restore_power' : undefined);
      expect(workTargetFor(act(dark, 'POWER_RESTORED'), id)).toBeNull();
      expect(darkMachinePrompt(dark, P, id)).toBeNull();
    }
  });
});

describe('sendMonitorTo in the real arcade (V4F)', () => {
  it('stands the monitoring guard up and sends him to search the electrical room, alarm or not', async () => {
    const { guards, guard, opened, step, search } = await guardArcade({ x: 11.4, z: -17.5 });
    const { id, searchPoints } = { id: guard.id, searchPoints: areaSpec('electrical_room').searchPoints };
    const spot = below(2.46, 20);
    const until = (done: () => boolean, seconds: number) => {
      for (let t = 0; t < seconds && !done(); t += DT) step(HIDDEN, false);
      expect(done()).toBe(true);
    };
    // Nobody monitors: on patrol, and on his way to the desk.
    guards.setSecurityDesk(SECURITY_DESK_SEAT);
    expect(guards.sendMonitorTo(spot)).toBeNull();
    until(() => guard.mode === 'visiting', 60);
    expect(guards.sendMonitorTo(spot)).toBeNull();
    expect(guard.mode).toBe('visiting');
    until(() => guards.isMonitoring(), 60);

    // An alarm leaves him at the desk; the cut sends him.
    guards.raiseAlarm({ x: -22.9, z: -28.5 });
    expect(guard.mode).toBe('monitoring');
    opened.length = 0;
    expect(guards.sendMonitorTo(spot)).toBe(id);
    expect(guard.mode).toBe('investigating');
    expect(guards.isMonitoring()).toBe(false);
    expect(guards.sendMonitorTo(spot)).toBeNull();
    // He looks in the room as `investigateAt` has him do.
    expect(guard.lastKnownPlayerPos).toEqual(searchPoints[0]);

    // As the caller will: the desk closes with the cameras and opens again once they are back.
    guards.setSecurityDesk(null);
    until(() => distanceOnFloor(guard, searchPoints[0]) < 1e-6, 40);
    // Down the South stairs, the nearer ones from his desk (V7).
    expect([...new Set(opened)]).toEqual(['security_door', 'south_stairs_door', 'electrical_door']);
    expect(search(searchPoints).looked).toEqual(expect.arrayContaining([0, 1]));
    expect(guard.mode).toBe('patrolling');

    // The visit was cut short, so the next one waits a whole gap, and there is one.
    guards.setSecurityDesk(SECURITY_DESK_SEAT);
    for (let t = 0; t < 19; t += DT) {
      step(HIDDEN, false);
      expect(guard.mode).toBe('patrolling');
    }
    until(() => guards.isMonitoring(), 90);
  }, LONG);

  it('on the way he answers an alarm like any other guard, and at the desk he still pursues on sight', async () => {
    const { guards, guard, step } = await guardArcade({ x: 11.4, z: -17.5 });
    guards.setSecurityDesk(SECURITY_DESK_SEAT);
    for (let t = 0; t < 90 && !guards.isMonitoring(); t += DT) step(HIDDEN, false);
    guards.sendMonitorTo(below(2.46, 20));
    step(HIDDEN, false);
    guards.raiseAlarm({ x: -22.9, z: -28.5 });
    expect(guard.lastKnownPlayerPos).toEqual(areaSpec('manager_office').searchPoints[0]);

    // Only a guard at the monitors goes: a pursuer keeps after the player.
    for (let t = 0; t < 150 && !guards.isMonitoring(); t += DT) step(HIDDEN, false);
    expect(guards.isMonitoring()).toBe(true);
    step(new THREE.Vector3(16.6, EYE_M, -19.3), true);
    expect(guard.mode).toBe('pursuing');
    expect(guards.sendMonitorTo(below(2.46, 20))).toBeNull();
    expect(guard.mode).toBe('pursuing');
  }, LONG);
});
