import {
  CROWD_BODY_RADIUS_M,
  CrowdGrid,
  GHOST_RELEASE_M,
  PlayerBlockTracker,
  TurnTaking,
  pursuitStepAsides,
  type Chokepoint,
  type CrowdBody,
  type CrowdContext,
  type PlayerMoveSample,
  type StaticObstacleGrid,
  type XZ,
} from './crowd';
import { distanceOnFloor, flatDistance, floorsMeet, groundY } from './floors';
import { PLAYER_RADIUS_M, type AgentBody, type PhysicsWorld } from './physics';

/** One person's capsule. */
interface Agent {
  readonly body: AgentBody;
  x: number;
  z: number;
  /** The ground under it. */
  y: number;
  /** Whether it stopped the player after the last sync. */
  solid: boolean;
  /** The last sync that placed it. */
  seen: number;
}

const EPS = 1e-6;
/**
 * The most a body moves on foot: a chasing guard (6 m/s) stepping aside (1.6 m/s), with a
 * little over. A longer move is a snap: into a seat, a stall, or a new shift's place.
 */
const FASTEST_MPS = 8;
const SNAP_SLACK_M = 0.01;
/** Closer than this, the capsules overlap. The controller stops the player 0.05 m before it. */
const OVERLAP_M = CROWD_BODY_RADIUS_M + PLAYER_RADIUS_M;

/**
 * Runs the crowd's frame: `beginFrame` before the managers move their people,
 * `syncBodies` after. One capsule per id, and none ever turns solid on top of
 * the player.
 */
export class People {
  private readonly grid = new CrowdGrid();
  private readonly turns: TurnTaking;
  private readonly blocks = new PlayerBlockTracker();
  private readonly agents = new Map<string, Agent>();
  /** The tracker's own set: bodies the player was stuck on. */
  private ghosts: ReadonlySet<string> = new Set();
  private syncs = 0;
  /** How long people moved for in this frame, from `beginFrame`. */
  private moveDt = 0;
  /** What the context hands out, refilled each frame. */
  private readonly stepAside = new Map<string, XZ>();
  private readonly passable = new Set<string>();
  /** The bodies the block tracker may pick from, refilled each frame. */
  private readonly blockable: CrowdBody[] = [];

  constructor(
    private readonly physics: Pick<PhysicsWorld, 'addAgentBody' | 'setAgentBody' | 'removeAgentBody' | 'stepAgents'>,
    private readonly floor: StaticObstacleGrid,
    private readonly chokepoints: readonly Chokepoint[],
    private readonly basement = floor,
    private readonly upstairs = floor,
  ) {
    this.turns = new TurnTaking(chokepoints);
  }

  /**
   * The context the managers steer by. Pass every body, standing ones included, and
   * don't move them until the managers are done. The context's sets are reused: it is
   * good for this frame only. `dt` runs the clocks. `moveDt` is how long the people move
   * for, which differs in Pause: they walk on while the clocks stand still.
   */
  beginFrame(
    dt: number, bodies: readonly CrowdBody[], player: XZ, move: PlayerMoveSample | null, moveDt = dt,
  ): CrowdContext {
    this.moveDt = moveDt;
    this.grid.rebuild(bodies);
    const waiting = this.turns.step(dt, bodies);

    // A body switched off by the last sync can't be in the player's way: the escort guard,
    // or one still too close to turn solid. Ghosts stay in, or the tracker forgets them.
    this.passable.clear();
    this.blockable.length = 0;
    for (const b of bodies) {
      if (this.agents.get(b.id)?.solid === false) this.passable.add(b.id);
      if (!this.passable.has(b.id) || this.ghosts.has(b.id)) this.blockable.push(b);
    }
    const blocks = this.blocks.step(dt, player, move, this.blockable);
    this.ghosts = blocks.ghosts;
    for (const id of blocks.ghosts) this.passable.add(id);

    // A pursuit asks again every frame, so its direction wins from the start.
    this.stepAside.clear();
    for (const [id, dir] of blocks.stepAside) this.stepAside.set(id, dir);
    for (const [id, dir] of pursuitStepAsides(bodies)) this.stepAside.set(id, dir);

    return {
      grid: this.grid,
      floor: this.floor,
      basement: this.basement,
      upstairs: this.upstairs,
      player,
      chokepoints: this.chokepoints,
      waiting,
      stepAside: this.stepAside,
      ghosts: this.passable,
    };
  }

  /**
   * Moves the capsules to the bodies. Those in `nonSolid` never stop the player. A body
   * that is new, was off, or snapped to a new place stays off until it is GHOST_RELEASE_M
   * from the player. So does one that overlaps the player: the controller would hold them
   * inside it, or up on its head. And so does everybody on another floor.
   */
  syncBodies(bodies: readonly CrowdBody[], player: XZ, nonSolid: ReadonlySet<string>): void {
    this.syncs++;
    const walk = FASTEST_MPS * this.moveDt + SNAP_SLACK_M;
    for (const b of bodies) {
      let agent = this.agents.get(b.id);
      if (!agent) {
        agent = { body: this.physics.addAgentBody(), x: b.x, z: b.z, y: 0, solid: false, seen: 0 };
        this.agents.set(b.id, agent);
      }
      const gap = distanceOnFloor(b, player);
      const staysSolid = agent.solid && gap >= OVERLAP_M && flatDistance(b, agent) <= walk;
      agent.solid = !this.ghosts.has(b.id) && !nonSolid.has(b.id) && floorsMeet(b, player) && (staysSolid || gap >= GHOST_RELEASE_M - EPS);
      agent.seen = this.syncs;
      agent.x = b.x;
      agent.z = b.z;
      agent.y = groundY(b);
      this.physics.setAgentBody(agent.body, b.x, b.z, agent.solid, agent.y);
    }
    for (const agent of this.agents.values()) {
      if (agent.seen === this.syncs || !agent.solid) continue;
      agent.solid = false;
      this.physics.setAgentBody(agent.body, agent.x, agent.z, false, agent.y);
    }
    this.physics.stepAgents();
  }

  /** Whether the person stops the player, as of the last sync. */
  isSolid(id: string): boolean {
    return this.agents.get(id)?.solid ?? false;
  }

  /** Forgets every turn, block and ghost. Each body turns solid at the next sync if it is clear of the player. */
  reset(): void {
    this.turns.reset();
    this.blocks.reset();
    for (const agent of this.agents.values()) agent.solid = false;
  }

  /** Removes every capsule. Call it before the physics world goes. */
  dispose(): void {
    this.reset();
    for (const { body } of this.agents.values()) this.physics.removeAgentBody(body);
    this.agents.clear();
  }
}
