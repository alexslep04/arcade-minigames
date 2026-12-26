/**
 * V4 F1–F3: the arcade's power and its cameras, the two cuts that end them, and
 * the machines that refuse a play in the dark. Pure; draws no rng.
 */
import { RESTORE_POWER_JOB_ID, restorePowerJob } from './jobs';
import { markWanted } from './wardrobe';
import type { Action, GameState, PowerState, ShiftJob } from './types';

/** A shift's start: lit, cameras up, both cuts unused; rolls nothing. */
export function createPowerState(): PowerState {
  return { outage: false, powerCut: false, camerasDown: false, camerasCut: false };
}

export function isPowerOut(state: GameState): boolean {
  return state.phase === 'shift' && state.power.outage;
}

/** A cabinet nobody can play: broken, or without power. Its panel still opens. */
export function isCabinetOutOfOrder(state: GameState, slot: number): boolean {
  return isPowerOut(state) || (state.cabinets.broken[slot] ?? false);
}

/** What needs mains power. The live-dealer tables, the bar and plinko do not. */
export const DARK_ACTIONS: ReadonlySet<Action['type']> = new Set<Action['type']>([
  'PAY_MACHINE_ENTRY',
  'CLAW_PAY_TICKETS',
  'SLOTS_SPIN',
  'MONEY_WHEEL_SPIN',
  'SCRATCH_BUY',
  'VEND_BUY',
  'NPC_MACHINE_SESSION',
]);

export function refusedInTheDark(state: GameState, action: Action): boolean {
  return isPowerOut(state) && DARK_ACTIONS.has(action.type);
}

type PowerAction = Extract<Action, {
  type: 'POWER_CUT' | 'CAMERA_CUT' | 'POWER_RESTORED' | 'CAMERAS_RESTORED';
}>;

/** Returns `state` itself when the action is not possible. */
export function applyPower(state: GameState, action: PowerAction): GameState {
  const { power } = state;
  if (state.phase !== 'shift') return state;
  switch (action.type) {
    case 'POWER_RESTORED':
      return power.outage ? withoutRestoreJob({ ...state, power: { ...power, outage: false } }) : state;
    case 'CAMERAS_RESTORED':
      return power.camerasDown ? { ...state, power: { ...power, camerasDown: false } } : state;
    case 'POWER_CUT': {
      if (power.powerCut) return state;
      const cut = cutWires(state, action, { ...power, outage: true, powerCut: true });
      return cut === state ? state : withJobList(cut, [...cut.jobs.list, restorePowerJob()]);
    }
    case 'CAMERA_CUT':
      if (power.camerasCut) return state;
      return cutWires(state, action, { ...power, camerasDown: true, camerasCut: true });
  }
}

function withJobList(state: GameState, list: ShiftJob[]): GameState {
  return { ...state, jobs: { ...state.jobs, list } };
}

/** Somebody else got there first: the open job goes, unpaid. */
function withoutRestoreJob(state: GameState): GameState {
  return withJobList(state, state.jobs.list.filter((j) => j.id !== RESTORE_POWER_JOB_ID || j.status !== 'open'));
}

/** What both cuts need and cost: the clippers in hand, and the outfit if somebody saw it. */
function cutWires(
  state: GameState,
  { playerId, witnessed }: Extract<Action, { type: 'POWER_CUT' | 'CAMERA_CUT' }>,
  power: PowerState,
): GameState {
  const player = state.players[playerId];
  if (!player || player.crime.shakedownActive || player.staff.heldTool !== 'wireClippers') return state;
  if (!witnessed) return { ...state, power };
  const seen = { ...player, wardrobe: markWanted(player.wardrobe) };
  return { ...state, power, players: { ...state.players, [playerId]: seen } };
}
