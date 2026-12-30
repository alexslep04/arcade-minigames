import { describe } from 'vitest';
import { describeShutDoors } from './guardArcade';

describe('V4E guards at the staff wing\'s doors, and the two of V7 storage', () => {
  describeShutDoors(['staff_wing_door', 'staff_wing_west_door', 'break_room_wing_door', 'prize_cage_door', 'prize_cage_west_door']);
});
