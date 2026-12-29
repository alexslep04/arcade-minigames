import { describe } from 'vitest';
import { describeShutDoors } from './guardArcade';
import { describeWorkerDoors } from './workerDoorSweep';

describe("V7 guards and workers at the doors of the stairs", () => {
  describeShutDoors(['south_stairs_door', 'west_stairs_door']);
  describeWorkerDoors(['south_stairs_door', 'west_stairs_door']);
});
