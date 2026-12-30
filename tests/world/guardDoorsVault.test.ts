import { describe } from 'vitest';
import { describeShutDoors } from './guardArcade';

describe('V5D guards at the doors of the vault and its stairs, and at the fire exit (V7)', () => {
  describeShutDoors(['vault_lobby_door', 'vault_door', 'fire_exit_door']);
});
