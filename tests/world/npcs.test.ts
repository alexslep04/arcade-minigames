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

  it('routes an NPC from Lobby node 0 to the Grand Lucky Lounge through the sole East Corridor archway (15.0, 0.0) without crossing any 62x46m wall, island, pillar, bar, or casino table', () => {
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
      // Lobby-to-Hall divider walls (z = -13.0)
      { name: 'lobby_div_west', minX: -15.0, maxX: -5.0, minZ: -13.18, maxZ: -12.82 },
      { name: 'lobby_div_east', minX: 3.0, maxX: 13.0, minZ: -13.18, maxZ: -12.82 },
      // East Corridor & Grand Lucky Lounge partition walls (x = 13..17, archway z ∈ [-3, 3])
      { name: 'lounge_west_north', minX: 12.82, maxX: 13.18, minZ: -23.0, maxZ: -3.0 },
      { name: 'lounge_west_south', minX: 12.82, maxX: 13.18, minZ: 3.0, maxZ: 23.0 },
      { name: 'corridor_wall_north', minX: 13.0, maxX: 17.0, minZ: -3.18, maxZ: -2.82 },
      { name: 'corridor_wall_south', minX: 13.0, maxX: 17.0, minZ: 2.82, maxZ: 3.18 },
      { name: 'lounge_east_north', minX: 16.82, maxX: 17.18, minZ: -23.0, maxZ: -3.0 },
      { name: 'lounge_east_south', minX: 16.82, maxX: 17.18, minZ: 3.0, maxZ: 23.0 },
      // Separate Enclosed Restroom walls (x ∈ [-31, -21], z ∈ [-18, -4])
      { name: 'restroom_wall_east', minX: -21.17, maxX: -20.83, minZ: -18.0, maxZ: -4.0 },
      { name: 'restroom_wall_north', minX: -31.0, maxX: -21.0, minZ: -18.17, maxZ: -17.83 },
      { name: 'restroom_wall_south', minX: -31.0, maxX: -21.0, minZ: -4.17, maxZ: -3.83 },
      // "The Token Tap" Bar partition walls, counter, stools & booths
      { name: 'bar_wall_north_west', minX: -31.0, maxX: -20.0, minZ: 1.83, maxZ: 2.17 },
      { name: 'bar_wall_north_east_stub', minX: -16.0, maxX: -15.0, minZ: 1.83, maxZ: 2.17 },
      { name: 'bar_wall_east_north', minX: -15.18, maxX: -14.82, minZ: 2.0, maxZ: 10.0 },
      { name: 'bar_wall_east_south', minX: -15.18, maxX: -14.82, minZ: 14.0, maxZ: 23.0 },
      { name: 'bar_counter', minX: -27.84, maxX: -26.96, minZ: 9.78, maxZ: 14.22 },
      { name: 'bartender_npc', minX: -28.6, maxX: -27.9, minZ: 11.65, maxZ: 12.35 },
      { name: 'bar_stool_0', minX: -26.54, maxX: -26.06, minZ: 9.56, maxZ: 10.04 },
      { name: 'bar_stool_1', minX: -26.54, maxX: -26.06, minZ: 10.76, maxZ: 11.24 },
      { name: 'bar_stool_2', minX: -26.54, maxX: -26.06, minZ: 12.76, maxZ: 13.24 },
      { name: 'bar_stool_3', minX: -26.54, maxX: -26.06, minZ: 13.96, maxZ: 14.44 },
      { name: 'bar_booth_0', minX: -27.85, maxX: -26.15, minZ: 20.03, maxZ: 21.67 },
      { name: 'bar_booth_1', minX: -23.35, maxX: -21.65, minZ: 20.03, maxZ: 21.67 },
      { name: 'bar_booth_2', minX: -18.85, maxX: -17.15, minZ: 20.03, maxZ: 21.67 },
      // North Lobby Manager Desk & Prize Counter
      { name: 'front_counter', minX: -10.12, maxX: -4.28, minZ: -18.04, maxZ: -16.96 },
      { name: 'prize_counter', minX: 4.95, maxX: 5.85, minZ: -17.86, maxZ: -17.14 },
      // 4 Arcade Cabinet Islands (17 playable + 4 decorative OOO)
      { name: 'island_1', minX: -9.05, maxX: -6.95, minZ: -9.0, maxZ: -3.0 },
      { name: 'island_2', minX: 2.95, maxX: 5.05, minZ: -9.0, maxZ: -3.0 },
      { name: 'island_3', minX: -8.2, maxX: -1.8, minZ: 4.45, maxZ: 6.55 },
      { name: 'island_4', minX: 1.8, maxX: 8.2, minZ: 4.45, maxZ: 6.55 },
      // Architectural Neon Pillars
      { name: 'pillar_nw', minX: -13.52, maxX: -12.88, minZ: -9.52, maxZ: -8.88 },
      { name: 'pillar_ne', minX: 10.88, maxX: 11.52, minZ: -9.52, maxZ: -8.88 },
      { name: 'pillar_sw', minX: -13.52, maxX: -12.88, minZ: 8.48, maxZ: 9.12 },
      { name: 'pillar_se', minX: 10.88, maxX: 11.52, minZ: 8.48, maxZ: 9.12 },
      // Waiting Benches (Lobby NW, Lobby NE, South Hall off-center)
      { name: 'bench_lobby_nw', minX: -11.52, maxX: -9.48, minZ: -22.14, maxZ: -21.46 },
      { name: 'bench_lobby_ne', minX: 6.98, maxX: 9.02, minZ: -22.14, maxZ: -21.46 },
      { name: 'bench_south_hall', minX: 3.48, maxX: 5.52, minZ: 14.16, maxZ: 14.84 },
      // Vending Machines
      { name: 'vending_nw_0', minX: -30.66, maxX: -29.74, minZ: -21.5, maxZ: -20.5 },
      { name: 'vending_nw_1', minX: -30.66, maxX: -29.74, minZ: -19.9, maxZ: -18.9 },
      { name: 'vending_west_0', minX: -30.66, maxX: -29.74, minZ: -2.3, maxZ: -1.3 },
      { name: 'vending_west_1', minX: -30.66, maxX: -29.74, minZ: -0.7, maxZ: 0.3 },
      { name: 'vending_se_0', minX: 11.64, maxX: 12.56, minZ: 15.5, maxZ: 16.5 },
      { name: 'vending_se_1', minX: 11.64, maxX: 12.56, minZ: 17.3, maxZ: 18.3 },
      // South Lounge seating booths & Trophy Display Cases
      { name: 'south_booth_0', minX: -10.82, maxX: -8.18, minZ: 20.45, maxZ: 22.35 },
      { name: 'south_booth_1', minX: -2.32, maxX: 0.32, minZ: 20.45, maxZ: 22.35 },
      { name: 'south_booth_2', minX: 6.18, maxX: 8.82, minZ: 20.45, maxZ: 22.35 },
      { name: 'display_case_0', minX: 11.8, maxX: 12.6, minZ: 19.1, maxZ: 20.5 },
      { name: 'display_case_1', minX: 11.8, maxX: 12.6, minZ: 20.9, maxZ: 22.3 },
      // Potted Plants
      { name: 'plant_0', minX: -14.1, maxX: -13.5, minZ: -21.8, maxZ: -21.2 },
      { name: 'plant_1', minX: 11.2, maxX: 11.8, minZ: -21.8, maxZ: -21.2 },
      { name: 'plant_2', minX: 11.7, maxX: 12.3, minZ: -4.5, maxZ: -3.9 },
      { name: 'plant_3', minX: 11.7, maxX: 12.3, minZ: 3.9, maxZ: 4.5 },
      { name: 'plant_4', minX: 17.9, maxX: 18.5, minZ: -4.5, maxZ: -3.9 },
      { name: 'plant_5', minX: 17.9, maxX: 18.5, minZ: 3.9, maxZ: 4.5 },
      // Trash Bins
      { name: 'trash_0', minX: -4.44, maxX: -3.96, minZ: -22.04, maxZ: -21.56 },
      { name: 'trash_1', minX: -20.44, maxX: -19.96, minZ: -17.44, maxZ: -16.96 },
      { name: 'trash_2', minX: 11.96, maxX: 12.44, minZ: -11.74, maxZ: -11.26 },
      { name: 'trash_3', minX: -14.44, maxX: -13.96, minZ: 2.96, maxZ: 3.44 },
      // Casino Tables & VIP Booth in Grand Lucky Lounge
      { name: 'blackjack_table', minX: 21.7, maxX: 24.3, minZ: -16.18, maxZ: -14.82 },
      { name: 'baccarat_table', minX: 21.7, maxX: 24.3, minZ: -8.18, maxZ: -6.82 },
      { name: 'roulette_table', minX: 21.16, maxX: 24.84, minZ: 2.66, maxZ: 4.34 },
      { name: 'dice_table', minX: 21.7, maxX: 24.3, minZ: 11.32, maxZ: 12.68 },
      { name: 'slots_bank', minX: 29.76, maxX: 30.64, minZ: -5.45, maxZ: 5.45 },
      { name: 'franks_vip_booth', minX: 27.85, maxX: 30.3, minZ: 18.45, maxZ: 21.38 },
    ];

    // Verify graph spans all 6 major zones
    expect(graph.some((n) => n.x >= -15 && n.x <= 13 && n.z < -13)).toBe(true); // Lobby
    expect(graph.some((n) => n.x >= -15 && n.x <= 13 && n.z >= -13 && n.z <= 15)).toBe(true); // Arcade Hall
    expect(graph.some((n) => n.x >= -15 && n.x <= 13 && n.z > 15)).toBe(true); // South Lounge
    expect(graph.some((n) => n.x >= -21 && n.x < -15 && n.z < 2)).toBe(true); // West Corridor
    expect(graph.some((n) => n.x < -15 && n.z >= 2)).toBe(true); // Token Tap Bar
    expect(graph.some((n) => n.x >= 17)).toBe(true); // Grand Lucky Lounge

    // Verify every graph edge is symmetric, connected from Lobby node 0, and obstacle-free,
    // and that the East Corridor archway (z ∈ [-3, 3]) is the SOLE crossing into x >= 17.
    let loungeCrossings = 0;
    for (let i = 0; i < graph.length; i++) {
      const a = graph[i];
      for (const j of a.neighbors) {
        const b = graph[j];
        expect(b.neighbors).toContain(i);
        if (a.x < 17 && b.x >= 17) {
          loungeCrossings++;
          expect(a.z).toBeGreaterThanOrEqual(-3);
          expect(a.z).toBeLessThanOrEqual(3);
          expect(b.z).toBeGreaterThanOrEqual(-3);
          expect(b.z).toBeLessThanOrEqual(3);
        }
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
    expect(loungeCrossings).toBe(1);

    // Spawn an NPC at Lobby node 0 (-1.0, -19.5) and force it to choose Lounge node (19.2, -11.5)
    const lobbyNode = graph[0];
    const loungeNodeIdx = graph.findIndex((n) => n.x === 19.2 && n.z === -11.5);
    const corridorIdx = graph.findIndex((n) => n.x === 15.0 && n.z === 0.0);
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

    // Step NPC until arrival at Grand Lucky Lounge node, recording its trajectory
    let passedThroughCorridor = false;
    let prevX = npc.x;
    let prevZ = npc.z;
    for (let step = 0; step < 800 && (npc.activity as string) === 'roaming'; step++) {
      stepNpcAgent(npc, 0.1, graph, SAMPLE_SPOTS, null, undefined, () => 0.5);

      // Must never cross the solid Lucky Lounge wall segments (x = 13 or x = 17 outside z ∈ [-3, 3])
      expect(
        segmentIntersectsAabb(prevX, prevZ, npc.x, npc.z, 12.82, 13.18, -23.0, -3.0),
      ).toBe(false);
      expect(
        segmentIntersectsAabb(prevX, prevZ, npc.x, npc.z, 12.82, 13.18, 3.0, 23.0),
      ).toBe(false);
      expect(
        segmentIntersectsAabb(prevX, prevZ, npc.x, npc.z, 16.82, 17.18, -23.0, -3.0),
      ).toBe(false);
      expect(
        segmentIntersectsAabb(prevX, prevZ, npc.x, npc.z, 16.82, 17.18, 3.0, 23.0),
      ).toBe(false);

      if (Math.hypot(npc.x - 15.0, npc.z - 0.0) <= 0.25) {
        passedThroughCorridor = true;
      }
      prevX = npc.x;
      prevZ = npc.z;
    }

    expect(passedThroughCorridor).toBe(true);
    expect(npc.activity).toBe('lounging');
    expect(Math.hypot(npc.x - 19.2, npc.z - -11.5)).toBeLessThanOrEqual(0.2);
  });
});

describe('NpcManager', () => {
  it('spawns 10 uniquely tinted customer NPCs across the expanded nav graph, animates Loan Shark, vacates player machine, and disposes cleanly', async () => {
    const scene = new THREE.Scene();
    const assets = new AssetRegistry();
    const waypoints = createArcadeNavigationGraph();
    const anchors: CabinetAnchor[] = SAMPLE_SPOTS.map((s) => ({
      machineId: s.machineId,
      position: new THREE.Vector3(s.x, 0, s.z),
      facingYaw: s.yaw,
    }));

    const loanShark = new THREE.Group();
    loanShark.position.set(28.2, 0, 18.8);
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
    expect(agents).toHaveLength(10);
    // 1 loanShark + 10 customer NPCs in scene
    expect(scene.children).toHaveLength(11);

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
    expect(shirtMaterials.size).toBe(10);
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
    const waypoints = createArcadeNavigationGraph();
    const anchors: CabinetAnchor[] = SAMPLE_SPOTS.map((s) => ({
      machineId: s.machineId,
      position: new THREE.Vector3(s.x, 0, s.z),
      facingYaw: s.yaw,
    }));

    const manager = await NpcManager.create(scene, assets, waypoints, anchors, null);
    expect(manager.getAgents()).toHaveLength(10);
    manager.update(0.05, null);
    manager.dispose();
    expect(scene.children).toHaveLength(0);
    expect(manager.getAgents()).toHaveLength(0);
  });
});
