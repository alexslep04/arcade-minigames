/**
 * V4 F2–F3: what the arcade does when the power or the cameras go down, and when they come
 * back: the lights, the guards, the workers' repairs. It only watches the state, so it does not
 * matter who cut the wires or who mended them.
 */
import { CAMERAS_BACK_TOAST, POWER_BACK_TOAST, guardSightRange } from './outageRules';
import { OUTAGE_REPAIR_SECONDS } from './sim/config';
import { RESTORE_POWER_JOB_ID } from './sim/jobs';
import { isPowerOut } from './sim/power';
import type { Action, GameState } from './sim/types';
import { ELECTRICAL_CAMERA_PANEL, ELECTRICAL_MAIN_PANEL, ELECTRICAL_SEARCH_POINTS } from './world/basementLayout';
import type { XZ } from './world/crowd';
import { placeOf } from './world/floors';
import type { SecurityDesk, SecurityGuardManager } from './world/securityGuards';
import type { ElectricalPanelSpot } from './world/staffWingLayout';
import type { PriorityRepair } from './world/workerBrain';
import type { WorkerManager } from './world/workers';

export const POWER_REPAIR_ID = 'power';
export const CAMERA_REPAIR_ID = 'cameras';
/** Where a guard goes to look for whoever did it: in the middle of the electrical room. */
export const ELECTRICAL_SEARCH_SPOT: Readonly<XZ> = placeOf(ELECTRICAL_SEARCH_POINTS[0]);

const repairOf = (id: string, { x, z, floor, stand }: ElectricalPanelSpot, onDone: () => void): PriorityRepair =>
  ({ id, spot: { ...stand, floor }, at: { x, z, floor }, seconds: OUTAGE_REPAIR_SECONDS, onDone });
/** With `held`, whether somebody is held in the dark just then: the worker hurries while he is. */
export const powerRepair = (onDone: () => void, held?: () => boolean): PriorityRepair =>
  ({ ...repairOf(POWER_REPAIR_ID, ELECTRICAL_MAIN_PANEL, onDone), urgent: held });
export const cameraRepair = (onDone: () => void) => repairOf(CAMERA_REPAIR_ID, ELECTRICAL_CAMERA_PANEL, onDone);

export interface OutageResponseDeps {
  world: { setPowerOut(out: boolean): void; setCamerasDown(down: boolean): void };
  guards(): Pick<SecurityGuardManager, 'investigateAt' | 'sendMonitorTo' | 'setSecurityDesk' | 'setSightRange' | 'isHolding'> | null;
  workers(): Pick<WorkerManager, 'requestPriorityRepair' | 'cancelPriorityRepair'> | null;
  desk: SecurityDesk;
  dispatch(action: Action): void;
  sound: { playPowerDown(): void; playPowerBack(): void };
  toast(text: string): void;
  /** The power has just gone: whatever play runs on it ends. */
  powerOut(): void;
  /** It is back; `byJob` when the player's own job did it. */
  powerBack(byJob: boolean): void;
}

export class OutageResponse {
  private powerOut = false;
  private camerasDown = false;
  /** Counts the resets: a repair asked for before the last one mends nothing any more. */
  private run = 0;

  constructor(private readonly deps: OutageResponseDeps) {}

  /** Once a frame, after everything that may cut or restore something, and before the render. */
  step(state: GameState): void {
    if (state.phase !== 'shift') {
      if (this.powerOut || this.camerasDown) this.reset();
      return;
    }
    const powerOut = isPowerOut(state);
    if (powerOut !== this.powerOut) {
      this.powerOut = powerOut;
      if (powerOut) this.losePower();
      else this.regainPower(state);
    }
    const { camerasDown } = state.power;
    if (camerasDown !== this.camerasDown) {
      this.camerasDown = camerasDown;
      if (camerasDown) this.loseCameras();
      else this.regainCameras();
    }
  }

  /** The bell, a restart and a new shift: everything is on, and nothing of the last shift's is still to come. Silent. */
  reset(): void {
    this.run++;
    this.powerOut = this.camerasDown = false;
    const { world, desk } = this.deps;
    world.setPowerOut(false);
    world.setCamerasDown(false);
    const guards = this.deps.guards();
    guards?.setSightRange(guardSightRange(false));
    guards?.setSecurityDesk(desk);
    const workers = this.deps.workers();
    workers?.cancelPriorityRepair(POWER_REPAIR_ID);
    workers?.cancelPriorityRepair(CAMERA_REPAIR_ID);
  }

  private losePower(): void {
    const { world, sound } = this.deps;
    world.setPowerOut(true);
    const guards = this.deps.guards();
    guards?.setSightRange(guardSightRange(true));
    // One of the middle floor comes down; whoever has his beat in the basement stays on it.
    guards?.investigateAt(ELECTRICAL_SEARCH_SPOT, 1, null, ({ home }) => home === 0);
    this.deps.workers()?.requestPriorityRepair(
      powerRepair(this.ifStill({ type: 'POWER_RESTORED' }), () => this.deps.guards()?.isHolding() ?? false));
    sound.playPowerDown();
    this.deps.powerOut();
  }

  private regainPower(state: GameState): void {
    const byJob = state.jobs.list.some(({ id, status }) => id === RESTORE_POWER_JOB_ID && status === 'done');
    this.deps.world.setPowerOut(false);
    this.deps.guards()?.setSightRange(guardSightRange(false));
    this.deps.workers()?.cancelPriorityRepair(POWER_REPAIR_ID);
    this.deps.sound.playPowerBack();
    // The job has a toast of its own.
    if (!byJob) this.deps.toast(POWER_BACK_TOAST);
    this.deps.powerBack(byJob);
  }

  private loseCameras(): void {
    this.deps.world.setCamerasDown(true);
    const guards = this.deps.guards();
    // First, or closing the desk would send him back to patrol.
    guards?.sendMonitorTo(ELECTRICAL_SEARCH_SPOT);
    guards?.setSecurityDesk(null);
    this.deps.workers()?.requestPriorityRepair(cameraRepair(this.ifStill({ type: 'CAMERAS_RESTORED' })));
  }

  private regainCameras(): void {
    this.deps.world.setCamerasDown(false);
    this.deps.guards()?.setSecurityDesk(this.deps.desk);
    this.deps.workers()?.cancelPriorityRepair(CAMERA_REPAIR_ID);
    this.deps.toast(CAMERAS_BACK_TOAST);
  }

  /** Dispatches `action`, unless there has been a reset since. */
  private ifStill(action: Action): () => void {
    const { run } = this;
    return () => {
      if (this.run === run) this.deps.dispatch(action);
    };
  }
}
