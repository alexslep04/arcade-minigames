import { describe, expect, it } from 'vitest';
import { jobBoardFaceLines } from '../../src/ui/jobBoardFaceModel';
import type { JobBoardView } from '../../src/ui/jobBoardModel';

describe('jobBoardFaceLines', () => {
  it('maps every status to its tag and keeps the job order', () => {
    const view: JobBoardView = {
      jobs: [
        { label: 'Repair Snake (cabinet 8) — 60 Tickets', status: 'done' },
        { label: 'Collect the coin box from Pong Blitz (cabinet 13) — 40 Tickets', status: 'carrying' },
        { label: 'Unjam Prize Claw 2 — 40 Tickets', status: 'open' },
        { label: 'Clean a spill near the bar — 30 Tickets', status: 'failed' },
      ],
      bonusAwarded: false,
    };
    expect(jobBoardFaceLines(view)).toEqual([
      { text: 'Repair Snake (cabinet 8) — 60 Tickets', tag: 'DONE' },
      { text: 'Collect the coin box from Pong Blitz (cabinet 13) — 40 Tickets', tag: 'CARRYING' },
      { text: 'Unjam Prize Claw 2 — 40 Tickets', tag: 'OPEN' },
      { text: 'Clean a spill near the bar — 30 Tickets', tag: 'FAILED' },
    ]);
  });

  it('has no lines before the jobs are posted', () => {
    expect(jobBoardFaceLines({ jobs: [], bonusAwarded: false })).toEqual([]);
  });
});
