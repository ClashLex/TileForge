import * as THREE from "three";

const DEFAULT_MAX_PARTICLES = 512;

/**
 * Pre-allocated instanced voxel particle pool with zero per-frame allocations.
 * Uses swap-remove compaction so the GPU only draws live particles.
 */
export class ParticlePool {
  readonly mesh: THREE.InstancedMesh;
  private readonly capacity: number;
  private readonly geometry: THREE.BoxGeometry;
  private readonly material: THREE.MeshBasicMaterial;

  private activeCount = 0;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly rx: Float32Array;
  private readonly ry: Float32Array;
  private readonly rz: Float32Array;
  private readonly vrx: Float32Array;
  private readonly vry: Float32Array;
  private readonly vrz: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly size: Float32Array;
  private readonly cr: Float32Array;
  private readonly cg: Float32Array;
  private readonly cb: Float32Array;

  private readonly dummyPos = new THREE.Vector3();
  private readonly dummyScale = new THREE.Vector3();
  private readonly dummyEuler = new THREE.Euler();
  private readonly dummyQuat = new THREE.Quaternion();
  private readonly dummyMat = new THREE.Matrix4();
  private readonly dummyColor = new THREE.Color();

  private disposed = false;

  constructor(capacity = DEFAULT_MAX_PARTICLES) {
    this.capacity = capacity;
    this.geometry = new THREE.BoxGeometry(1, 1, 1);
    // MeshBasicMaterial with toneMapped false keeps sparks crisp & vibrant.
    // Do NOT enable vertexColors: instanceColor is handled automatically by Three.js.
    this.material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    this.mesh.name = "particle_pool";
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    // Pre-allocate instanceColor buffer so shaders compile cleanly on frame 1.
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(
      new Float32Array(capacity * 3),
      3
    );
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);

    this.px = new Float32Array(capacity);
    this.py = new Float32Array(capacity);
    this.pz = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.vz = new Float32Array(capacity);
    this.rx = new Float32Array(capacity);
    this.ry = new Float32Array(capacity);
    this.rz = new Float32Array(capacity);
    this.vrx = new Float32Array(capacity);
    this.vry = new Float32Array(capacity);
    this.vrz = new Float32Array(capacity);
    this.age = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
    this.cr = new Float32Array(capacity);
    this.cg = new Float32Array(capacity);
    this.cb = new Float32Array(capacity);
  }

  spawnBurst(
    wx: number,
    wy: number,
    wz: number,
    count: number,
    colorHex: number | string,
    speed = 5,
    size = 0.14
  ): void {
    if (this.disposed || count <= 0) return;

    this.dummyColor.set(colorHex);
    const baseR = this.dummyColor.r;
    const baseG = this.dummyColor.g;
    const baseB = this.dummyColor.b;

    let colorDirty = false;
    let matrixDirty = false;

    for (let k = 0; k < count; k++) {
      let i: number;
      if (this.activeCount < this.capacity) {
        i = this.activeCount++;
      } else {
        // Overwrite a random older slot when completely saturated.
        i = Math.floor(Math.random() * this.capacity);
      }

      const angle = Math.random() * Math.PI * 2;
      const spd = speed * (0.45 + Math.random() * 0.85);
      const lift = speed * (0.35 + Math.random() * 0.65);

      this.px[i] = wx + (Math.random() - 0.5) * 0.28;
      this.py[i] = wy + (Math.random() - 0.5) * 0.28;
      this.pz[i] = wz + (Math.random() - 0.5) * 0.36;

      this.vx[i] = Math.cos(angle) * spd;
      this.vy[i] = Math.sin(angle) * spd * 0.45 + lift;
      this.vz[i] = (Math.random() - 0.5) * spd * 0.7;

      this.rx[i] = Math.random() * Math.PI * 2;
      this.ry[i] = Math.random() * Math.PI * 2;
      this.rz[i] = Math.random() * Math.PI * 2;
      this.vrx[i] = (Math.random() - 0.5) * 10;
      this.vry[i] = (Math.random() - 0.5) * 10;
      this.vrz[i] = (Math.random() - 0.5) * 10;

      this.age[i] = 0;
      this.life[i] = 0.28 + Math.random() * 0.42;
      this.size[i] = size * (0.65 + Math.random() * 0.7);

      const bright = 0.86 + Math.random() * 0.28;
      this.cr[i] = Math.min(1, baseR * bright);
      this.cg[i] = Math.min(1, baseG * bright);
      this.cb[i] = Math.min(1, baseB * bright);

      this.dummyColor.setRGB(this.cr[i], this.cg[i], this.cb[i]);
      this.mesh.setColorAt(i, this.dummyColor);
      this.writeMatrix(i, this.size[i]);

      colorDirty = true;
      matrixDirty = true;
    }

    this.mesh.count = this.activeCount;
    if (matrixDirty) this.mesh.instanceMatrix.needsUpdate = true;
    if (colorDirty && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  update(dt: number, floorWorldY = -999): void {
    if (this.disposed || this.activeCount === 0) return;

    const gravity = -19.0;
    const drag = Math.max(0, 1 - 1.3 * dt);
    let i = 0;
    let colorDirty = false;

    while (i < this.activeCount) {
      const nextAge = this.age[i] + dt;
      if (nextAge >= this.life[i]) {
        const last = --this.activeCount;
        if (i < last) {
          this.swapSlot(i, last);
          colorDirty = true;
        }
        continue;
      }

      this.age[i] = nextAge;
      this.vy[i] += gravity * dt;
      this.vx[i] *= drag;
      this.vz[i] *= drag;

      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;

      const t = nextAge / this.life[i];
      const curSize = this.size[i] * (1 - t * t * 0.92);
      const half = curSize * 0.5;

      if (this.py[i] - half < floorWorldY && this.vy[i] < 0) {
        this.py[i] = floorWorldY + half;
        this.vy[i] = Math.abs(this.vy[i]) * 0.42;
        this.vx[i] *= 0.72;
        this.vz[i] *= 0.72;
      }

      this.rx[i] += this.vrx[i] * dt;
      this.ry[i] += this.vry[i] * dt;
      this.rz[i] += this.vrz[i] * dt;

      this.writeMatrix(i, curSize);
      i++;
    }

    this.mesh.count = this.activeCount;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (colorDirty && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  clear(): void {
    this.activeCount = 0;
    this.mesh.count = 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.geometry.dispose();
    this.material.dispose();
  }

  private swapSlot(dst: number, src: number): void {
    this.px[dst] = this.px[src];
    this.py[dst] = this.py[src];
    this.pz[dst] = this.pz[src];
    this.vx[dst] = this.vx[src];
    this.vy[dst] = this.vy[src];
    this.vz[dst] = this.vz[src];
    this.rx[dst] = this.rx[src];
    this.ry[dst] = this.ry[src];
    this.rz[dst] = this.rz[src];
    this.vrx[dst] = this.vrx[src];
    this.vry[dst] = this.vry[src];
    this.vrz[dst] = this.vrz[src];
    this.age[dst] = this.age[src];
    this.life[dst] = this.life[src];
    this.size[dst] = this.size[src];
    this.cr[dst] = this.cr[src];
    this.cg[dst] = this.cg[src];
    this.cb[dst] = this.cb[src];
    this.dummyColor.setRGB(this.cr[dst], this.cg[dst], this.cb[dst]);
    this.mesh.setColorAt(dst, this.dummyColor);
  }

  private writeMatrix(i: number, scale: number): void {
    this.dummyPos.set(this.px[i], this.py[i], this.pz[i]);
    this.dummyEuler.set(this.rx[i], this.ry[i], this.rz[i]);
    this.dummyQuat.setFromEuler(this.dummyEuler);
    this.dummyScale.set(scale, scale, scale);
    this.dummyMat.compose(this.dummyPos, this.dummyQuat, this.dummyScale);
    this.mesh.setMatrixAt(i, this.dummyMat);
  }
}
