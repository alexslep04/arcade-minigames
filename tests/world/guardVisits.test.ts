import { describe, expect, it } from 'vitest';
import {
  GuardVisitSchedule,
  SECURITY_VISIT_GAP_SECONDS,
  SECURITY_VISIT_SECONDS,
} from '../../src/world/guardVisits';

/** Park-Miller: a seeded rng, never Math.random. */
const seeded = (seed: number) => {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};

/**
 * Runs one shift of the schedule at `dt`, with the sent guard seated
 * `walkSeconds` after each send. Returns the seated share and each visit's length.
 */
function runShift(schedule: GuardVisitSchedule, shiftSeconds: number, dt: number, walkSeconds: number) {
  let seated = false;
  let walking: number | null = null;
  let seatedTime = 0;
  let visitStart = 0;
  const visits: number[] = [];
  const events: { t: number; event: 'send' | 'release' }[] = [];
  for (let t = 0; t < shiftSeconds - 1e-9; t += dt) {
    if (walking !== null) {
      walking -= dt;
      if (walking <= 1e-9) {
        walking = null;
        seated = true;
        visitStart = t;
      }
    }
    const event = schedule.step(dt, seated);
    if (event) events.push({ t, event });
    if (event === 'send') walking = walkSeconds;
    if (event === 'release') {
      seated = false;
      visits.push(t - visitStart);
    }
    if (seated) seatedTime += dt;
  }
  return { share: seatedTime / shiftSeconds, visits, events };
}

describe('GuardVisitSchedule', () => {
  it('pins the visit and gap lengths', () => {
    expect(SECURITY_VISIT_SECONDS).toEqual([30, 60]);
    expect(SECURITY_VISIT_GAP_SECONDS).toEqual([20, 45]);
  });

  it('the schedule keeps a guard seated about half of a 720 s shift', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { share, visits, events } = runShift(new GuardVisitSchedule(seeded(seed)), 720, 1 / 10, 10);
      expect(share, `seed ${seed}`).toBeGreaterThanOrEqual(0.4);
      expect(share, `seed ${seed}`).toBeLessThanOrEqual(0.6);
      expect(visits.length, `seed ${seed}`).toBeGreaterThanOrEqual(5);
      for (const visit of visits) {
        expect(visit, `seed ${seed}`).toBeGreaterThanOrEqual(30 - 0.2);
        expect(visit, `seed ${seed}`).toBeLessThanOrEqual(60 + 0.2);
      }
      // Sends and releases alternate: one guard at a time.
      events.forEach((e, i) => expect(e.event).toBe(i % 2 === 0 ? 'send' : 'release'));
    }
  });

  it('starts with a gap of 20–45 s and draws nothing until it is stepped', () => {
    let draws = 0;
    const rng = () => { draws++; return 0; };
    const schedule = new GuardVisitSchedule(rng);
    schedule.reset();
    expect(draws).toBe(0);
    let t = 0;
    while (schedule.step(0.5, false) !== 'send') t += 0.5;
    expect(t).toBeCloseTo(19.5); // the send fires on the step that ends the 20 s gap
    expect(draws).toBe(1);
    const late = new GuardVisitSchedule(() => 0.999999);
    let u = 0;
    while (late.step(0.5, false) !== 'send') u += 0.5;
    expect(u).toBeCloseTo(44.5);
  });

  it('waits for the guard to sit before the visit clock runs', () => {
    const schedule = new GuardVisitSchedule(() => 0);
    while (schedule.step(1, false) !== 'send');
    for (let i = 0; i < 100; i++) expect(schedule.step(1, false)).toBeNull();
    let seated = 0;
    let event: string | null = null;
    while (event !== 'release') {
      event = schedule.step(1, true);
      seated++;
    }
    expect(seated).toBe(31); // the sitting step, then 30 s
  });

  it('abort and reset start a fresh gap', () => {
    const schedule = new GuardVisitSchedule(() => 0);
    while (schedule.step(1, false) !== 'send');
    schedule.step(1, true);
    schedule.abort();
    let t = 0;
    let event: string | null = null;
    while (event !== 'send') {
      event = schedule.step(1, true);
      t++;
    }
    expect(t).toBe(20);
    schedule.reset();
    expect(schedule.step(19, false)).toBeNull();
    expect(schedule.step(1, false)).toBe('send');
  });
});
