import * as THREE from 'three';
import type { Stage } from './stage';
import { NOISE_GLSL, WIND_GLSL, PATCH_HUES, grassLenAt } from './environments';
import { onSettings, settings } from '../settings';
import { FIELD, matClearance, openGround, scatter } from './envLife';
import { Goat } from './goat';
import { Clouds, CLOUD_GLSL } from './clouds';

/**
 * The meadow's long grass, as real blades standing out of the painted field: tufts of thin tapering blades all
 * around the clearings (never on them, or in the gaps between them, where they'd stand over the cards), bowing to
 * the same gusts that roll across the painted grass (WIND_GLSL), fluttering as they go. One instanced mesh, every
 * blade bent in the vertex shader; its colour follows the field's lush and straw-dry patches. Thistledown drifts on
 * the wind above it (a few hundred points).
 *
 * The field has its character: swathes of long grass and shorter sward (grassLen, shared with the floor), a few
 * patches of wildflowers standing up out of it, each mostly one kind (the floor crowds them with painted blooms too),
 * and a goat (goat.ts) cropping her lawns short. The patches and lawns are placed where the camera sees them
 * (uSpots on the floor).
 */

const SEGMENTS = 4;
/** blades per square unit of open field (high detail; low has a third) */
const DENSITY = 5.5;
const FLOWER_PATCHES = 5;
const LAWNS = 3;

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


/**
 * Blades and flowers shrink away inside the mats (and a little round them): they're laid out clear of the mats, so
 * this only shows while the mats move (a table rearranging itself), parting the grass ahead of them.
 */
const KEEP_GLSL = /* glsl */ `
  uniform vec4 uKeep[4];
  uniform int uKeepN;
  float keepOff(vec2 q, float lo, float hi) {
    float d = 1e5;
    for (int i = 0; i < 4; i++) {
      if (i >= uKeepN) break;
      vec4 b = uKeep[i];
      vec2 c = (b.xy + b.zw) * 0.5;
      vec2 e = max((b.zw - b.xy) * 0.5, vec2(0.0));
      vec2 dd = abs(q - c) - e;
      d = min(d, length(max(dd, 0.0)) + min(max(dd.x, dd.y), 0.0));
    }
    return smoothstep(lo, hi, d);
  }
`;

const VERTEX = /* glsl */ `
  attribute vec4 blade;   // x, z, height, facing (radians)
  attribute float seed;
  uniform float uTime;
  varying float vY;
  varying vec3 vColor;
  ${NOISE_GLSL}
  ${WIND_GLSL}
  ${CLOUD_GLSL}
  ${KEEP_GLSL}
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
    p *= keepOff(root, 0.3, 1.8);
    p.xz += root;
    vY = y;
    // the field's colour under it: lush to straw, paler where a gust shows the undersides
    float patchA = fbm3(root * 0.035), patchB = fbm3(root * 0.11 + 7.0);
    vec3 base = mix(vec3(0.05, 0.12, 0.02), vec3(0.12, 0.21, 0.035), smoothstep(0.3, 0.72, patchA));
    base = mix(base, vec3(0.27, 0.24, 0.07), smoothstep(0.6, 0.82, patchB) * 0.75);
    vec3 tip = base * 1.6 + vec3(0.07, 0.07, 0.01);
    vColor = mix(base * 0.8, tip, y) * (0.9 + 0.3 * fract(seed * 7.7));
    vColor = mix(vColor, vColor * 1.4 + vec3(0.05, 0.06, 0.02), g * 0.45 * y);
    vColor *= cloudShade(p.xz);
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

/** A flower: a stem (part 0) and an upturned head (part 1, uv across it), both bowing to the wind like the blades. */
function flowerGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const part: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= 3; i++) {
    const y = i / 3;
    pos.push(-0.5, y, 0, 0.5, y, 0);
    uv.push(0, y, 1, y);
    part.push(0, 0);
  }
  for (let i = 0; i < 3; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  // the head: a fan of triangles round its centre, lying flat
  const base = pos.length / 3;
  pos.push(0, 1, 0);
  uv.push(0.5, 0.5);
  part.push(1);
  const n = 10;
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * Math.PI * 2;
    pos.push(Math.cos(a), 1, Math.sin(a));
    uv.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
    part.push(1);
  }
  for (let k = 0; k < n; k++) idx.push(base, base + 1 + k, base + 2 + k);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
  g.setIndex(idx);
  return g;
}

const FLOWER_VERTEX = /* glsl */ `
  attribute vec4 flower;   // x, z, height, head size
  attribute vec3 tint;
  attribute float seed;
  attribute float part;
  uniform float uTime;
  varying vec2 vUv;
  varying float vPart;
  varying vec3 vColor;
  ${NOISE_GLSL}
  ${WIND_GLSL}
  ${CLOUD_GLSL}
  ${KEEP_GLSL}
  void main() {
    vec2 root = flower.xy;
    float h = flower.z;
    float g = gust(root, uTime);
    float flutter = sin(uTime * (2.0 + seed * 1.5) + seed * 40.0) * (0.05 + 0.1 * g);
    float bow = 0.15 + 0.55 * g + flutter;
    vec2 dir = normalize(WIND + vec2(sin(seed * 31.0), cos(seed * 17.0)) * 0.4);
    float y = part > 0.5 ? 1.0 : position.y;
    float lean = bow * y * y;
    vec3 p = vec3(0.0, h * y * (1.0 - 0.4 * lean * lean), 0.0);
    p.xz += dir * lean * h * 0.8;
    if (part > 0.5) {
      // the head, nodding a little with the stem
      p.xz += position.xz * flower.w;
      p.y += dot(position.xz, dir) * flower.w * -0.4 * bow;
    } else {
      float a = seed * 6.28;
      p.xz += vec2(cos(a), sin(a)) * position.x * 0.035;
    }
    p *= keepOff(root, 0.2, 1.2);
    p.xz += root;
    vUv = uv;
    vPart = part;
    vColor = tint * cloudShade(root);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const FLOWER_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying float vPart;
  varying vec3 vColor;
  void main() {
    vec3 c;
    if (vPart > 0.5) {
      // petals round a golden eye
      vec2 q = vUv - 0.5;
      float r = length(q) * 2.0;
      float petals = 0.62 + 0.38 * abs(cos(atan(q.y, q.x) * 2.5));
      if (r > petals) discard;
      c = mix(vColor * (0.75 + 0.35 * r), vec3(0.75, 0.5, 0.05), smoothstep(0.32, 0.2, r));
    } else {
      c = vec3(0.06, 0.11, 0.025) * (0.8 + 0.4 * vUv.y);
    }
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }
`;

export class MeadowGrass {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh | null = null;
  private flowers: THREE.Mesh | null = null;
  private readonly material: THREE.ShaderMaterial;
  private readonly flowerMaterial: THREE.ShaderMaterial;
  private readonly goat: Goat;
  private readonly clouds = new Clouds();
  /** where the patches and lawns are (world x, z, radius), and when they should be placed again */
  private patches: { x: number; z: number; r: number }[] = [];
  private lawns: { x: number; z: number; r: number }[] = [];
  private placeTimer = 0;
  private readonly down: THREE.Points;
  private mats: THREE.Vector4[] = [];
  private active = false;
  /** the mats as drawn right now (keepOff in the shaders) */
  private readonly keep = { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) };
  private readonly keepN = { value: 0 };

  constructor(private readonly stage: Stage) {
    this.material = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uKeep: this.keep, uKeepN: this.keepN, ...this.clouds.uniforms }, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide });
    this.flowerMaterial = new THREE.ShaderMaterial({ uniforms: { uTime: this.material.uniforms.uTime, uKeep: this.keep, uKeepN: this.keepN, ...this.clouds.uniforms }, vertexShader: FLOWER_VERTEX, fragmentShader: FLOWER_FRAGMENT, side: THREE.DoubleSide });
    this.goat = new Goat(stage, (x, z) => this.clouds.shadeAt(x, z));
    this.group.add(this.clouds.sheet);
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
      if (!this.active) return;
      this.material.uniforms.uTime.value = t;
      this.clouds.tick(t);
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
    if (on) {
      if (!this.patches.length) this.place();
      else this.writeSpots();
      if (!this.mesh) this.build();
    }
    this.goat.setActive(on);
  }

  /**
   * The mats (world boxes) the blades keep off; they're laid out again around them. The patches and lawns are
   * placed once the camera has settled on the new table (they go where it can see them).
   */
  /** Where the mats are drawn this moment (they may be moving): the blades and flowers inside them shrink away. */
  keepOff(mats: THREE.Vector4[]): void {
    mats.slice(0, 4).forEach((m, i) => this.keep.value[i].copy(m));
    this.keepN.value = Math.min(4, mats.length);
  }

  setMats(mats: THREE.Vector4[]): void {
    this.mats = mats.map((m) => m.clone());
    window.clearTimeout(this.placeTimer);
    if (this.active) {
      this.build();
      this.placeTimer = window.setTimeout(() => this.active && this.place(), 1000);
    } else {
      this.patches = [];
      this.dispose();
    }
  }

  /** Wildflower patches and the goat's lawns, on open ground in view, apart from each other. */
  private place(): void {
    const ground = openGround(this.stage, this.mats, 3.4, 16);
    const lawns = scatter(ground.filter((g) => g.clear > 4.2), LAWNS, 9);
    this.lawns = lawns.map((g) => ({ x: g.x, z: g.z, r: 3 + Math.random() * 1.5 }));
    const patches = scatter(ground, FLOWER_PATCHES, 7, this.lawns);
    this.patches = patches.map((g) => ({ x: g.x, z: g.z, r: Math.min(g.clear - 1.2, 2.2 + Math.random() * 1.4) }));
    this.writeSpots();
    this.goat.setGround(this.mats, this.lawns, this.active);
    if (this.active) this.build();
  }

  private writeSpots(): void {
    const u = this.stage.lifeUniforms;
    const spots = u.uSpots.value as THREE.Vector4[];
    let n = 0;
    for (const p of this.patches) spots[n++].set(p.x, p.z, p.r, 0);
    for (const l of this.lawns) spots[n++].set(l.x, l.z, l.r, 1);
    u.uSpotCount.value = n;
  }

  private dispose(): void {
    for (const m of [this.mesh, this.flowers]) {
      if (!m) continue;
      this.group.remove(m);
      m.geometry.dispose();
    }
    this.mesh = null;
    this.flowers = null;
  }

  /** How far a point is outside every mat (negative inside one). */
  private clearance(x: number, z: number): number {
    return matClearance(this.mats, x, z);
  }

  /** Inside a flower patch, 0..1. */
  private inPatch(x: number, z: number): number {
    let k = 0;
    for (const p of this.patches) k = Math.max(k, 1 - Math.hypot(x - p.x, z - p.z) / p.r);
    return k;
  }

  /** The flowers: crowded in each patch, mostly its own kind, and a few strays out in the long grass. */
  private buildFlowers(low: boolean): void {
    const data: number[] = [];
    const tints: number[] = [];
    const seeds: number[] = [];
    const push = (x: number, z: number, hue: [number, number, number], tall: number) => {
      if (this.clearance(x, z) < 1.6) return;
      const v = 0.85 + Math.random() * 0.3;
      data.push(x, z, tall * (0.75 + Math.random() * 0.5), 0.13 + Math.random() * 0.09);
      tints.push(hue[0] * v, hue[1] * v, hue[2] * v);
      seeds.push(Math.random());
    };
    this.patches.forEach((p, i) => {
      const n = Math.round(p.r * p.r * Math.PI * (low ? 1.2 : 3.2));
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2;
        const r = p.r * Math.sqrt(Math.random()) * 0.95;
        const own = Math.random() < 0.78;
        const hue = own ? PATCH_HUES[i % PATCH_HUES.length] : PATCH_HUES[Math.floor(Math.random() * PATCH_HUES.length)];
        push(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, hue, 0.75);
      }
    });
    const strays = low ? 25 : 70;
    for (let k = 0; k < strays; k++) {
      const x = FIELD.minX + Math.random() * (FIELD.maxX - FIELD.minX);
      const z = FIELD.minZ + Math.random() * (FIELD.maxZ - FIELD.minZ);
      if (this.clearance(x, z) < 3) continue;
      push(x, z, PATCH_HUES[Math.floor(Math.random() * PATCH_HUES.length)], 0.9);
    }
    if (!seeds.length) return;
    const geo = new THREE.InstancedBufferGeometry().copy(flowerGeometry() as THREE.InstancedBufferGeometry);
    geo.setAttribute('flower', new THREE.InstancedBufferAttribute(new Float32Array(data), 4));
    geo.setAttribute('tint', new THREE.InstancedBufferAttribute(new Float32Array(tints), 3));
    geo.setAttribute('seed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 1));
    geo.instanceCount = seeds.length;
    const mesh = new THREE.Mesh(geo, this.flowerMaterial);
    mesh.frustumCulled = false;
    this.flowers = mesh;
    this.group.add(mesh);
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
      // the long grass grows in swathes: tall dense tufts there, only the odd short one in the sward and on lawns
      const len = grassLenAt(x, z, this.lawns);
      if (Math.random() > 0.12 + 0.88 * Math.min(1, Math.max(0, (len - 0.15) / 0.45))) continue;
      if (Math.random() < this.inPatch(x, z) * 0.6) continue;
      const n = 3 + Math.floor(Math.random() * (3 + 7 * len));
      const tall = (0.55 + Math.random() * 0.6) * (0.4 + 1.1 * len);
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
    this.buildFlowers(low);
    this.stage.wake();
  }
}
