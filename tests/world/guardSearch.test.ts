import { describe, expect, it, vi } from 'vitest';
import type { XZ } from '../../src/world/crowd';
import { followAreas } from '../../src/world/doorRegistry';
import { WEST_STAIRS, stairEndAhead, type FloorId } from '../../src/world/floors';
import {
  AREA_POINT_LOOK_SECONDS,
  CAMERA_REPORT_GUARDS,
  CAMERA_REPORT_INTERVAL_S,
  CameraSightingClock,
  FOLLOW_DOOR_RADIUS_M,
  GUARD_AREA_SEARCH_SECONDS,
  GUARD_FACE_TURN_RATE,
  GUARD_LOOK_TURN_RATE,
  GUARD_SEARCH_SECONDS,
  HEADING_MIN_MOVE_M,
  LAST_KNOWN_LEAD_STEPS_M,
  SIGHT_TRAIL_SECONDS,
  areaSearchSeconds,
  cameraReportDue,
  beyondDoorway,
  followThrough,
  headingFromTrail,
  projectLastKnown,
} from '../../src/world/guardSearch';

const EAST = { x: 1, z: 0 };
const WEST = { x: -1, z: 0 };
const SOUTH = { x: 0, z: 1 };
const NORTH = { x: 0, z: -1 };

it('the search values match the plan', () => {
  expect([SIGHT_TRAIL_SECONDS, HEADING_MIN_MOVE_M, FOLLOW_DOOR_RADIUS_M]).toEqual([0.5, 0.2, 2.5]);
  expect(LAST_KNOWN_LEAD_STEPS_M).toEqual([2, 1.5, 1, 0.5]);
  expect([GUARD_SEARCH_SECONDS, GUARD_AREA_SEARCH_SECONDS, AREA_POINT_LOOK_SECONDS]).toEqual([3, 6, 2.2]);
  expect([GUARD_FACE_TURN_RATE, GUARD_LOOK_TURN_RATE]).toEqual([Math.PI * 2, Math.PI * 2 / 3]);
  // At each point he sees all round him, with his 110 degree view.
  expect(AREA_POINT_LOOK_SECONDS * GUARD_LOOK_TURN_RATE * 180 / Math.PI + 110).toBeGreaterThan(360);
  expect([CAMERA_REPORT_GUARDS, CAMERA_REPORT_INTERVAL_S]).toEqual([2, 2]);
});

it('a room is searched for 6 s, or as long as a look round from each of its points takes', () => {
  expect(areaSearchSeconds(1)).toBe(6);
  expect(areaSearchSeconds(2)).toBe(6);
  expect(areaSearchSeconds(3)).toBeCloseTo(8.5, 9);
  expect(areaSearchSeconds(4)).toBeCloseTo(11.65, 9);
});

it('headingFromTrail: null when still or under 0.2 m, else the unit direction over 0.5 s', () => {
  const at = (x: number, z: number, t: number) => ({ x, z, t });
  expect(headingFromTrail([])).toBeNull();
  expect(headingFromTrail([at(5, 5, 0)])).toBeNull();
  expect(headingFromTrail([at(5, 5, 0), at(5, 5, 0.5)])).toBeNull();
  expect(headingFromTrail([at(0, 0, 0), at(0.19, 0, 0.5)])).toBeNull();
  const h = headingFromTrail([at(0, 0, 0), at(1, 9, 0.2), at(3, 4, 0.5)])!;
  expect(h.x).toBeCloseTo(0.6, 9);
  expect(h.z).toBeCloseTo(0.8, 9);
  // Only the last 0.5 s count: before that he ran the other way.
  const turned = headingFromTrail([at(50, 0, 0), at(0, 0, 1), at(0, 1, 1.5)])!;
  expect(turned.x).toBeCloseTo(0, 9);
  expect(turned.z).toBeCloseTo(1, 9);
});

it('projectLastKnown leads 2 m, shortening to stay walkable', () => {
  const seen = { x: 0, z: 0 };
  /** A guard's body is 0.3 m wide each way. */
  const wallAt = (x: number) => (_: XZ, to: XZ) => to.x + 0.3 <= x;
  expect(projectLastKnown(seen, EAST, () => true)).toEqual({ x: 2, z: 0 });
  expect(projectLastKnown(seen, EAST, wallAt(1.6))).toEqual({ x: 1, z: 0 });
  expect(projectLastKnown(seen, EAST, wallAt(0.4))).toEqual(seen);
  const walk = vi.fn(() => true);
  expect(projectLastKnown(seen, null, walk)).toEqual(seen);
  expect(walk).not.toHaveBeenCalled();
});

describe('followThrough', () => {
  const areas = followAreas();
  /** Going North at the West stairs' door he is taken to be at their foot, in this area. */
  const downTo = (x: number, z: number) => {
    const off = stairEndAhead({ x, z }, NORTH)!;
    expect(off.end).toBe(WEST_STAIRS.bottom);
    return followThrough(off.end, off.heading, areas)?.id;
  };
  const into = (x: number, z: number, heading: XZ | null, floor?: FloorId) => followThrough({ x, z, floor }, heading, areas)?.id ?? null;

  it('followThrough: inside an area, or stepping through its door', () => {
    expect(into(-30.2, -10.5, WEST)).toBe('west_restroom');
    expect(into(-32.5, -12, WEST)).toBe('west_restroom');
    expect(into(-32.5, -12, null)).toBe('west_restroom');
    expect(into(-1, 22, SOUTH)).toBe('south_restroom');
    expect(into(-7.2, -22, NORTH)).toBe('maintenance_room');
    expect(into(-12.65, -22, NORTH)).toBe('employee_room');
    // In the doorway, past its middle, but not yet in the room.
    expect(into(-7.2, -23.4, NORTH)).toBe('maintenance_room');
    // Off the middle of the doorway, but still through it.
    expect(into(-30.2, -10.0, WEST)).toBe('west_restroom');
  });

  it('a door out of one area into the next wins over the area he was seen in', () => {
    expect(into(-15.3, -27.6, NORTH)).toBe('employee_restroom');
    expect(into(-15.3, -27.6, SOUTH)).toBe('employee_room');
    expect(into(-15.3, -27.6, null)).toBe('employee_room');
  });

  it('seen in a doorway, moving but not on the way out, he was going into the room', () => {
    // In the middle of the security door, turning along the wall.
    expect(into(13.02, -17.6, SOUTH)).toBe('security_room');
    expect(into(13.02, -17.6, EAST)).toBe('security_room');
    expect(into(13.02, -17.6, WEST)).toBeNull();
    expect(into(13.02, -17.6, null)).toBeNull();
  });

  it('V7: seen for a moment on the sill of a door out of his area, he may be in the next', () => {
    const beyond = (x: number, z: number, floor?: FloorId) => beyondDoorway({ x, z, floor }, areas)?.id ?? null;
    // From the hallway into the vault, and into the prize cage by either of its two doors.
    expect(beyond(31.23, 6.44, -1)).toBe('vault');
    expect(beyond(-5.3, 15, -1)).toBe('prize_cage');
    expect(beyond(-9.4, 13.65, -1)).toBe('prize_cage');
    // Farther off, on the other floor, in the vault already, or from no area at all.
    expect(beyond(30.6, 6.44, -1)).toBeNull();
    expect(beyond(31.23, 6.44)).toBeNull();
    expect(beyond(31.7, 6.44, -1)).toBeNull();
    expect(beyond(13.02, -17.6)).toBeNull();
  });

  it('walking past a door is not going through it', () => {
    expect(into(-30.2, -10.5, SOUTH)).toBeNull();
    expect(into(-30.2, -12, SOUTH)).toBeNull();
    expect(into(-30.2, -10.5, EAST)).toBeNull();
    expect(into(-30.2, -10.5, null)).toBeNull();
    expect(into(-28, -10.5, WEST)).toBeNull(); // 3 m from the doorway
    expect(into(-30.2, -12.3, WEST)).toBeNull(); // at the wall beside it
  });

  it('V4E: the locked rooms and the staff wing are followed into too', () => {
    expect(into(12.2, -17.5, EAST)).toBe('security_room');
    expect(into(14.4, -17.5, null)).toBe('security_room');
    expect(into(-19.5, -22, NORTH)).toBe('staff_wing');
    expect(into(-5.3, 15.4, NORTH, -1)).toBe('prize_cage');
    expect(into(-22.9, -25, NORTH)).toBe('manager_office');
    expect(downTo(-29.86, -25)).toBe('service_corridor');
    expect(into(-10.4, 13.65, EAST, -1)).toBe('prize_cage');
    // Downstairs since V7, by either door.
    expect(into(2.46, 23.6, NORTH, -1)).toBe('electrical_room');
    expect(into(-1.5, 20.95, EAST, -1)).toBe('electrical_room');
    expect(into(2.46, 20, null, -1)).toBe('electrical_room');
    expect(into(2.46, 23.6, NORTH)).not.toBe('electrical_room');
    // Along the corridor, past their doors.
    expect(into(-21.6, -25, WEST)).toBe('staff_wing');
  });

  it('V5C: across the wider hallway a run straight at a room door is followed in, and only there', () => {
    // Just through the wing's door, straight at the passage: a part of the hallway (V7).
    expect(into(-19.5, -23.9, NORTH)).toBe('staff_wing');
    expect(into(-22.9, -23.8, NORTH)).toBe('manager_office');
    expect(downTo(-29.86, -23.8)).toBe('service_corridor');
    // Along the hallway, or back out, he is not sent into a room.
    for (const heading of [WEST, EAST, null]) expect(into(-19.5, -23.9, heading)).toBe('staff_wing');
    expect(into(-19.5, -26, WEST)).toBe('staff_wing');
    // Every other door keeps its 2.5 m.
    const wide = areas.filter((area) => area.followRadiusM !== undefined);
    expect(wide.map((area) => area.id).sort()).toEqual(['manager_office']);
    expect(wide.map((area) => area.followRadiusM)).toEqual([3.5]);
    expect(into(-28.6, -10.5, WEST)).toBe('west_restroom');
    expect(into(-28.4, -10.5, WEST)).toBeNull();
  });
});

describe('followThrough: a door is followed only from the side it opens from', () => {
  const areas = followAreas();
  const into = (x: number, z: number, heading: XZ | null) => followThrough({ x, z }, heading, areas)?.id ?? null;
  const yaw = (degrees: number): XZ => ({ x: Math.sin(degrees * Math.PI / 180), z: Math.cos(degrees * Math.PI / 180) });

  it('not through a wall from the next room, near or far', () => {
    expect(into(-22.3, -27.1, EAST)).toBe('manager_office');
    expect(into(-25.3, -27.1, WEST)).toBe('manager_office');
    expect(into(-20.1, -27.1, WEST)).toBe('staff_wing');
    // Beside the Break Room's door to the hallway, and through it (V7).
    expect(into(-16.45, -25.6, WEST)).toBe('employee_room');
    expect(into(-16.45, -28.25, yaw(290))).toBe('staff_wing');
    // Within every door's own 2.5 m too, where the walls between leave room for it.
    expect(into(-21.9, -27.1, EAST)).toBe('manager_office');
    expect(into(-26.05, -27.0, WEST)).toBe('manager_office');
    expect(into(-20.6, -27.1, WEST)).toBe('staff_wing');
  });

  it('V7: nor is one on the far side of a wall across his way, though there is floor of his own area right before it', () => {
    const rect = (minX: number, maxX: number) => ({ minX, maxX, minZ: 0, maxZ: 3, floor: 0 as const });
    const from = (bounds: ReturnType<typeof rect>[]) => [
      { id: 'service_corridor' as const, bounds, doorways: [], points: [] },
      { id: 'electrical_room' as const, bounds: [rect(3, 6)], doorways: [{ x: 3, z: 1 }], points: [], from: 'service_corridor' as const },
    ];
    const seen = { x: 0.7, z: 1 };
    expect(followThrough(seen, EAST, from([rect(0, 1.2), rect(1.8, 2.99)]))?.id).toBe('service_corridor');
    expect(followThrough(seen, EAST, from([rect(0, 2.99)]))?.id).toBe('electrical_room');
  });

  it('V7: the door between the Break Room and the hallway is followed both ways, whichever of the two one is in', () => {
    expect(into(-19.5, -27.65, EAST)).toBe('employee_room');
    expect(into(-15.4, -27.65, WEST)).toBe('staff_wing');
    // Going by it, or standing before it, he stays where he is.
    for (const heading of [NORTH, SOUTH, WEST, null]) expect(into(-18.2, -27.65, heading)).toBe('staff_wing');
    for (const heading of [SOUTH, EAST, null]) expect(into(-16.4, -27.65, heading)).toBe('employee_room');
  });

  it('the Break Room reaches no wing room at 2.5 m, and its bathroom still opens from it', () => {
    // Its West wall is well over that from the office door.
    expect(-16.8 - -22.9).toBeGreaterThan(FOLLOW_DOOR_RADIUS_M);
    expect(into(-15.3, -27.6, NORTH)).toBe('employee_restroom');
  });

  it('standing in a wing room doorway, not on the way out, he was going in', () => {
    const [x, id] = [-22.9, 'manager_office'];
    expect(into(x, -26.6, NORTH)).toBe(id);
    expect(into(x + 0.3, -26.65, NORTH)).toBe(id);
    expect(into(x, -26.6, SOUTH)).toBeNull();
  });
});

describe('camera reports', () => {
  it('the camera clock fires at once, then every 2 s, and re-arms when unseen', () => {
    const clock = new CameraSightingClock();
    const fired: number[] = [];
    for (let i = 0; i <= 46; i++) if (clock.step(0.1, i !== 45)) fired.push(i / 10);
    expect(fired).toEqual([0, 2, 4, 4.6]);
    clock.reset();
    expect(clock.step(0.1, true)).toBe(true);
  });

  it('a frame of no time leaves the clock alone', () => {
    const clock = new CameraSightingClock();
    clock.step(0.1, true);
    for (let i = 0; i < 100; i++) expect(clock.step(0, true)).toBe(false);
    for (let i = 0; i < 19; i++) expect(clock.step(0.1, true)).toBe(false);
    expect(clock.step(0.1, true)).toBe(true);
  });

  it('a live camera seeing a wanted player sends two guards; an unwanted player sends none', () => {
    const spot = { x: 3, z: 4 };
    const investigateAt = vi.fn();
    const camerasSee = vi.fn(() => true);
    const run = (seconds: number, wanted: boolean, escorted = false) => {
      const clock = new CameraSightingClock();
      for (let i = 0; i < Math.round(seconds / 0.1); i++) {
        if (cameraReportDue(clock, 0.1, { wanted, escorted, camerasSee })) investigateAt(spot, CAMERA_REPORT_GUARDS);
      }
    };
    run(5, false);
    run(5, true, true); // a guard already has the player
    expect(investigateAt).not.toHaveBeenCalled();
    expect(camerasSee).not.toHaveBeenCalled(); // nor is the sight check run for nothing
    run(5, true);
    expect(investigateAt.mock.calls).toEqual([[spot, 2], [spot, 2], [spot, 2]]);
    camerasSee.mockReturnValue(false);
    run(5, true);
    expect(investigateAt).toHaveBeenCalledTimes(3);
  });
});
