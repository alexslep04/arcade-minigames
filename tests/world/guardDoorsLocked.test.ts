import { describe } from 'vitest';
import { describeShutDoors } from './guardArcade';

describe('V4E guards at the office and electrical room doors', () => {
  describeShutDoors(['office_door', 'electrical_door', 'electrical_storage_door']);
});
