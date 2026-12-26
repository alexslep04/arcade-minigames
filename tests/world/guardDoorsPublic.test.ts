import { describe } from 'vitest';
import { describeShutDoors } from './guardArcade';

describe('V4D guards at the restroom doors and the security door (Task 7)', () => {
  describeShutDoors(['restroom_door', 'south_restroom_door', 'security_door']);
});
