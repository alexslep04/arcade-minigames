import { CASINO_COUCH, CASINO_COUCH_SEATS } from './casinoFurnishing';
import type { CasinoSeatSpot } from './casinoSeats';
import type { FloorId } from './floors';
import { EMPLOYEE_BENCH, EMPLOYEE_COUCH } from './employeeRoom';
import { MAINTENANCE_REST_SPOTS, REST_BENCH } from './maintenanceCloset';
import { SECURITY_DESK_SEAT } from './securityRoom';
import { OFFICE_CHAIR, OFFICE_DESK } from './staffWingLayout';
import { LOUNGE_ARMCHAIR, LOUNGE_COUCH, TOKEN_TAP_BAR_LAYOUT, TOKEN_TAP_LOUNGE_SEATS, barStoolSeatSpots } from './tokenTapLounge';

/**
 * V6 §B: every seat the player can sit in, on the furniture that carries it.
 * Left out: Frank's armchair, Dez's booth, and the casino tables' own stools.
 */

export type PlayerSeatId =
  | `bar_stool_${number}`
  | `lounge_seat_${number}`
  | 'lounge_armchair_seat'
  | `casino_couch_seat_${number}`
  | `diner_bench_${number}_seat_${number}`
  | `waiting_bench_${number}_seat_${number}`
  | `south_booth_${number}_seat_${number}`
  | `bar_booth_${number}_seat_${number}`
  | `break_room_couch_seat_${number}`
  | `break_room_bench_seat_${number}`
  | `maintenance_bench_seat_${number}`
  | 'security_chair_seat'
  | 'office_chair_seat';

export type SeatState = 'free' | 'taken';

type Point = { readonly x: number; readonly z: number };

export interface PlayerSeat {
  /** A customer's seat keeps its id, e.g. `lounge_seat_0`, `bar_stool_2`. */
  readonly id: PlayerSeatId;
  readonly x: number;
  readonly z: number;
  /** Its places to stand up at are on it too; the middle one if missing. */
  readonly floor?: FloorId;
  /** The way he faces: 0 is +Z, a quarter turn is +X. */
  readonly yaw: number;
  /** The seat's height and `SEATED_EYE_ABOVE_SEAT_M`, over its floor's ground. */
  readonly eyeY: number;
  /** Where he may stand up. */
  readonly stand: readonly Point[];
  /** Whose seat it is first. */
  readonly staff?: 'guard' | 'worker';
}

export interface SeatFurniture {
  /** The name of its object in the scene. */
  readonly name: string;
  readonly seats: readonly PlayerSeat[];
}

export const SEATED_EYE_ABOVE_SEAT_M = 0.75;

/** The arcade benches: one in the lobby, its back to the North wall, one in the West wing facing North. */
export const WAITING_BENCHES: readonly (Point & { yaw: number })[] = [
  { x: 8.0, z: -21.8, yaw: 0 },
  { x: -23.0, z: 0.8, yaw: Math.PI },
];
/** The South lounge's booths, seat and table in one, facing North. */
export const SOUTH_BOOTHS: readonly Point[] = [{ x: -9.5, z: 21.4 }, { x: 7.5, z: 21.4 }];
/** The Token Tap's booths, at the table, facing North. Dez sits in the first. */
export const BAR_BOOTHS: readonly Point[] = [{ x: -27.0, z: 20.6 }, { x: -22.5, z: 20.6 }, { x: -18.0, z: 20.6 }];

const eye = (seatH: number) => seatH + SEATED_EYE_ABOVE_SEAT_M;

const customerSeat = (spot: CasinoSeatSpot, seatH: number, stand: readonly Point[]): PlayerSeat =>
  ({ id: spot.id as PlayerSeatId, floor: spot.floor, x: spot.x, z: spot.z, yaw: spot.yaw, eyeY: eye(seatH), stand });

const BAR_STOOL_H = 0.77;
const stools: SeatFurniture[] = barStoolSeatSpots(TOKEN_TAP_BAR_LAYOUT.stoolX, TOKEN_TAP_BAR_LAYOUT.stoolZPositions)
  .map((spot, i) => ({
    name: `bar_stool_${i}`,
    seats: [customerSeat(spot, BAR_STOOL_H, [spot.entry, { x: spot.x + 1.5, z: spot.z }])],
  }));

/**
 * The gap to the table is too narrow to stand in, and the lamp and the jukebox shut
 * the West end in, so he gets up at the couch's East end.
 */
const loungeSeat = (index: number): PlayerSeat => {
  const spot = TOKEN_TAP_LOUNGE_SEATS[index];
  return customerSeat(spot, LOUNGE_COUCH.seatH,
    spot.yaw === 0 ? [{ x: -26.25, z: 5.1 }, { x: -25.9, z: 4.2 }] : [{ x: -26.25, z: 6.1 }, { x: -25.9, z: 7.0 }]);
};

const casinoSeat = (index: number, stand: readonly Point[]) =>
  customerSeat(CASINO_COUCH_SEATS[index], CASINO_COUCH.seatH, stand);

/** The food court's two rows of booths, each row's middle. The West one is the older, so its seats keep their ids. */
export const DINER_ROWS_X = [21, 25.2] as const;
/** Two benches per table, with room to get up at either end, also when somebody gets up across the middle aisle. */
export const DINER_TABLES = DINER_ROWS_X.flatMap(x => [-9.1, -4.6, 4.6, 9.1].map(z => ({ x, z })));
export const DINER_BENCHES = DINER_TABLES.flatMap(({ x, z }, i) => [-1, 1].map((side, j) => ({
  x, z: z + side * 0.96, side, name: `diner_bench_${2 * i + j}` as const,
})));
const dinerBenches: SeatFurniture[] = DINER_BENCHES.map(({ name, x, z, side }) => ({
  name,
  seats: [-1, 1].map((end, n) => ({
    id: `${name}_seat_${n}` as const, x: x + end * 0.48, z: z - side * 0.06,
    yaw: side > 0 ? Math.PI : 0, eyeY: eye(0.48),
    stand: [end, -end].map(dir => ({ x: x + dir * 1.55, z })),
  })),
}));

const WAITING_BENCH_H = 0.52;
const waitingBenches: SeatFurniture[] = WAITING_BENCHES.map(({ x, z, yaw }, i) => ({
  name: `waiting_bench_${i}`,
  seats: [-0.5, 0.5].map((dx, n) => ({
    id: `waiting_bench_${i}_seat_${n}` as const,
    x: x + dx, z, yaw, eyeY: eye(WAITING_BENCH_H),
    stand: [{ x: x + dx, z: z + 0.8 * Math.cos(yaw) }, { x: x - dx, z: z + 0.8 * Math.cos(yaw) }],
  })),
}));

const SOUTH_BOOTH_H = 0.46;
const southBooths: SeatFurniture[] = SOUTH_BOOTHS.map(({ x, z }, i) => ({
  name: `south_booth_${i}`,
  seats: [-0.85, 0, 0.85].map((dx, n) => {
    const sides = [-1.8, 1.8].map((side) => ({ x: x + side, z: z + 0.5 }));
    if (dx > 0) sides.reverse();
    return {
      id: `south_booth_${i}_seat_${n}` as const,
      x: x + dx, z: z + 0.485, yaw: Math.PI, eyeY: eye(SOUTH_BOOTH_H),
      stand: [...sides, { x: x + dx, z: z - 1.45 }],
    };
  }),
}));

const BAR_BOOTH_H = 0.44;
const barBooths: SeatFurniture[] = BAR_BOOTHS.flatMap(({ x, z }, i) => i === 0 ? [] : [{
  name: `bar_booth_${i}`,
  seats: [-0.42, 0.42].map((dx, n) => {
    const sides = [-1.35, 1.35].map((side) => ({ x: x + side, z: z + 0.6 }));
    if (dx > 0) sides.reverse();
    return {
      id: `bar_booth_${i}_seat_${n}` as const,
      x: x + dx, z: z + 0.77, yaw: Math.PI, eyeY: eye(BAR_BOOTH_H),
      stand: [...sides, { x: x + dx, z: z - 1.05 }],
    };
  }),
}]);

const breakRoomCouch: SeatFurniture = {
  name: 'employee_room_couch',
  seats: [-0.355, 0.355].map((dx, n) => ({
    id: `break_room_couch_seat_${n}` as const,
    x: EMPLOYEE_COUCH.x + dx, z: EMPLOYEE_COUCH.z - 0.05, yaw: Math.PI, eyeY: eye(EMPLOYEE_COUCH.seatH),
    // Clear of the table by the East wall.
    stand: [{ x: n === 0 ? -11.0 : -10.6, z: -24.85 }, { x: -11.9, z: -24.85 }],
  })),
};

const breakRoomBench: SeatFurniture = {
  name: 'employee_room_bench',
  seats: [-0.35, 0.35].map((dz, n) => ({
    id: `break_room_bench_seat_${n}` as const,
    x: EMPLOYEE_BENCH.x, z: EMPLOYEE_BENCH.z + dz, yaw: Math.PI / 2, eyeY: eye(EMPLOYEE_BENCH.seatH),
    stand: [{ x: -15.9, z: EMPLOYEE_BENCH.z + dz }, { x: -15.9, z: EMPLOYEE_BENCH.z - dz }],
  })),
};

/** In the order of the spots workers rest at. He gets up clear of where a worker comes to sit. */
const maintenanceBench: SeatFurniture = {
  name: 'maintenance_room_bench',
  seats: MAINTENANCE_REST_SPOTS.map(({ x, z, yaw }, n) => ({
    id: `maintenance_bench_seat_${n}` as const,
    x, z, yaw, eyeY: eye(REST_BENCH.seatH),
    // The last one's second place is by the first: across the room it would be under the open door.
    stand: [{ x: -7.4, z }, n === 2 ? { x: -7.4, z: MAINTENANCE_REST_SPOTS[0].z } : { x: -6.7, z }],
    staff: 'worker' as const,
  })),
};

/** By the number of the spot, as workers count them. */
export const MAINTENANCE_SEAT_IDS: readonly PlayerSeatId[] = maintenanceBench.seats.map(({ id }) => id);

const SECURITY_CHAIR_H = 0.54;
const securityChair: SeatFurniture = {
  name: 'security_room_chair',
  seats: [{
    id: 'security_chair_seat',
    ...SECURITY_DESK_SEAT, eyeY: eye(SECURITY_CHAIR_H),
    // Off the way a guard comes in from the door.
    stand: [{ x: 14.5, z: -20.8 }, { x: 14.0, z: -20.0 }],
    staff: 'guard',
  }],
};

const OFFICE_CHAIR_H = 0.55;
/** Desk, cabinet and walls leave no floor beside it, so he comes and goes over the desk, from its door side. */
const officeChair: SeatFurniture = {
  name: 'office_chair',
  seats: [{
    id: 'office_chair_seat',
    ...OFFICE_CHAIR, yaw: 0, eyeY: eye(OFFICE_CHAIR_H),
    stand: [OFFICE_DESK.stand, { x: OFFICE_DESK.stand.x + 1, z: OFFICE_DESK.stand.z }].map(({ x, z }) => ({ x, z })),
  }],
};

export const SEAT_FURNITURE: readonly SeatFurniture[] = [
  ...stools,
  { name: 'lounge_couch_north', seats: [loungeSeat(0), loungeSeat(1)] },
  { name: 'lounge_couch_south', seats: [loungeSeat(2), loungeSeat(3)] },
  {
    name: 'lounge_armchair',
    seats: [{
      id: 'lounge_armchair_seat',
      x: LOUNGE_ARMCHAIR.x, z: LOUNGE_ARMCHAIR.z, yaw: -Math.PI / 2, eyeY: eye(LOUNGE_ARMCHAIR.seatH),
      stand: [{ x: LOUNGE_ARMCHAIR.x - 0.9, z: LOUNGE_ARMCHAIR.z }, { x: LOUNGE_ARMCHAIR.x, z: LOUNGE_ARMCHAIR.z - 0.95 }],
    }],
  },
  {
    name: 'casino_couch',
    seats: [
      // Before both arms of the couch: whoever sits down from the table's far side gets up there again.
      casinoSeat(0, [CASINO_COUCH_SEATS[0].entry, CASINO_COUCH_SEATS[1].entry, { x: 19.65, z: -13.85 }, { x: 20.4, z: -13.85 }]),
      casinoSeat(1, [CASINO_COUCH_SEATS[1].entry, CASINO_COUCH_SEATS[0].entry, { x: 19.65, z: -13.85 }, { x: 18.75, z: -13.75 }]),
      casinoSeat(2, [{ x: 18.75, z: -13.9 }, { x: 18.75, z: -13.1 }, CASINO_COUCH_SEATS[1].entry, CASINO_COUCH_SEATS[0].entry]),
    ],
  },
  ...dinerBenches,
  ...waitingBenches,
  ...southBooths,
  ...barBooths,
  breakRoomCouch,
  breakRoomBench,
  maintenanceBench,
  securityChair,
  officeChair,
];

export const PLAYER_SEATS: readonly PlayerSeat[] = SEAT_FURNITURE.flatMap(({ seats }) => seats);

const BY_ID: ReadonlyMap<string, PlayerSeat> = new Map(PLAYER_SEATS.map((seat) => [seat.id, seat]));

export function playerSeat(id: string): PlayerSeat | null {
  return BY_ID.get(id) ?? null;
}
