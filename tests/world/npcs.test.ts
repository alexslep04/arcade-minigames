import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { MachineId } from '../../src/sim/types';
import { AssetRegistry } from '../../src/world/assets';
import {
  NpcManager,
  createCustomerNpcState,
  stepNpcAgent,
  type MachineSpot,
  type WaypointXZ,
} from '../../src/world/npcs';
import type { CabinetAnchor } from '../../src/world/scene';

const SAMPLE_WAYPOINTS: WaypointXZ[] = [
  { x: 0, z: -5 },
  { x: -4, z: 2 },
  { x: 6, z: 1 },
];

const SAMPLE_SPOTS: MachineSpot[] = [
  { machineId: 'snake', x: -12.17, z: -2.2, yaw: -Math.PI / 2 },
  { machineId: 'pong_blitz', x: -2.0, z: 3.67, yaw: 0 },
];

describe('NPC pure state machine (createCustomerNpcState / stepNpcAgent)', () => {
  it('moves a roaming NPC smoothly toward its target at ~1.6 m/s and faces movement direction', () => {
    const npc = createCustomerNpcState('npc-0', 0, 0);
    npc.targetX = 4;
    npc.targetZ = 0;
    npc.targetMachineId = null;

    stepNpcAgent(npc, 1.0, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null);

    expect(npc.activity).toBe('roaming');
    expect(npc.x).toBeCloseTo(1.6, 4);
    expect(npc.z).toBeCloseTo(0, 4);
    expect(npc.yaw).toBeCloseTo(Math.PI / 2, 4);
    expect(npc.distracted).toBe(false);
    expect(npc.animPhase).toBeGreaterThan(0);
  });

  it('transitions to playing_machine on arrival at an unoccupied MachineSpot, sets distracted=true, and aligns yaw', () => {
    const npc = createCustomerNpcState('npc-1', -12.05, -2.2);
    npc.targetX = -12.17;
    npc.targetZ = -2.2;
    npc.targetMachineId = 'snake';

    stepNpcAgent(npc, 0.2, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, undefined, () => 0.5);

    expect(npc.activity).toBe('playing_machine');
    expect(npc.distracted).toBe(true);
    expect(npc.x).toBeCloseTo(-12.17, 5);
    expect(npc.z).toBeCloseTo(-2.2, 5);
    expect(npc.yaw).toBeCloseTo(-Math.PI / 2, 5);
    expect(npc.stateTimer).toBeCloseTo(13, 5);
  });

  it('transitions to lounging on arrival at a non-machine waypoint', () => {
    const npc = createCustomerNpcState('npc-2', 0.05, -5.05);
    npc.targetX = 0;
    npc.targetZ = -5;
    npc.targetMachineId = null;

    stepNpcAgent(npc, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, undefined, () => 0.5);

    expect(npc.activity).toBe('lounging');
    expect(npc.distracted).toBe(false);
    expect(npc.stateTimer).toBeCloseTo(5.5, 5);
  });

  it('immediately vacates playing_machine when occupiedByPlayer matches targetMachineId', () => {
    const npc = createCustomerNpcState('npc-3', -12.17, -2.2);
    npc.activity = 'playing_machine';
    npc.targetX = -12.17;
    npc.targetZ = -2.2;
    npc.targetMachineId = 'snake';
    npc.distracted = true;
    npc.stateTimer = 12;

    stepNpcAgent(npc, 0.016, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, 'snake', undefined, () => 0.2);

    expect(npc.activity).toBe('roaming');
    expect(npc.distracted).toBe(false);
    expect(npc.targetMachineId).toBeNull();
    expect(
      SAMPLE_WAYPOINTS.some((wp) => wp.x === npc.targetX && wp.z === npc.targetZ),
    ).toBe(true);
  });

  it('prevents two NPCs from claiming the same MachineSpot via takenMachines', () => {
    const taken = new Set<MachineId>();

    // NPC 1 finishes lounging and picks a machine spot (rng=0 < 0.55)
    const npc1 = createCustomerNpcState('npc-a', 0, -5);
    npc1.activity = 'lounging';
    npc1.stateTimer = 0.05;
    stepNpcAgent(npc1, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, taken, () => 0);

    expect(npc1.activity).toBe('roaming');
    expect(npc1.targetMachineId).toBe('snake');
    taken.add(npc1.targetMachineId!);

    // NPC 2 finishes lounging with same rng=0; must skip 'snake' and pick 'pong_blitz'
    const npc2 = createCustomerNpcState('npc-b', 6, 1);
    npc2.activity = 'lounging';
    npc2.stateTimer = 0.05;
    stepNpcAgent(npc2, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, taken, () => 0);

    expect(npc2.activity).toBe('roaming');
    expect(npc2.targetMachineId).toBe('pong_blitz');
    taken.add(npc2.targetMachineId!);

    // NPC 3 arrives at 'snake' while 'snake' is already taken -> lounges instead of playing
    const npc3 = createCustomerNpcState('npc-c', -12.15, -2.2);
    npc3.targetX = -12.17;
    npc3.targetZ = -2.2;
    npc3.targetMachineId = 'snake';
    stepNpcAgent(npc3, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, taken, () => 0.4);

    expect(npc3.activity).toBe('lounging');
    expect(npc3.distracted).toBe(false);
    expect(npc3.targetMachineId).toBeNull();
  });

  it('transitions from playing_machine back to roaming when stateTimer expires', () => {
    const npc = createCustomerNpcState('npc-4', -2.0, 3.67);
    npc.activity = 'playing_machine';
    npc.targetMachineId = 'pong_blitz';
    npc.distracted = true;
    npc.stateTimer = 0.05;

    stepNpcAgent(npc, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, undefined, () => 0.9);

    expect(npc.activity).toBe('roaming');
    expect(npc.distracted).toBe(false);
    expect(npc.targetMachineId).toBeNull();
  });
});

describe('NpcManager', () => {
  it('spawns 7 uniquely tinted customer NPCs, animates Loan Shark, vacates player machine, and disposes cleanly', async () => {
    const scene = new THREE.Scene();
    const assets = new AssetRegistry();
    const waypoints = SAMPLE_WAYPOINTS.map((w) => new THREE.Vector3(w.x, 0, w.z));
    const anchors: CabinetAnchor[] = SAMPLE_SPOTS.map((s) => ({
      machineId: s.machineId,
      position: new THREE.Vector3(s.x, 0, s.z),
      facingYaw: s.yaw,
    }));

    const loanShark = new THREE.Group();
    loanShark.position.set(12.2, 0, 7.6);
    loanShark.rotation.y = -Math.PI * 0.72;
    scene.add(loanShark);

    const manager = await NpcManager.create(
      scene,
      assets,
      waypoints,
      anchors,
      loanShark,
    );

    const agents = manager.getAgents();
    expect(agents).toHaveLength(7);
    // 1 loanShark + 7 customer NPCs in scene
    expect(scene.children).toHaveLength(8);

    // Verify customer NPCs have distinct shirt material instances and unique tints
    const customerObjects = scene.children.filter((obj) => obj !== loanShark);
    const shirtColors = new Set<number>();
    const shirtMaterials = new Set<THREE.Material>();
    for (const obj of customerObjects) {
      obj.traverse((child) => {
        if (child instanceof THREE.Mesh && child.userData.tintRole === 'shirt') {
          const mat = child.material as THREE.MeshStandardMaterial;
          shirtColors.add(mat.color.getHex());
          shirtMaterials.add(mat);
        }
      });
    }
    expect(shirtMaterials.size).toBe(7);
    expect(shirtColors.size).toBeGreaterThan(1);

    const baseSharkY = loanShark.position.y;
    const baseSharkRotY = loanShark.rotation.y;
    manager.update(0.25, null);

    expect(
      loanShark.position.y !== baseSharkY || loanShark.rotation.y !== baseSharkRotY,
    ).toBe(true);

    // If an agent was playing 'snake', activePlayerMachine='snake' forces immediate vacate
    const firstAgent = agents[0] as {
      activity: string;
      targetMachineId: MachineId | null;
      distracted: boolean;
    };
    firstAgent.activity = 'playing_machine';
    firstAgent.targetMachineId = 'snake';
    firstAgent.distracted = true;

    manager.update(0.016, 'snake');
    expect(firstAgent.activity).toBe('roaming');
    expect(firstAgent.distracted).toBe(false);
    expect(firstAgent.targetMachineId).toBeNull();

    // Spy on dispose of one customer material to ensure clean disposal
    const sampleShirtMat = Array.from(shirtMaterials)[0];
    const disposeSpy = vi.spyOn(sampleShirtMat, 'dispose');

    manager.dispose();
    expect(disposeSpy).toHaveBeenCalled();
    // Customer NPCs removed, loanShark remains in scene
    expect(scene.children).toEqual([loanShark]);
  });

  it('works cleanly when loanSharkObject is null', async () => {
    const scene = new THREE.Scene();
    const assets = new AssetRegistry();
    const waypoints = SAMPLE_WAYPOINTS.map((w) => new THREE.Vector3(w.x, 0, w.z));
    const anchors: CabinetAnchor[] = SAMPLE_SPOTS.map((s) => ({
      machineId: s.machineId,
      position: new THREE.Vector3(s.x, 0, s.z),
      facingYaw: s.yaw,
    }));

    const manager = await NpcManager.create(scene, assets, waypoints, anchors, null);
    expect(manager.getAgents()).toHaveLength(7);
    manager.update(0.05, null);
    manager.dispose();
    expect(scene.children).toHaveLength(0);
    expect(manager.getAgents()).toHaveLength(0);
  });
});
