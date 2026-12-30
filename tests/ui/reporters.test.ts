import { describe, expect, it, vi } from 'vitest';
import {
  REPORT_ARRIVE_RADIUS_M,
  REPORT_TIMEOUT_SECONDS,
  REPORT_WITNESS_TOAST,
  STAFF_AREAS,
  clearReports,
  dropReports,
  queueReport,
  reporterDestination,
  nearestGuardDistance,
  staffAreas,
  stepReports,
  tamperReported,
  type PendingReport,
} from '../../src/reporters';
import { SOUTH_STAIRS } from '../../src/world/floors';
import { areaSpec } from '../../src/world/doorRegistry';

const at = { x: 3, z: -4 };
const noGuard = () => null;

/** Steps `reports` in `dt` slices for `seconds`, collecting every landing. */
function run(
  reports: PendingReport[],
  seconds: number,
  dt: number,
  distanceToGuard: (npcId: string, t: number) => number | null,
) {
  const landed: PendingReport[] = [];
  let pending = reports;
  let t = 0;
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    t += dt;
    const step = stepReports(pending, dt, (id) => distanceToGuard(id, t));
    pending = step.pending;
    landed.push(...step.landed);
  }
  return { pending, landed };
}

describe('witness reporters (spec 4.4)', () => {
  it('takes the public stairs when the only guard patrols the other public floor', () => {
    const court = { x: 26, z: 0 };
    const casino = { ...court, floor: 1 as const };
    expect(reporterDestination(court, [casino])).toEqual(casino);
    expect(reporterDestination(casino, [court])).toEqual(court);
    expect(nearestGuardDistance(court, [casino])).toBeNull();
  });
  it('uses the spec values and toast', () => {
    expect(REPORT_TIMEOUT_SECONDS).toBe(25);
    expect(REPORT_ARRIVE_RADIUS_M).toBe(1.5);
    expect(REPORT_WITNESS_TOAST).toBe('Someone saw that — they\'re heading for security.');
  });

  it.each([
    [false, false, true, true],
    [false, true, true, false],
    [false, true, false, false],
    [false, false, false, false],
    [true, false, true, false],
    [true, true, true, false],
  ])('tamperReported(legitimate %s, guard %s, customer %s) -> %s', (legitimate, guard, customer, expected) => {
    expect(tamperReported(legitimate, guard, customer)).toBe(expected);
  });

  it('queueReport adds a fresh report without touching the input', () => {
    const before: PendingReport[] = [];
    const after = queueReport(before, 'customer_3', 'trench_coat', at);
    expect(before).toEqual([]);
    expect(after).toEqual([{ npcId: 'customer_3', outfit: 'trench_coat', at, elapsed: 0 }]);
    expect(after[0].at).not.toBe(at);
  });

  it('heads for the nearest guard outside the closet, never one inside it', () => {
    const from = { x: -7, z: -20 };
    const inCloset = { x: -7.2, z: -23.4 };
    const far = { x: 10, z: 5 };
    const nearer = { x: -12, z: -20 };
    expect(reporterDestination(from, [inCloset, far, nearer])).toEqual(nearer);
    expect(reporterDestination(from, [inCloset, far])).toEqual(far);
    expect(reporterDestination(from, [inCloset])).toEqual(STAFF_AREAS[0].waitPoint);
    expect(reporterDestination(from, [])).toBeNull();
    // In front of the doorway, on the lobby side of the North wall.
    expect(STAFF_AREAS[0].waitPoint.x).toBeCloseTo(-7.2);
    expect(STAFF_AREAS[0].waitPoint.z).toBeCloseTo(-21.2);
  });

  it('a reporter does not walk into any staff room: it follows a guard outside, else waits in the lobby by the nearest one', () => {
    expect(STAFF_AREAS).toHaveLength(12);
    // Then the vault's lobby, the vault, the basement's three (V7). They are off the casino (see vault.test.ts).
    expect(STAFF_AREAS[7].bounds).toBe(areaSpec('vault_lobby').bounds);
    expect(STAFF_AREAS[8].bounds).toBe(areaSpec('vault').bounds);
    expect(STAFF_AREAS[9].bounds).toBe(areaSpec('storage_hall').bounds);
    expect(STAFF_AREAS[10].bounds).toBe(areaSpec('service_corridor').bounds);
    expect(STAFF_AREAS[11].bounds).toBe(areaSpec('prize_cage').bounds);
    const [closet, room, security, bathroom, ...wing] = STAFF_AREAS.slice(0, 7);
    // V4E: the staff wing and its rooms, all waited for at the wing's own door. The electrical room is downstairs since V7.
    expect(wing.map((area) => area.bounds)).toEqual(
      (['staff_wing', 'manager_office', 'electrical_room'] as const).map((id) => areaSpec(id).bounds));
    for (const guard of [{ x: -25, z: -24.5 }, { x: -19.5, z: -28 }, { x: -22.9, z: -26.6 }, { x: -29.7, z: -30 }]) {
      const wait = reporterDestination({ x: -20, z: -18 }, [guard])!;
      expect(wait.x).toBeCloseTo(-19.5);
      expect(wait.z).toBeCloseTo(-21.2);
    }
    expect(reporterDestination({ x: -20, z: -18 }, [{ x: 2.46, z: 20, floor: -1 }])).toEqual(SOUTH_STAIRS.top);
    // V4B: a guard in the employee restroom is waited for at the employee room's door.
    expect(bathroom.waitPoint).toEqual(room.waitPoint);
    expect(reporterDestination({ x: -20, z: -18 }, [{ x: -15.3, z: -30.0 }])).toEqual(room.waitPoint);
    // V3C2: the security room, its wait point in the lobby before the east-wall door.
    expect(security.waitPoint).toEqual({ x: 11.4, z: -17.5 });
    expect(reporterDestination({ x: 0, z: -18 }, [{ x: 15.3, z: -20 }])).toEqual(security.waitPoint);
    expect(reporterDestination({ x: 0, z: -18 }, [{ x: 15.3, z: -20 }, { x: 10, z: 5 }])).toEqual({ x: 10, z: 5 });
    expect(room.waitPoint.x).toBeCloseTo(-12.65);
    expect(room.waitPoint.z).toBeCloseTo(-21.2);
    const from = { x: -10, z: -18 };
    const inRoom = { x: -12.65, z: -24.6 };
    const inCloset = { x: -7.2, z: -24.6 };
    const outside = { x: 10, z: 5 };
    expect(reporterDestination(from, [inRoom, inCloset, outside])).toEqual(outside);
    expect(reporterDestination(from, [inRoom])).toEqual(room.waitPoint);
    expect(reporterDestination({ x: -12, z: -18 }, [inCloset, inRoom])).toEqual(room.waitPoint);
    expect(reporterDestination({ x: -7, z: -18 }, [inRoom, inCloset])).toEqual(closet.waitPoint);
    for (const { waitPoint, bounds } of STAFF_AREAS) {
      expect(waitPoint.z).toBeGreaterThan(-23);
      const inside = bounds.some((r) => waitPoint.x >= r.minX && waitPoint.x <= r.maxX &&
        waitPoint.z >= r.minZ && waitPoint.z <= r.maxZ);
      expect(inside).toBe(false);
    }
  });

  it('a guard in the doorway of a staff room counts as inside it', () => {
    const [closet, room, security, bathroom] = STAFF_AREAS;
    const from = { x: -10, z: -18 };
    // Between the employee room and its restroom, in the thickness of the wall.
    for (const z of [-28.9, -28.77, -28.65]) {
      expect(reporterDestination(from, [{ x: -15.3, z }])).toEqual(bathroom.waitPoint);
      expect(reporterDestination(from, [{ x: -15.3, z }, { x: 10, z: 5 }])).toEqual({ x: 10, z: 5 });
    }
    expect(reporterDestination(from, [{ x: 13, z: -17.5 }])).toEqual(security.waitPoint);
    expect(reporterDestination(from, [{ x: -7.2, z: -23.25 }])).toEqual(closet.waitPoint);
    expect(reporterDestination(from, [{ x: -12.65, z: -23.25 }])).toEqual(room.waitPoint);
    // A restroom's customers walk in.
    expect(reporterDestination(from, [{ x: -31, z: -10.5 }])).toEqual({ x: -31, z: -10.5 });
  });

  it('a staff area of several rects counts whole', () => {
    const { bounds: [hall], ...room } = areaSpec('employee_room');
    const alcove = { minX: 20, maxX: 22, minZ: 30, maxZ: 33 };
    const areas = staffAreas([{ ...room, bounds: [hall, alcove] }]);
    const from = { x: 0, z: 0 };
    const elsewhere = { x: 60, z: 60 };
    for (const inside of [{ x: -12.65, z: -24.6 }, { x: 21, z: 32 }, { x: 20, z: 30 }]) {
      expect(reporterDestination(from, [inside], areas)).toEqual(room.waitPoint);
      expect(reporterDestination(from, [inside, elsewhere], areas)).toEqual(elsewhere);
    }
    // Its doorway still counts, and the floor between the rects does not.
    expect(reporterDestination(from, [{ x: -12.65, z: -23.25 }], areas)).toEqual(room.waitPoint);
    expect(reporterDestination(from, [{ x: 5, z: 5 }], areas)).toEqual({ x: 5, z: 5 });
  });

  it('lands when within 1.5 m of a guard', () => {
    const reports = queueReport([], 'customer_1', 'default', at);
    const far = stepReports(reports, 0.1, () => 1.51);
    expect(far.landed).toEqual([]);
    expect(far.pending).toHaveLength(1);
    expect(far.pending[0].elapsed).toBeCloseTo(0.1);
    // The input is never mutated.
    expect(reports[0].elapsed).toBe(0);

    const near = stepReports(far.pending, 0.1, () => 1.5);
    expect(near.pending).toEqual([]);
    expect(near.landed).toHaveLength(1);
    expect(near.landed[0]).toMatchObject({ npcId: 'customer_1', outfit: 'default', at });
  });

  it('lands at 25 s even with no guard', () => {
    const reports = queueReport([], 'customer_1', 'fake_mustache', at);
    const early = run(reports, 24.9, 0.1, noGuard);
    expect(early.landed).toEqual([]);
    expect(early.pending).toHaveLength(1);
    const late = stepReports(early.pending, 0.1, noGuard);
    expect(late.pending).toEqual([]);
    expect(late.landed).toHaveLength(1);
    expect(late.landed[0]).toMatchObject({ npcId: 'customer_1', outfit: 'fake_mustache', at });
  });

  it('a guard far away never lands a report before the timeout', () => {
    const { landed } = run(queueReport([], 'customer_1', 'default', at), 24.8, 0.2, () => 40);
    expect(landed).toEqual([]);
  });

  it('two witnesses → two reports, each lands once', () => {
    let reports = queueReport([], 'customer_1', 'default', at);
    reports = queueReport(reports, 'customer_2', 'trench_coat', { x: -1, z: 1 });
    // customer_1 reaches a guard at 3 s; customer_2 never does and times out.
    const { pending, landed } = run(reports, 40, 0.1,
      (id, t) => (id === 'customer_1' && t >= 3 ? 0.5 : null));
    expect(pending).toEqual([]);
    expect(landed.map((r) => [r.npcId, r.outfit])).toEqual([
      ['customer_1', 'default'],
      ['customer_2', 'trench_coat'],
    ]);
  });

  it('cleared on teardown: dropReports cancels every reporter once and a report queued before it never lands', () => {
    let reports = queueReport([], 'customer_1', 'default', at);
    reports = queueReport(reports, 'customer_2', 'trench_coat', { x: 0, z: 0 });
    // A half-walked report: it would land on the very next step near a guard.
    reports = stepReports(reports, 10, () => null).pending;
    expect(stepReports(reports, 0.1, () => 0).landed).toHaveLength(2);

    const cancel = vi.fn();
    const dropped = dropReports(reports, cancel);
    expect(dropped).toEqual([]);
    expect(cancel.mock.calls).toEqual([['customer_1'], ['customer_2']]);
    // Nothing the drop saw lands afterwards, by a guard or past the timeout.
    expect(stepReports(dropped, 30, () => 0)).toEqual({ pending: [], landed: [] });
    expect(run(dropped, 30, 0.5, () => 0).landed).toEqual([]);
    // The input list itself is not mutated, and an empty drop cancels nothing.
    expect(reports).toHaveLength(2);
    const none = vi.fn();
    expect(dropReports([], none)).toEqual([]);
    expect(none).not.toHaveBeenCalled();
    expect(clearReports()).toEqual([]);
  });
});
