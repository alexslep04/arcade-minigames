/** Lines for the wall job board's canvas face (no DOM, no three). */
import type { JobStatus } from '../sim/types';
import type { JobBoardView } from './jobBoardModel';

export type JobBoardFaceTag = 'OPEN' | 'CARRYING' | 'DONE' | 'FAILED';

export interface JobBoardFaceLine {
  text: string;
  tag: JobBoardFaceTag;
}

const STATUS_TAGS: Record<JobStatus, JobBoardFaceTag> = {
  open: 'OPEN',
  carrying: 'CARRYING',
  done: 'DONE',
  failed: 'FAILED',
};

/** One line per shift job, in board order: its description and a status tag. */
export function jobBoardFaceLines(view: JobBoardView): JobBoardFaceLine[] {
  return view.jobs.map(({ label, status }) => ({ text: label, tag: STATUS_TAGS[status] }));
}
