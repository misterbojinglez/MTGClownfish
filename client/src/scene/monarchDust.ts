import * as THREE from 'three';
import { pointScale } from './insets';
import type { Stage } from './stage';

/**
 * Golden dust motes drifting up over the monarch's mat: one small additive point cloud, moved to whichever mat
 * holds the crown (hidden while nobody does). The motes rise slowly, sway, and fade in and out at the ends of
 * their climb, so the loop never shows.
 */
const COUNT = 70;
const RISE = 3.2;

export class MonarchDust {
  private readonly points: THREE.Points;
  private readonly seeds = new Float32Array(COUNT * 4);
  private readonly box = new THREE.Vector4();
  private time = 0;

  constructor(stage: Stage) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
    geo.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(COUNT), 1));
    for (let i = 0; i < COUNT; i++) {
      this.seeds[i * 4] = Math.random();
      this.seeds[i * 4 + 1] = Math.random();
      this.seeds[i * 4 + 2] = Math.random();
      this.seeds[i * 4 + 3] = 0.25 + Math.random() * 0.5;
    }
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color('#ffd76a') }, uInset: pointScale },
      vertexShader: `uniform float uInset; attribute float alpha; varying float vA;
        void main() { vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = 9.0 * uInset * (40.0 / -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; varying float vA;
        void main() { float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(uColor * (1.0 + a), a * vA); }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
    stage.scene.add(this.points);
    stage.onTick((dt) => this.tick(dt));
  }

  /** The monarch's mat as a world box (minX, minZ, maxX, maxZ), or null when nobody holds the crown. */
  setMat(mat: THREE.Vector4 | null): void {
    this.points.visible = !!mat;
    if (mat) this.box.copy(mat);
  }

  private tick(dt: number): void {
    if (!this.points.visible) return;
    this.time += dt;
    const pos = this.points.geometry.attributes.position as THREE.BufferAttribute;
    const alpha = this.points.geometry.attributes.alpha as THREE.BufferAttribute;
    const { x: x0, y: z0, z: x1, w: z1 } = this.box;
    for (let i = 0; i < COUNT; i++) {
      const sx = this.seeds[i * 4];
      const sz = this.seeds[i * 4 + 1];
      const phase = this.seeds[i * 4 + 2];
      const speed = this.seeds[i * 4 + 3];
      const t = (phase + this.time * speed * 0.12) % 1;
      const sway = Math.sin(this.time * 0.8 + phase * 20) * 0.35;
      pos.setXYZ(i, x0 + (x1 - x0) * sx + sway, 0.2 + t * RISE, z0 + (z1 - z0) * sz + Math.cos(this.time * 0.6 + phase * 13) * 0.25);
      alpha.setX(i, Math.sin(t * Math.PI) * 0.75);
    }
    pos.needsUpdate = true;
    alpha.needsUpdate = true;
  }
}
