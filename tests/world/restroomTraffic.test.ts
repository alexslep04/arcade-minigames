import { describe, expect, it } from 'vitest';
import {
  ALL_STALL_DOOR_IDS,
  OUTER_DOOR_NPC_RADIUS_M,
  OUTER_DOOR_PLAYER_CLEAR_M,
  RESTROOM_VISIT_CHANCE,
  STALL_DOOR_NPC_CLOSE_M,
  STALL_DOOR_PLAYER_CLEAR_M,
  StallOccupancy,
  resolveOuterDoorOpen,
  rollStallSeconds,
} from '../../src/world/restroomTraffic';

describe('restroom traffic constants and rolls', () => {
  it('pins the brief values and lists all 13 stall doors', () => {
    expect(RESTROOM_VISIT_CHANCE).toBe(0.12);
    expect(OUTER_DOOR_NPC_RADIUS_M).toBe(2.0);
    expect(OUTER_DOOR_PLAYER_CLEAR_M).toBe(1.2);
    expect(STALL_DOOR_PLAYER_CLEAR_M).toBe(0.9);
    expect(STALL_DOOR_NPC_CLOSE_M).toBe(1.2);
    expect(ALL_STALL_DOOR_IDS).toEqual([
      'stall_door_0', 'stall_door_1', 'stall_door_2', 'stall_door_3', 'stall_door_4',
      'south_stall_door_0', 'south_stall_door_1', 'south_stall_door_2', 'south_stall_door_3', 'south_stall_door_4',
      'casino_stall_door_0', 'casino_stall_door_1', 'casino_stall_door_2',
    ]);
  });

  it('rolls stall time in [6, 15) seconds', () => {
    expect(rollStallSeconds(() => 0)).toBe(6);
    expect(rollStallSeconds(() => 0.5)).toBeCloseTo(10.5);
    expect(rollStallSeconds(() => 0.999999)).toBeLessThan(15);
    expect(rollStallSeconds(() => 0.999999)).toBeGreaterThan(14.99);
  });
});

describe('resolveOuterDoorOpen', () => {
  const cases: Array<[boolean, boolean, boolean, boolean, boolean]> = [
    // playerOpen, npcNear, playerInSwing, currentlyOpen => open
    [false, false, false, false, false],
    [false, false, false, true, false], // closes once nobody needs it
    [true, false, false, false, true],
    [false, true, false, false, true],
    [false, false, true, false, false], // standing in the swing never opens it
    [false, false, true, true, true], // stays open while the player is in the swing
    [true, true, true, true, true],
  ];
  it.each(cases)('playerOpen=%s npcNear=%s inSwing=%s open=%s -> %s',
    (playerOpen, npcNear, playerInSwing, currentlyOpen, expected) => {
      expect(resolveOuterDoorOpen({ playerOpen, npcNear, playerInSwing, currentlyOpen })).toBe(expected);
    });
});

describe('resolveOuterDoorOpen with a guard in the swing', () => {
  it('a guard in the swing holds an already-open door open', () => {
    expect(resolveOuterDoorOpen({
      playerOpen: false, npcNear: false, playerInSwing: false, guardInSwing: true, currentlyOpen: true,
    })).toBe(true);
  });
  it('a guard in the swing never opens a closed door', () => {
    expect(resolveOuterDoorOpen({
      playerOpen: false, npcNear: false, playerInSwing: false, guardInSwing: true, currentlyOpen: false,
    })).toBe(false);
  });
});

describe('resolveOuterDoorOpen with a guard-opened door (V3A)', () => {
  const cases: Array<[boolean, boolean, boolean, boolean, boolean, boolean, boolean]> = [
    // playerOpen, npcNear, playerInSwing, guardInSwing, guardOpened, currentlyOpen => open
    [false, false, false, false, true, false, true], // a guard opens a closed door
    [false, false, false, false, true, true, true], // and holds it while near
    [false, false, false, false, false, true, false], // closes once nobody is near
    [false, false, true, false, false, true, true], // never on the player in the swing
    [false, false, false, true, false, true, true], // never on a guard in the swing
    [false, true, false, false, false, true, true], // never on a nearby customer
    [false, false, false, true, false, false, false], // a guard in the swing alone never opens it
    [true, false, false, false, true, false, true],
  ];
  it.each(cases)('playerOpen=%s npcNear=%s playerInSwing=%s guardInSwing=%s guardOpened=%s open=%s -> %s',
    (playerOpen, npcNear, playerInSwing, guardInSwing, guardOpened, currentlyOpen, expected) => {
      expect(resolveOuterDoorOpen({
        playerOpen, npcNear, playerInSwing, guardInSwing, guardOpened, currentlyOpen,
      })).toBe(expected);
    });
});

describe('StallOccupancy', () => {
  it('reserve fails for the player stall and for a stall another NPC holds', () => {
    const occ = new StallOccupancy();
    occ.setPlayerStall('stall_door_1');
    expect(occ.reserve('stall_door_1', 'a')).toBe(false);
    expect(occ.reserve('stall_door_2', 'a')).toBe(true);
    expect(occ.reserve('stall_door_2', 'b')).toBe(false);
    expect(occ.holderOf('stall_door_2')).toBe('a');
    expect(occ.occupy('stall_door_2', 'a')).toBe(true);
    expect(occ.reserve('stall_door_2', 'b')).toBe(false);
    expect(occ.freeStalls()).not.toContain('stall_door_1');
    expect(occ.freeStalls()).not.toContain('stall_door_2');
    expect(occ.freeStalls()).toHaveLength(11);
  });

  it('occupy fails for a non-holder and once the player enters the reserved stall', () => {
    const occ = new StallOccupancy();
    expect(occ.occupy('stall_door_0', 'a')).toBe(false); // never reserved
    occ.reserve('stall_door_0', 'a');
    expect(occ.occupy('stall_door_0', 'b')).toBe(false);
    occ.setPlayerStall('stall_door_0');
    expect(occ.occupy('stall_door_0', 'a')).toBe(false);
    expect(occ.isLocked('stall_door_0')).toBe(false);
    occ.setPlayerStall(null);
    expect(occ.occupy('stall_door_0', 'a')).toBe(true);
    expect(occ.isLocked('stall_door_0')).toBe(true);
  });

  it('release frees the stall, only for the holder, and lockedIds lists only occupied stalls', () => {
    const occ = new StallOccupancy();
    occ.reserve('south_stall_door_3', 'a');
    occ.reserve('stall_door_4', 'b');
    occ.occupy('stall_door_4', 'b');
    expect([...occ.lockedIds()]).toEqual(['stall_door_4']);
    occ.release('stall_door_4', 'a'); // not a's stall
    expect(occ.isLocked('stall_door_4')).toBe(true);
    occ.release('stall_door_4', 'b');
    occ.release('south_stall_door_3', 'a');
    expect(occ.isLocked('stall_door_4')).toBe(false);
    expect(occ.holderOf('stall_door_4')).toBeNull();
    expect(occ.holderOf('south_stall_door_3')).toBeNull();
    expect(occ.lockedIds().size).toBe(0);
    expect(occ.freeStalls()).toHaveLength(13);
  });

  it('pickFree uses the injected rng over free stalls and returns null when none are free', () => {
    const occ = new StallOccupancy();
    occ.setPlayerStall('stall_door_0');
    expect(occ.pickFree(() => 0)).toBe('stall_door_1');
    expect(occ.pickFree(() => 0.999)).toBe('casino_stall_door_2');
    expect(occ.pickFree(() => 0.5)).toBe(occ.freeStalls()[6]);
    ALL_STALL_DOOR_IDS.forEach((id, i) => occ.reserve(id, `npc${i}`));
    expect(occ.pickFree(() => 0)).toBeNull();
  });

  it('an out-of-order stall is skipped; an occupant keeps it until they leave', () => {
    const occ = new StallOccupancy();
    occ.reserve('stall_door_1', 'walking');
    occ.reserve('stall_door_2', 'inside');
    occ.occupy('stall_door_2', 'inside');
    occ.setOutOfOrder(['stall_door_0', 'stall_door_1', 'stall_door_2']);
    expect(occ.freeStalls()).toEqual(ALL_STALL_DOOR_IDS.slice(3));
    expect(occ.pickFree(() => 0)).toBe('stall_door_3');
    expect(occ.reserve('stall_door_0', 'a')).toBe(false);
    // The two who already hold one carry on, and leave as usual.
    expect(occ.occupy('stall_door_1', 'walking')).toBe(true);
    expect(occ.isLocked('stall_door_2')).toBe(true);
    occ.release('stall_door_1', 'walking');
    occ.release('stall_door_2', 'inside');
    expect(occ.lockedIds().size).toBe(0);
    expect(occ.reserve('stall_door_2', 'inside')).toBe(false);
    occ.setOutOfOrder([]);
    expect(occ.freeStalls()).toHaveLength(13);
    expect(occ.reserve('stall_door_0', 'a')).toBe(true);
  });
});
