import { describe } from 'vitest';
import { describeShutDoors } from './guardArcade';

// In its own file: the sweeps are slow, and files run side by side.
describe('V4E guards at the casino restroom door', () => {
  describeShutDoors(['casino_restroom_door']);
});
