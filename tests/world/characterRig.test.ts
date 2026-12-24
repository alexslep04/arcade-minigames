import { describe, expect, it } from 'vitest';
import { buildHumanoid } from '../../src/world/assets';
import {
  applyWalkPose,
  BASE_WALK_SPEED_MPS,
  findRig,
  MAX_PHASE_RATE,
  strideAmplitude,
  WALK_PHASE_PER_METER,
  walkPhaseRate,
} from '../../src/world/characterRig';

describe('characterRig', () => {
  it('scales the walk phase rate with speed and caps it', () => {
    expect(BASE_WALK_SPEED_MPS).toBe(1.6);
    expect(WALK_PHASE_PER_METER).toBeCloseTo(4.375);
    expect(walkPhaseRate(1.6)).toBeCloseTo(7);
    expect(walkPhaseRate(6.8)).toBeCloseTo(29.75);
    expect(walkPhaseRate(0)).toBe(0);
    expect(walkPhaseRate(0.04)).toBe(0);
    expect(walkPhaseRate(100)).toBe(MAX_PHASE_RATE);
    expect(MAX_PHASE_RATE).toBe(30);
  });

  it('interpolates stride amplitude between walk and sprint', () => {
    expect(strideAmplitude(0.5)).toEqual({ leg: 0.45, arm: 0.35, bob: 0.05 });
    expect(strideAmplitude(1.6)).toEqual({ leg: 0.45, arm: 0.35, bob: 0.05 });
    expect(strideAmplitude(9)).toEqual({ leg: 0.8, arm: 0.7, bob: 0.08 });
    const mid = strideAmplitude(4.2);
    expect(mid.leg).toBeCloseTo(0.625);
    expect(mid.arm).toBeCloseTo(0.525);
    expect(mid.bob).toBeCloseTo(0.065);
  });

  it('swings the humanoid legs and arms opposite each other and rests at zero speed', () => {
    const body = buildHumanoid({ shirt: 0x3a86ff, pants: 0x262c3d, hat: 0xff006e, headwear: 'cap' });
    const rig = findRig(body);
    expect(rig.root).toBe(body);
    expect(rig.leftLeg && rig.rightLeg && rig.leftArm && rig.rightArm).toBeTruthy();

    applyWalkPose(rig, 1, 1.6, 2, 3);
    const stride = Math.sin(1);
    expect(rig.leftLeg!.rotation.x).toBeCloseTo(stride * 0.45);
    expect(rig.rightLeg!.rotation.x).toBeCloseTo(-stride * 0.45);
    expect(rig.leftArm!.rotation.x).toBeCloseTo(-stride * 0.35);
    expect(rig.rightArm!.rotation.x).toBeCloseTo(stride * 0.35);
    expect(body.position.x).toBe(2);
    expect(body.position.z).toBe(3);
    expect(body.position.y).toBeCloseTo(Math.abs(stride) * 0.05);

    applyWalkPose(rig, 1, 0, 4, 5);
    expect(rig.leftLeg!.rotation.x).toBe(0);
    expect(rig.rightLeg!.rotation.x).toBe(0);
    expect(rig.leftArm!.rotation.x).toBe(0);
    expect(rig.rightArm!.rotation.x).toBe(0);
    expect(body.position.toArray()).toEqual([4, 0, 5]);
  });

  it('tolerates a rig without limbs', async () => {
    const THREE = await import('three');
    const rig = findRig(new THREE.Group());
    expect(rig.leftLeg).toBeNull();
    expect(() => applyWalkPose(rig, 1, 1.6, 0, 0)).not.toThrow();
  });
});
