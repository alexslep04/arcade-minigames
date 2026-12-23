import { PhysicsWorld } from '../../src/world/physics';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_MACHINE_IDS,
  LOCAL_PLAYER_ID,
  TOTAL_ARCADE_CABINET_SLOTS,
} from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState, MachineId } from '../../src/sim/types';
import {
  AssetRegistry,
  MACHINE_ASSET_ID,
  bindLiveScreenTexture,
  clearCabinetScreenUpdaters,
  clearLiveScreenTextures,
  removeCabinetScreenUpdater,
  updateCabinetScreens,
  updateLiveScreenTextures,
  type AssetId,
} from '../../src/world/assets';
import {
  InteractableManager,
  type BlackjackSeatId,
  type MachineSlotInteractableId,
  type RouletteSeatId,
  type SlotInteractableId,
} from '../../src/world/interactables';
import { NpcManager } from '../../src/world/npcs';
import { QuotaBoard } from '../../src/world/quotaBoard';
import {
  ArcadeWorld,
  MANAGER_BOOTH_BOUNDS,
  RESTROOM_ANNEX_BOUNDS,
  SOUTH_RESTROOM_ANNEX_BOUNDS,
  ROOM_DEPTH,
  ROOM_HEIGHT,
  ROOM_WIDTH,
  TOKEN_TAP_BAR_LAYOUT,
  type CabinetAnchor,
  type MachineSlotTransform,
} from '../../src/world/scene';
import { BaccaratTable3D } from '../../src/world/baccaratTable3d';
import { DiceTable3D } from '../../src/world/diceTable3d';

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
});

describe('InteractableManager (V2A expanded interactables)', () => {
  it('supports all 7 arcade machines, Free Samples, Loyalty Card, and insufficient cash', () => {
    const camera = createCameraLookingAtOrigin();
    let state: GameState = createInitialState();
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
    const shiftState = dispatch(createInitialState(), {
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

function createMock2dDocument(): {
  restore: () => void;
} {
  const origDocument = globalThis.document;
  vi.stubGlobal('document', {
    createElement: () => ({
      width: 256,
      height: 192,
      getContext: () => ({
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: '',
        textBaseline: '',
        globalAlpha: 1,
        fillRect: vi.fn(),
        strokeRect: vi.fn(),
        fillText: vi.fn(),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        closePath: vi.fn(),
        stroke: vi.fn(),
        fill: vi.fn(),
        arc: vi.fn(),
        ellipse: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        translate: vi.fn(),
        rotate: vi.fn(),
        scale: vi.fn(),
      }),
    }),
  });
  return {
    restore: () => {
      vi.stubGlobal('document', origDocument);
    },
  };
}

describe('Randomized daily cabinet assignments (Task 5)', () => {
  afterEach(() => {
    clearLiveScreenTextures();
    clearCabinetScreenUpdaters();
  });

  it('InteractableManager.unregister removes the object and clears userData.interactableId', () => {
    const camera = createCameraLookingAtOrigin();
    const shiftState = dispatch(createInitialState(), {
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

  it('ArcadeWorld.applyMachineSlotAssignment registers cabinet_0..39 via registerMachineSlot, disposes old GPU resources, isolates duplicate slots, and updates liveScreenTargets & cabinetAnchors', async () => {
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

      const initial40: MachineId[] = [...ALL_MACHINE_IDS, ...ALL_MACHINE_IDS];
      expect(initial40).toHaveLength(TOTAL_ARCADE_CABINET_SLOTS);

      const machineSlots: MachineSlotTransform[] = initial40.map(
        (_id, idx) => ({
          x: idx * 2,
          z: 0,
          rotY: idx % 2 === 0 ? -Math.PI / 2 : Math.PI / 2,
        }),
      );

      const initialCabinets = await Promise.all(
        initial40.map((machineId, idx) => {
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

      const worldStub = Object.assign(Object.create(ArcadeWorld.prototype), {
        scene,
        assetRegistry,
        interactables,
        liveScreenTargets,
        machineSlots,
        cabinetAnchors: initial40.map((machineId, idx) => ({
          slotId: `cabinet_${idx}` as MachineSlotInteractableId,
          machineId,
          position: new THREE.Vector3(machineSlots[idx].x, 0, 0),
          facingYaw: 0,
        })),
        placedCabinets: initialCabinets,
        targetMachineAssignment: [...initial40],
        assignmentEpoch: 0,
      }) as ArcadeWorld;

      expect(worldStub.getSlotMachineId('cabinet_0')).toBe(initial40[0]);
      expect(worldStub.getSlotMachineId('cabinet_39')).toBe(initial40[39]);

      // No-op when assignment matches element-for-element -> returns false
      const firstObjBefore = initialCabinets[0].object;
      const noopApplied = await worldStub.applyMachineSlotAssignment([
        ...initial40,
      ]);
      expect(noopApplied).toBe(false);
      expect(liveScreenTargets.get('cabinet_0')).toBe(firstObjBefore);

      // Bind a live screen texture to cabinet_0 only (not cabinet_20 even though both are 'snake')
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
      const reversed: MachineId[] = [...initial40].reverse();
      const applied = await worldStub.applyMachineSlotAssignment(reversed);
      expect(applied).toBe(true);

      expect(liveDisposeSpy).toHaveBeenCalledTimes(1);
      expect(attractDisposeSpy).toHaveBeenCalledTimes(1);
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
      const rotated: MachineId[] = [...initial40.slice(1), initial40[0]];
      const stalePromise = worldStub.applyMachineSlotAssignment([...initial40]);
      const newerPromise = worldStub.applyMachineSlotAssignment(rotated);
      const [staleApplied, newerApplied] = await Promise.all([
        stalePromise,
        newerPromise,
      ]);
      expect(staleApplied).toBe(false);
      expect(newerApplied).toBe(true);
      expect(worldStub.getCabinetAnchors()[0].machineId).toBe(rotated[0]);

      // Validation rejects assignments not matching exact 40-slot count
      await expect(
        worldStub.applyMachineSlotAssignment(['snake']),
      ).rejects.toThrow(/Expected 40 machine IDs/);
      await expect(
        worldStub.applyMachineSlotAssignment([...initial40, 'snake']),
      ).rejects.toThrow(/Expected 40 machine IDs/);
    } finally {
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
    } = TOKEN_TAP_BAR_LAYOUT;

    expect(stoolZPositions).toHaveLength(4);
    expect(counterHalfZ).toBeCloseTo(2.22, 4);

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
    expect(ALL_MACHINE_IDS).toHaveLength(20);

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
    // Exterior Restroom Annex: x ∈ [-37.5, -31.0], z ∈ [-16.0, -5.0] (71.5 m², half of old 140 m²)
    expect(RESTROOM_ANNEX_BOUNDS.minX).toBe(-37.5);
    expect(RESTROOM_ANNEX_BOUNDS.maxX).toBe(-31.0);
    expect(RESTROOM_ANNEX_BOUNDS.minZ).toBe(-16.0);
    expect(RESTROOM_ANNEX_BOUNDS.maxZ).toBe(-5.0);
    expect(RESTROOM_ANNEX_BOUNDS.doorZMin).toBe(-11.4);
    expect(RESTROOM_ANNEX_BOUNDS.doorZMax).toBe(-9.6);
    expect(RESTROOM_ANNEX_BOUNDS.stallCount).toBe(5);
    const annexArea =
      (RESTROOM_ANNEX_BOUNDS.maxX - RESTROOM_ANNEX_BOUNDS.minX) *
      (RESTROOM_ANNEX_BOUNDS.maxZ - RESTROOM_ANNEX_BOUNDS.minZ);
    expect(annexArea).toBeCloseTo(71.5, 4);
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

    // Prize Counter immediately adjacent to West side of Manager booth
    expect(MANAGER_BOOTH_BOUNDS.prizeX).toBe(-11.6);
    expect(MANAGER_BOOTH_BOUNDS.prizeZ).toBe(-14.6);
    expect(MANAGER_BOOTH_BOUNDS.minX - MANAGER_BOOTH_BOUNDS.prizeX).toBeLessThan(2.0);
  });

  it('populates 40 playable cabinet slots (cabinet_0..39), floor collider [-39, 32] top at y=-0.05, 10 walk-in restroom stalls, 3-sided Manager booth, and rich decor (16+ trees, 12+ pillars)', async () => {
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
      const floorCollider = staticBoxes[0];
      expect(floorCollider.y + floorCollider.hy).toBeCloseTo(-0.05, 5);
      expect(floorCollider.x - floorCollider.hx).toBeCloseTo(-39, 5);
      expect(floorCollider.x + floorCollider.hx).toBeCloseTo(32, 5);
      expect(floorCollider.z - floorCollider.hz).toBeCloseTo(-24, 5);
      expect(floorCollider.z + floorCollider.hz).toBeCloseTo(30.5, 5);

      // 2. Exactly 40 playable cabinet slots (cabinet_0..39) with per-slot liveScreenTargets & anchors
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
      expect((bounds.maxX - bounds.minX) * (bounds.maxZ - bounds.minZ)).toBe(71.5);
      expect(doors.size).toBe(12);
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
      const walkUp = (id: string, x: number, z: number, tx: number, ty: number, tz: number) => {
        expect(staticBoxes.some(b => b.y > 0 && b.y - b.hy < 1.8 &&
          Math.abs(b.x - x) < b.hx + 0.4 && Math.abs(b.z - z) < b.hz + 0.4), id).toBe(false);
        camera.position.set(x, 1.65, z);
        camera.lookAt(tx, ty, tz);
        camera.updateMatrixWorld();
        expect(interactables.update(camera, state, LOCAL_PLAYER_ID)?.id, id).toBe(id);
      };
      walkUp('south_restroom_door', -1, 21.8, -1, 1.4, 23);
      walkUp('bartender', -26.5, 12, -28.25, 1.5, 12);
      walkUp('manager', -8.1, -16.7, -8.1, 1.5, -14.7);
      walkUp('loan_shark', 26.7, 13, 26.7, 1.45, 14.4);
      for (const [id, z] of [['money_wheel', -8], ['plinko_0', 7], ['plinko_1', 10], ['scratch_kiosk', 13]] as const) {
        walkUp(id, 19.5, z, 18, 1.5, z);
      }
      for (const [id, object] of register.mock.calls) {
        if (/^slots_/.test(id)) {
          walkUp(id, 26.8, object.position.z, 28.2, 1.4, object.position.z);
        } else if (/^(blackjack|casino_war|monte|roulette|baccarat|dice).*seat_/.test(id)) {
          const target = new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3());
          const towardSeat = Math.sign(target.z - object.parent!.getWorldPosition(new THREE.Vector3()).z);
          walkUp(id, target.x, target.z + towardSeat * 0.9, target.x, target.y, target.z);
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

      // 4. Rich environmental decor counts: 16+ potted trees, 12+ neon pillars
      const plantCalls = instantiateSpy.mock.calls.filter(
        (c) => c[0] === 'potted_plant',
      );
      const pillarCalls = instantiateSpy.mock.calls.filter(
        (c) => c[0] === 'neon_pillar',
      );
      expect(plantCalls.length).toBeGreaterThanOrEqual(16);
      expect(pillarCalls.length).toBeGreaterThanOrEqual(12);

      quotaBoard.dispose();
    } finally {
      mockDoc.restore();
    }
  });
});
