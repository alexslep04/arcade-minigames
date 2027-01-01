import * as THREE from 'three';
import { RESTROOM_AREAS } from './areas';
import { BASEMENT_CEILING_Y } from './basementLayout';
import { FLOOR_IDS, floorGroup, stairsGroup, type FloorLights, type Point } from './floorView';
import { CASINO_CEILING_Y, CASINO_DECK, FLOOR_Y, floorOf, type FloorId, type StairSpec } from './floors';
import { WING_CORRIDOR_MID_Z, WING_ROOMS_MID_Z } from './staffWingLayout';
import { NORTH_ANNEX_HEIGHT, NORTH_WALL_BACK_Z, RESTROOM_ANNEX_HEIGHT } from './stallLayout';

/**
 * How many point lights the scene has, whatever the player sees: as many as the middle floor
 * had before there was a basement. More would cost every material, and no floor may declare more.
 */
export const LIGHT_POOL_SIZE = 29;

/** What every PointLight becomes in an outage, in its own slot, so no light is added or removed. */
export const EMERGENCY_LIGHT_COLOR = 0xff2a1f;
export const EMERGENCY_LIGHT_SCALE = 0.12;
export const OUTAGE_HEMISPHERE = { sky: 0x3a0d0d, ground: 0x0e0406, intensity: 0.3 } as const;
/** How much of its colour or glow neon keeps in an outage. */
export const OUTAGE_NEON_SCALE = 0.2;

export const EMERGENCY_PANEL_SIZE = { w: 0.6, h: 0.05, d: 0.25 } as const;
export const EMERGENCY_PANEL_COLOR = 0xff3020;
const PANEL_BELOW_CEILING_M = 0.04;
/** How far over a stair's lamp its panel hangs: a room's light is 0.3 m below its ceiling. */
const PANEL_ABOVE_LAMP_M = 0.3 - PANEL_BELOW_CEILING_M;
/** Room left between a panel and the fitting or beam beside it. */
const PANEL_GAP_M = 0.005;
const ARCADE_CEILING_Y = 5.0;
/** Panels where no light of its own hangs: the staff wing's corridor and the manager's office. */
export const EXTRA_EMERGENCY_PANELS = [
  { x: -24.0, z: WING_CORRIDOR_MID_Z },
  { x: -23.95, z: WING_ROOMS_MID_Z },
] as const;

/** Marks a material that an outage never dims: something on backup power, or a sign that must stay readable. */
export function keepLit(material: THREE.Material): void {
  material.userData.keepLit = true;
}

/** The ceiling of the room at a point: the basement's, a restroom annex, a room behind the north wall, or the arcade itself. */
export function emergencyCeilingY({ x, z, floor }: { x: number; z: number; floor?: FloorId }): number {
  if (floor === 1) return CASINO_CEILING_Y;
  if (floorOf({ floor }) === -1) return BASEMENT_CEILING_Y;
  const inside = (r: { minX: number; maxX: number; minZ: number; maxZ: number }) =>
    x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ;
  if (inside(CASINO_DECK)) return FLOOR_Y[1] - CASINO_DECK.thickness;
  if (z < NORTH_WALL_BACK_Z) return NORTH_ANNEX_HEIGHT;
  return RESTROOM_AREAS.some(inside) ? RESTROOM_ANNEX_HEIGHT : ARCADE_CEILING_Y;
}

/**
 * Moves a light's emergency panel along one axis, by the least that clears a ceiling
 * fitting or beam `size` across at `centre`; a light in the middle goes to the lower side.
 * All in the light's parent's coordinates.
 */
export function hangPanelClearOf(light: THREE.PointLight, axis: 'x' | 'z', centre: number, size: number): void {
  const panelSize = axis === 'x' ? EMERGENCY_PANEL_SIZE.w : EMERGENCY_PANEL_SIZE.d;
  const clear = (size + panelSize) / 2 + PANEL_GAP_M;
  const offset = light.position[axis] - centre;
  if (Math.abs(offset) >= clear) return;
  light.userData.emergencyPanelShift = new THREE.Vector3().setComponent(
    axis === 'x' ? 0 : 2, (offset > 0 ? clear : -clear) - offset);
}

/** One point light of a floor, as data, in world coordinates. */
export interface LightSpec {
  name: string;
  x: number;
  y: number;
  z: number;
  color: number;
  intensity: number;
  distance: number;
  /** How fast it fades; 1.3 by default, as in most rooms. */
  decay?: number;
  /** Where its emergency panel hangs, clear of any fitting; right above the light by default. */
  panel?: { x: number; z: number };
  /** In a room that a stair looks into from far off at most: on the stairs it is the first to go without. */
  aside?: true;
}

const DEFAULT_DECAY = 1.3;

/** Adds a room's lights to its floor. Call it while the arcade is built: the LightingController reads them once. */
export function declareLights(scene: THREE.Object3D, floor: FloorId, lights: readonly LightSpec[]): void {
  const { userData } = floorGroup(scene, floor);
  userData.lights = [...declaredLights(scene, floor), ...lights];
}

function declaredLights(scene: THREE.Object3D, floor: FloorId): readonly LightSpec[] {
  return (floorGroup(scene, floor).userData.lights as readonly LightSpec[] | undefined) ?? [];
}

/** A light built as an object, as data. */
function specOf(light: THREE.PointLight): LightSpec {
  const { x, y, z } = light.getWorldPosition(new THREE.Vector3());
  const { name, intensity, distance, decay } = light;
  return { name, x, y, z, color: light.color.getHex(), intensity, distance, decay };
}

/** The lamps of one stair, in world coordinates. */
export interface StairLights {
  stair: StairSpec;
  lights: readonly LightSpec[];
}

/**
 * Adds the lamps of a stair, which belong to neither floor. Each has an emergency panel as high
 * over it as the ceiling is over a room's light. Call it while the arcade is built, like `declareLights`.
 */
export function declareStairLights(scene: THREE.Object3D, stair: StairSpec, lights: readonly LightSpec[]): void {
  const { userData } = stairsGroup(scene);
  userData.lights = [...declaredStairLights(scene), { stair, lights }];
}

function declaredStairLights(scene: THREE.Object3D): readonly StairLights[] {
  return (stairsGroup(scene).userData.lights as readonly StairLights[] | undefined) ?? [];
}

/** Hangs an emergency panel under a stair's ceiling, at this point of it, for a stair without a lamp. It takes no light of the pool. */
export function declareStairPanel(scene: THREE.Object3D, under: Point): void {
  const { userData } = stairsGroup(scene);
  userData.panels = [...declaredStairPanels(scene), under];
}

function declaredStairPanels(scene: THREE.Object3D): readonly Point[] {
  return (stairsGroup(scene).userData.panels as readonly Point[] | undefined) ?? [];
}

/**
 * Coming nearer to a stair, on either floor: from the first distance to the second the floor's
 * farthest lights fade out, as many as the stair has lamps, and from there to the third its lamps
 * fade in. So both are done before its doors, and nothing changes in a doorway.
 */
const STAIR_MAKES_ROOM_M = 13;
const STAIR_DARK_M = 8;
const STAIR_LIT_M = 3;
/**
 * A light that must go fades over this last share of the way to the first that finds no place.
 * On a floor it is narrow, or it would dim most of the lights in view for the sake of the few that
 * go. On a stair it is wide, since there the two floors change places within a few steps. The one
 * becomes the other over the last STAIR_EDGE_M before the stair: only there do lights dim that stay.
 */
const FLOOR_FADE_SHARE = 0.03;
const STAIR_FADE_SHARE = 0.5;
const STAIR_EDGE_M = 1.5;
/** Where two floors share the lights, one that is `aside` counts as so many times farther off. */
const ASIDE_TIMES = 2.5;

/** Metres from there to a stair, seen from above; 0 on it. */
function metresFromStair({ flights }: StairSpec, { x, z }: Point): number {
  return Math.min(...flights.map((f) =>
    Math.hypot(Math.max(f.minX - x, 0, x - f.maxX), Math.max(f.minZ - z, 0, z - f.maxZ))));
}

/** 0 at `none` or nearer, 1 at `all` or farther; the other way round if `none` is the farther. */
const ramp = (at: number, none: number, all: number): number => THREE.MathUtils.clamp((at - none) / (all - none), 0, 1);

/** How much of a floor's lights somebody on a stair gets: all at that floor's end, none at the other's. */
function floorShare(floor: FloorId, { y }: Point): number {
  if (floor === 1 || y > 0) {
    const height = THREE.MathUtils.clamp(y / FLOOR_Y[1], 0, 1);
    return floor === 1 ? height : 1 - height;
  }
  const up = THREE.MathUtils.clamp((y - FLOOR_Y[-1]) / (FLOOR_Y[0] - FLOOR_Y[-1]), 0, 1);
  return floor === 0 ? up : 1 - up;
}

interface SharedLight {
  spec: LightSpec;
  /** 0 to 1, of its intensity. */
  share: number;
}

/**
 * The scene's point lights, always the same ones, standing in for those of the floor in view. A
 * light left over is at intensity 0. On a stair both floors' share them, each floor's as strong as
 * the player is near to it. Everything follows his place without a jump: when there are more lights
 * than the pool has, the farthest for their strength go without, and one fades out before it is let go.
 */
export class LightPool implements FloorLights {
  private inUse: readonly SharedLight[] = [];
  /** What was last asked for. */
  private asked: { floors: readonly FloorId[]; at?: Point } | null = null;
  /** The floor whose own lights are in use, all of them and nothing else. */
  private plain: FloorId | null = null;
  private powerOut = false;

  constructor(
    readonly lights: readonly THREE.PointLight[],
    private readonly declared: Readonly<Record<FloorId, readonly LightSpec[]>>,
    private readonly stairs: readonly StairLights[] = [],
  ) {
    for (const floor of FLOOR_IDS) {
      const { length } = declared[floor];
      if (length > lights.length) throw new Error(`Floor ${floor} declares ${length} lights; the pool has ${lights.length}`);
    }
    this.show(new Set([0]));
  }

  /** `at` is needed with two floors. Without it, no stair's lamps are lit. */
  show(floors: ReadonlySet<FloorId>, at?: Point): void {
    const shown = FLOOR_IDS.filter((floor) => floors.has(floor));
    if (shown.length > 1 && !at) throw new Error('Two floors share the lights by where the player is; say where');
    if (this.isAsked(shown, at)) return;
    this.asked = { floors: shown, at: at && { x: at.x, y: at.y, z: at.z } };

    const near = at ? this.stairs.map(({ stair, lights }) => ({ lights, away: metresFromStair(stair, at) }))
      .filter(({ away }) => away < STAIR_MAKES_ROOM_M).sort((a, b) => a.away - b.away) : [];
    if (at && (shown.length > 1 || near.length > 0)) {
      this.plain = null;
      const wanted = shown.flatMap((floor) => {
        const share = shown.length > 1 ? floorShare(floor, at) : 1;
        return this.declared[floor].map((spec) => ({ spec, share }));
      });
      const lamps = near.flatMap(({ lights, away }) =>
        lights.map((spec) => ({ spec, share: ramp(away, STAIR_DARK_M, STAIR_LIT_M) })));
      this.inUse = [...this.nearest(wanted, at, near, shown.length > 1 ? ASIDE_TIMES : 1), ...lamps].filter(({ share }) => share > 0).slice(0, this.lights.length);
    } else {
      const [floor] = shown;
      if (floor === this.plain) return;
      this.plain = floor;
      this.inUse = this.declared[floor].map((spec) => ({ spec, share: 1 }));
    }
    this.apply();
  }

  private isAsked(floors: readonly FloorId[], at?: Point): boolean {
    const last = this.asked;
    return last !== null && last.floors.length === floors.length && last.floors.every((floor, i) => floor === floors[i]) &&
      last.at?.x === at?.x && last.at?.y === at?.y && last.at?.z === at?.z;
  }

  /**
   * The nearest for their strength, as many as there is room for beside the lamps of the stairs
   * `near`, nearest stair first. Those about to be let go are already faint.
   */
  private nearest(wanted: readonly SharedLight[], at: Point,
    near: readonly { lights: readonly LightSpec[]; away: number }[], asideTimes: number): SharedLight[] {
    // At hardly any strength a light is as good as infinitely far, so it pushes nothing out.
    const ranked = wanted.filter(({ share }) => share > 0)
      .map(({ spec, share }) => ({ spec, share, far: Math.hypot(spec.x - at.x, spec.y - at.y, spec.z - at.z) / share * (spec.aside ? asideTimes : 1) }))
      .sort((a, b) => a.far - b.far);
    // With room for so many, the first without a place; and how much each such cut counts.
    const cuts: { end: number; weight: number }[] = [];
    let room = this.lights.length;
    let done = 0;
    for (const { lights, away } of near) {
      const upTo = ramp(away, STAIR_DARK_M, STAIR_MAKES_ROOM_M);
      cuts.push({ end: ranked[room]?.far ?? Infinity, weight: upTo - done });
      done = upTo;
      room = Math.max(0, room - lights.length);
    }
    cuts.push({ end: ranked[room]?.far ?? Infinity, weight: 1 - done });
    const fade = THREE.MathUtils.lerp(STAIR_FADE_SHARE, FLOOR_FADE_SHARE, ramp(near[0]?.away ?? 0, 0, STAIR_EDGE_M));
    return ranked.map(({ spec, share, far }) => ({
      spec,
      share: share * cuts.reduce((sum, { end, weight }) =>
        sum + weight * (end === Infinity ? 1 : ramp(1 - far / end, 0, fade)), 0),
    }));
  }

  /** Every light in use goes to the red emergency glow, and so does every one shown until the power is back. */
  setPowerOut(out: boolean): void {
    this.powerOut = out;
    this.apply();
  }

  private apply(): void {
    this.lights.forEach((light, i) => {
      const used = this.inUse[i];
      if (!used) {
        light.intensity = 0;
        return;
      }
      const { spec, share } = used;
      light.name = spec.name;
      light.position.set(spec.x, spec.y, spec.z);
      light.color.setHex(this.powerOut ? EMERGENCY_LIGHT_COLOR : spec.color);
      light.intensity = spec.intensity * share * (this.powerOut ? EMERGENCY_LIGHT_SCALE : 1);
      light.distance = spec.distance;
      light.decay = spec.decay ?? DEFAULT_DECAY;
    });
  }
}

/** Where a light's panel hangs, turned with its room. */
function panelMatrix(light: THREE.PointLight, floor: FloorId): THREE.Matrix4 {
  light.updateWorldMatrix(true, false);
  const shift = light.userData.emergencyPanelShift as THREE.Vector3 | undefined;
  const spot = (shift?.clone() ?? new THREE.Vector3()).applyMatrix4(light.matrixWorld);
  return new THREE.Matrix4().extractRotation(light.matrixWorld).setPosition(underCeiling(spot, floor));
}

function underCeiling({ x, z }: { x: number; z: number }, floor: FloorId): THREE.Vector3 {
  return new THREE.Vector3(x, emergencyCeilingY({ x, z, floor }) - PANEL_BELOW_CEILING_M, z);
}

function isUnder(object: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let at: THREE.Object3D | null = object; at; at = at.parent) if (at === root) return true;
  return false;
}

/** The fill light of the whole building. */
interface HemisphereRecord {
  light: THREE.HemisphereLight;
  color: THREE.Color;
  groundColor: THREE.Color;
  intensity: number;
}

/**
 * Turns the building's lights off and on for a power outage, on every floor. Only uniforms and
 * the panels' `visible` flags change: the scene keeps its lights, and no shader recompiles.
 * Build it once every light is built or declared: it takes them all out of their rooms.
 */
export class LightingController {
  readonly lights: readonly THREE.Light[];
  readonly pool: LightPool;
  /** The middle floor's red ceiling panels, shown only in an outage. */
  readonly panels: THREE.InstancedMesh;
  /** Those of every floor, and of the stairs, that have any. */
  readonly allPanels: readonly THREE.InstancedMesh[];

  private readonly hemispheres: HemisphereRecord[] = [];
  private dimmedColors: { color: THREE.Color; original: THREE.Color; dimmed: THREE.Color }[] = [];
  private dimmedGlows: { material: THREE.MeshStandardMaterial; original: number; dimmed: number }[] = [];
  private powerOut = false;
  private disposed = false;

  constructor(private readonly scene: THREE.Scene) {
    const built: THREE.Light[] = [];
    scene.traverse((obj) => { if (obj instanceof THREE.Light) built.push(obj); });

    const basement = floorGroup(scene, -1);
    const stairs = stairsGroup(scene);
    const lights: THREE.Light[] = [];
    const slots: THREE.PointLight[] = [];
    const declared: Record<FloorId, LightSpec[]> = { [-1]: [], 0: [], 1: [] };
    const places: Record<FloorId, THREE.Matrix4[]> = { [-1]: [], 0: [], 1: [] };
    for (const light of built) {
      if (isUnder(light, stairs)) throw new Error('A light on the stairs is data: use declareStairLights');
      if (light instanceof THREE.PointLight) {
        const floor: FloorId = isUnder(light, basement) ? -1 : isUnder(light, floorGroup(scene, 1)) ? 1 : 0;
        declared[floor].push(specOf(light));
        places[floor].push(panelMatrix(light, floor));
        // The middle floor's own lights are the pool, so its rooms keep them; another floor's are only data from here on.
        if (floor !== 0) {
          light.removeFromParent();
          continue;
        }
        slots.push(light);
      } else if (light instanceof THREE.HemisphereLight) {
        this.hemispheres.push({
          light, color: light.color.clone(), groundColor: light.groundColor.clone(), intensity: light.intensity,
        });
      }
      lights.push(light);
    }
    for (const floor of FLOOR_IDS) {
      for (const spec of declaredLights(scene, floor)) {
        declared[floor].push(spec);
        places[floor].push(new THREE.Matrix4().setPosition(underCeiling(spec.panel ?? spec, floor)));
      }
    }
    while (slots.length < LIGHT_POOL_SIZE) {
      const spare = new THREE.PointLight(0xffffff, 0);
      slots.push(spare);
      lights.push(spare);
    }
    if (slots.length > LIGHT_POOL_SIZE) throw new Error(`The middle floor has ${slots.length} lights; the pool has ${LIGHT_POOL_SIZE}`);
    // Straight in the scene, in the order they had: one in a hidden group would not count. The pool places them.
    for (const light of lights) scene.add(light);
    this.lights = lights;
    this.pool = new LightPool(slots, declared, declaredStairLights(scene));
    for (const spot of EXTRA_EMERGENCY_PANELS) places[0].push(new THREE.Matrix4().setPosition(underCeiling(spot, 0)));

    const { w, h, d } = EMERGENCY_PANEL_SIZE;
    const geometry = new THREE.BoxGeometry(w, h, d);
    const material = new THREE.MeshBasicMaterial({ color: EMERGENCY_PANEL_COLOR });
    keepLit(material);
    const hang = (group: THREE.Object3D, spots: readonly THREE.Matrix4[]): THREE.InstancedMesh => {
      const panels = new THREE.InstancedMesh(geometry, material, spots.length);
      panels.name = 'emergency_panels';
      spots.forEach((spot, i) => panels.setMatrixAt(i, spot));
      panels.visible = false;
      group.add(panels);
      return panels;
    };
    const onStairs = [
      ...declaredStairLights(scene).flatMap((each) => each.lights).map(({ x, y, z, panel }) =>
        new THREE.Matrix4().setPosition(panel?.x ?? x, y + PANEL_ABOVE_LAMP_M, panel?.z ?? z)),
      ...declaredStairPanels(scene).map(({ x, y, z }) => new THREE.Matrix4().setPosition(x, y - PANEL_BELOW_CEILING_M, z)),
    ];
    this.panels = hang(floorGroup(scene, 0), places[0]);
    this.allPanels = [
      this.panels,
      ...(places[1].length ? [hang(floorGroup(scene, 1), places[1])] : []),
      ...(places[-1].length > 0 ? [hang(basement, places[-1])] : []),
      ...(onStairs.length > 0 ? [hang(stairs, onStairs)] : []),
    ];
  }

  isPowerOut(): boolean {
    return this.powerOut;
  }

  /**
   * Cuts or restores the lights and the neon; a no-op when unchanged. What joins
   * the scene during an outage keeps its own brightness.
   */
  setPowerOut(out: boolean): void {
    if (out === this.powerOut) return;
    this.powerOut = out;
    for (const panels of this.allPanels) panels.visible = out;
    this.pool.setPowerOut(out);
    if (out) {
      this.dimHemispheres();
      this.dimMaterials();
    } else {
      this.restoreHemispheres();
      this.restoreMaterials();
    }
  }

  /**
   * Builds the panels' shaders while they are still hidden, so the first outage has none to wait
   * for: one for the screen and one for the security monitors' feeds. The same for a basement and a
   * casino with something in them, so the first walk down or up has none either. Draws nothing. Call it once the
   * renderer is set up.
   */
  warmUp(renderer: Pick<THREE.WebGLRenderer, 'compile' | 'getRenderTarget' | 'setRenderTarget'>, camera: THREE.Camera): void {
    const floors = ([-1, 1] as const).map((floor) => floorGroup(this.scene, floor));
    const hidden = [this.panels, ...floors.filter(({ children }) => children.length > 0)];
    const screen = renderer.getRenderTarget();
    const feed = new THREE.WebGLRenderTarget(1, 1);
    renderer.setRenderTarget(feed);
    for (const object of hidden) renderer.compile(object, camera, this.scene);
    renderer.setRenderTarget(screen);
    for (const object of hidden) renderer.compile(object, camera, this.scene);
    feed.dispose();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.panels.geometry.dispose();
    (this.panels.material as THREE.Material).dispose();
    for (const panels of this.allPanels) {
      panels.removeFromParent();
      panels.dispose();
    }
  }

  private dimHemispheres(): void {
    for (const { light } of this.hemispheres) {
      light.color.setHex(OUTAGE_HEMISPHERE.sky);
      light.groundColor.setHex(OUTAGE_HEMISPHERE.ground);
      light.intensity = OUTAGE_HEMISPHERE.intensity;
    }
  }

  private restoreHemispheres(): void {
    for (const { light, color, groundColor, intensity } of this.hemispheres) {
      light.color.copy(color);
      light.groundColor.copy(groundColor);
      light.intensity = intensity;
    }
  }

  private dimMaterials(): void {
    const seen = new Set<THREE.Material>();
    this.scene.traverse((obj) => {
      const { material } = obj as Partial<THREE.Mesh>;
      if (!material) return;
      if (Array.isArray(material)) for (const each of material) this.dim(each, seen);
      else this.dim(material, seen);
    });
  }

  private dim(material: THREE.Material, seen: Set<THREE.Material>): void {
    if (seen.has(material)) return;
    seen.add(material);
    if (material.userData.keepLit) return;
    if (material instanceof THREE.MeshBasicMaterial) {
      const { color } = material;
      const original = color.clone();
      color.multiplyScalar(OUTAGE_NEON_SCALE);
      this.dimmedColors.push({ color, original, dimmed: color.clone() });
    } else if (material instanceof THREE.MeshStandardMaterial) {
      const original = material.emissiveIntensity;
      material.emissiveIntensity *= OUTAGE_NEON_SCALE;
      this.dimmedGlows.push({ material, original, dimmed: material.emissiveIntensity });
    }
  }

  /** Anything recoloured since it was dimmed keeps its new value. */
  private restoreMaterials(): void {
    for (const { color, original, dimmed } of this.dimmedColors) if (color.equals(dimmed)) color.copy(original);
    for (const { material, original, dimmed } of this.dimmedGlows) {
      if (material.emissiveIntensity === dimmed) material.emissiveIntensity = original;
    }
    this.dimmedColors = [];
    this.dimmedGlows = [];
  }
}
