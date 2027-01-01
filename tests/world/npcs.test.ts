import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { TOTAL_ARCADE_CABINET_SLOTS } from '../../src/sim/config';
import type { MachineId } from '../../src/sim/types';
import { AssetRegistry } from '../../src/world/assets';
import {
  CrowdGrid,
  PLAYER_CLEARANCE_M,
  PLAYER_WAIT_GIVE_UP_S,
  StaticObstacleGrid,
  createSteerState,
  type CrowdContext,
  type SteerState,
  type XZ,
} from '../../src/world/crowd';
import { InteractableManager, type MachineSlotInteractableId } from '../../src/world/interactables';
import { ALL_STALL_DOOR_IDS, StallOccupancy, type StallDoorId } from '../../src/world/restroomTraffic';
import { floorOf, groundY, placeOf, stairAt } from '../../src/world/floors';
import { CASINO_COUCH_SEATS } from '../../src/world/casinoFurnishing';
import { SeatOccupancy, createCasinoSeatSpot, type CasinoSeatSpot } from '../../src/world/casinoSeats';
import {
  BAR_VISIT_CHANCE,
  COUCH_POSE,
  CUSTOMER_NPC_COUNT,
  NpcManager,
  REPORTER_WALK_SPEED_MPS,
  createCustomerNpcState,
  findWaypointIndexPath,
  giveUpDestination,
  rollBarVisitSeconds,
  stepNpcAgent,
  type MachineSpot,
  type NpcAgentState,
  type WaypointXZ,
} from '../../src/world/npcs';
import {
  CLAW_MACHINE_PLACEMENTS,
  MANAGER_BOOTH_BOUNDS,
  PRIZE_COUNTER_PLACEMENT,
  TOKEN_TAP_BAR_LAYOUT,
  createArcadeNavigationGraph,
  createCustomerNavigationGraph,
  type CabinetAnchor,
} from '../../src/world/scene';
import { MAINTENANCE_ROOM_BOUNDS } from '../../src/world/maintenanceCloset';
import { STAFF_AREAS, queueReport, reporterDestination, rerouteReporters } from '../../src/reporters';
import { BAR_SEAT_IDS, TOKEN_TAP_LOUNGE_SEATS, barStoolSeatSpots } from '../../src/world/tokenTapLounge';
import { createMock2dDocument } from './mock2d';

// World XZ door-leaf centres, as ArcadeWorld.getStallDoorCenter reports them:
// layout (-35.93, z_k) in the West annex, rotated into the South and casino annexes.
const STALL_ZS = [-14.8, -12.9, -11.0, -9.1, -7.2];
const STALL_DOOR_CENTERS = Object.fromEntries(ALL_STALL_DOOR_IDS.map((id) => {
  const k = Number(id.slice(-1));
  if (id.startsWith('casino_')) return [id, { x: 33.93, z: [-9.6, -11.5, -13.4][k] }];
  return [id, id.startsWith('south_')
    ? { x: STALL_ZS[k] + 9.5, z: 35.93 - 8 }
    : { x: -35.93, z: STALL_ZS[k] }];
})) as Record<StallDoorId, { x: number; z: number }>;

const SAMPLE_WAYPOINTS: WaypointXZ[] = [
  { x: 0, z: -5 },
  { x: -4, z: 2 },
  { x: 6, z: 1 },
];

const SAMPLE_SPOTS: MachineSpot[] = [
  { slotId: 'cabinet_0', machineId: 'snake', x: -12.17, z: -2.2, yaw: -Math.PI / 2 },
  { slotId: 'cabinet_1', machineId: 'snake', x: -12.17, z: -0.4, yaw: -Math.PI / 2 },
  { slotId: 'cabinet_2', machineId: 'pong_blitz', x: -2.0, z: 3.67, yaw: 0 },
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
    npc.targetSlotId = 'cabinet_0';
    npc.targetMachineId = 'snake';

    stepNpcAgent(npc, 0.2, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, undefined, () => 0.5);

    expect(npc.activity).toBe('playing_machine');
    expect(npc.distracted).toBe(true);
    expect(npc.targetSlotId).toBe('cabinet_0');
    expect(npc.x).toBeCloseTo(-12.17, 5);
    expect(npc.z).toBeCloseTo(-2.2, 5);
    expect(npc.yaw).toBeCloseTo(-Math.PI / 2, 5);
    expect(npc.stateTimer).toBeCloseTo(13, 5);
  });

  it('reports the slot exactly once when a machine session runs out', () => {
    let seed = 1;
    const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const npc = createCustomerNpcState('npc-s', -12.17, -2.2);
    npc.targetX = -12.17;
    npc.targetZ = -2.2;
    npc.targetSlotId = 'cabinet_0';
    npc.targetMachineId = 'snake';
    expect(stepNpcAgent(npc, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, undefined, rng)).toBeNull();
    expect(npc.activity).toBe('playing_machine');

    const finished: string[] = [];
    for (let i = 0; i < 400 && npc.activity === 'playing_machine'; i++) {
      const slot = stepNpcAgent(npc, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, undefined, rng);
      if (slot !== null) finished.push(slot);
    }
    expect(finished).toEqual(['cabinet_0']);
    expect(stepNpcAgent(npc, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, undefined, rng)).toBeNull();
  });

  it('reports nothing when the player takes the cabinet', () => {
    const npc = createCustomerNpcState('npc-d', -12.17, -2.2);
    npc.activity = 'playing_machine';
    npc.targetSlotId = 'cabinet_0';
    npc.targetMachineId = 'snake';
    npc.stateTimer = 0.05;
    expect(
      stepNpcAgent(npc, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, 'cabinet_0', undefined, () => 0.5),
    ).toBeNull();
    expect(npc.activity).toBe('roaming');
  });

  it('transitions to lounging on arrival at a non-machine waypoint', () => {
    const npc = createCustomerNpcState('npc-2', 0.05, -5.05);
    npc.targetX = 0;
    npc.targetZ = -5;
    npc.targetSlotId = null;
    npc.targetMachineId = null;

    stepNpcAgent(npc, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, undefined, () => 0.5);

    expect(npc.activity).toBe('lounging');
    expect(npc.distracted).toBe(false);
    expect(npc.stateTimer).toBeCloseTo(5.5, 5);
  });

  it('vacates only the exact duplicate cabinet slot when occupiedByPlayer matches targetSlotId (Snake #1 never blocks Snake #2)', () => {
    const npcOnSnake1 = createCustomerNpcState('npc-3a', -12.17, -2.2);
    npcOnSnake1.activity = 'playing_machine';
    npcOnSnake1.targetX = -12.17;
    npcOnSnake1.targetZ = -2.2;
    npcOnSnake1.targetSlotId = 'cabinet_0';
    npcOnSnake1.targetMachineId = 'snake';
    npcOnSnake1.distracted = true;
    npcOnSnake1.stateTimer = 12;

    const npcOnSnake2 = createCustomerNpcState('npc-3b', -12.17, -0.4);
    npcOnSnake2.activity = 'playing_machine';
    npcOnSnake2.targetX = -12.17;
    npcOnSnake2.targetZ = -0.4;
    npcOnSnake2.targetSlotId = 'cabinet_1';
    npcOnSnake2.targetMachineId = 'snake';
    npcOnSnake2.distracted = true;
    npcOnSnake2.stateTimer = 12;

    stepNpcAgent(npcOnSnake1, 0.016, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, 'cabinet_0', undefined, () => 0.2);
    stepNpcAgent(npcOnSnake2, 0.016, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, 'cabinet_0', undefined, () => 0.2);

    // NPC on cabinet_0 vacated; NPC on cabinet_1 (also Snake!) kept playing undisturbed
    expect(npcOnSnake1.activity).toBe('roaming');
    expect(npcOnSnake1.distracted).toBe(false);
    expect(npcOnSnake1.targetSlotId).toBeNull();
    expect(npcOnSnake1.targetMachineId).toBeNull();
    expect(
      SAMPLE_WAYPOINTS.some((wp) => wp.x === npcOnSnake1.targetX && wp.z === npcOnSnake1.targetZ),
    ).toBe(true);

    expect(npcOnSnake2.activity).toBe('playing_machine');
    expect(npcOnSnake2.targetSlotId).toBe('cabinet_1');
    expect(npcOnSnake2.distracted).toBe(true);
  });

  it('prevents two NPCs from claiming the same physical cabinet slot while allowing both duplicate Snake slots to be played simultaneously', () => {
    const taken = new Set<string>();

    // NPC 1 finishes lounging and picks cabinet_0 (Snake #1)
    const npc1 = createCustomerNpcState('npc-a', 0, -5);
    npc1.activity = 'lounging';
    npc1.stateTimer = 0.05;
    stepNpcAgent(npc1, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, taken, () => 0);

    expect(npc1.activity).toBe('roaming');
    expect(npc1.targetSlotId).toBe('cabinet_0');
    expect(npc1.targetMachineId).toBe('snake');
    taken.add(npc1.targetSlotId!);

    // NPC 2 finishes lounging with same rng=0; skips cabinet_0 and picks cabinet_1 (Snake #2!)
    const npc2 = createCustomerNpcState('npc-b', 6, 1);
    npc2.activity = 'lounging';
    npc2.stateTimer = 0.05;
    stepNpcAgent(npc2, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, taken, () => 0);

    expect(npc2.activity).toBe('roaming');
    expect(npc2.targetSlotId).toBe('cabinet_1');
    expect(npc2.targetMachineId).toBe('snake');
    taken.add(npc2.targetSlotId!);

    // NPC 3 arrives at cabinet_0 while cabinet_0 is already taken -> lounges instead of playing
    const npc3 = createCustomerNpcState('npc-c', -12.15, -2.2);
    npc3.targetX = -12.17;
    npc3.targetZ = -2.2;
    npc3.targetSlotId = 'cabinet_0';
    npc3.targetMachineId = 'snake';
    stepNpcAgent(npc3, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, taken, () => 0.4);

    expect(npc3.activity).toBe('lounging');
    expect(npc3.distracted).toBe(false);
    expect(npc3.targetSlotId).toBeNull();
    expect(npc3.targetMachineId).toBeNull();
  });

  it('transitions from playing_machine back to roaming when stateTimer expires', () => {
    const npc = createCustomerNpcState('npc-4', -2.0, 3.67);
    npc.activity = 'playing_machine';
    npc.targetSlotId = 'cabinet_2';
    npc.targetMachineId = 'pong_blitz';
    npc.distracted = true;
    npc.stateTimer = 0.05;

    stepNpcAgent(npc, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, undefined, () => 0.9);

    expect(npc.activity).toBe('roaming');
    expect(npc.distracted).toBe(false);
    expect(npc.targetSlotId).toBeNull();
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
      // West Exterior Wall (x = -31, doorway cutout z ∈ [-11.4, -9.6])
      { name: 'west_wall_north', minX: -31.34, maxX: -31.0, minZ: -23.5, maxZ: -11.4 },
      { name: 'west_wall_south', minX: -31.34, maxX: -31.0, minZ: -9.6, maxZ: 23.5 },
      // "The Token Tap" Bar partition walls, counter, stools & booths
      { name: 'bar_wall_north_west', minX: -31.0, maxX: -20.0, minZ: 1.83, maxZ: 2.17 },
      { name: 'bar_wall_north_east_stub', minX: -16.0, maxX: -15.0, minZ: 1.83, maxZ: 2.17 },
      { name: 'bar_wall_east_north', minX: -15.18, maxX: -14.82, minZ: 2.0, maxZ: 10.0 },
      { name: 'bar_wall_east_south', minX: -15.18, maxX: -14.82, minZ: 14.0, maxZ: 23.0 },
      { name: 'bar_counter', minX: -27.76, maxX: -26.96, minZ: 10.12, maxZ: 13.88 },
      { name: 'bartender_npc', minX: -28.6, maxX: -27.9, minZ: 11.65, maxZ: 12.35 },
      { name: 'bar_stool_0', minX: -26.54, maxX: -26.06, minZ: 9.56, maxZ: 10.04 },
      { name: 'bar_stool_1', minX: -26.54, maxX: -26.06, minZ: 10.76, maxZ: 11.24 },
      { name: 'bar_stool_2', minX: -26.54, maxX: -26.06, minZ: 12.76, maxZ: 13.24 },
      { name: 'bar_stool_3', minX: -26.54, maxX: -26.06, minZ: 13.96, maxZ: 14.44 },
      { name: 'bar_booth_0', minX: -27.85, maxX: -26.15, minZ: 20.03, maxZ: 21.67 },
      { name: 'bar_booth_1', minX: -23.35, maxX: -21.65, minZ: 20.03, maxZ: 21.67 },
      { name: 'bar_booth_2', minX: -18.85, maxX: -17.15, minZ: 20.03, maxZ: 21.67 },
      // 4-Sided Enclosed Manager Booth, the Lost & Found bin beside it and the Prize Counter kiosk
      {
        name: 'manager_booth_enclosed',
        minX: MANAGER_BOOTH_BOUNDS.minX - 0.18,
        maxX: MANAGER_BOOTH_BOUNDS.maxX + 0.18,
        minZ: MANAGER_BOOTH_BOUNDS.minZ - 0.18,
        maxZ: MANAGER_BOOTH_BOUNDS.maxZ,
      },
      {
        name: 'lost_and_found',
        minX: MANAGER_BOOTH_BOUNDS.lostFoundX - 0.4,
        maxX: MANAGER_BOOTH_BOUNDS.lostFoundX + 0.4,
        minZ: MANAGER_BOOTH_BOUNDS.lostFoundZ - 0.3,
        maxZ: MANAGER_BOOTH_BOUNDS.lostFoundZ + 0.3,
      },
      {
        name: 'prize_counter',
        minX: PRIZE_COUNTER_PLACEMENT.x - 0.45,
        maxX: PRIZE_COUNTER_PLACEMENT.x + 0.45,
        minZ: PRIZE_COUNTER_PLACEMENT.z - 0.36,
        maxZ: PRIZE_COUNTER_PLACEMENT.z + 0.36,
      },
      // 6 Arcade Cabinet Islands + East Wall Bank (all 50 playable + 4 decorative OOO)
      { name: 'island_1', minX: -9.05, maxX: -6.95, minZ: -9.6, maxZ: -2.4 },
      { name: 'island_2', minX: 2.95, maxX: 5.05, minZ: -9.6, maxZ: -2.4 },
      { name: 'island_3', minX: -8.8, maxX: -2.0, minZ: 4.45, maxZ: 6.55 },
      { name: 'island_4', minX: 2.0, maxX: 8.8, minZ: 4.45, maxZ: 6.55 },
      { name: 'east_wall_bank_n', minX: 11.6, maxX: 12.6, minZ: -10.52, maxZ: -7.68 },
      { name: 'east_wall_bank_s', minX: 11.6, maxX: 12.6, minZ: 5.88, maxZ: 8.72 },
      { name: 'island_5_west_n', minX: -24.05, maxX: -21.95, minZ: -18.6, maxZ: -13.4 },
      { name: 'island_6_west_s', minX: -24.05, maxX: -21.95, minZ: -7.8, maxZ: -2.6 },
      // The Architectural Neon Pillars
      { name: 'pillar_lobby_nw', minX: -13.52, maxX: -12.88, minZ: -17.82, maxZ: -17.18 },
      { name: 'pillar_west_nw', minX: -26.52, maxX: -25.88, minZ: -21.52, maxZ: -20.88 },
      { name: 'pillar_west_sw', minX: -26.52, maxX: -25.88, minZ: 0.48, maxZ: 1.12 },
      { name: 'pillar_west_se', minX: -20.12, maxX: -19.48, minZ: 0.48, maxZ: 1.12 },
      { name: 'pillar_hall_nw', minX: -13.52, maxX: -12.88, minZ: -9.52, maxZ: -8.88 },
      { name: 'pillar_hall_ne', minX: 10.88, maxX: 11.52, minZ: -12.12, maxZ: -11.48 },
      { name: 'pillar_hall_sw', minX: -13.52, maxX: -12.88, minZ: 8.48, maxZ: 9.12 },
      { name: 'pillar_hall_se', minX: 10.88, maxX: 11.52, minZ: 11.48, maxZ: 12.12 },
      { name: 'pillar_south_w', minX: -13.52, maxX: -12.88, minZ: 16.18, maxZ: 16.82 },
      { name: 'pillar_south_e', minX: 10.88, maxX: 11.52, minZ: 13.88, maxZ: 14.52 },
      // 2 Waiting Benches (V3C2 removed the one between the staff doors) and the 2 south-hall cabinets
      { name: 'bench_lobby_ne', minX: 6.98, maxX: 9.02, minZ: -22.14, maxZ: -21.46 },
      { name: 'cabinet_40', minX: -6.02, maxX: -4.98, minZ: 14.0, maxZ: 15.0 },
      { name: 'cabinet_41', minX: 3.98, maxX: 5.02, minZ: 14.0, maxZ: 15.0 },
      { name: 'south_hall_spine', minX: -8.1, maxX: -2.9, minZ: 15.01, maxZ: 15.15 },
      { name: 'cabinet_46', minX: -6.92, maxX: -5.88, minZ: 15.16, maxZ: 16.16 },
      { name: 'cabinet_47', minX: -5.12, maxX: -4.08, minZ: 15.16, maxZ: 16.16 },
      { name: 'bench_west_wing', minX: -24.02, maxX: -21.98, minZ: 0.46, maxZ: 1.14 },
      // 6 Vending Machines
      { name: 'vending_nw_0', minX: -30.66, maxX: -29.74, minZ: -18.7, maxZ: -17.7 },
      { name: 'vending_nw_1', minX: -30.66, maxX: -29.74, minZ: -17.1, maxZ: -16.1 },
      { name: 'vending_sw_0', minX: -30.66, maxX: -29.74, minZ: -4.1, maxZ: -3.1 },
      { name: 'vending_sw_1', minX: -30.66, maxX: -29.74, minZ: -2.5, maxZ: -1.5 },
      { name: 'vending_se_0', minX: 11.64, maxX: 12.56, minZ: 15.5, maxZ: 16.5 },
      { name: 'vending_se_1', minX: 11.64, maxX: 12.56, minZ: 17.3, maxZ: 18.3 },
      // South Lounge seating booths & 4 Trophy Display Cases
      { name: 'south_booth_0', minX: -10.82, maxX: -8.18, minZ: 20.45, maxZ: 22.35 },
      { name: 'south_booth_2', minX: 6.18, maxX: 8.82, minZ: 20.45, maxZ: 22.35 },
      { name: 'display_case_0', minX: 11.8, maxX: 12.6, minZ: 19.1, maxZ: 20.5 },
      { name: 'display_case_1', minX: 11.8, maxX: 12.6, minZ: 20.9, maxZ: 22.3 },
      { name: 'display_case_lobby_0', minX: 4.3, maxX: 5.7, minZ: -14.6, maxZ: -13.8 },
      { name: 'display_case_lobby_1', minX: 7.5, maxX: 8.9, minZ: -14.6, maxZ: -13.8 },
      // 18 Potted Trees
      ...[
        [-14.0, -21.8], [11.8, -21.8], [-4.4, -13.9], [2.4, -13.9],
        [-29.8, -21.8], [-29.8, -12.4], [-29.8, -8.6], [-29.8, 1.0],
        [-14.0, -12.0], [12.0, -4.2], [12.0, 4.2], [-14.0, 1.0],
        [-13.8, 21.8], [10.5, 21.8], [-30.0, 3.2], [-16.0, 15.2],
        [18.2, -4.2], [18.2, 4.2],
      ].map(([x, z], idx) => ({
        name: `plant_${idx}`,
        minX: x - 0.3,
        maxX: x + 0.3,
        minZ: z - 0.3,
        maxZ: z + 0.3,
      })),
      // 6 Trash Bins
      ...[
        [-4.2, -21.8], [-29.8, -14.8], [12.2, -11.5],
        [-14.2, 3.2], [-14.2, 14.8], [18.2, -11.5],
      ].map(([x, z], idx) => ({
        name: `trash_${idx}`,
        minX: x - 0.24,
        maxX: x + 0.24,
        minZ: z - 0.24,
        maxZ: z + 0.24,
      })),
      { name: 'bar_north_return', minX: -30.8, maxX: -26.96, minZ: 9.32, maxZ: 10.12 },
      { name: 'bar_south_return', minX: -30.8, maxX: -26.96, minZ: 13.88, maxZ: 14.68 },
      { name: 'south_wall', minX: -31, maxX: 17, minZ: 23, maxZ: 23.34 },
      { name: 'casino_north', minX: 17, maxX: 29, minZ: -17.34, maxZ: -17 },
      { name: 'casino_south', minX: 17, maxX: 29, minZ: 17, maxZ: 17.34 },
      { name: 'casino_east', minX: 29, maxX: 29.34, minZ: -17, maxZ: 17 },
      ...[-15, -11, -7, -3, 9, 13].map(z => ({
        name: `table_${z}`, minX: 21.7, maxX: 24.3, minZ: z - 0.7, maxZ: z + 0.7,
      })),
      { name: 'roulette', minX: 21.16, maxX: 24.84, minZ: 3.16, maxZ: 4.84 },
      { name: 'slots_north', minX: 27.76, maxX: 28.64, minZ: -10.45, maxZ: -5.35 },
      { name: 'slots_south', minX: 27.76, maxX: 28.64, minZ: 2.55, maxZ: 7.65 },
      { name: 'money_wheel', minX: 17.6, maxX: 18.4, minZ: -9, maxZ: -7 },
      { name: 'plinko_scratch', minX: 17.6, maxX: 18.4, minZ: 6.1, maxZ: 13.48 },
      { name: 'vip_booth', minX: 26.3, maxX: 28.7, minZ: 14.05, maxZ: 16.47 },
      ...[-2.5, 2.5].map(z => ({
        name: 'velvet_rope', minX: 17.3, maxX: 19.1, minZ: z - 0.1, maxZ: z + 0.1,
      })),
      // 3 Prize Claw cabinets (1.4 x 1.2 m), padded by an NPC/guard body radius
      ...CLAW_MACHINE_PLACEMENTS.map(({ id, x, z, rotY }) => {
        const sideways = Math.abs(Math.sin(rotY)) > 0.5;
        const hx = (sideways ? 0.6 : 0.7) + 0.35;
        const hz = (sideways ? 0.7 : 0.6) + 0.35;
        return { name: id, minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz };
      }),
    ];
    expect(solidObstacles.filter(o => o.name.startsWith('claw_machine_'))).toHaveLength(3);

    // Verify graph spans all 6 major zones including reclaimed West Arcade Wing (x < -21)
    expect(graph.some((n) => n.x >= -15 && n.x <= 13 && n.z < -13)).toBe(true); // Lobby
    expect(graph.some((n) => n.x >= -15 && n.x <= 13 && n.z >= -13 && n.z <= 15)).toBe(true); // Arcade Hall
    expect(graph.some((n) => n.x >= -15 && n.x <= 13 && n.z > 15)).toBe(true); // South Lounge
    expect(graph.some((n) => n.x < -21 && n.z < 2)).toBe(true); // Reclaimed West Arcade Wing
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

    // Verify Island 1 East-facing cabinet anchors (cabinet_4..7 at x = -6.27) resolve to a nearest
    // waypoint strictly East of Island 1 (x > -6.27) so anchor legs never clip through Island 1.
    const island1Aabb = { minX: -9.05, maxX: -6.95, minZ: -9.6, maxZ: -2.4 };
    for (const cz of [-8.7, -6.9, -5.1, -3.3]) {
      const anchorX = -6.27;
      let nearestIdx = 0;
      let nearestDistSq = Infinity;
      for (let i = 0; i < graph.length; i++) {
        const dSq = (graph[i].x - anchorX) ** 2 + (graph[i].z - cz) ** 2;
        if (dSq < nearestDistSq) {
          nearestDistSq = dSq;
          nearestIdx = i;
        }
      }
      const nearest = graph[nearestIdx];
      expect(nearest.x).toBeGreaterThan(anchorX);
      expect(
        segmentIntersectsAabb(
          anchorX,
          cz,
          nearest.x,
          nearest.z,
          island1Aabb.minX,
          island1Aabb.maxX,
          island1Aabb.minZ,
          island1Aabb.maxZ,
        ),
      ).toBe(false);
    }

    // Spawn an NPC at Lobby node 0 (-1.0, -19.5) and force it to choose the food court's node (19.25, -12.5)
    const lobbyNode = graph[0];
    const loungeNodeIdx = graph.findIndex((n) => n.x === 19.25 && n.z === -12.5);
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
    expect(Math.hypot(npc.x - 19.25, npc.z - -12.5)).toBeLessThanOrEqual(0.2);
  });
});

describe('NpcManager', () => {
  it('spawns 30 uniquely tinted customer NPCs across the expanded nav graph, animates Loan Shark, vacates player cabinet slot, and disposes cleanly', async () => {
    expect(CUSTOMER_NPC_COUNT).toBe(30);
    const scene = new THREE.Scene();
    const assets = new AssetRegistry();
    const waypoints = createArcadeNavigationGraph();
    const anchors: CabinetAnchor[] = SAMPLE_SPOTS.map((s) => ({
      slotId: s.slotId,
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
    expect(agents).toHaveLength(30);
    // 1 loanShark + 30 customer NPCs in scene
    expect(scene.children).toHaveLength(31);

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
    expect(shirtMaterials.size).toBe(30);
    // Customer 0 takes palette entry 0: torso and both cap pieces recoloured.
    const first = customerObjects[0];
    const torso = first.getObjectByName('torso') as THREE.Mesh;
    expect((torso.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0x00bbf9);
    const capPieces: THREE.Mesh[] = [];
    first.traverse((child) => {
      if (child instanceof THREE.Mesh && child.userData.tintRole === 'hat') capPieces.push(child);
    });
    expect(capPieces).toHaveLength(2);
    for (const cap of capPieces) {
      expect((cap.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xfee440);
      expect(cap.material).toBe(first.userData.hatMaterial);
    }
    expect(shirtColors.size).toBeGreaterThan(1);

    const baseSharkY = loanShark.position.y;
    const baseSharkRotY = loanShark.rotation.y;
    manager.update(0.25, null);

    expect(
      loanShark.position.y !== baseSharkY || loanShark.rotation.y !== baseSharkRotY,
    ).toBe(true);

    // If an agent is playing 'cabinet_0' (Snake #1), activePlayerCabinet='cabinet_0' forces vacate
    // while another agent playing 'cabinet_1' (Snake #2) stays undisturbed
    const firstAgent = agents[0] as {
      activity: string;
      targetSlotId: MachineSlotInteractableId | null;
      targetMachineId: MachineId | null;
      distracted: boolean;
      stateTimer: number;
    };
    firstAgent.activity = 'playing_machine';
    firstAgent.targetSlotId = 'cabinet_0';
    firstAgent.targetMachineId = 'snake';
    firstAgent.distracted = true;
    firstAgent.stateTimer = 10;

    const secondAgent = agents[1] as {
      activity: string;
      targetSlotId: MachineSlotInteractableId | null;
      targetMachineId: MachineId | null;
      distracted: boolean;
      stateTimer: number;
    };
    secondAgent.activity = 'playing_machine';
    secondAgent.targetSlotId = 'cabinet_1';
    secondAgent.targetMachineId = 'snake';
    secondAgent.distracted = true;
    secondAgent.stateTimer = 10;

    expect(manager.getOccupiedMachines().has('cabinet_0')).toBe(true);
    expect(manager.getOccupiedMachines().has('cabinet_1')).toBe(true);

    // Claimed ones are those, and any a customer is on the way to; one heading elsewhere claims none.
    for (const agent of agents.slice(2)) (agent as typeof firstAgent).targetSlotId = null;
    const walker = agents[2] as typeof firstAgent;
    walker.activity = 'roaming';
    walker.targetSlotId = 'cabinet_7';
    expect([...manager.getClaimedMachines()].sort()).toEqual(['cabinet_0', 'cabinet_1', 'cabinet_7']);
    expect(manager.getOccupiedMachines().has('cabinet_7')).toBe(false);
    walker.targetSlotId = null;
    expect([...manager.getClaimedMachines()].sort()).toEqual(['cabinet_0', 'cabinet_1']);

    manager.update(0.016, 'cabinet_0');
    expect(firstAgent.activity).toBe('roaming');
    expect(firstAgent.distracted).toBe(false);
    expect(firstAgent.targetSlotId).toBeNull();
    expect(secondAgent.activity).toBe('playing_machine');
    expect(secondAgent.targetSlotId).toBe('cabinet_1');
    expect(manager.getOccupiedMachines().has('cabinet_0')).toBe(false);
    expect(manager.getOccupiedMachines().has('cabinet_1')).toBe(true);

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
      slotId: s.slotId,
      machineId: s.machineId,
      position: new THREE.Vector3(s.x, 0, s.z),
      facingYaw: s.yaw,
    }));

    const manager = await NpcManager.create(scene, assets, waypoints, anchors, null);
    expect(manager.getAgents()).toHaveLength(30);
    manager.update(0.05, null);
    manager.dispose();
    expect(scene.children).toHaveLength(0);
    expect(manager.getAgents()).toHaveLength(0);
  });
});

describe('V2C-3B customer restroom visits (Task 8)', () => {
  const graph = () => createCustomerNavigationGraph();
  const finalTarget = (npc: { targetX: number; targetZ: number; path: WaypointXZ[] }) =>
    npc.path.length > 0 ? npc.path[npc.path.length - 1] : { x: npc.targetX, z: npc.targetZ };
  const nodeAt = (nodes: ReturnType<typeof graph>, p: { x: number; z: number }) =>
    nodes.find(n => Math.hypot(n.x - p.x, n.z - p.z) < 1e-6);

  function restroomCtx(occupancy = new StallOccupancy(), canClose = () => true) {
    // Live stall door states, as ArcadeWorld would report them.
    const doors = new Map<string, boolean>();
    const setStallDoor = vi.fn((id: string, open: boolean) => { doors.set(id, open); });
    const canCloseStall = vi.fn(canClose);
    const isStallDoorOpen = (id: string) => doors.get(id) ?? false;
    const stallDoorCenter = (id: StallDoorId) => STALL_DOOR_CENTERS[id];
    return { occupancy, canCloseStall, setStallDoor, isStallDoorOpen, stallDoorCenter, doors };
  }

  /** Steps until `done` holds (or a step budget runs out). */
  function runUntil(step: () => void, done: () => boolean, max = 4000) {
    for (let i = 0; i < max && !done(); i++) step();
    return done();
  }

  it('createCustomerNavigationGraph adds 30 restroom nodes, 8 upstairs aisles, two stair routes, the two nodes South of the East island and the food court\'s middle aisle', () => {
    const nodes = graph();
    const base = createArcadeNavigationGraph();
    expect(nodes).toHaveLength(91);
    nodes.forEach((n, i) => {
      for (const j of n.neighbors) {
        expect(nodes[j].neighbors, `${i} <-> ${j}`).toContain(i);
      }
    });
    for (let i = 0; i < 37; i++) {
      expect(nodes[i].x).toBe(base[i].x);
      expect(nodes[i].z).toBe(base[i].z);
      expect(nodes[i].zone).toBeUndefined();
      const extra = nodes[i].neighbors.filter(j => !base[i].neighbors.includes(j) && !nodes[j].passing);
      expect(nodes[i].neighbors.slice(0, base[i].neighbors.length)).toEqual(base[i].neighbors);
      if (i === 26 || i === 13 || i === 28 || i === 29) expect(extra).toHaveLength(1);
      else expect(extra, `node ${i}`).toHaveLength(i === 23 || i === 15 ? 2 : 0);
    }
    expect(nodes.slice(83, 85)).toEqual([{ x: 4.5, z: 19, neighbors: [15, 84] }, { x: 9.5, z: 19, neighbors: [13, 83] }]);
    expect(nodes.slice(85)).toEqual([
      { x: 19.25, z: -6.85, passing: true, neighbors: [24, 28, 86] }, { x: 23.1, z: -6.85, passing: true, neighbors: [85, 87, 88] },
      { x: 27.2, z: -6.85, passing: true, neighbors: [29, 30, 86] }, { x: 23.1, z: 0, passing: true, neighbors: [24, 30, 86, 89] },
      { x: 23.1, z: 6.6, passing: true, neighbors: [31, 32, 88, 90] }, { x: 23.1, z: 11.5, passing: true, neighbors: [33, 34, 89] },
    ]);
    const restroom = nodes.slice(37, 67);
    expect(restroom.every(n => /^(west|south|casino)_restroom$/.test(n.zone!))).toBe(true);
    expect(restroom.filter(n => n.zone === 'west_restroom')).toHaveLength(11);
    expect(restroom.filter(n => n.zone === 'casino_restroom')).toHaveLength(8);
    const westE = nodes[nodes[26].neighbors.find(j => j >= 37)!];
    const southE = nodes[nodes[15].neighbors.find(j => j >= 37)!];
    expect(westE).toMatchObject({ x: -32.2, z: -10.5, zone: 'west_restroom' });
    expect(southE.x).toBeCloseTo(-1.0, 6);
    expect(southE.z).toBeCloseTo(24.2, 6);
    expect(southE.zone).toBe('south_restroom');
    const stallIds = restroom.filter(n => n.stallId).map(n => n.stallId);
    expect(new Set(stallIds).size).toBe(13);
    expect([...stallIds].sort()).toEqual([...ALL_STALL_DOOR_IDS].sort());
    for (const t of restroom.filter(n => n.stallId)) expect(t.neighbors).toHaveLength(1);
    const t2 = restroom.find(n => n.stallId === 'south_stall_door_2')!;
    expect(t2.x).toBeCloseTo(-11.0 + 9.5, 6);
    expect(t2.z).toBeCloseTo(28.9, 6);
    // The arcade graph is still 37 nodes with no zone tags.
    expect(base).toHaveLength(37);
    expect(base.some(n => 'zone' in n)).toBe(false);
  });

  it('a forced visit reserves and opens a stall, walks to it, locks it while using it, then unlocks and leaves for a non-restroom node', () => {
    const nodes = graph();
    const ctx = restroomCtx();
    const npc = createCustomerNpcState('npc-wc', nodes[26].x, nodes[26].z);
    npc.activity = 'lounging';
    const rng = () => 0;
    stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, ctx);
    expect(npc.targetStallId).toBe('stall_door_0');
    expect(ctx.occupancy.holderOf('stall_door_0')).toBe('npc-wc');
    expect(ctx.setStallDoor).toHaveBeenCalledWith('stall_door_0', true, false);
    const t0 = nodes.find(n => n.stallId === 'stall_door_0')!;
    expect(finalTarget(npc)).toEqual({ x: t0.x, z: t0.z });

    expect(runUntil(() => stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, ctx),
      () => npc.activity === 'using_stall')).toBe(true);
    expect(Math.hypot(npc.x - t0.x, npc.z - t0.z)).toBeLessThan(0.2);
    expect(ctx.setStallDoor).toHaveBeenLastCalledWith('stall_door_0', false, true);
    expect(ctx.canCloseStall).toHaveBeenCalledWith('stall_door_0');
    expect(ctx.occupancy.isLocked('stall_door_0')).toBe(true);
    expect(npc.distracted).toBe(true);
    expect(npc.stateTimer).toBe(6);
    expect(npc.yaw).toBeCloseTo(Math.PI / 2, 5); // facing the door (+X in the West annex)

    let elapsed = 0;
    expect(runUntil(() => { stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, ctx); elapsed += 0.1; },
      () => npc.activity !== 'using_stall')).toBe(true);
    expect(elapsed).toBeGreaterThan(5.95);
    expect(elapsed).toBeLessThan(6.15); // rollStallSeconds(() => 0) = 6 s
    expect(ctx.setStallDoor).toHaveBeenLastCalledWith('stall_door_0', true, false);
    expect(ctx.occupancy.isLocked('stall_door_0')).toBe(false);
    expect(ctx.occupancy.holderOf('stall_door_0')).toBeNull();
    expect(npc.targetStallId).toBeNull();
    expect(npc.activity).toBe('roaming');
    expect(npc.distracted).toBe(false);
    const dest = nodeAt(nodes, finalTarget(npc));
    expect(dest).toBeDefined();
    expect(dest!.zone).toBeUndefined();
  });

  it('leaves without ever locking when the player takes the reserved stall first', () => {
    const nodes = graph();
    const ctx = restroomCtx();
    const npc = createCustomerNpcState('npc-wc', nodes[26].x, nodes[26].z);
    npc.activity = 'lounging';
    const rng = () => 0;
    stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, ctx);
    expect(npc.targetStallId).toBe('stall_door_0');
    ctx.occupancy.setPlayerStall('stall_door_0');
    expect(runUntil(() => stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, ctx),
      () => npc.targetStallId === null)).toBe(true);
    expect(npc.activity).toBe('roaming');
    expect(ctx.setStallDoor).not.toHaveBeenCalledWith('stall_door_0', false, true);
    expect(ctx.occupancy.holderOf('stall_door_0')).toBeNull();
    expect(nodeAt(nodes, finalTarget(npc))?.zone).toBeUndefined();
  });

  it.each([
    ['the player walks into the open reserved stall', 'player'],
    ['the player closes the reserved stall door', 'closed'],
  ] as const)('abandons the reservation mid-route and never enters the stall when %s', (_label, how) => {
    const nodes = graph();
    const ctx = restroomCtx();
    const npc = createCustomerNpcState('npc-wc', nodes[26].x, nodes[26].z);
    npc.activity = 'lounging';
    const rng = () => 0;
    stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, ctx);
    expect(npc.targetStallId).toBe('stall_door_0');
    const t0 = nodes.find(n => n.stallId === 'stall_door_0')!;
    // Walk until inside the annex corridor, past the entry, but not yet at the stall.
    expect(runUntil(() => stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, ctx),
      () => npc.x < -33.0)).toBe(true);
    expect(npc.targetStallId).toBe('stall_door_0');
    if (how === 'player') ctx.occupancy.setPlayerStall('stall_door_0');
    else ctx.doors.set('stall_door_0', false);

    let minDistToT = Infinity;
    for (let i = 0; i < 400; i++) {
      stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, ctx);
      minDistToT = Math.min(minDistToT, Math.hypot(npc.x - t0.x, npc.z - t0.z));
      // The stall interior lies west of the closed door plane (x = -35.93).
      expect(npc.x, `step ${i}`).toBeGreaterThan(-35.93);
      if (npc.activity === 'lounging') break;
    }
    expect(minDistToT).toBeGreaterThan(0.5);
    expect(npc.targetStallId).toBeNull();
    expect(ctx.occupancy.holderOf('stall_door_0')).toBeNull();
    expect(ctx.setStallDoor).not.toHaveBeenCalledWith('stall_door_0', false, true);
    expect(npc.activity).not.toBe('using_stall');
  });

  it('never locks a stall when canCloseStall is false (player at the door)', () => {
    const nodes = graph();
    const ctx = restroomCtx(new StallOccupancy(), () => false);
    const npc = createCustomerNpcState('npc-wc', nodes[26].x, nodes[26].z);
    npc.activity = 'lounging';
    const rng = () => 0;
    stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, ctx);
    expect(runUntil(() => stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, ctx),
      () => npc.targetStallId === null)).toBe(true);
    expect(ctx.canCloseStall).toHaveBeenCalledWith('stall_door_0');
    expect(npc.activity).not.toBe('using_stall');
    expect(ctx.setStallDoor).not.toHaveBeenCalledWith(expect.anything(), false, true);
    expect(ctx.occupancy.isLocked('stall_door_0')).toBe(false);
    expect(ctx.occupancy.holderOf('stall_door_0')).toBeNull();
  });

  /** Forces a West stall visit with rng 0 and steps until the NPC has just left the stall. */
  function visitAndLeave(ctx: ReturnType<typeof restroomCtx>) {
    const nodes = graph();
    const npc = createCustomerNpcState('npc-wc', nodes[26].x, nodes[26].z);
    npc.activity = 'lounging';
    const rng = () => 0;
    const step = () => stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, ctx);
    step();
    expect(npc.targetStallId).toBe('stall_door_0');
    expect(runUntil(step, () => npc.activity === 'using_stall')).toBe(true);
    expect(runUntil(step, () => npc.activity !== 'using_stall')).toBe(true);
    expect(npc.exitingStallId).toBe('stall_door_0');
    expect(ctx.doors.get('stall_door_0')).toBe(true);
    return { npc, step, door: ctx.stallDoorCenter('stall_door_0') };
  }

  it('V3A: after a stall visit the NPC closes the stall door, unlocked, once 1.2 m clear of it, and the stall is free again', () => {
    const ctx = restroomCtx();
    const { npc, step, door } = visitAndLeave(ctx);
    let closedAt: number | null = null;
    for (let i = 0; i < 200 && closedAt === null; i++) {
      const before = Math.hypot(npc.x - door.x, npc.z - door.z);
      step();
      const last = ctx.setStallDoor.mock.calls.at(-1);
      if (last && last[0] === 'stall_door_0' && last[1] === false) {
        expect(last).toEqual(['stall_door_0', false, false]);
        closedAt = before;
      } else {
        expect(before, `step ${i}`).toBeLessThan(1.2);
      }
    }
    expect(closedAt).not.toBeNull();
    expect(closedAt!).toBeGreaterThanOrEqual(1.2);
    expect(closedAt!).toBeLessThan(1.2 + 0.16 + 1e-9); // one 0.1 s step at 1.6 m/s
    expect(npc.exitingStallId).toBeNull();
    expect(ctx.doors.get('stall_door_0')).toBe(false);
    expect(ctx.occupancy.holderOf('stall_door_0')).toBeNull();
    expect(ctx.occupancy.isLocked('stall_door_0')).toBe(false);
    expect(ctx.occupancy.freeStalls()).toContain('stall_door_0');
    expect(ctx.occupancy.pickFree(() => 0)).toBe('stall_door_0');
    const calls = ctx.setStallDoor.mock.calls.length;
    for (let i = 0; i < 50; i++) step();
    expect(ctx.setStallDoor.mock.calls.slice(calls)
      .some(([id, open]) => id === 'stall_door_0' && open === false)).toBe(false);
  });

  it('V3A: the NPC never closes the stall when canCloseStall is false (player inside or at the door)', () => {
    let playerAtDoor = false;
    const ctx = restroomCtx(new StallOccupancy(), () => !playerAtDoor);
    const { npc, step } = visitAndLeave(ctx);
    playerAtDoor = true;
    const calls = ctx.setStallDoor.mock.calls.length;
    for (let i = 0; i < 60; i++) step();
    expect(ctx.canCloseStall).toHaveBeenLastCalledWith('stall_door_0');
    expect(ctx.setStallDoor.mock.calls.slice(calls)
      .some(([id, open]) => id === 'stall_door_0' && open === false)).toBe(false);
    expect(ctx.doors.get('stall_door_0')).toBe(true);
    expect(npc.exitingStallId).toBeNull();
  });

  it('V3A: the NPC never closes a stall another NPC has reserved', () => {
    const ctx = restroomCtx();
    const { npc, step } = visitAndLeave(ctx);
    expect(ctx.occupancy.reserve('stall_door_0', 'npc-other')).toBe(true);
    const calls = ctx.setStallDoor.mock.calls.length;
    for (let i = 0; i < 60; i++) step();
    expect(ctx.setStallDoor.mock.calls.slice(calls)
      .some(([id, open]) => id === 'stall_door_0' && open === false)).toBe(false);
    expect(ctx.doors.get('stall_door_0')).toBe(true);
    expect(npc.exitingStallId).toBeNull();
  });

  it('customers never pick the out-of-order stall', async () => {
    const nodes = graph();
    let seed = 11;
    const rng = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const ctx = restroomCtx();
    ctx.occupancy.setOutOfOrder(['stall_door_3', 'south_stall_door_1']);
    const manager = await NpcManager.create(new THREE.Scene(), new AssetRegistry(), nodes, [], null, rng);
    const npc = manager.getAgents()[0];
    const visited = new Set<string>();
    let picks = 0;
    // One customer at a time decides, so every stall visit is a fresh pick.
    for (let i = 0; i < 20000 && picks < 500; i++) {
      npc.activity = 'lounging';
      npc.stateTimer = 0;
      stepNpcAgent(npc, 0.01, nodes, [], null, undefined, rng, ctx);
      if (npc.targetStallId === null) continue;
      picks++;
      visited.add(npc.targetStallId);
      ctx.occupancy.release(npc.targetStallId, npc.id);
      npc.targetStallId = null;
    }
    manager.dispose();
    expect(picks).toBe(500);
    expect([...visited].sort()).toEqual(
      ALL_STALL_DOOR_IDS.filter((id) => id !== 'stall_door_3' && id !== 'south_stall_door_1').sort());
  });

  it('random roaming over 500 seeded picks never targets a restroom node, and without a restroom context never visits', () => {
    const nodes = graph();
    let seed = 7;
    const rng = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const npc = createCustomerNpcState('npc-r', nodes[0].x, nodes[0].z);
    for (let i = 0; i < 500; i++) {
      npc.activity = 'lounging';
      npc.stateTimer = 0;
      stepNpcAgent(npc, 0.01, nodes, [], null, undefined, rng);
      const dest = nodeAt(nodes, finalTarget(npc));
      expect(dest, `pick ${i}`).toBeDefined();
      expect(dest!.zone, `pick ${i}`).toBeUndefined();
      expect(npc.targetStallId).toBeNull();
      const next = nodes.indexOf(dest!);
      npc.x = nodes[next].x;
      npc.z = nodes[next].z;
    }
  });

  it('NpcManager spawns only on non-restroom nodes, passes its rng and restroom context, and turnToward releases a reservation but never disturbs a stall user', async () => {
    const nodes = graph();
    const manager = await NpcManager.create(new THREE.Scene(), new AssetRegistry(), nodes, [], null, () => 0.5);
    const agents = manager.getAgents();
    for (const a of agents) {
      const spawnNode = nodes.find(n => Math.hypot(n.x - a.x, n.z - a.z) < 0.5);
      expect(spawnNode?.zone).toBeUndefined();
      expect(a.x).toBeGreaterThan(-31); // nobody starts inside a restroom annex
      expect(a.z).toBeLessThan(23);
    }

    const ctx = restroomCtx();
    const [walker, user] = agents as unknown as Array<ReturnType<typeof createCustomerNpcState>>;
    Object.assign(walker, { x: nodes[26].x, z: nodes[26].z, activity: 'lounging', stateTimer: 0 });
    let forced = true;
    const managerRng = vi.fn(() => (forced ? 0 : 0.5));
    (manager as unknown as { rng: () => number }).rng = managerRng;
    manager.update(0.05, null, ctx);
    expect(managerRng).toHaveBeenCalled();
    forced = false;
    expect(walker.targetStallId).not.toBeNull();
    const reserved = walker.targetStallId!;
    expect(ctx.occupancy.holderOf(reserved)).toBe(walker.id);
    manager.turnToward(walker.id, new THREE.Vector3(0, 1.6, 0));
    expect(walker.targetStallId).toBeNull();
    expect(ctx.occupancy.holderOf(reserved)).toBeNull();
    expect(walker.activity).toBe('lounging');

    ctx.occupancy.reserve('stall_door_3', user.id);
    ctx.occupancy.occupy('stall_door_3', user.id);
    Object.assign(user, { activity: 'using_stall', targetStallId: 'stall_door_3', stateTimer: 5, yaw: 1.2, distracted: true });
    manager.turnToward(user.id, new THREE.Vector3(0, 1.6, 0));
    expect(user.activity).toBe('using_stall');
    expect(user.yaw).toBe(1.2);
    expect(ctx.occupancy.isLocked('stall_door_3')).toBe(true);
    manager.dispose();
  });

  it('a customer 5 m away witnesses with the power on but not in the dark; at 2.5 m she does', async () => {
    const manager = await NpcManager.create(new THREE.Scene(), new AssetRegistry(), graph(), [], null, () => 0.5);
    const [npc] = manager.getAgents() as unknown as Array<ReturnType<typeof createCustomerNpcState>>;
    const only = (a: { id: string }) => a.id === npc.id;
    const world = new InteractableManager();
    Object.assign(npc, { x: 0, z: 0, yaw: 0, activity: 'roaming', distracted: false });
    const eye = (z: number) => new THREE.Vector3(0, 1.65, z);
    expect(manager.findWitness(eye(5), world, undefined, only)).toBe(npc.id);
    expect(manager.findWitness(eye(5), world, undefined, only, 8)).toBe(npc.id);
    expect(manager.findWitness(eye(5), world, undefined, only, 3)).toBeNull();
    expect(manager.hasWitness(eye(5), world, undefined, only, 3)).toBe(false);
    expect(manager.findWitness(eye(2.5), world, undefined, only, 3)).toBe(npc.id);
    expect(manager.hasWitness(eye(2.5), world, undefined, only, 3)).toBe(true);
    manager.dispose();
  });

  it('findWitness and findPickpocketTarget ignore a using_stall NPC that faces the player', async () => {
    const manager = await NpcManager.create(new THREE.Scene(), new AssetRegistry(), graph(), [], null, () => 0.5);
    const [npc] = manager.getAgents() as unknown as Array<ReturnType<typeof createCustomerNpcState>>;
    const only = (a: { id: string }) => a.id === npc.id;
    const world = new InteractableManager();
    Object.assign(npc, { x: 0, z: 0, yaw: 0, activity: 'roaming', distracted: false });
    const eye = new THREE.Vector3(0, 1.65, 4);
    expect(manager.findWitness(eye, world, undefined, only)).toBe(npc.id);
    npc.activity = 'using_stall';
    expect(manager.findWitness(eye, world, undefined, only)).toBeNull();

    // Pickpocket: player behind the NPC, both facing +Z.
    Object.assign(npc, { activity: 'roaming' });
    // Everyone else stands far off, so only this NPC is in reach.
    for (const other of manager.getAgents()) if (other !== npc) Object.assign(other, { x: 1000, z: 1000 });
    const behind = new THREE.Vector3(0, 1.65, -1);
    const forward = new THREE.Vector3(0, 0, 1);
    expect(manager.findPickpocketTarget(behind, forward, world)?.id).toBe(npc.id);
    npc.activity = 'using_stall';
    expect(manager.findPickpocketTarget(behind, forward, world)).toBeNull();
    manager.dispose();
  });

  const blockedAnchors = (): CabinetAnchor[] => [
    ...SAMPLE_SPOTS,
    { slotId: 'cabinet_3' as const, machineId: 'snake' as const, x: 4, z: 3.67, yaw: 0 },
  ].map((s) => ({
    slotId: s.slotId,
    machineId: s.machineId,
    position: new THREE.Vector3(s.x, 0, s.z),
    facingYaw: s.yaw,
  }));

  const seeded = () => {
    let seed = 7;
    return () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
  };

  it('V3B never picks a blocked slot over 500 seeded destination picks', async () => {
    const manager = await NpcManager.create(
      new THREE.Scene(), new AssetRegistry(), graph(), blockedAnchors(), null, seeded());
    manager.setBlockedSlots(new Set(['cabinet_3']));
    const agents = manager.getAgents() as unknown as Array<ReturnType<typeof createCustomerNpcState>>;
    const park = () => {
      for (const agent of agents) {
        Object.assign(agent, { activity: 'lounging', stateTimer: 9, targetSlotId: null,
          targetMachineId: null, path: [] });
      }
    };
    const picked = new Set<string | null>();
    for (let i = 0; i < 500; i++) {
      park();
      agents[0].stateTimer = 0;
      manager.update(0.016, null);
      picked.add(agents[0].targetSlotId);
    }
    expect(picked.has('cabinet_3')).toBe(false);
    expect(picked.has('cabinet_0')).toBe(true);

    // Unblocked again, the slot comes back into the pool.
    manager.setBlockedSlots(new Set());
    for (let i = 0; i < 500 && !picked.has('cabinet_3'); i++) {
      park();
      agents[0].stateTimer = 0;
      manager.update(0.016, null);
      picked.add(agents[0].targetSlotId);
    }
    expect(picked.has('cabinet_3')).toBe(true);
    manager.dispose();
  });

  it('V3B shoos the NPC playing a slot when it becomes blocked', async () => {
    const manager = await NpcManager.create(
      new THREE.Scene(), new AssetRegistry(), graph(), blockedAnchors(), null, () => 0.5);
    const [player] = manager.getAgents() as unknown as Array<ReturnType<typeof createCustomerNpcState>>;
    Object.assign(player, { activity: 'playing_machine', targetSlotId: 'cabinet_0',
      targetMachineId: 'snake', distracted: true, stateTimer: 9 });

    manager.setBlockedSlots(new Set(['cabinet_0']));

    expect(player.activity).toBe('roaming');
    expect(player.targetSlotId).toBeNull();
    expect(manager.getOccupiedMachines().has('cabinet_0')).toBe(false);
    manager.dispose();
  });

  it('V3A shooFromCabinet displaces an NPC playing at or walking to that slot, and returns false otherwise', async () => {
    const anchors: CabinetAnchor[] = SAMPLE_SPOTS.map((s) => ({
      slotId: s.slotId,
      machineId: s.machineId,
      position: new THREE.Vector3(s.x, 0, s.z),
      facingYaw: s.yaw,
    }));
    const manager = await NpcManager.create(new THREE.Scene(), new AssetRegistry(), graph(), anchors, null, () => 0.5);
    const [player, walker, idle] = manager.getAgents() as unknown as Array<ReturnType<typeof createCustomerNpcState>>;
    Object.assign(player, { activity: 'playing_machine', targetSlotId: 'cabinet_0', targetMachineId: 'snake',
      distracted: true, stateTimer: 9 });
    Object.assign(walker, { activity: 'roaming', targetSlotId: 'cabinet_2', targetMachineId: 'pong_blitz',
      distracted: false });
    Object.assign(idle, { activity: 'lounging', targetSlotId: null, targetMachineId: null });
    for (const other of manager.getAgents().slice(3)) {
      Object.assign(other, { activity: 'lounging', targetSlotId: null, targetMachineId: null });
    }
    expect(manager.getOccupiedMachines().has('cabinet_0')).toBe(true);

    expect(manager.shooFromCabinet('cabinet_0')).toBe(true);
    expect(player.activity).toBe('roaming');
    expect(player.distracted).toBe(false);
    expect(player.targetSlotId).toBeNull();
    expect(player.targetMachineId).toBeNull();
    expect(Math.hypot(player.targetX - player.x, player.targetZ - player.z)).toBeGreaterThan(0.3);
    expect(manager.getOccupiedMachines().has('cabinet_0')).toBe(false);

    expect(manager.shooFromCabinet('cabinet_2')).toBe(true);
    expect(walker.activity).toBe('roaming');
    expect(walker.targetSlotId).toBeNull();

    expect(manager.shooFromCabinet('cabinet_1')).toBe(false);
    expect(manager.shooFromCabinet('cabinet_0')).toBe(false);
    expect(idle.activity).toBe('lounging');
    manager.dispose();
  });

  it('V3A setCabinetAnchors and shooFromCabinet both reset a released player\'s seated-at-machine pose at once', async () => {
    const anchors: CabinetAnchor[] = SAMPLE_SPOTS.map((s) => ({
      slotId: s.slotId,
      machineId: s.machineId,
      position: new THREE.Vector3(s.x, 0, s.z),
      facingYaw: s.yaw,
    }));
    const manager = await NpcManager.create(new THREE.Scene(), new AssetRegistry(), graph(), anchors, null, () => 0.5);
    type Entry = { state: ReturnType<typeof createCustomerNpcState>; rig: { leftArm?: THREE.Object3D; rightArm?: THREE.Object3D } };
    const [entry] = (manager as unknown as { entries: Entry[] }).entries;
    expect(entry.rig.leftArm).toBeDefined();
    const playAt = (slotId: MachineSlotInteractableId, machineId: MachineId) => {
      const spot = SAMPLE_SPOTS.find((s) => s.slotId === slotId)!;
      Object.assign(entry.state, { activity: 'playing_machine', targetSlotId: slotId, targetMachineId: machineId,
        x: spot.x, z: spot.z, distracted: true, stateTimer: 30 });
      manager.update(0.016, null);
      expect(entry.state.activity).toBe('playing_machine');
      // The play pose holds both arms forward at the controls.
      expect(entry.rig.leftArm!.rotation.x).toBeLessThan(-0.3);
    };
    const armsReleased = () =>
      Math.abs(entry.rig.leftArm!.rotation.x) < 0.3 && Math.abs(entry.rig.rightArm!.rotation.x) < 0.3;

    playAt('cabinet_0', 'snake');
    manager.setCabinetAnchors(anchors);
    expect(entry.state.activity).toBe('roaming');
    expect(armsReleased()).toBe(true);

    playAt('cabinet_2', 'pong_blitz');
    expect(manager.shooFromCabinet('cabinet_2')).toBe(true);
    expect(entry.state.activity).toBe('roaming');
    expect(armsReleased()).toBe(true);
    manager.dispose();
  });
});

describe('V3A customers gamble in the Lucky Lounge (Task 8)', () => {
  const graph = () => createCustomerNavigationGraph();
  // Lounge spots as ArcadeWorld.getCasinoSeatSpots() builds them.
  const SPOTS: CasinoSeatSpot[] = [
    createCasinoSeatSpot('blackjack_seat_0', 'seat', 22.22, -14.06,
      Math.atan2(23 - 22.22, -15 + 14.06), -15),
    createCasinoSeatSpot('blackjack_seat_1', 'seat', 23, -14.06, Math.PI, -15),
    createCasinoSeatSpot('roulette_seat_4', 'seat', 22.88, 5.12, Math.atan2(0.12, -1.12), 4),
    createCasinoSeatSpot('slots_3', 'stand', 27.3, -5.8, Math.PI / 2),
    createCasinoSeatSpot('plinko_0', 'stand', 18.9, 7, -Math.PI / 2),
  ];
  const casinoCtx = (occupancy = new SeatOccupancy(), spots: readonly CasinoSeatSpot[] = SPOTS) =>
    ({ occupancy, spots });
  const activityOf = (npc: { activity: string }) => npc.activity;
  const fullRoute = (npc: { targetX: number; targetZ: number; path: WaypointXZ[] }) =>
    [{ x: npc.targetX, z: npc.targetZ }, ...npc.path].map(p => ({ x: p.x, z: p.z }));
  const finalTarget = (npc: { targetX: number; targetZ: number; path: WaypointXZ[] }) =>
    npc.path.length > 0 ? npc.path[npc.path.length - 1] : { x: npc.targetX, z: npc.targetZ };

  it('a forced visit reserves a spot, routes via the lounge node, approach and entry, sits gambling and distracted for 20–60 s, then releases the seat and leaves for a non-zone node', () => {
    const nodes = graph();
    const ctx = casinoCtx();
    const npc = createCustomerNpcState('npc-g', nodes[28].x, nodes[28].z);
    npc.activity = 'lounging';
    const rng = () => 0;
    stepNpcAgent(npc, 0.1, nodes, SAMPLE_SPOTS, null, undefined, rng, undefined, ctx);
    const spot = SPOTS[0];
    expect(npc.targetSeatId).toBe(spot.id);
    expect(ctx.occupancy.holderOf(spot.id)).toBe('npc-g');
    expect(ctx.occupancy.takenIds().has(spot.id)).toBe(true);
    expect(npc.targetSlotId).toBeNull();
    expect(fullRoute(npc).slice(-3)).toEqual([spot.approach, spot.entry, { x: spot.x, z: spot.z }]);

    let steps = 0;
    while (activityOf(npc) !== 'gambling' && steps++ < 2000) {
      stepNpcAgent(npc, 0.1, nodes, SAMPLE_SPOTS, null, undefined, rng, undefined, ctx);
    }
    expect(npc.activity).toBe('gambling');
    expect(npc.distracted).toBe(true);
    expect(npc.x).toBe(spot.x);
    expect(npc.z).toBe(spot.z);
    expect(npc.yaw).toBe(spot.yaw);
    expect(groundY(npc)).toBe(5);
    expect(npc.stateTimer).toBe(20); // rollGambleSeconds(() => 0)
    expect(ctx.occupancy.isOccupied(spot.id)).toBe(true);

    let elapsed = 0;
    while (activityOf(npc) === 'gambling' && elapsed < 100) {
      stepNpcAgent(npc, 0.1, nodes, SAMPLE_SPOTS, null, undefined, rng, undefined, ctx);
      elapsed += 0.1;
    }
    expect(elapsed).toBeGreaterThan(19.95);
    expect(elapsed).toBeLessThan(20.15);
    expect(npc.activity).toBe('roaming');
    expect(npc.distracted).toBe(false);
    expect(npc.targetSeatId).toBeNull();
    expect(ctx.occupancy.holderOf(spot.id)).toBeNull();
    // Steps back out the way it came in, never cutting across the table.
    expect(fullRoute(npc).slice(0, 2)).toEqual([spot.entry, spot.approach]);
    expect(ctx.occupancy.takenIds().size).toBe(0);
    const dest = nodes.find(n => Math.hypot(n.x - finalTarget(npc).x, n.z - finalTarget(npc).z) < 1e-6);
    expect(dest).toBeDefined();
    expect(dest!.zone).toBeUndefined();
  });

  it('a longest roll gambles just under 60 s, and a spot taken before arrival sends the NPC roaming without sitting', () => {
    const nodes = graph();
    const ctx = casinoCtx(new SeatOccupancy(), [SPOTS[3]]);
    const npc = createCustomerNpcState('npc-s', nodes[30].x, nodes[30].z);
    npc.activity = 'lounging';
    let rolls = 0;
    // First roll forces the visit; every later roll is the maximum.
    const rng = () => (rolls++ === 0 ? 0 : 0.999999);
    stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, undefined, ctx);
    expect(npc.targetSeatId).toBe('slots_3');
    for (let i = 0; i < 2000 && activityOf(npc) !== 'gambling'; i++) {
      stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, undefined, ctx);
    }
    expect(npc.activity).toBe('gambling');
    expect(npc.stateTimer).toBeGreaterThan(59.9);
    expect(npc.stateTimer).toBeLessThan(60);

    // Arrival without a live reservation never sits.
    const late = createCustomerNpcState('npc-late', nodes[30].x, nodes[30].z);
    const lateCtx = casinoCtx(new SeatOccupancy(), [SPOTS[3]]);
    late.activity = 'lounging';
    stepNpcAgent(late, 0.1, nodes, [], null, undefined, () => 0, undefined, lateCtx);
    expect(late.targetSeatId).toBe('slots_3');
    lateCtx.occupancy.release('slots_3', 'npc-late');
    lateCtx.occupancy.reserve('slots_3', 'someone-else');
    for (let i = 0; i < 2000 && late.targetSeatId !== null; i++) {
      stepNpcAgent(late, 0.1, nodes, [], null, undefined, () => 0, undefined, lateCtx);
    }
    expect(late.targetSeatId).toBeNull();
    expect(late.activity).not.toBe('gambling');
    expect(lateCtx.occupancy.holderOf('slots_3')).toBe('someone-else');
  });

  it('the player\'s seat is never chosen over 500 seeded picks, and without a casino context nobody gambles', () => {
    const nodes = graph();
    const ctx = casinoCtx();
    ctx.occupancy.setPlayerSeat('blackjack_seat_1');
    let seed = 11;
    const rng = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const npc = createCustomerNpcState('npc-p', nodes[24].x, nodes[24].z);
    let visits = 0;
    for (let i = 0; i < 500; i++) {
      npc.activity = 'lounging';
      npc.stateTimer = 0;
      stepNpcAgent(npc, 0.01, nodes, SAMPLE_SPOTS, null, undefined, rng, undefined, ctx);
      if (npc.targetSeatId !== null) {
        visits++;
        expect(npc.targetSeatId, `pick ${i}`).not.toBe('blackjack_seat_1');
        ctx.occupancy.release(npc.targetSeatId, npc.id);
        npc.targetSeatId = null;
      }
    }
    expect(visits).toBeGreaterThan(50);

    const plain = createCustomerNpcState('npc-plain', nodes[24].x, nodes[24].z);
    for (let i = 0; i < 200; i++) {
      plain.activity = 'lounging';
      plain.stateTimer = 0;
      stepNpcAgent(plain, 0.01, nodes, SAMPLE_SPOTS, null, undefined, rng);
      expect(plain.targetSeatId).toBeNull();
    }
  });

  it('NpcManager: gamblers witness through their seat facing, count as distracted, sit with both legs at -π/2, stand at slots in the play pose, and turnToward releases the seat', async () => {
    const nodes = graph();
    const scene = new THREE.Scene();
    const manager = await NpcManager.create(scene, new AssetRegistry(), nodes, [], null, () => 0.5);
    type Entry = {
      state: ReturnType<typeof createCustomerNpcState>;
      mesh: THREE.Object3D;
      rig: { leftLeg?: THREE.Object3D; rightLeg?: THREE.Object3D; leftArm?: THREE.Object3D; rightArm?: THREE.Object3D };
    };
    const entries = (manager as unknown as { entries: Entry[] }).entries;
    for (const { state } of entries) Object.assign(state, { activity: 'lounging', stateTimer: 999 });
    const [seated, stander] = entries;
    const ctx = casinoCtx();
    const sitAt = (entry: Entry, spot: CasinoSeatSpot) => {
      ctx.occupancy.reserve(spot.id, entry.state.id);
      ctx.occupancy.occupy(spot.id, entry.state.id);
      Object.assign(entry.state, { activity: 'gambling', targetSeatId: spot.id, x: spot.x, z: spot.z, floor: spot.floor,
        yaw: spot.yaw, distracted: true, stateTimer: 30 });
    };
    sitAt(seated, SPOTS[1]); // blackjack_seat_1 faces -Z (toward the table at z = -15)
    sitAt(stander, SPOTS[3]);
    manager.update(0.016, null, undefined, ctx);
    expect(seated.state.activity).toBe('gambling');
    expect(seated.rig.leftLeg!.rotation.x).toBeCloseTo(-Math.PI / 2, 6);
    expect(seated.rig.rightLeg!.rotation.x).toBeCloseTo(-Math.PI / 2, 6);
    expect(seated.mesh.position.y).toBeCloseTo(5 - 0.22, 6);
    expect(seated.rig.leftArm!.rotation.x).toBeLessThan(-0.35);
    expect(seated.rig.leftArm!.rotation.x).toBeGreaterThan(-0.65);
    // A stand uses the playing_machine pose: legs straight, arms at the controls.
    expect(stander.rig.leftLeg!.rotation.x).toBe(0);
    expect(stander.rig.leftArm!.rotation.x).toBeLessThan(-0.3);
    expect(stander.mesh.position.y).toBeGreaterThanOrEqual(0);

    const customers = manager.getCustomers();
    expect(customers.find(c => c.id === seated.state.id)!.distracted).toBe(true);
    expect(customers.find(c => c.id === stander.state.id)!.distracted).toBe(true);
    expect(customers.find(c => c.id === entries[2].state.id)!.distracted).toBe(false);

    // Witness: the seated gambler faces -Z; a player 3 m in front is seen, one behind is not.
    const world = new InteractableManager();
    const only = (a: { id: string }) => a.id === seated.state.id;
    expect(manager.findWitness(new THREE.Vector3(23, 6.65, -14.06 - 3), world, undefined, only)).toBe(seated.state.id);
    expect(manager.findWitness(new THREE.Vector3(23, 6.65, -14.06 + 3), world, undefined, only)).toBeNull();
    expect(manager.findWitness(new THREE.Vector3(23, 6.65, -14.06 - 9), world, undefined, only)).toBeNull();

    // A customer above the food court cannot see or be pickpocketed through its ceiling.
    expect(manager.findWitness(new THREE.Vector3(23, 1.65, -17.06), world, undefined, only)).toBeNull();
    const aim = new THREE.Vector3(0, 0, -1);
    expect(manager.findPickpocketTarget(new THREE.Vector3(23, 1.65, -13), aim, world)?.id).not.toBe(seated.state.id);
    expect(manager.findPickpocketTarget(new THREE.Vector3(23, 6.65, -13), aim, world)?.id).toBe(seated.state.id);

    // turnToward releases the seat first.
    manager.turnToward(seated.state.id, new THREE.Vector3(23, 6.65, -10));
    expect(seated.state.targetSeatId).toBeNull();
    expect(seated.state.activity).toBe('lounging');
    expect(ctx.occupancy.holderOf('blackjack_seat_1')).toBeNull();
    expect(seated.rig.leftLeg!.rotation.x).toBe(0);
    expect(seated.mesh.position.y).toBeGreaterThanOrEqual(0);
    manager.dispose();
  });
});

describe('V3B2 witness reporters (Task 5)', () => {
  const graph = () => createCustomerNavigationGraph();
  type Entry = { state: ReturnType<typeof createCustomerNpcState>; mesh: THREE.Object3D };
  const fullRoute = (npc: { targetX: number; targetZ: number; path: WaypointXZ[] }) =>
    [{ x: npc.targetX, z: npc.targetZ }, ...npc.path].map(p => ({ x: p.x, z: p.z }));
  const markerOf = (entry: Entry) => entry.mesh.getObjectByName('report_marker') ?? null;

  async function setup() {
    const doc = createMock2dDocument();
    const nodes = graph();
    const scene = new THREE.Scene();
    const manager = await NpcManager.create(scene, new AssetRegistry(), nodes, [], null, () => 0.5);
    const entries = (manager as unknown as { entries: Entry[] }).entries;
    for (const { state } of entries) Object.assign(state, { activity: 'lounging', stateTimer: 999 });
    return { doc, nodes, scene, manager, entries };
  }

  it('stepNpcAgent: a reporter walks its route at a brisk walk and then waits at the target', () => {
    expect(REPORTER_WALK_SPEED_MPS).toBeGreaterThan(1.6);
    const npc = createCustomerNpcState('npc-r', 0, 0);
    Object.assign(npc, { activity: 'reporting', targetX: 6, targetZ: 0, path: [{ x: 6, z: 6 }] });
    stepNpcAgent(npc, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, undefined, () => 0.5);
    expect(npc.x).toBeCloseTo(REPORTER_WALK_SPEED_MPS * 0.1, 6);
    for (let i = 0; i < 200; i++) stepNpcAgent(npc, 0.1, SAMPLE_WAYPOINTS, SAMPLE_SPOTS, null, undefined, () => 0.5);
    expect(npc.activity).toBe('reporting');
    expect(npc.x).toBeCloseTo(6, 6);
    expect(npc.z).toBeCloseTo(6, 6);
    expect(npc.path).toEqual([]);
  });

  it('startReport routes along the nav graph to the target, shows "!" overhead, and walks there', async () => {
    const { doc, nodes, manager, entries } = await setup();
    try {
      const [reporter] = entries;
      Object.assign(reporter.state, { x: nodes[0].x, z: nodes[0].z, targetSlotId: 'cabinet_2', targetMachineId: 'pong_blitz' });
      const goal = nodes[20];
      expect(manager.startReport(reporter.state.id, { x: goal.x, z: goal.z })).toBe(true);
      expect(reporter.state.activity).toBe('reporting');
      expect(reporter.state.targetSlotId).toBeNull();
      expect(reporter.state.targetMachineId).toBeNull();
      const route = fullRoute(reporter.state);
      expect(route[route.length - 1]).toEqual({ x: goal.x, z: goal.z });
      for (const point of route) {
        expect(nodes.some(n => Math.hypot(n.x - point.x, n.z - point.z) < 1e-6)).toBe(true);
      }
      expect(manager.isReporting(reporter.state.id)).toBe(true);
      const marker = markerOf(reporter);
      expect(marker?.visible).toBe(true);
      expect(marker!.position.y).toBeGreaterThan(1.9);

      for (let i = 0; i < 2000 && !manager.reportWalkDone(reporter.state.id); i++) manager.update(0.1, null);
      expect(manager.reportWalkDone(reporter.state.id)).toBe(true);
      expect(Math.hypot(reporter.state.x - goal.x, reporter.state.z - goal.z)).toBeLessThan(0.2);
      // It waits there for the report to land rather than roaming off.
      for (let i = 0; i < 100; i++) manager.update(0.1, null);
      expect(reporter.state.activity).toBe('reporting');
      expect(manager.getAgent(reporter.state.id)).toBe(reporter.state);
      expect(manager.getAgent('nobody')).toBeNull();
      expect(manager.startReport('nobody', { x: 0, z: 0 })).toBe(false);
    } finally {
      manager.dispose();
      doc.restore();
    }
  });

  it.each([
    ['closet', { x: -7.2, z: -24.6 }, 0],
    ['employee room', { x: -12.65, z: -24.6 }, 1],
  ] as const)('with every guard in the %s, a reporter waits in the lobby without re-routing each frame', async (_room, guardAt, area) => {
    const { doc, nodes, manager, entries } = await setup();
    try {
      const [reporter] = entries;
      Object.assign(reporter.state, { x: nodes[20].x, z: nodes[20].z });
      const inside = [guardAt];
      const dest = reporterDestination(reporter.state, inside)!;
      expect(dest).toEqual(STAFF_AREAS[area].waitPoint);
      expect(manager.startReport(reporter.state.id, dest)).toBe(true);
      // Every leg stays on the lobby side of the North wall.
      for (const point of fullRoute(reporter.state)) {
        expect(point.z).toBeGreaterThan(MAINTENANCE_ROOM_BOUNDS.maxZ);
      }
      const pending = queueReport([], reporter.state.id, 'default', { x: 0, z: 0 });
      for (let i = 0; i < 2000 && !manager.reportWalkDone(reporter.state.id); i++) manager.update(0.1, null);
      expect(manager.reportWalkDone(reporter.state.id)).toBe(true);
      expect(Math.hypot(reporter.state.x - dest.x, reporter.state.z - dest.z)).toBeLessThan(0.2);

      const start = vi.spyOn(manager, 'startReport');
      for (let i = 0; i < 100; i++) {
        manager.update(0.1, null);
        rerouteReporters(pending, manager, inside);
      }
      expect(start).not.toHaveBeenCalled();
      expect(reporter.state.z).toBeGreaterThan(MAINTENANCE_ROOM_BOUNDS.maxZ);

      // A guard coming out is followed again.
      const outside = { x: nodes[20].x, z: nodes[20].z };
      rerouteReporters(pending, manager, [...inside, outside]);
      expect(start).toHaveBeenCalledExactlyOnceWith(reporter.state.id, outside);
    } finally {
      manager.dispose();
      doc.restore();
    }
  });

  it('a reporter is never chosen as a new witness and ignores turnToward', async () => {
    const { doc, manager, entries } = await setup();
    try {
      const [npc] = entries;
      const world = new InteractableManager();
      const only = (a: { id: string }) => a.id === npc.state.id;
      Object.assign(npc.state, { x: 0, z: 0, yaw: 0 });
      const eye = new THREE.Vector3(0, 1.65, 4);
      expect(manager.findWitness(eye, world, undefined, only)).toBe(npc.state.id);
      manager.startReport(npc.state.id, { x: 0, z: 0.1 });
      Object.assign(npc.state, { yaw: 0 });
      expect(manager.findWitness(eye, world, undefined, only)).toBeNull();
      expect(manager.hasWitness(eye, world, undefined, only)).toBe(false);
      manager.turnToward(npc.state.id, new THREE.Vector3(5, 1.65, 0));
      expect(npc.state.activity).toBe('reporting');
    } finally {
      manager.dispose();
      doc.restore();
    }
  });

  it('endReport and cancelReport return the NPC to normal and hide the marker, which is built once', async () => {
    const { doc, manager, entries } = await setup();
    try {
      const [a, b] = entries;
      manager.startReport(a.state.id, { x: 0, z: 0 });
      const marker = markerOf(a);
      manager.endReport(a.state.id);
      expect(a.state.activity).toBe('lounging');
      expect(a.state.path).toEqual([]);
      expect(manager.isReporting(a.state.id)).toBe(false);
      expect(marker?.visible).toBe(false);
      // A second report reuses the same marker object.
      manager.startReport(a.state.id, { x: 0, z: 0 });
      expect(markerOf(a)).toBe(marker);
      expect(marker?.visible).toBe(true);
      manager.cancelReport(a.state.id);
      expect(a.state.activity).toBe('lounging');
      expect(marker?.visible).toBe(false);
      // Ending a non-reporter changes nothing.
      Object.assign(b.state, { activity: 'roaming', stateTimer: 0 });
      manager.endReport(b.state.id);
      manager.cancelReport(b.state.id);
      expect(b.state.activity).toBe('roaming');
      // The NPC resumes its normal life once the lounge timer runs out.
      for (let i = 0; i < 100; i++) manager.update(0.1, null);
      expect(a.state.activity).not.toBe('reporting');
    } finally {
      manager.dispose();
      doc.restore();
    }
  });

  it('a stall user never reports; a seated gambler gives up the seat and steps out the way in', async () => {
    const { doc, nodes, manager, entries } = await setup();
    try {
      const [user, gambler] = entries;
      Object.assign(user.state, { activity: 'using_stall', targetStallId: 'stall_door_3' });
      expect(manager.startReport(user.state.id, { x: 0, z: 0 })).toBe(false);
      expect(user.state.activity).toBe('using_stall');

      const spot = createCasinoSeatSpot('blackjack_seat_1', 'seat', 23, -14.06, Math.PI, -15);
      const occupancy = new SeatOccupancy();
      occupancy.reserve(spot.id, gambler.state.id);
      occupancy.occupy(spot.id, gambler.state.id);
      Object.assign(gambler.state, { activity: 'gambling', targetSeatId: spot.id, x: spot.x, z: spot.z, floor: 1,
        yaw: spot.yaw, distracted: true, stateTimer: 30 });
      manager.update(0.016, null, undefined, { occupancy, spots: [spot] });
      expect(manager.startReport(gambler.state.id, { x: nodes[0].x, z: nodes[0].z })).toBe(true);
      expect(occupancy.holderOf(spot.id)).toBeNull();
      expect(gambler.state.targetSeatId).toBeNull();
      expect(gambler.state.distracted).toBe(false);
      const route = fullRoute(gambler.state);
      expect(route[0]).toEqual(spot.entry);
      expect(route[1]).toEqual(spot.approach);
      expect(route[route.length - 1]).toEqual({ x: nodes[0].x, z: nodes[0].z });
    } finally {
      manager.dispose();
      doc.restore();
    }
  });

  it('dispose frees the marker texture and material', async () => {
    const { doc, manager, entries } = await setup();
    try {
      manager.startReport(entries[0].state.id, { x: 0, z: 0 });
      const sprite = markerOf(entries[0]) as THREE.Sprite;
      const material = sprite.material;
      const texture = material.map!;
      const materialSpy = vi.spyOn(material, 'dispose');
      const textureSpy = vi.spyOn(texture, 'dispose');
      manager.dispose();
      expect(materialSpy).toHaveBeenCalledTimes(1);
      expect(textureSpy).toHaveBeenCalledTimes(1);
    } finally {
      doc.restore();
    }
  });
});

describe('V3B2 bar visits and 30 customers (Task 9)', () => {
  const graph = () => createCustomerNavigationGraph();
  const BAR: CasinoSeatSpot[] = [
    ...barStoolSeatSpots(TOKEN_TAP_BAR_LAYOUT.stoolX, TOKEN_TAP_BAR_LAYOUT.stoolZPositions),
    ...TOKEN_TAP_LOUNGE_SEATS,
  ];
  const CASINO: CasinoSeatSpot[] = [
    createCasinoSeatSpot('slots_3', 'stand', 27.3, -5.8, Math.PI / 2),
    createCasinoSeatSpot('plinko_0', 'stand', 18.9, 7, -Math.PI / 2),
  ];
  const barCtx = (occupancy = new SeatOccupancy()) => ({ occupancy, spots: [...CASINO, ...BAR] });
  /** Returns `first` values in order, then `rest` forever. */
  const rolls = (first: number[], rest: number) => {
    let i = 0;
    return () => (i < first.length ? first[i++] : rest);
  };
  const isBarSeat = (id: string | null) => id !== null && (BAR_SEAT_IDS as readonly string[]).includes(id);
  const idle = (nodes: WaypointXZ[], id = 'npc-bar') => {
    const npc = createCustomerNpcState(id, nodes[22].x, nodes[22].z);
    npc.activity = 'lounging';
    return npc;
  };

  it('with rng < 0.25 an idle NPC picks a free bar/lounge seat', () => {
    expect(BAR_VISIT_CHANCE).toBe(0.25);
    expect(BAR.map(s => s.id)).toEqual([...BAR_SEAT_IDS]);
    const nodes = graph();
    for (const [roll, visits] of [[0, true], [0.249, true], [0.25, false], [0.6, false]] as const) {
      const ctx = barCtx();
      const npc = idle(nodes);
      // The bar roll, then 0.5 for everything after (never a casino visit: 0.5 >= 0.2).
      stepNpcAgent(npc, 0.1, nodes, SAMPLE_SPOTS, null, undefined, rolls([roll], 0.5), undefined, ctx);
      expect(isBarSeat(npc.targetSeatId), `roll ${roll}`).toBe(visits);
      if (visits) {
        expect(ctx.occupancy.holderOf(npc.targetSeatId!)).toBe(npc.id);
        expect(npc.targetSlotId).toBeNull();
      } else {
        expect(npc.targetSeatId).toBeNull();
      }
    }

    // It takes the one free seat, never a taken one.
    const busy = barCtx();
    BAR.filter(s => s.id !== 'lounge_seat_2').forEach((s, i) => busy.occupancy.reserve(s.id, `other-${i}`));
    for (const pick of [0, 0.5, 0.999]) {
      const npc = idle(nodes, `npc-${pick}`);
      stepNpcAgent(npc, 0.1, nodes, SAMPLE_SPOTS, null, undefined, rolls([0, pick], 0.5), undefined, busy);
      expect(npc.targetSeatId).toBe('lounge_seat_2');
      busy.occupancy.release('lounge_seat_2', npc.id);
    }

    // The bar visit comes before the casino visit; the casino visit never takes a bar seat.
    const always = barCtx();
    const first = idle(nodes, 'npc-first');
    stepNpcAgent(first, 0.1, nodes, SAMPLE_SPOTS, null, undefined, () => 0, undefined, always);
    expect(isBarSeat(first.targetSeatId)).toBe(true);
    const full = barCtx();
    BAR.forEach((s, i) => full.occupancy.reserve(s.id, `other-${i}`));
    const casinoOnly = idle(nodes, 'npc-casino');
    stepNpcAgent(casinoOnly, 0.1, nodes, SAMPLE_SPOTS, null, undefined, () => 0, undefined, full);
    expect(casinoOnly.targetSeatId).toBe('slots_3');
    // Bar seats are classified by kind, so a fifth stool is still a bar seat.
    const fifth = barStoolSeatSpots(TOKEN_TAP_BAR_LAYOUT.stoolX, [9.8, 11.0, 13.0, 14.2, 15.4])[4];
    const extra = { occupancy: new SeatOccupancy(), spots: [...CASINO, fifth] };
    const stoolGoer = idle(nodes, 'npc-fifth');
    stepNpcAgent(stoolGoer, 0.1, nodes, SAMPLE_SPOTS, null, undefined, rolls([0, 0], 0.5), undefined, extra);
    expect(stoolGoer.targetSeatId).toBe(fifth.id);
    const noCasino = barCtx();
    CASINO.forEach((s, i) => noCasino.occupancy.reserve(s.id, `gambler-${i}`));
    const skip = idle(nodes, 'npc-skip');
    stepNpcAgent(skip, 0.1, nodes, SAMPLE_SPOTS, null, undefined, rolls([0.3, 0], 0.5), undefined, noCasino);
    expect(skip.targetSeatId).toBeNull();
  });

  it('bar visit dwell is within [20,45] s', () => {
    expect(rollBarVisitSeconds(() => 0)).toBe(20);
    expect(rollBarVisitSeconds(() => 0.999999)).toBeLessThan(45);
    expect(rollBarVisitSeconds(() => 0.999999)).toBeGreaterThan(44.99);
    const nodes = graph();
    // Low rolls take bar_stool_0 and sit 20 s; high rolls take lounge_seat_3 and sit just under 45 s.
    for (const [rest, seatId, dwell] of [[0, 'bar_stool_0', 20], [0.999999, 'lounge_seat_3', 45]] as const) {
      const ctx = barCtx();
      const npc = idle(nodes, `npc-${seatId}`);
      const rng = rolls([0], rest);
      stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, undefined, ctx);
      expect(npc.targetSeatId).toBe(seatId);
      const spot = BAR.find(s => s.id === seatId)!;
      expect(npc.path[npc.path.length - 1]).toEqual({ x: spot.x, z: spot.z });
      for (let i = 0; i < 2000 && npc.activity !== 'gambling'; i++) {
        stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, undefined, ctx);
      }
      expect(npc.activity).toBe('gambling');
      expect(npc.distracted).toBe(true);
      expect([npc.x, npc.z, npc.yaw]).toEqual([spot.x, spot.z, spot.yaw]);
      expect(ctx.occupancy.isOccupied(seatId)).toBe(true);
      expect(npc.stateTimer).toBeGreaterThanOrEqual(20);
      expect(npc.stateTimer).toBeLessThan(45);
      expect(npc.stateTimer).toBeCloseTo(dwell, 3);

      let elapsed = 0;
      while (npc.activity === 'gambling' && elapsed < 100) {
        stepNpcAgent(npc, 0.1, nodes, [], null, undefined, rng, undefined, ctx);
        elapsed += 0.1;
      }
      expect(elapsed).toBeGreaterThan(dwell - 0.15);
      expect(elapsed).toBeLessThan(dwell + 0.15);
      expect(npc.targetSeatId).toBeNull();
      expect(ctx.occupancy.holderOf(seatId)).toBeNull();
      // Steps back out the way it came in.
      expect([{ x: npc.targetX, z: npc.targetZ }, ...npc.path][0]).toEqual(spot.entry);
    }

    // A casino seat still gambles 20–60 s.
    const ctx = barCtx();
    const gambler = idle(nodes, 'npc-gambler');
    const rng = rolls([0.3, 0], 0.999999);
    stepNpcAgent(gambler, 0.1, nodes, [], null, undefined, rng, undefined, ctx);
    expect(gambler.targetSeatId).toBe('plinko_0');
    for (let i = 0; i < 4000 && gambler.activity !== 'gambling'; i++) {
      stepNpcAgent(gambler, 0.1, nodes, [], null, undefined, rng, undefined, ctx);
    }
    expect(gambler.stateTimer).toBeGreaterThan(59.9);
  });

  const seeded = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };

  it('spawns 30 customers with no two on one spot', async () => {
    expect(CUSTOMER_NPC_COUNT).toBe(30);
    const scene = new THREE.Scene();
    const manager = await NpcManager.create(scene, new AssetRegistry(), graph(), [], null, seeded(7));
    const agents = manager.getAgents();
    expect(agents).toHaveLength(30);
    expect(new Set(agents.map(a => a.id)).size).toBe(30);
    expect(new Set(agents.map(a => `${a.x},${a.z},${floorOf(a)}`)).size).toBe(30);
    expect(scene.children).toHaveLength(30);
    manager.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('30 customers still leave a free cabinet and stall', async () => {
    const world = createArcadeNavigationGraph();
    // Stand-ins for the 50 cabinets: one spot each, spread over the arcade nodes.
    const cabinets = Array.from({ length: TOTAL_ARCADE_CABINET_SLOTS }, (_, i) => ({ slotId: `cabinet_${i}`, machineId: 'pong',
      position: new THREE.Vector3(world[i % world.length].x, 0, world[i % world.length].z), facingYaw: 0 }),
    ) as unknown as CabinetAnchor[];
    // Bar and lounge seats are left out on purpose: only customers sit there, and
    // all eight already filled at times with 26 customers.
    const fewest = { cabinet: Infinity, stall: Infinity };
    for (const seed of [1, 7, 42]) {
      const manager = await NpcManager.create(new THREE.Scene(), new AssetRegistry(), graph(), cabinets, null,
        seeded(seed));
      const stalls = new StallOccupancy();
      const open = new Set<StallDoorId>();
      const restroom = {
        occupancy: stalls,
        canCloseStall: () => true,
        setStallDoor: (id: StallDoorId, isOpen: boolean) => { if (isOpen) open.add(id); else open.delete(id); },
        isStallDoorOpen: (id: StallDoorId) => open.has(id),
        stallDoorCenter: (id: StallDoorId) => STALL_DOOR_CENTERS[id],
      };
      const casino = barCtx();
      // Twenty simulated minutes at 10 Hz.
      for (let tick = 0; tick < 12000; tick++) {
        manager.update(0.1, null, restroom, casino);
        const claimed = new Set(manager.getAgents().map(a => a.targetSlotId).filter(id => id !== null));
        fewest.cabinet = Math.min(fewest.cabinet, cabinets.length - claimed.size);
        fewest.stall = Math.min(fewest.stall,
          ALL_STALL_DOOR_IDS.filter(id => stalls.holderOf(id) === null).length);
      }
      manager.dispose();
    }
    expect(fewest.cabinet).toBeGreaterThanOrEqual(1);
    expect(fewest.stall).toBeGreaterThanOrEqual(1);
  }, 60000);

  it('NpcManager: couch sitters lounge low with arms at rest; stool sitters perch high facing the counter', async () => {
    const nodes = graph();
    const scene = new THREE.Scene();
    const manager = await NpcManager.create(scene, new AssetRegistry(), nodes, [], null, () => 0.5);
    type Entry = {
      state: ReturnType<typeof createCustomerNpcState>;
      mesh: THREE.Object3D;
      rig: { leftLeg?: THREE.Object3D; rightLeg?: THREE.Object3D; leftArm?: THREE.Object3D; rightArm?: THREE.Object3D };
    };
    const entries = (manager as unknown as { entries: Entry[] }).entries;
    for (const { state } of entries) Object.assign(state, { activity: 'lounging', stateTimer: 999 });
    const ctx = barCtx();
    const sitAt = (entry: Entry, spot: CasinoSeatSpot) => {
      ctx.occupancy.reserve(spot.id, entry.state.id);
      ctx.occupancy.occupy(spot.id, entry.state.id);
      Object.assign(entry.state, { activity: 'gambling', targetSeatId: spot.id, x: spot.x, z: spot.z, floor: spot.floor,
        yaw: spot.yaw, distracted: true, stateTimer: 30 });
    };
    const [couch, stool] = entries;
    sitAt(couch, BAR.find(s => s.id === 'lounge_seat_0')!);
    sitAt(stool, BAR.find(s => s.id === 'bar_stool_1')!);
    manager.update(0.016, null, undefined, ctx);
    const couchArm = couch.rig.leftArm!.rotation.x;
    const stoolArm = stool.rig.leftArm!.rotation.x;
    manager.update(0.3, null, undefined, ctx);

    // Couch: hips down on the low cushion, knees bent toward the floor, arms still at rest.
    expect(couch.mesh.position.y).toBeCloseTo(-0.22, 6);
    expect(couch.rig.leftLeg!.rotation.x).toBeLessThan(-1);
    expect(couch.rig.leftLeg!.rotation.x).toBeGreaterThan(-Math.PI / 2 + 0.1);
    expect(couch.rig.leftArm!.rotation.x).toBe(couchArm);
    expect(couch.rig.leftArm!.rotation.x).toBeGreaterThan(-0.4);
    // Stool: hips up on the 0.77 m cushion, forearms on the counter, no card flick.
    expect(stool.mesh.position.y).toBeGreaterThan(0);
    expect(stool.rig.leftLeg!.rotation.x).toBeLessThan(-0.8);
    expect(stool.rig.leftArm!.rotation.x).toBe(stoolArm);
    expect(stool.rig.leftArm!.rotation.x).toBeLessThan(-0.6);
    expect(manager.getCustomers().find(c => c.id === couch.state.id)!.distracted).toBe(true);
    manager.dispose();
  });

  it('Lounge Lizard counts lounging customers as distracted', async () => {
    const manager = await NpcManager.create(new THREE.Scene(), new AssetRegistry(), graph(), [], null, () => 0.5);
    const { entries } = manager as unknown as { entries: { state: ReturnType<typeof createCustomerNpcState> }[] };
    const activities = ['lounging', 'roaming', 'playing_machine', 'gambling', 'using_stall'] as const;
    activities.forEach((activity, i) => { entries[i].state.activity = activity; });
    const distracted = () => activities.map((_, i) =>
      manager.getCustomers().find((c) => c.id === entries[i].state.id)!.distracted);
    expect(distracted()).toEqual([false, false, true, true, false]);
    manager.setLoungeLizard(true);
    expect(distracted()).toEqual([true, false, true, true, false]);
    manager.setLoungeLizard(false);
    expect(distracted()).toEqual([false, false, true, true, false]);
    manager.dispose();
  });

  it('customers lounge on the casino couch', async () => {
    const nodes = graph();
    const spots = [...BAR, ...CASINO_COUCH_SEATS];
    let next: number[] = [];
    const manager = await NpcManager.create(new THREE.Scene(), new AssetRegistry(), nodes, [], null,
      () => next.shift() ?? 0.5);
    type Entry = {
      state: ReturnType<typeof createCustomerNpcState>;
      mesh: THREE.Object3D;
      rig: { leftLeg?: THREE.Object3D };
    };
    const entries = (manager as unknown as { entries: Entry[] }).entries;
    for (const { state } of entries) Object.assign(state, { activity: 'lounging', stateTimer: 999 });
    const { state, mesh, rig } = entries[0];
    for (const [i, spot] of CASINO_COUCH_SEATS.entries()) {
      const ctx = { occupancy: new SeatOccupancy(), spots };
      Object.assign(state, { activity: 'lounging', stateTimer: 0, targetSeatId: null, path: [],
        x: nodes[28].x, z: nodes[28].z });
      next = [0, (BAR.length + i + 0.5) / spots.length]; // a bar visit, then this seat
      manager.update(0.05, null, undefined, ctx);
      expect(state.targetSeatId).toBe(spot.id);
      expect([{ x: state.targetX, z: state.targetZ }, ...state.path].slice(-3).map(({ x, z }) => ({ x, z })))
        .toEqual([spot.approach, spot.entry, { x: spot.x, z: spot.z }]);

      let closest = { approach: Infinity, entry: Infinity };
      for (let tick = 0; tick < 1000 && state.activity === 'roaming'; tick++) {
        manager.update(0.05, null, undefined, ctx);
        const to = (p: { x: number; z: number }) => Math.hypot(state.x - p.x, state.z - p.z);
        closest = { approach: Math.min(closest.approach, to(spot.approach)), entry: Math.min(closest.entry, to(spot.entry)) };
      }
      expect(closest.approach, spot.id).toBeLessThan(0.3);
      expect(closest.entry, spot.id).toBeLessThan(0.3);
      // A seated customer's activity is 'gambling' in every spot; kind `couch` gives the lounging pose and a bar visit's stay.
      expect(state.activity).toBe('gambling');
      expect(ctx.occupancy.isOccupied(spot.id)).toBe(true);
      expect(state.stateTimer).toBe(rollBarVisitSeconds(() => 0.5));
      expect([state.x, state.z, state.yaw]).toEqual([spot.x, spot.z, spot.yaw]);
      expect(mesh.position.y).toBeCloseTo(5 + COUCH_POSE.y, 6);
      expect(rig.leftLeg!.rotation.x).toBe(COUCH_POSE.leg);
    }
    manager.dispose();
  });
});

describe('V4D customers in the crowd', () => {
  const graph = () => createCustomerNavigationGraph();
  const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  type Entry = { state: NpcAgentState; steer: SteerState; mesh: THREE.Object3D };

  async function setup(seed = 7) {
    const manager = await NpcManager.create(new THREE.Scene(), new AssetRegistry(), graph(), [], null, seeded(seed));
    return { manager, entries: (manager as unknown as { entries: Entry[] }).entries };
  }

  /** Everyone but the first `keep` stands idle, far away. */
  function park(entries: readonly Entry[], keep: number): void {
    entries.slice(keep).forEach(({ state }, i) => {
      Object.assign(state, { activity: 'lounging', stateTimer: Infinity, x: 1000 + i * 5, z: 1000, path: [] });
    });
  }

  /** This frame's crowd on open floor, without doorways. */
  function crowdOf(manager: NpcManager, player: XZ | null, floor = new StaticObstacleGrid([])): CrowdContext {
    const grid = new CrowdGrid();
    grid.rebuild(manager.getBodies());
    return { grid, floor, player, chokepoints: [], waiting: new Set(), stepAside: new Map(), ghosts: new Set() };
  }

  const goalOf = (npc: NpcAgentState) => npc.path[npc.path.length - 1] ?? { x: npc.targetX, z: npc.targetZ };

  it('without a crowd every customer steps exactly as before', async () => {
    const { manager, entries } = await setup();
    const plain = entries.map(({ state }) => structuredClone(state));
    const [managerRng, plainRng] = [vi.fn(seeded(3)), vi.fn(seeded(3))];
    (manager as unknown as { rng: () => number }).rng = managerRng;
    for (let i = 0; i < 600; i++) {
      manager.update(0.05, null);
      for (const npc of plain) stepNpcAgent(npc, 0.05, graph(), [], null, new Set(), plainRng);
    }
    expect(manager.getAgents()).toEqual(plain);
    expect(managerRng.mock.calls.length).toBe(plainRng.mock.calls.length);
    entries.forEach(({ state, mesh }) => {
      expect([mesh.position.x, mesh.position.z]).toEqual([state.x, state.z]);
    });
    manager.dispose();
  });

  it('hold pauses a walking customer but not its timers', () => {
    for (const activity of ['roaming', 'reporting'] as const) {
      const npc = createCustomerNpcState('a', 0, 0);
      Object.assign(npc, { activity, targetX: 4 });
      stepNpcAgent(npc, 0.5, SAMPLE_WAYPOINTS, [], null, undefined, () => 0.5, undefined, undefined, true);
      expect([npc.x, npc.z, npc.animPhase, npc.activity]).toEqual([0, 0, 0.5, activity]);
      stepNpcAgent(npc, 0.5, SAMPLE_WAYPOINTS, [], null, undefined, () => 0.5);
      expect(npc.x).toBeGreaterThan(0.7);
    }
    const lounger = createCustomerNpcState('b', 0, 0);
    Object.assign(lounger, { activity: 'lounging', stateTimer: 0.4 });
    stepNpcAgent(lounger, 0.5, SAMPLE_WAYPOINTS, [], null, undefined, () => 0.5, undefined, undefined, true);
    expect(lounger.activity).toBe('roaming');
  });

  it('customers held by the player find another way', async () => {
    const { manager, entries } = await setup();
    park(entries, 1);
    const [{ state, mesh }] = entries;
    const nodes = graph();
    // From node 5 down the hall to node 12, by way of node 9; the player stands in between.
    Object.assign(state, { activity: 'roaming', x: nodes[5].x, z: nodes[5].z, targetX: nodes[9].x, targetZ: nodes[9].z,
      path: [{ x: nodes[12].x, z: nodes[12].z }] });
    const player = { x: nodes[5].x, z: -5 };
    let heldFor = 0;
    let gaveUpAfter: number | null = null;
    let closest = Infinity;
    for (let i = 0; i < 400; i++) {
      const before = { x: state.x, z: state.z, next: state.targetZ };
      manager.update(0.05, null, undefined, undefined, crowdOf(manager, player));
      const [body] = manager.getBodies();
      closest = Math.min(closest, Math.hypot(body.x - player.x, body.z - player.z));
      if (gaveUpAfter !== null) continue;
      if (state.x === before.x && state.z === before.z) heldFor += 0.05;
      if (heldFor > 1 && heldFor < 1.04) expect(mesh.getObjectByName('left_leg')!.rotation.x).toBe(0); // stands
      if (state.targetZ !== before.next) gaveUpAfter = heldFor;
    }
    expect(gaveUpAfter).toBeGreaterThan(PLAYER_WAIT_GIVE_UP_S - 0.1);
    expect(gaveUpAfter).toBeLessThan(PLAYER_WAIT_GIVE_UP_S + 0.1);
    expect(closest).toBeGreaterThan(0.65);
    // It really got away, rather than waiting there again.
    expect(Math.hypot(state.x - player.x, state.z - player.z)).toBeGreaterThan(3);
    manager.dispose();
  });

  it('a customer with no way round the player keeps its route, and tries again only 3 s later', async () => {
    const { manager, entries } = await setup();
    park(entries, 1);
    const [{ state, steer }] = entries;
    const nodes = graph();
    const inside = nodes.find((n) => n.stallId === 'stall_door_2')!;
    const outside = nodes[inside.neighbors[0]];
    Object.assign(state, { activity: 'roaming', x: inside.x, z: inside.z, targetX: outside.x, targetZ: outside.z,
      path: [{ x: nodes[26].x, z: nodes[26].z }] });
    const player = { x: inside.x + 0.65, z: inside.z };
    // The stall's walls, so that its doorway is the only way out.
    const floor = new StaticObstacleGrid([-1, 1].map((side) =>
      ({ x: inside.x, y: 1, z: inside.z + side * 0.8, hx: 1.5, hy: 1, hz: 0.05 }))
      .concat({ x: inside.x - 0.6, y: 1, z: inside.z, hx: 0.05, hy: 1, hz: 0.8 }));
    const rng = vi.fn(() => 0.5);
    (manager as unknown as { rng: () => number }).rng = rng;
    let mostWait = 0;
    for (let i = 0; i < 200; i++) {
      manager.update(0.05, null, undefined, undefined, crowdOf(manager, player, floor));
      mostWait = Math.max(mostWait, steer.playerWait);
    }
    expect(state.targetX).toBe(outside.x);
    expect(state.x).toBeLessThan(inside.x + 0.1);
    expect(mostWait).toBeLessThan(PLAYER_WAIT_GIVE_UP_S);
    expect(rng).not.toHaveBeenCalled();
    // The player steps out of the way: off it goes.
    for (let i = 0; i < 40; i++) manager.update(0.05, null, undefined, undefined, crowdOf(manager, null, floor));
    expect(state.x).toBeGreaterThan(inside.x + 2);
    manager.dispose();
  });

  it('giving up frees the stall, seat and machine; a reporter goes on reporting', () => {
    const nodes = graph();
    const stalls = new StallOccupancy();
    const seats = new SeatOccupancy();
    const npc = createCustomerNpcState('a', nodes[26].x, nodes[26].z);
    stalls.reserve('stall_door_1', 'a');
    seats.reserve('slots_3', 'a');
    Object.assign(npc, { targetStallId: 'stall_door_1', targetSeatId: 'slots_3', targetSlotId: 'cabinet_1',
      targetMachineId: 'snake', activity: 'reporting' });
    giveUpDestination(npc, nodes, { occupancy: stalls } as unknown as Parameters<typeof giveUpDestination>[2],
      { occupancy: seats, spots: [] }, seeded(5));
    expect(stalls.holderOf('stall_door_1')).toBeNull();
    expect(seats.holderOf('slots_3')).toBeNull();
    expect(npc).toMatchObject({ targetStallId: null, targetSeatId: null, targetSlotId: null, targetMachineId: null,
      activity: 'reporting' });
    const goal = nodes.find((n) => n.x === goalOf(npc).x && n.z === goalOf(npc).z)!;
    expect(goal.zone).toBeUndefined();
  });

  it('a way round is found in one search, and is the same as one search per goal finds', () => {
    const nodes = graph();
    const edges = nodes.reduce((sum, n) => sum + n.neighbors.length, 0);
    for (let seed = 1; seed <= 200; seed++) {
      const rng = seeded(seed * 7919);
      const from = nodes[Math.floor(rng() * 37)];
      const player = nodes[Math.floor(rng() * 37)];
      // Off the node, so that the walk starts with a leg of its own.
      const npc = createCustomerNpcState('a', from.x + 0.5, from.z);
      const canWalk = vi.fn((_a: XZ, b: XZ) => b.x !== player.x || b.z !== player.z);
      const near = (n: XZ) => Math.hypot(n.x - npc.x, n.z - npc.z);
      const start = nodes.map((_, i) => i).filter((i) => !nodes[i].stallId && floorOf(nodes[i]) === 0 && canWalk(npc, nodes[i]))
        .reduce((best, i) => (near(nodes[i]) < near(nodes[best]) ? i : best));
      const routes = nodes.flatMap((n, i) => (n.zone === undefined && !n.passing && !stairAt(n) && near(n) > 0.3
        ? [findWaypointIndexPath(nodes, start, i, canWalk)] : [])).filter((r) => r !== null);
      const roll = rng();
      const expected = routes[Math.floor(roll * routes.length)].map((i) => placeOf(nodes[i]));
      canWalk.mockClear();
      giveUpDestination(npc, nodes, undefined, undefined, () => roll, canWalk);
      expect([{ x: npc.targetX, z: npc.targetZ }, ...npc.path], `seed ${seed}`).toEqual(expected);
      expect(canWalk.mock.calls.length).toBeLessThanOrEqual(nodes.length + edges);
    }
  });

  it('a seated, machine-playing or stall customer is solid where it sits', async () => {
    const { manager, entries } = await setup();
    park(entries, 4);
    const fixed = ['gambling', 'playing_machine', 'using_stall'] as const;
    fixed.forEach((activity, i) => {
      Object.assign(entries[i].state, { activity, stateTimer: 100, x: i * 0.4, z: 0 });
      // An offset left from the walk there.
      entries[i].steer = { ...createSteerState(0, 0), ox: 0.3, oz: -0.2 };
    });
    // Someone idle right beside them.
    Object.assign(entries[3].state, { activity: 'lounging', stateTimer: 100, x: 0.4, z: 0.2 });
    for (let i = 0; i < 20; i++) {
      manager.update(0.05, null, undefined, undefined, crowdOf(manager, { x: 0.2, z: -0.3 }));
      fixed.forEach((_, k) => {
        expect(manager.getBodies()[k]).toMatchObject({ x: k * 0.4, z: 0, fixed: true, heading: null, kind: 'customer' });
        expect([entries[k].steer.ox, entries[k].steer.oz]).toEqual([0, 0]);
      });
    }
    expect(manager.getBodies()[3].fixed).toBe(false);
    manager.dispose();
  });

  it('taking a machine drops the offset of the walk there', async () => {
    const { manager, entries } = await setup();
    park(entries, 1);
    manager.setCabinetAnchors([{ slotId: 'cabinet_0', machineId: 'snake', position: new THREE.Vector3(2, 0, 0),
      facingYaw: 0 }] as unknown as CabinetAnchor[]);
    const [entry] = entries;
    Object.assign(entry.state, { activity: 'roaming', x: 1.8, z: 0, targetX: 2, targetZ: 0, path: [],
      targetSlotId: 'cabinet_0', targetMachineId: 'snake' });
    entry.steer = { ...createSteerState(1.8, 0), oz: 0.4 };
    manager.update(0.05, null, undefined, undefined, crowdOf(manager, null));
    expect(entry.state.activity).toBe('playing_machine');
    expect(manager.getBodies()[0]).toMatchObject({ x: 2, z: 0, fixed: true });
    manager.dispose();
  });

  it('a held customer keeps its heading, and a standing one has none', async () => {
    const { manager, entries } = await setup();
    park(entries, 2);
    Object.assign(entries[0].state, { activity: 'roaming', x: 0, z: 0, targetX: 5, targetZ: 0, path: [] });
    Object.assign(entries[1].state, { activity: 'lounging', stateTimer: 100, x: 20, z: 0, targetX: 9, targetZ: 9 });
    const ctx = crowdOf(manager, null);
    manager.update(0.05, null, undefined, undefined, { ...ctx, waiting: new Set([entries[0].state.id]) });
    const [held, standing] = manager.getBodies();
    expect(entries[0].state.x).toBe(0);
    expect(held.heading).toEqual({ x: 1, z: 0 });
    expect(standing.heading).toBeNull();
    manager.dispose();
  });

  it('the mesh, pickpocket position and witness origin follow the displaced position', async () => {
    const { manager, entries } = await setup();
    park(entries, 1);
    const [entry] = entries;
    Object.assign(entry.state, { activity: 'lounging', stateTimer: 100, x: 0, z: 0, yaw: 0 });
    entry.steer = { ...createSteerState(0, 0), ox: 0.5, aside: { x: 0.5, z: 0 }, asideLeft: 10 };
    manager.update(0.05, null, undefined, undefined, crowdOf(manager, null));
    expect(manager.getAgents()[0]).toMatchObject({ x: 0, z: 0 });
    expect(manager.getBodies()[0].x).toBeCloseTo(0.5, 6);
    expect(entry.mesh.position.x).toBeCloseTo(0.5, 6);
    expect(manager.getCustomers()[0].position.x).toBeCloseTo(0.5, 6);
    const world = new InteractableManager();
    // 8 m of sight, from the body: the first point is just within it, the second just out of it.
    expect(manager.findWitness(new THREE.Vector3(4.5 - 0.05, 1.65, 6.9), world)).toBe(entry.state.id);
    expect(manager.findWitness(new THREE.Vector3(-3.5 + 0.05, 1.65, 7), world)).toBeNull();
    // 1.9 m behind the body, but over 2 m from the route point.
    expect(manager.findPickpocketTarget(new THREE.Vector3(1.4, 1.65, -1.6), new THREE.Vector3(-0.4, 0, 1), world)?.id)
      .toBe(entry.state.id);

    manager.resetSteering();
    expect(manager.getBodies()[0]).toMatchObject({ x: 0, z: 0 });
    expect(entry.mesh.position.x).toBe(0);
    expect(PLAYER_CLEARANCE_M).toBeGreaterThan(0.65);
    manager.dispose();
  });
});
