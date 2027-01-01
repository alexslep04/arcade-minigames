import * as THREE from 'three';
import { GUARD_SIGHT_M } from '../sim/config';
import type { AssetRegistry } from './assets';
import { isWestSide } from './basementLayout';
import { CrateOpening, FOOTSTEP_RANGE_M, WEST_CRATES, crateForRound, cratesToSearch, guardToOpen, type HideCrate, type HideCrateId } from './hideCrates';
import { BASEMENT_START, ROUND_LOOK_SECONDS, ROUND_STUCK_SECONDS, roundPoints, type BasementRound } from './basementRound';
import { applyWalkPose, findRig, walkPhaseRate, type CharacterRig } from './characterRig';
import {
  bodyAt,
  createSteerState,
  crowdHold,
  stepSteer,
  type CrowdBody,
  type CrowdContext,
  type SteerInput,
  type SteerState,
  type XZ,
} from './crowd';
import { areaAt, isBreakRoomShortCut, isInStaffArea, isLockedRoomNode, isOffMiddleFloor, type SearchArea, type SearchPoint } from './doorRegistry';
import { feelOutFar, feelOutNear, joinDoorLine, spotOffLeaf } from './doorWalk';
import {
  CASINO_STAIRS,
  EYE_HEIGHT_M,
  STAIRS,
  distanceOnFloor,
  eyeLevelAt,
  flatDistance,
  floorOf,
  floorsMeet,
  groundY,
  nearness,
  placeOf,
  placeOfEye,
  placeOfFeet,
  sameFloor,
  shifted,
  stairAt,
  stairEndAhead,
  stairsTo,
  walkTowards,
  type FloorId,
  type StairSpec,
} from './floors';
import {
  AREA_POINT_LOOK_SECONDS,
  GUARD_FACE_TURN_RATE,
  GUARD_LOOK_TURN_RATE,
  GUARD_SEARCH_SECONDS,
  SIGHT_TRAIL_SECONDS,
  areaSearchSeconds,
  beyondDoorway,
  followThrough,
  fromWayIn,
  headingFromTrail,
  isInside,
  pointsFromSighting,
  projectLastKnown,
  type Sighting,
} from './guardSearch';
import { GuardVisitSchedule } from './guardVisits';
import type { DoorInteractableId, InteractableManager } from './interactables';
import { COUCH_POSE, SHUFFLE_SPEED_MPS, type WaypointXZ } from './npcs';
import { moveToFloor } from './floorView';
import { SPAWN_POS } from './scene';
import { ESCORT_FOLLOW_DISTANCE_M } from '../stealthFlow';

export const GUARD_PATROL_SPEED_MPS = 1.8;
/** Pursuit and investigation speed. */
export const GUARD_CHASE_SPEED_MPS = 6.0;
/** A guard stands this long at a closed door before opening it. */
export const GUARD_DOOR_PAUSE_SECONDS = 0.4;
/**
 * After its first open, a guard still blocked this long gives up on the door
 * and re-plans. An open leaf then counts as a wall, so it routes around it.
 */
export const GUARD_DOOR_WAIT_CAP_SECONDS = 1.5;
/**
 * After the cap, the guard plans around that door for this long, even if it
 * is logically closed, so it never walks straight back into the same wait.
 */
export const GUARD_DOOR_AVOID_SECONDS = 5;
/**
 * How far ahead a walking guard checks for door leaves. It stops this close
 * to a door, well inside the 2.0 m radius that keeps a guard-opened door held,
 * rather than at a far nav node whose edge happens to cross the doorway.
 */
const GUARD_DOOR_LOOKAHEAD_M = 1.0;
/** Guards on duty: four in shifts 1-4, five from shift 5. */
export const guardCount = (shift: number): number => shift >= 5 ? 5 : 4;
/**
 * Guards start at least this far from the player's spawn, and from each other
 * while the floor has a node that far from everyone.
 */
const GUARD_START_SPACING_M = 8;
/**
 * The tail keeps this far behind the player (V3C2 §3.4): beyond the
 * far end he closes in, under the near end he stands.
 */
export const TAIL_DISTANCE_M = [3, 6] as const;
/** Closing in, the tail stops this close (outside any doorway). */
const TAIL_STOP_M = 4.5;
/** The id of a penalty shift's extra guard, its tail from the start. */
export const TAIL_GUARD_ID = 'guard_tail';
/** V7: the guard whose beat is the basement's West side, every shift. `guardCount` is the middle floor's alone. */
export const BASEMENT_GUARD_ID = 'guard_basement';
/** From so many guards on after a player in the basement one may wait at a stair's head. */
const STAIR_POST_GUARDS = 3;
/** So often it is looked at whether one should: the way of each is known by then. */
const STAIR_POST_CHECK_SECONDS = 0.25;
/** With nobody to send or nowhere to wait it is looked at again after this. */
const STAIR_POST_RETRY_SECONDS = 1;
/** A guard sent to the desk who has not sat down by then gives up and patrols. */
const VISIT_WALK_LIMIT_SECONDS = 60;
/** A pursuer catches a player he sees this near. */
const CATCH_RANGE_M = 1.3;
/** How far off a guard sees, until `setSightRange` says otherwise. */
export const GUARD_SIGHT_RANGE_M = GUARD_SIGHT_M;
/** After a player he makes for a node with a clear way to them, or a clear view, but none farther from them than this. */
const CLEAR_NODE_RANGE_M = 16;
/** Standing as near as he can get, he catches one he has seen this near for this long. */
export const GUARD_CORNER_RANGE_M = 2.5;
export const GUARD_CORNER_SECONDS = 1.5;
/** And one farther off, where no guard can get any nearer, after this long. */
export const GUARD_STANDOFF_RANGE_M = 6.5;
export const GUARD_STANDOFF_SECONDS = 4;
/** Shifting this little on his feet he is still standing there, so a player can't shuffle to put him off. */
const STAND_SHIFT_M = 0.5;
/** A shakedown settled without a game is followed by no catch and no trespass alarm for this long. */
export const FORFEIT_HOLD_SECONDS = 5;
/** A standing player's eye over their waist. */
const EYE_OVER_WAIST_M = 0.8;
/** Closing in on a player he can't walk to, he looks this far ahead at a time. */
const CLOSE_IN_STEP_M = 0.2;
/** Beside a player no node sees the way to, he looks this far to each side for one round the furniture. */
const WAY_ROUND_M = 0.5;
/** Longer than by the way in before him by more than this, going round to a room's other door is a detour. */
const DETOUR_M = 4;
/** From this many of the nodes nearest the player. */
const WAY_ROUND_NODES = 4;

/** After a plan that failed, or had to wait its turn, he plans again this much later. */
const PLAN_RETRY_SECONDS = 0.3;

/** Which doors guards may open, and how. Stall doors are never openable. */
export interface GuardDoorControl {
  /** `from`: where he would open it, as a fire exit opens from one side only. Without it, whether he passes it standing open. */
  canOpen(id: DoorInteractableId, from?: XZ): boolean;
  /** Logical door state: an open door's leaf is planned around like any wall. */
  isOpen(id: DoorInteractableId): boolean;
  open(id: DoorInteractableId): void;
  /** A doorway or stall front the player may need: the tail never stands in one. */
  inDoorway?(point: WaypointXZ): boolean;
  /** In a stall with its door shut, where nobody is caught or gone after, whatever shows through the cracks. */
  inShutStall?(point: WaypointXZ): boolean;
  /** V7: a place no guard ever sets foot in, open or not: the goods lift's car. From its doorway he catches whoever is in it. */
  keepsOut?(point: WaypointXZ): boolean;
  /** V7: the player is where nobody sees or touches him, in the vent or in a crate, wherever his place is said to be. */
  playerHidden?(): boolean;
  crates?(): readonly HideCrate[];
  knock?(id: HideCrateId): void;
  openLid?(id: HideCrateId, guard: string): void;
}

/** V7: a guard, for whoever decides who goes where after the player. */
export interface GuardNearby extends XZ {
  readonly id: string;
  /** He chases the player or looks for him. */
  readonly after: boolean;
  /** Seconds since he last saw the player, wanted or not: 0 now, null never this shift. */
  readonly sinceSeen: number | null;
  /** He has the player in sight and chases him. */
  readonly pursuing: boolean;
}

/** Where a guard sits at the security room desk, facing the monitors. */
export interface SecurityDesk extends XZ { yaw: number }

/** The points of a round in the order he goes to them, and the time it takes from the first. */
interface SightingRound { points: readonly SearchPoint[]; seconds: number }

/** A guard's round of an area's search points. */
interface AreaSearch {
  points: readonly SearchPoint[];
  /** The point he is walking to or standing at. */
  at: number;
  /** The points he has looked from this round. */
  done: Set<number>;
  /** Seconds he has stood at this one, looking round. */
  look: number;
  /** The way he turns there; 0 until he does. */
  turn: -1 | 0 | 1;
  /** He has faced the point's `yaw`. */
  faced: boolean;
  /** He has reached a point, so the search's own clock runs. */
  begun: boolean;
}

interface Guard extends WaypointXZ {
  id: string;
  floor?: FloorId;
  /** The floor his patrol is on. */
  home: FloorId;
  /** Current inspection and any crates left to check after it. */
  check?: { id: HideCrateId; rest: HideCrate[]; opening?: CrateOpening };
  /** A detour at one point on the basement round. */
  roundCheck?: { at: number; crate: HideCrate };
  round: BasementRound | null;
  /** Investigating: he waits at this stair's head for the player to come up it, facing `yaw`. */
  stairPost: { stair: StairSpec; at: WaypointXZ; yaw: number } | null;
  /** This guard's mesh, rig and walk phase. */
  slot: number;
  yaw: number;
  /**
   * `escorting`: walking a caught player to a shakedown cabinet (spec 3.7).
   * `visiting`: walking to the security room desk; `monitoring`: seated at it.
   * `tailing`: following the player until the shift ends, as a penalty shift's extra guard or
   * the one who caught them (`followPlayer`).
   */
  mode: 'patrolling' | 'pursuing' | 'investigating' | 'escorting' | 'visiting' | 'monitoring' | 'tailing';
  /** Where he is going after the player; in an area search, the point he is at or walking to. */
  lastKnownPlayerPos: WaypointXZ | null;
  /** Where he himself saw the wanted player over the last 0.5 s. */
  trail: Sighting[];
  /** Pursuing: a report since his last sighting moved `lastKnownPlayerPos`, with this heading. */
  told: { heading: XZ | null } | null;
  areaSearch: AreaSearch | null;
  /**
   * An area he has yet to search for a player seen at `seen`: he could reach none of it, its door on the move, say, or another came first.
   * `retry`: seconds until he tries it again. The clock is its own, as `move` keeps restarting the route's.
   */
  missedArea: { area: SearchArea; seen: WaypointXZ; retry: number } | null;
  /** Investigating: he was closing in on a player who stood where he can't walk to, and lost sight of them. */
  lostSight: boolean;
  path: WaypointXZ[];
  pathGoal: WaypointXZ | null;
  /** Seconds of search left once he is there. */
  searchRemaining: number;
  /** Investigating: sent to stand there and look that way, not round (`send`). */
  postYaw: number | null;
  /** When he last saw the player, on the guards' clock; null if he hasn't. */
  seenAt: number | null;
  retry: number;
  /** Seconds spent standing at a door in the way. */
  doorWait: number;
  /** Doors opened during the current wait, with the doorWait at their last open. */
  doorsOpened: Map<DoorInteractableId, number>;
  /** doorWait at the first open of the current wait; re-opens never move it. */
  doorFirstOpen: number | null;
  /** Doors given up on at the wait cap, with seconds left to plan around them. */
  doorsAvoided: Map<DoorInteractableId, number>;
  /** The tail only: closing in after the player got too far ahead. */
  closing: boolean;
  /** He covered ground on his route in the last frame. */
  moving: boolean;
  /** Where his last route ends, as near as he can get to a player who was at `goal`; null if he can reach them. */
  closedIn: { at: WaypointXZ; goal: WaypointXZ } | null;
  /** His last such approach, from its node on: the way back from where no node can see him. */
  wayBack: readonly WaypointXZ[];
  /** His last long search for a way out: where from, what it found, and until when he goes by it. */
  longSearch: { from: WaypointXZ; way: readonly WaypointXZ[]; until: number } | null;
  /**
   * Pursuing: where he stands as near as he can get, and for how many seconds he has seen the
   * player from there within GUARD_CORNER_RANGE_M and GUARD_STANDOFF_RANGE_M. Null if he doesn't.
   */
  stand: (XZ & { near: number; far: number }) | null;
  /** The height over the ground he has to see the player at to have them (`reachY`), as of his last sighting. */
  reachY: number;
  /** How far the crowd has moved the body off its route. x and z are the route's. */
  steer: SteerState;
}

/** Where the player is, and his eye there. */
interface PlayerEye extends XZ { readonly eye: THREE.Vector3 }
const playerEye = (eye: THREE.Vector3): PlayerEye => ({ ...placeOfEye(eye), eye });

/** A standing player's waist, but never below a guard's own eye level: the most furniture may hide. Over the ground there. */
function reachY(player: PlayerEye): number {
  const height = player.eye.y - groundY(player);
  return Math.min(height, Math.max(EYE_HEIGHT_M, height - EYE_OVER_WAIST_M));
}

const STAIR_DOORS = STAIRS.flatMap(({ well }) => (well?.doors ?? []).map(({ id }) => id as DoorInteractableId));

/** Pursuit and investigation: the modes that answer a sighting or a report. */
const isHunting = (g: Guard) => g.mode === 'pursuing' || g.mode === 'investigating';
/** But for one who was sent to stand somewhere (`send`): that is not where the player was seen. */
const isLooking = (g: Guard) => isHunting(g) && g.postYaw === null;

/** Modes `investigateAt` and `hearNoise` may call on. The tail is free too while an alert or a lost pursuit has him investigating. */
const isFree = (g: Guard) => g.mode === 'patrolling' || (g.mode === 'investigating' && !g.stairPost) || g.mode === 'visiting';

/** A call for one or two guards takes the basement's own only for something on his side of it. */
const answersFrom = (g: Guard, spot: XZ) => g.home === 0 || isWestSide(spot);

/** Where one waits for whoever comes up the stair: before its door, or behind that of a fire exit, as it opens from there alone. And the way they come. */
function stairHead({ top, corner, via, well }: StairSpec): { at: WaypointXZ; yaw: number } {
  const at = corner && well?.doors.some(({ exitOnly }) => exitOnly) ? corner : top;
  return { at: placeOf(at), yaw: Math.atan2(via[0].x - at.x, via[0].z - at.z) };
}

/** His draws when none are given: always the same, and none of the others'. */
function ownDraws(): () => number {
  let seed = 7;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

const isSamePlace = (a: XZ, b: XZ) => a.x === b.x && a.z === b.z && sameFloor(a, b);
/** In the basement or on a stair to it. */
const isBelow = (p: XZ) => floorOf(p) === -1 || stairAt(p, STAIRS) !== null;

/** Turns him towards `yaw`, the short way round. True once he faces it. */
function turnTo(g: Guard, yaw: number, dt: number): boolean {
  const off = Math.atan2(Math.sin(yaw - g.yaw), Math.cos(yaw - g.yaw));
  const step = GUARD_FACE_TURN_RATE * dt;
  g.yaw += Math.sign(off) * Math.min(Math.abs(off), step);
  return Math.abs(off) <= step;
}

/** He stands on the point, not just near it. */
const isAt = (g: Guard, point: WaypointXZ) => distanceOnFloor(g, point) < 1e-3;

export class SecurityGuardManager {
  private guards: Guard[] = [];
  private caught = false;
  private wasWanted = false;
  /** Seconds left in which nobody is caught (`holdCatches`). */
  private catchHold = 0;
  /** The guard escorting a caught player, if any. */
  private escortId: string | null = null;
  /** The one guard whose duty is to follow the player instead of patrolling, if any. */
  private tailId: string | null = null;
  /** The escort holds the player where he is, and doesn't lead them off yet. */
  private escortHolds = false;
  /** pathDistance's graph distances from its last `from`; dropped every update and reset. */
  private distanceCache: { from: XZ; inwards: boolean; dist: number[] } | null = null;
  /** Metres on foot between the points of the areas searched from the sighting. */
  private readonly pointWalks = new Map<XZ, ReadonlyMap<XZ, number>>();
  /** The walks looked at since `remembering` began, by who may pass which doors; null outside it. */
  private walks: Map<string, boolean> | null = null;
  /** The last round planned from a sighting, for all who are sent there in one go; dropped every update. */
  private sightingPlan: {
    area: SearchArea; seen: XZ; heading: XZ | null; offStair: boolean;
    /** Where the round starts, and the round for whoever can't get there; null if it starts at a point of the area. */
    spot: SearchPoint | null; round: SightingRound; other: SightingRound | null;
  } | null = null;
  /** A guard has made a long search for his way out this frame: the others wait. */
  private longSearchMade = false;
  /** Where the player was before he hid, which is all his tail knows. */
  private tailedTo: PlayerEye | null = null;
  /** Seconds the guards have been running, for their sight trails. */
  private clock = 0;
  private sightRange = GUARD_SIGHT_RANGE_M;
  private searchAreas: readonly SearchArea[] = [];
  private readonly rigs: CharacterRig[];
  private readonly phases: number[];
  private desk: SecurityDesk | null = null;
  private readonly visits: GuardVisitSchedule;
  /** The guard sent to (or sitting at) the desk, if any. */
  private visitorId: string | null = null;
  /** Seconds the visitor has been walking to the desk. */
  private visitWalk = 0;
  /** Seconds since `stepStairPost` last looked. */
  private stairPostWait = 0;

  private constructor(
    private readonly meshes: THREE.Object3D[],
    private readonly graph: readonly WaypointXZ[],
    private readonly world: InteractableManager,
    private readonly onCatchPlayer: (id: string) => void,
    private readonly onPursuit?: (id: string) => void,
    private readonly doors?: GuardDoorControl,
    private readonly rng: () => number = () => Math.random(),
    /** The basement's guard draws from this alone, so that the others' patrols are what they are without him. */
    private readonly basementRng: () => number = ownDraws(),
  ) {
    this.rigs = meshes.map(findRig);
    this.phases = meshes.map(() => 0);
    this.visits = new GuardVisitSchedule(rng);
  }

  static async create(scene: THREE.Object3D, assets: AssetRegistry,
    graph: readonly WaypointXZ[], world: InteractableManager,
    onCatchPlayer: (id: string) => void, onPursuit?: (id: string) => void,
    doors?: GuardDoorControl, rng: () => number = () => Math.random(), basementRng?: () => number) {
    // Every guard a shift can have, plus the penalty shift's tail, plus the basement's.
    const meshes = await Promise.all(Array.from({ length: guardCount(Infinity) + 2 },
      () => assets.instantiate('security_guard_npc')));
    scene.add(...meshes);
    const manager = new SecurityGuardManager(meshes, graph, world, onCatchPlayer, onPursuit, doors, rng, basementRng);
    manager.reset(1);
    return manager;
  }

  /**
   * A new shift's guards: four, or five from shift 5, plus the tail when
   * `opts.tail` is set (a penalty shift), and the basement's own. Nobody is at the desk. The sight range stays as set.
   */
  reset(shift: number, opts: { tail?: boolean } = {}): void {
    this.caught = false;
    this.wasWanted = false;
    this.releaseCatches();
    this.escortId = null;
    this.escortHolds = false;
    this.tailId = opts.tail ? TAIL_GUARD_ID : null;
    this.distanceCache = null;
    this.tailedTo = null;
    this.visits.reset();
    this.visitorId = null;
    this.visitWalk = 0;
    this.stairPostWait = 0;
    this.guards = [];
    const spawn = placeOfFeet(SPAWN_POS);
    const count = guardCount(shift);
    const [tailSlot, basementSlot] = [this.meshes.length - 2, this.meshes.length - 1];
    // Out on the arcade floor: never downstairs, in a staff room or a restroom annex, and
    // never on the node before a staff door or the foot of the public stairs.
    const onFloor = (node: WaypointXZ) => floorOf(node) === 0 && !isInStaffArea(node) && !node.zone && !node.passing &&
      !CASINO_STAIRS.some(stair => flatDistance(node, stair.bottom) < 1e-6) &&
      !(node.neighbors ?? []).some(j => this.graph[j] && isInStaffArea(this.graph[j]));
    // Shared out over these alone, so a new room never moves the guards' starts.
    const spread = this.graph.filter(onFloor);
    this.meshes.forEach((mesh, i) => {
      if (i === basementSlot) return;
      const tail = i === tailSlot;
      mesh.visible = tail ? !!opts.tail : i < count;
      if (!mesh.visible) return;
      const start = tail ? 0 : Math.floor(i * spread.length / count);
      const candidates = [...spread.slice(start), ...spread.slice(0, start)];
      const floor = candidates.filter(node =>
        node.neighbors?.some(j => this.canWalk(node, this.graph[j])));
      const pick = tail
        // The floor node whose distance from the spawn is nearest the tail's stop distance.
        ? [...floor].sort((a, b) => Math.abs(flatDistance(a, spawn) - TAIL_STOP_M) -
          Math.abs(flatDistance(b, spawn) - TAIL_STOP_M))[0]
        // From this guard's share of the floor, the first node with room to start.
        : floor.find(node =>
          [spawn, ...this.guards].every(other => flatDistance(node, other) >= GUARD_START_SPACING_M))
          ?? this.roomiestStart(floor);
      const { x, z } = pick ?? floor[0] ?? candidates[0] ?? this.graph[0] ?? { x: 0, z: 0 };
      this.putOnDuty(i, tail ? TAIL_GUARD_ID : 'guard_' + i, { x, z, floor: 0 }, tail ? 'tailing' : 'patrolling');
    });
    // After all the others, whose starts and turns are then what they are without him.
    const mesh = this.meshes[basementSlot];
    mesh.visible = this.graph.some(node => distanceOnFloor(node, BASEMENT_START) < 1e-6);
    if (mesh.visible) this.beginRound(this.putOnDuty(basementSlot, BASEMENT_GUARD_ID, BASEMENT_START, 'patrolling'), 0);
  }

  /** A new guard, with nothing on his mind, at his start. The floor there is the one he patrols. */
  private putOnDuty(slot: number, id: string, start: WaypointXZ, mode: 'patrolling' | 'tailing'): Guard {
    const { x, z } = start;
    const g: Guard = { id, slot, x, z, floor: floorOf(start), home: floorOf(start), yaw: 0,
      round: null, stairPost: null, mode,
      lastKnownPlayerPos: null, trail: [], told: null, areaSearch: null, missedArea: null, lostSight: false,
      path: [], pathGoal: null, searchRemaining: 0, postYaw: null, seenAt: null, retry: 0,
      doorWait: 0, doorsOpened: new Map(), doorFirstOpen: null, doorsAvoided: new Map(),
      closing: false, moving: false, closedIn: null, wayBack: [], longSearch: null, stand: null, reachY: EYE_HEIGHT_M,
      steer: createSteerState(x, z) };
    this.guards.push(g);
    this.phases[slot] = 0;
    applyWalkPose(this.rigs[slot], 0, 0, x, z, groundY(g));
    moveToFloor(this.meshes[slot], g);
    this.meshes[slot].rotation.y = 0;
    return g;
  }

  /** The node farthest from every guard placed so far, clear of the player's spawn. */
  private roomiestStart(floor: readonly WaypointXZ[]): WaypointXZ | undefined {
    let best: WaypointXZ | undefined;
    let bestRoom = 0;
    for (const node of floor) {
      if (flatDistance(node, placeOfFeet(SPAWN_POS)) < GUARD_START_SPACING_M) continue;
      const room = Math.min(...this.guards.map(g => flatDistance(node, g)));
      if (room <= bestRoom) continue;
      best = node;
      bestRoom = room;
    }
    return best;
  }

  /** The guards on their routes. Their bodies may stand up to a step beside them: see `getBodies`. */
  getAgents(): readonly Readonly<Guard>[] { return this.guards; }

  /**
   * Every guard as the crowd sees it. While the guards are not `live` (an overlay has
   * paused them) each just stands there: solid, but clearing nobody's way and taking no turn.
   */
  getBodies(live: boolean): CrowdBody[] {
    return this.guards.map((g) => ({
      id: g.id,
      kind: 'guard',
      ...bodyAt(g.steer, g),
      heading: live ? this.headingOf(g) : null,
      fixed: g.mode === 'monitoring',
      pursuing: live && g.mode === 'pursuing',
      ...(live && g.mode === 'escorting' ? { escorting: true } : {}),
    }));
  }

  /** The way the guard is walking, also while he waits at a door; null when he stands. */
  private headingOf(g: Guard): XZ | null {
    const next = this.walkTarget(g);
    if (!next) return null;
    const d = flatDistance(g, next);
    return { x: (next.x - g.x) / d, z: (next.z - g.z) / d };
  }

  /** The place he is making for; null for a patrol upstairs, which picks its own. */
  private goalOf(g: Guard): WaypointXZ | null {
    if (g.mode === 'visiting') return this.desk;
    return g.mode === 'patrolling' && g.round ? g.round.points[g.round.at] : g.lastKnownPlayerPos;
  }

  /** The route point the guard is walking to, or null when he stands. */
  private walkTarget(g: Guard): XZ | null {
    if (g.mode === 'monitoring') return null;
    const goal = this.goalOf(g);
    // `pathGoal` without a path: he has come as near to the goal as he can.
    const next = g.path[0] ?? (g.pathGoal ? null : goal);
    if (!next) return null;
    // An escort keeping pace is at the follow distance every frame, but he isn't standing.
    if (flatDistance(g, next) < 1e-4 || (g.mode === 'escorting' && !g.moving && !g.path.length &&
      distanceOnFloor(g, next) <= ESCORT_FOLLOW_DISTANCE_M + 1e-6)) return null;
    return next;
  }

  /** V7: beside his route his body goes no farther than up to a place nobody lets him in. */
  private keepBodyOut(g: Guard): void {
    const { steer } = g;
    const { ox, oz } = steer;
    if ((ox === 0 && oz === 0) || !this.doors?.keepsOut?.(bodyAt(steer, g))) return;
    // To the very edge and not to a rough share of it, or he would bob there.
    let [out, inside] = [0, 1];
    for (let i = 0; i < 12; i++) {
      const share = (out + inside) / 2;
      if (this.doors.keepsOut(shifted(g, ox * share, oz * share))) inside = share;
      else out = share;
    }
    steer.ox = ox * out;
    steer.oz = oz * out;
  }

  /** What the crowd steers a guard by. */
  private steerInput(g: Guard): SteerInput {
    return {
      id: g.id, kind: 'guard', x: g.x, z: g.z, floor: g.floor,
      target: this.walkTarget(g), fixed: g.mode === 'monitoring', pursuing: g.mode === 'pursuing',
    };
  }

  /**
   * Where guards sit in the security room; null (the default) means no visits. Whoever is at the
   * old one or on his way there goes back to patrol.
   */
  setSecurityDesk(desk: SecurityDesk | null): void {
    for (const g of this.guards) if (g.mode === 'visiting' || g.mode === 'monitoring') this.resumePatrol(g);
    this.visitorId = null;
    this.desk = desk && { ...placeOf(desk), yaw: desk.yaw };
    this.visits.reset();
  }

  /** The areas guards follow a wanted player into; none by default. */
  setSearchAreas(areas: readonly SearchArea[]): void {
    this.searchAreas = areas;
    this.pointWalks.clear();
    this.sightingPlan = null;
    // Now, while the game loads: it takes a search of the whole graph from each point.
    for (const { fromSighting, points } of areas) {
      if (fromSighting) for (const a of points) this.pointWalks.set(a, new Map(points.map(b => [b, this.pathDistance(a, b)])));
    }
  }

  /** How far every guard sees: shorter in an outage. For spotting, following and catching a player alike. */
  setSightRange(m: number): void {
    this.sightRange = m;
  }

  /** A guard sits at the security room desk now. */
  isMonitoring(): boolean {
    return this.guards.some(g => g.mode === 'monitoring');
  }

  /**
   * The guard the player could pickpocket (V3C2 §3.3), with the customers'
   * rules: within 2 m, from behind (both facing the same way, the guard ahead)
   * and in line of sight; any mode but pursuing or escorting. The nearest wins.
   */
  findPickpocketTarget(eye: THREE.Vector3, forward: THREE.Vector3,
    isEmpty: (id: string) => boolean = () => false): { id: string; distance: number } | null {
    const look = forward.clone().setY(0).normalize();
    // Ruling R23: a guard `isEmpty` says was tried this shift only wins when no other guard is in reach.
    const best: Record<'full' | 'empty', { id: string; distance: number } | null> = { full: null, empty: null };
    const player = playerEye(eye);
    for (const g of this.guards) {
      const at = bodyAt(g.steer, g);
      if (g.mode === 'pursuing' || g.mode === 'escorting' || !floorsMeet(at, player)) continue;
      const { x, z } = at;
      const offset = new THREE.Vector3(x - eye.x, 0, z - eye.z);
      const reach = offset.length();
      const kind = isEmpty(g.id) ? 'empty' : 'full';
      const current = best[kind];
      if (reach > 2 || (current && reach >= current.distance)) continue;
      const facing = new THREE.Vector3(Math.sin(g.yaw), 0, Math.cos(g.yaw));
      if (look.dot(facing) <= .2 || offset.dot(facing) <= 0 || offset.dot(look) <= 0 ||
          !this.world.canReach(eye, new THREE.Vector3(x, eyeLevelAt(at), z))) continue;
      best[kind] = { id: g.id, distance: reach };
    }
    return best.full ?? best.empty;
  }

  /**
   * Route planning: a closed door the guard can open counts as passable, as
   * does a door it is opening right now (its leaf is still swinging). Any
   * other open door's leaf is a wall to plan around, and a shut fire exit is
   * one to whoever comes from outside.
   */
  private canWalk(from: WaypointXZ, to: WaypointXZ, g?: Guard): boolean {
    const doors = g ? `${[...g.doorsAvoided.keys()].join()};${[...g.doorsOpened.keys()].join()}` : '';
    return this.walkOnce(`?${doors}`, from, to, id => this.passes(id, from, g));
  }

  /** With the doors as they are: he opens none. */
  private isClear(from: WaypointXZ, to: WaypointXZ): boolean {
    return this.walkOnce('', from, to);
  }

  private walkOnce(who: string, from: WaypointXZ, to: WaypointXZ, passDoor?: (id: DoorInteractableId) => boolean): boolean {
    // With a floor between them there is nothing to look at.
    if (!floorsMeet(from, to) || this.doors?.keepsOut?.(to)) return false;
    const { walks } = this;
    if (!walks) return this.world.canWalk(from, to, passDoor);
    const key = `${who}|${from.x},${from.z},${floorOf(from)}|${to.x},${to.z},${floorOf(to)}`;
    let can = walks.get(key);
    if (can === undefined) walks.set(key, can = this.world.canWalk(from, to, passDoor));
    return can;
  }

  /**
   * One alarm or one update: all the guards plan over the same graph then, so each walk is looked
   * at once. V7: whoever asks for many walks in one go may too. No leaf moves meanwhile, and `openDoor` forgets what was seen of a door shut before.
   */
  remembering<T>(work: () => T): T {
    if (this.walks) return work();
    this.walks = new Map();
    try {
      return work();
    } finally {
      this.walks = null;
    }
  }

  private openDoor(id: DoorInteractableId): void {
    this.doors?.open(id);
    this.walks?.clear();
  }

  private passes(id: DoorInteractableId, from: XZ, g?: Guard): boolean {
    const doors = this.doors;
    if (!doors || !doors.canOpen(id, from) || g?.doorsAvoided.has(id)) return false;
    return !doors.isOpen(id) || (g?.doorsOpened.has(id) ?? false);
  }

  /**
   * The stair's door that somebody else has opened, if it is all that is in the way: its leaf comes
   * to rest clear of it, so he waits as for his own and doesn't go round by the other stairs.
   */
  private swingingStairDoor(from: WaypointXZ, to: WaypointXZ, g: Guard): DoorInteractableId | null {
    const { doors } = this;
    return STAIR_DOORS.find(door => doors?.isOpen(door) && doors.canOpen(door) && !g.doorsAvoided.has(door) &&
      this.world.canWalk(from, to, id => id === door || this.passes(id, from, g))) ?? null;
  }

  isPursuing(): boolean {
    return this.guards.some(g => g.mode === 'pursuing');
  }

  /**
   * Drops pursuit and investigation. An escort only ends through `endEscort`;
   * a desk visit and the tail carry on.
   */
  clearPursuit(): void {
    this.caught = false;
    for (const guard of this.guards) {
      if (isHunting(guard)) this.resumePatrol(guard);
    }
  }

  /**
   * The catching guard escorts the player; every other guard goes back to
   * patrol (the tail to tailing). An escort cuts a desk visit short.
   * With `hold` he only keeps the player there, until he is told to escort them without it;
   * nobody else is sent anywhere then.
   */
  beginEscort(guardId: string, { hold = false }: { hold?: boolean } = {}): void {
    const escort = this.guards.find(g => g.id === guardId);
    if (!escort) return;
    this.escortHolds = hold;
    if (this.escortId === guardId) return;
    this.escortId = guardId;
    for (const g of this.guards) {
      this.resumePatrol(g);
      if (g !== escort) continue;
      g.mode = 'escorting';
      g.steer.asideLeft = 0; // no more standing aside
    }
  }

  /** Everyone but a desk visitor patrols again (the tail tails) and a later catch can fire. */
  endEscort(): void {
    this.escortId = null;
    this.escortHolds = false;
    this.caught = false;
    for (const g of this.guards) {
      if (g.mode !== 'visiting' && g.mode !== 'monitoring') this.resumePatrol(g);
    }
  }

  /**
   * V5A A6: the guard who caught the player follows them from now until `reset`, as a penalty
   * shift's tail does; one still escorting them, from the escort's end. A desk visit of his is over.
   * False, changing nothing, when somebody follows them already or there is no such guard.
   * The basement's own goes back to his beat, and the nearest of the others follows them (V7).
   */
  followPlayer(guardId: string): boolean {
    const by = this.guards.find(guard => guard.id === guardId);
    if (!by || this.tailId !== null) return false;
    const g = by.home === 0 ? by : this.guards.filter(({ home }) => home === 0)
      .reduce((best, other) => (nearness(by, other) < nearness(by, best) ? other : best));
    this.tailId = g.id;
    if (g.mode !== 'escorting') this.resumePatrol(g);
    return true;
  }

  /** Somebody has the duty to follow the player, also while he chases, searches or escorts. */
  hasTail(): boolean {
    return this.tailId !== null;
  }

  /** One of them holds a caught player where he is, until the power is back. */
  isHolding(): boolean {
    return this.escortHolds && this.getEscortGuard() !== null;
  }

  getEscortGuard(): Readonly<Guard> | null {
    return this.escortId === null ? null : this.guards.find(g => g.id === this.escortId) ?? null;
  }

  /**
   * Where the guard would set out from with a caught player: where he stands, or, in a pocket he
   * closed in to that no node sees, where his way out of it ends. Null for no such guard.
   */
  escortStart(guardId: string): WaypointXZ | null {
    const g = this.guards.find(guard => guard.id === guardId);
    if (!g) return null;
    const inReach = this.graph.some(node => this.canWalk(g, node));
    return placeOf((inReach ? undefined : this.wayOut(g).pop()) ?? g);
  }

  /**
   * After a shakedown settled without a game nobody is caught, and no trespass alarm sounds, for
   * FORFEIT_HOLD_SECONDS: a player who can't be led off from where he is must not be caught again
   * every frame. Guards still see and chase him. `reset` ends it too.
   */
  holdCatches(): void {
    this.catchHold = FORFEIT_HOLD_SECONDS;
  }

  releaseCatches(): void {
    this.catchHold = 0;
  }

  catchesHeld(): boolean {
    return this.catchHold > 0;
  }

  /** Back to the guard's own duty: patrol, or following the player for the tail. */
  private resumePatrol(g: Guard): void {
    g.check = undefined;
    g.mode = g.id === this.tailId ? 'tailing' : 'patrolling';
    g.closing = false;
    g.lastKnownPlayerPos = null;
    g.areaSearch = null;
    g.missedArea = null;
    g.stairPost = null;
    g.path = [];
    g.pathGoal = null;
    g.closedIn = null;
    g.stand = null;
    g.searchRemaining = 0;
    g.postYaw = null;
    g.retry = 0;
    g.doorsAvoided.clear();
  }

  /**
   * Walking distance over the guard graph with the guards' door rule (closed
   * openable doors pass, stall doors and open leaves block). Off-graph
   * endpoints connect only through walkable segments. Infinity if unreachable.
   * With `inwards` it is the walk the other way, from `to` to `from`: a fire exit lets nobody in.
   */
  pathDistance(from: WaypointXZ, to: WaypointXZ, inwards = false): number {
    if (this.walkable(from, to, inwards)) return flatDistance(from, to);
    const dist = this.graphDistancesFrom(from, inwards);
    let best = Infinity;
    for (let i = 0; i < this.graph.length; i++) {
      if (dist[i] + flatDistance(this.graph[i], to) >= best) continue;
      if (this.walkable(this.graph[i], to, inwards)) best = dist[i] + flatDistance(this.graph[i], to);
    }
    return best;
  }

  private walkable(a: WaypointXZ, b: WaypointXZ, inwards: boolean): boolean {
    return inwards ? this.canWalk(b, a) : this.canWalk(a, b);
  }

  // Dijkstra from an off-graph point; cached for repeated targets from the same spot.
  private graphDistancesFrom(from: WaypointXZ, inwards: boolean): number[] {
    const cached = this.distanceCache;
    if (cached && cached.inwards === inwards && cached.from.x === from.x && cached.from.z === from.z && sameFloor(cached.from, from)) return cached.dist;
    const n = this.graph.length;
    const dist = this.graph.map(node => this.walkable(from, node, inwards) ? flatDistance(from, node) : Infinity);
    const done = new Array<boolean>(n).fill(false);
    for (;;) {
      let current = -1;
      for (let i = 0; i < n; i++) {
        if (!done[i] && Number.isFinite(dist[i]) && (current < 0 || dist[i] < dist[current])) current = i;
      }
      if (current < 0) break;
      done[current] = true;
      for (const next of this.graph[current].neighbors ?? []) {
        if (next < 0 || next >= n || done[next]) continue;
        const via = dist[current] + flatDistance(this.graph[current], this.graph[next]);
        if (via < dist[next] && this.walkable(this.graph[current], this.graph[next], inwards)) dist[next] = via;
      }
    }
    this.distanceCache = { from: placeOf(from), inwards, dist };
    return dist;
  }

  /**
   * V4 E4: the intruder alarm. Every guard but the escort and the one at the monitors runs to
   * `at`, looks on the way the player was going, and pursues on sight. Returns how many go.
   */
  raiseAlarm(at: WaypointXZ, heading: WaypointXZ | null = null): number {
    return this.alert(at, heading);
  }

  /** Someone saw the player at `position`, going `heading`: every guard who can comes to look. Returns how many. */
  alert(position: WaypointXZ, heading: WaypointXZ | null = null): number {
    return this.remembering(() => this.alertAll(position, heading));
  }

  private alertAll(position: WaypointXZ, heading: WaypointXZ | null): number {
    let going = 0;
    for (const g of this.guards) {
      // The escort stays on the player it is walking; the guard at the desk
      // stays at the monitors (he still pursues a wanted player he sees).
      if (g.mode === 'escorting' || g.mode === 'monitoring') continue;
      going++;
      if (g.mode === 'pursuing') {
        // For when he loses the player, unless he sees them again first.
        g.lastKnownPlayerPos = placeOf(position);
        g.told = { heading };
      } else if (g.stairPost && isBelow(position) && stairsTo(position).includes(g.stairPost.stair)) {
        // They are still down there: he goes on waiting.
      } else {
        this.investigate(g, position, heading);
      }
    }
    return going;
  }

  /**
   * Sends the `count` free guards nearest to `spot` by walking distance to look for a player
   * seen there, going `heading`; in a straight line for those who can't walk there (ties by id).
   * Only those `among` lets through are asked, and the basement's own only for his side of it. Returns their ids, nearest first.
   */
  investigateAt(
    spot: WaypointXZ, count: number, heading: WaypointXZ | null = null, among: (guard: Readonly<Guard>) => boolean = () => true,
  ): string[] {
    return this.remembering(() => this.guards.filter(g => isFree(g) && answersFrom(g, spot) && among(g))
      // Measured from the spot, so all the guards share one search of the graph.
      .map(g => ({ g, walk: this.pathDistance(spot, g, true) }))
      .sort((a, b) => {
        if (a.walk !== b.walk) return a.walk - b.walk;
        const nearer = Number.isFinite(a.walk) ? 0 : nearness(spot, a.g) - nearness(spot, b.g);
        return nearer || (a.g.id < b.g.id ? -1 : 1);
      })
      .slice(0, count)
      .map(({ g }) => {
        this.investigate(g, spot, heading);
        return g.id;
      }));
  }

  /**
   * V5D D5: a noise at `spot`. The nearest free guard within `rangeM` by walking distance, through
   * doors guards may open, goes to look round there; the basement's own for one on his side of it. Returns his id, or null when nobody hears it.
   */
  hearNoise(spot: WaypointXZ, rangeM: number): string | null {
    let nearest: { g: Guard; walk: number } | null = null;
    for (const g of this.guards) {
      if (!isFree(g) || !answersFrom(g, spot)) continue;
      const walk = this.pathDistance(spot, g, true);
      if (walk <= rangeM && (!nearest || walk < nearest.walk)) nearest = { g, walk };
    }
    if (!nearest) return null;
    this.investigate(nearest.g, spot, null);
    return nearest.g.id;
  }

  /**
   * V4 F2: the cameras are dead, so the guard at the monitors gets up and searches at `spot`,
   * alarm or not. His visit ends as any other he is called away from. Returns his id, or null
   * when nobody is at the monitors.
   */
  sendMonitorTo(spot: WaypointXZ): string | null {
    const monitor = this.guards.find(g => g.mode === 'monitoring');
    if (!monitor) return null;
    this.investigate(monitor, spot, null);
    return monitor.id;
  }

  /** V7: every guard but the escort and the one at the monitors, who stay where they are, whatever the player does. */
  near(): GuardNearby[] {
    return this.guards.filter(g => g.mode !== 'escorting' && g.mode !== 'monitoring').map(g => ({
      ...placeOf(g), id: g.id, after: isHunting(g), sinceSeen: g.seenAt === null ? null : this.clock - g.seenAt,
      pursuing: g.mode === 'pursuing',
    }));
  }

  /**
   * V7: he drops what he does, runs to `to` and stands there for `seconds`, facing `yaw`: before a
   * door the player may come out of, say. Unlike a report it never has him search the place, and a
   * player he sees he goes after as ever. False for one who stays where he is, or no such guard.
   */
  send(id: string, to: XZ & { readonly yaw: number }, seconds: number): boolean {
    const g = this.guards.find(guard => guard.id === id);
    if (!g || g.mode === 'escorting' || g.mode === 'monitoring') return false;
    this.resumePatrol(g);
    g.mode = 'investigating';
    g.told = null;
    g.lostSight = false;
    g.lastKnownPlayerPos = placeOf(to);
    g.postYaw = to.yaw;
    g.searchRemaining = seconds;
    return true;
  }

  /**
   * He goes to look for a player last seen at `seen`, going `heading`: into the area they
   * were in or entering, to search it, else a little past the spot. Seen on the stairs or going in
   * at their door, they are taken to be where they were getting off. `glimpsed`: he lost them with
   * his own eyes, and saw too little to know their way.
   */
  private investigate(g: Guard, at: WaypointXZ, towards: XZ | null, glimpsed = false): void {
    g.check = undefined;
    const off = towards && stairEndAhead(at, towards);
    const [seen, heading] = off ? [off.end, off.heading] : [at, towards];
    g.mode = 'investigating';
    g.path = [];
    g.told = null;
    g.lostSight = false;
    g.postYaw = null;
    g.stairPost = null;
    g.pathGoal = null;
    g.retry = 0;
    const area = followThrough(seen, heading, this.searchAreas);
    g.missedArea = null;
    // On a doorway's sill they were as likely going in: there first, as he saw most of this side on his way, and then here.
    const beyond = glimpsed ? beyondDoorway(seen, this.searchAreas) : null;
    if (area && beyond && this.beginAreaSearch(g, fromWayIn(beyond, seen), seen)) {
      g.missedArea = { area, seen: placeOf(seen), retry: 0 };
      return;
    }
    if (area && this.beginAreaSearch(g, fromWayIn(area, seen), seen, heading, off !== null)) {
      // They were heading for a door out of the area they were in. Shut, it may never have let them through: he looks in there after.
      const from = this.searchAreas.find(a => a !== area && isInside(at, a));
      if (from && area.doorways.every(door => !this.isClear(door, area.points[0]))) {
        g.missedArea = { area: from, seen: placeOf(at), retry: 0 };
      }
      return;
    }
    if (area) g.missedArea = { area, seen: placeOf(seen), retry: 0 };
    g.areaSearch = null;
    g.searchRemaining = GUARD_SEARCH_SECONDS;
    // Whether to go through a door into another area is followThrough's call alone.
    const from = areaAt(seen);
    g.lastKnownPlayerPos = projectLastKnown(seen, heading, (a, b) => {
      const to = areaAt(b);
      return (to === null || to === from) && this.canWalk(a, b, g);
    });
  }

  /**
   * Sends him to the area's first point, or the nearest he can reach. In there already, to the one
   * nearest to where the player was `seen`, if he can see that from it: the open door's leaf may
   * hide it from the others. A big area he searches from where the player was seen, or `offStair`
   * from the first point past the end of the stairs, as nobody stops there.
   * False if he can reach none.
   */
  private beginAreaSearch(g: Guard, area: SearchArea, seen: WaypointXZ, heading: XZ | null = null, offStair = false): boolean {
    if (area.fromSighting) return this.beginAtSighting(g, area, seen, heading, offStair);
    const { points } = area;
    let at = points.length && this.canReach(g, points[0]) ? 0 : -1;
    if (isInside(g, area)) {
      const near = points.map((_, i) => i).sort((a, b) => nearness(points[a], seen) - nearness(points[b], seen))
        .filter(i => this.canReach(g, points[i]));
      at = near.find(i => this.overlooks(points[i], seen, g.reachY)) ?? near[0] ?? at;
    }
    if (at < 0) {
      let nearest = Infinity;
      points.forEach((point, i) => {
        if (i === 0 || !this.canReach(g, point)) return;
        const walk = this.pathDistance(g, point);
        if (at >= 0 && walk >= nearest) return;
        at = i;
        nearest = walk;
      });
    }
    if (at < 0) return false;
    g.areaSearch = { points, at, done: new Set(), look: 0, turn: 0, faced: false, begun: false };
    g.searchRemaining = areaSearchSeconds(points.length);
    g.lastKnownPlayerPos = points[at];
    return true;
  }

  /** A round of the whole area that starts where the player was last heading, with the time to walk it. */
  private beginAtSighting(g: Guard, area: SearchArea, seen: WaypointXZ, heading: XZ | null, offStair: boolean): boolean {
    let plan = this.sightingPlan;
    const same = plan?.area === area && plan.offStair === offStair && isSamePlace(plan.seen, seen) &&
      (plan.heading === heading || (plan.heading && heading && isSamePlace(plan.heading, heading)));
    if (!plan || !same) {
      const goal = projectLastKnown(seen, heading, (a, b) => isInside(b, area) && this.canWalk(a, b));
      const spot = isInside(goal, area) ? { ...goal, yaw: heading ? Math.atan2(heading.x, heading.z) : 0 } : null;
      plan = this.sightingPlan = { area, seen: placeOf(seen), heading: heading && { ...heading }, offStair, spot: offStair ? null : spot, round: this.planRound(area, seen, spot, !offStair), other: null };
    }
    const toSpot = plan.spot !== null && this.canReach(g, plan.spot);
    const { points, seconds } = !plan.spot || toSpot ? plan.round : plan.other ??= this.planRound(area, seen, null);
    const at = toSpot ? 0 : points.findIndex(point => this.canReach(g, point));
    if (at < 0) return false;
    g.areaSearch = { points, at, done: new Set(), look: 0, turn: 0, faced: false, begun: false };
    g.searchRemaining = seconds;
    g.lastKnownPlayerPos = points[at];
    return true;
  }

  private planRound(area: SearchArea, seen: XZ, spot: SearchPoint | null, stop = true): SightingRound {
    const rows = new Map(this.pointWalks);
    const walk = (from: XZ, to: XZ): number => {
      let row = rows.get(from);
      if (!row) rows.set(from, row = new Map(area.points.map(p => [p, this.pathDistance(from, p)])));
      return row.get(to) ?? Infinity;
    };
    const points = pointsFromSighting(area.points, seen, spot, walk, stop);
    const metres = points.slice(1).map((p, i) => walk(points[i], p)).filter(Number.isFinite).reduce((sum, m) => sum + m, 0);
    return { points, seconds: points.length * AREA_POINT_LOOK_SECONDS + metres / GUARD_CHASE_SPEED_MPS };
  }

  /**
   * On to the next point he can reach with the doors as they are: one he hasn't looked from
   * this round, else a new round. False if there is no other.
   */
  private nextPoint(g: Guard, search: AreaSearch): boolean {
    const { points, at, done } = search;
    const others = points.map((_, k) => (at + k) % points.length).slice(1);
    let next = others.find(i => !done.has(i) && this.canReach(g, points[i]));
    if (next === undefined) {
      next = others.find(i => done.has(i) && this.canReach(g, points[i]));
      if (next === undefined) return false;
      done.clear();
      done.add(at);
    }
    search.at = next;
    search.look = 0;
    search.turn = 0;
    search.faced = false;
    g.lastKnownPlayerPos = points[next];
    g.path = [];
    g.pathGoal = null;
    g.retry = 0;
    return true;
  }

  /**
   * An area search's clocks. They run whether or not the crowd holds him, so nobody can keep
   * him in there. He counts as looking only while he stands at the point, and turns right round
   * there, facing the point's `yaw` first.
   */
  private stepAreaSearch(g: Guard, search: AreaSearch, dt: number): void {
    const point = search.points[search.at];
    const there = isAt(g, point);
    if (there) {
      search.begun = true;
      const off = point.yaw - g.yaw;
      search.turn ||= Math.sin(off) < 0 ? -1 : 1;
      const step = (search.faced ? GUARD_LOOK_TURN_RATE : GUARD_FACE_TURN_RATE) * dt;
      search.faced ||= Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <= step;
      g.yaw += search.turn * step;
    }
    if (!search.begun) return;
    g.searchRemaining -= dt;
    if (g.searchRemaining <= 1e-6) {
      if (!this.searchMissedArea(g)) this.resumePatrol(g);
      return;
    }
    if (!there) return;
    search.look += dt;
    if (search.look < AREA_POINT_LOOK_SECONDS - 1e-9) return;
    search.done.add(search.at);
    // Nowhere else to go: he looks on from here.
    if (!this.nextPoint(g, search)) search.look = 0;
  }

  /** He sees from where his body stands, on his own floor or over a stair. */
  private sees(g: Guard, player: PlayerEye, range: number): boolean {
    const at = bodyAt(g.steer, g);
    if (!floorsMeet(at, player) || this.doors?.playerHidden?.()) return false;
    const { eye } = player;
    const origin = new THREE.Vector3(at.x, eyeLevelAt(at), at.z);
    const dot = (eye.x - at.x) * Math.sin(g.yaw) + (eye.z - at.z) * Math.cos(g.yaw);
    return origin.distanceTo(eye) <= range && dot >= flatDistance(at, player) * Math.cos(55 * Math.PI / 180)
      && this.world.hasLineOfSight(origin, eye);
  }

  /**
   * He has the player: seen in range and walkable to, or not hidden from the waist down by
   * more than furniture. A head over a stall's door or partition is not enough.
   */
  private hasCaught(g: Guard, player: PlayerEye, standing: boolean): boolean {
    const gap = distanceOnFloor(g, player);
    const { near, far } = (standing ? g.stand : null) ?? { near: 0, far: 0 };
    const inRange = gap <= CATCH_RANGE_M ||
      (gap <= GUARD_CORNER_RANGE_M && near >= GUARD_CORNER_SECONDS - 1e-9) ||
      (gap <= GUARD_STANDOFF_RANGE_M && far >= GUARD_STANDOFF_SECONDS - 1e-9);
    if (!inRange || !this.sees(g, player, this.sightRange)) return false;
    return (gap <= CATCH_RANGE_M && this.isClear(g, player)) || this.inReach(g, player);
  }

  /**
   * Runs the clocks of a pursuer who stands as near as he can get; true while he does. They stop
   * while he has a way to go, or a door to wait for or plan round, and start over once he has
   * gone anywhere or lost sight of the player.
   */
  private stepStand(g: Guard, player: PlayerEye, held: boolean, dt: number): boolean {
    const gap = distanceOnFloor(g, player);
    const hasEyesOn = g.mode === 'pursuing' && gap <= GUARD_STANDOFF_RANGE_M &&
      this.sees(g, player, this.sightRange) && this.inReach(g, player);
    if (!hasEyesOn || (g.stand && distanceOnFloor(g, g.stand) > STAND_SHIFT_M)) g.stand = null;
    if (!hasEyesOn || held || g.moving || g.path.length > 0 || g.doorWait > 0 || g.doorsAvoided.size > 0) return false;
    g.stand ??= { ...placeOf(g), near: 0, far: 0 };
    g.stand.far += dt;
    g.stand.near = gap <= GUARD_CORNER_RANGE_M ? g.stand.near + dt : 0;
    return true;
  }

  /**
   * Nothing but furniture between them: he sees the player down to `reachY`. Up on something or
   * jumping, a head over a stall's door is not enough. Nor is a crack beside one that is shut.
   */
  private inReach(g: Guard, player: PlayerEye): boolean {
    return !this.doors?.inShutStall?.(player) && this.overlooks(bodyAt(g.steer, g), player, reachY(player));
  }

  hasLineOfSight(eye: THREE.Vector3, range = this.sightRange): boolean {
    const player = playerEye(eye);
    return this.guards.some(g => this.sees(g, player, range));
  }

  // Connect off-graph endpoints only through walkable segments. Cache the
  // resulting route so a guard between nodes never doubles back each frame.
  // An unreachable goal falls back to the reachable node closest to it.
  private route(g: Guard, goal: WaypointXZ | null): WaypointXZ[] {
    const byDistance = (point: WaypointXZ) => this.graph.map((_, i) => i)
      .sort((a, b) => nearness(point, this.graph[a]) - nearness(point, this.graph[b]));
    // Keep progress: while the node being walked to is still reachable, plan
    // from it rather than from the nearest node, usually the one just left.
    const heading = g.path.length ? this.graph.indexOf(g.path[0]) : -1;
    const start = heading >= 0 && this.canWalk(g, this.graph[heading], g)
      ? heading : this.preferClear(byDistance(g), i => [g, this.graph[i]], g);
    if (start === undefined) {
      // As near as he can get, he may see no node: he stays till the player has moved.
      if (goal && g.closedIn && distanceOnFloor(g, g.closedIn.at) < .05 && distanceOnFloor(goal, g.closedIn.goal) <= 1) return [];
      return (goal && this.closeInFromHere(g, goal)) ?? this.wayOut(g);
    }
    if (goal && distanceOnFloor(g, this.graph[start]) > .001 &&
        this.isClear(this.graph[start], goal)) {
      return this.joinDoorLine(g, [this.graph[start], goal]) ?? [this.graph[start]];
    }
    // On patrol upstairs he takes no short cut through the basement, from one stair to the other.
    const upstairs = !goal && !isOffMiddleFloor(this.graph[start]);
    // Nor through the Break Room to the staff hallway, unless he is after somebody: that would change who walks there.
    const goesRound = !goal || g.mode === 'visiting' || g.mode === 'patrolling';
    // On his way back to his round the basement's guard takes no short cut through a locked room.
    const keepsOut = (next: number, from: number) =>
      g.mode === 'patrolling' && goal !== null && isLockedRoomNode(this.graph[next]) && !isLockedRoomNode(this.graph[from]);
    const parent = new Map<number, number>([[start, -1]]);
    const swinging = new Set<number>();
    for (const current of parent.keys()) {
      for (const next of this.graph[current].neighbors ?? []) {
        if (next < 0 || next >= this.graph.length || parent.has(next) || (upstairs && isOffMiddleFloor(this.graph[next])) ||
          (goesRound && isBreakRoomShortCut(this.graph[next])) || keepsOut(next, current)) continue;
        const leg = [this.graph[current], this.graph[next]] as const;
        if (this.canWalk(...leg, g)) parent.set(next, current);
        else if (goal && this.swingingStairDoor(...leg, g)) {
          parent.set(next, current);
          swinging.add(next);
        }
      }
    }
    let end: number | undefined;
    let closer: WaypointXZ[] = [];
    if (goal) {
      const near = byDistance(goal).filter(i => parent.has(i));
      // On the player's heels, or on his way to where he last saw one he can't walk to. No
      // detour across the building then, for a clear line from its far end.
      const chasing = g.mode === 'pursuing' || (g.mode === 'investigating' && g.lostSight && !g.areaSearch);
      const reachable = chasing ? this.withoutDetours(near, goal, parent) : near;
      end = this.preferClear(chasing ? reachable.filter(i => distanceOnFloor(this.graph[i], goal) <= CLEAR_NODE_RANGE_M) : reachable,
        i => [this.graph[i], goal], g);
      if (end === undefined) {
        end = reachable[0];
        // After a player he can't walk to he goes on from there, or, if a wall is still
        // between them, from the nearest node that overlooks them.
        const via = chasing ? this.pointOnTheWay(g, goal) : null;
        if (via) return [via];
        const here = this.closeInFromHere(g, goal);
        if (here) return here;
        const round = chasing ? this.wayRound(reachable, goal) : null;
        if (round) {
          end = round.node;
          closer = [round.via];
        } else if (chasing && end !== undefined) {
          closer = this.closeIn(this.graph[end], goal);
          if (!this.overlooks(closer[closer.length - 1] ?? this.graph[end], goal, g.reachY)) {
            const view = this.closeInWithView(reachable, goal, g.reachY);
            if (view) {
              end = view.node;
              closer = view.closer;
            }
          }
        }
      }
    } else {
      // The food court and the tables above it share a patrol stop.
      // Split that stop's draw between the two floors so patrols elsewhere keep
      // their old frequency. Guards pass through the landings without idling there.
      const stops = new Map<string, number[]>();
      for (const i of parent.keys()) {
        const point = this.graph[i];
        if (i === start || point.passing || isLockedRoomNode(point) || isOffMiddleFloor(point) || stairAt(point)) continue;
        if (CASINO_STAIRS.some(s => [s.bottom, s.top, ...s.via].some(p => distanceOnFloor(point, p) < 1e-6))) continue;
        const { x, z } = point.over === undefined ? point : this.graph[point.over];
        const key = x + ',' + z;
        const levels = stops.get(key);
        if (levels) levels.push(i);
        else stops.set(key, [i]);
      }
      const draw = this.rng() * stops.size;
      const index = Math.min(stops.size - 1, Math.floor(draw));
      const levels = [...stops.values()][index];
      if (levels) end = levels[Math.min(levels.length - 1, Math.floor((draw - index) * levels.length))];
    }
    if (end === undefined) return [];
    const path: number[] = [];
    for (let i = end; i !== -1; i = parent.get(i)!) {
      path.unshift(i);
      const door = swinging.has(i) && this.swingingStairDoor(this.graph[parent.get(i)!], this.graph[i], g);
      if (door) {
        g.doorsOpened.set(door, g.doorWait);
        g.doorFirstOpen ??= g.doorWait;
      }
    }
    const route: WaypointXZ[] = [...path.map(i => this.graph[i]), ...closer];
    if (closer.length) g.wayBack = [this.graph[end], ...closer];
    g.closedIn = goal && closer.length ? { at: closer[closer.length - 1], goal: placeOf(goal) } : null;
    if (g.closedIn && distanceOnFloor(g, g.closedIn.at) < .05) return [];
    // Skip leading nodes when a later one is directly walkable from here.
    let first = route.length - 1;
    while (first > 0 && !this.isClear(g, route[first])) first--;
    const nodes = route.slice(first);
    const joined = this.joinDoorLine(g, nodes);
    if (joined) return joined;
    if (distanceOnFloor(g, nodes[0]) < .001) nodes.shift();
    return nodes;
  }

  /**
   * Without the nodes of the player's room he would only get to by going round to its other door: a
   * door's open leaf stands in the short way through the room. He goes in by the near door, and on
   * round the leaf from there; on the long way he would lose the player, come back, and go again.
   */
  private withoutDetours(reachable: number[], goal: WaypointXZ, parent: ReadonlyMap<number, number>): number[] {
    const area = areaAt(goal);
    if (!area) return reachable;
    const metres = (i: number): number => {
      let sum = 0;
      for (let from = parent.get(i)!; from !== -1; i = from, from = parent.get(i)!) sum += flatDistance(this.graph[from], this.graph[i]);
      return sum;
    };
    const walks = new Map(reachable.filter(i => areaAt(this.graph[i]) === area).map(i => [i, metres(i)]));
    const isDetour = (node: number, walk: number): boolean => {
      // The ways through the room to each of its nodes, as if no door stood open.
      const inside = new Map([[node, 0]]);
      for (const [current, sum] of inside) {
        const first = walks.get(current);
        if (first !== undefined && first + sum + DETOUR_M < walk) return true;
        for (const next of this.graph[current].neighbors ?? []) {
          if (!inside.has(next) && areaAt(this.graph[next]) === area) inside.set(next, sum + flatDistance(this.graph[current], this.graph[next]));
        }
      }
      return false;
    };
    return reachable.filter(i => !walks.has(i) || walks.get(i)! <= DETOUR_M || !isDetour(i, walks.get(i)!));
  }

  /** A search point he can walk straight to, and from there to the player: round an open door's leaf. */
  private pointOnTheWay(g: Guard, goal: WaypointXZ): WaypointXZ | null {
    const area = areaAt(goal);
    const points = this.searchAreas.find(({ id }) => id === area?.id)?.points ?? [];
    return points.find(p => !isAt(g, p) && this.isClear(g, p) && this.isClear(p, goal)) ?? null;
  }

  /** A node near the player with a spot beside them it can walk to, and they to them: round a table, say. */
  private wayRound(reachable: readonly number[], goal: WaypointXZ): { node: number; via: WaypointXZ } | null {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const via = shifted(goal, dx * WAY_ROUND_M, dz * WAY_ROUND_M);
      if (!this.isClear(via, goal)) continue;
      const node = reachable.slice(0, WAY_ROUND_NODES).find(i => this.isClear(this.graph[i], via));
      if (node !== undefined) return { node, via };
    }
    return null;
  }

  /** A guard standing at `from` sees over the furniture to the height `y` over the ground at `to`, with no wire between. */
  private overlooks(from: WaypointXZ, to: WaypointXZ, y: number): boolean {
    return floorsMeet(from, to) && this.world.canReach(
      new THREE.Vector3(from.x, eyeLevelAt(from), from.z), new THREE.Vector3(to.x, groundY(to) + y, to.z));
  }

  /**
   * On from the last node towards a player he can't walk to, up on a desk or in a corner behind
   * one: straight at them, then along whatever is in the way for as long as that brings him
   * nearer. Empty if he gets no nearer.
   */
  private closeIn(from: WaypointXZ, goal: WaypointXZ): WaypointXZ[] {
    const path: WaypointXZ[] = [];
    if (!floorsMeet(from, goal)) return path;
    let at: WaypointXZ = from;
    let step = CLOSE_IN_STEP_M;
    while (flatDistance(at, goal) > CLOSE_IN_STEP_M) {
      const gap = flatDistance(at, goal);
      const share = step / gap;
      const ahead = shifted(at, (goal.x - at.x) * share, (goal.z - at.z) * share);
      // The furniture stands square to the walls, so the ways along it are too.
      const next = [
        ahead,
        shifted(at, Math.sign(goal.x - at.x) * step, 0),
        shifted(at, 0, Math.sign(goal.z - at.z) * step),
      ].find(to => flatDistance(to, goal) < gap - 1e-3 && this.isClear(at, to));
      if (!next) {
        if (step < CLOSE_IN_STEP_M) break;
        step /= 4; // right up against it
        continue;
      }
      path.push(next);
      at = next;
    }
    return path;
  }

  /**
   * The nearest node that overlooks the player, and the way in from it to where he still sees them.
   * In the dark that takes going in to within sight, so one that ends short of it won't do.
   */
  private closeInWithView(reachable: readonly number[], goal: WaypointXZ, y: number): { node: number; closer: WaypointXZ[] } | null {
    for (const node of reachable) {
      const from = this.graph[node];
      if (distanceOnFloor(from, goal) > CLEAR_NODE_RANGE_M) return null;
      if (!this.overlooks(from, goal, y)) continue;
      const closer = this.closeIn(from, goal);
      // Too close under a stall or a cabinet he'd lose sight of a player on top.
      while (closer.length && !this.overlooks(closer[closer.length - 1], goal, y)) closer.pop();
      if (distanceOnFloor(closer[closer.length - 1] ?? from, goal) <= this.sightRange) return { node, closer };
    }
    return null;
  }

  /**
   * In one room with a player he sees and can't walk to, he goes straight for them if that gets him
   * near and leaves them in view: a detour could lose them behind the open door's leaf. Null if not.
   */
  private closeInFromHere(g: Guard, goal: WaypointXZ): WaypointXZ[] | null {
    const area = areaAt(goal);
    if (g.mode !== 'pursuing' || !area || areaAt(g) !== area) return null;
    const closer = this.closeIn(g, goal);
    const at = placeOf(closer[closer.length - 1] ?? g);
    if (distanceOnFloor(at, goal) > GUARD_CORNER_RANGE_M || !this.overlooks(at, goal, g.reachY)) return null;
    g.closedIn = { at, goal: placeOf(goal) };
    return closer;
  }

  /** The route from the first doorway on, if he can walk straight to the edge through it. */
  private joinDoorLine(g: Guard, nodes: readonly WaypointXZ[]): WaypointXZ[] | null {
    return joinDoorLine(g, nodes, (a, b) => this.isClear(a, b), (a, b) => this.canWalk(a, b, g));
  }

  /**
   * The first node whose leg no door is in the way of, else the first whose leg needs one
   * opened. Shut doors are for the graph's own edges, which meet them squarely: a guard who
   * opens one from an angle can end up where its leaf comes to rest, and never get off it.
   */
  private preferClear(nodes: number[], leg: (i: number) => [WaypointXZ, WaypointXZ], g: Guard): number | undefined {
    return nodes.find(i => this.isClear(...leg(i))) ?? nodes.find(i => this.canWalk(...leg(i), g));
  }

  /**
   * From a corner that no node can see, like the one behind the maintenance room's open door:
   * back the way he came, if he closed in on somebody there; or by a search point of the area
   * he can walk to that sees one; else he feels his way to one.
   */
  private wayOut(g: Guard): WaypointXZ[] {
    const back = g.wayBack.findIndex(p => this.isClear(g, p));
    if (back >= 0) return g.wayBack.slice(0, back + 1).reverse();
    const area = areaAt(g);
    const points = this.searchAreas.find(({ id }) => id === area?.id)?.points ?? [];
    const via = points.find(p => !isAt(g, p) && this.canWalk(g, p, g) &&
      this.graph.some(node => this.canWalk(p, node, g)));
    if (via) return [via];
    const clear = (a: WaypointXZ, b: WaypointXZ) => this.isClear(a, b);
    const seesNode = (a: WaypointXZ, b: WaypointXZ) => this.canWalk(a, b, g);
    const near = feelOutNear(g, this.graph, clear, seesNode);
    return near.length ? near : this.longWayOut(g, () => feelOutFar(g, this.graph, clear, seesNode));
  }

  /**
   * The long search is a heavy one, so only one guard makes it in a frame: the others find
   * nothing and plan again later. Where he stands still he goes by his last one for a while,
   * so one who finds no way can't take every turn from the rest.
   */
  private longWayOut(g: Guard, search: () => WaypointXZ[]): WaypointXZ[] {
    if (g.longSearch && this.clock < g.longSearch.until && isAt(g, g.longSearch.from)) return [...g.longSearch.way];
    if (this.longSearchMade) return [];
    this.longSearchMade = true;
    const way = search();
    // Everybody gets his turn before this one's next; the basement's own only counts where he may need one with the others.
    const turns = this.guards.filter(other => other.home === 0 || floorOf(other) === 0).length;
    g.longSearch = { from: placeOf(g), way, until: this.clock + (turns + 1) * PLAN_RETRY_SECONDS };
    return [...way];
  }

  /** Whether he can walk all the way there with the doors as they are, opening those he may. */
  private canReach(g: Guard, goal: WaypointXZ): boolean {
    if (this.canWalk(g, goal, g)) return true;
    const path = this.route(g, goal);
    return path.length > 0 && this.canWalk(path[path.length - 1], goal, g);
  }

  /** He steps clear of an open leaf resting against him, and plans on from there. */
  private stepOffLeaf(g: Guard, dt: number): boolean {
    const spot = spotOffLeaf(this.world, g);
    if (!spot) return false;
    const step = Math.min(1, GUARD_PATROL_SPEED_MPS * dt / flatDistance(g, spot));
    g.yaw = Math.atan2(spot.x - g.x, spot.z - g.z);
    walkTowards(g, spot, step);
    g.retry = 0;
    return true;
  }

  // Re-plan at once when a route is used up or its goal moves; only a failed
  // plan waits before retrying.
  private move(g: Guard, dt: number): void {
    if (g.mode === 'patrolling' && g.round && this.stepRound(g, g.round, dt)) return;
    const goal = this.goalOf(g);
    let direct = goal !== null && this.canWalk(g, goal, g);
    g.retry -= dt;
    if (goal && direct && !this.isClear(g, goal)) {
      // A shut door on the way: by the nodes on either side of it, if there are any. Else
      // straight at it, and no new plan for a while.
      if (g.path.length ? !g.pathGoal || distanceOnFloor(goal, g.pathGoal) > 1 : g.retry <= 0) {
        const path = this.route(g, goal);
        const last = path[path.length - 1];
        g.path = last && this.isClear(last, goal) ? path : [];
        g.pathGoal = placeOf(goal);
        g.retry = g.path.length ? 0 : PLAN_RETRY_SECONDS;
      }
      direct = !g.path.length;
    }
    if (direct) {
      g.path = [];
      g.pathGoal = null;
    } else {
      if (g.path.length && !this.canWalk(g, g.path[0], g)) g.path = [];
      const moved = !!goal && (!g.pathGoal || distanceOnFloor(goal, g.pathGoal) > 1);
      if (moved || (!g.path.length && g.retry <= 0)) {
        g.path = this.route(g, goal);
        g.pathGoal = goal && placeOf(goal);
        g.retry = g.path.length ? 0 : PLAN_RETRY_SECONDS;
      }
    }
    const next = direct ? goal : g.path[0];
    if (!next) {
      if (this.stepOffLeaf(g, dt)) return;
      if (g.mode === 'investigating') this.search(g, dt);
      if (g.mode === 'patrolling' && g.round && (g.round.stuck += dt) >= ROUND_STUCK_SECONDS) this.nextOfRound(g, g.round);
      // As near as he can get: he keeps his eyes on the player.
      if (g.mode === 'pursuing' && goal) g.yaw = Math.atan2(goal.x - g.x, goal.z - g.z);
      return;
    }
    const remaining = flatDistance(g, next);
    if (remaining < 1e-6) {
      // Standing on a route node: move on to the next one.
      walkTowards(g, next, 1);
      if (!direct) g.path.shift();
      else if (g.mode === 'investigating') this.search(g, dt);
      return;
    }
    // A guard walks to the desk and on his round; after the player he runs.
    const speed = goal && g.mode !== 'visiting' && g.mode !== 'patrolling' ? GUARD_CHASE_SPEED_MPS : GUARD_PATROL_SPEED_MPS;
    // An escort walks straight at the player only up to the follow distance.
    const travel = g.mode === 'escorting' && direct
      ? Math.max(0, remaining - ESCORT_FOLLOW_DISTANCE_M) : remaining;
    if (travel < 1e-9) {
      // Close enough: stand by and keep an eye on the player.
      g.yaw = Math.atan2(next.x - g.x, next.z - g.z);
      g.doorWait = 0;
      g.doorsOpened.clear();
      g.doorFirstOpen = null;
      return;
    }
    if (this.waitAtDoor(g, next, remaining, speed * dt, dt)) return;
    // Snap onto a node within float error so the route always advances.
    const step = dt * speed >= travel - 1e-9 ? travel / remaining : dt * speed / remaining;
    if (g.mode === 'pursuing' && goal) {
      // Eyes on the player from where his body stands, however far that is off the route.
      const at = bodyAt(g.steer, g);
      g.yaw = Math.atan2(goal.x - at.x, goal.z - at.z);
    } else {
      g.yaw = Math.atan2(next.x - g.x, next.z - g.z);
    }
    walkTowards(g, next, step);
    if (step === 1 && !direct) g.path.shift();
  }

  /**
   * A closed openable door ahead: stand still, open it after the pause, and
   * keep waiting (no extra pause) until its leaf has swung clear.
   */
  private waitAtDoor(g: Guard, next: WaypointXZ, remaining: number, stride: number, dt: number): boolean {
    const doors = this.doors;
    if (!doors) return false;
    const reach = Math.min(1, Math.max(GUARD_DOOR_LOOKAHEAD_M, stride) / remaining);
    const probe = shifted(g, (next.x - g.x) * reach, (next.z - g.z) * reach);
    const blocking = this.world.blockingDoors(g, probe).filter(id => this.passes(id, g, g));
    if (!blocking.length) {
      // The leaf he opened is still swinging farther along: clear enough to walk on, but the
      // door stays his until the whole leg is clear, or he would plan round it and turn back.
      if (g.doorsOpened.size && this.world.blockingDoors(g, next).some(id => g.doorsOpened.has(id))) return false;
      g.doorWait = 0;
      g.doorsOpened.clear();
      g.doorFirstOpen = null;
      return false;
    }
    g.yaw = Math.atan2(next.x - g.x, next.z - g.z);
    g.doorWait += dt;
    const pause = GUARD_DOOR_PAUSE_SECONDS - 1e-9;
    if (g.doorWait < pause) return true;
    // Open each blocking door once, and again after another pause if the
    // traffic rule has shut it meanwhile.
    for (const id of blocking) {
      const last = g.doorsOpened.get(id);
      if (last !== undefined && (doors.isOpen(id) || g.doorWait - last < pause)) continue;
      g.doorsOpened.set(id, g.doorWait);
      g.doorFirstOpen ??= g.doorWait;
      this.openDoor(id);
    }
    if (g.doorFirstOpen !== null &&
        g.doorWait - g.doorFirstOpen >= GUARD_DOOR_WAIT_CAP_SECONDS - 1e-9) {
      // Still blocked: give up on these doors for a while and re-plan from here.
      for (const id of blocking) g.doorsAvoided.set(id, GUARD_DOOR_AVOID_SECONDS);
      g.doorWait = 0;
      g.doorsOpened.clear();
      g.doorFirstOpen = null;
      g.path = [];
      g.pathGoal = null;
      g.retry = 0;
    }
    return true;
  }

  /**
   * V7: the one place where a round of the basement begins, and with that the last one ends: the
   * first at the start of a shift, and each one after when he is back at `BASEMENT_START`. A chase
   * or a call only breaks into a round: he comes back to the point he was going to.
   */
  private beginRound(g: Guard, number: number): void {
    const points = roundPoints(number, this.basementRng);
    g.round = { number, points, at: 0, look: 0, stuck: 0 };
    const crate = this.doors?.crates && crateForRound(WEST_CRATES, this.basementRng);
    g.roundCheck = crate ? { crate, at: points.reduce((best, p, i) =>
      flatDistance(p, crate) < flatDistance(points[best], crate) ? i : best, 0) } : undefined;
  }

  private nextOfRound(g: Guard, round: BasementRound): void {
    if (round.at + 1 === round.points.length) {
      this.beginRound(g, round.number + 1);
      return;
    }
    round.at++;
    round.look = round.stuck = 0;
  }

  /** Come to a point of his round he looks down the aisle there, if it says so, and then goes on to the next. True while he stands. */
  private stepRound(g: Guard, round: BasementRound, dt: number): boolean {
    const point = round.points[round.at];
    if (!isAt(g, point)) return false;
    if (g.roundCheck?.at === round.at) {
      const { crate } = g.roundCheck;
      g.roundCheck = undefined;
      if (!this.escortId && this.checkNext(g, [crate])) return true;
    }
    if (point.yaw !== undefined && round.look < ROUND_LOOK_SECONDS - 1e-9) {
      if (turnTo(g, point.yaw, dt)) round.look += dt;
      return true;
    }
    this.nextOfRound(g, round);
    return false;
  }

  /** The guards after a player on the stairs' side of the basement, who can get to him; not the one who waits at a head. */
  private huntersBelow(stair: StairSpec): Guard[] {
    return this.guards.filter(g => {
      const goal = g.lastKnownPlayerPos;
      return isLooking(g) && !g.stairPost && goal !== null && isBelow(goal) && stairsTo(goal).includes(stair) &&
        (g.path.length > 0 || floorsMeet(g, goal));
    });
  }

  /**
   * V7 (`mayWaitAtStairs`): of three or more guards after a player in the basement, whose ways out are all
   * stairs, one of those behind the first two, who doesn't see him, runs to the head of the stair
   * nearest to the player that no other of them is on or takes. He waits there until fewer than
   * two are left below, or the player is gone from there: then he goes after him too, if anybody does.
   */
  private stepStairPost(dt: number): void {
    const waiting = this.guards.find(g => g.stairPost);
    if (waiting) {
      if (this.huntersBelow(waiting.stairPost!.stair).length >= STAIR_POST_GUARDS - 1) return;
      const other = this.guards.find(g => g !== waiting && isLooking(g) && g.lastKnownPlayerPos);
      if (other) this.investigate(waiting, other.lastKnownPlayerPos!, null);
      else this.resumePatrol(waiting);
      return;
    }
    this.stairPostWait += dt;
    if (this.stairPostWait < STAIR_POST_CHECK_SECONDS) return;
    this.stairPostWait = 0;
    const lead = this.guards.find(g => g.mode === 'pursuing') ?? this.guards.find(g => isLooking(g) && g.lastKnownPlayerPos && isBelow(g.lastKnownPlayerPos));
    const player = lead?.lastKnownPlayerPos;
    if (!player || !isBelow(player)) return;
    const stairs = [...stairsTo(player)].sort((a, b) => flatDistance(player, a.bottom) - flatDistance(player, b.bottom));
    const hunters = stairs.length > 1 ? this.huntersBelow(stairs[0]) : [];
    if (hunters.length < STAIR_POST_GUARDS) return;
    // By the way each has yet to go. Those who see the player stay on him.
    const metres = (g: Guard) => [...g.path, g.lastKnownPlayerPos!].reduce(({ from, sum }, to) => ({ from: to, sum: sum + flatDistance(from, to) }), { from: g as XZ, sum: 0 }).sum;
    const free = hunters.map(g => ({ g, left: metres(g) })).sort((a, b) => a.left - b.left)
      .slice(STAIR_POST_GUARDS - 1).map(({ g }) => g).filter(g => g.mode === 'investigating');
    for (const stair of stairs) {
      const { at, yaw } = stairHead(stair);
      const taken = (by: Guard) => stairAt(by) === stair || by.path.some(p => stair.via.some(v => flatDistance(p, v) < 1e-6));
      for (const g of free.sort((a, b) => nearness(at, a) - nearness(at, b))) {
        if (hunters.some(other => other !== g && taken(other)) || !this.canReach(g, at)) continue;
        this.resumePatrol(g);
        g.mode = 'investigating';
        g.told = null;
        g.lostSight = false;
        g.lastKnownPlayerPos = at;
        g.stairPost = { stair, at, yaw };
        g.searchRemaining = GUARD_SEARCH_SECONDS;
        return;
      }
    }
    this.stairPostWait = -STAIR_POST_RETRY_SECONDS;
  }

  /** On to the area he has yet to search. False if there is none, or he can't reach it. */
  private searchMissedArea(g: Guard): boolean {
    const missed = g.missedArea;
    if (!missed || !this.beginAreaSearch(g, fromWayIn(missed.area, missed.seen), missed.seen)) return false;
    g.missedArea = null;
    g.path = [];
    g.pathGoal = null;
    return true;
  }

  /** Standing at his goal, or as near as he can get. */
  private search(g: Guard, dt: number): void {
    if (g.stairPost && isAt(g, g.stairPost.at)) {
      turnTo(g, g.stairPost.yaw, dt);
      return;
    }
    const { areaSearch } = g;
    if (areaSearch) {
      // At a point, stepAreaSearch has the clock. Short of it, the way has been shut: he
      // leaves that point out, or looks around right here if there is no other.
      if (isAt(g, areaSearch.points[areaSearch.at]) || this.nextPoint(g, areaSearch)) return;
      g.areaSearch = null;
      if (!areaSearch.begun) g.searchRemaining = GUARD_SEARCH_SECONDS;
    } else if (g.missedArea && (g.missedArea.retry -= dt) <= 0) {
      // By now the door may stand still.
      if (this.searchMissedArea(g)) return;
      g.missedArea.retry = PLAN_RETRY_SECONDS;
    }
    if (g.postYaw === null) {
      g.yaw += dt * GUARD_LOOK_TURN_RATE;
    } else {
      turnTo(g, g.postYaw, dt);
    }
    g.searchRemaining -= dt;
    if (g.searchRemaining <= 1e-6) this.resumePatrol(g);
  }

  /** With `crowd` (this frame's) the guards steer round everyone and wait their turn at doorways. */
  update(dt: number, eye: THREE.Vector3, wanted: boolean, crowd?: CrowdContext): void {
    this.remembering(() => this.updateAll(dt, eye, wanted, crowd));
  }

  private updateAll(dt: number, eye: THREE.Vector3, wanted: boolean, crowd?: CrowdContext): void {
    const player = playerEye(eye);
    this.distanceCache = null;
    this.sightingPlan = null;
    this.longSearchMade = false;
    // Only the wanted -> clean transition drops pursuit; reports about a
    // not-yet-flagged outfit still get investigated.
    if (this.wasWanted && !wanted) this.clearPursuit();
    this.wasWanted = wanted;
    // A catch freezes everyone until the escort begins (or pursuit clears);
    // during an escort guards keep moving, but nobody pursues or catches.
    const escorting = this.escortId !== null;
    if ((this.caught && !escorting) || dt <= 0) return;
    this.clock += dt;
    this.catchHold = this.catchHold - dt > 1e-9 ? this.catchHold - dt : 0;
    this.stepVisits(dt);
    // Nobody is after a player in a shut stall: whatever shows through a crack or over the door, they have lost him.
    const hidden = this.doors?.inShutStall?.(player) ?? false;
    if (!this.doors?.playerHidden?.()) this.tailedTo = player;
    const tailed = this.tailedTo ?? player;
    for (const g of this.guards) {
      const i = g.slot;
      for (const [id, left] of g.doorsAvoided) {
        if (left - dt <= 1e-9) g.doorsAvoided.delete(id);
        else g.doorsAvoided.set(id, left - dt);
      }
      const wasPursuing = g.mode === 'pursuing';
      const seesHim = !hidden && this.sees(g, player, this.sightRange);
      if (seesHim) g.seenAt = this.clock;
      if (g.mode === 'escorting') {
        g.lastKnownPlayerPos = placeOf(player);
      } else if (!escorting && wanted && seesHim) {
        if (g.mode !== 'pursuing') {
          g.path = [];
          g.retry = 0;
          g.check = undefined;
          g.mode = 'pursuing';
          g.areaSearch = null;
          g.missedArea = null;
          g.stairPost = null;
          g.postYaw = null;
          g.steer.asideLeft = 0; // no more standing aside
          this.onPursuit?.(g.id);
          this.walks?.clear(); // whoever is told may do something to a door
        }
        g.lastKnownPlayerPos = placeOf(player);
        g.reachY = reachY(player);
        g.told = null;
        g.trail.push({ ...placeOf(player), t: this.clock });
        while (this.clock - g.trail[0].t > SIGHT_TRAIL_SECONDS + 1e-9) g.trail.shift();
      } else if (g.mode === 'pursuing') {
        const { told } = g;
        const seen = g.lastKnownPlayerPos ?? g;
        const closingIn = g.closedIn !== null && distanceOnFloor(g.closedIn.goal, seen) <= 1 && !this.canWalk(g, seen, g);
        const heading = told ? told.heading : headingFromTrail(g.trail);
        this.investigate(g, seen, heading, !told && !heading);
        g.lostSight = !told && closingIn;
        if (!told && this.doors?.crates) {
          this.checkNext(g, cratesToSearch(seen, this.doors.crates(), g.home === -1 ? this.basementRng : this.rng,
            (from, crate) => this.crateDistance(crate, from)));
        }
      }
      // Noticed within reach, the player is caught there and then: his first step could lose them behind a door's leaf.
      if (!wasPursuing && g.mode === 'pursuing' && !this.catchesHeld() && this.hasCaught(g, player, false)) {
        this.catchPlayer(g);
        return;
      }
      const from = bodyAt(g.steer, g);
      const { x: fromX, z: fromZ } = g;
      // Before the hold, which looks at where he is heading.
      if (g.mode === 'tailing') this.aimTail(g, tailed);
      // Nothing holds a pursuer or an escort: not a turn, the player or an order to step
      // aside. A player on the move is soon too far from a held escort, and fails for it.
      const held = crowd !== undefined &&
        g.mode !== 'monitoring' && g.mode !== 'pursuing' && g.mode !== 'escorting' &&
        crowdHold(g.steer, this.steerInput(g), crowd, dt);
      if (!held) {
        if (g.mode === 'tailing') this.tail(g, dt, tailed);
        else if (g.mode === 'escorting' && this.escortHolds && !this.isClear(g, player)) this.standFacing(g, player);
        else if (g.mode !== 'monitoring') this.move(g, dt);
      } else if (g.mode === 'tailing') {
        const { x, z } = this.walkTarget(g) ?? tailed;
        g.yaw = Math.atan2(x - g.x, z - g.z);
      }
      if (g.check) {
        this.stepCrate(g, dt);
        if (this.caught) return;
      }
      if (g.areaSearch) this.stepAreaSearch(g, g.areaSearch, dt);
      g.moving = Math.hypot(g.x - fromX, g.z - fromZ) > 1e-6;
      if (g.mode === 'visiting' && this.desk && distanceOnFloor(g, this.desk) < 1e-3) this.sit(g, this.desk);
      if (g.mode === 'monitoring') {
        this.applySeatedPose(i, g);
      } else {
        if (crowd) stepSteer(g.steer, this.steerInput(g), crowd, dt);
        this.keepBodyOut(g);
        // Animate from the distance actually covered: sprinting guards stride
        // faster and wider, a guard spinning in place stands neutral.
        const at = bodyAt(g.steer, g);
        const { x, z } = at;
        const covered = Math.hypot(x - from.x, z - from.z) / dt;
        const speed = held && covered < SHUFFLE_SPEED_MPS ? 0 : covered;
        this.phases[i] += dt * walkPhaseRate(speed);
        applyWalkPose(this.rigs[i], this.phases[i], speed, x, z, groundY(at));
      }
      this.meshes[i].rotation.y = g.yaw;
      moveToFloor(this.meshes[i], bodyAt(g.steer, g));
      const standing = !escorting && this.stepStand(g, player, held, dt);
      if (!escorting && !this.catchesHeld() && g.mode === 'pursuing' && this.hasCaught(g, player, standing)) {
        this.catchPlayer(g);
        return;
      }
    }
    if (!escorting) this.stepStairPost(dt);
  }

  /** Walk to the accessible side, never to the solid centre of the box. */
  crateDistance(crate: XZ, from: XZ): number {
    // A stand can be just over a metre nearer than the box centre at either end.
    if (!floorsMeet(crate, from) || flatDistance(crate, from) > FOOTSTEP_RANGE_M + 2.5) return Infinity;
    if (crate === from) return 0;
    const ends = (p: XZ): readonly XZ[] => 'stand' in p && Array.isArray(p.stand) ? p.stand : [p];
    return Math.min(...ends(from).flatMap(a => ends(crate).map(b => this.pathDistance(a, b))));
  }

  isOpening(id: HideCrateId): boolean {
    return this.guards.some(g => g.check?.opening?.crateId === id);
  }

  watchCrate(id: HideCrateId, seenAt: XZ): void {
    const crate = this.doors?.crates?.().find(c => c.id === id);
    if (!crate) return;
    const eye = playerEye(new THREE.Vector3(seenAt.x, eyeLevelAt(seenAt), seenAt.z));
    for (const g of this.guards) if (this.sees(g, eye, this.sightRange)) g.seenAt = this.clock;
    const who = guardToOpen(this.near(), crate);
    const g = this.guards.find(g => g.id === who);
    if (g) this.checkNext(g, [crate]);
  }

  private checkNext(g: Guard, crates: HideCrate[]): boolean {
    while (crates.length) {
      const next = crates.shift()!;
      const crate = this.doors?.crates?.().find(c => c.id === next.id);
      if (!crate) continue;
      if (this.guards.some(other => other !== g && other.check?.id === crate.id)) continue;
      const at = [...crate.stand].sort((a, b) => flatDistance(g, a) - flatDistance(g, b))
        .find(p => this.canReach(g, p));
      if (!at || !this.send(g.id, { ...at, yaw: Math.atan2(crate.x - at.x, crate.z - at.z) }, 4)) continue;
      g.check = { id: crate.id, rest: crates };
      return true;
    }
    return false;
  }

  private stepCrate(g: Guard, dt: number): void {
    const check = g.check!;
    const { id, rest } = check;
    if (this.doors?.crates?.().some(c => c.id === id)) {
      if (!g.lastKnownPlayerPos || !isAt(g, g.lastKnownPlayerPos)) return;
      const event = (check.opening ??= new CrateOpening(id, g.id)).step(dt);
      if (event === 'knock') this.doors.knock?.(id);
      if (event !== 'lid') return;
      this.doors.openLid?.(id, g.id);
      if (this.caught || g.check !== check) return;
    }
    if (!this.checkNext(g, rest)) this.resumePatrol(g);
  }

  sawHimLeave(id: HideCrateId, player: XZ): void {
    for (const g of this.guards) if (g.check?.opening?.crateId === id) {
      g.yaw = Math.atan2(player.x - g.x, player.z - g.z);
      g.seenAt = this.clock;
      this.resumePatrol(g);
      if (this.wasWanted) this.investigate(g, player, null);
    }
  }

  foundInCrate(id: string, player: XZ): void {
    const g = this.guards.find(guard => guard.id === id);
    if (!g) return;
    if (!this.catchesHeld()) {
      this.catchPlayer(g);
      return;
    }
    this.resumePatrol(g);
    g.mode = 'pursuing';
    g.seenAt = this.clock;
    g.lastKnownPlayerPos = placeOf(player);
    g.told = null;
    g.trail = [{ ...placeOf(player), t: this.clock }];
  }

  private catchPlayer(g: Guard): void {
    this.caught = true;
    this.onCatchPlayer(g.id);
  }

  /**
   * The desk schedule (V3C2 §3.1): on 'send' the nearest patrolling guard by
   * walking distance heads for the desk, on 'release' he patrols again.
   * Pursuit, an investigation or an escort cuts the visit short, as does a
   * walk that takes too long.
   */
  private stepVisits(dt: number): void {
    const desk = this.desk;
    if (!desk) return;
    let visitor = this.guards.find(g => g.id === this.visitorId) ?? null;
    if (visitor?.mode === 'visiting') this.visitWalk += dt;
    if (visitor && (visitor.mode !== 'visiting' && visitor.mode !== 'monitoring' ||
        this.visitWalk > VISIT_WALK_LIMIT_SECONDS)) {
      if (visitor.mode === 'visiting') this.resumePatrol(visitor);
      this.visits.abort();
      this.visitorId = null;
      visitor = null;
    }
    const event = this.visits.step(dt, visitor?.mode === 'monitoring');
    if (event === 'release' && visitor) {
      this.resumePatrol(visitor);
      this.visitorId = null;
    } else if (event === 'send') {
      let best: Guard | null = null;
      let bestDistance = Infinity;
      for (const g of this.guards) {
        // Never the tail or the escort: only a guard out on patrol, and none from downstairs.
        if (g.mode !== 'patrolling' || g.home !== 0) continue;
        const walk = this.pathDistance(g, desk);
        if (walk < bestDistance) {
          best = g;
          bestDistance = walk;
        }
      }
      if (!best) {
        this.visits.abort();
        return;
      }
      this.resumePatrol(best);
      best.mode = 'visiting';
      this.visitorId = best.id;
      this.visitWalk = 0;
    }
  }

  /** Seated at the desk, facing the monitors. */
  private sit(g: Guard, desk: SecurityDesk): void {
    g.mode = 'monitoring';
    g.x = desk.x;
    g.z = desk.z;
    g.floor = floorOf(desk);
    g.yaw = desk.yaw;
    g.path = [];
    g.pathGoal = null;
    g.steer = createSteerState(desk.x, desk.z);
  }

  private applySeatedPose(slot: number, g: Guard): void {
    const rig = this.rigs[slot];
    rig.root.position.set(g.x, groundY(g) + COUCH_POSE.y, g.z);
    for (const leg of [rig.leftLeg, rig.rightLeg]) if (leg) leg.rotation.x = COUCH_POSE.leg;
    for (const arm of [rig.leftArm, rig.rightArm]) if (arm) arm.rotation.x = COUCH_POSE.arm;
  }

  /**
   * The tail (V3C2 §3.4): more than 6 m behind, he runs after the player
   * through any door a guard opens until within 4.5 m, then stands and
   * watches. He never stops in a doorway or a stall front the player may
   * need: there he walks on while at least 3 m off, and otherwise backs out.
   * A closed stall is never a door he opens, so he waits outside it.
   */
  private tail(g: Guard, dt: number, player: PlayerEye): void {
    if (g.closing) {
      this.move(g, dt);
      return;
    }
    if (this.doors?.inDoorway?.(g)) this.backAway(g, dt, player);
    g.yaw = Math.atan2(player.x - g.x, player.z - g.z);
  }

  /**
   * Holding a player he can't walk straight to, up on furniture or behind it: he came as near as
   * he could to catch them, so he stays there. Going nowhere, he takes no turn at a doorway.
   */
  private standFacing(g: Guard, player: PlayerEye): void {
    const at = bodyAt(g.steer, g);
    g.yaw = Math.atan2(player.x - at.x, player.z - at.z);
    g.lastKnownPlayerPos = null;
    g.path = [];
    g.pathGoal = null;
  }

  /** Whether the tail closes in or stands, and where the player is now. */
  private aimTail(g: Guard, player: PlayerEye): void {
    const [near, far] = TAIL_DISTANCE_M;
    const gap = distanceOnFloor(g, player);
    const inDoorway = this.doors?.inDoorway?.(g) ?? false;
    if (gap > far + 1e-9) g.closing = true;
    else if (g.closing && (gap < near || (gap <= TAIL_STOP_M && !inDoorway))) g.closing = false;
    if (g.closing) {
      g.lastKnownPlayerPos = placeOf(player);
      return;
    }
    g.lastKnownPlayerPos = null;
    g.path = [];
    g.pathGoal = null;
    g.doorWait = 0;
    g.doorsOpened.clear();
    g.doorFirstOpen = null;
  }

  /** One walking step away from the player: straight back, else turned up to 90° off. */
  private backAway(g: Guard, dt: number, player: PlayerEye): void {
    const away = Math.atan2(g.x - player.x, g.z - player.z);
    const stride = GUARD_PATROL_SPEED_MPS * dt;
    for (const turn of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2]) {
      const next = shifted(g, Math.sin(away + turn) * stride, Math.cos(away + turn) * stride);
      if (!this.isClear(g, next)) continue;
      walkTowards(g, next, 1);
      return;
    }
  }

  dispose(): void {
    // Mirrored body parts share geometry, so dispose each resource once.
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        geometries.add(child.geometry);
        for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
          materials.add(material);
        }
      });
    }
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    this.meshes.length = this.guards.length = this.rigs.length = this.phases.length = 0;
  }
}
