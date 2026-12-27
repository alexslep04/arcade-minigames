import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JOB_REWARD_CENTS, JOBS_PER_SHIFT, GLASSES_PER_JOB, MACHINES } from '../../src/sim/config';
import { createInitialState } from '../../src/sim/engine';
import { EXTRA_JOB_TYPES, JOB_TYPES, jobTargetCount } from '../../src/sim/jobs';
import type { JobStatus, MachineId, ShiftJob } from '../../src/sim/types';
import { jobBoardFaceLines, jobBoardRows, layoutJobText } from '../../src/ui/jobBoardFaceModel';
import { buildJobBoardView, type JobBoardView } from '../../src/ui/jobBoardModel';
import { JobBoardFace } from '../../src/world/jobBoardFace';

/** Arial Bold advance widths in 1/1000 em, for the characters job lines use. */
const ADVANCES: [number, string][] = [
  [278, ' ,./Iijl'],
  [333, '():;-ft'],
  [389, 'r'],
  [500, 'z'],
  [556, '0123456789$Jaceksvxy'],
  [611, 'FLTZbdghnopqu'],
  [667, 'EPSVXY'],
  [722, 'ABCDHKNRU&'],
  [778, 'GOQw'],
  [833, 'M'],
  [889, 'm'],
  [944, 'W'],
  [1000, '—…'],
];
const ADVANCE = new Map(ADVANCES.flatMap(([em, chars]) => [...chars].map((c) => [c, em] as const)));

/** A little wider than the real font; a character not in the table counts as a full em. */
const measure = (text: string, px: number): number =>
  [...text].reduce((sum, c) => sum + (ADVANCE.get(c) ?? 1000), 0) * (px / 1000) * 1.03;

interface PostedJob { text: string; pay: string }

/** Every line the wall board can show: all job types, targets and progress, any machine in any slot. */
function everyPostedJob(): PostedJob[] {
  const state = createInitialState(() => 0.5);
  const slots = state.machineSlotAssignment.length;
  const posted = new Map<string, PostedJob>();
  for (const machine of Object.keys(MACHINES) as MachineId[]) {
    state.machineSlotAssignment.fill(machine);
    for (const type of [...JOB_TYPES, ...EXTRA_JOB_TYPES]) {
      for (let target = 0; target < jobTargetCount(type, slots); target++) {
        for (let progress = 0; progress <= GLASSES_PER_JOB; progress++) {
          const job: ShiftJob = { id: 'job_0', type, target, progress, status: 'open' };
          state.jobs.list = [job];
          const [{ text }] = jobBoardFaceLines(buildJobBoardView(state));
          posted.set(text, { text, pay: `$${(JOB_REWARD_CENTS[type] / 100).toFixed(2)}` });
        }
      }
    }
  }
  return [...posted.values()];
}

const POSTED = everyPostedJob();
const SIZE = { width: 1200, height: 700 };
/** The four jobs and the extra one. */
const ROWS_WITH_EXTRA = JOBS_PER_SHIFT + 1;

describe('layoutJobText', () => {
  it.each([
    [JOBS_PER_SHIFT, false], [JOBS_PER_SHIFT, true], [ROWS_WITH_EXTRA, false], [ROWS_WITH_EXTRA, true],
  ])('fits every job line in one of %i rows, in full with its pay (bonus line: %s)', (rows, bonus) => {
    const { rowHeight, textWidth } = jobBoardRows(SIZE, rows, bonus);
    for (const { text, pay } of POSTED) {
      const { lines, px, lineHeight } = layoutJobText(text, textWidth, rowHeight, measure);
      expect(lines.join(' ')).toBe(text);
      expect(lines.join(' ')).toContain(pay);
      expect(px).toBeGreaterThanOrEqual(30);
      expect(lineHeight).toBeGreaterThanOrEqual(px);
      expect(lines.length * lineHeight, text).toBeLessThanOrEqual(rowHeight);
      for (const line of lines) expect(measure(line, px), line).toBeLessThanOrEqual(textWidth);
    }
  });

  it('keeps a line that fits in two at 42 px, and shrinks only one that does not', () => {
    const unit = (text: string, px: number) => text.length * px;
    const at42 = 42 * 10;
    expect(layoutJobText('aaaa bbbb', at42, 122.5, unit)).toEqual({ lines: ['aaaa bbbb'], px: 42, lineHeight: 50 });
    expect(layoutJobText('aaaa bbbb cccc dddd', at42, 122.5, unit))
      .toEqual({ lines: ['aaaa bbbb', 'cccc dddd'], px: 42, lineHeight: 50 });
    const long = layoutJobText('aaaa bbbb cccc dddd eeee', at42, 122.5, unit);
    expect(long.lines).toEqual(['aaaa bbbb', 'cccc dddd', 'eeee']);
    expect(long.px).toBeLessThan(42);
  });

  it('cuts with … only when the smallest font is still too big', () => {
    const { rowHeight, textWidth } = jobBoardRows(SIZE, ROWS_WITH_EXTRA, true);
    const { lines, px, lineHeight } = layoutJobText('Repair the thing '.repeat(20), textWidth, rowHeight, measure);
    expect(px).toBe(30);
    expect(lines).toHaveLength(3);
    expect(lines[2].endsWith('…')).toBe(true);
    expect(measure(lines[2], px)).toBeLessThanOrEqual(textWidth);
    expect(lines.length * lineHeight).toBeLessThanOrEqual(rowHeight);
  });
});

interface DrawnText { text: string; left: number; right: number; top: number; bottom: number; px: number }

const originalDocument = globalThis.document;

describe('the wall board as drawn', () => {
  let texts: DrawnText[] = [];
  let rects: { x: number; y: number; w: number; h: number; color: string }[] = [];

  beforeEach(() => {
    const ctx = {
      font: '',
      fillStyle: '',
      textAlign: 'left',
      strokeRect: vi.fn(),
      fillRect: (x: number, y: number, w: number, h: number) => { rects.push({ x, y, w, h, color: ctx.fillStyle }); },
      measureText: (text: string) => ({ width: measure(text, fontPx()) }),
      fillText: (text: string, x: number, y: number) => {
        const px = fontPx();
        const width = measure(text, px);
        const left = ctx.textAlign === 'center' ? x - width / 2 : x;
        texts.push({ text, left, right: left + width, top: y - px / 2, bottom: y + px / 2, px });
      },
    };
    const fontPx = () => Number(/(\d+)px/.exec(ctx.font)![1]);
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
    };
  });

  afterEach(() => {
    if (originalDocument === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = originalDocument;
  });

  const draw = (view: JobBoardView) => {
    const face = new JobBoardFace();
    texts = [];
    rects = [];
    face.update(view);
    face.dispose();
  };

  it.each<[JobStatus, boolean, JobStatus | null]>([
    ['open', false, null], ['done', true, null],
    ['open', false, 'open'], ['open', false, 'done'], ['done', true, 'open'], ['done', true, 'done'],
  ])(
    'shows a full shift of any job (%s, bonus line: %s, extra job: %s) without touching anything else',
    (status, bonusAwarded, extraStatus) => {
      const rows = extraStatus ? ROWS_WITH_EXTRA : JOBS_PER_SHIFT;
      for (const { text } of POSTED) {
        draw({
          jobs: Array.from({ length: JOBS_PER_SHIFT }, () => ({ label: text, status })),
          extra: extraStatus && { label: text, status: extraStatus },
          bonusAwarded,
          bonusLabel: '',
          newJobsComing: bonusAwarded,
        });
        const [, rule, ...tags] = rects;
        const header = texts.filter((t) => t.text === 'JOB BOARD');
        const bonus = texts.filter((t) => t.text.startsWith('ALL JOBS DONE'));
        const jobText = texts.filter((t) => t.left === 48);
        expect(header).toHaveLength(1);
        expect(bonus).toHaveLength(bonusAwarded ? 1 : 0);
        expect(tags).toHaveLength(rows);
        if (extraStatus) expect(tags[4].color).toBe(extraStatus === 'open' ? '#ff5c5c' : '#00ff88');

        expect(jobText.map((t) => t.text).join(' ')).toBe(Array(rows).fill(text).join(' '));
        const floor = bonusAwarded ? bonus[0].top : SIZE.height - 14;
        let previousBottom = rule.y + rule.h;
        for (const line of jobText) {
          expect(line.top, line.text).toBeGreaterThanOrEqual(previousBottom);
          expect(line.right, line.text).toBeLessThan(tags[0].x);
          previousBottom = line.bottom;
        }
        expect(previousBottom, text).toBeLessThanOrEqual(floor);
      }
    },
  );

  it('shrinks only the job that needs it', () => {
    const long = POSTED.reduce((a, b) => (b.text.length > a.text.length ? b : a)).text;
    const short = 'Unjam Prize Claw 2 — $3.00';
    draw({ jobs: [{ label: short, status: 'open' }, { label: long, status: 'open' }], extra: null, bonusAwarded: false, bonusLabel: '', newJobsComing: false });
    const jobText = texts.filter((t) => t.left === 48);
    expect(jobText[0]).toMatchObject({ text: short, px: 42 });
    expect(jobText.slice(1)).toHaveLength(3);
    for (const line of jobText.slice(1)) expect(line.px).toBeLessThan(42);
  });
});
