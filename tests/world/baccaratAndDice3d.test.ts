import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ALL_MACHINE_IDS, LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { withCash } from '../sim/testHelpers';
import type { BaccaratState, GameState } from '../../src/sim/types';
import {
  AssetRegistry,
  MACHINE_ASSET_ID,
  clearCabinetScreenUpdaters,
  removeCabinetScreenUpdater,
  updateCabinetScreens,
  type AssetId,
} from '../../src/world/assets';
import { BaccaratTable3D } from '../../src/world/baccaratTable3d';
import {
  DICE_PIT_CENTER_Z,
  DICE_PIT_RIM_HEIGHT,
  DICE_TABLE_FELT_Y,
  DICE_ZONES_CENTER_Z,
  DICE_ZONES_MAX_Z,
  DICE_ZONES_MIN_Z,
  DIE_FACE_NORMALS,
  DIE_SIZE,
  DiceTable3D,
} from '../../src/world/diceTable3d';
import {
  InteractableManager,
  isDiceBetId,
  isDoorInteractableId,
  isMachineSlotId,
  parseDiceBetId,
  type BaccaratSeatId,
  type DiceSeatId,
  type InteractableId,
} from '../../src/world/interactables';

const WORLD_UP = new THREE.Vector3(0, 1, 0);

function createCameraLookingAtOrigin(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 50);
  camera.position.set(0, 0, 1.5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  return camera;
}

function createTargetMeshAtOrigin(): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial(),
  );
  mesh.position.set(0, 0, 0);
  mesh.updateMatrixWorld(true);
  return mesh;
}

function installMockCanvasDocument(): () => void {
  const originalDocument = globalThis.document;
  const mockCtx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    clearRect: vi.fn(),
    fillText: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
  };

  (globalThis as { document?: unknown }).document = {
    createElement: (tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 256,
          height: 192,
          getContext: () => mockCtx,
        };
      }
      return {};
    },
  };

  return () => {
    if (originalDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = originalDocument;
    }
  };
}

describe('10 new procedural arcade cabinet assets', () => {
  it('maps all 24 MachineIds to distinct cabinet AssetIds', () => {
    expect(ALL_MACHINE_IDS).toHaveLength(24);

    const mappedAssetIds = ALL_MACHINE_IDS.map((id) => MACHINE_ASSET_ID[id]);
    const uniqueAssetIds = new Set(mappedAssetIds);
    expect(uniqueAssetIds.size).toBe(24);

    const expectedNewCabinets: Record<string, AssetId> = {
      asteroids: 'cabinet_asteroids',
      flappy_neon: 'cabinet_flappy_neon',
      pac_maze: 'cabinet_pac_maze',
      crossy_lane: 'cabinet_crossy_lane',
      missile_command: 'cabinet_missile_command',
      reaction_rush: 'cabinet_reaction_rush',
      dino_runner: 'cabinet_dino_runner',
      memory_matrix: 'cabinet_memory_matrix',
      target_gallery: 'cabinet_target_gallery',
      rhythm_beat: 'cabinet_rhythm_beat',
    };

    for (const [machineId, expectedAssetId] of Object.entries(
      expectedNewCabinets,
    )) {
      expect(MACHINE_ASSET_ID[machineId as keyof typeof MACHINE_ASSET_ID]).toBe(
        expectedAssetId,
      );
    }
  });

  it('instantiates all 10 new cabinets with live screen meshes and removable attract updaters', async () => {
    const restoreDoc = installMockCanvasDocument();
    const registry = new AssetRegistry();
    const newCabinetIds: AssetId[] = [
      'cabinet_asteroids',
      'cabinet_flappy_neon',
      'cabinet_pac_maze',
      'cabinet_crossy_lane',
      'cabinet_missile_command',
      'cabinet_reaction_rush',
      'cabinet_dino_runner',
      'cabinet_memory_matrix',
      'cabinet_target_gallery',
      'cabinet_rhythm_beat',
    ];

    try {
      const cabinets: THREE.Object3D[] = [];
      for (const id of newCabinetIds) {
        const cabinet = await registry.instantiate(id);
        expect(cabinet).toBeInstanceOf(THREE.Object3D);

        let liveScreenMesh: THREE.Mesh | null = null;
        cabinet.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.userData?.isLiveScreen) {
            liveScreenMesh = obj;
          }
        });
        expect(liveScreenMesh).not.toBeNull();
        expect(liveScreenMesh!.userData.attractTexture).toBeInstanceOf(
          THREE.CanvasTexture,
        );
        cabinets.push(cabinet);
      }

      // Advance attract-mode screen updaters without error
      updateCabinetScreens(0.1);
      updateCabinetScreens(0.5);

      for (const cabinet of cabinets) {
        removeCabinetScreenUpdater(cabinet);
      }
    } finally {
      clearCabinetScreenUpdaters();
      restoreDoc();
    }
  });
});

describe('BaccaratTable3D', () => {
  it('exposes 3 seats (baccarat_seat_0..2), seat meshes, and syncs/clears Player & Banker 3D cards', () => {
    const table = new BaccaratTable3D();

    expect(table.group).toBeInstanceOf(THREE.Group);
    expect(table.seats).toHaveLength(3);
    expect(table.seats.map((s) => s.id)).toEqual([
      'baccarat_seat_0',
      'baccarat_seat_1',
      'baccarat_seat_2',
    ]);

    const seatIds: BaccaratSeatId[] = [
      'baccarat_seat_0',
      'baccarat_seat_1',
      'baccarat_seat_2',
    ];
    for (const seatId of seatIds) {
      const mesh = table.getSeatMesh(seatId);
      expect(mesh).not.toBeNull();
      expect(mesh?.name).toBe(seatId);
    }

    const playerCardsGroup = table.group.getObjectByName(
      'baccarat_player_cards',
    )!;
    const bankerCardsGroup = table.group.getObjectByName(
      'baccarat_banker_cards',
    )!;
    expect(playerCardsGroup).toBeDefined();
    expect(bankerCardsGroup).toBeDefined();
    expect(playerCardsGroup.children).toHaveLength(0);
    expect(bankerCardsGroup.children).toHaveLength(0);

    const resolvedState: BaccaratState = {
      phase: 'resolved',
      shoe: [],
      playerHand: [
        { rank: '9', suit: 'hearts' },
        { rank: 'K', suit: 'spades' },
      ],
      bankerHand: [
        { rank: '4', suit: 'clubs' },
        { rank: '2', suit: 'diamonds' },
        { rank: 'A', suit: 'hearts' },
      ],
      betTarget: 'player',
      betCents: 200,
      outcome: 'player_win',
      payoutCents: 400,
      playerTotal: 9,
      bankerTotal: 7,
    };

    table.syncHand(resolvedState);
    expect(playerCardsGroup.children).toHaveLength(2);
    expect(bankerCardsGroup.children).toHaveLength(3);

    // Cards are mounted face-up (rotation.z === 0) above felt
    for (const cardObj of [
      ...playerCardsGroup.children,
      ...bankerCardsGroup.children,
    ]) {
      expect(cardObj.rotation.z).toBeCloseTo(0, 5);
      expect(cardObj.position.y).toBeGreaterThan(0.9);
    }

    // Betting / reset state clears all card meshes
    const bettingState: BaccaratState = {
      ...resolvedState,
      phase: 'betting',
      playerHand: [],
      bankerHand: [],
      betTarget: null,
      betCents: 0,
      outcome: null,
      payoutCents: 0,
      playerTotal: 0,
      bankerTotal: 0,
    };
    table.syncHand(bettingState);
    expect(playerCardsGroup.children).toHaveLength(0);
    expect(bankerCardsGroup.children).toHaveLength(0);

    table.dispose();
  });
});

describe('DiceTable3D (Review Focus #2: animation-to-result integrity)', () => {
  it('exposes 3 seats (dice_seat_0..2), seat meshes, and 2 3D dice meshes', () => {
    const table = new DiceTable3D();

    expect(table.group).toBeInstanceOf(THREE.Group);
    expect(table.seats).toHaveLength(3);
    expect(table.seats.map((s) => s.id)).toEqual([
      'dice_seat_0',
      'dice_seat_1',
      'dice_seat_2',
    ]);

    const seatIds: DiceSeatId[] = ['dice_seat_0', 'dice_seat_1', 'dice_seat_2'];
    for (const seatId of seatIds) {
      const mesh = table.getSeatMesh(seatId);
      expect(mesh).not.toBeNull();
      expect(mesh?.name).toBe(seatId);
    }

    const [die1, die2] = table.getDiceMeshes();
    expect(die1).toBeInstanceOf(THREE.Mesh);
    expect(die2).toBeInstanceOf(THREE.Mesh);
    expect(table.isRolling()).toBe(false);

    // Pit floor and resting dice must sit cleanly above the table felt plane (zero clipping)
    const felt = table.group.getObjectByName('dice_table_felt') as THREE.Mesh;
    const pitFloor = table.group.getObjectByName('dice_pit_floor') as THREE.Mesh;
    expect(felt).toBeDefined();
    expect(pitFloor).toBeDefined();
    expect(pitFloor.position.y).toBeGreaterThan(felt.position.y);

    const dieHalf = DIE_SIZE / 2;
    expect(die1.position.y - dieHalf).toBeGreaterThanOrEqual(felt.position.y);
    expect(die2.position.y - dieHalf).toBeGreaterThanOrEqual(felt.position.y);

    table.dispose();
  });

  it('positions dice pit cleanly behind UNDER 7 / EXACT 7 / OVER 7 zones with <= 0.07m rim and unobstructed sightlines from all 3 seats', () => {
    const table = new DiceTable3D();
    table.group.updateMatrixWorld(true);

    const felt = table.group.getObjectByName('dice_table_felt') as THREE.Mesh;
    const pitFloor = table.group.getObjectByName('dice_pit_floor') as THREE.Mesh;
    const pitRim = table.group.getObjectByName('dice_pit_rim');

    expect(felt).toBeDefined();
    expect(pitFloor).toBeDefined();
    expect(pitRim).toBeDefined();

    // Layout constants & relative Z ordering: pit behind betting zones
    expect(DICE_PIT_CENTER_Z).toBeLessThan(0);
    expect(DICE_ZONES_CENTER_Z).toBeGreaterThan(0);
    expect(DICE_PIT_CENTER_Z).toBeLessThan(DICE_ZONES_CENTER_Z);
    expect(DICE_PIT_RIM_HEIGHT).toBeLessThanOrEqual(0.07);

    const pitFloorBox = new THREE.Box3().setFromObject(pitFloor);
    const pitRimBox = new THREE.Box3().setFromObject(pitRim!);
    const rimHeight = pitRimBox.max.y - pitRimBox.min.y;
    expect(rimHeight).toBeGreaterThan(0);
    expect(rimHeight).toBeLessThanOrEqual(0.07);

    // Entire pit & rim must lie strictly behind the front-half betting zones
    expect(pitFloor.position.z).toBeCloseTo(DICE_PIT_CENTER_Z, 3);
    expect(pitRimBox.max.z).toBeLessThan(DICE_ZONES_MIN_Z);

    // Resting dice stay inside the pit and cleanly above the table felt
    const [die1, die2] = table.getDiceMeshes();
    const dieHalf = DIE_SIZE / 2;
    for (const die of [die1, die2]) {
      expect(die.position.y - dieHalf).toBeGreaterThanOrEqual(DICE_TABLE_FELT_Y);
      expect(die.position.y - dieHalf).toBeGreaterThanOrEqual(felt.position.y);
      expect(die.position.z).toBeGreaterThanOrEqual(pitFloorBox.min.z);
      expect(die.position.z).toBeLessThanOrEqual(pitFloorBox.max.z);
    }

    // All 3 seated cameras have unobstructed rays to all 3 betting zones & clear the front pit rim to the pit floor
    const zoneXs = [-0.72, 0, 0.72];
    const ray = new THREE.Ray();
    for (const seat of table.seats) {
      for (const aspect of [16 / 9, 4 / 3]) {
        const camera = new THREE.PerspectiveCamera(72, aspect, 0.08, 120);
        camera.position.copy(seat.cameraPos);
        camera.lookAt(seat.lookAt);
        camera.updateMatrixWorld();
        for (const px of [76, 350, 375, 649, 674, 948]) {
          for (const z of [DICE_ZONES_MIN_Z, DICE_ZONES_MAX_Z]) {
            const point = new THREE.Vector3((px / 1024 - 0.5) * 2.34, DICE_TABLE_FELT_Y, z).project(camera);
            expect(Math.abs(point.x)).toBeLessThan(1);
            expect(point.y).toBeLessThan(1);
            expect((1 - point.y) * 360).toBeLessThan(720 - 110);
          }
        }
      }
      for (const zx of zoneXs) {
        const zoneTarget = new THREE.Vector3(
          zx,
          DICE_TABLE_FELT_Y,
          DICE_ZONES_CENTER_Z,
        );
        const dir = zoneTarget.clone().sub(seat.cameraPos).normalize();
        ray.set(seat.cameraPos, dir);
        expect(ray.intersectsBox(pitRimBox)).toBe(false);
      }

      // Sightline to pit center clears the front pit rim
      const pitTarget = new THREE.Vector3(
        0,
        pitFloor.position.y,
        DICE_PIT_CENTER_Z,
      );
      const tFrontRim =
        (seat.cameraPos.z - pitRimBox.max.z) /
        (seat.cameraPos.z - pitTarget.z);
      const yAtFrontRim =
        seat.cameraPos.y + tFrontRim * (pitTarget.y - seat.cameraPos.y);
      expect(yAtFrontRim).toBeGreaterThan(pitRimBox.max.y);
    }

    table.dispose();
  });

  it('animates [3, 6] roll without firing onComplete mid-roll, settles exact +Y faces before onComplete, and fires onComplete once', () => {
    const table = new DiceTable3D();
    let settledDuringCallback = false;
    let rollingDuringCallback = true;

    const onComplete = vi.fn(() => {
      rollingDuringCallback = table.isRolling();
      const [d1, d2] = table.getDiceMeshes();
      const n1 = DIE_FACE_NORMALS[3].clone().applyQuaternion(d1.quaternion);
      const n2 = DIE_FACE_NORMALS[6].clone().applyQuaternion(d2.quaternion);
      settledDuringCallback =
        n1.dot(WORLD_UP) > 0.9999 && n2.dot(WORLD_UP) > 0.9999;
    });

    table.startRoll([3, 6], onComplete);
    expect(table.isRolling()).toBe(true);

    // Mid-roll: must NOT have invoked onComplete yet
    table.update(0.4);
    expect(table.isRolling()).toBe(true);
    expect(onComplete).not.toHaveBeenCalled();

    // Advance past ~1.1s roll duration
    for (let i = 0; i < 20; i++) {
      table.update(0.05);
    }

    expect(table.isRolling()).toBe(false);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(rollingDuringCallback).toBe(false);
    expect(settledDuringCallback).toBe(true);

    // Further updates must not fire onComplete again
    table.update(0.5);
    expect(onComplete).toHaveBeenCalledTimes(1);

    const [die1, die2] = table.getDiceMeshes();
    const normal1 = DIE_FACE_NORMALS[3]
      .clone()
      .applyQuaternion(die1.quaternion);
    const normal2 = DIE_FACE_NORMALS[6]
      .clone()
      .applyQuaternion(die2.quaternion);

    expect(normal1.x).toBeCloseTo(0, 4);
    expect(normal1.y).toBeCloseTo(1, 4);
    expect(normal1.z).toBeCloseTo(0, 4);

    expect(normal2.x).toBeCloseTo(0, 4);
    expect(normal2.y).toBeCloseTo(1, 4);
    expect(normal2.z).toBeCloseTo(0, 4);

    table.dispose();
  });

  it('settles all 6 face values (1..6) so the target face normal aligns strictly with world +Y', () => {
    const table = new DiceTable3D();
    const pairs: Array<[number, number]> = [
      [1, 2],
      [3, 4],
      [5, 6],
      [6, 1],
      [4, 5],
      [2, 3],
    ];

    for (const [v1, v2] of pairs) {
      const cb = vi.fn();
      table.startRoll([v1, v2], cb);
      for (let i = 0; i < 30; i++) {
        table.update(0.05);
      }
      expect(table.isRolling()).toBe(false);
      expect(cb).toHaveBeenCalledTimes(1);

      const [die1, die2] = table.getDiceMeshes();
      const up1 = DIE_FACE_NORMALS[v1]
        .clone()
        .applyQuaternion(die1.quaternion);
      const up2 = DIE_FACE_NORMALS[v2]
        .clone()
        .applyQuaternion(die2.quaternion);

      expect(up1.dot(WORLD_UP)).toBeGreaterThan(0.9999);
      expect(up2.dot(WORLD_UP)).toBeGreaterThan(0.9999);
    }

    // reset() stops an active roll cleanly without invoking onComplete
    const cancelledCb = vi.fn();
    table.startRoll([2, 5], cancelledCb);
    expect(table.isRolling()).toBe(true);
    table.reset();
    expect(table.isRolling()).toBe(false);
    table.update(2.0);
    expect(cancelledCb).not.toHaveBeenCalled();

    table.dispose();
  });
});

describe('InteractableManager (Baccarat, High-Low Dice, stall_door_2, new cabinets)', () => {
  it('resolves prompts for baccarat_seat_0, dice_seat_0, stall_door_2, asteroids, and rhythm_beat', () => {
    const camera = createCameraLookingAtOrigin();
    const preShiftState: GameState = withCash(createInitialState(), 1000);
    const shiftState: GameState = dispatch(preShiftState, {
      type: 'START_SHIFT',
      playerId: LOCAL_PLAYER_ID,
    });

    // baccarat_seat_0
    const baccaratMgr = new InteractableManager();
    baccaratMgr.register('baccarat_seat_0', createTargetMeshAtOrigin());
    const bacPre = baccaratMgr.update(camera, preShiftState, LOCAL_PLAYER_ID);
    expect(bacPre?.actionable).toBe(false);
    expect(bacPre?.prompt).toBe('Locked until Shift starts');

    const bacShift = baccaratMgr.update(camera, shiftState, LOCAL_PLAYER_ID);
    expect(bacShift?.id).toBe('baccarat_seat_0');
    expect(bacShift?.actionable).toBe(true);
    expect(bacShift?.prompt).toContain('[E] Sit at Baccarat');

    // dice_seat_0
    const diceMgr = new InteractableManager();
    diceMgr.register('dice_seat_0', createTargetMeshAtOrigin());
    const dicePre = diceMgr.update(camera, preShiftState, LOCAL_PLAYER_ID);
    expect(dicePre?.actionable).toBe(false);
    expect(dicePre?.prompt).toBe('Locked until Shift starts');

    const diceShift = diceMgr.update(camera, shiftState, LOCAL_PLAYER_ID);
    expect(diceShift?.id).toBe('dice_seat_0');
    expect(diceShift?.actionable).toBe(true);
    expect(diceShift?.prompt).toContain('[E] Sit at High-Low Dice');

    // stall_door_2
    const doorMgr = new InteractableManager();
    doorMgr.register('stall_door_2', createTargetMeshAtOrigin());
    const closedDoorHit = doorMgr.update(camera, shiftState, LOCAL_PLAYER_ID, {
      doorOpenStates: { stall_door_2: false },
    });
    expect(closedDoorHit?.id).toBe('stall_door_2');
    expect(closedDoorHit?.actionable).toBe(true);
    expect(closedDoorHit?.prompt).toContain('[E] Open Stall');

    const openDoorHit = doorMgr.update(camera, shiftState, LOCAL_PLAYER_ID, {
      doorOpenStates: { stall_door_2: true },
    });
    expect(openDoorHit?.id).toBe('stall_door_2');
    expect(openDoorHit?.actionable).toBe(true);
    expect(openDoorHit?.prompt).toContain('[E] Close Stall');

    // asteroids
    const asteroidsMgr = new InteractableManager();
    asteroidsMgr.register('asteroids', createTargetMeshAtOrigin());
    const asteroidsHit = asteroidsMgr.update(
      camera,
      shiftState,
      LOCAL_PLAYER_ID,
    );
    expect(asteroidsHit?.id).toBe('asteroids');
    expect(asteroidsHit?.actionable).toBe(true);
    expect(asteroidsHit?.prompt).toContain('[E] Play Asteroids');

    // rhythm_beat
    const rhythmMgr = new InteractableManager();
    rhythmMgr.register('rhythm_beat', createTargetMeshAtOrigin());
    const rhythmHit = rhythmMgr.update(camera, shiftState, LOCAL_PLAYER_ID);
    expect(rhythmHit?.id).toBe('rhythm_beat');
    expect(rhythmHit?.actionable).toBe(true);
    expect(rhythmHit?.prompt).toContain('[E] Play Rhythm Beat');
  });

  it('isolates per-slot duplicate cabinet occupancy (cabinet_0 vs cabinet_1) and cleans up slot mapping on unregister', () => {
    // Seeded: a random repair job would break a cabinet under test.
    const preShiftState: GameState = withCash(createInitialState(() => 0.5), 1000);
    const shiftState: GameState = dispatch(preShiftState, {
      type: 'START_SHIFT',
      playerId: LOCAL_PLAYER_ID,
    });

    expect(isMachineSlotId('cabinet_0')).toBe(true);
    expect(isMachineSlotId('cabinet_39')).toBe(true);
    expect(isMachineSlotId('snake')).toBe(false);
    expect(isMachineSlotId('cabinet_abc')).toBe(false);

    const mgr = new InteractableManager();
    const meshA = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
    );
    meshA.position.set(-2, 0, 0);
    meshA.updateMatrixWorld(true);

    const meshB = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
    );
    meshB.position.set(2, 0, 0);
    meshB.updateMatrixWorld(true);

    mgr.registerMachineSlot('cabinet_0', 'snake', meshA);
    mgr.registerMachineSlot('cabinet_1', 'snake', meshB);

    expect(mgr.getSlotMachineId('cabinet_0')).toBe('snake');
    expect(mgr.getSlotMachineId('cabinet_1')).toBe('snake');

    const occupied = new Set(['cabinet_0']);

    const cameraAtA = new THREE.PerspectiveCamera(70, 1, 0.05, 50);
    cameraAtA.position.set(-2, 0, 1.5);
    cameraAtA.lookAt(-2, 0, 0);
    cameraAtA.updateMatrixWorld(true);

    const hitA = mgr.update(cameraAtA, shiftState, LOCAL_PLAYER_ID, {
      occupiedMachines: occupied,
    });
    expect(hitA?.id).toBe('cabinet_0');
    expect(hitA?.actionable).toBe(false);
    expect(hitA?.prompt).toContain('Machine in Use');

    const cameraAtB = new THREE.PerspectiveCamera(70, 1, 0.05, 50);
    cameraAtB.position.set(2, 0, 1.5);
    cameraAtB.lookAt(2, 0, 0);
    cameraAtB.updateMatrixWorld(true);

    const hitB = mgr.update(cameraAtB, shiftState, LOCAL_PLAYER_ID, {
      occupiedMachines: occupied,
    });
    expect(hitB?.id).toBe('cabinet_1');
    expect(hitB?.actionable).toBe(true);
    expect(hitB?.prompt).toContain('[E] Play Snake');
    expect(hitB?.prompt).toContain('$1.00');

    mgr.unregister('cabinet_0');
    expect(mgr.getSlotMachineId('cabinet_0')).toBeNull();
    expect(mgr.getSlotMachineId('cabinet_1')).toBe('snake');
    expect(
      mgr.update(cameraAtA, shiftState, LOCAL_PLAYER_ID, {
        occupiedMachines: occupied,
      }),
    ).toBeNull();
  });

  it('resolves open/close stall prompts for stall_door_3 and stall_door_4', () => {
    const camera = createCameraLookingAtOrigin();
    const shiftState: GameState = dispatch(createInitialState(), {
      type: 'START_SHIFT',
      playerId: LOCAL_PLAYER_ID,
    });

    for (const doorId of ['stall_door_3', 'stall_door_4'] as const) {
      expect(isDoorInteractableId(doorId)).toBe(true);

      const doorMgr = new InteractableManager();
      doorMgr.register(doorId, createTargetMeshAtOrigin());

      const closedHit = doorMgr.update(camera, shiftState, LOCAL_PLAYER_ID, {
        doorOpenStates: { [doorId]: false },
      });
      expect(closedHit?.id).toBe(doorId);
      expect(closedHit?.actionable).toBe(true);
      expect(closedHit?.prompt).toContain('[E] Open Stall');

      const openHit = doorMgr.update(camera, shiftState, LOCAL_PLAYER_ID, {
        doorOpenStates: { [doorId]: true },
      });
      expect(openHit?.id).toBe(doorId);
      expect(openHit?.actionable).toBe(true);
      expect(openHit?.prompt).toContain('[E] Close Stall');
    }
  });
});

function makeDiceShiftState(cashCents = 1000): GameState {
  const base = dispatch(createInitialState(() => 0.5), {
    type: 'START_SHIFT',
    playerId: LOCAL_PLAYER_ID,
  });
  return {
    ...base,
    players: {
      ...base.players,
      [LOCAL_PLAYER_ID]: { ...base.players[LOCAL_PLAYER_ID], cashCents },
    },
  };
}

describe('DiceTable3D walk-up felt betting (Review Focus #7)', () => {
  it('registers all 5 dice ids at the painted felt / pit / plaque local positions', () => {
    const table = new DiceTable3D([5, 0, -3], Math.PI / 2);
    const interactables = new InteractableManager();
    const registerSpy = vi.spyOn(interactables, 'register');
    table.registerDirectInteractables(interactables);

    const registered = new Map<string, THREE.Object3D>();
    for (const [id, obj] of registerSpy.mock.calls) {
      registered.set(id, obj);
    }
    const expected: Record<string, [number, number, number]> = {
      dice_bet_under_7: [-0.683, DICE_TABLE_FELT_Y + 0.009, DICE_ZONES_CENTER_Z],
      dice_bet_exact_7: [0, DICE_TABLE_FELT_Y + 0.009, DICE_ZONES_CENTER_Z],
      dice_bet_over_7: [0.683, DICE_TABLE_FELT_Y + 0.009, DICE_ZONES_CENTER_Z],
      dice_roll: [0, 0.935 + 0.08, DICE_PIT_CENTER_Z],
      dice_clear_bets: [1.08, DICE_TABLE_FELT_Y + 0.03, DICE_ZONES_CENTER_Z],
    };
    expect([...registered.keys()].sort()).toEqual(Object.keys(expected).sort());
    for (const [id, [x, y, z]] of Object.entries(expected)) {
      const obj = registered.get(id)!;
      expect(Math.abs(obj.position.x - x)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(obj.position.y - y)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(obj.position.z - z)).toBeLessThanOrEqual(0.01);
      // Hit meshes live in table-local space (parented under the table group).
      let root: THREE.Object3D = obj;
      while (root.parent) root = root.parent;
      expect(root).toBe(table.group);
    }
    const under = registered.get('dice_bet_under_7') as THREE.Mesh;
    const params = (under.geometry as THREE.BoxGeometry).parameters;
    expect(params.width).toBeCloseTo(0.6, 5);
    expect(params.height).toBeCloseTo(0.018, 5);
    expect(params.depth).toBeCloseTo(0.3, 5);

    expect(isDiceBetId('dice_bet_over_7')).toBe(true);
    expect(isDiceBetId('dice_roll')).toBe(false);
    expect(parseDiceBetId('dice_bet_under_7')).toEqual({ target: 'under_7', label: 'UNDER 7 (1:1)' });
    expect(parseDiceBetId('dice_bet_exact_7')).toEqual({ target: 'exact_7', label: 'EXACT 7 (4:1)' });
    expect(parseDiceBetId('dice_bet_over_7')).toEqual({ target: 'over_7', label: 'OVER 7 (1:1)' });

    table.dispose();
  });

  it('a standing player in front of the table can aim at every felt spot, the dice and the plaque past the seats', () => {
    // Mirrors scene.ts: table at (23, 0, 9) rotated PI, registered as an occluder, seats registered.
    const table = new DiceTable3D([23, 0, 9], Math.PI);
    const mgr = new InteractableManager();
    mgr.registerOccluder(table.group);
    for (const seatId of ['dice_seat_0', 'dice_seat_1', 'dice_seat_2'] as DiceSeatId[]) {
      mgr.register(seatId, table.getSeatMesh(seatId)!);
    }
    table.registerDirectInteractables(mgr);
    table.group.updateMatrixWorld(true);
    const state = makeDiceShiftState(1000);

    const targets: Array<[InteractableId, number, number, number]> = [
      ['dice_bet_under_7', -0.683, DICE_TABLE_FELT_Y + 0.018, DICE_ZONES_CENTER_Z],
      ['dice_bet_exact_7', 0, DICE_TABLE_FELT_Y + 0.018, DICE_ZONES_CENTER_Z],
      ['dice_bet_over_7', 0.683, DICE_TABLE_FELT_Y + 0.018, DICE_ZONES_CENTER_Z],
      ['dice_roll', 0, 0.935 + 0.1, DICE_PIT_CENTER_Z],
      ['dice_clear_bets', 1.08, DICE_TABLE_FELT_Y + 0.06, DICE_ZONES_CENTER_Z],
    ];
    for (const [id, lx, ly, lz] of targets) {
      // Stand 1.7 m in front of the table edge (behind the stools), eye height 1.65 m.
      const eye = table.group.localToWorld(new THREE.Vector3(lx * 0.5, 1.65, 1.7));
      const aim = table.group.localToWorld(new THREE.Vector3(lx, ly, lz));
      const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 50);
      camera.position.copy(eye);
      camera.lookAt(aim);
      camera.updateMatrixWorld(true);
      expect(mgr.update(camera, state, LOCAL_PLAYER_ID)?.id).toBe(id);
    }

    table.dispose();
  });

  it('syncBets builds chip stacks only for targets with bets and clears them when bets empty', () => {
    const table = new DiceTable3D();
    let state = makeDiceShiftState(1000);
    state = dispatch(state, { type: 'DICE_PLACE_BET', playerId: LOCAL_PLAYER_ID, target: 'under_7', amountCents: 50 });
    state = dispatch(state, { type: 'DICE_PLACE_BET', playerId: LOCAL_PLAYER_ID, target: 'exact_7', amountCents: 50 });
    state = dispatch(state, { type: 'DICE_PLACE_BET', playerId: LOCAL_PLAYER_ID, target: 'exact_7', amountCents: 50 });

    table.syncBets(state, LOCAL_PLAYER_ID);
    const chips = table.group.getObjectByName('dice_felt_chips')!;
    // UNDER: 1x 50c chip; EXACT: $1.00 = 1x $1 chip. No OVER chips.
    expect(chips.children).toHaveLength(2);
    const xs = chips.children.map((c) => c.position.x).sort((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(-0.683, 2);
    expect(xs[1]).toBeCloseTo(0, 2);
    for (const chip of chips.children) {
      expect(chip.position.z).toBeCloseTo(DICE_ZONES_CENTER_Z, 5);
      expect(chip.position.y).toBeGreaterThan(DICE_TABLE_FELT_Y);
    }

    state = dispatch(state, { type: 'DICE_CLEAR_BETS', playerId: LOCAL_PLAYER_ID });
    table.syncBets(state, LOCAL_PLAYER_ID);
    expect(chips.children).toHaveLength(0);

    table.dispose();
  });

  it('highlight visibility follows the hovered bet id and hides while rolling', () => {
    const table = new DiceTable3D();
    table.registerDirectInteractables(new InteractableManager());
    const highlight = table.group.getObjectByName('dice_bet_highlight')!;
    expect(highlight.visible).toBe(false);

    table.setHighlightedBetId('dice_bet_over_7');
    expect(highlight.visible).toBe(true);
    expect(highlight.position.x).toBeCloseTo(0.683, 2);
    expect(highlight.position.z).toBeCloseTo(DICE_ZONES_CENTER_Z, 5);

    table.setHighlightedBetId('dice_roll');
    expect(highlight.visible).toBe(false);
    table.setHighlightedBetId('dice_bet_under_7');
    expect(highlight.visible).toBe(true);
    table.setHighlightedBetId(null);
    expect(highlight.visible).toBe(false);

    table.startRoll([3, 4]);
    table.setHighlightedBetId('dice_bet_under_7');
    expect(highlight.visible).toBe(false);

    table.dispose();
  });

  it('dispose() frees the hit-zone geometries', () => {
    const table = new DiceTable3D();
    const interactables = new InteractableManager();
    const registerSpy = vi.spyOn(interactables, 'register');
    table.registerDirectInteractables(interactables);
    const spies = registerSpy.mock.calls.map(([, obj]) =>
      vi.spyOn((obj as THREE.Mesh).geometry, 'dispose'),
    );
    expect(spies).toHaveLength(5);
    table.dispose();
    for (const spy of spies) {
      expect(spy).toHaveBeenCalled();
    }
  });

  it('resolves roll / clear / bet-spot prompts for no bets, bets, rolling, and too little cash', () => {
    const camera = createCameraLookingAtOrigin();
    const promptFor = (
      id: InteractableId,
      state: GameState,
      diceRolling = false,
    ) => {
      const mgr = new InteractableManager();
      mgr.register(id, createTargetMeshAtOrigin());
      return mgr.update(camera, state, LOCAL_PLAYER_ID, { diceRolling });
    };

    const empty = makeDiceShiftState(1000);
    let withBets = dispatch(empty, { type: 'DICE_PLACE_BET', playerId: LOCAL_PLAYER_ID, target: 'under_7', amountCents: 50 });
    withBets = dispatch(withBets, { type: 'DICE_PLACE_BET', playerId: LOCAL_PLAYER_ID, target: 'under_7', amountCents: 50 });
    withBets = dispatch(withBets, { type: 'DICE_PLACE_BET', playerId: LOCAL_PLAYER_ID, target: 'over_7', amountCents: 50 });

    expect(promptFor('dice_roll', empty)).toMatchObject({
      prompt: 'Dice — Place $0.50 bets on the felt first',
      actionable: false,
    });
    expect(promptFor('dice_roll', withBets)).toMatchObject({
      prompt: '[E] Roll Dice (Total Bet: $1.50)',
      actionable: true,
    });
    expect(promptFor('dice_roll', withBets, true)).toMatchObject({
      prompt: 'Dice — Rolling...',
      actionable: false,
    });

    expect(promptFor('dice_clear_bets', empty)).toMatchObject({
      prompt: 'Clear Dice Bets — No bets placed',
      actionable: false,
    });
    expect(promptFor('dice_clear_bets', withBets)).toMatchObject({
      prompt: '[E] Clear Dice Bets ($1.50)',
      actionable: true,
    });
    expect(promptFor('dice_clear_bets', withBets, true)).toMatchObject({
      prompt: 'Clear Dice Bets — Dice Rolling...',
      actionable: false,
    });

    expect(promptFor('dice_bet_exact_7', empty)).toMatchObject({
      prompt: '[E] Bet $0.50 on EXACT 7 (4:1)',
      actionable: true,
    });
    expect(promptFor('dice_bet_under_7', withBets)).toMatchObject({
      prompt: '[E] Bet $0.50 on UNDER 7 (1:1) (Current: $1.00)',
      actionable: true,
    });
    expect(promptFor('dice_bet_under_7', withBets, true)).toMatchObject({
      prompt: 'Betting Closed — Dice Rolling...',
      actionable: false,
    });
    expect(promptFor('dice_bet_under_7', makeDiceShiftState(25))).toMatchObject({
      prompt: 'Bet $0.50 on UNDER 7 (1:1) (Not enough cash)',
      actionable: false,
    });
  });
});
