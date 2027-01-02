import { FLOOR_Y, STAIRS, floorOf, placeOfFeet, stairAt } from '../../src/world/floors';
import { PhysicsWorld } from '../../src/world/physics';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_MACHINE_IDS,
  LOCAL_PLAYER_ID,
  EXTRA_CABINET_SLOTS,
  TOTAL_ARCADE_CABINET_SLOTS,
} from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import { withCash } from '../sim/testHelpers';
import { restorePowerJob } from '../../src/sim/jobs';
import type { GameState, MachineId, ShiftJob, ShiftJobsState } from '../../src/sim/types';
import {
  AssetRegistry,
  MACHINE_ASSET_ID,
  bindLiveScreenTexture,
  clearCabinetScreenUpdaters,
  clearLiveScreenTextures,
  disposeOutOfOrderTexture,
  removeCabinetScreenUpdater,
  setCabinetScreenOutOfOrder,
  updateCabinetScreens,
  updateLiveScreenTextures,
  type AssetId,
} from '../../src/world/assets';
import {
  InteractableManager,
  type BlackjackSeatId,
  type DoorInteractableId,
  type MachineSlotInteractableId,
  isGlassId,
  isSpillId,
  parseGlassId,
  type RouletteSeatId,
  type SlotInteractableId,
} from '../../src/world/interactables';
import { NpcManager } from '../../src/world/npcs';
import type { CasinoSeatSpot } from '../../src/world/casinoSeats';
import { DEFAULT_KEY_BINDINGS } from '../../src/ui/keybinds';
import { QuotaBoard } from '../../src/world/quotaBoard';
import {
  ARCADE_TV_MOUNTS,
  ArcadeWorld,
  CLAW_MACHINE_PLACEMENTS,
  MANAGER_BOOTH_BOUNDS,
  PRIZE_COUNTER_PLACEMENT,
  createArcadeNavigationGraph,
  createCustomerNavigationGraph,
  createGuardNavigationGraph,
  isGuardOpenableDoor,
  createWorkerNavigationGraph,
  RESTROOM_ANNEX_BOUNDS,
  SPAWN_POS,
  SOUTH_RESTROOM_ANNEX_BOUNDS,
  ROOM_DEPTH,
  ROOM_HEIGHT,
  ROOM_WIDTH,
  TOKEN_TAP_BAR_LAYOUT,
  type CabinetAnchor,
  type MachineSlotTransform,
} from '../../src/world/scene';
import { CabinetRecordPlates } from '../../src/world/cabinetRecordPlates';
import { CabinetStatusOverlays } from '../../src/world/cabinetStatus';
import { JobProps } from '../../src/world/jobProps';
import { GLASSES_SETS, SPILL_SPOTS } from '../../src/world/jobSpots';
import { BAR_AREA } from '../../src/world/areas';
import { tvMountScreens } from '../../src/world/arcadeTvs';
import { BaccaratTable3D } from '../../src/world/baccaratTable3d';
import { DiceTable3D } from '../../src/world/diceTable3d';
import { CROWD_BODY_RADIUS_M, GAP_DOOR_SKIP_M, type CrowdBody } from '../../src/world/crowd';
import { DOOR_SPECS, doorChokepoints } from '../../src/world/doorRegistry';
import { SECURITY_DESK_SEAT } from '../../src/world/securityRoom';
import { buildArcade as buildSharedArcade, buildWorld } from './buildArcade';
import { createMock2dDocument } from './mock2d';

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

function createMockCanvas(): HTMLCanvasElement {
  return {
    width: 256,
    height: 192,
  } as unknown as HTMLCanvasElement;
}

describe('Live cabinet screen texture binding (GPU safety)', () => {
  afterEach(() => {
    clearLiveScreenTextures();
  });

  it('swaps to a live CanvasTexture, updates it, disposes it on null, and restores attractTexture', () => {
    const cabinet = new THREE.Group();
    const attractTexture = new THREE.Texture();
    const attractDisposeSpy = vi.spyOn(attractTexture, 'dispose');

    const mat = new THREE.MeshBasicMaterial({ map: attractTexture });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.5), mat);
    screen.userData.isLiveScreen = true;
    screen.userData.attractTexture = attractTexture;
    cabinet.add(screen);

    const liveCanvas = createMockCanvas();
    bindLiveScreenTexture(cabinet, liveCanvas);

    const liveTex = mat.map as THREE.CanvasTexture;
    expect(liveTex).toBeInstanceOf(THREE.CanvasTexture);
    expect(liveTex).not.toBe(attractTexture);
    expect(liveTex.image).toBe(liveCanvas);

    const versionBefore = liveTex.version;
    updateLiveScreenTextures();
    expect(liveTex.version).toBeGreaterThan(versionBefore);

    const liveDisposeSpy = vi.spyOn(liveTex, 'dispose');

    // Unbind with null -> disposes live texture and restores attract texture
    bindLiveScreenTexture(cabinet, null);
    expect(liveDisposeSpy).toHaveBeenCalledTimes(1);
    expect(attractDisposeSpy).not.toHaveBeenCalled();
    expect(mat.map).toBe(attractTexture);
  });

  it('disposes prior live CanvasTexture when re-bound or cleared', () => {
    const cabinet = new THREE.Group();
    const attractTexture = new THREE.Texture();
    const mat = new THREE.MeshBasicMaterial({ map: attractTexture });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.5), mat);
    screen.userData.isLiveScreen = true;
    screen.userData.attractTexture = attractTexture;
    cabinet.add(screen);

    bindLiveScreenTexture(cabinet, createMockCanvas());
    const firstLive = mat.map as THREE.CanvasTexture;
    const firstDispose = vi.spyOn(firstLive, 'dispose');

    bindLiveScreenTexture(cabinet, createMockCanvas());
    const secondLive = mat.map as THREE.CanvasTexture;
    const secondDispose = vi.spyOn(secondLive, 'dispose');

    expect(firstDispose).toHaveBeenCalledTimes(1);
    expect(secondLive).not.toBe(firstLive);

    clearLiveScreenTextures();
    expect(secondDispose).toHaveBeenCalledTimes(1);
    expect(mat.map).toBe(attractTexture);
  });

  it('unbinding a live screen restores the OUT OF ORDER card on a broken cabinet', () => {
    const mockDoc = createMock2dDocument();
    try {
      const cabinet = new THREE.Group();
      const attractTexture = new THREE.Texture();
      const mat = new THREE.MeshBasicMaterial({ map: attractTexture });
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.5), mat);
      screen.userData.isLiveScreen = true;
      screen.userData.attractTexture = attractTexture;
      cabinet.add(screen);

      setCabinetScreenOutOfOrder(cabinet, true);
      const card = mat.map;
      expect(card).not.toBe(attractTexture);

      bindLiveScreenTexture(cabinet, createMockCanvas());
      bindLiveScreenTexture(cabinet, null);
      expect(mat.map).toBe(card);

      bindLiveScreenTexture(cabinet, createMockCanvas());
      clearLiveScreenTextures();
      expect(mat.map).toBe(card);

      setCabinetScreenOutOfOrder(cabinet, false);
      expect(mat.map).toBe(attractTexture);
    } finally {
      disposeOutOfOrderTexture();
      mockDoc.restore();
    }
  });
});

describe('InteractableManager (V2A expanded interactables)', () => {
  it('supports all 7 arcade machines, Free Samples, Loyalty Card, and insufficient cash', () => {
    const camera = createCameraLookingAtOrigin();
    let state: GameState = withCash(createInitialState(), 1000);
    state = dispatch(state, { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });

    for (const machineId of ALL_MACHINE_IDS) {
      const mgr = new InteractableManager();
      mgr.register(machineId, createTargetMeshAtOrigin());
      const hit = mgr.update(camera, state, LOCAL_PLAYER_ID);
      expect(hit).not.toBeNull();
      expect(hit?.id).toBe(machineId);
      expect(hit?.actionable).toBe(true);
      expect(hit?.prompt).toContain('$1.00');
    }

    // Free Samples prompt on first play of a machine
    const freeSamplesState: GameState = {
      ...state,
      activeEvents: ['free_samples'],
    };
    const mgrFree = new InteractableManager();
    mgrFree.register('space_shooter', createTargetMeshAtOrigin());
    const freeHit = mgrFree.update(camera, freeSamplesState, LOCAL_PLAYER_ID);
    expect(freeHit?.prompt).toContain('FREE (Free Samples)');
    expect(freeHit?.actionable).toBe(true);

    // Loyalty Card prompt
    const loyaltyState: GameState = {
      ...state,
      upgrades: { ...state.upgrades, loyalty_card: 1 },
      teamArcadePlaysThisRun: 4, // 5th play is free
    };
    const loyaltyHit = mgrFree.update(camera, loyaltyState, LOCAL_PLAYER_ID);
    expect(loyaltyHit?.prompt).toContain('FREE (Loyalty Card)');
    expect(loyaltyHit?.actionable).toBe(true);

    // The deed's three free games, then the price again
    const deedState: GameState = { ...state, deed: { ...state.deed, payments: 1 }, teamArcadePlaysThisShift: 2 };
    const deedHit = mgrFree.update(camera, deedState, LOCAL_PLAYER_ID);
    expect(deedHit?.prompt).toContain('FREE (Deed Perk)');
    expect(deedHit?.actionable).toBe(true);
    const paidHit = mgrFree.update(camera, { ...deedState, teamArcadePlaysThisShift: 3 }, LOCAL_PLAYER_ID);
    expect(paidHit?.prompt).toContain('$1.00');

    // Not enough cash
    const brokeState: GameState = {
      ...state,
      players: {
        ...state.players,
        [LOCAL_PLAYER_ID]: {
          ...state.players[LOCAL_PLAYER_ID],
          cashCents: 0,
        },
      },
    };
    const brokeHit = mgrFree.update(camera, brokeState, LOCAL_PLAYER_ID);
    expect(brokeHit?.actionable).toBe(false);
    expect(brokeHit?.prompt).toContain('Not enough cash');
  });

  it('supports 3 Blackjack seats, 3 Roulette seats, 3 Slot machines, and Loan Shark Frank', () => {
    const camera = createCameraLookingAtOrigin();
    const preShiftState = createInitialState();
    const shiftState = dispatch(preShiftState, {
      type: 'START_SHIFT',
      playerId: LOCAL_PLAYER_ID,
    });

    const bjSeats: BlackjackSeatId[] = [
      'blackjack_seat_0',
      'blackjack_seat_1',
      'blackjack_seat_2',
    ];
    bjSeats.forEach((seatId, idx) => {
      const mgr = new InteractableManager();
      mgr.register(seatId, createTargetMeshAtOrigin());
      const preHit = mgr.update(camera, preShiftState, LOCAL_PLAYER_ID);
      expect(preHit?.actionable).toBe(false);
      expect(preHit?.prompt).toBe('Locked until Shift starts');

      const hit = mgr.update(camera, shiftState, LOCAL_PLAYER_ID);
      expect(hit?.id).toBe(seatId);
      expect(hit?.actionable).toBe(true);
      expect(hit?.prompt).toBe(`[E] Sit at Blackjack — Seat ${idx + 1}`);
    });

    const rouletteSeats: RouletteSeatId[] = [
      'roulette_seat_0',
      'roulette_seat_1',
      'roulette_seat_2',
    ];
    rouletteSeats.forEach((seatId, idx) => {
      const mgr = new InteractableManager();
      mgr.register(seatId, createTargetMeshAtOrigin());
      const hit = mgr.update(camera, shiftState, LOCAL_PLAYER_ID);
      expect(hit?.id).toBe(seatId);
      expect(hit?.actionable).toBe(true);
      expect(hit?.prompt).toBe(`[E] Sit at Roulette — Seat ${idx + 1}`);
    });

    const slots: SlotInteractableId[] = ['slots_0', 'slots_1', 'slots_2'];
    for (const slotId of slots) {
      const mgr = new InteractableManager();
      mgr.register(slotId, createTargetMeshAtOrigin());
      const hit = mgr.update(camera, shiftState, LOCAL_PLAYER_ID);
      expect(hit?.id).toBe(slotId);
      expect(hit?.actionable).toBe(true);
      expect(hit?.prompt).toBe('[E] Play Slots (Lucky Lounge)');
    }

    // Loan Shark Frank: non-actionable in pre_shift without debt, actionable in shift or when debt > 0
    const frankMgr = new InteractableManager();
    frankMgr.register('loan_shark', createTargetMeshAtOrigin());

    const frankPreNoDebt = frankMgr.update(camera, preShiftState, LOCAL_PLAYER_ID);
    expect(frankPreNoDebt?.id).toBe('loan_shark');
    expect(frankPreNoDebt?.actionable).toBe(false);
    expect(frankPreNoDebt?.prompt).toBe(
      'Frank: "Come see me during your shift if you need cash."',
    );

    const frankShiftNoDebt = frankMgr.update(camera, shiftState, LOCAL_PLAYER_ID);
    expect(frankShiftNoDebt?.id).toBe('loan_shark');
    expect(frankShiftNoDebt?.actionable).toBe(true);
    expect(frankShiftNoDebt?.prompt).toBe('[E] Talk to Frank (VIP Cash Loans)');

    const debtShiftState: GameState = {
      ...shiftState,
      players: {
        ...shiftState.players,
        [LOCAL_PLAYER_ID]: {
          ...shiftState.players[LOCAL_PLAYER_ID],
          loan: {
            ...shiftState.players[LOCAL_PLAYER_ID].loan,
            debtCents: 625,
          },
        },
      },
    };
    const debtPreShiftState: GameState = {
      ...preShiftState,
      players: {
        ...preShiftState.players,
        [LOCAL_PLAYER_ID]: {
          ...preShiftState.players[LOCAL_PLAYER_ID],
          loan: {
            ...preShiftState.players[LOCAL_PLAYER_ID].loan,
            debtCents: 625,
          },
        },
      },
    };
    for (const st of [debtPreShiftState, debtShiftState]) {
      const hit = frankMgr.update(camera, st, LOCAL_PLAYER_ID);
      expect(hit?.id).toBe('loan_shark');
      expect(hit?.actionable).toBe(true);
      expect(hit?.prompt).toBe('[E] Talk to Frank — Debt: $6.25');
    }

    // Bartender ("The Token Tap"): locked during pre_shift, actionable during shift
    const bartenderMgr = new InteractableManager();
    bartenderMgr.register('bartender', createTargetMeshAtOrigin());

    const barPreHit = bartenderMgr.update(camera, preShiftState, LOCAL_PLAYER_ID);
    expect(barPreHit?.id).toBe('bartender');
    expect(barPreHit?.actionable).toBe(false);
    expect(barPreHit?.prompt).toBe('The Token Tap — Opens when Shift starts');

    const barShiftHit = bartenderMgr.update(camera, shiftState, LOCAL_PLAYER_ID);
    expect(barShiftHit?.id).toBe('bartender');
    expect(barShiftHit?.actionable).toBe(true);
    expect(barShiftHit?.prompt).toBe('[E] Order Drinks — The Token Tap');
  });

  it('maps every MachineId in MACHINE_ASSET_ID and instantiates all V2C-1 bar & decorative props via AssetRegistry', async () => {
    for (const machineId of ALL_MACHINE_IDS) {
      expect(MACHINE_ASSET_ID[machineId]).toMatch(/(_cabinet$|^cabinet_)/);
    }

    const origDocument = globalThis.document;
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 256,
        height: 384,
        getContext: () => ({
          fillStyle: '',
          font: '',
          textAlign: '',
          fillRect: vi.fn(),
          fillText: vi.fn(),
        }),
      }),
    });

    try {
      const registry = new AssetRegistry();
      const newPropIds: AssetId[] = [
        'bar_counter',
        'bartender_npc',
        'bar_stool',
        'vending_machine',
        'arcade_bench',
        'potted_plant',
        'trash_bin',
        'neon_pillar',
      ];
      for (const id of newPropIds) {
        const obj = await registry.instantiate(id);
        expect(obj).toBeInstanceOf(THREE.Object3D);
        expect(obj.children.length).toBeGreaterThan(0);
      }
    } finally {
      vi.stubGlobal('document', origDocument);
    }
  });

  it('blocks interactions through walls/occluders, shows Out of Order ahead of machines behind them, and reports Machine in Use & Doors', () => {
    const camera = createCameraLookingAtOrigin(); // at (0, 0, 1.5) looking toward -Z
    const shiftState = dispatch(withCash(createInitialState(), 1000), {
      type: 'START_SHIFT',
      playerId: LOCAL_PLAYER_ID,
    });

    // 1. Wall occluder in front of a playable machine blocks interaction completely
    const wallMgr = new InteractableManager();
    const machineBehindWall = createTargetMeshAtOrigin();
    machineBehindWall.position.set(0, 0, -0.5);
    machineBehindWall.updateMatrixWorld(true);
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(2, 2, 0.2),
      new THREE.MeshBasicMaterial(),
    );
    wall.position.set(0, 0, 0.5);
    wall.updateMatrixWorld(true);
    wallMgr.register('laser_dodge', machineBehindWall);
    wallMgr.registerOccluder(wall);
    expect(wallMgr.update(camera, shiftState, LOCAL_PLAYER_ID)).toBeNull();

    // 2. Out-of-order machine in front of Laser Dodge shows "[E] Out of Order" instead of Laser Dodge
    const oooMgr = new InteractableManager();
    const oooMesh = createTargetMeshAtOrigin();
    oooMesh.position.set(0, 0, 0.5);
    oooMesh.updateMatrixWorld(true);
    oooMgr.register('laser_dodge', machineBehindWall);
    oooMgr.register('out_of_order_0', oooMesh);
    const oooHit = oooMgr.update(camera, shiftState, LOCAL_PLAYER_ID);
    expect(oooHit?.id).toBe('out_of_order_0');
    expect(oooHit?.prompt).toBe('[E] Out of Order');

    // 3. Machine occupied by an NPC shows "Machine in Use" and is non-actionable
    const occMgr = new InteractableManager();
    occMgr.register('snake', createTargetMeshAtOrigin());
    const occHit = occMgr.update(camera, shiftState, LOCAL_PLAYER_ID, {
      occupiedMachines: new Set(['snake']),
    });
    expect(occHit?.id).toBe('snake');
    expect(occHit?.prompt).toBe('Snake — Machine in Use');
    expect(occHit?.actionable).toBe(false);

    // 4. Interactive restroom & stall doors toggle Open/Close prompts
    const doorMgr = new InteractableManager();
    doorMgr.register('restroom_door', createTargetMeshAtOrigin());
    expect(
      doorMgr.update(camera, shiftState, LOCAL_PLAYER_ID, {
        doorOpenStates: { restroom_door: false },
      })?.prompt,
    ).toBe('[E] Open Restroom Door');
    expect(
      doorMgr.update(camera, shiftState, LOCAL_PLAYER_ID, {
        doorOpenStates: { restroom_door: true },
      })?.prompt,
    ).toBe('[E] Close Restroom Door');

    // 5. Direct physical Roulette betting zone shows $0.50 incremental prompt
    const rouletteMgr = new InteractableManager();
    rouletteMgr.register('roulette_bet_red', createTargetMeshAtOrigin());
    const betHit = rouletteMgr.update(camera, shiftState, LOCAL_PLAYER_ID, {
      rouletteSpinning: false,
    });
    expect(betHit?.prompt).toBe('[E] Bet $0.50 on RED (1:1)');
    expect(betHit?.actionable).toBe(true);
  });
});

describe('QuotaBoard multi-event rendering', () => {
  it('renders up to 3 stacked activeEvents cleanly clamped with maxWidth', () => {
    const fillText = vi.fn();
    const mockCtx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: '',
      textBaseline: '',
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText,
    };

    const origDocument = globalThis.document;
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => mockCtx,
      }),
    });

    try {
      const board = new QuotaBoard();
      const base = createInitialState();
      const stateWith3Events: GameState = {
        ...base,
        phase: 'shift',
        shift: 6,
        activeEvents: ['jackpot_night', 'corporate_greed', 'ticket_flood'],
        jackpotMachineId: 'space_shooter',
      };

      board.update(stateWith3Events);

      const eventCalls = fillText.mock.calls.filter(
        (call) => typeof call[0] === 'string' && call[0].includes('EVENT:'),
      );
      expect(eventCalls).toHaveLength(3);
      expect(eventCalls[0][0]).toContain('JACKPOT NIGHT');
      expect(eventCalls[0][0]).toContain('SPACE SHOOTER');
      expect(eventCalls[1][0]).toContain('CORPORATE GREED');
      expect(eventCalls[2][0]).toContain('TICKET FLOOD');

      // Every event fillText call passes an explicit maxWidth <= canvas width - 64
      for (const call of eventCalls) {
        expect(typeof call[3]).toBe('number');
        expect(call[3]).toBeLessThanOrEqual(1024 - 64);
      }

      board.dispose();
    } finally {
      vi.stubGlobal('document', origDocument);
    }
  });
});

describe('Randomized daily cabinet assignments (Task 5)', () => {
  afterEach(() => {
    clearLiveScreenTextures();
    clearCabinetScreenUpdaters();
  });

  it('InteractableManager.unregister removes the object and clears userData.interactableId', () => {
    const camera = createCameraLookingAtOrigin();
    const shiftState = dispatch(withCash(createInitialState(), 1000), {
      type: 'START_SHIFT',
      playerId: LOCAL_PLAYER_ID,
    });

    const mgr = new InteractableManager();
    const oldMesh = createTargetMeshAtOrigin();
    mgr.register('snake', oldMesh);
    expect(oldMesh.userData.interactableId).toBe('snake');
    expect(mgr.update(camera, shiftState, LOCAL_PLAYER_ID)?.id).toBe('snake');

    mgr.unregister('snake');
    expect('interactableId' in oldMesh.userData).toBe(false);
    expect(mgr.update(camera, shiftState, LOCAL_PLAYER_ID)).toBeNull();

    // Unregistering a missing ID is a safe no-op
    expect(() => mgr.unregister('snake')).not.toThrow();

    // A new machine registered in the same slot is picked up cleanly
    const newMesh = createTargetMeshAtOrigin();
    mgr.register('pong_blitz', newMesh);
    expect(mgr.update(camera, shiftState, LOCAL_PLAYER_ID)?.id).toBe(
      'pong_blitz',
    );
  });

  it('removeCabinetScreenUpdater stops attract-screen updates for replaced cabinets only', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const registry = new AssetRegistry();
      const cab1 = await registry.instantiate('snake_cabinet');
      const cab2 = await registry.instantiate('pong_blitz_cabinet');

      let tex1: THREE.Texture | null = null;
      cab1.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.userData?.isLiveScreen) {
          tex1 = obj.userData.attractTexture as THREE.Texture;
        }
      });
      let tex2: THREE.Texture | null = null;
      cab2.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.userData?.isLiveScreen) {
          tex2 = obj.userData.attractTexture as THREE.Texture;
        }
      });

      expect(tex1).toBeInstanceOf(THREE.CanvasTexture);
      expect(tex2).toBeInstanceOf(THREE.CanvasTexture);

      updateCabinetScreens(0.2);
      const v1AfterStep1 = tex1!.version;
      const v2AfterStep1 = tex2!.version;
      expect(v1AfterStep1).toBeGreaterThan(0);
      expect(v2AfterStep1).toBeGreaterThan(0);

      removeCabinetScreenUpdater(cab1);
      updateCabinetScreens(0.2);

      // cab1 stopped updating while cab2 kept running
      expect(tex1!.version).toBe(v1AfterStep1);
      expect(tex2!.version).toBeGreaterThan(v2AfterStep1);
    } finally {
      mockDoc.restore();
    }
  });

  it('NpcManager.setCabinetAnchors updates machineSpots and resets machine-bound NPCs to roaming waypoints', async () => {
    const scene = new THREE.Scene();
    const assets = new AssetRegistry();
    const waypoints = [
      new THREE.Vector3(0, 0, -7.6),
      new THREE.Vector3(-2.4, 0, -7.6),
      new THREE.Vector3(3.4, 0, 0),
    ];
    const initialAnchors: CabinetAnchor[] = [
      {
        slotId: 'cabinet_0',
        machineId: 'snake',
        position: new THREE.Vector3(-6.93, 0, -2.3),
        facingYaw: Math.PI / 2,
      },
      {
        slotId: 'cabinet_1',
        machineId: 'pong_blitz',
        position: new THREE.Vector3(-1.13, 0, -2.3),
        facingYaw: Math.PI / 2,
      },
    ];

    const manager = await NpcManager.create(
      scene,
      assets,
      waypoints,
      initialAnchors,
      null,
    );

    const agents = [...manager.getAgents()] as Array<{
      activity: 'roaming' | 'playing_machine' | 'lounging';
      x: number;
      z: number;
      targetX: number;
      targetZ: number;
      targetSlotId: MachineSlotInteractableId | null;
      targetMachineId: MachineId | null;
      distracted: boolean;
      stateTimer: number;
    }>;

    // Agent 0: currently playing 'cabinet_0' ('snake')
    agents[0].activity = 'playing_machine';
    agents[0].targetSlotId = 'cabinet_0';
    agents[0].targetMachineId = 'snake';
    agents[0].distracted = true;
    agents[0].x = -6.93;
    agents[0].z = -2.3;
    agents[0].stateTimer = 10;

    // Agent 1: roaming toward 'cabinet_1' ('pong_blitz')
    agents[1].activity = 'roaming';
    agents[1].targetSlotId = 'cabinet_1';
    agents[1].targetMachineId = 'pong_blitz';
    agents[1].targetX = -1.13;
    agents[1].targetZ = -2.3;

    // Agent 2: lounging (not machine-bound)
    agents[2].activity = 'lounging';
    agents[2].targetSlotId = null;
    agents[2].targetMachineId = null;
    agents[2].distracted = false;
    agents[2].stateTimer = 4;

    expect(manager.getOccupiedMachines().has('cabinet_0')).toBe(true);

    const reshuffledAnchors: CabinetAnchor[] = [
      {
        slotId: 'cabinet_0',
        machineId: 'pong_blitz',
        position: new THREE.Vector3(-6.93, 0, -2.3),
        facingYaw: Math.PI / 2,
      },
      {
        slotId: 'cabinet_1',
        machineId: 'snake',
        position: new THREE.Vector3(-1.13, 0, -2.3),
        facingYaw: Math.PI / 2,
      },
    ];

    manager.setCabinetAnchors(reshuffledAnchors);

    // Both machine-bound NPCs were cleanly reset to roaming toward valid waypoints
    expect(agents[0].activity).toBe('roaming');
    expect(agents[0].targetSlotId).toBeNull();
    expect(agents[0].targetMachineId).toBeNull();
    expect(agents[0].distracted).toBe(false);
    expect(
      waypoints.some(
        (wp) => wp.x === agents[0].targetX && wp.z === agents[0].targetZ,
      ),
    ).toBe(true);

    expect(agents[1].activity).toBe('roaming');
    expect(agents[1].targetSlotId).toBeNull();
    expect(agents[1].targetMachineId).toBeNull();
    expect(agents[1].distracted).toBe(false);
    expect(
      waypoints.some(
        (wp) => wp.x === agents[1].targetX && wp.z === agents[1].targetZ,
      ),
    ).toBe(true);

    // Non-machine lounging NPC remained undisturbed
    expect(agents[2].activity).toBe('lounging');
    expect(manager.getOccupiedMachines().size).toBe(0);

    manager.dispose();
  });

  it('appends the cabinet record and live challenge to slot prompts', () => {
    // Seeded: a random repair job would put cabinet 0 out of order.
    const base = dispatch(createInitialState(() => 0.5), { type: 'START_SHIFT', playerId: LOCAL_PLAYER_ID });
    const machineId = base.machineSlotAssignment[0];
    const state: GameState = {
      ...base,
      cabinetRecords: [74, ...base.cabinetRecords.slice(1)],
      dailyChallenge: { machineId, targetScore: 90, awarded: false },
    };
    const manager = new InteractableManager();
    manager.registerMachineSlot('cabinet_0', machineId, createTargetMeshAtOrigin());
    const camera = createCameraLookingAtOrigin();

    expect(manager.update(camera, state, LOCAL_PLAYER_ID)?.prompt).toMatch(
      /· Today's Best 74 · ★ Challenge 90$/,
    );
    const busy = manager.update(camera, state, LOCAL_PLAYER_ID, {
      occupiedMachines: new Set(['cabinet_0']),
    });
    expect(busy?.prompt).toMatch(/Machine in Use · Today's Best 74 · ★ Challenge 90$/);
  });

  it('ArcadeWorld.applyMachineSlotAssignment registers cabinet_0..49 via registerMachineSlot, disposes old GPU resources, isolates duplicate slots, and updates liveScreenTargets & cabinetAnchors', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const scene = new THREE.Scene();
      const assetRegistry = new AssetRegistry();
      const interactables = new InteractableManager();
      const liveScreenTargets = new Map<
        MachineSlotInteractableId | SlotInteractableId,
        THREE.Object3D
      >();
      const slotProp = new THREE.Group();
      liveScreenTargets.set('slots_0', slotProp);

      const initial: MachineId[] = [
        ...ALL_MACHINE_IDS, ...ALL_MACHINE_IDS, ...ALL_MACHINE_IDS.slice(0, EXTRA_CABINET_SLOTS),
      ];
      expect(initial).toHaveLength(TOTAL_ARCADE_CABINET_SLOTS);

      const machineSlots: MachineSlotTransform[] = initial.map(
        (_id, idx) => ({
          x: idx * 2,
          z: 0,
          rotY: idx % 2 === 0 ? -Math.PI / 2 : Math.PI / 2,
        }),
      );

      const initialCabinets = await Promise.all(
        initial.map((machineId, idx) => {
          const slotId = `cabinet_${idx}` as MachineSlotInteractableId;
          return assetRegistry
            .instantiate(MACHINE_ASSET_ID[machineId])
            .then((obj) => {
              obj.position.set(machineSlots[idx].x, 0, machineSlots[idx].z);
              obj.rotation.y = machineSlots[idx].rotY;
              scene.add(obj);
              interactables.registerMachineSlot(slotId, machineId, obj);
              liveScreenTargets.set(slotId, obj);
              return { slotId, machineId, object: obj };
            });
        }),
      );

      const recordPlates = new CabinetRecordPlates(initial.length);
      initialCabinets.forEach((cab, i) => recordPlates.attach(i, cab.object));
      const firstPlate = initialCabinets[0].object.children.at(-1) as THREE.Mesh<
        THREE.PlaneGeometry,
        THREE.MeshBasicMaterial
      >;
      const plateDisposeSpies = [
        vi.spyOn(firstPlate.geometry, 'dispose'),
        vi.spyOn(firstPlate.material, 'dispose'),
        vi.spyOn(firstPlate.material.map!, 'dispose'),
      ];

      const cabinetStatus = new CabinetStatusOverlays(initial.length);
      initialCabinets.forEach((cab, i) => cabinetStatus.attach(i, cab.object));
      const firstWrench = initialCabinets[0].object.getObjectByName('status_wrench') as THREE.Mesh<
        THREE.BufferGeometry,
        THREE.MeshBasicMaterial
      >;
      const wrenchDisposeSpies = [
        vi.spyOn(firstWrench.geometry, 'dispose'),
        vi.spyOn(firstWrench.material, 'dispose'),
      ];

      const worldStub = Object.assign(Object.create(ArcadeWorld.prototype), {
        scene,
        assetRegistry,
        interactables,
        liveScreenTargets,
        machineSlots,
        cabinetAnchors: initial.map((machineId, idx) => ({
          slotId: `cabinet_${idx}` as MachineSlotInteractableId,
          machineId,
          position: new THREE.Vector3(machineSlots[idx].x, 0, 0),
          facingYaw: 0,
        })),
        placedCabinets: initialCabinets,
        targetMachineAssignment: [...initial],
        assignmentEpoch: 0,
        recordPlates,
        cabinetStatus,
        outOfOrderScreens: [],
      }) as ArcadeWorld;

      expect(worldStub.getSlotMachineId('cabinet_0')).toBe(initial[0]);
      expect(worldStub.getSlotMachineId('cabinet_41')).toBe(initial[41]);

      // No-op when assignment matches element-for-element -> returns false
      const firstObjBefore = initialCabinets[0].object;
      const noopApplied = await worldStub.applyMachineSlotAssignment([
        ...initial,
      ]);
      expect(noopApplied).toBe(false);
      expect(liveScreenTargets.get('cabinet_0')).toBe(firstObjBefore);

      // Bind a live screen texture to cabinet_0 only (not cabinet_24 even though both are 'snake')
      worldStub.setLiveCabinetScreen('cabinet_0', createMockCanvas());
      let liveTex: THREE.CanvasTexture | null = null;
      let attractTex: THREE.Texture | null = null;
      let firstGeo: THREE.BufferGeometry | null = null;
      firstObjBefore.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          if (!firstGeo) firstGeo = child.geometry;
          if (child.userData?.isLiveScreen) {
            attractTex = child.userData.attractTexture as THREE.Texture;
            liveTex = (child.material as THREE.MeshBasicMaterial)
              .map as THREE.CanvasTexture;
          }
        }
      });

      const liveDisposeSpy = vi.spyOn(liveTex!, 'dispose');
      const attractDisposeSpy = vi.spyOn(attractTex!, 'dispose');
      const geoDisposeSpy = vi.spyOn(firstGeo!, 'dispose');

      // Reversed assignment forces full replacement -> returns true
      const reversed: MachineId[] = [...initial].reverse();
      const applied = await worldStub.applyMachineSlotAssignment(reversed);
      expect(applied).toBe(true);

      expect(liveDisposeSpy).toHaveBeenCalledTimes(1);
      expect(attractDisposeSpy).toHaveBeenCalledTimes(1);
      // The plate moves to the new cabinet with its GPU resources intact.
      for (const spy of plateDisposeSpies) expect(spy).not.toHaveBeenCalled();
      expect(firstPlate.parent).toBe(liveScreenTargets.get('cabinet_0'));
      // So do the status markers.
      for (const spy of wrenchDisposeSpies) expect(spy).not.toHaveBeenCalled();
      expect(firstWrench.parent).toBe(liveScreenTargets.get('cabinet_0'));
      expect(geoDisposeSpy).toHaveBeenCalled();
      expect(scene.children).not.toContain(firstObjBefore);
      expect('interactableId' in firstObjBefore.userData).toBe(false);

      // Non-arcade liveScreenTarget ('slots_0') was preserved
      expect(liveScreenTargets.get('slots_0')).toBe(slotProp);

      // New cabinet objects & anchors match the reversed assignment at fixed slot coordinates
      const newAnchors = worldStub.getCabinetAnchors();
      expect(newAnchors).toHaveLength(TOTAL_ARCADE_CABINET_SLOTS);
      expect(newAnchors[0].slotId).toBe('cabinet_0');
      expect(newAnchors[0].machineId).toBe(reversed[0]);
      expect(worldStub.getSlotMachineId('cabinet_0')).toBe(reversed[0]);
      expect(liveScreenTargets.get('cabinet_0')).not.toBe(firstObjBefore);
      expect(
        liveScreenTargets.get('cabinet_0')?.userData.interactableId,
      ).toBe('cabinet_0');
      expect(newAnchors[0].position.x).toBeCloseTo(
        machineSlots[0].x + Math.sin(machineSlots[0].rotY) * 1.18,
        5,
      );

      // Superseded concurrent call returns false and leaves the newer assignment active
      const rotated: MachineId[] = [...initial.slice(1), initial[0]];
      const stalePromise = worldStub.applyMachineSlotAssignment([...initial]);
      const newerPromise = worldStub.applyMachineSlotAssignment(rotated);
      const [staleApplied, newerApplied] = await Promise.all([
        stalePromise,
        newerPromise,
      ]);
      expect(staleApplied).toBe(false);
      expect(newerApplied).toBe(true);
      expect(worldStub.getCabinetAnchors()[0].machineId).toBe(rotated[0]);

      // Validation rejects assignments not matching exact 50-slot count
      await expect(
        worldStub.applyMachineSlotAssignment(['snake']),
      ).rejects.toThrow(/Expected 50 machine IDs/);
      await expect(
        worldStub.applyMachineSlotAssignment([...initial, 'snake']),
      ).rejects.toThrow(/Expected 50 machine IDs/);
    } finally {
      mockDoc.restore();
    }
  });

  it('reassigning the cabinets keeps a broken slot on the card', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const scene = new THREE.Scene();
      const assetRegistry = new AssetRegistry();
      const interactables = new InteractableManager();
      const liveScreenTargets = new Map<MachineSlotInteractableId | SlotInteractableId, THREE.Object3D>();
      const initial: MachineId[] = ['snake', 'pong_blitz', 'air_hockey'];
      const machineSlots: MachineSlotTransform[] = initial.map((_id, idx) => ({ x: idx * 2, z: 0, rotY: 0 }));
      const placedCabinets = await Promise.all(initial.map(async (machineId, idx) => {
        const slotId = `cabinet_${idx}` as MachineSlotInteractableId;
        const object = await assetRegistry.instantiate(MACHINE_ASSET_ID[machineId]);
        scene.add(object);
        interactables.registerMachineSlot(slotId, machineId, object);
        liveScreenTargets.set(slotId, object);
        return { slotId, machineId, object };
      }));
      const cabinetStatus = new CabinetStatusOverlays(initial.length);
      placedCabinets.forEach((cab, i) => cabinetStatus.attach(i, cab.object));
      const world = Object.assign(Object.create(ArcadeWorld.prototype), {
        scene,
        assetRegistry,
        interactables,
        liveScreenTargets,
        machineSlots,
        cabinetAnchors: [],
        placedCabinets,
        targetMachineAssignment: [...initial],
        assignmentEpoch: 0,
        recordPlates: new CabinetRecordPlates(initial.length),
        cabinetStatus,
        outOfOrderScreens: [],
      }) as ArcadeWorld;

      const screenOf = (slot: number) => {
        let screen: THREE.Mesh | null = null;
        liveScreenTargets.get(`cabinet_${slot}` as MachineSlotInteractableId)!.traverse((obj) => {
          if (!screen && obj instanceof THREE.Mesh && obj.userData.isLiveScreen) screen = obj;
        });
        return screen! as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      };
      const showsCard = (slot: number) =>
        screenOf(slot).material.map !== screenOf(slot).userData.attractTexture;
      const view = (outOfOrder: boolean[]) => ({ outOfOrder, jobTargets: new Set<number>(), boosted: [false, false, false] });

      world.setCabinetStatus(view([false, true, false]));
      expect([0, 1, 2].map(showsCard)).toEqual([false, true, false]);
      const card = screenOf(1).material.map!;
      const cardDispose = vi.fn();
      card.addEventListener('dispose', cardDispose);

      // A repeat with a fresh array of the same flags leaves the screens alone.
      const sentinel = new THREE.Texture();
      screenOf(0).material.map = sentinel;
      screenOf(1).material.map = sentinel;
      world.setCabinetStatus(view([false, true, false]));
      expect(screenOf(0).material.map).toBe(sentinel);
      expect(screenOf(1).material.map).toBe(sentinel);
      screenOf(0).material.map = screenOf(0).userData.attractTexture as THREE.Texture;
      screenOf(1).material.map = card;

      expect(await world.applyMachineSlotAssignment(['air_hockey', 'snake', 'pong_blitz'])).toBe(true);
      expect([0, 1, 2].map(showsCard)).toEqual([false, true, false]);
      expect(screenOf(1).material.map).toBe(card);
      expect(liveScreenTargets.get('cabinet_1')!.userData.outOfOrder).toBe(true);
      // The old broken cabinet's disposal leaves the shared card alive.
      expect(cardDispose).not.toHaveBeenCalled();

      // The new broken cabinet's attract canvas does not animate; the others do.
      const attract = (slot: number) => screenOf(slot).userData.attractTexture as THREE.Texture;
      const versions = [0, 1, 2].map((slot) => attract(slot).version);
      for (let i = 0; i < 30; i++) updateCabinetScreens(1 / 10);
      expect(attract(0).version).toBeGreaterThan(versions[0]);
      expect(attract(1).version).toBe(versions[1]);
      expect(attract(2).version).toBeGreaterThan(versions[2]);

      // Repair after the reassignment restores the new cabinet's own attract screen.
      world.setCabinetStatus(view([false, false, false]));
      expect([0, 1, 2].map(showsCard)).toEqual([false, false, false]);

      disposeOutOfOrderTexture();
      expect(cardDispose).toHaveBeenCalledTimes(1);
      cabinetStatus.dispose();
    } finally {
      disposeOutOfOrderTexture();
      mockDoc.restore();
    }
  });
});

describe('V2C-1 final review fixes (pause stamina freeze & Token Tap bar clearance)', () => {
  it('freezes sprint stamina in ArcadeWorld.update when options.paused is true and regenerates when unpaused', () => {
    const state = createInitialState();
    const worldStub = Object.assign(Object.create(ArcadeWorld.prototype), {
      inputEnabled: false,
      cameraOverride: true,
      stamina: { value: 0.25, exhausted: false },
      doors: new Map(),
      quotaBoard: { update: vi.fn() },
      interactables: { update: vi.fn(() => null) },
      securityCameras: { update: vi.fn() },
    }) as ArcadeWorld;

    // Repeated updates while paused must leave stamina completely unchanged
    for (let i = 0; i < 60; i++) {
      worldStub.update(0.1, state, undefined, { paused: true });
    }
    expect(worldStub.getStaminaState().value).toBeCloseTo(0.25, 6);
    expect(worldStub.getStaminaState().exhausted).toBe(false);

    // Unpaused update resumes regeneration normally
    worldStub.update(0.1, state, undefined, { paused: false });
    expect(worldStub.getStaminaState().value).toBeGreaterThan(0.25);
  });

  it('provides walkable center stool clearance and comfortable bartender interaction range at The Token Tap', () => {
    const {
      counterX,
      counterHalfX,
      counterZ,
      counterHalfZ,
      bartenderX,
      bartenderHalfX,
      stoolHalfExtent,
      stoolZPositions,
      frontMinZ,
      frontMaxZ,
      northReturnZ,
      southReturnZ,
    } = TOKEN_TAP_BAR_LAYOUT;

    expect(stoolZPositions).toHaveLength(4);
    expect(counterHalfZ).toBeCloseTo(2.6, 4);
    expect(counterX - counterHalfX).toBeCloseTo(-27.76, 4);

    // Center gap between middle stools must comfortably fit player capsule (>= 1.2m)
    const centerGap =
      stoolZPositions[2] - stoolZPositions[1] - 2 * stoolHalfExtent;
    expect(centerGap).toBeGreaterThanOrEqual(1.2);

    // All stools stay cleanly inside the expanded bar room (z ∈ [2.17, 22.83]) and aligned with counter
    for (const sz of stoolZPositions) {
      expect(sz - stoolHalfExtent).toBeGreaterThan(2.17);
      expect(sz + stoolHalfExtent).toBeLessThan(22.83);
      expect(sz).toBeGreaterThanOrEqual(counterZ - counterHalfZ);
      expect(sz).toBeLessThanOrEqual(counterZ + counterHalfZ);
      // Every stool seat faces the U counter's patron frontage (front run plus the
      // return ends), never past the counter's outer corners.
      expect(sz).toBeGreaterThanOrEqual(frontMinZ - 0.4);
      expect(sz).toBeLessThanOrEqual(frontMaxZ + 0.4);
      expect(sz - stoolHalfExtent).toBeGreaterThanOrEqual(northReturnZ[0]);
      expect(sz + stoolHalfExtent).toBeLessThanOrEqual(southReturnZ[1]);
    }

    // Bartender sits cleanly behind the bar counter without overlapping its collider
    const counterBackX = counterX - counterHalfX;
    const bartenderFrontX = bartenderX + bartenderHalfX;
    expect(bartenderFrontX).toBeLessThan(counterBackX);

    // Player standing at the front of the bar counter is well within 3.0m interact range (< 2.2m)
    const playerCapsuleRadius = 0.35;
    const playerWalkUpX = counterX + counterHalfX + playerCapsuleRadius;
    const interactDistance = Math.abs(playerWalkUpX - bartenderX);
    expect(interactDistance).toBeLessThan(2.2);
  });

  it('expands mega-arcade dimensions to 62m x 46m x 5.0m (>= 2700 m²) and exposes Baccarat/Dice table accessors & dice updates', () => {
    expect(ROOM_WIDTH).toBe(62);
    expect(ROOM_DEPTH).toBe(46);
    expect(ROOM_HEIGHT).toBe(5.0);
    expect(ROOM_WIDTH * ROOM_DEPTH).toBeGreaterThanOrEqual(2700);
    expect(ALL_MACHINE_IDS).toHaveLength(24);

    const baccaratTable = new BaccaratTable3D([23.0, 0, -7.5], 0);
    const diceTable = new DiceTable3D([23.0, 0, 12.0], Math.PI);
    const diceUpdateSpy = vi.spyOn(diceTable, 'update');

    const worldStub = Object.assign(Object.create(ArcadeWorld.prototype), {
      inputEnabled: false,
      cameraOverride: true,
      stamina: { value: 1, exhausted: false },
      doors: new Map(),
      baccaratTable,
      diceTable,
      quotaBoard: { update: vi.fn() },
      interactables: { update: vi.fn(() => null) },
      securityCameras: { update: vi.fn() },
    }) as ArcadeWorld;

    expect(worldStub.getBaccaratTable()).toBe(baccaratTable);
    expect(worldStub.getDiceTable()).toBe(diceTable);
    expect(worldStub.getBaccaratSeatAnchor('baccarat_seat_1')?.id).toBe(
      'baccarat_seat_1',
    );
    expect(worldStub.getDiceSeatAnchor('dice_seat_2')?.id).toBe('dice_seat_2');

    const state = createInitialState();
    worldStub.update(0.05, state);
    expect(diceUpdateSpy).toHaveBeenCalledTimes(1);
    expect(diceUpdateSpy).toHaveBeenCalledWith(0.05);

    baccaratTable.dispose();
    diceTable.dispose();
  });

  it('defines exterior half-size 5-stall Restroom annex strictly outside x = -31 and 3-sided enclosed Manager booth + adjacent Prize Counter', () => {
    // Exterior Restroom Annex: x ∈ [-38.1, -31.0], z ∈ [-16.0, -5.0] (78.1 m²)
    expect(RESTROOM_ANNEX_BOUNDS.minX).toBe(-38.1);
    expect(RESTROOM_ANNEX_BOUNDS.maxX).toBe(-31.0);
    expect(RESTROOM_ANNEX_BOUNDS.minZ).toBe(-16.0);
    expect(RESTROOM_ANNEX_BOUNDS.maxZ).toBe(-5.0);
    expect(RESTROOM_ANNEX_BOUNDS.doorZMin).toBe(-11.4);
    expect(RESTROOM_ANNEX_BOUNDS.doorZMax).toBe(-9.6);
    expect(RESTROOM_ANNEX_BOUNDS.stallCount).toBe(5);
    const annexArea =
      (RESTROOM_ANNEX_BOUNDS.maxX - RESTROOM_ANNEX_BOUNDS.minX) *
      (RESTROOM_ANNEX_BOUNDS.maxZ - RESTROOM_ANNEX_BOUNDS.minZ);
    expect(annexArea).toBeCloseTo(78.1, 4);
    expect(RESTROOM_ANNEX_BOUNDS.maxX).toBeLessThanOrEqual(-ROOM_WIDTH / 2);

    // 3-Sided Enclosed Manager Booth + Adjacent Prize Counter
    expect(MANAGER_BOOTH_BOUNDS.minX).toBe(-10.0);
    expect(MANAGER_BOOTH_BOUNDS.maxX).toBe(-6.2);
    expect(MANAGER_BOOTH_BOUNDS.minZ).toBe(-16.0);
    expect(MANAGER_BOOTH_BOUNDS.maxZ).toBe(-13.18);
    expect(MANAGER_BOOTH_BOUNDS.managerX).toBeGreaterThan(MANAGER_BOOTH_BOUNDS.minX);
    expect(MANAGER_BOOTH_BOUNDS.managerX).toBeLessThan(MANAGER_BOOTH_BOUNDS.maxX);
    expect(MANAGER_BOOTH_BOUNDS.managerZ).toBeGreaterThan(MANAGER_BOOTH_BOUNDS.minZ);
    expect(MANAGER_BOOTH_BOUNDS.managerZ).toBeLessThan(MANAGER_BOOTH_BOUNDS.maxZ);

    // Manager reachable over North, East, and West counter edges comfortably within 2.5m (< 3.0m interact range)
    const playerFrontZ = MANAGER_BOOTH_BOUNDS.minZ - 0.18 - 0.35;
    const playerEastX = MANAGER_BOOTH_BOUNDS.maxX + 0.18 + 0.35;
    const playerWestX = MANAGER_BOOTH_BOUNDS.minX - 0.18 - 0.35;
    expect(Math.abs(MANAGER_BOOTH_BOUNDS.managerZ - playerFrontZ)).toBeLessThan(2.2);
    expect(Math.abs(playerEastX - MANAGER_BOOTH_BOUNDS.managerX)).toBeLessThan(2.5);
    expect(Math.abs(MANAGER_BOOTH_BOUNDS.managerX - playerWestX)).toBeLessThan(2.5);

    // V3C2: the Lost & Found bin stands beside the West side of the Manager booth, where the
    // Prize Counter kiosk stood; the kiosk took Prize Claw #2's old spot in the corner.
    expect(MANAGER_BOOTH_BOUNDS.lostFoundX).toBe(-11.6);
    expect(MANAGER_BOOTH_BOUNDS.lostFoundZ).toBe(-14.6);
    expect(MANAGER_BOOTH_BOUNDS.minX - MANAGER_BOOTH_BOUNDS.lostFoundX).toBeLessThan(2.0);
    expect(PRIZE_COUNTER_PLACEMENT).toEqual({ x: -13.6, z: -13.8, rotY: Math.PI });
  });

  it('populates 50 playable cabinet slots (cabinet_0..49), floor collider [-39, 32] top at y=-0.05, 10 walk-in restroom stalls, 3-sided Manager booth, and rich decor (16+ trees, 10 pillars)', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const scene = new THREE.Scene();
      const staticBoxes: Array<{
        x: number;
        y: number;
        z: number;
        hx: number;
        hy: number;
        hz: number;
      }> = [];
      const physicsStub = {
        addStaticBox: vi.fn(
          (x: number, y: number, z: number, hx: number, hy: number, hz: number) => {
            staticBoxes.push({ x, y, z, hx, hy, hz });
            return { id: staticBoxes.length };
          },
        ),
        setColliderEnabled: vi.fn(),
        getPlayerPosition: vi.fn(() => new THREE.Vector3(0, 0, 0)),
      };
      const assets = new AssetRegistry();
      const instantiateSpy = vi.spyOn(assets, 'instantiate');
      const interactables = new InteractableManager();
      const register = vi.spyOn(interactables, 'register');
      const quotaBoard = new QuotaBoard();
      const doors = new Map();

      // Invoke static builders directly to verify exact runtime geometry & colliders
      const worldClass = ArcadeWorld as unknown as {
        buildRoomShell: (s: THREE.Scene, p: unknown, i: InteractableManager) => void;
        buildZonePartitions: (
          s: THREE.Scene,
          p: unknown,
          i: InteractableManager,
          d: Map<string, unknown>,
        ) => void;
        populateArcade: (
          s: THREE.Scene,
          p: unknown,
          a: AssetRegistry,
          i: InteractableManager,
          q: QuotaBoard,
          d: Map<string, unknown>,
        ) => Promise<{
          machineSlots: MachineSlotTransform[];
          cabinetAnchors: CabinetAnchor[];
          liveScreenTargets: Map<string, THREE.Object3D>;
          doors: Map<string, unknown>;
        }>;
      };

      worldClass.buildRoomShell(scene, physicsStub, interactables);
      worldClass.buildZonePartitions(scene, physicsStub, interactables, doors);
      const populated = await worldClass.populateArcade(
        scene,
        physicsStub,
        assets,
        interactables,
        quotaBoard,
        doors,
      );

      // 1. Floor collider top strictly at y = -0.05 spanning x ∈ [-39, 32], z ∈ [-24, 30.5]
      // (in pieces since V7, with the stairs' holes between them; the casino restroom's floor, the one that goes on past x = 32, is no part of it)
      const slab = staticBoxes.slice(0, staticBoxes.findIndex((b) => b.y > 0)).filter((b) => b.x + b.hx < 32.01);
      for (const piece of slab) expect(piece.y + piece.hy).toBeCloseTo(-0.05, 5);
      expect(Math.min(...slab.map((b) => b.x - b.hx))).toBeCloseTo(-39, 5);
      expect(Math.max(...slab.map((b) => b.x + b.hx))).toBeCloseTo(32, 5);
      expect(Math.min(...slab.map((b) => b.z - b.hz))).toBeCloseTo(-24, 5);
      expect(Math.max(...slab.map((b) => b.z + b.hz))).toBeCloseTo(30.5, 5);
      const hole = STAIRS.flatMap(({ flights }) => flights).filter((f) => f.maxZ > -24)
        .reduce((sum, f) => sum + (Math.min(f.maxX, 32) - Math.min(f.minX, 32)) * (f.maxZ - f.minZ), 0);
      expect(slab.reduce((sum, b) => sum + 4 * b.hx * b.hz, 0)).toBeCloseTo(71 * 54.5 - hole, 1);

      // 2. Exactly 50 playable cabinet slots (cabinet_0..49) with per-slot liveScreenTargets & anchors
      expect(populated.machineSlots).toHaveLength(TOTAL_ARCADE_CABINET_SLOTS);
      expect(populated.cabinetAnchors).toHaveLength(TOTAL_ARCADE_CABINET_SLOTS);
      for (let i = 0; i < TOTAL_ARCADE_CABINET_SLOTS; i++) {
        const slotId = `cabinet_${i}` as MachineSlotInteractableId;
        expect(populated.cabinetAnchors[i].slotId).toBe(slotId);
        expect(interactables.getSlotMachineId(slotId)).toBe(
          populated.cabinetAnchors[i].machineId,
        );
        expect(populated.liveScreenTargets.has(slotId)).toBe(true);
      }

      const bounds = SOUTH_RESTROOM_ANNEX_BOUNDS;
      expect(bounds.minZ).toBe(23);
      expect((bounds.maxX - bounds.minX) * (bounds.maxZ - bounds.minZ)).toBeCloseTo(78.1, 4);
      expect(doors.size).toBe(34); // the fire exit's, the prize cage's two and the Break Room's to the hallway (V7), the two stairs', the staff wing's second and the electrical room's second (V7), 13 stalls, 3 restroom entrances, closet, employee room and security room, employee restroom and its stall, 3 in the staff wing, the vault's 2
      const world = Object.assign(Object.create(ArcadeWorld.prototype), { doors, physics: physicsStub });
      for (const [id, entry] of doors) {
        expect(world.toggleDoor(id)).toBe(true);
        expect(physicsStub.setColliderEnabled).toHaveBeenLastCalledWith(entry.collider, false);
        expect(world.getDoorOpenStates()[id]).toBe(true);
        expect(world.toggleDoor(id)).toBe(false);
        expect(physicsStub.setColliderEnabled).toHaveBeenLastCalledWith(entry.collider, true);
      }
      expect(doors.has('south_restroom_door')).toBe(true);
      const physics = await PhysicsWorld.create();
      try {
        const colliders = staticBoxes.map(({ x, y, z, hx, hy, hz }) =>
          physics.addStaticBox(x, y, z, hx, hy, hz));
        const open = (id: string) => {
          const index = doors.get(id).collider.id - 1;
          physics.setColliderEnabled(colliders[index], false);
          return staticBoxes[index];
        };
        const walkSouth = (steps: number) => {
          for (let i = 0; i < steps; i++) {
            expect(physics.movePlayer(new THREE.Vector3(0, 0, 0.05)).y).toBeCloseTo(0);
          }
          return physics.getPlayerPosition().z;
        };
        physics.setPlayerPosition(-1, 0, 21.8);
        expect(walkSouth(35)).toBeLessThan(23);
        open('south_restroom_door');
        expect(walkSouth(55)).toBeGreaterThan(24.5);
        for (let i = 0; i < 5; i++) {
          const door = open(`south_stall_door_${i}`);
          physics.setPlayerPosition(door.x, 0, 26.6);
          expect(walkSouth(38)).toBeGreaterThan(28.15);
        }
      } finally {
        physics.dispose();
      }
      const blocks = (x: number, z: number) => staticBoxes.filter(b =>
        b.y > 0 && b.y - b.hy < 1 && Math.abs(x - b.x) <= b.hx && Math.abs(z - b.z) <= b.hz);
      expect(blocks(-1, 23.06)).toHaveLength(1);
      expect(blocks(-1, 21.4)).toHaveLength(0);
      expect(blocks(-8.1, -13.4)).toHaveLength(0);
      for (const [x, z] of [[-8.1, -16], [-10, -14.7], [-6.2, -14.7],
        [-29, 9.78], [-29, 14.22], [-27.4, 12], [23, -17.1], [23, 17.1], [29.1, 0]]) {
        expect(blocks(x, z)).toHaveLength(1);
      }
      // Use actual occluders and raycast distance from free standing positions.
      scene.updateMatrixWorld(true);
      const camera = new THREE.PerspectiveCamera();
      const state = createInitialState();
      const walkUp = (id: string, x: number, z: number, tx: number, ty: number, tz: number, y = 0) => {
        expect(staticBoxes.some(b => b.y + b.hy > y + 0.1 && b.y - b.hy < y + 1.8 &&
          Math.abs(b.x - x) < b.hx + 0.4 && Math.abs(b.z - z) < b.hz + 0.4), id).toBe(false);
        camera.position.set(x, y + 1.65, z);
        camera.lookAt(tx, y + ty, tz);
        camera.updateMatrixWorld();
        expect(interactables.update(camera, state, LOCAL_PLAYER_ID)?.id, id).toBe(id);
      };
      walkUp('south_restroom_door', -1, 21.8, -1, 1.4, 23);
      walkUp('bartender', -26.5, 12, -28.25, 1.5, 12);
      walkUp('manager', -8.1, -16.7, -8.1, 1.5, -14.7);
      walkUp('loan_shark', 26.7, 13, 26.7, 1.15, 14.4, FLOOR_Y[1]);
      for (const [id, z] of [['money_wheel', -8], ['plinko_0', 7], ['plinko_1', 10], ['scratch_kiosk', 14.8]] as const) {
        walkUp(id, 19.5, z, 18, 1.5, z, FLOOR_Y[1]);
      }
      for (const [id, object] of register.mock.calls) {
        if (/^slots_/.test(id)) {
          walkUp(id, 26.8, object.position.z, 28.2, 1.4, object.position.z, FLOOR_Y[1]);
        } else if (/^(blackjack|casino_war|monte|roulette|baccarat|dice).*seat_/.test(id)) {
          const target = new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
          const towardSeat = Math.sign(target.z - object.parent!.getWorldPosition(new THREE.Vector3()).z);
          walkUp(id, target.x, target.z + towardSeat * 0.9, target.x, target.y - FLOOR_Y[1], target.z, FLOOR_Y[1]);
        } else if (id.startsWith('south_stall_')) {
          const target = new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
          expect(object.getWorldPosition(new THREE.Vector3()).z).toBeCloseTo(27.93);
          walkUp(id, target.x, 26.6, target.x, 1.4, target.z);
        }
      }
      const ids = register.mock.calls.map(([id]) => id);
      for (const prefix of ['blackjack', 'blackjack_1', 'casino_war', 'monte']) {
        for (let i = 0; i < 3; i++) expect(ids).toContain(`${prefix}_seat_${i}`);
      }
      expect(ids).toEqual(expect.arrayContaining(['money_wheel', 'plinko_0', 'plinko_1', 'scratch_kiosk']));
      for (let i = 0; i < 8; i++) expect(populated.liveScreenTargets.has(`slots_${i}`)).toBe(true);
      expect(doors.has('restroom_door')).toBe(true);
      for (let s = 0; s < 5; s++) {
        expect(doors.has(`south_stall_door_${s}`)).toBe(true);
        expect(doors.has(`stall_door_${s}`)).toBe(true);
      }

      // 4. Rich environmental decor counts: 16+ potted trees, 10 neon pillars (V3C2: the
      // lobby's east pillar made way for the security room door; V4E: one for the staff wing's)
      const plantCalls = instantiateSpy.mock.calls.filter(
        (c) => c[0] === 'potted_plant',
      );
      const pillarCalls = instantiateSpy.mock.calls.filter(
        (c) => c[0] === 'neon_pillar',
      );
      expect(plantCalls.length).toBeGreaterThanOrEqual(16);
      expect(pillarCalls).toHaveLength(10);

      quotaBoard.dispose();
    } finally {
      mockDoc.restore();
    }
  });
});

describe('V2C-3B Claw Machines & stall privacy (Task 5)', () => {
  async function buildArcade() {
    const scene = new THREE.Scene();
    const staticBoxes: Array<{ x: number; y: number; z: number; hx: number; hy: number; hz: number }> = [];
    const physicsStub = {
      addStaticBox: vi.fn((x: number, y: number, z: number, hx: number, hy: number, hz: number) => {
        staticBoxes.push({ x, y, z, hx, hy, hz });
        return { id: staticBoxes.length };
      }),
      setColliderEnabled: vi.fn(),
      getPlayerPosition: vi.fn(() => new THREE.Vector3(0, 0, 0)),
    };
    const assets = new AssetRegistry();
    const instantiateSpy = vi.spyOn(assets, 'instantiate');
    const interactables = new InteractableManager();
    const register = vi.spyOn(interactables, 'register');
    const quotaBoard = new QuotaBoard();
    const doors = new Map();
    const worldClass = ArcadeWorld as unknown as {
      buildRoomShell: (s: THREE.Scene, p: unknown, i: InteractableManager) => void;
      buildZonePartitions: (s: THREE.Scene, p: unknown, i: InteractableManager, d: Map<string, unknown>) => void;
      populateArcade: (s: THREE.Scene, p: unknown, a: AssetRegistry, i: InteractableManager,
        q: QuotaBoard, d: Map<string, unknown>) => Promise<{ cabinetAnchors: CabinetAnchor[];
          casinoSeatSpots: CasinoSeatSpot[] }>;
    };
    worldClass.buildRoomShell(scene, physicsStub, interactables);
    worldClass.buildZonePartitions(scene, physicsStub, interactables, doors);
    const { cabinetAnchors, casinoSeatSpots } =
      await worldClass.populateArcade(scene, physicsStub, assets, interactables, quotaBoard, doors);
    scene.updateMatrixWorld(true);
    quotaBoard.dispose();
    const world = Object.assign(Object.create(ArcadeWorld.prototype), {
      doors,
      physics: physicsStub,
      inputEnabled: false,
      cameraOverride: true,
      stamina: { value: 1, exhausted: false },
      quotaBoard: { update: vi.fn() },
      interactables: { update: vi.fn(() => null) },
      securityCameras: { update: vi.fn() },
      casinoSeatSpots,
    }) as ArcadeWorld;
    return { staticBoxes, interactables, register, instantiateSpy, doors, world, cabinetAnchors, scene };
  }

  it('places claw_machine_0..2 in the Lobby, West Wing and South Lounge as solid, sight-blocking, interactable cabinets clear of every nav edge, and every arcade nav edge passes canWalk', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { staticBoxes, interactables, register, instantiateSpy } = await buildArcade();
      expect(CLAW_MACHINE_PLACEMENTS.map(p => p.id)).toEqual(['claw_machine_0', 'claw_machine_1', 'claw_machine_2']);
      expect(instantiateSpy.mock.calls.filter(([id]) => id === 'claw_machine')).toHaveLength(3);
      const [lobby, west, south] = CLAW_MACHINE_PLACEMENTS;
      expect(lobby.x).toBeGreaterThan(-15);
      expect(lobby.x).toBeLessThan(13);
      expect(lobby.z).toBeLessThan(-13);
      // V3C2: Prize Claw #2 gave its corner to the Prize Counter and stands on the West Wing's
      // West wall, facing into the wing, between the restroom doorway and the vending machines.
      expect(west).toEqual({ id: 'claw_machine_1', x: -30.3, z: -6.4, rotY: Math.PI / 2 });
      expect(south.z).toBeGreaterThan(15);
      expect(south.z).toBeLessThan(23);

      const camera = new THREE.PerspectiveCamera();
      const state = createInitialState(() => 0.5);
      state.phase = 'shift';
      state.tickets = 150;
      // This rng rolls an unjam job on a claw, and a jammed claw prompts its
      // panel instead of a play (V3B): clear the jobs so every claw offers a play.
      state.jobs.list = [];
      const graph = createArcadeNavigationGraph();
      for (const placement of CLAW_MACHINE_PLACEMENTS) {
        const call = register.mock.calls.find(([id]) => id === placement.id);
        expect(call, placement.id).toBeDefined();
        const cabinet = call![1];
        expect(cabinet.position.x).toBeCloseTo(placement.x);
        expect(cabinet.position.z).toBeCloseTo(placement.z);
        expect(cabinet.rotation.y).toBeCloseTo(placement.rotY);

        // Rapier collider matching the rotated 1.4 x 2.3 x 1.2 m footprint.
        const sideways = Math.abs(Math.sin(placement.rotY)) > 0.5;
        const box = staticBoxes.find(b => b.x === placement.x && b.z === placement.z);
        expect(box, placement.id).toBeDefined();
        expect(box!.hx).toBeCloseTo(sideways ? 0.6 : 0.7);
        expect(box!.hz).toBeCloseTo(sideways ? 0.7 : 0.6);
        expect(box!.y + box!.hy).toBeCloseTo(2.3);

        // No other solid (walls, counters, plants...) overlaps the cabinet footprint, below the ceiling.
        const overlaps = staticBoxes.filter(b => b !== box && b.y + b.hy > 0 && b.y - b.hy < box!.y + box!.hy &&
          Math.abs(b.x - box!.x) < b.hx + box!.hx && Math.abs(b.z - box!.z) < b.hz + box!.hz);
        expect(overlaps, placement.id).toHaveLength(0);

        // A player standing 1.1 m in front of the glass can aim at it and is offered a play.
        const front = new THREE.Vector3(Math.sin(placement.rotY), 0, Math.cos(placement.rotY));
        const stand = new THREE.Vector3(placement.x, 1.65, placement.z).addScaledVector(front, 0.6 + 1.1);
        expect(staticBoxes.some(b => b.y > 0 && b.y - b.hy < 1.8 &&
          Math.abs(b.x - stand.x) < b.hx + 0.35 && Math.abs(b.z - stand.z) < b.hz + 0.35), placement.id).toBe(false);
        camera.position.copy(stand);
        camera.lookAt(placement.x, 1.2, placement.z);
        camera.updateMatrixWorld();
        expect(interactables.update(camera, state, LOCAL_PLAYER_ID)).toEqual({
          id: placement.id, prompt: '[E] Play Prize Claw (150 Tickets)', actionable: true,
        });

        // Guards cannot see or walk across the cabinet. Cast sideways along its local X axis
        // between open floor points (the back faces a wall, which would block on its own).
        const side = new THREE.Vector3(Math.cos(placement.rotY), 0, -Math.sin(placement.rotY));
        const left = new THREE.Vector3(placement.x, 1.2, placement.z).addScaledVector(side, -1.05);
        const right = new THREE.Vector3(placement.x, 1.2, placement.z).addScaledVector(side, 1.05);
        expect(interactables.hasLineOfSight(left, right), placement.id).toBe(false);
        expect(interactables.canWalk(placeOfFeet(left), placeOfFeet(right)), placement.id).toBe(false);
        // Without the cabinet the same segment is clear, so the cabinet is what blocks it.
        interactables.unregister(placement.id);
        expect(interactables.hasLineOfSight(left, right), `${placement.id} removed`).toBe(true);
        expect(interactables.canWalk(placeOfFeet(left), placeOfFeet(right)), `${placement.id} removed`).toBe(true);
        interactables.register(placement.id, cabinet);
      }

      // Every nav-graph edge in the fully built arcade (claws, cabinets, doors, furniture)
      // stays walkable for the padded guard body used by SecurityGuardManager.
      for (let i = 0; i < graph.length; i++) {
        for (const j of graph[i].neighbors) {
          expect(interactables.canWalk(graph[i], graph[j]), `edge ${i} -> ${j}`).toBe(true);
        }
      }
    } finally {
      mockDoc.restore();
    }
  });

  it('mounts the Job Board on the wall behind the manager: solid, occluding, promptable and clear of every nav edge', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { staticBoxes, interactables, register, doors } = await buildArcade();
      const call = register.mock.calls.find(([id]) => id === 'job_board');
      expect(call).toBeDefined();
      const board = call![1];
      const { managerX, managerZ } = MANAGER_BOOTH_BOUNDS;
      expect(Math.hypot(board.position.x - managerX, board.position.z - managerZ)).toBeLessThan(2.5);
      const occluders = (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;
      expect(occluders.has(board)).toBe(true);

      // V3B2: it hangs above head height, its JOB BOARD header drawn on its canvas face.
      expect(new THREE.Box3().setFromObject(board).min.y).toBeGreaterThanOrEqual(1.9);
      const face = board.getObjectByName('job_board_face') as THREE.Mesh;
      expect((face.material as THREE.MeshBasicMaterial).map).toBeInstanceOf(THREE.CanvasTexture);

      // The collider matches the board and intersects no other solid.
      const bounds = new THREE.Box3().setFromObject(board);
      const centre = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      // The canvas face sits 1 mm proud of the frame the collider wraps.
      const near = (a: number, b: number) => Math.abs(a - b) < 2e-3;
      const solid = staticBoxes.find(b => near(b.x, centre.x) && near(b.y, centre.y) && near(b.z, centre.z));
      expect(solid).toBeDefined();
      expect(solid!.hx).toBeCloseTo(size.x / 2);
      expect(solid!.hy).toBeCloseTo(size.y / 2);
      expect(solid!.hz).toBeCloseTo(size.z / 2);
      expect(staticBoxes.filter(b => b !== solid &&
        Math.abs(b.x - solid!.x) < b.hx + solid!.hx - 0.001 &&
        Math.abs(b.y - solid!.y) < b.hy + solid!.hy - 0.001 &&
        Math.abs(b.z - solid!.z) < b.hz + solid!.hz - 0.001)).toEqual([]);

      // A player at the counter in front of it is offered the board, before and during a shift.
      const camera = new THREE.PerspectiveCamera();
      camera.position.set(centre.x, 1.65, MANAGER_BOOTH_BOUNDS.minZ - 0.5);
      camera.lookAt(centre);
      camera.updateMatrixWorld();
      const state = createInitialState(() => 0.5);
      for (const phase of ['pre_shift', 'shift'] as const) {
        state.phase = phase;
        expect(interactables.update(camera, state, LOCAL_PLAYER_ID))
          .toEqual({ id: 'job_board', prompt: '[E] Job Board', actionable: true });
      }

      const arcade = createArcadeNavigationGraph();
      arcade.forEach((node, i) => {
        for (const j of node.neighbors) expect(interactables.canWalk(node, arcade[j]), `arcade ${i} -> ${j}`).toBe(true);
      });
      const guard = createGuardNavigationGraph();
      guard.forEach((node, i) => {
        for (const j of node.neighbors) {
          expect(interactables.canWalk(node, guard[j], isGuardOpenableDoor), `guard ${i} -> ${j}`).toBe(true);
        }
      });
      for (const entry of doors.values()) {
        entry.pivot.rotation.y = entry.openAngle;
        entry.pivot.updateMatrixWorld(true);
      }
      const customer = createCustomerNavigationGraph();
      customer.forEach((node, i) => {
        for (const j of node.neighbors) {
          expect(interactables.canWalk(node, customer[j]), `customer ${i} -> ${j}`).toBe(true);
        }
      });
    } finally {
      mockDoc.restore();
    }
  });

  it('hangs a recognisable teddy plush alongside the capsules inside the claw cabinet glass', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const claw = await new AssetRegistry().instantiate('claw_machine');
      claw.updateMatrixWorld(true);
      const plush = claw.getObjectByName('claw_plush');
      expect(plush).toBeDefined();
      const meshes: THREE.Mesh[] = [];
      plush!.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
      // Body, head, two ears, snout and a hanging string at minimum.
      expect(meshes.length).toBeGreaterThanOrEqual(6);
      const bounds = new THREE.Box3().setFromObject(plush!);
      // Inside the 1.36 x 1.2 x 1.16 m glass (y 0.8..2.0), reaching up to the ceiling rail.
      expect(bounds.min.x).toBeGreaterThan(-0.66);
      expect(bounds.max.x).toBeLessThan(0.66);
      expect(bounds.min.z).toBeGreaterThan(-0.58);
      expect(bounds.max.z).toBeLessThan(0.58);
      expect(bounds.min.y).toBeGreaterThan(0.8);
      expect(bounds.max.y).toBeCloseTo(2.0, 2);
      // Clear of the gripper column (x = 0) and of every capsule, string and post in the cabinet.
      expect(bounds.min.x).toBeGreaterThan(0.06);
      const plushMeshes = new Set(meshes);
      claw.traverse(o => {
        if (!(o instanceof THREE.Mesh) || plushMeshes.has(o)) return;
        const box = new THREE.Box3().setFromObject(o);
        if (box.getSize(new THREE.Vector3()).x > 1) return; // shell, glass and marquee panels
        expect(box.intersectsBox(bounds), `${o.geometry.type} at ${o.position.toArray()}`).toBe(false);
      });
    } finally {
      mockDoc.restore();
    }
  });

  it('reports getPlayerStallState for all 10 stalls, tracking the live swinging door pivot, while doors still open and close', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { staticBoxes, doors, world } = await buildArcade();
      // Nobody looks at the screens while the doors swing.
      clearCabinetScreenUpdaters();
      const state = createInitialState();
      const settle = () => {
        for (let i = 0; i < 60; i++) world.update(0.1, state);
      };
      expect(world.getPlayerStallState({ x: -1, z: -21 })).toEqual({
        insideStall: false, doorClosed: false, restroom: null, doorId: null,
      });
      expect(world.getPlayerStallState({ x: -33, z: -10.5 })).toEqual({
        insideStall: false, doorClosed: false, restroom: 'west', doorId: null,
      });
      expect(world.getPlayerStallState({ x: -1, z: 25 })).toEqual({
        insideStall: false, doorClosed: false, restroom: 'south', doorId: null,
      });

      const physics = await PhysicsWorld.create();
      try {
        const colliders = staticBoxes.map(({ x, y, z, hx, hy, hz }) => physics.addStaticBox(x, y, z, hx, hy, hz));
        Object.assign(world, {
          physics: { setColliderEnabled: (c: { id: number }, on: boolean) => physics.setColliderEnabled(colliders[c.id - 1], on) },
        });
        for (const restroom of ['west', 'south'] as const) {
          for (let i = 0; i < 5; i++) {
            const doorId = `${restroom === 'south' ? 'south_' : ''}stall_door_${i}` as DoorInteractableId;
            const entry = doors.get(doorId);
            const door = staticBoxes[entry.collider.id - 1];
            // Into the stall is world -X for the West annex and +Z for the quarter-turned South annex.
            const inward = restroom === 'west' ? { x: -1, z: 0 } : { x: 0, z: 1 };
            const at = (depth: number, side = 0) => ({
              x: door.x + inward.x * depth + inward.z * side,
              z: door.z + inward.z * depth + inward.x * side,
            });
            const inside = at(0.44);
            expect(world.getPlayerStallState(inside), doorId).toEqual({
              insideStall: true, doorClosed: true, restroom, doorId,
            });
            // Outside the door in the annex corridor, and across the partition in the neighbour stall.
            expect(world.getPlayerStallState(at(-0.8)).insideStall, doorId).toBe(false);
            expect(world.getPlayerStallState(at(0.44, 1.9)).doorId, doorId).not.toBe(doorId);

            // Opening swings the pivot; doorClosed only returns once the door has swung shut again.
            world.toggleDoor(doorId);
            expect(world.getPlayerStallState(inside).doorClosed).toBe(false);
            settle();
            expect(Math.abs(entry.pivot.rotation.y)).toBeCloseTo(Math.PI / 2);
            physics.setPlayerPosition(inside.x, 0, inside.z);
            for (let s = 0; s < 30; s++) physics.movePlayer(new THREE.Vector3(-inward.x * 0.05, 0, -inward.z * 0.05));
            const out = physics.getPlayerPosition();
            expect(world.getPlayerStallState({ x: out.x, z: out.z }).insideStall, doorId).toBe(false);
            physics.setPlayerPosition(inside.x, 0, inside.z);

            world.toggleDoor(doorId);
            expect(world.getPlayerStallState(inside).doorClosed).toBe(false);
            world.update(0.05, state);
            expect(world.getPlayerStallState(inside).doorClosed).toBe(false);
            settle();
            expect(world.getPlayerStallState(inside).doorClosed).toBe(true);
            // A closed door keeps the player in the stall.
            for (let s = 0; s < 30; s++) physics.movePlayer(new THREE.Vector3(-inward.x * 0.05, 0, -inward.z * 0.05));
            const kept = physics.getPlayerPosition();
            expect(world.getPlayerStallState({ x: kept.x, z: kept.z }), doorId).toEqual({
              insideStall: true, doorClosed: true, restroom, doorId,
            });
          }
        }
      } finally {
        physics.dispose();
      }
    } finally {
      mockDoc.restore();
    }
  }, 15_000);
  it('builds customers and security guards from the same humanoid body: customers tintable, guards in a navy/yellow uniform with a security cap', async () => {
    const registry = new AssetRegistry();
    const customer = await registry.instantiate('customer_npc');
    const guard = await registry.instantiate('security_guard_npc');
    const describeBody = (root: THREE.Object3D) => ({
      legs: ['left_leg', 'right_leg'].map(n => root.getObjectByName(n)!.position.toArray()),
      arms: ['left_arm', 'right_arm'].map(n => root.getObjectByName(n)!.position.toArray()),
      head: root.getObjectByName('head')!.position.toArray(),
      torso: new THREE.Box3().setFromObject(root.getObjectByName('torso')!).getSize(new THREE.Vector3()).toArray(),
    });
    expect(describeBody(guard)).toEqual(describeBody(customer));
    expect(describeBody(customer).legs[0][1]).toBeCloseTo(0.72);
    expect(describeBody(customer).arms[0][1]).toBeCloseTo(1.22);
    expect(customer.userData.shirtMaterial).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect((customer.userData.shirtMaterial as THREE.MeshStandardMaterial).color.getHex()).toBe(0x3a86ff);
    expect((customer.userData.hatMaterial as THREE.MeshStandardMaterial).color.getHex()).toBe(0xff006e);

    const roles: string[] = [];
    guard.traverse(o => { if (o.userData.tintRole) roles.push(o.userData.tintRole as string); });
    expect(roles).toEqual([]);
    const cap = guard.getObjectByName('security_cap')!;
    expect(cap).toBeDefined();
    const capColors = new Set<number>();
    cap.traverse(o => {
      if (o instanceof THREE.Mesh) capColors.add((o.material as THREE.MeshStandardMaterial).color.getHex());
    });
    expect(capColors).toEqual(new Set([0x101a3a, 0xffce48]));
    // Epaulettes and flashlight ride the arm pivots so they swing with the arms.
    const rightArm = guard.getObjectByName('right_arm')!;
    expect(rightArm.getObjectByName('guard_epaulette')).toBeDefined();
    expect(rightArm.getObjectByName('guard_flashlight')).toBeDefined();
    expect(guard.getObjectByName('left_arm')!.getObjectByName('guard_epaulette')).toBeDefined();
    expect(guard.getObjectByName('guard_chest_badge')!.position.toArray()).toEqual([0.12, 1.10, 0.125]);
    expect(guard.getObjectByName('guard_belt')!.position.y).toBeCloseTo(0.74);
  });

  it('builds the Token Tap bar as one seamless U-shaped counter: abutting bodies, a single top, no z-fighting, matching colliders and a reachable bartender', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const counter = await new AssetRegistry().instantiate('bar_counter');
      counter.position.set(TOKEN_TAP_BAR_LAYOUT.counterX, 0, TOKEN_TAP_BAR_LAYOUT.counterZ);
      counter.updateMatrixWorld(true);
      const meshes: THREE.Mesh[] = [];
      counter.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
      const tops = meshes.filter(m => m.name === 'bar_counter_top');
      const bodies = meshes.filter(m => /^bar_counter_body_/.test(m.name));
      expect(tops).toHaveLength(1);
      expect(bodies.map(b => b.name).sort()).toEqual(
        ['bar_counter_body_front', 'bar_counter_body_north', 'bar_counter_body_south']);
      expect(meshes.filter(m => m.name === 'bar_counter_front_panel')).toHaveLength(1);
      expect(meshes.filter(m => m.name === 'bar_counter_footrail')).toHaveLength(1);

      const boxOf = (m: THREE.Object3D) => new THREE.Box3().setFromObject(m);
      const bodyBox = (name: string) => boxOf(bodies.find(b => b.name === name)!);
      const front = bodyBox('bar_counter_body_front');
      const north = bodyBox('bar_counter_body_north');
      const south = bodyBox('bar_counter_body_south');
      const expectBox = (b: THREE.Box3, minX: number, maxX: number, minZ: number, maxZ: number) => {
        expect(b.min.x).toBeCloseTo(minX, 3);
        expect(b.max.x).toBeCloseTo(maxX, 3);
        expect(b.min.z).toBeCloseTo(minZ, 3);
        expect(b.max.z).toBeCloseTo(maxZ, 3);
        expect(b.min.y).toBeCloseTo(0, 3);
        expect(b.max.y).toBeCloseTo(1.0, 3);
      };
      expectBox(front, -27.76, -27.04, 10.12, 13.88);
      expectBox(north, -30.8, -27.04, 9.40, 10.12);
      expectBox(south, -30.8, -27.04, 13.88, 14.60);
      const volume = (b: THREE.Box3) => {
        if (b.isEmpty()) return 0;
        const s = b.getSize(new THREE.Vector3());
        return s.x * s.y * s.z;
      };
      for (const [a, b] of [[front, north], [front, south], [north, south]]) {
        expect(volume(a.clone().intersect(b))).toBeLessThanOrEqual(1e-6);
      }
      // Each return shares a face with the front body (no gap, no overlap).
      expect(Math.abs(north.max.z - front.min.z)).toBeLessThanOrEqual(1e-4);
      expect(Math.abs(south.min.z - front.max.z)).toBeLessThanOrEqual(1e-4);

      const top = boxOf(tops[0]);
      expect(tops[0].geometry.type).toBe('ExtrudeGeometry');
      expect(top.min.x).toBeCloseTo(-30.8, 2);
      expect(top.max.x).toBeCloseTo(-26.96, 2);
      expect(top.min.z).toBeCloseTo(9.32, 2);
      expect(top.max.z).toBeCloseTo(14.68, 2);
      expect(top.min.y).toBeGreaterThanOrEqual(0.999);
      expect(top.max.y).toBeLessThanOrEqual(1.081);
      expect(top.max.y).toBeGreaterThan(1.079);
      // No other surface is coplanar with the polished top face (no z-fighting).
      for (const m of meshes) {
        if (m === tops[0]) continue;
        const b = boxOf(m);
        const insideXZ = b.max.x > top.min.x && b.min.x < top.max.x &&
          b.max.z > top.min.z && b.min.z < top.max.z;
        if (insideXZ) expect(Math.abs(b.max.y - 1.08), m.name || m.geometry.type).toBeGreaterThan(0.005);
      }

      // Built in the arcade: exactly the 3 U colliders, the old wings are gone, and the bartender is reachable.
      const { staticBoxes, interactables } = await buildArcade();
      const near = (v: number, w: number) => Math.abs(v - w) <= 0.01;
      const hasBox = (minX: number, maxX: number, minZ: number, maxZ: number) => staticBoxes.some(b =>
        near(b.x - b.hx, minX) && near(b.x + b.hx, maxX) && near(b.z - b.hz, minZ) && near(b.z + b.hz, maxZ) &&
        near(b.y, 0.55) && near(b.hy, 0.55));
      expect(hasBox(-27.76, -26.96, 10.12, 13.88)).toBe(true);
      expect(hasBox(-30.8, -26.96, 9.32, 10.12)).toBe(true);
      expect(hasBox(-30.8, -26.96, 13.88, 14.68)).toBe(true);
      for (const z of [9.78, 14.22]) {
        expect(staticBoxes.some(b => near(b.x, -29.1) && near(b.z, z))).toBe(false);
      }
      const barBoxes = staticBoxes.filter(b => b.y > 0 && b.x + b.hx > -30.85 && b.x - b.hx < -26.9 &&
        b.z + b.hz > 9.3 && b.z - b.hz < 14.7 && near(b.hy, 0.55));
      expect(barBoxes).toHaveLength(3);

      const camera = new THREE.PerspectiveCamera();
      camera.position.set(-26.6, 1.65, 12);
      camera.lookAt(TOKEN_TAP_BAR_LAYOUT.bartenderX, 1.5, TOKEN_TAP_BAR_LAYOUT.bartenderZ);
      camera.updateMatrixWorld();
      expect(interactables.update(camera, createInitialState(), LOCAL_PLAYER_ID)?.id).toBe('bartender');
    } finally {
      mockDoc.restore();
    }
  });
  it('the default layout puts every one of the 24 games on two cabinets, and two different ones on a third', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables, cabinetAnchors } = await buildArcade();
      const bySlot = Array.from({ length: TOTAL_ARCADE_CABINET_SLOTS }, (_, slot) => interactables.getSlotMachineId(`cabinet_${slot}`));
      expect(cabinetAnchors.map((anchor) => anchor.machineId)).toEqual(bySlot);
      expect(ALL_MACHINE_IDS).toHaveLength(24);
      expect(new Set(bySlot.slice(48)).size).toBe(2);
      for (const id of ALL_MACHINE_IDS) {
        expect(bySlot.slice(0, 48).filter((machineId) => machineId === id), id).toHaveLength(2);
      }
    } finally {
      mockDoc.restore();
    }
  });

  it('customer restroom nav: every edge passes canWalk with all restroom doors open; closed stall and outer doors block S_k -> T_k and the entry', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables, doors, cabinetAnchors } = await buildArcade();
      expect(cabinetAnchors).toHaveLength(TOTAL_ARCADE_CABINET_SLOTS);
      const graph = createCustomerNavigationGraph();
      const setDoor = (id: string, open: boolean) => {
        const entry = doors.get(id);
        entry.pivot.rotation.y = open ? entry.openAngle : entry.closedAngle;
        entry.pivot.updateMatrixWorld(true);
      };
      for (const id of doors.keys()) setDoor(id, true);
      graph.forEach((node, i) => {
        for (const j of node.neighbors) {
          if (j < i) continue;
          expect(interactables.canWalk(node, graph[j]), `edge ${i} -> ${j}`).toBe(true);
        }
      });

      const t2 = graph.findIndex(n => n.stallId === 'stall_door_2');
      const s2 = graph[t2].neighbors[0];
      setDoor('stall_door_2', false);
      expect(interactables.canWalk(graph[s2], graph[t2])).toBe(false);
      for (const k of [0, 1, 2, 3, 4]) {
        for (const prefix of ['', 'south_']) {
          const id = `${prefix}stall_door_${k}`;
          setDoor(id, false);
          const t = graph.findIndex(n => n.stallId === id);
          expect(interactables.canWalk(graph[graph[t].neighbors[0]], graph[t]), id).toBe(false);
        }
      }

      const westE = graph[26].neighbors.find(j => j >= 37)!;
      const southE = graph[15].neighbors.find(j => j >= 37)!;
      setDoor('restroom_door', false);
      expect(interactables.canWalk(graph[26], graph[westE])).toBe(false);
      setDoor('south_restroom_door', false);
      expect(interactables.canWalk(graph[15], graph[southE])).toBe(false);

      // Routes snap to the nearest node: no cabinet spot is nearer a restroom node than an arcade one.
      for (const anchor of cabinetAnchors) {
        let best = 0;
        graph.forEach((n, i) => {
          const d = Math.hypot(n.x - anchor.position.x, n.z - anchor.position.z);
          if (d < Math.hypot(graph[best].x - anchor.position.x, graph[best].z - anchor.position.z)) best = i;
        });
        expect(graph[best].zone, anchor.slotId).toBeUndefined();
        // A customer playing a cabinet never holds an outer restroom door open.
        expect(Math.hypot(anchor.position.x + 31.0, anchor.position.z + 10.5), anchor.slotId).toBeGreaterThan(2.0);
        expect(Math.hypot(anchor.position.x + 1.0, anchor.position.z - 23.0), anchor.slotId).toBeGreaterThan(2.0);
      }
    } finally {
      mockDoc.restore();
    }
  });

  it('a locked stall ignores toggles, keeps its collider on, reports Stall Occupied, and unlocks', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables, doors, world } = await buildArcade();
      const physics = (world as unknown as { physics: { setColliderEnabled: ReturnType<typeof vi.fn> } }).physics;
      const entry = doors.get('stall_door_1');
      world.toggleDoor('stall_door_1');
      expect(world.getDoorOpenStates().stall_door_1).toBe(true);
      world.setStallDoorState('stall_door_1', false, true);
      expect(physics.setColliderEnabled).toHaveBeenLastCalledWith(entry.collider, true);
      expect(world.isDoorLocked('stall_door_1')).toBe(true);
      expect([...world.getLockedDoors()]).toEqual(['stall_door_1']);
      physics.setColliderEnabled.mockClear();
      expect(world.toggleDoor('stall_door_1')).toBe(false);
      expect(world.getDoorOpenStates().stall_door_1).toBe(false);
      expect(physics.setColliderEnabled).not.toHaveBeenCalledWith(entry.collider, false);

      // ArcadeWorld.update forwards the locked set to the interactables context.
      Object.assign(world, { cameraOverride: false });
      world.update(0.016, createInitialState());
      const stubUpdate = (world as unknown as { interactables: { update: ReturnType<typeof vi.fn> } }).interactables.update;
      expect(stubUpdate.mock.calls.at(-1)?.[3]?.lockedDoors?.has('stall_door_1')).toBe(true);

      // The real prompt on the door leaf.
      const center = world.getStallDoorCenter('stall_door_1');
      expect(center.x).toBeCloseTo(-35.93, 5);
      expect(center.z).toBeCloseTo(-12.9, 5);
      const camera = new THREE.PerspectiveCamera();
      camera.position.set(center.x + 1.3, 1.5, center.z);
      camera.lookAt(center.x, 1.2, center.z);
      camera.updateMatrixWorld();
      entry.pivot.rotation.y = entry.closedAngle;
      entry.pivot.updateMatrixWorld(true);
      const state = createInitialState();
      expect(interactables.update(camera, state, LOCAL_PLAYER_ID, {
        doorOpenStates: world.getDoorOpenStates(), lockedDoors: world.getLockedDoors(),
      })).toEqual({ id: 'stall_door_1', prompt: 'Stall Occupied', actionable: false });
      expect(interactables.update(camera, state, LOCAL_PLAYER_ID, {
        doorOpenStates: world.getDoorOpenStates(), lockedDoors: new Set(),
      })?.prompt).toBe('[E] Open Stall Door');

      world.setStallDoorState('stall_door_1', true, false);
      expect(physics.setColliderEnabled).toHaveBeenLastCalledWith(entry.collider, false);
      expect(world.isDoorLocked('stall_door_1')).toBe(false);
      expect(world.getLockedDoors().size).toBe(0);
      expect(world.toggleDoor('stall_door_1')).toBe(false);

      const south = world.getStallDoorCenter('south_stall_door_3');
      expect(south.x).toBeCloseTo(-9.1 + 9.5, 5);
      expect(south.z).toBeCloseTo(-8 + 35.93, 5);
    } finally {
      mockDoc.restore();
    }
  });

  it('updateOuterDoorTraffic: a guard in the doorway holds an open outer door but never opens a closed one', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { world } = await buildArcade();
      const far = { x: 0, z: 0 };
      const open = () => world.getDoorOpenStates().restroom_door;
      const guardInDoorway = { x: -30.5, z: -10.5 };

      // A guard alone in the doorway never opens the closed door.
      world.updateOuterDoorTraffic([], far, [guardInDoorway]);
      expect(open()).toBe(false);

      // A customer opens it; once the customer leaves, the guard in the swing keeps it open.
      world.updateOuterDoorTraffic([{ x: -30, z: -10.5 }], far, []);
      expect(open()).toBe(true);
      world.updateOuterDoorTraffic([{ x: -20, z: -10.5 }], far, [guardInDoorway]);
      expect(open()).toBe(true);
      // A guard further than 1.2 m from the doorway centre does not hold it.
      world.updateOuterDoorTraffic([], far, [{ x: -28.5, z: -10.5 }]);
      expect(open()).toBe(false);
    } finally {
      mockDoc.restore();
    }
  });

  it('updateOuterDoorTraffic opens the outer door for a nearby customer, closes it after, never on the player, and respects a player-opened door', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { doors, world } = await buildArcade();
      const physics = (world as unknown as { physics: { setColliderEnabled: ReturnType<typeof vi.fn> } }).physics;
      const entry = doors.get('restroom_door');
      const southEntry = doors.get('south_restroom_door');
      const far = { x: 0, z: 0 };
      const open = () => world.getDoorOpenStates().restroom_door;

      world.updateOuterDoorTraffic([{ x: -29.5, z: -10.5 }], far);
      expect(open()).toBe(true);
      expect(world.getDoorOpenStates().south_restroom_door).toBe(false);
      expect(physics.setColliderEnabled).toHaveBeenLastCalledWith(entry.collider, false);
      physics.setColliderEnabled.mockClear();
      world.updateOuterDoorTraffic([{ x: -29.6, z: -10.5 }], far);
      expect(physics.setColliderEnabled).not.toHaveBeenCalled(); // only on change

      world.updateOuterDoorTraffic([{ x: -20, z: -10.5 }], far);
      expect(open()).toBe(false);
      expect(physics.setColliderEnabled).toHaveBeenLastCalledWith(entry.collider, true);

      // The player in the swing keeps an NPC-opened door open until they step clear.
      world.updateOuterDoorTraffic([{ x: -30, z: -10.5 }], far);
      expect(open()).toBe(true);
      const inSwing = { x: -31.0, z: -9.5 };
      world.updateOuterDoorTraffic([], inSwing);
      expect(open()).toBe(true);
      world.updateOuterDoorTraffic([], { x: -30.5, z: -10.5 });
      expect(open()).toBe(true);
      world.updateOuterDoorTraffic([], far);
      expect(open()).toBe(false);
      // ...but standing in the swing never opens a closed door.
      world.updateOuterDoorTraffic([], inSwing);
      expect(open()).toBe(false);

      // A player-opened door stays open with no traffic; the player can close it again.
      expect(world.toggleDoor('restroom_door')).toBe(true);
      world.updateOuterDoorTraffic([], far);
      expect(open()).toBe(true);
      expect(world.toggleDoor('restroom_door')).toBe(false);
      world.updateOuterDoorTraffic([], far);
      expect(open()).toBe(false);
      expect(physics.setColliderEnabled).toHaveBeenLastCalledWith(entry.collider, true);

      // Pressing E on a door a customer holds open means "close": it shuts once they leave.
      world.updateOuterDoorTraffic([{ x: -30, z: -10.5 }], far);
      expect(open()).toBe(true);
      expect(world.toggleDoor('restroom_door')).toBe(true); // still held by the customer
      world.updateOuterDoorTraffic([{ x: -20, z: -10.5 }], far);
      expect(open()).toBe(false);

      // A manual close never drops the collider onto a player standing in the swing.
      const stubPhysics = world as unknown as { physics: { getPlayerPosition: ReturnType<typeof vi.fn> } };
      expect(world.toggleDoor('restroom_door')).toBe(true);
      stubPhysics.physics.getPlayerPosition.mockReturnValue(new THREE.Vector3(-31.0, 0, -10.0));
      physics.setColliderEnabled.mockClear();
      expect(world.toggleDoor('restroom_door')).toBe(true);
      expect(physics.setColliderEnabled).not.toHaveBeenCalledWith(entry.collider, true);
      world.updateOuterDoorTraffic([], { x: -31.0, z: -10.0 });
      expect(open()).toBe(true);
      world.updateOuterDoorTraffic([], far); // stepped clear: the close completes
      expect(open()).toBe(false);
      stubPhysics.physics.getPlayerPosition.mockReturnValue(new THREE.Vector3(0, 0, 0));

      // South doorway centre is (-1.0, 23.0).
      world.updateOuterDoorTraffic([{ x: -1.0, z: 21.5 }], far);
      expect(world.getDoorOpenStates().south_restroom_door).toBe(true);
      expect(open()).toBe(false);
      expect(physics.setColliderEnabled).toHaveBeenLastCalledWith(southEntry.collider, false);
      world.updateOuterDoorTraffic([{ x: -1.0, z: 20.5 }], far);
      expect(world.getDoorOpenStates().south_restroom_door).toBe(false);
    } finally {
      mockDoc.restore();
    }
  });

  it('V3A guard nav: 151 nodes with restroom common areas, the V3B2 closet, the V3C employee room, the V3C2 security room, the V4B employee restroom, the V4E casino restroom and staff wing, the V5D vault, the V7 stairs, basement and West lobby, no stall interiors, every edge walkable through openable doors, and blockingDoors names the closed outer door', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables } = await buildArcade();
      const guard = createGuardNavigationGraph();
      const arcade = createArcadeNavigationGraph();
      const customer = createCustomerNavigationGraph();
      // 37 arcade + 12 restroom common-area nodes + the maintenance closet's 2 (V3B2)
      // + the employee room's 2 (V3C) + the security room's 3 (V3C2) + the employee restroom's 2 (V4B)
      // + the casino restroom's 5 and the staff wing's 7 (V4E) + the vault's 3 (V5D)
      // + the South stairs' 4, the basement's 18, the West stairs' 4, the vault side's 10, the storage hall's 19
      // and the Break Room's at its door to the staff hallway (V7) + the casino's 16 upstairs (V8)
      // + the food court's middle aisle's 6 (V9).
      // The staff wing's last is before its West door, in the West wing.
      expect(guard).toHaveLength(151);
      expect(guard.some(n => 'stallId' in n)).toBe(false);
      for (let i = 0; i < 37; i++) {
        expect(guard[i].x).toBe(arcade[i].x);
        expect(guard[i].z).toBe(arcade[i].z);
        expect(guard[i].zone).toBeUndefined();
      }
      // Every customer common-area restroom node is a guard node with its zone tag.
      const common = customer.slice(37).filter(n => n.zone && !n.stallId);
      expect(common).toHaveLength(17);
      expect([...guard.slice(37, 49), ...guard.slice(58, 63)].map(n => [n.x, n.z, n.zone])).toEqual(common.map(n => [n.x, n.z, n.zone]));
      expect(guard.slice(49, 53).every(n => n.zone === undefined && n.z < -21)).toBe(true);
      expect(guard.slice(53, 56).every(n => n.zone === undefined && n.x > 11 && n.z < -17)).toBe(true);
      expect(guard.slice(56, 58).every(n => n.zone === undefined && n.x < -12 && n.z < -25)).toBe(true);
      expect(guard.slice(63, 70).every(n => n.zone === undefined && n.x < -19 && n.z < -21)).toBe(true);
      // Before the door of the stairs to the vault, and downstairs before the vault's own and in it.
      expect(guard.slice(70, 73).map(n => [n.x, n.z, n.floor, n.zone])).toEqual([[27.6, -2, undefined, undefined], [29.8, 6.5, -1, undefined], [32.9, 6.5, -1, undefined]]);
      // Eight upstairs aisle nodes, then the two paths up from the East corridor.
      expect(guard.slice(129, 145).map(floorOf)).toEqual([...Array(8).fill(1), 0, 1, 1, 1, 0, 1, 1, 1]);
      expect(guard.slice(145).every(n => n.passing && floorOf(n) === 0)).toBe(true);
      expect(guard.slice(73, 129).map(n => n.floor ?? 0)).toEqual([0, 0, 0, ...Array.from({ length: 19 }, () => -1), 0, 0, 0, -1, 0, 0, -1, -1, -1, -1, 0, 0, 0, 0, ...Array.from({ length: 19 }, () => -1), 0]);
      expect(guard.slice(0, 71).every(n => n.floor === undefined)).toBe(true);
      expect(guard.filter(n => n.zone === 'west_restroom')).toHaveLength(6);
      expect(guard.filter(n => n.zone === 'south_restroom')).toHaveLength(6);
      expect(guard.filter(n => n.zone === 'casino_restroom')).toHaveLength(5);
      guard.forEach((n, i) => {
        for (const j of n.neighbors) {
          expect(j, `${i} -> ${j}`).toBeGreaterThanOrEqual(0);
          expect(j, `${i} -> ${j}`).toBeLessThan(guard.length);
          expect(guard[j].neighbors, `${i} <-> ${j}`).toContain(i);
        }
      });
      // Doors are closed as built: guards may plan through the outer doors.
      guard.forEach((node, i) => {
        for (const j of node.neighbors) {
          if (j < i) continue;
          expect(interactables.canWalk(node, guard[j], isGuardOpenableDoor), `edge ${i} -> ${j}`).toBe(true);
        }
      });
      const westE = guard[26].neighbors.find(j => j >= 37)!;
      const southE = guard[15].neighbors.find(j => j >= 37)!;
      expect(guard[westE]).toMatchObject({ x: -32.2, z: -10.5, zone: 'west_restroom' });
      expect(guard[southE].zone).toBe('south_restroom');
      expect(interactables.canWalk(guard[26], guard[westE])).toBe(false);
      expect(interactables.canWalk(guard[15], guard[southE])).toBe(false);
      expect(interactables.blockingDoors(guard[26], guard[westE])).toEqual(['restroom_door']);
      expect(interactables.blockingDoors(guard[15], guard[southE])).toEqual(['south_restroom_door']);
      expect(interactables.blockingDoors(guard[26], guard[17])).toEqual([]);
      // Stall doors are never openable by guards.
      expect(isGuardOpenableDoor('restroom_door')).toBe(true);
      expect(isGuardOpenableDoor('south_restroom_door')).toBe(true);
      for (const k of [0, 1, 2, 3, 4] as const) {
        expect(isGuardOpenableDoor(`stall_door_${k}`)).toBe(false);
        expect(isGuardOpenableDoor(`south_stall_door_${k}`)).toBe(false);
      }
      // A closed stall still blocks a guard's plan into it.
      const t2 = customer.find(n => n.stallId === 'stall_door_2')!;
      const s2 = customer[t2.neighbors[0]];
      expect(interactables.canWalk(s2, t2, isGuardOpenableDoor)).toBe(false);
    } finally {
      mockDoc.restore();
    }
  });

  it('V3A openDoorForGuard opens outer doors only; a guard-opened door closes once no guard, customer or player is near', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { doors, world } = await buildArcade();
      const physics = (world as unknown as { physics: { setColliderEnabled: ReturnType<typeof vi.fn> } }).physics;
      const stall = doors.get('stall_door_2');
      const entry = doors.get('restroom_door');
      const open = () => world.getDoorOpenStates().restroom_door;
      const far = { x: 0, z: 0 };

      expect(world.openDoorForGuard('stall_door_2')).toBe(false);
      expect(world.getDoorOpenStates().stall_door_2).toBe(false);
      expect(physics.setColliderEnabled).not.toHaveBeenCalledWith(stall.collider, false);
      expect(world.openDoorForGuard('south_stall_door_0')).toBe(false);
      expect(physics.setColliderEnabled).not.toHaveBeenCalled();

      expect(world.openDoorForGuard('restroom_door')).toBe(true);
      expect(open()).toBe(true);
      expect(physics.setColliderEnabled).toHaveBeenLastCalledWith(entry.collider, false);
      expect(world.getDoorOpenStates().south_restroom_door).toBe(false);

      // A guard 1.5 m from the doorway centre keeps it open.
      world.updateOuterDoorTraffic([], far, [{ x: -29.5, z: -10.5 }]);
      expect(open()).toBe(true);
      // The guard leaves and nobody is near: it closes.
      world.updateOuterDoorTraffic([], far, [{ x: -20, z: -10.5 }]);
      expect(open()).toBe(false);
      expect(physics.setColliderEnabled).toHaveBeenLastCalledWith(entry.collider, true);

      // The player 1.0 m from the doorway: the guard-opened door never closes on them.
      expect(world.openDoorForGuard('restroom_door')).toBe(true);
      const nearPlayer = { x: -30.0, z: -10.5 };
      world.updateOuterDoorTraffic([], nearPlayer, [{ x: -20, z: -10.5 }]);
      expect(open()).toBe(true);
      world.updateOuterDoorTraffic([], nearPlayer, []);
      expect(open()).toBe(true);
      // ...nor on a guard in the swing or a customer passing through.
      world.updateOuterDoorTraffic([], far, [{ x: -31.5, z: -10.5 }]);
      expect(open()).toBe(true);
      world.updateOuterDoorTraffic([{ x: -32.5, z: -10.5 }], far, []);
      expect(open()).toBe(true);
      world.updateOuterDoorTraffic([], far, []);
      expect(open()).toBe(false);

      // While a guard holds it open, pressing E cannot slam it on them.
      expect(world.openDoorForGuard('restroom_door')).toBe(true);
      world.updateOuterDoorTraffic([], far, [{ x: -29.5, z: -10.5 }]);
      expect(world.toggleDoor('restroom_door')).toBe(true);
    } finally {
      mockDoc.restore();
    }
  });

  it('V3A a closed stall door blocks line of sight from the spine node into the stall', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables, doors } = await buildArcade();
      const customer = createCustomerNavigationGraph();
      const t2 = customer.find(n => n.stallId === 'stall_door_2')!;
      const s2 = customer[t2.neighbors[0]];
      const from = new THREE.Vector3(s2.x, 1.65, s2.z);
      const to = new THREE.Vector3(t2.x, 1.65, t2.z);
      expect(interactables.hasLineOfSight(from, to)).toBe(false);
      const entry = doors.get('stall_door_2');
      entry.pivot.rotation.y = entry.openAngle;
      entry.pivot.updateMatrixWorld(true);
      expect(interactables.hasLineOfSight(from, to)).toBe(true);
    } finally {
      mockDoc.restore();
    }
  });

  it('V3A TVs: 5 ceiling-hung pairs (V3C2) and 2 wall arms give 12 screens high above the floor, solid and occluding, clear of fixtures, trusses, cabinets and every nav edge', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { staticBoxes, interactables, doors, scene } = await buildArcade();
      expect(ARCADE_TV_MOUNTS.filter(m => m.kind === 'ceiling_pair')).toHaveLength(5);
      expect(ARCADE_TV_MOUNTS.filter(m => m.kind === 'wall_arm')).toHaveLength(2);
      const poses = ARCADE_TV_MOUNTS.flatMap(m => tvMountScreens(m));
      expect(poses).toHaveLength(12);
      const occluders = (interactables as unknown as { occluders: Set<THREE.Object3D> }).occluders;
      const mounts = ARCADE_TV_MOUNTS.map(m => scene.getObjectByName(m.id) as THREE.Group);
      const tvParts = new Set<THREE.Object3D>();
      mounts.forEach((g, i) => {
        expect(g, ARCADE_TV_MOUNTS[i].id).toBeInstanceOf(THREE.Group);
        expect(occluders.has(g), ARCADE_TV_MOUNTS[i].id).toBe(true);
        g.traverse(o => tvParts.add(o));
      });
      // Pair poles reach the ceiling.
      for (const [i, m] of ARCADE_TV_MOUNTS.entries()) {
        if (m.kind !== 'ceiling_pair') continue;
        expect(m.screenY).toBeCloseTo(3.1);
        const pole = new THREE.Box3().setFromObject(mounts[i].getObjectByName('tv_pole')!);
        expect(pole.max.y, m.id).toBeCloseTo(ROOM_HEIGHT, 3);
      }

      const screens = Array.from({ length: 12 }, (_, i) => scene.getObjectByName(`tv_${i}`)!);
      const screenBoxes: THREE.Box3[] = [];
      screens.forEach((screen, i) => {
        expect(screen, `tv_${i}`).toBeDefined();
        expect(tvParts.has(screen), `tv_${i} belongs to a mount`).toBe(true);
        const box = new THREE.Box3().setFromObject(screen);
        screenBoxes.push(box);
        expect(box.min.y, `tv_${i}`).toBeGreaterThanOrEqual(2.55);

        // One axis-aligned static box over the 1.58 x 0.93 x 0.06 bezel (tilt ignored).
        const pose = poses[i];
        const world = screen.getWorldPosition(new THREE.Vector3());
        expect(world.distanceTo(new THREE.Vector3(pose.x, pose.y, pose.z)), `tv_${i}`).toBeLessThan(1e-6);
        const sideways = Math.abs(Math.sin(pose.rotY)) > 0.5;
        const near = (a: number, b: number) => Math.abs(a - b) <= 0.03;
        const matches = staticBoxes.filter(b => near(b.x, pose.x) && near(b.y, pose.y) && near(b.z, pose.z) &&
          near(b.hx, sideways ? 0.03 : 0.79) && near(b.hy, 0.465) && near(b.hz, sideways ? 0.79 : 0.03));
        expect(matches, `tv_${i}`).toHaveLength(1);
        const tvSolid = matches[0];
        const overlaps = staticBoxes.filter(b => b !== tvSolid &&
          Math.abs(b.x - tvSolid.x) < b.hx + tvSolid.hx - 0.005 &&
          Math.abs(b.y - tvSolid.y) < b.hy + tvSolid.hy - 0.005 &&
          Math.abs(b.z - tvSolid.z) < b.hz + tvSolid.hz - 0.005);
        expect(overlaps, `tv_${i}`).toEqual([]);
      });

      const fixtureAt = (x: number, y: number, z: number) => {
        let found: THREE.Object3D | undefined;
        scene.traverse(o => {
          if (!found && o instanceof THREE.Mesh && o.position.distanceTo(new THREE.Vector3(x, y, z)) < 0.01) found = o;
        });
        expect(found, `fixture at ${x},${y},${z}`).toBeDefined();
        return new THREE.Box3().setFromObject(found!);
      };
      const fixtures = [
        fixtureAt(-1.0, 4.05, -13.28), // quota board
        fixtureAt(-30.78, 3.45, 12.0), // bar menu board
        fixtureAt(13.0, 4.05, 0.0), // Grand Lucky Lounge sign
        fixtureAt(-15.0, 4.0, 12.0), // Token Tap sign
        fixtureAt(-1.0, ROOM_HEIGHT - 0.14, -9.2), // trusses
        fixtureAt(-1.0, ROOM_HEIGHT - 0.14, 8.8),
        fixtureAt(-23.0, ROOM_HEIGHT - 0.14, -10.2),
      ];
      // ...and every other mesh in the arcade: cabinets, signs, trims, pillars, walls, props.
      scene.traverse(o => {
        if (!(o instanceof THREE.Mesh) || tvParts.has(o)) return;
        // The food court batches distant trim into single meshes. Measure each triangle
        // in those batches so the empty space between pieces stays clear.
        if (o.parent?.name === 'food_court' && o.geometry.index && o.geometry.index.count > 36) {
          const { index, attributes } = o.geometry;
          const point = (i: number) => new THREE.Vector3().fromBufferAttribute(attributes.position, index.getX(i)).applyMatrix4(o.matrixWorld);
          for (let i = 0; i < index.count; i += 3) {
            fixtures.push(new THREE.Box3().setFromPoints([point(i), point(i + 1), point(i + 2)]));
          }
        } else fixtures.push(new THREE.Box3().setFromObject(o));
      });
      screenBoxes.forEach((box, i) => {
        const inner = box.clone().expandByScalar(-0.005);
        const hits = fixtures.filter(f => f.intersectsBox(inner));
        expect(hits.map(h => [h.min.toArray(), h.max.toArray()]), `tv_${i}`).toEqual([]);
      });
      // Mount hardware (poles, canopies, yokes, links, wall plates, arms) clears the
      // trusses and every other fixture too; a 5 mm inset ignores the ceiling and
      // wall contacts where the canopy and plates sit flush.
      const screenUnits = new Set<THREE.Object3D>();
      for (const s of screens) s.traverse(o => screenUnits.add(o));
      mounts.forEach((g, i) => {
        for (const part of g.children) {
          if (screenUnits.has(part) || !(part instanceof THREE.Mesh)) continue;
          const inner = new THREE.Box3().setFromObject(part).expandByScalar(-0.005);
          const hits = fixtures.filter(f => f.intersectsBox(inner));
          expect(hits.map(h => [h.min.toArray(), h.max.toArray()]), `${ARCADE_TV_MOUNTS[i].id} ${part.name}`)
            .toEqual([]);
        }
      });
      // Each wall plate stands in front of its wall: never inside a solid, yet touching one.
      const wallMounts = ARCADE_TV_MOUNTS.flatMap((m, i) => (m.kind === 'wall_arm' ? [mounts[i]] : []));
      expect(wallMounts).toHaveLength(2);
      const solidBox = (b: typeof staticBoxes[number]) => new THREE.Box3(
        new THREE.Vector3(b.x - b.hx, b.y - b.hy, b.z - b.hz), new THREE.Vector3(b.x + b.hx, b.y + b.hy, b.z + b.hz));
      const solids = staticBoxes.map(solidBox);
      for (const g of wallMounts) {
        const plate = new THREE.Box3().setFromObject(g.getObjectByName('tv_wall_plate')!);
        expect(solids.filter(s => s.intersectsBox(plate.clone().expandByScalar(-0.001))), `${g.name} plate inside a wall`)
          .toEqual([]);
        expect(solids.some(s => s.intersectsBox(plate.clone().expandByScalar(0.005))), `${g.name} plate on its wall`)
          .toBe(true);
      }
      // Mounts never intersect one another.
      const mountBoxes = mounts.map(g => new THREE.Box3().setFromObject(g));
      mountBoxes.forEach((box, i) => mountBoxes.forEach((other, j) => {
        if (j > i) expect(other.intersectsBox(box), `${ARCADE_TV_MOUNTS[i].id} vs ${ARCADE_TV_MOUNTS[j].id}`).toBe(false);
      }));

      // No nav edge is blocked: the arcade and guard graphs as built (guards open outer doors),
      // then the customer graph with every door open.
      const arcade = createArcadeNavigationGraph();
      arcade.forEach((node, i) => {
        for (const j of node.neighbors) expect(interactables.canWalk(node, arcade[j]), `arcade ${i} -> ${j}`).toBe(true);
      });
      const guard = createGuardNavigationGraph();
      guard.forEach((node, i) => {
        for (const j of node.neighbors) {
          expect(interactables.canWalk(node, guard[j], isGuardOpenableDoor), `guard ${i} -> ${j}`).toBe(true);
        }
      });
      for (const entry of doors.values()) {
        entry.pivot.rotation.y = entry.openAngle;
        entry.pivot.updateMatrixWorld(true);
      }
      const customer = createCustomerNavigationGraph();
      customer.forEach((node, i) => {
        for (const j of node.neighbors) expect(interactables.canWalk(node, customer[j]), `customer ${i} -> ${j}`).toBe(true);
      });
    } finally {
      mockDoc.restore();
    }
  });

  it('V3A getCasinoSeatSpots: 34 unique spots (24 seats at their seat objects facing the table, 10 stands), all registered, each reachable from the nearest lounge node via approach and entry', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables, register, world } = await buildArcade();
      const spots = world.getCasinoSeatSpots();
      expect(spots).toHaveLength(34);
      expect(new Set(spots.map(s => s.id)).size).toBe(34);
      expect(spots.filter(s => s.kind === 'seat')).toHaveLength(24);
      expect(spots.filter(s => s.kind === 'stand')).toHaveLength(10);
      const seatIds = [
        ...[0, 1, 2].map(i => `blackjack_seat_${i}`), ...[0, 1, 2].map(i => `blackjack_1_seat_${i}`),
        ...[0, 1, 2].map(i => `baccarat_seat_${i}`), ...[0, 1, 2, 3, 4, 5].map(i => `roulette_seat_${i}`),
        ...[0, 1, 2].map(i => `dice_seat_${i}`), ...[0, 1, 2].map(i => `casino_war_seat_${i}`),
        ...[0, 1, 2].map(i => `monte_seat_${i}`),
      ];
      const standIds = [...[0, 1, 2, 3, 4, 5, 6, 7].map(i => `slots_${i}`), 'plinko_0', 'plinko_1'];
      expect(spots.filter(s => s.kind === 'seat').map(s => s.id).sort()).toEqual([...seatIds].sort());
      expect(spots.filter(s => s.kind === 'stand').map(s => s.id).sort()).toEqual([...standIds].sort());
      expect(spots.some(s => s.id === 'money_wheel' || s.id === 'scratch_kiosk')).toBe(false);

      const registered = new Map(register.mock.calls.map(([id, object]) => [id as string, object]));
      const objects = (interactables as unknown as { objects: Map<string, THREE.Object3D> }).objects;
      const loungeNodes = createCustomerNavigationGraph().filter(n => n.floor === 1 && n.x > 17);
      for (const spot of spots) {
        expect(spot.interactableId, spot.id).toBe(spot.id);
        expect(registered.has(spot.interactableId), spot.id).toBe(true);
        const object = objects.get(spot.interactableId)!;
        if (spot.kind === 'seat') {
          const p = object.getWorldPosition(new THREE.Vector3());
          expect(spot.x, spot.id).toBeCloseTo(p.x, 6);
          expect(spot.z, spot.id).toBeCloseTo(p.z, 6);
          // Faces the table centre (x = 23 for every lounge table).
          const facing = { x: Math.sin(spot.yaw), z: Math.cos(spot.yaw) };
          const table = object.parent!.getWorldPosition(new THREE.Vector3());
          const toTable = { x: table.x - spot.x, z: table.z - spot.z };
          const len = Math.hypot(toTable.x, toTable.z);
          expect(facing.x * toTable.x / len + facing.z * toTable.z / len, spot.id).toBeCloseTo(1, 6);
          // Frank's side table stands on the East aisle by the last two Monte seats.
          const besideFrank = spot.id === 'monte_seat_1' || spot.id === 'monte_seat_2';
          expect(spot.approach.x, spot.id).toBe(besideFrank ? 25.4 : spot.x < 23 - 1e-6 ? 20.95 : 26);
          expect(spot.entry.x, spot.id).toBeCloseTo(spot.x, 6);
          expect(spot.entry.z, spot.id).toBeCloseTo(spot.approach.z, 6);
        } else if (spot.id.startsWith('slots_')) {
          expect(spot.x).toBe(27.3);
          expect(spot.yaw).toBeCloseTo(Math.PI / 2, 6);
          expect(spot.approach).toEqual({ x: 26, z: spot.z });
          expect(spot.entry).toEqual(spot.approach);
        } else {
          expect(spot.x).toBe(18.9);
          expect(spot.z).toBe(spot.id === 'plinko_0' ? 7 : 10);
          expect(spot.yaw).toBeCloseTo(-Math.PI / 2, 6);
          expect(spot.approach).toEqual({ x: 20.95, z: spot.z });
        }

        const d = (n: { x: number; z: number }) => Math.hypot(n.x - spot.approach.x, n.z - spot.approach.z);
        const nearest = loungeNodes.reduce((best, n) => (d(n) < d(best) ? n : best));
        const approach = { ...spot.approach, floor: spot.floor };
        const entry = { ...spot.entry, floor: spot.floor };
        expect(interactables.canWalk(nearest, approach), `${spot.id} node -> approach`).toBe(true);
        expect(interactables.canWalk(approach, entry), `${spot.id} approach -> entry`).toBe(true);
        // The last step ends on the seat itself: lift that stool out (the seat object
        // and any stool leg beneath it) so only neighbouring props are tested.
        const own = spot.kind === 'seat'
          ? [object, ...object.parent!.children.filter(c => c !== object && c instanceof THREE.Mesh &&
            Math.hypot(c.getWorldPosition(new THREE.Vector3()).x - spot.x,
              c.getWorldPosition(new THREE.Vector3()).z - spot.z) < 0.05)]
          : [];
        const parents = own.map(o => o.parent!);
        own.forEach(o => o.removeFromParent());
        try {
          expect(interactables.canWalk(entry, spot), `${spot.id} entry -> spot`).toBe(true);
        } finally {
          own.forEach((o, i) => parents[i].add(o));
        }
      }
    } finally {
      mockDoc.restore();
    }
  });

  it('V3A Seat Taken: a taken blackjack_seat_1 is shown as Seat Taken and not actionable, while roulette_bet_red stays bettable; ArcadeWorld forwards takenSeats', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables, world } = await buildArcade();
      const state = { ...withCash(createInitialState(), 1000), phase: 'shift' as const };
      const seat = (interactables as unknown as { objects: Map<string, THREE.Object3D> }).objects
        .get('blackjack_seat_1')!;
      const p = seat.getWorldPosition(new THREE.Vector3());
      const camera = new THREE.PerspectiveCamera();
      camera.position.set(p.x, FLOOR_Y[1] + 1.6, p.z + 1.4);
      camera.lookAt(p.x, FLOOR_Y[1] + 0.6, p.z);
      camera.updateMatrixWorld();
      const free = interactables.update(camera, state, LOCAL_PLAYER_ID, { takenSeats: new Set() });
      expect(free?.id).toBe('blackjack_seat_1');
      expect(free?.actionable).toBe(true);
      const allTaken = new Set(world.getCasinoSeatSpots().map(s => s.id));
      expect(interactables.update(camera, state, LOCAL_PLAYER_ID, { takenSeats: allTaken }))
        .toEqual({ id: 'blackjack_seat_1', prompt: 'Seat Taken', actionable: false });

      // Walk-up felt bets are never seats: still usable with every seat taken.
      const betMgr = new InteractableManager();
      betMgr.register('roulette_bet_red', createTargetMeshAtOrigin());
      expect(allTaken.has('roulette_bet_red')).toBe(false);
      const bet = betMgr.update(createCameraLookingAtOrigin(), state, LOCAL_PLAYER_ID, { takenSeats: allTaken });
      expect(bet?.prompt).toBe('[E] Bet $0.50 on RED (1:1)');
      expect(bet?.actionable).toBe(true);

      Object.assign(world, { cameraOverride: false });
      world.update(0.016, createInitialState(), { takenSeats: new Set(['slots_2']) });
      const stubUpdate = (world as unknown as { interactables: { update: ReturnType<typeof vi.fn> } }).interactables.update;
      expect(stubUpdate.mock.calls.at(-1)?.[3]?.takenSeats?.has('slots_2')).toBe(true);
    } finally {
      mockDoc.restore();
    }
  });

  const solidDistance = (b: { x: number; z: number; hx: number; hz: number }, x: number, z: number) =>
    Math.hypot(Math.max(Math.abs(x - b.x) - b.hx, 0), Math.max(Math.abs(z - b.z) - b.hz, 0));

  const shiftJobs = (list: Array<[ShiftJob['type'], number, Partial<ShiftJob>?]>): ShiftJobsState => ({
    list: list.map(([type, target, patch], i) =>
      ({ id: `job_${i}`, type, target, status: 'open', progress: 0, ...patch })),
    bonusAwarded: false,
    previousRepairSlots: [],
  });

  const registered = (interactables: InteractableManager) =>
    [...(interactables as unknown as { objects: Map<string, THREE.Object3D> }).objects.keys()]
      .filter((id) => isSpillId(id) || isGlassId(id)).sort();

  const shown = (scene: THREE.Scene) => {
    const names: string[] = [];
    scene.traverse((o) => { if (/^(spill|glass)_\d/.test(o.name) && o.visible) names.push(o.name); });
    return names.sort();
  };

  it('puts every spill on open hallway or lounge floor, 0.6 m off solids and reachable from a customer node', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { staticBoxes, interactables, world } = await buildArcade();
      const solids = staticBoxes.filter((b) => b.y + b.hy > 0 && b.y - b.hy < 1.8);
      const graph = createCustomerNavigationGraph();
      SPILL_SPOTS.forEach((spot, i) => {
        for (const b of solids) expect(solidDistance(b, spot.x, spot.z), `spill ${i}`).toBeGreaterThanOrEqual(0.6);
        const reachable = graph.some((node) =>
          Math.hypot(node.x - spot.x, node.z - spot.z) <= 1.5 && interactables.canWalk(node, spot));
        expect(reachable, `spill ${i} reachable`).toBe(true);
        const stall = world.getPlayerStallState(placeOfFeet(new THREE.Vector3(spot.x, 0, spot.z)));
        expect(stall.insideStall, `spill ${i}`).toBe(false);
        expect(stall.restroom !== null, `spill ${i}`).toBe(spot.area === 'restrooms');
        if (spot.area === 'bar') {
          expect(spot.x >= BAR_AREA.minX && spot.x <= BAR_AREA.maxX &&
            spot.z >= BAR_AREA.minZ && spot.z <= BAR_AREA.maxZ, `spill ${i}`).toBe(true);
        }
      });
    } finally {
      mockDoc.restore();
    }
  });

  it('stands every glass on its surface, with nothing else on top there', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { scene } = await buildArcade();
      const isBoothTop = (o: THREE.Object3D) => o instanceof THREE.Mesh && o.geometry instanceof THREE.BoxGeometry &&
        o.geometry.parameters.width === 1.45 && o.geometry.parameters.depth === 0.85;
      const isPartOf = (name: string) => (o: THREE.Object3D) => {
        for (let at: THREE.Object3D | null = o; at; at = at.parent) if (at.name === name) return true;
        return false;
      };
      const surfaces = {
        table: { matches: isPartOf('lounge_coffee_table'), topY: 0.45 },
        bar_end: { matches: isPartOf('bar_counter_top'), topY: 1.08 },
        booth: { matches: isBoothTop, topY: 0.835 },
      };
      const down = new THREE.Raycaster();
      for (const spot of GLASSES_SETS.flat()) {
        const label = JSON.stringify(spot);
        const { matches, topY } = surfaces[spot.place];
        // The middle and four points on the rim (0.045 m).
        for (const [dx, dz] of [[0, 0], [0.045, 0], [-0.045, 0], [0, 0.045], [0, -0.045]]) {
          down.set(new THREE.Vector3(spot.x + dx, 3, spot.z + dz), new THREE.Vector3(0, -1, 0));
          const hit = down.intersectObject(scene, true)[0];
          expect(matches(hit.object), `${label} stands on ${hit.object.name}`).toBe(true);
          expect(hit.point.y, label).toBeCloseTo(topY, 3);
          expect(Math.abs(spot.y - hit.point.y), label).toBeLessThanOrEqual(0.05);
        }
        // Dez's table stays clear.
        if (spot.place === 'booth') expect(Math.abs(spot.x + 27), label).toBeGreaterThan(0.8);
      }
    } finally {
      mockDoc.restore();
    }
  });

  it('every glass can be aimed at from open floor', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { staticBoxes, interactables, scene } = await buildArcade();
      const jobProps = new JobProps(scene, interactables);
      // Every layout out at once, so no glass may cover another's.
      const jobs = shiftJobs(GLASSES_SETS.map((_, set): [ShiftJob['type'], number] => ['collect_glasses', set]));
      jobProps.sync(jobs);
      scene.updateMatrixWorld(true);
      const state: GameState = { ...createInitialState(() => 0.5), phase: 'shift', jobs };
      const solids = staticBoxes.filter((b) => b.y + b.hy > 0.1 && b.y - b.hy < 1.8);
      const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 50);
      GLASSES_SETS.forEach((layout, set) => layout.forEach((spot, k) => {
        const id = `glass_${set}_${k}`;
        const stand = {
          table: { x: -26.45, z: 5.6 },
          bar_end: { x: spot.x, z: spot.z > 12 ? 15.25 : 8.75 },
          booth: { x: spot.x, z: 19.4 },
        }[spot.place];
        // 0.35 m is the player capsule's radius.
        for (const b of solids) expect(solidDistance(b, stand.x, stand.z), `${id} stand`).toBeGreaterThanOrEqual(0.35);
        camera.position.set(stand.x, 1.65, stand.z);
        camera.lookAt(spot.x, spot.y + 0.06, spot.z);
        camera.updateMatrixWorld(true);
        expect(interactables.update(camera, state)).toEqual(
          { id, prompt: '[E] Pick up glass (Job)', actionable: true });
      }));
      jobProps.dispose();
    } finally {
      mockDoc.restore();
    }
  });

  it('builds no return tray', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables, scene } = await buildArcade();
      const jobProps = new JobProps(scene, interactables);
      jobProps.sync(shiftJobs([['collect_glasses', 0, { progress: 3 }]]));
      expect(scene.getObjectByName('glasses_return')).toBeUndefined();
      expect((interactables as unknown as { objects: Map<string, THREE.Object3D> }).objects.has('glasses_return'))
        .toBe(false);
      jobProps.dispose();
    } finally {
      mockDoc.restore();
    }
  });

  it('hides exactly the glass that was picked, and forgets picks when the job list changes', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables, world, scene } = await buildArcade();
      const jobProps = new JobProps(scene, interactables);
      Object.assign(world, { jobProps });
      const jobs = shiftJobs([['collect_glasses', 2]]);
      expect(world.pickGlass(2, 1)).toBe(false);
      world.setJobProps(jobs);

      expect(world.pickGlass(2, 1)).toBe(true);
      expect(world.pickGlass(2, 1)).toBe(false);
      world.setJobProps(shiftJobs([['collect_glasses', 2, { progress: 1 }]]));
      expect(shown(scene)).toEqual(['glass_2_0', 'glass_2_2']);
      expect(registered(interactables)).toEqual(['glass_2_0', 'glass_2_2']);
      expect(world.pickGlass(2, 1)).toBe(false);

      // A new shift with the same job list starts with all three back.
      world.setJobProps(shiftJobs([['collect_glasses', 2]]));
      expect(shown(scene)).toEqual(['glass_2_0', 'glass_2_1', 'glass_2_2']);

      // A different job list drops the picks even at the same progress.
      expect(world.pickGlass(2, 2)).toBe(true);
      world.setJobProps(shiftJobs([['collect_glasses', 2, { progress: 1 }]]));
      world.setJobProps(shiftJobs([['collect_glasses', 1, { progress: 1 }]]));
      world.setJobProps(shiftJobs([['collect_glasses', 2, { progress: 1 }]]));
      expect(shown(scene)).toEqual(['glass_2_1', 'glass_2_2']);
      jobProps.dispose();
    } finally {
      mockDoc.restore();
    }
  });

  it('keeps the picked glass when a worker takes the Restore Power job off the list', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables, world, scene } = await buildArcade();
      const jobProps = new JobProps(scene, interactables);
      Object.assign(world, { jobProps });
      const jobs = shiftJobs([['collect_glasses', 2]]);
      world.setJobProps(jobs);
      const picked = shiftJobs([['collect_glasses', 2, { progress: 1 }]]);
      const withRestore = { ...picked, list: [...picked.list, restorePowerJob()] };
      expect(world.pickGlass(2, 1)).toBe(true);
      for (const list of [withRestore, picked]) {
        world.setJobProps(list);
        expect(shown(scene)).toEqual(['glass_2_0', 'glass_2_2']);
      }
      jobProps.dispose();
    } finally {
      mockDoc.restore();
    }
  });

  it('job prop prompts are live only during a shift', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables } = await buildArcade();
      const build = (id: string, phase: 'pre_shift' | 'shift') =>
        (interactables as unknown as {
          buildHit(id: string, state: unknown, playerId: string): { prompt: string; actionable: boolean };
        }).buildHit(id, { ...createInitialState(() => 0.5), phase }, 'local');
      for (const id of ['spill_0', 'glass_0_0']) {
        expect(build(id, 'pre_shift')).toEqual({ id, prompt: '', actionable: false });
        expect(build(id, 'shift').prompt).not.toBe('');
      }
    } finally {
      mockDoc.restore();
    }
  });

  it('shows and registers only the open jobs\' props, hides picked glasses and allocates nothing on repeat calls', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables, world, scene } = await buildArcade();
      const jobProps = new JobProps(scene, interactables);
      Object.assign(world, { jobProps });
      expect(shown(scene)).toEqual([]);
      expect(registered(interactables)).toEqual([]);

      const jobs = shiftJobs([['clean_spill', 4], ['collect_glasses', 2]]);
      world.setJobProps(jobs);
      const expected = ['glass_2_0', 'glass_2_1', 'glass_2_2', 'spill_4'];
      expect(shown(scene)).toEqual(expected);
      expect(registered(interactables)).toEqual(expected);
      expect(scene.getObjectByName('spill_4')!.position.toArray())
        .toEqual([SPILL_SPOTS[4].x, expect.closeTo(0.01, 3), SPILL_SPOTS[4].z]);

      const geometries = () => {
        const set = new Set<THREE.BufferGeometry>();
        scene.traverse((o) => { if (o instanceof THREE.Mesh) set.add(o.geometry); });
        return set;
      };
      const before = geometries();
      const add = vi.spyOn(scene, 'add');
      const register = vi.spyOn(interactables, 'register');
      register.mockClear();
      world.setJobProps(jobs);
      world.setJobProps(structuredClone(jobs));
      expect(add).not.toHaveBeenCalled();
      expect(register).not.toHaveBeenCalled();
      expect(geometries()).toEqual(before);

      world.setJobProps(shiftJobs([['clean_spill', 4, { status: 'done' }], ['collect_glasses', 2, { progress: 1 }]]));
      expect(shown(scene)).toEqual(['glass_2_1', 'glass_2_2']);
      expect(registered(interactables)).toEqual(['glass_2_1', 'glass_2_2']);

      world.setJobProps(shiftJobs([['collect_glasses', 2, { status: 'done', progress: 3 }], ['repair', 0]]));
      expect(shown(scene)).toEqual([]);
      expect(registered(interactables)).toEqual([]);
      jobProps.dispose();
    } finally {
      mockDoc.restore();
    }
  });

  it('keeps every nav edge walkable with all props visible, then frees them on dispose', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables, scene, doors } = await buildArcade();
      const jobProps = new JobProps(scene, interactables);
      jobProps.sync(shiftJobs([
        ...SPILL_SPOTS.map((_, i): [ShiftJob['type'], number] => ['clean_spill', i]),
        ...GLASSES_SETS.map((_, i): [ShiftJob['type'], number] => ['collect_glasses', i]),
      ]));
      scene.updateMatrixWorld(true);
      expect(shown(scene)).toHaveLength(21);

      const arcade = createArcadeNavigationGraph();
      arcade.forEach((node, i) => {
        for (const j of node.neighbors) expect(interactables.canWalk(node, arcade[j]), `arcade ${i} -> ${j}`).toBe(true);
      });
      const guard = createGuardNavigationGraph();
      guard.forEach((node, i) => {
        for (const j of node.neighbors) {
          expect(interactables.canWalk(node, guard[j], isGuardOpenableDoor), `guard ${i} -> ${j}`).toBe(true);
        }
      });
      for (const entry of doors.values()) {
        entry.pivot.rotation.y = entry.openAngle;
        entry.pivot.updateMatrixWorld(true);
      }
      const customer = createCustomerNavigationGraph();
      customer.forEach((node, i) => {
        for (const j of node.neighbors) expect(interactables.canWalk(node, customer[j]), `customer ${i} -> ${j}`).toBe(true);
      });

      const resources = new Set<THREE.BufferGeometry | THREE.Material>();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh && /^(spill|glass)_/.test(o.name || o.parent!.name)) {
          resources.add(o.geometry).add(o.material as THREE.Material);
        }
      });
      // Geometry and material of the decal, the glass and its hit volume.
      expect(resources.size).toBe(6);
      const spies = [...resources].map((r) => vi.spyOn(r, 'dispose'));
      jobProps.dispose();
      for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
      expect(shown(scene)).toEqual([]);
      expect(registered(interactables)).toEqual([]);
    } finally {
      mockDoc.restore();
    }
  });

  it('the manager counter has no desk monitor', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { scene } = await buildArcade();
      const at = new THREE.Vector3();
      const monitors: THREE.Object3D[] = [];
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || !(o.geometry instanceof THREE.BoxGeometry)) return;
        const { width, height, depth } = o.geometry.parameters;
        if (width !== 0.46 || height !== 0.32 || depth !== 0.08) return;
        if (o.getWorldPosition(at).distanceTo(new THREE.Vector3(-7.05, 1.3, -16)) < 0.5) monitors.push(o);
      });
      expect(monitors).toHaveLength(0);
    } finally {
      mockDoc.restore();
    }
  });

  it('aims spill and glass prompts through the crosshair', async () => {
    const mockDoc = createMock2dDocument();
    try {
      const { interactables, scene } = await buildArcade();
      const jobProps = new JobProps(scene, interactables);
      // Job props are live only during a shift.
      const state: GameState = { ...createInitialState(() => 0.5), phase: 'shift' };
      const aim = (target: { x: number; y?: number; z: number }, from: [number, number]) => {
        scene.updateMatrixWorld(true);
        const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 50);
        camera.position.set(from[0], 1.65, from[1]);
        camera.lookAt(target.x, target.y ?? 0.01, target.z);
        camera.updateMatrixWorld(true);
        return interactables.update(camera, state);
      };
      const spill = SPILL_SPOTS[0];
      const glass = GLASSES_SETS[0][2];
      const jobs = shiftJobs([['clean_spill', 0], ['collect_glasses', 0]]);
      jobProps.sync(jobs);
      state.jobs = jobs;

      expect(aim(spill, [spill.x, spill.z - 1.5])).toEqual(
        { id: 'spill_0', prompt: '[Hold F] Mop spill (Job) — Needs the Mop', actionable: false });
      const player = state.players[LOCAL_PLAYER_ID];
      state.players = { ...state.players, [LOCAL_PLAYER_ID]: { ...player, staff: { ...player.staff, heldTool: 'mop' as const } } };
      expect(aim(spill, [spill.x, spill.z - 1.5])).toEqual(
        { id: 'spill_0', prompt: '[Hold F] Mop spill (Job)', actionable: true });
      const aimGlass = () => aim({ ...glass, y: glass.y + 0.06 }, [glass.x, glass.z - 1.4]);
      expect(aimGlass()).toEqual(
        { id: 'glass_0_2', prompt: '[E] Pick up glass (Job) — Put back the Mop first', actionable: false });
      state.players = { ...state.players, [LOCAL_PLAYER_ID]: player };
      expect(aimGlass()).toEqual(
        { id: 'glass_0_2', prompt: '[E] Pick up glass (Job)', actionable: true });
      jobProps.dispose();
    } finally {
      mockDoc.restore();
    }
  });
});

describe('V2C-3B keybinds: ArcadeWorld movement reads the live binding map', () => {
  function movementStub() {
    const deltas: THREE.Vector3[] = [];
    const world = Object.assign(Object.create(ArcadeWorld.prototype), {
      keys: new Set<string>(),
      yaw: 0,
      grounded: true,
      verticalVelocity: 0,
      stamina: { value: 1, exhausted: false },
      desiredDelta: new THREE.Vector3(),
      camera: new THREE.PerspectiveCamera(),
      physics: {
        movePlayer: (d: THREE.Vector3) => {
          deltas.push(d.clone());
          return new THREE.Vector3(0, 0, d.z);
        },
        getPlayerPosition: () => new THREE.Vector3(),
        isGrounded: () => true,
        hitCeiling: () => false,
      },
    }) as ArcadeWorld;
    const internals = world as unknown as { keys: Set<string>; updateMovement(dt: number): void };
    return { world, internals, deltas };
  }

  it('moves forward on a rebound ArrowUp and ignores KeyW', () => {
    const { world, internals, deltas } = movementStub();
    world.setKeyBindings({ ...DEFAULT_KEY_BINDINGS, moveForward: 'ArrowUp' });

    internals.keys.add('KeyW');
    internals.updateMovement(0.1);
    expect(deltas).toHaveLength(0);

    internals.keys.clear();
    internals.keys.add('ArrowUp');
    internals.updateMovement(0.1);
    expect(deltas).toHaveLength(1);
    expect(deltas[0].z).toBeLessThan(0); // forward is -Z at yaw 0
    expect(deltas[0].x).toBeCloseTo(0, 6);
  });

  it('jumps on the bound jump key, not on Space', () => {
    const { world, internals, deltas } = movementStub();
    world.setKeyBindings({ ...DEFAULT_KEY_BINDINGS, jump: 'KeyJ' });
    internals.keys.add('Space');
    internals.updateMovement(0.1);
    expect(deltas).toHaveLength(0);
    internals.keys.clear();
    internals.keys.add('KeyJ');
    internals.updateMovement(0.1);
    expect(deltas).toHaveLength(1);
    expect(deltas[0].y).toBeGreaterThan(0);
  });
});

describe('V4D the crowd\'s view of the arcade', () => {
  async function withArcade(run: (arcade: Awaited<ReturnType<typeof buildSharedArcade>>) => void): Promise<void> {
    const mock = createMock2dDocument();
    try {
      run(await buildSharedArcade());
    } finally {
      mock.restore();
    }
  }

  it('the static floor ignores the floor and door colliders', async () => {
    await withArcade(({ world, doors, staticBoxes }) => {
      const floor = world.getStaticFloor();
      expect(world.getStaticFloor()).toBe(floor);
      for (const { id, doorway } of DOOR_SPECS) {
        const floor = world.getStaticFloor(floorOf(doorway));
        expect(doors.get(id).isOpen, id).toBe(false);
        expect(floor.blockedDisc(doorway.x, doorway.z, CROWD_BODY_RADIUS_M), id).toBe(false);
        const leaf = staticBoxes[doors.get(id).collider.id - 1];
        expect(floor.blockedDisc(leaf.x, leaf.z, 0.05), `${id} leaf`).toBe(false);
      }
      expect(floor.blockedDisc(SPAWN_POS.x, SPAWN_POS.z, CROWD_BODY_RADIUS_M)).toBe(false);
      const { counterX } = TOKEN_TAP_BAR_LAYOUT;
      expect(floor.blockedDisc(counterX, TOKEN_TAP_BAR_LAYOUT.bartenderZ, 0.05)).toBe(true);
    });
  });

  it('every nav node of customers, guards and workers is clear floor for a body', async () => {
    await withArcade(({ world }) => {
      const floor = world.getStaticFloor();
      const graphs = {
        customer: createCustomerNavigationGraph(),
        guard: createGuardNavigationGraph(),
        worker: createWorkerNavigationGraph(),
      };
      for (const [name, graph] of Object.entries(graphs)) {
        graph.forEach((node, i) => {
          // The desk chair is a seat: the guard sits on it.
          if (node.x === SECURITY_DESK_SEAT.x && node.z === SECURITY_DESK_SEAT.z) return;
          // The crowd's grid is the middle floor's.
          if (floorOf(node) !== 0 || stairAt(node)) return;
          expect(floor.blockedDisc(node.x, node.z, CROWD_BODY_RADIUS_M), `${name} ${i}`).toBe(false);
        });
      }
    });
  });

  it('the unique NPCs are solid: the manager, the bartender, Frank and Dez stand inside static boxes', async () => {
    await withArcade(({ staticBoxes, registered }) => {
      for (const id of ['manager', 'bartender', 'loan_shark', 'fence']) {
        const npc = registered(id)!;
        // A box at chest height through the middle, no wider than a person.
        const chest = npc.getWorldPosition(new THREE.Vector3()).setY((id === 'loan_shark' ? FLOOR_Y[1] : 0) + 1.05);
        const around = staticBoxes.filter((b) => Math.abs(chest.x - b.x) <= b.hx &&
          Math.abs(chest.y - b.y) <= b.hy && Math.abs(chest.z - b.z) <= b.hz && Math.max(b.hx, b.hz) <= 0.5);
        expect(around.length, id).toBeGreaterThan(0);
      }
      expect(staticBoxes).toContainEqual({ x: -8.1, y: 0.9, z: -14.7, hx: 0.3, hy: 0.9, hz: 0.3 });
    });
  });

  it('the chokepoints are the doorways, then the one-person gaps away from every door', async () => {
    await withArcade(({ world }) => {
      const points = world.getChokepoints();
      expect(world.getChokepoints()).toBe(points);
      const doorways = doorChokepoints();
      expect(points.slice(0, doorways.length)).toEqual(doorways);
      const gaps = points.slice(doorways.length);
      expect(gaps.map((g) => g.id)).toEqual(gaps.map((_, i) => `gap_${i}`));
      for (const gap of gaps) {
        for (const { id, doorway } of DOOR_SPECS) {
          expect(Math.hypot(doorway.x - gap.x, doorway.z - gap.z), `${gap.id} ${id}`).toBeGreaterThan(GAP_DOOR_SKIP_M);
        }
      }
    });
  });

  /** A world that only walks, over real physics. */
  async function walker() {
    // Other tests leave cabinets behind, which every step would redraw into their mocks.
    clearCabinetScreenUpdaters();
    const physics = await PhysicsWorld.create();
    physics.setPlayerPosition(0, 0, 0);
    const world = Object.assign(Object.create(ArcadeWorld.prototype), {
      keys: new Set<string>(),
      keyBindings: DEFAULT_KEY_BINDINGS,
      yaw: 0,
      grounded: true,
      verticalVelocity: 0,
      inputEnabled: true,
      cameraOverride: false,
      stamina: { value: 1, exhausted: false },
      desiredDelta: new THREE.Vector3(),
      camera: new THREE.PerspectiveCamera(),
      doors: new Map(),
      quotaBoard: { update: vi.fn() },
      interactables: { update: vi.fn(() => null) },
      securityCameras: { update: vi.fn() },
      moveSample: null,
      playerHeading: null,
      playerHeadingAge: 0,
      physics,
    }) as ArcadeWorld;
    const keys = (world as unknown as { keys: Set<string> }).keys;
    const state = createInitialState();
    const step = (dt = 0.05, paused = false) => world.update(dt, state, undefined, { paused });
    return { physics, world, keys, step };
  }

  it('getPlayerMoveSample and getPlayerHeading follow the last step', async () => {
    const { physics, world, keys, step } = await walker();
    try {
      expect(world.getPlayerMoveSample()).toBeNull();
      expect(world.getPlayerHeading()).toBeNull();

      keys.add('KeyD'); // East at yaw 0
      step();
      const sample = world.getPlayerMoveSample()!;
      expect(sample.desired.x).toBeCloseTo(0.24, 6);
      expect(sample.desired.z).toBeCloseTo(0, 6);
      // The controller drifts a millimetre or two on open floor.
      expect(sample.moved.x).toBeCloseTo(0.24, 2);
      expect(sample.moved.z).toBeCloseTo(0, 2);
      expect(world.getPlayerHeading()!.x).toBeCloseTo(1, 6);

      // Pushing into a wall: wanted, but not moved.
      physics.addStaticBox(1.5, 1, 0, 0.2, 1, 3);
      for (let i = 0; i < 20; i++) step();
      expect(world.getPlayerMoveSample()!.desired.x).toBeCloseTo(0.24, 6);
      expect(Math.abs(world.getPlayerMoveSample()!.moved.x)).toBeLessThan(0.001);
      expect(world.getPlayerHeading()).toBeNull();

      // Back out diagonally, then let go: the sample ends at once, the heading 0.5 s later.
      keys.clear();
      keys.add('KeyA').add('KeyW');
      step();
      const heading = world.getPlayerHeading()!;
      expect(heading.x).toBeCloseTo(-Math.SQRT1_2, 3);
      expect(heading.z).toBeCloseTo(-Math.SQRT1_2, 3);
      keys.clear();
      for (let i = 0; i < 9; i++) step();
      expect(world.getPlayerMoveSample()).toBeNull();
      expect(world.getPlayerHeading()).toEqual(heading);
      for (let i = 0; i < 20; i++) step(0.05, true); // Pause stops its clock
      expect(world.getPlayerHeading()).toEqual(heading);
      step();
      expect(world.getPlayerHeading()).toBeNull();
    } finally {
      physics.dispose();
    }
  });

  it('a jump on the spot is no move, and an overlay ends the last one', async () => {
    const { physics, world, keys, step } = await walker();
    try {
      keys.add('Space');
      step();
      expect(physics.getPlayerPosition().y).toBeGreaterThan(0);
      expect(world.getPlayerMoveSample()).toBeNull();
      expect(world.getPlayerHeading()).toBeNull();

      keys.add('KeyW');
      step();
      expect(world.getPlayerMoveSample()).not.toBeNull();
      world.setInputEnabled(false);
      step();
      expect(world.getPlayerMoveSample()).toBeNull();
    } finally {
      physics.dispose();
    }
  });

  it('setMovementHeld stops walking and jumping; releasing restores both', async () => {
    const { physics, world, keys, step } = await walker();
    try {
      const run = () => { for (let i = 0; i < 30; i++) step(1 / 60); };
      const from = physics.getPlayerPosition();
      const moved = () => physics.getPlayerPosition().distanceTo(from);
      for (const key of ['KeyW', 'KeyD', 'Space', 'ShiftLeft']) keys.add(key);
      world.setMovementHeld(true);
      run();
      expect(moved()).toBeLessThan(0.01);
      expect(world.getPlayerMoveSample()).toBeNull();

      world.setMovementHeld(false);
      step(1 / 60);
      expect(physics.getPlayerPosition().y).toBeGreaterThan(0);
      run();
      expect(moved()).toBeGreaterThan(1);
    } finally {
      physics.dispose();
    }
  });

  it('setMovementHeld leaves looking round alone: the mouse still turns him', async () => {
    const mock = createMock2dDocument();
    try {
      const { world } = await buildWorld();
      const [, turn] = vi.mocked(document.addEventListener).mock.calls.find(([type]) => type === 'mousemove')!;
      vi.spyOn(world, 'isPointerLocked').mockReturnValue(true);
      world.setInputEnabled(true);
      world.setMovementHeld(true);
      const { x, y } = world.getCamera().rotation;
      const mouse = (movementX: number, movementY: number, timeStamp: number) =>
        (turn as (e: object) => void)({ movementX, movementY, timeStamp });
      for (let i = 0; i < 5; i++) mouse(-100, -20, i * 16);
      expect(world.getCamera().rotation.y).toBeGreaterThan(y + 0.3);
      expect(world.getCamera().rotation.x).toBeGreaterThan(x + 0.05);
      // The browser's false jumps don't.
      const turned = world.getCamera().rotation.y;
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      mouse(-2, 0, 80);
      mouse(1900, 0, 96);
      mouse(-2, 0, 112);
      expect(world.getCamera().rotation.y).toBeCloseTo(turned + 0.0044, 4);
      expect(warn).toHaveBeenCalledOnce();
      warn.mockRestore();
    } finally {
      mock.restore();
      vi.unstubAllGlobals();
    }
  });

  it('held in mid-air he comes straight down, and stays where he lands for a minute', async () => {
    // On the floor, on a 0.6 m box, and at its very edge.
    for (const [x, top] of [[3, 0], [0, 0.6], [0.45, 0.6], [0.6, 0.6], [0.75, 0.6]]) {
      const label = `x ${x}`;
      const { physics, world, keys, step } = await walker();
      try {
        physics.addStaticBox(0, 0.25, 0, 0.5, 0.3, 0.5); // its top at 0.55
        physics.setPlayerPosition(x, top, 0);
        keys.add('Space');
        step(1 / 60);
        keys.add('KeyD');
        for (let i = 0; i < 6; i++) step(1 / 60);
        const caught = physics.getPlayerPosition();
        expect(caught.y, label).toBeGreaterThan(top + 0.2);
        world.setMovementHeld(true);
        for (let i = 0; i < 90; i++) step(1 / 60);
        const landed = physics.getPlayerPosition();
        // On the box or on the floor, not in the air.
        expect(Math.min(Math.abs(landed.y), Math.abs(landed.y - 0.6)), `${label}: ${landed.y}`).toBeLessThan(0.03);
        expect(Math.hypot(landed.x - caught.x, landed.z - caught.z), label).toBeLessThan(0.5);
        for (let i = 0; i < 3600; i++) step(1 / 60);
        expect(physics.getPlayerPosition().distanceTo(landed), label).toBeLessThan(0.001);
        // Then he walks off, without a jolt.
        world.setMovementHeld(false);
        for (let i = 0; i < 60; i++) {
          const before = physics.getPlayerPosition();
          step(1 / 60);
          expect(physics.getPlayerPosition().distanceTo(before), label).toBeLessThan(0.2);
          keys.delete('Space');
        }
        expect(physics.getPlayerPosition().y, label).toBeLessThan(0.02);
        expect(physics.getPlayerPosition().x - landed.x, label).toBeGreaterThan(1);
      } finally {
        physics.dispose();
      }
    }
  });

  it('a new player position is not a move', async () => {
    const { physics, world, keys, step } = await walker();
    try {
      keys.add('KeyW');
      step();
      expect(world.getPlayerHeading()).not.toBeNull();
      world.setPlayerPose(new THREE.Vector3(5, 0, 5), 0);
      expect(world.getPlayerMoveSample()).toBeNull();
      expect(world.getPlayerHeading()).toBeNull();
    } finally {
      physics.dispose();
    }
  });

  it('jumping beside or onto a walking person neither launches the player nor leaves them up there', async () => {
    const directions = [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]];
    let highest = 0;
    for (const stand of [0, 1]) { // the floor, and a 1 m high box to jump off
      for (const speed of [1.6, 6]) {
        for (const [nx, nz] of directions) {
          for (const key of ['', 'KeyW', 'KeyA']) {
            for (const ahead of [0.72, 0.9, 1.4]) {
              const { physics, world, keys, step } = await walker();
              if (stand) physics.addStaticBox(0, 0.45, 1, 0.5, 0.5, 1); // its top at 0.95, the front edge at z 0
              physics.setPlayerPosition(0, stand, 0);
              const people = world.createPeople();
              const label = `${stand} m, ${speed} m/s, ${nx},${nz}, ${key}, ${ahead}`;
              const dt = 1 / 30;
              for (let i = 0; i < 60; i++) {
                keys.clear();
                if (i < 2) keys.add('Space');
                if (key && i < 24) keys.add(key);
                const t = Math.min(i, 20) * dt; // it walks 0.7 s, then stands
                const person: CrowdBody = {
                  id: 'a', kind: 'customer', x: nx * speed * t, z: -ahead + nz * speed * t,
                  heading: null, fixed: false, pursuing: false,
                };
                const before = physics.getPlayerPosition();
                people.beginFrame(dt, [person], { x: before.x, z: before.z }, null);
                people.syncBodies([person], { x: before.x, z: before.z }, new Set());
                step(dt);
                const after = physics.getPlayerPosition();
                expect(Math.hypot(after.x - before.x, after.z - before.z), label).toBeLessThan(4.8 * dt + 0.03);
                highest = Math.max(highest, after.y - stand);
              }
              // Down again: on the floor, or back on the box.
              const { y, z } = physics.getPlayerPosition();
              expect(y, label).toBeLessThan(z > -0.4 ? stand + 0.02 : 0.02);
              physics.dispose();
            }
          }
        }
      }
    }
    expect(highest).toBeLessThan(1.1); // a plain jump
  }, 60_000);

  /** Walks into a person, taps jump still pushing: the height reached, and how often the rise lost speed to more than gravity. */
  async function jumpPushing(hz: number, degrees: number, aside: number, ceilings = true) {
    const { physics, world, keys } = await walker();
    try {
      if (!ceilings) vi.spyOn(physics, 'hitCeiling').mockReturnValue(false);
      const player = Object.assign(world, { yaw: THREE.MathUtils.degToRad(degrees) }) as unknown as
        { verticalVelocity: number; updateMovement(dt: number): void };
      const person = physics.addAgentBody();
      const frame = () => {
        physics.setAgentBody(person, aside, -1, true);
        physics.stepAgents();
        player.updateMovement(1 / hz);
      };
      keys.add('KeyW');
      for (let i = 0; i < hz / 2; i++) frame();
      keys.add('Space');
      let top = 0;
      let cuts = 0;
      for (let i = 0; i < hz * 0.8; i++) {
        const before = i === 0 ? 5.8 : player.verticalVelocity;
        frame();
        keys.delete('Space');
        if (before > 16 / hz && Math.abs(player.verticalVelocity - (before - 16 / hz)) > 1e-6) cuts++;
        top = Math.max(top, physics.getPlayerPosition().y);
      }
      return { top, cuts };
    } finally {
      physics.dispose();
    }
  }

  it.each([60, 144, 240])('a jump while pushing into a person keeps its speed, at %i Hz', async (hz) => {
    const bad: string[] = [];
    for (const degrees of [-40, -20, -7, 0, 7, 20, 40]) {
      for (const aside of [0, 0.1, 0.3]) {
        const label = `${degrees} degrees, ${aside} m aside`;
        const { top, cuts } = await jumpPushing(hz, degrees, aside);
        if (cuts) bad.push(`${label}: cut, rose ${top.toFixed(2)}`);
        else expect(top, label).toBe((await jumpPushing(hz, degrees, aside, false)).top);
      }
    }
    expect(bad).toEqual([]);
  });

  it('only something overhead is a ceiling: not a wall, a floor or a person', async () => {
    const { physics } = await walker();
    try {
      const up = (x: number, y: number, z: number, dx = 0) => {
        physics.setPlayerPosition(x, y, z);
        physics.movePlayer(new THREE.Vector3(dx, 0.08, 0));
        return physics.hitCeiling();
      };
      physics.addStaticBox(5, 2.2, 0, 1, 0.3, 1); // its underside at 1.9
      physics.addStaticBox(-5, 1, 0, 0.5, 1, 1); // a wall face at x -4.5
      expect(up(0, 0, 0)).toBe(false);
      expect(up(5, 0.05, 0)).toBe(true);
      expect(up(-4.1, 0, 0, -0.1)).toBe(false);
      physics.movePlayer(new THREE.Vector3(0, -0.1, 0));
      expect(physics.hitCeiling()).toBe(false);
      // Even a person overhead.
      const person = physics.addAgentBody();
      person.collider.setTranslationWrtParent({ x: 0, y: 1.85, z: 0 });
      physics.setAgentBody(person, 10, 0, true);
      physics.stepAgents();
      expect(up(10, 0, 0)).toBe(false);
      expect(physics.getPlayerPosition().y).toBeLessThan(0.08);
      // The last move counts, not an earlier one.
      expect(up(5, 0.05, 0)).toBe(true);
      expect(up(0, 0, 0)).toBe(false);
    } finally {
      physics.dispose();
    }
  });

  it('createPeople puts the crowd into this world', async () => {
    const { physics, world } = await walker();
    try {
      const people = world.createPeople();
      const stand: CrowdBody =
        { id: 'a', kind: 'customer', x: 0, z: -2, heading: null, fixed: false, pursuing: false };
      const ctx = people.beginFrame(0.05, [stand], { x: 0, z: 0 }, null);
      expect(ctx.floor).toBe(world.getStaticFloor());
      expect(ctx.chokepoints).toBe(world.getChokepoints());
      people.syncBodies([stand], { x: 0, z: 0 }, new Set());
      for (let i = 0; i < 20; i++) physics.movePlayer(new THREE.Vector3(0, 0, -0.2));
      expect(physics.getPlayerPosition().z).toBeGreaterThan(-1.4);
    } finally {
      physics.dispose();
    }
  });
});

describe('job prop interactable ids', () => {
  it('recognises spill and glass ids and parses a glass into set and index', () => {
    expect(isSpillId('spill_7')).toBe(true);
    expect(isSpillId('spill_x')).toBe(false);
    expect(isGlassId('glass_3_2')).toBe(true);
    expect(isGlassId('glasses_return')).toBe(false);
    expect(parseGlassId('glass_3_2')).toEqual({ set: 3, index: 2 });
    expect(parseGlassId('glasses_return')).toBeNull();
  });
});
