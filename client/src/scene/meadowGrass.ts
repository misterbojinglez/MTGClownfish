import * as THREE from 'three';
import type { Stage } from './stage';
import { NOISE_GLSL, WIND_GLSL } from './environments';
import { onSettings, settings } from '../settings';

/**
 * The meadow's long grass, as real blades standing out of the painted field: tufts of thin tapering blades all
 * around the clearings (never on them, or in the gaps between them, where they'd stand over the cards), bowing to
 * the same gusts that roll across the painted grass (WIND_GLSL), fluttering as they go. One instanced mesh, every
 * blade bent in the vertex shader; its colour follows the field's lush and straw-dry patches. Thistledown drifts on
 * the wind above it (a few hundred points).
 */

const SEGMENTS = 4;
/** blades per square unit of open field (high detail; low has a third) */
const DENSITY = 5.5;
/** the field the blades fill: x, z bounds (beyond it the camera never looks) */
const FIELD = { minX: -56, maxX: 56, minZ: -40, maxZ: 34 };

function bladeGeometry(): THREE.BufferGeometry {
  // a strip of SEGMENTS quads tapering to a point: x across (-0.5..0.5), y up (0..1)
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const y = i / SEGMENTS;
    const w = 0.5 * (1 - y * 0.92);
    pos.push(-w, y, 0, w, y, 0);
  }
  for (let i = 0; i < SEGMENTS; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

const VERTEX = /* glsl */ `
  attribute vec4 blade;   // x, z, height, facing (radians)
  attribute float seed;
  uniform float uTime;
  varying float vY;
  varying vec3 vColor;
  ${NOISE_GLSL}
  ${WIND_GLSL}
  float fbm3(vec2 p) { return noise(p) * 0.57 + noise(p * 2.03) * 0.29 + noise(p * 4.1) * 0.14; }
  void main() {
    vec2 root = blade.xy;
    float h = blade.z;
    float y = position.y;
    float g = gust(root, uTime);
    // the blade's own width and facing, then bowed downwind: a steady lean, more in a gust, and a flutter
    float c = cos(blade.w), s = sin(blade.w);
    vec3 p = vec3(position.x * 0.11 * c, 0.0, position.x * 0.11 * s);
    float flutter = sin(uTime * (2.6 + seed * 2.0) + seed * 40.0 + root.x * 0.3) * (0.06 + 0.12 * g);
    float bow = 0.22 + 0.75 * g + flutter;
    float lean = bow * y * y;
    vec2 dir = normalize(WIND + vec2(sin(seed * 31.0), cos(seed * 17.0)) * 0.35);
    p.xz += dir * lean * h * 0.9;
    // bent blades keep their length: the tip comes down as it goes over
    p.y = h * y * (1.0 - 0.45 * lean * lean);
    p.xz += root;
    vY = y;
    // the field's colour under it: lush to straw, paler where a gust shows the undersides
    float patchA = fbm3(root * 0.035), patchB = fbm3(root * 0.11 + 7.0);
    vec3 base = mix(vec3(0.05, 0.12, 0.02), vec3(0.12, 0.21, 0.035), smoothstep(0.3, 0.72, patchA));
    base = mix(base, vec3(0.27, 0.24, 0.07), smoothstep(0.6, 0.82, patchB) * 0.75);
    vec3 tip = base * 1.6 + vec3(0.07, 0.07, 0.01);
    vColor = mix(base * 0.8, tip, y) * (0.9 + 0.3 * fract(seed * 7.7));
    vColor = mix(vColor, vColor * 1.4 + vec3(0.05, 0.06, 0.02), g * 0.45 * y);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  varying float vY;
  varying vec3 vColor;
  void main() {
    gl_FragColor = vec4(vColor, 1.0);
    #include <colorspace_fragment>
  }
`;

const DOWN_VERTEX = /* glsl */ `
  attribute vec3 spawn;   // x, z, seed
  uniform float uTime;
  varying float vAlpha;
  ${NOISE_GLSL}
  ${WIND_GLSL}
  void main() {
    float seed = spawn.z;
    float life = mix(9.0, 16.0, fract(seed * 7.13));
    float age = fract(uTime / life + seed);
    // carried downwind, rising and dipping on the gusts
    vec2 at = spawn.xy + WIND * age * life * 1.6;
    float g = gust(at, uTime);
    vec3 p = vec3(at.x, 1.2 + age * 3.0 + sin(uTime * 0.9 + seed * 30.0) * 0.6 + g * 1.2, at.y);
    p.x += sin(uTime * 1.3 + seed * 11.0) * 0.5;
    vAlpha = smoothstep(0.0, 0.12, age) * smoothstep(1.0, 0.75, age);
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_PointSize = mix(140.0, 260.0, fract(seed * 13.7)) / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const DOWN_FRAGMENT = /* glsl */ `
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    // a soft white tuft with a brighter heart
    float a = smoothstep(0.5, 0.15, d) * 0.55 + smoothstep(0.12, 0.0, d) * 0.45;
    gl_FragColor = vec4(vec3(1.0, 0.98, 0.9), a * vAlpha * 0.5);
  }
`;

export class MeadowGrass {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh | null = null;
  private readonly material: THREE.ShaderMaterial;
  private readonly down: THREE.Points;
  private mats: THREE.Vector4[] = [];
  private active = false;

  constructor(private readonly stage: Stage) {
    this.material = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 } }, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide });
    const downMat = new THREE.ShaderMaterial({
      uniforms: { uTime: this.material.uniforms.uTime },
      vertexShader: DOWN_VERTEX, fragmentShader: DOWN_FRAGMENT,
      transparent: true, depthWrite: false,
    });
    const n = 110;
    const spawn = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      spawn[i * 3] = FIELD.minX - 20 + Math.random() * (FIELD.maxX - FIELD.minX);
      spawn[i * 3 + 1] = FIELD.minZ + Math.random() * (FIELD.maxZ - FIELD.minZ);
      spawn[i * 3 + 2] = Math.random();
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    dg.setAttribute('spawn', new THREE.BufferAttribute(spawn, 3));
    this.down = new THREE.Points(dg, downMat);
    this.down.frustumCulled = false;
    this.group.add(this.down);
    this.group.visible = false;
    stage.scene.add(this.group);
    stage.onTick((_dt, t) => {
      if (this.active) this.material.uniforms.uTime.value = t;
    });
    onSettings((st) => {
      this.down.visible = st.particles !== 'off';
      dg.setDrawRange(0, st.particles === 'reduced' ? Math.round(n / 3) : n);
      if (this.active) this.build();
    });
  }

  setActive(on: boolean): void {
    this.active = on;
    this.group.visible = on;
    if (on && !this.mesh) this.build();
  }

  /** The mats (world boxes) the blades keep off; they're laid out again around them. */
  setMats(mats: THREE.Vector4[]): void {
    this.mats = mats.map((m) => m.clone());
    if (this.active) this.build();
    else if (this.mesh) this.dispose();
  }

  private dispose(): void {
    if (!this.mesh) return;
    this.group.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh = null;
  }

  /** How far a point is outside every mat (negative inside one). */
  private clearance(x: number, z: number): number {
    let d = Infinity;
    for (const m of this.mats) {
      const qx = Math.abs(x - (m.x + m.z) / 2) - (m.z - m.x) / 2;
      const qz = Math.abs(z - (m.y + m.w) / 2) - (m.w - m.y) / 2;
      const out = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
      d = Math.min(d, out);
    }
    return d;
  }

  private build(): void {
    this.dispose();
    const low = settings.floorDetail === 'low';
    const area = (FIELD.maxX - FIELD.minX) * (FIELD.maxZ - FIELD.minZ);
    const tufts = Math.round((area * DENSITY * (low ? 0.33 : 1)) / 7);
    const blades: number[] = [];
    const seeds: number[] = [];
    for (let i = 0; i < tufts; i++) {
      const x = FIELD.minX + Math.random() * (FIELD.maxX - FIELD.minX);
      const z = FIELD.minZ + Math.random() * (FIELD.maxZ - FIELD.minZ);
      // clear of the clearings and their fringe (the painted clover and flowers sit there), thinning in toward them
      const clear = this.clearance(x, z);
      if (clear < 2.6 || Math.random() > Math.min(1, (clear - 2.6) / 2.5)) continue;
      const n = 4 + Math.floor(Math.random() * 7);
      const tall = 0.55 + Math.random() * 0.6;
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * 0.32;
        blades.push(x + Math.cos(a) * r, z + Math.sin(a) * r, tall * (0.6 + Math.random() * 0.6), Math.random() * Math.PI);
        seeds.push(Math.random());
      }
    }
    const count = seeds.length;
    const geo = new THREE.InstancedBufferGeometry().copy(bladeGeometry() as THREE.InstancedBufferGeometry);
    geo.setAttribute('blade', new THREE.InstancedBufferAttribute(new Float32Array(blades), 4));
    geo.setAttribute('seed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 1));
    geo.instanceCount = count;
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.frustumCulled = false;
    this.mesh = mesh;
    this.group.add(mesh);
    this.stage.wake();
  }
}
