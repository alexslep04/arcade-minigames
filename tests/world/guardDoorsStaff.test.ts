import { describe } from 'vitest';
import { describeShutDoors } from './guardArcade';

describe('V4D guards at the North wall staff doors (Task 7)', () => {
  describeShutDoors(['closet_door', 'employee_door', 'employee_restroom_door']);
});
