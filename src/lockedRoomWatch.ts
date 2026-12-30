import { canEnterLockedRoom, hasJobPass, type LockedRoomId } from './sim/staffWing';
import type { GameState, PlayerId } from './sim/types';
import { JobPassGrace } from './outageRules';
import { DOOR_ALARM_TOAST, INTRUDER_ALERT_TOAST, VAULT_ALARM_TOAST, lockedDoorAlarm, lockedRoomTrespass } from './stealthFlow';
import type { XZ } from './world/crowd';
import { HallCameraWatch, hallCameraTrespass, lockedRoomAt } from './world/lockedRooms';

/**
 * 'door': he may not go in there; 'vault' the same, for want of its code. 'intruder': he was seen
 * going in, or inside, without a job pass.
 */
export type LockedRoomAlarm = 'door' | 'vault' | 'intruder';

export const LOCKED_ROOM_ALARM_TOASTS: Readonly<Record<LockedRoomAlarm, string>> = {
  door: DOOR_ALARM_TOAST,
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
   * Once a frame, whatever is going on. V4 E4: stepping into a locked room he may not enter
   * (ruling R21), or being seen in one without a job pass, sounds the alarm; so does the hallway
   * camera seeing him go in (V5C). A pass that ends in there lasts until he is out.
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
    // Back into the hallway from the vault he is on his way out.
    const leaving = wasRoom === 'vault' && room === 'vault_lobby';
    const canEnter = hasPass || leaving || canEnterLockedRoom(f.state, f.playerId, room);
    if (lockedDoorAlarm({ wasRoom, room, canEnter, escorted })) return room === 'vault' ? 'vault' : 'door';
    return hallCameraTrespass({ wasRoom, room, seenAtDoor, hasPass, escorted, alarmActive }) ||
      lockedRoomTrespass({ room, hasPass, alarmActive, escorted, securitySees }) ? 'intruder' : null;
  }

  /** A new shift: no pass is left over from the last. */
  reset(): void {
    this.passGrace.reset();
  }
}
