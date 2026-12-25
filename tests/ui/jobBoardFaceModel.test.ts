import { describe, expect, it } from 'vitest';
import { jobBoardFaceLines } from '../../src/ui/jobBoardFaceModel';
import type { JobBoardView } from '../../src/ui/jobBoardModel';

describe('jobBoardFaceLines', () => {
  it('the job board face has OPEN and DONE tags only', () => {
    const view: JobBoardView = {
      jobs: [
        { label: 'Repair Snake (cabinet 8) — $0.75', status: 'done' },
        { label: 'Collect 3 glasses in the Token Tap and hand them to the bartender (1/3) — $0.50', status: 'open' },
        { label: 'Unjam Prize Claw 2 — $0.50', status: 'open' },
        { label: 'Clean a spill near the bar — $0.50', status: 'done' },
      ],
      bonusAwarded: false,
    };
    const lines = jobBoardFaceLines(view);
    expect(lines).toEqual([
      { text: 'Repair Snake (cabinet 8) — $0.75', tag: 'DONE' },
      { text: 'Collect 3 glasses in the Token Tap and hand them to the bartender (1/3) — $0.50', tag: 'OPEN' },
      { text: 'Unjam Prize Claw 2 — $0.50', tag: 'OPEN' },
      { text: 'Clean a spill near the bar — $0.50', tag: 'DONE' },
    ]);
  });

  it('has no lines before the jobs are posted', () => {
    expect(jobBoardFaceLines({ jobs: [], bonusAwarded: false })).toEqual([]);
  });
});
