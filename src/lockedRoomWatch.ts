import { canEnterLockedRoom, hasJobPass, type LockedRoomId } from './sim/staffWing';
import type { GameState, PlayerId } from './sim/types';
import { JobPassGrace } from './outageRules';
import { INTRUDER_ALERT_TOAST, VAULT_ALARM_TOAST, lockedRoomTrespass, vaultAlarm } from './stealthFlow';
import type { XZ } from './world/crowd';
import { HallCameraWatch, hallCameraTrespass, lockedRoomAt } from './world/lockedRooms';

/**
 * 'vault': he went in there without its code. 'intruder': he was seen going into a locked room, or
 * inside one, without a job pass.
 */
export type LockedRoomAlarm = 'vault' | 'intruder';

export const LOCKED_ROOM_ALARM_TOASTS: Readonly<Record<LockedRoomAlarm, string>> = {
  vault: VAULT_ALARM_TOAST,
  intruder: INTRUDER_ALERT_TOAST,
};

/** What one frame's decision goes by. The two sight checks run only when their answer matters. */
export interface LockedRoomFrame {
  state: GameState;
  playerId: PlayerId;
  player: XZ;
  /** Guards run this frame (a shift, in a live mode). */
  live: boolean;
  /** Just out of a shakedown without a game: whoever steps in now is dealt with once that is over. */
  catchesHeld: boolean;
  escorted: boolean;
  alarmActive: boolean;
  /** Somebody is at the monitors and the cameras aren't cut. */
  camerasLive: boolean;
  hallCameraSees: () => boolean;
  securitySees: () => boolean;
}

/** Follows the player in and out of the locked rooms, and says when an alarm sounds. */
export class LockedRoomWatch {
  /** The locked room he stood in last frame, held catches aside. */
  private wasRoom: LockedRoomId | null = null;
  private readonly passGrace = new JobPassGrace();
  private readonly hallWatch = new HallCameraWatch();

  /**
   * Once a frame, whatever is going on. V4 E4: being seen in a locked room without a job
   * pass sounds the alarm, and so does the hallway camera seeing him go in (V5C). The keycard doors
   * have no alarm of their own: behind somebody who opens one he slips in. The vault's has. A pass that ends in there lasts until he is out.
   */
  step(f: LockedRoomFrame): LockedRoomAlarm | null {
    const room = lockedRoomAt(f.player);
    // Both every frame, so that they know of any way out or in.
    const hasPass = this.passGrace.step(room, room !== null && hasJobPass(f.state, f.playerId, room));
    this.hallWatch.step(f.player, f.camerasLive, f.hallCameraSees);
    if (f.catchesHeld) return null;
    const { wasRoom } = this;
    this.wasRoom = room;
    const seenAtDoor = room !== null && this.hallWatch.takeSeen();
    if (!f.live || !room) return null;
    const { escorted, alarmActive, securitySees } = f;
    if (vaultAlarm({ wasRoom, room, canEnter: canEnterLockedRoom(f.state, f.playerId, room), escorted })) return 'vault';
    return hallCameraTrespass({ wasRoom, room, seenAtDoor, hasPass, escorted, alarmActive }) ||
      lockedRoomTrespass({ room, hasPass, alarmActive, escorted, securitySees }) ? 'intruder' : null;
  }

  /** A new shift: no pass is left over from the last. */
  reset(): void {
    this.passGrace.reset();
  }
}
