import * as THREE from 'three';
import { floorGroup, type FloorView } from './floorView';
import { floorOf, floorsMeet, inRect, placeOfEye, type FloorId, type FloorRect } from './floors';
import type { InteractableManager } from './interactables';
import { keepLit } from './lighting';
import { BASEMENT_CEILING_Y, CORRIDOR_CAMERA_MOUNT, ELECTRICAL_CAMERA_MOUNT, SERVICE_CORRIDOR } from './basementLayout';
import { HALL_CAMERA_MOUNT, STAFF_WING_CORRIDOR } from './staffWingLayout';
import { NORTH_ANNEX_HEIGHT } from './stallLayout';
import { VAULT_LOBBY_CAMERA_MOUNT } from './vaultLayout';

/**
 * V3C2 §3.2: ceiling-hung security cameras over the public areas, one in the
 * electrical room (V4F, in the basement since V7), one in the staff hallway (V5C), one in
 * the hallway before the vault (V5D, downstairs since V7) and one in the service corridor (V7). While a guard sits at the security desk they are live: their red lamps flash and each sees like
 * a guard (its own cone and range, the guards' occluders). Their feeds play on
 * the security room's monitor wall. A cut to their wires takes them all down.
 */
export interface SecurityCameraSpec {
  id: string;
  zone: 'lobby' | 'hall' | 'west' | 'snack' | 'bar' | 'casino' | 'electrical' | 'staff_hall' | 'vault' | 'corridor';
  /** The lens. */
  x: number;
  y: number;
  z: number;
  /** Like a guard's: yaw 0 looks along +Z, π/2 along +X. */
  yaw: number;
  /** Negative looks down. */
  pitch: number;
  /** The ceiling its drop rod reaches up to; 5 m by default. */
  ceilingY?: number;
  /** The floor it hangs on, watches and shows; the middle one by default. */
  floor?: FloorId;
  /** It sees people only in these, though its picture shows more through a door that stands open. */
  within?: readonly FloorRect[];
}

/** The staff hallway's camera (V5C). */
export const HALL_CAMERA_ID = 'camera_staff_hall';

/**
 * Hung 0.8 m below the 5 m ceiling, 0.3–0.4 m off a wall, each aimed at a
 * point on the floor of its zone. None looks into a restroom, the maintenance room, the
 * employee room, the security room or Dez's booth: a doorway to one is behind
 * the camera, beside its view, beyond its range or walled off from it. Nor does any feed show
 * one, since a feed ends at the same range (both tested). The last four hang 0.3 m
 * below their lower ceilings: the electrical room's sees nothing outside it, the hallway's
 * only who is in the hallway, the one before the vault never the vault, and the service corridor's nobody in the rooms off it.
 */
export const SECURITY_CAMERAS: readonly SecurityCameraSpec[] = [
  // North wall, east of the entrance doors, over the lobby towards the manager's booth.
  { id: 'camera_lobby', zone: 'lobby', x: 5, y: 4.2, z: -22.6, yaw: -0.881, pitch: -0.317 },
  // The lobby divider's hall face, west end, down the west islands.
  { id: 'camera_hall_west', zone: 'hall', x: -12, y: 4.2, z: -12.5, yaw: 0.709, pitch: -0.241 },
  // The hall's east wall above the wall bank, back across the south islands.
  { id: 'camera_hall_east', zone: 'hall', x: 12.6, y: 4.2, z: 10, yaw: -2.217, pitch: -0.251 },
  // The West Wing's north-west corner, down the wing (the restroom doorway is behind it).
  { id: 'camera_west_wing', zone: 'west', x: -30.6, y: 4.2, z: -21, yaw: 0.818, pitch: -0.253 },
  // The snack lounge's east wall, along the lounge (its restroom doorway is out of range).
  { id: 'camera_snack_lounge', zone: 'snack', x: 12.6, y: 4.2, z: 16.5, yaw: -1.318, pitch: -0.276 },
  // The Token Tap's north wall, over the tables to the bar (Dez's booth is out of range).
  { id: 'camera_token_tap', zone: 'bar', x: -17, y: 4.2, z: 2.6, yaw: -0.758, pitch: -0.322 },
  // The casino's north-east corner and south-west corner, across the tables. The first
  // looks along the East wall, so the restroom doorway in that wall is beside its view.
  { id: 'camera_casino_north', zone: 'casino', floor: 1, ceilingY: 10, x: 28.6, y: 9.2, z: -16.6, yaw: -0.8, pitch: -0.255 },
  { id: 'camera_casino_south', zone: 'casino', floor: 1, ceilingY: 10, x: 17.6, y: 9.2, z: 16.6, yaw: 2.598, pitch: -0.268 },
  // Downstairs, on the electrical room's West wall over the door there, looking down at both panels.
  { id: 'camera_electrical', zone: 'electrical', ...ELECTRICAL_CAMERA_MOUNT, ceilingY: BASEMENT_CEILING_Y },
  // In the staff hallway's North-East corner, over both its doors to the arcade, the office's and the one of the stairs.
  { id: HALL_CAMERA_ID, zone: 'staff_hall', ...HALL_CAMERA_MOUNT, ceilingY: NORTH_ANNEX_HEIGHT, within: [STAFF_WING_CORRIDOR] },
  // At the South end of the hallway before the vault, along its wall: the door is in that, and hides the vault.
  { id: 'camera_vault_lobby', zone: 'vault', ...VAULT_LOBBY_CAMERA_MOUNT, ceilingY: BASEMENT_CEILING_Y },
  // In the service corridor's South-East corner. It shows some of the storage hall through its doorways, but reports nobody in there.
  { id: 'camera_basement', zone: 'corridor', ...CORRIDOR_CAMERA_MOUNT, ceilingY: BASEMENT_CEILING_Y, within: SERVICE_CORRIDOR },
];

export const CAMERA_VIEW_HALF_ANGLE_DEG = 45;
export const CAMERA_RANGE_M = 14;
export const CAMERA_LAMP_FLASH_HZ = 1.5;

export const MONITOR_FEED_WIDTH = 256;
export const MONITOR_FEED_HEIGHT = 144;

const CEILING_Y = 5;
const COS_HALF_ANGLE = Math.cos(THREE.MathUtils.degToRad(CAMERA_VIEW_HALF_ANGLE_DEG));
const LAMP_DARK = 0x3a0a0a;
/**
 * Ruling R22: the lamp is a 7 cm dome hung under the housing's front, so the
 * floor the camera watches sees it whole (about 12 px across at 10 m).
 */
const LAMP_RADIUS_M = 0.07;
const LAMP_LIT = 0xff1a1a;
const FEED_FOV_DEG = 60;
const FEED_NEAR = 0.1;
/**
 * The feed shows no farther than the camera watches: past its sight range the
 * monitor shows the dark backdrop, so a private area beyond range (Dez's
 * booth, a restroom doorway) never appears on a monitor.
 */
const FEED_FAR = CAMERA_RANGE_M;

/** The unit vector a camera looks along. */
export function cameraForward(cam: SecurityCameraSpec): THREE.Vector3 {
  const flat = Math.cos(cam.pitch);
  return new THREE.Vector3(Math.sin(cam.yaw) * flat, Math.sin(cam.pitch), Math.cos(cam.yaw) * flat);
}

/** The feed's view from a camera: at its lens, looking where it points. */
export function createFeedCamera(cam: SecurityCameraSpec): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(FEED_FOV_DEG, MONITOR_FEED_WIDTH / MONITOR_FEED_HEIGHT, FEED_NEAR, FEED_FAR);
  camera.position.set(cam.x, cam.y, cam.z);
  camera.lookAt(cameraForward(cam).add(camera.position));
  camera.updateMatrixWorld(true);
  return camera;
}

/** Each camera's lens point, made once per spec. */
const lenses = new WeakMap<SecurityCameraSpec, THREE.Vector3>();
function lensOf(cam: SecurityCameraSpec): THREE.Vector3 {
  let lens = lenses.get(cam);
  if (!lens) lenses.set(cam, lens = new THREE.Vector3(cam.x, cam.y, cam.z));
  return lens;
}

/** On its floor and where it watches, within range, inside the 45° cone round where it looks, and nothing a guard can't see through in between. */
export function cameraSeesPoint(
  cam: SecurityCameraSpec,
  eye: THREE.Vector3,
  world: Pick<InteractableManager, 'hasLineOfSight'>,
): boolean {
  const at = placeOfEye(eye);
  if (!floorsMeet(cam, at) || (cam.within && !cam.within.some((r) => inRect(at, r)))) return false;
  const dx = eye.x - cam.x;
  const dy = eye.y - cam.y;
  const dz = eye.z - cam.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > CAMERA_RANGE_M) return false;
  const flat = Math.cos(cam.pitch);
  const along = dx * Math.sin(cam.yaw) * flat + dy * Math.sin(cam.pitch) + dz * Math.cos(cam.yaw) * flat;
  if (along < dist * COS_HALF_ANGLE) return false;
  return world.hasLineOfSight(lensOf(cam), eye);
}

/** Every camera in the arcade, their lamps, and whether they are live or down. */
export class SecurityCameras {
  private readonly groups: THREE.Group[] = [];
  private readonly geometries: THREE.BufferGeometry[];
  private readonly materials: THREE.Material[];
  private readonly lampMaterial = new THREE.MeshBasicMaterial({ color: LAMP_DARK });
  private live = false;
  private down = false;
  private lit = false;
  /** Where in the current flash the lamps are, 0–1; 0 is the start of a lit half. */
  private phase = 0;

  constructor(scene: THREE.Scene, private readonly interactables: InteractableManager) {
    keepLit(this.lampMaterial);
    const housingGeometry = new THREE.BoxGeometry(0.16, 0.14, 0.3);
    const lensGeometry = new THREE.CylinderGeometry(0.05, 0.05, 0.06, 16);
    // The lower half of a sphere: its open top sits flush on the housing's underside.
    const lampGeometry = new THREE.SphereGeometry(LAMP_RADIUS_M, 16, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    const rodGeometry = new THREE.CylinderGeometry(0.022, 0.022, 1, 8);
    const housingMaterial = new THREE.MeshStandardMaterial({ color: 0xd8dce2, roughness: 0.45, metalness: 0.3 });
    const darkMaterial = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.3, metalness: 0.5 });
    this.geometries = [housingGeometry, lensGeometry, lampGeometry, rodGeometry];
    this.materials = [housingMaterial, darkMaterial, this.lampMaterial];

    SECURITY_CAMERAS.forEach((cam, i) => {
      const group = new THREE.Group();
      group.name = `security_camera_${i}`;
      group.position.set(cam.x, cam.y, cam.z);
      floorGroup(scene, floorOf(cam)).add(group);
      // The head points its local +Z along the view; everything sits behind the lens.
      const head = new THREE.Group();
      group.add(head);
      head.lookAt(cameraForward(cam).add(group.position));
      const housing = new THREE.Mesh(housingGeometry, housingMaterial);
      housing.position.z = -0.21;
      const lens = new THREE.Mesh(lensGeometry, darkMaterial);
      lens.rotation.x = Math.PI / 2;
      lens.position.z = -0.04;
      const lamp = new THREE.Mesh(lampGeometry, this.lampMaterial);
      lamp.name = `security_camera_${i}_lamp`;
      // Under the housing's front half, clear of the lens; it faces the floor in view.
      lamp.position.set(0, -0.07, -0.13);
      head.add(housing, lens, lamp);
      // The drop rod from the housing's middle up to the ceiling.
      const top = housing.getWorldPosition(new THREE.Vector3());
      const rod = new THREE.Mesh(rodGeometry, darkMaterial);
      const ceilingY = cam.ceilingY ?? CEILING_Y;
      rod.scale.y = ceilingY - top.y;
      rod.position.set(top.x - cam.x, (ceilingY + top.y) / 2 - cam.y, top.z - cam.z);
      group.add(rod);
      this.groups.push(group);
    });
  }

  /** Live while a guard is at the monitors. Going live lights the lamps at once, unless the cameras are down. */
  setLive(live: boolean): void {
    if (live === this.live) return;
    this.live = live;
    this.restartLamps();
  }

  /** V4 F2: with their wires cut they are blind and dark, whoever is at the monitors. */
  setDown(down: boolean): void {
    if (down === this.down) return;
    this.down = down;
    this.restartLamps();
  }

  isDown(): boolean {
    return this.down;
  }

  /** Steps the flash: lit for the first half of each 1/1.5 s period while live. */
  update(dt: number): void {
    if (!this.isWatching()) return;
    this.phase = (this.phase + dt * CAMERA_LAMP_FLASH_HZ) % 1;
    this.showLamp(this.phase < 0.5);
  }

  isLampLit(): boolean {
    return this.lit;
  }

  /** Whether any live camera, or only the one named, sees this eye. Never while not live, or down. */
  sees(eye: THREE.Vector3, only?: string): boolean {
    return this.isWatching() && SECURITY_CAMERAS.some((cam) =>
      (only === undefined || cam.id === only) && cameraSeesPoint(cam, eye, this.interactables));
  }

  dispose(): void {
    for (const group of this.groups) group.removeFromParent();
    this.groups.length = 0;
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
  }

  /** Somebody watches the monitors and the wires are whole. */
  isWatching(): boolean {
    return this.live && !this.down;
  }

  private restartLamps(): void {
    this.phase = 0;
    this.showLamp(this.isWatching());
  }

  private showLamp(lit: boolean): void {
    if (lit === this.lit) return;
    this.lit = lit;
    this.lampMaterial.color.setHex(lit ? LAMP_LIT : LAMP_DARK);
  }
}

type FeedRenderer = Pick<THREE.WebGLRenderer, 'render' | 'setRenderTarget' | 'getRenderTarget'>;

/** What every monitor shows while the cameras are down: white on black. */
function createNoSignalTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = MONITOR_FEED_WIDTH;
  canvas.height = MONITOR_FEED_HEIGHT;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 36px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('NO SIGNAL', canvas.width / 2, canvas.height / 2, canvas.width - 24);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Each camera's feed on its monitor screen (screen i shows camera i). Feeds
 * render one per frame in turn, and only while `active`. A small REC dot in
 * each screen's top-left corner shows the lamp. Without a signal every screen
 * shows the same card instead, and nothing renders.
 */
export class SecurityMonitors {
  private readonly feeds: {
    screen: THREE.Mesh; target: THREE.WebGLRenderTarget; camera: THREE.PerspectiveCamera; floor: FloorId;
  }[] = [];
  /** Each screen's material as the room built it, to put back on dispose. */
  private readonly restore: { material: THREE.MeshBasicMaterial; color: number; map: THREE.Texture | null }[] = [];
  private readonly dots: THREE.Mesh[] = [];
  private readonly dotGeometry = new THREE.CircleGeometry(0.014, 12);
  private readonly dotMaterial = new THREE.MeshBasicMaterial({ color: LAMP_DARK });
  private recLit = false;
  private noSignal = false;
  /** Drawn at the first cut, then kept for the next. */
  private noSignalCard: THREE.CanvasTexture | null = null;
  private next = 0;

  constructor(private readonly screens: THREE.Mesh[], cameras: readonly SecurityCameraSpec[]) {
    keepLit(this.dotMaterial);
    const count = Math.min(screens.length, cameras.length);
    for (let i = 0; i < count; i++) {
      const screen = screens[i];
      const cam = cameras[i];
      const target = new THREE.WebGLRenderTarget(MONITOR_FEED_WIDTH, MONITOR_FEED_HEIGHT);
      const camera = createFeedCamera(cam);

      const material = screen.material as THREE.MeshBasicMaterial;
      this.restore.push({ material, color: material.color.getHex(), map: material.map });
      material.map = target.texture;
      material.color.setHex(0xffffff);
      material.needsUpdate = true;

      // The REC dot, just proud of the screen in its top-left corner.
      screen.geometry.computeBoundingBox();
      const box = screen.geometry.boundingBox!;
      const dot = new THREE.Mesh(this.dotGeometry, this.dotMaterial);
      dot.name = `${screen.name}_rec`;
      dot.position.set(box.min.x + 0.04, box.max.y - 0.04, 0.002);
      screen.add(dot);
      this.dots.push(dot);
      this.feeds.push({ screen, target, camera, floor: floorOf(cam) });
    }
  }

  /** Swaps every screen to the NO SIGNAL card, or back to its feed. Cheap to call every frame. */
  setNoSignal(on: boolean): void {
    if (on === this.noSignal || this.feeds.length === 0) return;
    this.noSignal = on;
    if (on) this.showRec(false);
    for (const { screen, target } of this.feeds) {
      const material = screen.material as THREE.MeshBasicMaterial;
      material.map = on ? (this.noSignalCard ??= createNoSignalTexture()) : target.texture;
      material.needsUpdate = true;
    }
  }

  /**
   * One frame. `active` is the player in or at the room; `live` lights the
   * REC dots (ArcadeWorld passes the lamps' lit state, so they flash together).
   * With `view`, a feed shows its own floor, with that floor's lights, wherever the player is.
   */
  update(renderer: FeedRenderer, scene: THREE.Scene, active: boolean, live: boolean, view?: Pick<FloorView, 'around'>): void {
    this.showRec(live && !this.noSignal);
    if (!active || this.noSignal || this.feeds.length === 0) return;
    const feed = this.feeds[this.next];
    this.next = (this.next + 1) % this.feeds.length;

    const previous = renderer.getRenderTarget();
    const shown = this.screens.map((screen) => screen.visible);
    for (const screen of this.screens) screen.visible = false;
    try {
      renderer.setRenderTarget(feed.target);
      const draw = () => renderer.render(scene, feed.camera);
      if (view) view.around(feed.floor, draw, feed.camera.position);
      else draw();
    } finally {
      renderer.setRenderTarget(previous);
      this.screens.forEach((screen, i) => { screen.visible = shown[i]; });
    }
  }

  dispose(): void {
    for (const { target } of this.feeds) target.dispose();
    this.feeds.length = 0;
    for (const { material, color, map } of this.restore) {
      material.map = map;
      material.color.setHex(color);
      material.needsUpdate = true;
    }
    this.restore.length = 0;
    for (const dot of this.dots) dot.removeFromParent();
    this.dots.length = 0;
    this.dotGeometry.dispose();
    this.dotMaterial.dispose();
    this.noSignalCard?.dispose();
    this.noSignalCard = null;
  }

  private showRec(lit: boolean): void {
    if (lit === this.recLit) return;
    this.recLit = lit;
    this.dotMaterial.color.setHex(lit ? LAMP_LIT : LAMP_DARK);
  }
}
