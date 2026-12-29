import { describe } from 'vitest';
import { describeShutDoors } from './guardArcade';

describe('V4E guards at the staff wing and stockroom doors', () => {
  describeShutDoors(['staff_wing_door', 'stockroom_door', 'staff_wing_west_door']);
});
