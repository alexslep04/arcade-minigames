import * as THREE from 'three';

const DEFAULT_TRANSITION_DURATION_SEC = 0.35;
const FALLBACK_UP = new THREE.Vector3(0, 1, 0);

export interface SeatAnchor {
  id: string;
  seatIndex: number;
  cameraPos: THREE.Vector3;
  lookAt: THREE.Vector3;
  standUpPos: THREE.Vector3;
  standUpYaw: number;
  cardOrigin: THREE.Vector3;
  cardForward: THREE.Vector3;
  cardRight: THREE.Vector3;
}

function cloneSeatAnchor(anchor: SeatAnchor): SeatAnchor {
  return {
    id: anchor.id,
    seatIndex: anchor.seatIndex,
    cameraPos: anchor.cameraPos.clone(),
    lookAt: anchor.lookAt.clone(),
    standUpPos: anchor.standUpPos.clone(),
    standUpYaw: anchor.standUpYaw,
    cardOrigin: anchor.cardOrigin.clone(),
    cardForward: anchor.cardForward.clone(),
    cardRight: anchor.cardRight.clone(),
  };
}

/**
 * Reusable camera and seating controller shared by physical 3D casino tables
 * (Blackjack, Roulette, and future V2B multi-seat tables).
 */
export class SeatedTableController {
  private readonly transitionDuration: number;

  private activeSeat: SeatAnchor | null = null;
  private readonly startPos = new THREE.Vector3();
  private readonly startQuat = new THREE.Quaternion();
  private readonly targetPos = new THREE.Vector3();
  private readonly targetQuat = new THREE.Quaternion();
  private readonly lookMatrix = new THREE.Matrix4();

  private elapsed = 0;
  private transitioning = false;

  constructor(transitionDuration = DEFAULT_TRANSITION_DURATION_SEC) {
    this.transitionDuration = Math.max(0, transitionDuration);
  }

  /**
   * Begins smoothly easing the player camera from its current standing pose
   * into the target seat anchor looking down at the table felt.
   */
  sitAt(anchor: SeatAnchor, camera: THREE.PerspectiveCamera): void {
    const cloned = cloneSeatAnchor(anchor);
    this.activeSeat = cloned;

    this.startPos.copy(camera.position);
    this.startQuat.copy(camera.quaternion);
    this.targetPos.copy(cloned.cameraPos);

    const up = camera.up.lengthSq() > 0 ? camera.up : FALLBACK_UP;
    this.lookMatrix.lookAt(cloned.cameraPos, cloned.lookAt, up);
    this.targetQuat.setFromRotationMatrix(this.lookMatrix);

    this.elapsed = 0;
    this.transitioning = true;
  }

  /**
   * Clears the active seat and returns the safe world-space standing pose
   * located strictly outside the table's Rapier collider.
   */
  standUp(): { position: THREE.Vector3; yaw: number } | null {
    if (!this.activeSeat) {
      return null;
    }

    const result = {
      position: this.activeSeat.standUpPos.clone(),
      yaw: this.activeSeat.standUpYaw,
    };

    this.activeSeat = null;
    this.elapsed = 0;
    this.transitioning = false;

    return result;
  }

  isSeated(): boolean {
    return this.activeSeat !== null;
  }

  getActiveSeat(): SeatAnchor | null {
    return this.activeSeat ? cloneSeatAnchor(this.activeSeat) : null;
  }

  /**
   * Advances the cubic ease-out camera transition while seated.
   */
  updateCamera(dt: number, camera: THREE.PerspectiveCamera): void {
    if (!this.activeSeat) {
      return;
    }

    if (!this.transitioning) {
      camera.position.copy(this.targetPos);
      camera.quaternion.copy(this.targetQuat);
      return;
    }

    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.elapsed += safeDt;

    const rawT =
      this.transitionDuration > 0
        ? Math.min(1, this.elapsed / this.transitionDuration)
        : 1;
    const eased = 1 - Math.pow(1 - rawT, 3);

    camera.position.lerpVectors(this.startPos, this.targetPos, eased);
    camera.quaternion.slerpQuaternions(this.startQuat, this.targetQuat, eased);

    if (rawT >= 1) {
      camera.position.copy(this.targetPos);
      camera.quaternion.copy(this.targetQuat);
      this.transitioning = false;
    }
  }
}
