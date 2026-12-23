import * as T from 'three';

export function part(
  parent: T.Object3D,
  geometry: T.BufferGeometry,
  color: number,
  x: number,
  y: number,
  z: number,
  lit = false,
) {
  const material = lit
    ? new T.MeshBasicMaterial({ color })
    : new T.MeshStandardMaterial({ color });
  const mesh = new T.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

export function box(
  parent: T.Object3D,
  w: number,
  h: number,
  d: number,
  color: number,
  x: number,
  y: number,
  z: number,
  lit = false,
) {
  return part(parent, new T.BoxGeometry(w, h, d), color, x, y, z, lit);
}

export function label(
  parent: T.Object3D,
  text: string,
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
  ink = '#fff7bc',
  background?: string,
) {
  const mesh = part(parent, new T.PlaneGeometry(w, h), 0xffffff, x, y, z, true);
  mesh.name = text;
  if (typeof document === 'undefined') return mesh;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.round((512 * h) / w);
  const ctx = canvas.getContext('2d');
  if (!ctx) return mesh;
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, 512, canvas.height);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold ' + Math.round(canvas.height * 0.8) + 'px sans-serif';
  ctx.fillStyle = ink;
  ctx.fillText(text, 256, canvas.height / 2, 490);
  mesh.material.map = new T.CanvasTexture(canvas);
  mesh.material.map.colorSpace = T.SRGBColorSpace;
  mesh.material.transparent = true;
  return mesh;
}

export function disposeParts(group: T.Group) {
  group.traverse((object) => {
    if (object instanceof T.Mesh) {
      object.geometry.dispose();
      object.material.map?.dispose();
      object.material.dispose();
    }
  });
  group.clear();
}

export class CasinoFixture {
  readonly group = new T.Group();
  private elapsed = 0;
  private duration = 0;
  private frame?: (progress: number) => void;
  private done?: () => void;

  protected animate(
    duration: number,
    frame: (progress: number) => void,
    done?: () => void,
  ) {
    this.elapsed = 0;
    this.duration = duration;
    this.frame = frame;
    this.done = done;
    frame(0);
  }
  protected cancel() {
    this.frame = undefined;
    this.done = undefined;
  }
  isAnimating() {
    return !!this.frame;
  }
  update(dt: number) {
    if (!this.frame) return;
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    this.frame(t);
    if (t === 1) {
      const done = this.done;
      this.cancel();
      done?.();
    }
  }
  dispose() {
    this.cancel();
    disposeParts(this.group);
  }
  protected world(x: number, y: number, z: number) {
    return this.group.localToWorld(new T.Vector3(x, y, z));
  }
  getViewPose() {
    return {
      cameraPos: this.world(0, 1.5, 2.25),
      lookAt: this.world(0, 1.5, 0),
    };
  }
}

export class CasinoTable extends CasinoFixture {
  private readonly seats: T.Mesh[] = [];
  constructor(felt: number) {
    super();
    box(this.group, 1.85, 0.8, 1, 0x251525, 0, 0.4, 0);
    box(this.group, 2.4, 0.18, 1.4, 0x522539, 0, 0.87, 0);
    box(this.group, 2.32, 0.04, 1.32, 0xe5ab46, 0, 0.96, 0);
    box(this.group, 2.29, 0.04, 1.29, felt, 0, 0.98, 0);
    for (const x of [-0.8, 0, 0.8]) {
      box(this.group, 0.15, 0.55, 0.15, 0xb48739, x, 0.275, 1.05);
      this.seats.push(
        part(
          this.group,
          new T.CylinderGeometry(0.28, 0.28, 0.14, 32),
          0xa62152,
          x,
          0.6,
          1.05,
        ),
      );
    }
  }
  getSeatMesh(index: number) {
    return this.seats[index];
  }
  getSeatPose(index: number) {
    const x = this.seats[index].position.x;
    const standUpPos = this.world(x, 0, 1.65);
    const direction = standUpPos.clone().sub(this.world(x, 0, 0));
    return {
      cameraPos: this.world(x * 0.65, 2, 1.2),
      lookAt: this.world(0, 1.06, 0),
      standUpPos,
      standUpYaw: Math.atan2(direction.x, direction.z),
    };
  }
}
