import { describe, expect, it } from 'vitest';
import { jobBoardFaceLines } from '../../src/ui/jobBoardFaceModel';
import type { JobBoardView } from '../../src/ui/jobBoardModel';

describe('jobBoardFaceLines', () => {
  it('the four jobs have OPEN and DONE tags only', () => {
    const view: JobBoardView = {
      jobs: [
        { label: 'Repair Snake (cabinet 8) — $4.00', status: 'done' },
        { label: 'Collect 3 glasses in the Token Tap and hand them to the bartender (1/3) — $3.00', status: 'open' },
        { label: 'Unjam Prize Claw 2 — $3.00', status: 'open' },
        { label: 'Clean a spill near the bar — $3.00', status: 'done' },
      ],
      extra: null,
      bonusAwarded: false, bonusLabel: '+$5.00', newJobsComing: false,
    };
    const lines = jobBoardFaceLines(view);
    expect(lines).toEqual([
      { text: 'Repair Snake (cabinet 8) — $4.00', tag: 'DONE' },
      { text: 'Collect 3 glasses in the Token Tap and hand them to the bartender (1/3) — $3.00', tag: 'OPEN' },
      { text: 'Unjam Prize Claw 2 — $3.00', tag: 'OPEN' },
      { text: 'Clean a spill near the bar — $3.00', tag: 'DONE' },
    ]);
  });

  it('the extra job comes last, tagged EXTRA while open and DONE after', () => {
    const jobs: JobBoardView['jobs'] = [{ label: 'Unjam Prize Claw 2 — $3.00', status: 'open' }];
    const extra = (status: 'open' | 'done') =>
      jobBoardFaceLines({ jobs, extra: { label: 'Restore Power — $3.00', status }, bonusAwarded: false, bonusLabel: '+$5.00', newJobsComing: false });
    expect(extra('open')).toEqual([
      { text: 'Unjam Prize Claw 2 — $3.00', tag: 'OPEN' }, { text: 'Restore Power — $3.00', tag: 'EXTRA' },
    ]);
    expect(extra('done')[1].tag).toBe('DONE');
  });

  it('has no lines before the jobs are posted', () => {
    expect(jobBoardFaceLines({ jobs: [], extra: null, bonusAwarded: false, bonusLabel: '+$5.00', newJobsComing: false })).toEqual([]);
  });
});
