import type * as THREE from 'three';

/** Shared walk cycle for every humanoid built by `buildHumanoid()`. */
export const BASE_WALK_SPEED_MPS = 1.6;
/** 4.375 rad/m: matches the old `Math.sin(animPhase * 7)` at 1.6 m/s. */
export const WALK_PHASE_PER_METER = 7 / 1.6;
export const MAX_PHASE_RATE = 30;

const SPRINT_SPEED_MPS = 6.8;
const MIN_MOVING_SPEED_MPS = 0.05;
const WALK_AMPLITUDE = { leg: 0.45, arm: 0.35, bob: 0.05 };
const SPRINT_AMPLITUDE = { leg: 0.8, arm: 0.7, bob: 0.08 };

export function walkPhaseRate(speedMps: number): number {
  if (speedMps < MIN_MOVING_SPEED_MPS) return 0;
  return Math.min(MAX_PHASE_RATE, speedMps * WALK_PHASE_PER_METER);
}

export function strideAmplitude(speedMps: number): { leg: number; arm: number; bob: number } {
  const t = Math.min(1, Math.max(0,
    (speedMps - BASE_WALK_SPEED_MPS) / (SPRINT_SPEED_MPS - BASE_WALK_SPEED_MPS)));
  if (t === 0) return { ...WALK_AMPLITUDE };
  if (t === 1) return { ...SPRINT_AMPLITUDE };
  const lerp = (a: number, b: number) => a + (b - a) * t;
  return {
    leg: lerp(WALK_AMPLITUDE.leg, SPRINT_AMPLITUDE.leg),
    arm: lerp(WALK_AMPLITUDE.arm, SPRINT_AMPLITUDE.arm),
    bob: lerp(WALK_AMPLITUDE.bob, SPRINT_AMPLITUDE.bob),
  };
}

export interface CharacterRig {
  root: THREE.Object3D;
  leftLeg: THREE.Object3D | null;
  rightLeg: THREE.Object3D | null;
  leftArm: THREE.Object3D | null;
  rightArm: THREE.Object3D | null;
}

export function findRig(root: THREE.Object3D): CharacterRig {
  const limb = (name: string) => root.getObjectByName(name) ?? null;
  return {
    root,
    leftLeg: limb('left_leg'),
    rightLeg: limb('right_leg'),
    leftArm: limb('left_arm'),
    rightArm: limb('right_arm'),
  };
}

/** Poses the rig for `phase` at `speedMps`; places the root at (x, bob, z) over the ground at `y`. */
export function applyWalkPose(rig: CharacterRig, phase: number, speedMps: number,
  x: number, z: number, y = 0): void {
  let leg = 0;
  let arm = 0;
  let bob = 0;
  if (speedMps >= MIN_MOVING_SPEED_MPS) {
    const stride = Math.sin(phase);
    const amp = strideAmplitude(speedMps);
    leg = stride * amp.leg;
    arm = stride * amp.arm;
    bob = Math.abs(stride) * amp.bob;
  }
  rig.root.position.set(x, y + bob, z);
  // `0 - 0` keeps the neutral pose at +0 rather than -0.
  if (rig.leftLeg) rig.leftLeg.rotation.x = leg;
  if (rig.rightLeg) rig.rightLeg.rotation.x = 0 - leg;
  if (rig.leftArm) rig.leftArm.rotation.x = 0 - arm;
  if (rig.rightArm) rig.rightArm.rotation.x = arm;
}
