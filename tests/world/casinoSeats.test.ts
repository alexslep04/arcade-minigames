import { describe, expect, it } from 'vitest';
import {
  CASINO_VISIT_CHANCE,
  SeatOccupancy,
  rollGambleSeconds,
  type CasinoSeatSpot,
} from '../../src/world/casinoSeats';

const spot = (id: string): CasinoSeatSpot => ({
  id, interactableId: id, kind: 'seat', x: 0, z: 0, yaw: 0, approach: { x: 0, z: 0 }, entry: { x: 0, z: 0 },
});
const SPOTS = ['blackjack_seat_0', 'blackjack_seat_1', 'slots_3'].map(spot);

describe('V3A casino seats (spec 3.8)', () => {
  it('rolls a 20–60 s gambling session and visits casinos 20% of the time', () => {
    expect(CASINO_VISIT_CHANCE).toBe(0.2);
    expect(rollGambleSeconds(() => 0)).toBe(20);
    expect(rollGambleSeconds(() => 0.5)).toBe(40);
    expect(rollGambleSeconds(() => 0.999999)).toBeLessThan(60);
    expect(rollGambleSeconds(() => 0.999999)).toBeGreaterThan(59.9);
  });

  it('never offers or reserves the player\'s seat', () => {
    const seats = new SeatOccupancy();
    seats.setPlayerSeat('blackjack_seat_1');
    for (let i = 0; i < 100; i++) {
      expect(seats.pickFree(SPOTS, () => i / 100)?.id).not.toBe('blackjack_seat_1');
    }
    expect(seats.reserve('blackjack_seat_1', 'npc-a')).toBe(false);
    expect(seats.holderOf('blackjack_seat_1')).toBeNull();
    expect(seats.takenIds().has('blackjack_seat_1')).toBe(false);
    seats.setPlayerSeat(null);
    expect(seats.reserve('blackjack_seat_1', 'npc-a')).toBe(true);
  });

  it('reserve / occupy / release: only the holder occupies or releases, and takenIds lists reserved and occupied seats', () => {
    const seats = new SeatOccupancy();
    expect(seats.reserve('slots_3', 'npc-a')).toBe(true);
    expect(seats.reserve('slots_3', 'npc-b')).toBe(false);
    expect(seats.occupy('slots_3', 'npc-b')).toBe(false);
    expect(seats.occupy('blackjack_seat_0', 'npc-a')).toBe(false); // never reserved
    expect(seats.reserve('blackjack_seat_0', 'npc-b')).toBe(true);
    expect([...seats.takenIds()].sort()).toEqual(['blackjack_seat_0', 'slots_3']);
    expect(seats.occupy('slots_3', 'npc-a')).toBe(true);
    expect(seats.isOccupied('slots_3')).toBe(true);
    expect(seats.takenIds().has('slots_3')).toBe(true);
    // A reserved or occupied spot is never pickable.
    for (let i = 0; i < 50; i++) expect(seats.pickFree(SPOTS, () => i / 50)?.id).toBe('blackjack_seat_1');

    seats.release('slots_3', 'npc-b'); // not the holder: ignored
    expect(seats.holderOf('slots_3')).toBe('npc-a');
    seats.release('slots_3', 'npc-a');
    expect(seats.holderOf('slots_3')).toBeNull();
    expect(seats.isOccupied('slots_3')).toBe(false);
    expect([...seats.takenIds()]).toEqual(['blackjack_seat_0']);

    // Once the player sits in a seat an NPC reserved, the NPC cannot occupy it.
    seats.setPlayerSeat('blackjack_seat_0');
    expect(seats.occupy('blackjack_seat_0', 'npc-b')).toBe(false);
    seats.setPlayerSeat('slots_3');
    expect(seats.reserve('blackjack_seat_1', 'npc-c')).toBe(true);
    expect(seats.pickFree(SPOTS, () => 0)).toBeNull();
  });
});
