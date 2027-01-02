import * as THREE from 'three';
import { BYSTANDER_WITNESS_M } from '../sim/config';
import type { AssetRegistry } from './assets';
import { applyWalkPose, findRig, walkPhaseRate, type CharacterRig } from './characterRig';
import { PLAYER_CLEARANCE_M, bodyAt, walksIntoPlayer, type CrowdBody, type CrowdContext, type XZ } from './crowd';
import { DOOR_SPECS, doorSpec } from './doorRegistry';
import { DOOR_LINE_M, DOORWAY_EDGE_M, feelOut, joinDoorLine, leavesAgainst, nearestOnLeg, spotOffLeaf } from './doorWalk';
import { CASINO_STAIRS, STAIRS, distanceOnFloor, flatDistance, floorOf, groundY, inRect, shifted, stairAt } from './floors';
import { moveToFloor } from './floorView';
import type { DoorInteractableId, InteractableManager } from './interactables';
import { planRoute } from './navPlan';
import { COUCH_POSE, SHUFFLE_SPEED_MPS, witnesses, type WaypointXZ } from './npcs';
import { pocketInReach } from './pocketTarget';
import { ReportMarkers } from './reportMarker';
import type { GuardDoorControl } from './securityGuards';
import {
  WorkerBrain,
  workerBody,
  walkSpeed,
  workerCount,
  type PriorityRepair,
  type WorkerAgent,
  type WorkerEvent,
  type WorkerJobOptions,
  type WorkerNav,
  type WorkerProp,
  type WorkerSite,
  type WorkerSites,
} from './workerBrain';

/** The maintenance workers in the arcade: their meshes, props, doors and eyes. `WorkerBrain` decides what they do. */

/** How far ahead a walking worker looks for a shut door. */
const DOOR_LOOKAHEAD_M = 1.0;
/** An opened leaf is at rest by then. Until it is, he doesn't plan round it. */
const DOOR_SWING_SECONDS = 0.7;
/** A leg this near a doorway's middle meets its shut leaf; any farther off, the leaf it meets is still swinging home. */
const SHUT_LEAF_REACH_M = 1.1;
/** The ring of points a way round the player goes by, and how far off the next node from it may be. */
const WAY_ROUND = { points: 12, radius: PLAYER_CLEARANCE_M + 0.05, node: 8 };
const EPS = 1e-6;

/** In the basement or on the way down to it, from the inside of the stairs' doors on. */
const isBelow = (p: XZ): boolean =>
  floorOf(p) === -1 || stairAt(p, STAIRS) !== null || STAIRS.some(({ well }) => well !== undefined && inRect(p, well.head));

// Don't raycast into a stair branch unless a job or a report needs it.
const isAbove = (p: XZ): boolean => floorOf(p) === 1 || stairAt(p, CASINO_STAIRS) !== null ||
  CASINO_STAIRS.some(({ bottom }) => p.x === bottom.x && p.z === bottom.z);

export function workerRouteFilter(from: XZ, to: XZ) {
  const below = isBelow(from) || isBelow(to);
  const above = isAbove(from) || isAbove(to);
  return (p: XZ) => (below || !isBelow(p)) && (above || !isAbove(p));
}

/**
 * Walks over the worker graph, and the doors on the way. A shut door is met along the nav edge
 * through it, and an open leaf is a wall: opened from an angle, it can come to rest against him.
 */
export class WorkerDoorNav implements WorkerNav {
  private readonly nodes: ReadonlySet<XZ>;
  /** Seconds each open door has stood open. */
  private readonly openFor = new Map<DoorInteractableId, number>();
  /** The player, while a way round them is planned. */
  private avoid: XZ | null = null;

  constructor(
    private readonly graph: readonly WaypointXZ[],
    private readonly world: InteractableManager,
    private readonly doors: GuardDoorControl,
  ) {
    this.nodes = new Set(graph);
  }

  /** Before each step of the brain. */
  tick(dt: number): void {
    for (const { id, access } of DOOR_SPECS) {
      if (access !== 'stall') this.openFor.set(id, this.doors.isOpen(id) ? (this.openFor.get(id) ?? Infinity) + dt : 0);
    }
  }

  route(from: XZ, to: XZ, player?: XZ): XZ[] | null {
    if (!player) return this.findRoute(from, to);
    this.avoid = player;
    try {
      return this.findRoute(from, to);
    } finally {
      this.avoid = null;
    }
  }

  private findRoute(from: XZ, to: XZ): XZ[] | null {
    const lead: XZ[] = [];
    let start = from;
    if (leavesAgainst(this.world, from).some((id) => this.opens(id) || !this.passes(id))) {
      const spot = spotOffLeaf(this.world, from);
      if (spot) lead.push(start = spot);
    }
    let rest = this.plan(start, to);
    if (!rest && !this.graph.some((node) => this.canWalk(start, node))) {
      // A corner no node sees, like the one behind the maintenance room's open door.
      const way = feelOut(start, this.graph, this.canWalk, this.canWalk);
      if (!way.length) return null;
      lead.push(...way);
      start = way[way.length - 1];
      rest = this.plan(start, to);
    }
    return rest && [...lead, ...(joinDoorLine(start, rest, this.canWalk, this.canWalkOpening) ?? rest)];
  }

  doorAhead(from: XZ, to: XZ): boolean {
    const reach = Math.min(1, DOOR_LOOKAHEAD_M / flatDistance(from, to));
    const probe = shifted(from, (to.x - from.x) * reach, (to.z - from.z) * reach);
    let wait = false;
    for (const id of this.world.blockingDoors(from, probe)) {
      const shut = this.opens(id);
      if (this.onDoorLine(id, from, to)) {
        // The leaf he opens here swings clear of his line, so he walks on at once.
        if (!shut) continue;
        this.doors.open(id);
      } else if (shut ? leavesAgainst(this.world, from).includes(id) : !this.swinging(id)) {
        continue; // he is stepping off it, or it stands open: `clear` has judged it
      }
      // Off the line a leaf on the move, somebody else's or one falling shut, may cross his way.
      wait = true;
    }
    return wait;
  }

  clear(from: XZ, to: XZ): boolean {
    const inTheWay = this.world.blockingDoors(from, to).filter((id) =>
      !this.passes(id) || (this.opens(id) && this.meetsShut(id, from, to) && !this.onDoorLine(id, from, to)));
    if (!inTheWay.length) return true;
    // He is stepping off a leaf that rests against him.
    const against = leavesAgainst(this.world, from);
    const feel = (p: XZ) => new THREE.Vector3(p.x, groundY(p) + .85, p.z);
    return inTheWay.every((id) => against.includes(id)) && this.world.hasLineOfSight(feel(from), feel(to));
  }

  private plan(from: XZ, to: XZ): XZ[] | null {
    const graph = this.avoid ? [...this.graph, ...this.ringRound(this.avoid)] : this.graph;
    // He goes down for something to do there, never to come up by the other stairs.
    const allowed = workerRouteFilter(from, to);
    return planRoute(graph, from, to, (a, b) => allowed(a) && allowed(b) &&
      (this.nodes.has(a) && this.nodes.has(b) ? this.canWalkOpening(a, b) : this.canWalk(a, b)));
  }

  /** Points round the player, each joined to the next and to the nodes near by. */
  private ringRound(player: XZ): WaypointXZ[] {
    const { points, radius, node: nodeRange } = WAY_ROUND;
    const near = this.graph.flatMap((node, i) => (distanceOnFloor(node, player) <= nodeRange ? [i] : []));
    return Array.from({ length: points }, (_, i) => {
      const angle = (2 * Math.PI * i) / points;
      const [before, after] = [(i + points - 1) % points, (i + 1) % points];
      return {
        ...shifted(player, Math.sin(angle) * radius, Math.cos(angle) * radius),
        neighbors: [this.graph.length + before, this.graph.length + after, ...near],
      };
    });
  }

  /** A shut door he may open. */
  private opens(id: DoorInteractableId): boolean {
    return this.doors.canOpen(id) && !this.doors.isOpen(id);
  }

  /** A door that opened just now, whoever did it. */
  private swinging(id: DoorInteractableId): boolean {
    return this.doors.isOpen(id) && (this.openFor.get(id) ?? Infinity) < DOOR_SWING_SECONDS;
  }

  /** For planning: a door he may open, unless its leaf has come to rest open. `doorAhead` waits for one still swinging. */
  private passes(id: DoorInteractableId): boolean {
    return this.doors.canOpen(id) && (!this.doors.isOpen(id) || this.swinging(id));
  }

  /** Whether the leg goes to the doorway, not just past a leaf on its way home. */
  private meetsShut(id: DoorInteractableId, from: XZ, to: XZ): boolean {
    const doorway = doorSpec(id)?.doorway;
    return !!doorway && distanceOnFloor(doorway, nearestOnLeg(doorway, from, to)) <= SHUT_LEAF_REACH_M;
  }

  /** With the doors as they are. */
  private readonly canWalk = (from: XZ, to: XZ): boolean => !this.blocked(from, to) &&
    this.world.canWalk(from, to, (id) => this.opens(id) && !this.meetsShut(id, from, to));

  /** Opening the doors he may. */
  private readonly canWalkOpening = (from: XZ, to: XZ): boolean => !this.blocked(from, to) &&
    this.world.canWalk(from, to, (id) => this.passes(id));

  /** By the player he is to go round. */
  private blocked(from: XZ, to: XZ): boolean {
    return this.avoid !== null && walksIntoPlayer(this.avoid, from, to);
  }

  /** Whether he walks along the nav edge through the doorway, to its end. */
  private onDoorLine(id: DoorInteractableId, from: XZ, to: XZ): boolean {
    const doorway = doorSpec(id)?.doorway;
    return !!doorway && this.graph.some((node) => distanceOnFloor(node, to) <= EPS && (node.neighbors ?? []).some((i) =>
      distanceOnFloor(doorway, nearestOnLeg(doorway, this.graph[i], node)) <= DOORWAY_EDGE_M &&
      distanceOnFloor(from, nearestOnLeg(from, this.graph[i], node)) <= DOOR_LINE_M + EPS));
  }
}

/** The end of the forearm, from the shoulder. */
const HAND_Y = -0.5;
const WORK_ARM = -0.6;

/** One of each prop, hanging from the right hand. Workers get clones, which share geometry and materials. */
function buildWorkerProps(): Record<WorkerProp, THREE.Object3D> {
  const mesh = (geometry: THREE.BufferGeometry, color: number, roughness: number) =>
    new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness }));

  const toolkit = mesh(new THREE.BoxGeometry(0.3, 0.12, 0.15), 0xc62828, 0.5);
  toolkit.position.set(0.02, HAND_Y - 0.07, 0);
  toolkit.rotation.y = Math.PI / 2;

  const bag = mesh(new THREE.SphereGeometry(0.2, 12, 10), 0x111114, 0.6);
  bag.position.set(0.13, HAND_Y - 0.18, 0);

  const crate = mesh(new THREE.BoxGeometry(0.4, 0.25, 0.3), 0x2e6da4, 0.7);
  crate.position.set(0.14, HAND_Y - 0.12, 0.05);
  crate.rotation.y = Math.PI / 2;

  // The hand grips the 1.2 m stick at its origin; the head hangs just off the floor.
  const mop = new THREE.Group();
  const stick = mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.2, 8), 0xb08a55, 0.7);
  stick.position.y = -0.06;
  const head = mesh(new THREE.BoxGeometry(0.28, 0.05, 0.12), 0xdfe3e6, 0.95);
  head.position.y = -0.655;
  mop.add(stick, head);

  const props = { toolkit, trash_bag: bag, crate, mop };
  for (const [name, prop] of Object.entries(props)) prop.name = `worker_${name}`;
  return props;
}

/** The mop at work: upright, its head on the floor in front of him. Else it hangs from the hand. */
const MOP_WORK_Y = -0.61;

interface Figure {
  rig: CharacterRig;
  props: Record<WorkerProp, THREE.Object3D>;
  phase: number;
  /** Where the body stood after the last pose, and the route under it. */
  x: number;
  z: number;
  routeX: number;
  routeZ: number;
}

export class WorkerManager {
  private readonly brain: WorkerBrain;
  private readonly nav: WorkerDoorNav;
  private readonly markers = new ReportMarkers();

  private constructor(
    private readonly figures: Figure[],
    graph: readonly WaypointXZ[],
    world: InteractableManager,
    doors: GuardDoorControl,
    rng: () => number,
  ) {
    this.brain = new WorkerBrain(rng);
    this.nav = new WorkerDoorNav(graph, world, doors);
  }

  /** Nobody is on duty before the first `reset`. */
  static async create(
    scene: THREE.Object3D, assets: AssetRegistry, graph: readonly WaypointXZ[], world: InteractableManager,
    doors: GuardDoorControl, rng: () => number = () => Math.random(),
  ): Promise<WorkerManager> {
    const meshes = await Promise.all(Array.from({ length: workerCount(Infinity) },
      () => assets.instantiate('maintenance_worker_npc')));
    const templates = buildWorkerProps();
    const figures = meshes.map((mesh): Figure => {
      mesh.visible = false;
      const rig = findRig(mesh);
      const hold = (prop: WorkerProp) => {
        const held = templates[prop].clone();
        held.visible = false;
        (rig.rightArm ?? mesh).add(held);
        return held;
      };
      const props = { toolkit: hold('toolkit'), trash_bag: hold('trash_bag'), crate: hold('crate'), mop: hold('mop') };
      return { rig, props, phase: 0, x: 0, z: 0, routeX: 0, routeZ: 0 };
    });
    scene.add(...meshes);
    return new WorkerManager(figures, graph, world, doors, rng);
  }

  /** A shift's workers on their seats: two, or three from shift 5. Whatever they were doing is dropped. */
  reset(shift: number, sites: WorkerSites): void {
    this.brain.reset(workerCount(shift), sites);
    this.figures.forEach((figure, i) => {
      const w = this.brain.getAgents()[i];
      figure.rig.root.visible = w !== undefined;
      figure.phase = 0;
      if (!w) return;
      this.place(figure, w);
      this.pose(figure, w, 0);
    });
    this.markReporters();
  }

  /** With `crowd` (this frame's) the workers steer round everyone and wait their turn at doorways. */
  update(dt: number, options: WorkerJobOptions, crowd?: CrowdContext): WorkerEvent[] {
    if (dt <= 0) return [];
    this.nav.tick(dt);
    const events = this.brain.step(dt, options, this.nav, crowd);
    this.brain.getAgents().forEach((w, i) => this.pose(this.figures[i], w, dt));
    this.markReporters();
    return events;
  }

  fetchTrolley(at: WorkerSite) { return this.brain.fetchTrolley(at, this.nav); }
  trolleyStatus(id: string) { return this.brain.trolleyStatus(id); }
  pushTrolley(id: string, at: WorkerSite) { this.brain.pushTrolley(id, at); }
  releaseTrolley(id: string) { this.brain.releaseTrolley(id); }

  /** The workers on their routes. Their bodies may stand up to a step beside them: see `getBodies`. */
  getAgents(): readonly Readonly<WorkerAgent>[] {
    return this.brain.getAgents();
  }

  getAgent(id: string): Readonly<WorkerAgent> | null {
    return this.brain.getAgents().find((w) => w.id === id) ?? null;
  }

  /** Every worker as the crowd sees him. While they are not `live` (paused) each just stands there and takes no turn. */
  getBodies(live = true): CrowdBody[] {
    return this.brain.getAgents().map((w) => (live ? workerBody(w) : { ...workerBody(w), heading: null }));
  }

  /** Returns the id of the first worker who can see `eye` within `rangeM`, or null. A reporter already has a report in flight. */
  findWitness(eye: THREE.Vector3, world: InteractableManager, excludeId?: string,
    rangeM = BYSTANDER_WITNESS_M): string | null {
    return this.brain.getAgents().find((w) => w.id !== excludeId && w.mode !== 'reporting' &&
      witnesses(bodyAt(w.steer, w), w.yaw, eye, world, rangeM))?.id ?? null;
  }

  hasWitness(eye: THREE.Vector3, world: InteractableManager, excludeId?: string,
    rangeM = BYSTANDER_WITNESS_M): boolean {
    return this.findWitness(eye, world, excludeId, rangeM) !== null;
  }

  /** The worker the player could pickpocket: anyone but one on his way to report something. */
  findPickpocketTarget(eye: THREE.Vector3, forward: THREE.Vector3, world: InteractableManager,
    isEmpty?: (id: string) => boolean): { id: string; distance: number } | null {
    const people = this.brain.getAgents().filter((w) => w.mode !== 'reporting')
      .map((w) => ({ id: w.id, at: bodyAt(w.steer, w), yaw: w.yaw }));
    return pocketInReach(people, eye, forward, world, isEmpty);
  }

  turnToward(id: string, eye: Pick<XZ, 'x' | 'z'>): void {
    this.brain.turnToward(id, eye);
  }

  startReport(id: string, target: XZ): boolean {
    const started = this.brain.startReport(id, target);
    this.markReporters();
    return started;
  }

  endReport(id: string): void {
    this.brain.endReport(id);
    this.markReporters();
  }

  cancelReport(id: string): void {
    this.brain.cancelReport(id);
    this.markReporters();
  }

  reportWalkDone(id: string): boolean {
    return this.brain.reportWalkDone(id);
  }

  /** The nearest free worker goes to `repair.spot` before anything else; `onDone` runs when he has finished there. */
  requestPriorityRepair(repair: PriorityRepair): void {
    this.brain.requestPriorityRepair(repair);
  }

  cancelPriorityRepair(id: string): void {
    this.brain.cancelPriorityRepair(id);
  }

  priorityRepairStatus(id: string): 'queued' | 'walking' | 'working' | null {
    return this.brain.priorityRepairStatus(id);
  }

  /** The customers' "!" over each worker on his way to report. */
  private markReporters(): void {
    const agents = this.brain.getAgents();
    this.figures.forEach(({ rig }, i) => this.markers.show(rig.root, agents[i]?.mode === 'reporting'));
  }

  private place(figure: Figure, w: Readonly<WorkerAgent>): void {
    figure.x = w.x + w.steer.ox;
    figure.z = w.z + w.steer.oz;
    figure.routeX = w.x;
    figure.routeZ = w.z;
  }

  /** Seated, at work, or on his feet, striding by the distance his body covered in `dt`. */
  private pose(figure: Figure, w: Readonly<WorkerAgent>, dt: number): void {
    const { rig, props } = figure;
    const covered = dt > 0 ? Math.hypot(w.x + w.steer.ox - figure.x, w.z + w.steer.oz - figure.z) / dt : 0;
    const walked = Math.abs(w.x - figure.routeX) + Math.abs(w.z - figure.routeZ) > EPS;
    this.place(figure, w);
    const ground = groundY(bodyAt(w.steer, w));
    const pushing = w.mode === 'working' && w.job?.kind === 'trolley';
    const working = w.mode === 'working' && !pushing;
    if (w.seated || working) {
      rig.root.position.set(figure.x, ground + (w.seated ? COUCH_POSE.y : 0), figure.z);
      const leg = w.seated ? COUCH_POSE.leg : 0;
      const arm = w.seated ? COUCH_POSE.arm : WORK_ARM;
      if (rig.leftLeg) rig.leftLeg.rotation.x = leg;
      if (rig.rightLeg) rig.rightLeg.rotation.x = leg;
      if (rig.leftArm) rig.leftArm.rotation.x = arm;
      if (rig.rightArm) rig.rightArm.rotation.x = arm;
    } else {
      // A shuffle of the crowd's is no stride, and getting up from the bench is no sprint.
      const speed = walked || covered >= SHUFFLE_SPEED_MPS ? Math.min(covered, walkSpeed(w)) : 0;
      figure.phase += dt * walkPhaseRate(speed);
      applyWalkPose(rig, figure.phase, speed, figure.x, figure.z, ground);
    }
    if (pushing) {
      if (rig.leftArm) rig.leftArm.rotation.x = -1.15;
      if (rig.rightArm) rig.rightArm.rotation.x = -1.15;
    }
    rig.root.rotation.y = w.yaw;
    moveToFloor(rig.root, bodyAt(w.steer, w));
    const held = w.seated ? null : w.prop;
    props.toolkit.visible = held === 'toolkit';
    props.trash_bag.visible = held === 'trash_bag';
    props.crate.visible = held === 'crate';
    props.mop.visible = held === 'mop';
    props.mop.position.y = working ? MOP_WORK_Y : HAND_Y;
    props.mop.rotation.x = working ? -WORK_ARM : 0;
  }

  dispose(): void {
    // The props, and each body's mirrored parts, share theirs: once each.
    const resources = new Set<THREE.BufferGeometry | THREE.Material>();
    for (const { rig: { root } } of this.figures) {
      root.removeFromParent();
      root.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        resources.add(child.geometry);
        for (const material of Array.isArray(child.material) ? child.material : [child.material]) resources.add(material);
      });
    }
    for (const resource of resources) resource.dispose();
    this.markers.dispose();
    this.figures.length = 0;
    this.brain.reset(0, NO_SITES);
  }
}

const NO_SITES: WorkerSites = {
  cabinets: [], bins: [], vending: [], spills: [], restSeats: [],
  fridge: { x: 0, z: 0, yaw: 0 }, disposal: { x: 0, z: 0, yaw: 0 },
};
