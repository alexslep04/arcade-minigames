/** Lines for the wall job board's canvas face (no DOM, no three). */
import type { JobStatus } from '../sim/types';
import type { JobBoardView } from './jobBoardModel';

export type JobBoardFaceTag = 'OPEN' | 'DONE' | 'EXTRA';

export interface JobBoardFaceLine {
  text: string;
  tag: JobBoardFaceTag;
}

const STATUS_TAGS: Record<JobStatus, JobBoardFaceTag> = {
  open: 'OPEN',
  done: 'DONE',
};

/** One line per job on the current board, in order, then the extra one: its description and a status tag. */
export function jobBoardFaceLines(view: JobBoardView): JobBoardFaceLine[] {
  const lines = view.jobs.map(({ label, status }): JobBoardFaceLine => ({ text: label, tag: STATUS_TAGS[status] }));
  const { extra } = view;
  if (extra) lines.push({ text: extra.label, tag: extra.status === 'open' ? 'EXTRA' : STATUS_TAGS[extra.status] });
  return lines;
}

/** Side margin of the board's rows, and the width of a row's status tag, in canvas px. */
export const JOB_BOARD_PAD = 48;
export const JOB_BOARD_TAG_WIDTH = 230;
const TEXT_TAG_GAP = 30;

export interface JobBoardRows {
  /** Top of the first row. */
  top: number;
  rowHeight: number;
  /** Room for a job's text, left of its tag. */
  textWidth: number;
}

/** Where the job rows go: under the header, and above the bonus line once it shows. */
export function jobBoardRows(
  size: { width: number; height: number },
  jobCount: number,
  bonusAwarded: boolean,
): JobBoardRows {
  const top = 140;
  const bottom = size.height - (bonusAwarded ? 70 : 30);
  return {
    top,
    rowHeight: (bottom - top) / Math.max(4, jobCount),
    textWidth: size.width - JOB_BOARD_PAD * 2 - JOB_BOARD_TAG_WIDTH - TEXT_TAG_GAP,
  };
}

/** Width in canvas px of `text` in the board's bold font at `px`. */
export type MeasureText = (text: string, px: number) => number;

interface JobTextStyle {
  px: number;
  lineHeight: number;
  maxLines: number;
}

export interface JobTextLayout {
  lines: string[];
  px: number;
  lineHeight: number;
}

const JOB_TEXT_STYLE: JobTextStyle = { px: 42, lineHeight: 50, maxLines: 2 };
/** For a job too long for the usual two lines, largest first. */
const LONG_JOB_TEXT_STYLES: readonly JobTextStyle[] = [
  { px: 36, lineHeight: 40, maxLines: 3 },
  { px: 33, lineHeight: 37, maxLines: 3 },
  // Three lines still fit a row with the extra job and the bonus line up (98 px).
  { px: 30, lineHeight: 32, maxLines: 3 },
];

/** Splits `text` at spaces into lines no wider than `maxWidth`; a wider word gets its own line. */
function wrapWords(text: string, maxWidth: number, width: (text: string) => number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(' ')) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && width(candidate) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * A job's text at the usual size if it fits in two lines, else at the largest
 * smaller size that shows it all in three. Only a job too long for the smallest
 * size is cut, ending in ….
 */
export function layoutJobText(
  text: string,
  maxWidth: number,
  rowHeight: number,
  measure: MeasureText,
): JobTextLayout {
  for (const { px, lineHeight, maxLines } of [JOB_TEXT_STYLE, ...LONG_JOB_TEXT_STYLES]) {
    const lines = wrapWords(text, maxWidth, (part) => measure(part, px));
    if (lines.length <= maxLines
      && lines.length * lineHeight <= rowHeight
      && lines.every((line) => measure(line, px) <= maxWidth)) {
      return { lines, px, lineHeight };
    }
  }

  const { px, lineHeight, maxLines } = LONG_JOB_TEXT_STYLES[LONG_JOB_TEXT_STYLES.length - 1];
  const wrapped = wrapWords(text, maxWidth, (part) => measure(part, px));
  const kept = Math.max(1, Math.min(maxLines, Math.floor(rowHeight / lineHeight)));
  const lines = wrapped.slice(0, kept - 1);
  let last = wrapped.slice(kept - 1).join(' ');
  while (last.length > 1 && measure(`${last}…`, px) > maxWidth) last = last.slice(0, -1);
  return { lines: [...lines, `${last.trimEnd()}…`], px, lineHeight };
}
