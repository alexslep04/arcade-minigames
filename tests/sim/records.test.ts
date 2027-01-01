import { describe, expect, it } from 'vitest';
import { ALL_MACHINE_IDS, MACHINE_SCORE_PROFILES } from '../../src/sim/config';
import { createShuffledMachineSlotAssignment } from '../../src/sim/engine';
import {
  applyRecordScore,
  challengeTargetFor,
  createCabinetRecords,
  describeDailyChallenge,
  pickDailyChallenge,
  rollNpcSessionScore,
} from '../../src/sim/records';
import type { MachineId } from '../../src/sim/types';

const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

describe('cabinet records', () => {
  it('starts every slot at its house record', () => {
    const assignment = createShuffledMachineSlotAssignment(seeded(3));
    const records = createCabinetRecords(assignment);
    expect(records).toEqual(assignment.map((id) => MACHINE_SCORE_PROFILES[id].houseRecord));
    expect(records).toHaveLength(50);
    expect(records[assignment.indexOf('snake')]).toBe(60);
    expect(records[assignment.indexOf('skee_roll')]).toBe(400);
    expect(records[assignment.indexOf('neon_drift')]).toBe(330);
  });

  it('a score on one of three copies of a game leaves the records of the other two', () => {
    const assignment = createShuffledMachineSlotAssignment(seeded(3));
    const trebled = assignment.find((id) => assignment.filter((other) => other === id).length === 3)!;
    const copies = assignment.flatMap((id, slot) => (id === trebled ? [slot] : []));
    const { houseRecord } = MACHINE_SCORE_PROFILES[trebled];
    const records = applyRecordScore(createCabinetRecords(assignment), copies[1], houseRecord + 5);
    expect(copies.map((slot) => records[slot])).toEqual([houseRecord, houseRecord + 5, houseRecord]);
  });

  it('rolls NPC session scores between 24 and 95', () => {
    expect(rollNpcSessionScore('snake', () => 0)).toBe(24);
    expect(rollNpcSessionScore('snake', () => 0.999999)).toBe(95);
  });

  it('rarely beats the house record and never exceeds the skilled run', () => {
    const rng = seeded(11);
    let beats = 0;
    for (let i = 0; i < 2000; i++) {
      const score = rollNpcSessionScore('snake', rng);
      expect(score).toBeLessThanOrEqual(MACHINE_SCORE_PROFILES.snake.skilledRun);
      if (score > 60) beats++;
    }
    expect(beats / 2000).toBeGreaterThan(0.2);
    expect(beats / 2000).toBeLessThan(0.4);
  });

  it('caps NPC session scores at the skilled run', () => {
    const original = MACHINE_SCORE_PROFILES.snake;
    MACHINE_SCORE_PROFILES.snake = { houseRecord: 110, skilledRun: 120 };
    try {
      expect(rollNpcSessionScore('snake', () => 0.999999)).toBe(120);
    } finally {
      MACHINE_SCORE_PROFILES.snake = original;
    }
  });

  it("NPC scores and challenge targets stay under each game's best run", () => {
    for (const [id, npcBest, target, bestRun] of [
      ['skee_roll', 639, 600, 900],
      ['hoop_shot', 959, 900, Infinity], // no fixed maximum
      ['brick_breaker', 287, 270, Infinity],
      ['neon_drift', 527, 495, 708],
      ['wire_runner', 319, 300, Infinity],
    ] as const) {
      expect(rollNpcSessionScore(id, () => 0.999999), id).toBe(npcBest);
      expect(challengeTargetFor(id), id).toBe(target);
      expect(npcBest, id).toBeLessThan(bestRun);
      expect(target, id).toBeLessThanOrEqual(bestRun);
      expect(MACHINE_SCORE_PROFILES[id].skilledRun, id).toBeLessThan(bestRun);
    }
  });

  it('only copies the records for a strict beat on a valid slot', () => {
    const records = [60, 70];
    for (const [slot, score] of [[0, 60], [0, 60.9], [0, 10], [0, NaN], [-1, 99], [2, 99], [0.5, 99]]) {
      expect(applyRecordScore(records, slot, score)).toBe(records);
    }
    const beaten = applyRecordScore(records, 1, 74.6);
    expect(beaten).not.toBe(records);
    expect(beaten).toEqual([60, 74]);
    expect(records).toEqual([60, 70]);
  });
});

describe('daily challenge', () => {
  it('targets 1.5x the house record', () => {
    expect(challengeTargetFor('snake')).toBe(90);
  });

  it('never repeats the previous game and covers every other one', () => {
    const rng = seeded(5);
    const seen = new Set<MachineId>();
    for (let i = 0; i < 500; i++) {
      const challenge = pickDailyChallenge('snake', rng);
      expect(challenge).toMatchObject({
        targetScore: challengeTargetFor(challenge.machineId),
        awarded: false,
      });
      seen.add(challenge.machineId);
    }
    expect(seen.has('snake')).toBe(false);
    expect(seen.size).toBe(23);
  });

  it('clamps an out-of-range roll', () => {
    expect(pickDailyChallenge(null, () => 1).machineId).toBe(ALL_MACHINE_IDS[23]);
    expect(ALL_MACHINE_IDS[23]).toBe('wire_runner');
  });

  it('describes the challenge', () => {
    expect(describeDailyChallenge({ machineId: 'snake', targetScore: 90, awarded: false }))
      .toBe('Daily Challenge: score 90+ on Snake for +200 tickets.');
  });
});
