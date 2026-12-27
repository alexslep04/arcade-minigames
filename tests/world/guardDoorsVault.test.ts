import { describe } from 'vitest';
import { describeShutDoors } from './guardArcade';

describe('V5D guards at the vault lobby and vault doors', () => {
  describeShutDoors(['vault_lobby_door', 'vault_door']);
});
