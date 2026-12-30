import { describeWorkerDoors } from './workerDoorSweep';

// V4E, in its own file: the sweeps are slow, and files run side by side.
describeWorkerDoors(['staff_wing_door', 'office_door', 'electrical_door', 'electrical_storage_door', 'staff_wing_west_door', 'prize_cage_door', 'prize_cage_west_door']);
