import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_MACHINE_IDS, LOCAL_PLAYER_ID } from '../../src/sim/config';
import { createInitialState, dispatch } from '../../src/sim/engine';
import type { GameState } from '../../src/sim/types';
import {
  AssetRegistry,
  MACHINE_ASSET_ID,
  bindLiveScreenTexture,
  clearLiveScreenTextures,
  updateLiveScreenTextures,
  type AssetId,
} from '../../src/world/assets';
import {
  InteractableManager,
  type BlackjackSeatId,
  type RouletteSeatId,
  type SlotInteractableId,
} from '../../src/world/interactables';
import { QuotaBoard } from '../../src/world/quotaBoard';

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
      expect(MACHINE_ASSET_ID[machineId]).toBe(`${machineId}_cabinet`);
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
