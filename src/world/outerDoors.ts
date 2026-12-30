/** The doors into a side room. On its own, so the interactables and the stealth flow can both ask without importing each other. */

/** Doors into a side room: the restrooms, the staff rooms, and the staff wing with the rooms off it, the vault, the basement's stairs, its electrical room and its prize cage. */
export type OuterDoorId = 'restroom_door' | 'south_restroom_door' | 'casino_restroom_door' | 'closet_door' |
  'employee_door' | 'employee_restroom_door' | 'security_door' |
  'staff_wing_door' | 'office_door' | 'electrical_door' |
  'vault_lobby_door' | 'vault_door' | 'south_stairs_door' |
  'staff_wing_west_door' | 'west_stairs_door' | 'electrical_storage_door' |
  // The vault's side.
  'fire_exit_door' |
  'break_room_wing_door' | 'prize_cage_door' | 'prize_cage_west_door';

export const OUTER_DOOR_LABELS: Readonly<Record<OuterDoorId, string>> = {
  restroom_door: 'Restroom Door',
  south_restroom_door: 'Restroom Door',
  casino_restroom_door: 'Restroom Door',
  closet_door: 'Maintenance Door',
  employee_door: 'Break Room Door',
  employee_restroom_door: 'Bathroom Door',
  security_door: 'Security Door',
  staff_wing_door: 'Staff Only',
  office_door: "Manager's Office",
  electrical_door: 'Electrical Room',
  vault_lobby_door: 'Vault Stairs',
  vault_door: 'Vault Door',
  south_stairs_door: 'Stairs Down',
  staff_wing_west_door: 'Staff Only',
  west_stairs_door: 'Stairs Down',
  electrical_storage_door: 'Electrical Room',
  // The vault's side.
  fire_exit_door: 'Fire Exit',
  break_room_wing_door: 'Hallway Door',
  prize_cage_door: 'Prize Cage',
  prize_cage_west_door: 'Prize Cage',
};

export function isOuterDoorId(id: string): id is OuterDoorId {
  return Object.prototype.hasOwnProperty.call(OUTER_DOOR_LABELS, id);
}
