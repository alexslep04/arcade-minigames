import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { MachineId } from '../../src/sim/types';
import { AssetRegistry } from '../../src/world/assets';
import {
  NpcManager,
  createCustomerNpcState,
  findWaypointIndexPath,
  stepNpcAgent,
  type MachineSpot,
  type WaypointXZ,
} from '../../src/world/npcs';
import {
  createArcadeNavigationGraph,
  type CabinetAnchor,
} from '../../src/world/scene';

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

  it('routes an NPC from a Lobby node to a Lucky Lounge node through the East Corridor (7.85, 0.0) without crossing solid walls, pillars, bar counter, or islands', () => {
    const graph = createArcadeNavigationGraph();

    // Helper: segment vs axis-aligned box intersection (slab test)
    const segmentIntersectsAabb = (
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      minX: number,
      maxX: number,
      minZ: number,
      maxZ: number,
    ): boolean => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      let tMin = 0;
      let tMax = 1;

      if (Math.abs(dx) < 1e-8) {
        if (x0 < minX || x0 > maxX) return false;
      } else {
        let t1 = (minX - x0) / dx;
        let t2 = (maxX - x0) / dx;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) return false;
      }

      if (Math.abs(dz) < 1e-8) {
        if (z0 < minZ || z0 > maxZ) return false;
      } else {
        let t1 = (minZ - z0) / dz;
        let t2 = (maxZ - z0) / dz;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) return false;
      }

      return tMin <= tMax;
    };

    const solidObstacles = [
      // East Corridor & Lucky Lounge partition walls
      { name: 'lounge_west_north', minX: 6.32, maxX: 6.68, minZ: -13.0, maxZ: -2.0 },
      { name: 'lounge_west_south', minX: 6.32, maxX: 6.68, minZ: 2.0, maxZ: 13.0 },
      { name: 'corridor_wall_north', minX: 6.5, maxX: 9.2, minZ: -2.18, maxZ: -1.82 },
      { name: 'corridor_wall_south', minX: 6.5, maxX: 9.2, minZ: 1.82, maxZ: 2.18 },
      { name: 'lounge_east_north', minX: 9.02, maxX: 9.38, minZ: -13.0, maxZ: -2.0 },
      { name: 'lounge_east_south', minX: 9.02, maxX: 9.38, minZ: 2.0, maxZ: 13.0 },
      // Separate Restroom walls
      { name: 'restroom_wall_east', minX: -13.17, maxX: -12.83, minZ: -5.0, maxZ: 3.0 },
      { name: 'restroom_wall_north', minX: -18.0, maxX: -13.0, minZ: -5.17, maxZ: -4.83 },
      { name: 'restroom_wall_south', minX: -18.0, maxX: -13.0, minZ: 2.83, maxZ: 3.17 },
      // "The Token Tap" Bar partition walls & bar counter
      { name: 'bar_wall_north', minX: -18.0, maxX: -10.0, minZ: 4.83, maxZ: 5.17 },
      { name: 'bar_wall_east_north', minX: -10.18, maxX: -9.82, minZ: 5.0, maxZ: 6.2 },
      { name: 'bar_wall_east_south', minX: -10.18, maxX: -9.82, minZ: 9.4, maxZ: 13.0 },
      { name: 'bar_counter', minX: -15.84, maxX: -14.96, minZ: 6.78, maxZ: 11.22 },
      // Front Counter
      { name: 'front_counter', minX: -2.92, maxX: 2.92, minZ: -10.74, maxZ: -9.66 },
      // Cabinet Islands A, B, C
      { name: 'island_a', minX: -6.25, maxX: -4.15, minZ: -3.2, maxZ: 1.8 },
      { name: 'island_b', minX: -0.45, maxX: 1.65, minZ: -3.2, maxZ: 1.8 },
      { name: 'island_c', minX: -5.6, maxX: 1.6, minZ: 5.75, maxZ: 7.85 },
      // Architectural Neon Pillars
      { name: 'pillar_nw', minX: -8.82, maxX: -8.18, minZ: -6.52, maxZ: -5.88 },
      { name: 'pillar_ne', minX: 4.48, maxX: 5.12, minZ: -6.52, maxZ: -5.88 },
      { name: 'pillar_sw', minX: -8.82, maxX: -8.18, minZ: 3.28, maxZ: 3.92 },
      { name: 'pillar_se', minX: 4.48, maxX: 5.12, minZ: 4.88, maxZ: 5.52 },
      // Casino Tables in Expanded Lucky Lounge
      { name: 'blackjack_table', minX: 11.9, maxX: 14.5, minZ: -6.68, maxZ: -5.32 },
      { name: 'roulette_table', minX: 11.36, maxX: 15.04, minZ: 3.36, maxZ: 5.04 },
    ];

    // Verify every graph edge is symmetric, connected, and obstacle-free
    for (let i = 0; i < graph.length; i++) {
      const a = graph[i];
      for (const j of a.neighbors) {
        const b = graph[j];
        expect(b.neighbors).toContain(i);
        for (const obs of solidObstacles) {
          expect(
            segmentIntersectsAabb(
              a.x,
              a.z,
              b.x,
              b.z,
              obs.minX,
              obs.maxX,
              obs.minZ,
              obs.maxZ,
            ),
            `Edge ${i} -> ${j} must not cross ${obs.name}`,
          ).toBe(false);
        }
      }
      expect(findWaypointIndexPath(graph, 0, i)).not.toBeNull();
    }

    // Spawn an NPC at Lobby node 0 (0.0, -7.6) and force it to choose Lounge node (10.6, -3.4)
    const lobbyNode = graph[0];
    const loungeNodeIdx = graph.findIndex((n) => n.x === 10.6 && n.z === -3.4);
    const corridorIdx = graph.findIndex((n) => n.x === 7.85 && n.z === 0.0);
    expect(loungeNodeIdx).toBeGreaterThan(-1);
    expect(corridorIdx).toBeGreaterThan(-1);

    const npc = createCustomerNpcState('npc-lounge-trip', lobbyNode.x, lobbyNode.z);
    npc.activity = 'lounging';
    npc.stateTimer = 0.01;

    // 1st rng() >= 0.55 skips machine spots; 2nd rng() selects loungeNodeIdx from farWaypoints
    const poolIndex = loungeNodeIdx - 1;
    const rngValues = [0.9, (poolIndex + 0.5) / (graph.length - 1), 0.5];
    let rngCursor = 0;
    const scriptedRng = () => rngValues[Math.min(rngCursor++, rngValues.length - 1)];

    // Trigger destination selection
    stepNpcAgent(npc, 0.05, graph, SAMPLE_SPOTS, null, undefined, scriptedRng);
    expect(npc.activity).toBe('roaming');

    // Step NPC until arrival at Lucky Lounge node, recording its trajectory
    let passedThroughCorridor = false;
    let prevX = npc.x;
    let prevZ = npc.z;
    for (let step = 0; step < 500 && (npc.activity as string) === 'roaming'; step++) {
      stepNpcAgent(npc, 0.1, graph, SAMPLE_SPOTS, null, undefined, () => 0.5);

      // Must never cross the solid Lucky Lounge wall segments (x = 6.5 or x = 9.2 outside z ∈ [-2, 2])
      expect(
        segmentIntersectsAabb(prevX, prevZ, npc.x, npc.z, 6.32, 6.68, -13.0, -2.0),
      ).toBe(false);
      expect(
        segmentIntersectsAabb(prevX, prevZ, npc.x, npc.z, 6.32, 6.68, 2.0, 13.0),
      ).toBe(false);
      expect(
        segmentIntersectsAabb(prevX, prevZ, npc.x, npc.z, 9.02, 9.38, -13.0, -2.0),
      ).toBe(false);
      expect(
        segmentIntersectsAabb(prevX, prevZ, npc.x, npc.z, 9.02, 9.38, 2.0, 13.0),
      ).toBe(false);

      if (Math.hypot(npc.x - 7.85, npc.z - 0.0) <= 0.25) {
        passedThroughCorridor = true;
      }
      prevX = npc.x;
      prevZ = npc.z;
    }

    expect(passedThroughCorridor).toBe(true);
    expect(npc.activity).toBe('lounging');
    expect(Math.hypot(npc.x - 10.6, npc.z - -3.4)).toBeLessThanOrEqual(0.2);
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
