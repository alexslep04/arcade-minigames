/** Fixed candidate hiding spots (pure data: no three, no DOM). */
import { FLOOR_Y } from './floors';
import type { ScavengeZone } from '../sim/types';

/** Indexed like `SCAVENGE_SPOT_ZONES`; `where` completes "Found 85¢ ...". */
export const SCAVENGE_SPOTS: readonly { x: number; y: number; z: number; zone: ScavengeZone; where: string }[] = [
  { x: -13.5, y: 0.05, z: -21.35, zone: 'lobby', where: 'beside the potted plant' },
  { x: 8.0, y: 0.05, z: -21.35, zone: 'lobby', where: 'under the bench' },
  { x: -2.6, y: 0.05, z: -22.3, zone: 'lobby', where: 'by the entrance mat' },
  { x: -11.6, y: 0.05, z: -15.3, zone: 'lobby', where: 'by the Lost and Found bin' },
  { x: -8.0, y: 0.05, z: -2.0, zone: 'hall', where: 'beside a cabinet' },
  { x: 4.0, y: 0.05, z: -9.9, zone: 'hall', where: 'beside a cabinet' },
  { x: -9.2, y: 0.05, z: 5.4, zone: 'hall', where: 'beside a cabinet' },
  { x: 12.2, y: 0.05, z: -6.8, zone: 'hall', where: 'beside a cabinet' },
  { x: -23.0, y: 0.05, z: 0.3, zone: 'west', where: 'under the bench' },
  { x: -30.2, y: 0.05, z: -4.6, zone: 'west', where: 'by the west wall' },
  { x: -29.4, y: 0.05, z: -15.3, zone: 'west', where: 'by the trash bin' },
  { x: -23.0, y: 0.05, z: -12.9, zone: 'west', where: 'behind a cabinet' },
  { x: -9.5, y: 0.05, z: 20.2, zone: 'snack', where: 'under the booth' },
  { x: 7.5, y: 0.05, z: 20.2, zone: 'snack', where: 'under the booth' },
  { x: 12.0, y: 0.05, z: 15.0, zone: 'snack', where: 'by the lounge wall' },
  { x: -27.6, y: 0.55, z: 4.3, zone: 'bar', where: 'between the couch cushions' },
  { x: -27.6, y: 0.55, z: 6.9, zone: 'bar', where: 'between the couch cushions' },
  { x: -22.5, y: 0.05, z: 19.8, zone: 'bar', where: 'under the booth' },
  { x: -18.0, y: 0.05, z: 19.8, zone: 'bar', where: 'under the booth' },
  { x: -31.7, y: 0.92, z: -8.2, zone: 'restroom', where: 'by the sink' },
  { x: -31.7, y: 0.92, z: -6.2, zone: 'restroom', where: 'by the sink' },
  { x: 2.3, y: 0.92, z: 23.7, zone: 'restroom', where: 'by the sink' },
  { x: 28.2, y: FLOOR_Y[1] + 0.05, z: -4.7, zone: 'casino', where: 'beside the slots' },
  { x: 18.2, y: 0.05, z: -12.1, zone: 'casino', where: 'by the trash bin' },
  { x: 29.7, y: 0.92, z: -14.3, zone: 'restroom', where: 'by the sink' },
];
