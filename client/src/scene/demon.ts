import * as THREE from 'three';
import gsap from 'gsap';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Stage } from './stage';
import { NOISE_GLSL } from './environments';
import { Frame, type Magic } from './magic';
import { settings } from '../settings';
import { sfx } from '../audio';

/**
 * The ritual circle's defeat: the ground in the lost player's mat breaks open round a pit of fire and a demon rises out of
 * it, black, horned and winged. He spreads his wings, raises his arms and roars; then he sweeps his arms over the mat and
 * flames pour out across it, taking everything of theirs. He folds his wings round himself and sinks back into the pit, which closes
 * after him, and the mat is left charred, under ash, with a heap of it where each card lay.
 *
 * The demon is one skinned body built in Blender (arenas/ritual/demon.py). Nothing is keyframed there: his limbs are aimed here, each at a
 * direction in his own axes, from a handful of poses blended by the clock. He leans away from the camera as he stands, since it
 * looks almost straight down: upright, he'd show it only the top of his head. The pit, the fire's spread and the burnt ground are the floor
 * shader's (environments.ts RITUAL_MAIN: uRift, uMatLost); the flames, the ash heaps and the sparks are drawn here.
 */

/** something of theirs on the mat */
export interface Offering {
  at: THREE.Vector3;
  /** half its width and length as it lies unturned, and its turn about the vertical */
  half: THREE.Vector2;
  turn: number;
  /** how far it has burnt, 0..1 */
  burn(v: number): void;
  /** nothing left of it (or the whole thing was cut short) */
  gone(): void;
}

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');

/** the beats, in seconds */
const OPEN = 0.25, RISE = 0.95, UP = 2.7, SPREAD = 2.45, ROAR = 3.0, FIRE = 3.7, BURNT = 6.0, WRAP = 5.95, SINK = 6.55, UNDER = 7.95, CLOSE = 7.6, END = 9.0;
/** how long a card takes to burn away */
const BURN = 0.95;
/** the pit's radius (his own units), how far he leans back from upright, and how far down he starts (his horns reach about 11 over his hips) */
const HOLE = 2.5;
const LEAN = THREE.MathUtils.degToRad(56), DEPTH = 13.6;
/** how many can be out at once (every opponent at a table of four), and how many ash heaps there's room for */
const POOL = 3, HEAPS = 180;
const FLAMES = 130, WREATH = 34;

// ---- his poses: which way each bone points, in his own axes (x his left, y up, z the way he faces), for his left side ----------

type Dir = readonly [number, number, number];
const LIMBS = ['Arm', 'Fore', 'Hand', 'WingA', 'WingB', 'Wing1', 'Wing2', 'Wing3', 'Wing4'] as const;
type Limb = (typeof LIMBS)[number];
type Pose = Record<Limb, Dir>;
/** what each bone hangs from (null: his chest) */
const FROM: Record<Limb, Limb | null> = { Arm: null, Fore: 'Arm', Hand: 'Fore', WingA: null, WingB: 'WingA', Wing1: 'WingB', Wing2: 'WingB', Wing3: 'WingB', Wing4: 'WingB' };
/** as he was built (demon.py) */
const REST: Pose = {
  Arm: [0.74, -0.665, 0.1], Fore: [0.7, -0.64, 0.32], Hand: [0.7, -0.65, 0.3],
  WingA: [2.65, 3.3, -0.4], WingB: [4.1, 1.2, -0.05], Wing1: [6.6, -0.6, 0.1], Wing2: [5.4, -5.5, 0.1], Wing3: [1.8, -8.8, 0.1], Wing4: [-2.2, -9.9, 0.1],
};
/** arms crossed on his chest, wings shut behind him */
const FOLDED: Pose = {
  Arm: [0.42, -0.86, 0.34], Fore: [-0.62, 0.3, 0.72], Hand: [-0.7, 0.62, 0.35],
  WingA: [0.5, 0.86, -0.2], WingB: [0.35, -0.93, -0.12], Wing1: [0.1, -1, -0.05], Wing2: [0.0, -1, 0.02], Wing3: [-0.1, -1, 0.06], Wing4: [-0.2, -0.98, 0.1],
};
/** arms flung up, wings at their widest */
const RAISED: Pose = {
  Arm: [0.86, 0.46, 0.2], Fore: [0.42, 0.9, 0.16], Hand: [0.34, 0.86, 0.38],
  WingA: [0.66, 0.75, -0.1], WingB: [0.92, 0.4, 0.04], Wing1: [0.98, 0.2, 0.1], Wing2: [0.84, -0.54, 0.12], Wing3: [0.38, -0.92, 0.12], Wing4: [-0.12, -0.99, 0.1],
};
/** an arm at the end of its sweep, thrown out over the mat */
const CAST: Pose = {
  ...RAISED, Arm: [0.88, -0.22, 0.42], Fore: [0.72, -0.3, 0.62], Hand: [0.7, -0.1, 0.7],
  WingA: [0.7, 0.68, 0.05], WingB: [0.95, 0.22, 0.2], Wing1: [0.95, -0.02, 0.28], Wing2: [0.74, -0.62, 0.26], Wing3: [0.3, -0.93, 0.22], Wing4: [-0.12, -0.98, 0.15],
};
/** wings drawn round him like a cloak, arms within */
const WRAPPED: Pose = {
  ...FOLDED, WingA: [0.52, 0.78, 0.34], WingB: [0.06, -0.86, 0.5], Wing1: [-0.3, -0.92, 0.25], Wing2: [-0.12, -0.98, 0.16], Wing3: [0.02, -1, 0.08], Wing4: [0.14, -0.98, 0],
};

const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);
const r = (a: number, b: number) => a + Math.random() * (b - a);
const particles = () => (settings.particles === 'off' ? 0 : settings.particles === 'reduced' ? 0.45 : 1);

/** Everything the demon is lit by, shared by his materials. */
interface Glow {
  uFire: THREE.IUniform<number>;
  uEye: THREE.IUniform<number>;
  /** where his hips are, which way he stands, and his size: how high up him a point is */
  uBase: THREE.IUniform<THREE.Vector4>;
  uAxis: THREE.IUniform<THREE.Vector3>;
  uTime: THREE.IUniform<number>;
  /** how far over the pit's near rim he may hang */
  uOver: THREE.IUniform<number>;
}

/**
 * What of him is still down in the pit isn't drawn (the floor doesn't hide it: it writes no depth): below ground, or, seen from
 * the camera, this side of the pit's near rim. Once he's out his wings may hang over the rim (uOver, how far).
 */
function underground(s: THREE.WebGLProgramParametersWithUniforms, glow: Glow): void {
  Object.assign(s.uniforms, glow);
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  s.fragmentShader = s.fragmentShader.replace('void main() {', /* glsl */ `
    uniform vec4 uBase; uniform vec3 uAxis; uniform float uOver; varying vec3 vAt;
    void main() {
      if (vAt.y < 0.03) discard;
      vec2 seen = vAt.xz + (vAt.xz - cameraPosition.xz) * vAt.y / (cameraPosition.y - vAt.y) - uBase.xz;
      vec2 back = normalize(uAxis.xz);
      float hole = ${HOLE.toFixed(2)} * uBase.w, side = dot(seen, vec2(-back.y, back.x)) / (hole * 1.5);
      if (-dot(seen, back) > hole * 0.9 * sqrt(max(1.0 - side * side, 0.0)) + uOver) discard;`);
}

/** His hide, horns and wings: near black, lit by the fire he stands in and rimmed by the violet night; the wings glow through. */
function hide(kind: 'skin' | 'horn' | 'wing', glow: Glow): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: kind === 'horn' ? '#1f1b1a' : kind === 'wing' ? '#0d090c' : '#100d10', roughness: kind === 'horn' ? 0.38 : 0.55, metalness: 0, vertexColors: true,
    side: kind === 'wing' ? THREE.DoubleSide : THREE.FrontSide,
  });
  m.onBeforeCompile = (s) => {
    underground(s, glow);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      uniform float uFire; uniform float uTime;
      ${NOISE_GLSL}`)
      // (the vertex colours are his hollows, not a tint)
      .replace('#include <color_fragment>', kind === 'wing' ? '' : 'diffuseColor.rgb *= 0.25 + 0.75 * vColor.r;')
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        {
          vec3 Vv = normalize(vViewPosition), Nv = normalize(normal);
          float up = dot(vAt - uBase.xyz, uAxis) / uBase.w;
          float rim = pow(1.0 - abs(dot(Nv, Vv)), 2.4);
          vec3 below = normalize((viewMatrix * vec4(uBase.xyz + uAxis * uBase.w * -1.0 + cross(uAxis, vec3(1.0, 0.0, 0.0)) * -3.0 * uBase.w - vAt, 0.0)).xyz);
          float flick = 0.86 + 0.14 * sin(uTime * 13.0 + up) * sin(uTime * 7.7);
          float near_ = exp(-max(up, 0.0) * 0.2);
          ${kind === 'wing' ? /* glsl */ `
          // fire seen through the skin, darker toward the bones and in its folds; veins
          float bone = vColor.g;
          vec2 q = vec2(up, length(cross(vAt - uBase.xyz, uAxis)) / uBase.w);
          float vein = smoothstep(0.05, 0.0, abs(noise(q * vec2(1.3, 1.1)) - 0.5)) * 0.6;
          float thin = (0.35 + 0.65 * noise(q * 0.7 + 3.0)) * (1.0 - bone) * (1.0 - 0.6 * vein);
          totalEmissiveRadiance += vec3(0.42, 0.035, 0.02) * thin * (0.05 + 0.3 * uFire) * flick * (0.12 + near_);
          totalEmissiveRadiance += vec3(0.32, 0.14, 0.8) * rim * 0.22;` : /* glsl */ `
          float lit = pow(max(dot(Nv, below), 0.0), 1.3);
          float open_ = vColor.r;
          totalEmissiveRadiance += vec3(1.0, 0.3, 0.05) * lit * lit * (0.1 + 0.9 * open_) * near_ * (0.1 + uFire) * flick * 0.5;
          // embers down in his hollows
          totalEmissiveRadiance += vec3(1.0, 0.2, 0.02) * smoothstep(0.55, 0.15, open_) * smoothstep(0.4, 0.75, noise(vAt.xz * 2.3 / uBase.w + vAt.y)) * uFire * 0.3;
          totalEmissiveRadiance += (vec3(0.42, 0.2, 1.0) * smoothstep(-1.0, 5.0, up) + vec3(1.0, 0.35, 0.08) * near_ * uFire) * rim * (0.3 + 0.7 * open_) * 0.6;`}
        }`);
  };
  m.customProgramCacheKey = () => `demon-${kind}`;
  return m;
}

/** One demon: his body and bones, and the flames of his coming. */
class Fiend {
  readonly pivot = new THREE.Group();
  readonly body: THREE.Object3D;
  private readonly bones = new Map<string, THREE.Object3D>();
  readonly glow: Glow = { uFire: { value: 0 }, uEye: { value: 0 }, uBase: { value: new THREE.Vector4(0, 0, 0, 1) }, uAxis: { value: new THREE.Vector3(0, 1, 0) }, uTime: { value: 0 }, uOver: { value: 0 } };
  private readonly eyes = Object.assign(new THREE.MeshBasicMaterial({ color: '#000000' }), { onBeforeCompile: (s: THREE.WebGLProgramParametersWithUniforms) => underground(s, this.glow), customProgramCacheKey: () => 'demon-eyes' });
  readonly flames: Flames;
  tween: gsap.core.Tween | null = null;
  finish: (() => void) | null = null;

  constructor(template: THREE.Object3D, scene: THREE.Group) {
    this.body = SkeletonUtils.clone(template);
    const mats: Record<string, THREE.Material> = { DemonSkin: hide('skin', this.glow), DemonHorn: hide('horn', this.glow), DemonWing: hide('wing', this.glow), DemonEyes: this.eyes };
    this.body.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if ((o as THREE.Bone).isBone) this.bones.set(o.name, o);
      if (!mesh.isMesh) return;
      mesh.material = mats[(mesh.material as THREE.Material).name] ?? mats.DemonSkin;
      mesh.frustumCulled = false;
    });
    this.pivot.rotation.order = 'YXZ';
    this.pivot.add(this.body);
    this.pivot.visible = false;
    this.flames = new Flames();
    scene.add(this.pivot, this.flames.mesh);
  }

  /** Eyes and throat, how bright: 0 shut. */
  eye(v: number): void {
    this.eyes.color.setRGB(3.4 * v, 1.55 * v, 0.32 * v);
  }

  hand(side: 'L' | 'R', out: THREE.Vector3): THREE.Vector3 {
    return this.bones.get(`Claw${side}`)!.getWorldPosition(out);
  }

  /** Each side's limbs aimed between two poses; `lean` bends his back (forward +), `turn` twists it, `nod` and `jaw` his head. */
  pose(left: [Pose, Pose, number], right: [Pose, Pose, number], lean: number, turn: number, nod: number, jaw: number): void {
    const set = (name: string, x: number, y: number, z: number) => this.bones.get(name)?.rotation.set(x, y, z);
    set('Spine', lean * 0.5, turn * 0.5, 0);
    set('Chest', lean * 0.5, turn * 0.5, 0);
    set('Neck', nod * 0.4, -turn * 0.4, 0);
    set('Head', nod * 0.6, -turn * 0.5, 0);
    set('Jaw', jaw, 0, 0);
    for (const [side, s, [a, b, k]] of [['L', 1, left], ['R', -1, right]] as const) {
      const at: Partial<Record<Limb, THREE.Quaternion>> = {};
      for (const limb of LIMBS) {
        const u = REST[limb], p = a[limb], q = b[limb];
        const from = V1.set(u[0] * s, u[1], u[2]).normalize();
        const to = V2.set(p[0] * s, p[1], p[2]).normalize().lerp(V3.set(q[0] * s, q[1], q[2]).normalize(), k).normalize();
        const turn_ = (at[limb] = new THREE.Quaternion().setFromUnitVectors(from, to));
        const above = FROM[limb] ? at[FROM[limb]!]! : null;
        const bone = this.bones.get(limb + side);
        if (!bone) continue;
        bone.quaternion.copy(turn_);
        if (above) bone.quaternion.premultiply(Q1.copy(above).invert());
      }
    }
  }
}

const V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3(), Q1 = new THREE.Quaternion();

/** Tongues of flame, each a card facing the camera, drawn by a shader: where, when and how big each burns is set as he's called. */
class Flames {
  readonly mesh: THREE.Mesh;
  readonly clock = { value: 0 };
  private readonly at: THREE.InstancedBufferAttribute;
  private readonly when: THREE.InstancedBufferAttribute;
  private readonly geo = new THREE.InstancedBufferGeometry();

  constructor() {
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.attributes.position);
    this.geo.setAttribute('uv', quad.attributes.uv);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array((FLAMES + WREATH) * 4), 4);
    this.when = new THREE.InstancedBufferAttribute(new Float32Array((FLAMES + WREATH) * 3), 3);
    this.geo.setAttribute('aAt', this.at);
    this.geo.setAttribute('aWhen', this.when);
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      // (premultiplied: mostly light, with a little body, so it reads over pale cards too)
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uClock: this.clock },
      vertexShader: /* glsl */ `
        attribute vec4 aAt; attribute vec3 aWhen; // x, z, width, height; starts, lasts, seed
        uniform float uClock; varying vec2 vUv; varying float vAge; varying float vSeed;
        void main() {
          vUv = uv; vSeed = aWhen.z;
          vAge = (uClock - aWhen.x) / aWhen.y;
          if (vAge <= 0.0 || vAge >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float grow = smoothstep(0.0, 0.28, vAge) * (1.0 - 0.35 * smoothstep(0.6, 1.0, vAge));
          vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 up = normalize(vec3(viewMatrix[0][1], viewMatrix[1][1] + 0.35, viewMatrix[2][1]));
          vec3 w = vec3(aAt.x, 0.12, aAt.y) + right * position.x * aAt.z * (0.6 + 0.4 * grow) + up * (position.y * 1.12 - 0.12) * aAt.w * grow;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uClock; varying vec2 vUv; varying float vAge; varying float vSeed;
        ${NOISE_GLSL}
        void main() {
          float t = uClock * 1.9 + vSeed * 13.0;
          vec2 q = vec2((vUv.x - 0.5) * 2.0, vUv.y);
          // the tongue wanders as it climbs, torn by noise streaming up through it
          q.x += (noise(vec2(q.y * 2.0 - t * 1.1, vSeed * 7.0)) - 0.5) * 0.9 * q.y;
          float n = noise(vec2(q.x * 2.4 + vSeed * 31.0, q.y * 2.6 - t * 1.6)) * 0.62 + noise(vec2(q.x * 5.2 - vSeed * 17.0, q.y * 5.4 - t * 2.7)) * 0.38;
          float body = 1.0 - abs(q.x) / (0.86 * pow(1.0 - q.y * 0.94, 0.62) * smoothstep(-0.05, 0.16, q.y) + 0.02);
          float fade = smoothstep(1.0, 0.55, vAge);
          float h = body * 0.85 + (n - 0.62) * 1.35 - q.y * 0.42 + 0.3 - (1.0 - fade) * 0.75;
          float a = smoothstep(0.0, 0.3, h);
          if (a < 0.004) discard;
          float heat = clamp(h * 0.95 + (1.0 - q.y) * 0.14 - vSeed * 0.2, 0.0, 1.2);
          vec3 col = mix(vec3(0.55, 0.045, 0.02), vec3(1.0, 0.3, 0.03), smoothstep(0.05, 0.4, heat));
          col = mix(col, vec3(1.0, 0.68, 0.22), smoothstep(0.5, 0.95, heat));
          col = mix(col, vec3(1.0, 0.88, 0.58), smoothstep(0.95, 1.2, heat));
          // the circle's violet in its cooler tips
          col = mix(col, vec3(0.5, 0.14, 1.0), smoothstep(0.45, 0.95, q.y) * smoothstep(0.45, 0.1, heat) * 0.65);
          // (its foot is round, and frayed)
          a *= smoothstep(0.02, 0.24, q.y - 0.3 * q.x * q.x + (n - 0.5) * 0.12);
          gl_FragColor = vec4(col * a * 0.8, a * 0.8);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
  }

  /** `reached(x, z)`: when the fire comes to a point of the mat. */
  set(mat: THREE.Vector4, rift: THREE.Vector3, size: number, k: number, reached: (x: number, z: number) => number): void {
    const w = mat.z - mat.x, d = mat.w - mat.y;
    let n = 0;
    const put = (x: number, z: number, wide: number, tall: number, from: number, lasts: number) => {
      this.at.setXYZW(n, x, z, wide, tall);
      this.when.setXYZ(n++, from, lasts, Math.random());
    };
    // round the pit's edge, one after another for as long as it's open
    for (let i = 0; i < WREATH; i++) {
      const a = Math.random() * Math.PI * 2, R = size * r(0.85, 1.12);
      put(rift.x + Math.cos(a) * R, rift.z + Math.sin(a) * R, r(1.5, 2.6) * k, r(1.8, 3.8) * k, OPEN + 0.25 + (i / WREATH) * (CLOSE - OPEN - 1.1) + r(-0.2, 0.2), r(0.8, 1.5));
    }
    // over the mat, a jittered grid of them, each as the fire reaches it and some again after
    const cols = Math.max(1, Math.round(Math.sqrt((FLAMES * 0.7 * w) / d))), rows = Math.max(1, Math.round((FLAMES * 0.7) / cols));
    for (let i = 0; i < FLAMES; i++) {
      const again = i >= cols * rows;
      const cx = again ? Math.random() : ((i % cols) + r(0.1, 0.9)) / cols, cz = again ? Math.random() : (Math.floor(i / cols) + r(0.1, 0.9)) / rows;
      const x = mat.x + w * cx, z = mat.y + d * cz;
      put(x, z, r(2.6, 4.6) * k, r(3.2, 6.2) * k, reached(x, z) + (again ? r(0.4, 0.9) : r(-0.15, 0.1)), r(0.9, 1.6));
    }
    this.geo.instanceCount = n;
    this.at.needsUpdate = this.when.needsUpdate = true;
  }
}

/** Where a card burnt: a drift of pale ash in its shape, crumbling at the edges, embers going out in it. */
class Ashes {
  readonly mesh: THREE.Mesh;
  readonly clock = { value: 0 };
  private readonly gone = { value: 0 };
  private readonly at = new THREE.InstancedBufferAttribute(new Float32Array(HEAPS * 4), 4);
  private readonly how = new THREE.InstancedBufferAttribute(new Float32Array(HEAPS * 4), 4);
  private readonly geo = new THREE.InstancedBufferGeometry();
  private n = 0;
  private fading: gsap.core.Tween | null = null;

  constructor() {
    const quad = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.attributes.position);
    this.geo.setAttribute('aAt', this.at);
    this.geo.setAttribute('aHow', this.how);
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
      uniforms: { uClock: this.clock, uGone: this.gone },
      vertexShader: /* glsl */ `
        attribute vec4 aAt; attribute vec4 aHow; // x, z, half size; when, turn, seed
        varying vec2 vP; varying vec2 vHalf; varying vec2 vHow;
        void main() {
          vHalf = aAt.zw; vHow = vec2(aHow.x, aHow.z);
          vP = position.xz * (aAt.zw + 1.0);
          float c = cos(aHow.y), s = sin(aHow.y);
          vec2 w = aAt.xy + vec2(c * vP.x + s * vP.y, -s * vP.x + c * vP.y);
          gl_Position = projectionMatrix * viewMatrix * vec4(w.x, 0.012 + 0.0004 * aHow.w, w.y, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uClock; uniform float uGone; varying vec2 vP; varying vec2 vHalf; varying vec2 vHow;
        ${NOISE_GLSL}
        float fbm3(vec2 p) { return noise(p) * 0.57 + noise(mat2(0.8, 0.6, -0.6, 0.8) * p * 2.1) * 0.29 + noise(mat2(0.6, 0.8, -0.8, 0.6) * p * 4.3) * 0.14; }
        float heap(vec2 p) {
          // low in a drift that only roughly keeps the card's shape
          vec2 w = p + (vec2(noise(p * 0.9 + vHow.y), noise(p * 0.9 + vHow.y + 19.0)) - 0.5) * 1.9;
          vec2 q = abs(w) - vHalf + 0.75;
          float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.75;
          float lump = fbm3(p * 1.1 + vHow.y) * 0.65 + fbm3(p * 4.1 + vHow.y) * 0.35;
          return smoothstep(0.35, -1.15, d + (lump - 0.5) * 1.5) * (0.35 + 0.95 * lump);
        }
        void main() {
          float t = uClock - vHow.x;
          if (t < 0.0) discard;
          float h = heap(vP);
          float a = smoothstep(0.08, 0.5, h) * smoothstep(0.0, 0.7, t) * (1.0 - uGone);
          if (a < 0.004) discard;
          float lit = clamp(0.8 + (h - heap(vP + vec2(-0.08, -0.07))) * 3.0, 0.3, 1.5);
          float grain = noise(vP * 17.0 + vHow.y) * 0.6 + noise(vP * 31.0) * 0.4;
          vec3 col = mix(vec3(0.03, 0.028, 0.032), vec3(0.18, 0.171, 0.175), smoothstep(0.15, 0.85, h)) * lit * (0.65 + 0.7 * grain);
          // the last of the fire in it: glowing threads, going out
          float thread = smoothstep(0.07, 0.0, abs(fbm3(vP * 1.7 + vHow.y * 3.0) - 0.5)) + 0.7 * smoothstep(0.82, 0.95, grain);
          col += vec3(1.0, 0.25, 0.03) * thread * exp(-t * 0.4) * (0.7 + 0.3 * sin(uClock * 4.0 + vP.x * 3.0));
          gl_FragColor = vec4(col, a * 0.88);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  add(o: Offering, when: number): void {
    if (this.n >= HEAPS) return;
    this.at.setXYZW(this.n, o.at.x, o.at.z, o.half.x, o.half.y);
    this.how.setXYZW(this.n, when, o.turn, Math.random() * 60, this.n % 40);
    this.geo.instanceCount = ++this.n;
    this.at.needsUpdate = this.how.needsUpdate = true;
  }

  /** Blown away, over these seconds (0: at once). */
  clear(seconds = 0): Promise<void> {
    this.fading?.kill();
    const none = () => {
      this.n = this.geo.instanceCount = 0;
      this.gone.value = 0;
    };
    if (!seconds || !this.n) {
      none();
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const done = () => { none(); resolve(); };
      this.fading = gsap.to(this.gone, { value: 1, duration: seconds, onComplete: done, onInterrupt: resolve });
    });
  }
}

export class Demons {
  private readonly group = new THREE.Group();
  private readonly fiends: Fiend[] = [];
  private readonly ashes = new Ashes();
  /** the fire's light on the cards and trees round it (one for all of them: a light more would rebuild every material) */
  private readonly light = new THREE.PointLight('#ff6a24', 0, 60, 2);
  private loading = false;
  private warm: { made: Fiend[]; frames: number } | null = null;
  private time = 0;

  constructor(private readonly stage: Stage, private readonly magic: Magic) {
    this.group.visible = false;
    this.group.add(this.light, this.ashes.mesh);
    this.light.position.set(0, 6, 0);
    stage.scene.add(this.group);
    stage.onTick((dt) => {
      const here = stage.environment() === 'ritual';
      if (here && !this.loading) this.load();
      // (another arena chosen in the middle of it: they're gone)
      if (!here && this.group.visible) this.clear();
      this.group.visible = here;
      this.time += dt;
      this.ashes.clock.value = this.time;
      if (this.warm && here && ++this.warm.frames > 2) {
        for (const f of this.warm.made) f.pivot.visible = f.flames.mesh.visible = false;
        this.fiends.push(...this.warm.made);
        this.warm = null;
      }
    });
  }

  private load(): void {
    this.loading = true;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.loadAsync('/arena/ritual/demon.glb').then(async (gltf) => {
      const made = Array.from({ length: POOL }, () => new Fiend(gltf.scene, this.group));
      // (the shaders now, and a frame or two with him deep underground, where none of him is drawn, for his mesh to be sent to the GPU:
      // not as he rises)
      for (const f of made) {
        f.pivot.position.y = -200;
        f.pivot.visible = f.flames.mesh.visible = true;
      }
      const compiled = this.stage.renderer.compileAsync(this.group, this.stage.camera, this.stage.scene);
      await compiled;
      this.warm = { made, frames: 0 };
      this.stage.wake();
    }).catch((err) => console.warn('[ritual] the demon failed to load', err));
  }

  /** Loaded, and one of them free. */
  get ready(): boolean {
    return this.fiends.some((f) => !f.finish);
  }

  /**
   * One comes for the mat of this index (a world box, tableMats order), and burns what's on it. Resolves when he's gone and the ground has
   * closed: true, or false as soon as it's cut short (a new game, another arena).
   */
  play(index: number, mat: THREE.Vector4, offerings: Offering[], pan: number): Promise<boolean> {
    const f = this.fiends.find((x) => !x.finish);
    if (!f) return Promise.resolve(false);
    const u = this.stage.lifeUniforms;
    const rift = (u.uRift.value as THREE.Vector4[])[index], lost = u.uMatLost.value as number[];
    // which way is up the screen on the ground: he leans that way
    const away = this.stage.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    const deep = Math.abs(away.x) * (mat.z - mat.x) + Math.abs(away.z) * (mat.w - mat.y);
    const at = new THREE.Vector3((mat.x + mat.z) / 2, 0, (mat.y + mat.w) / 2).addScaledVector(away, -deep * (deep > 16 ? 0.12 : 0.27));
    const axis = away.clone().multiplyScalar(Math.sin(LEAN)).setY(Math.cos(LEAN));
    const size = this.sizeAt(at, axis, away, deep > 16);
    const hole = HOLE * size;
    f.pivot.position.copy(at);
    f.pivot.rotation.set(-LEAN, Math.atan2(-away.x, -away.z), 0);
    f.pivot.scale.setScalar(size);
    f.glow.uBase.value.set(at.x, at.y, at.z, size);
    f.glow.uAxis.value.copy(axis);

    // when the fire reaches a point: the floor shader's front, without its raggedness (RITUAL_MAIN)
    const ex = Math.max(at.x - mat.x, mat.z - at.x), ez = Math.max(at.z - mat.y, mat.w - at.z);
    const spread = (x: number, z: number) => (Math.hypot((x - at.x) / ex, (z - at.z) / ez) / 1.42) * 0.7 + 0.15;
    const reached = (x: number, z: number) => FIRE + ((spread(x, z) + 0.12) / 1.35) * (BURNT - FIRE);
    f.flames.set(mat, at, hole, size, reached);
    const from = this.time;
    const due = offerings.map((o) => ({
      o, done: false,
      // (what lies over the pit goes as it opens)
      from: Math.hypot(o.at.x - at.x, o.at.z - at.z) < hole * 1.15 ? OPEN + 0.35 + Math.random() * 0.4 : reached(o.at.x, o.at.z) + r(-0.05, 0.2),
    }));
    for (const d of due) if (d.from > FIRE) this.ashes.add(d.o, from + d.from + BURN * 0.45);

    const beats: [number, () => void][] = [
      [0, () => sfx.rumble(pan)],
      [OPEN, () => { sfx.collapse(pan); this.shake(0.45); }],
      [RISE, () => sfx.demonRise(pan)],
      [ROAR - 0.1, () => { sfx.demonRoar(pan); this.shake(0.6); }],
      [FIRE, () => { sfx.inferno(pan, BURNT - FIRE + 1); this.shake(0.35); }],
      [SINK, () => sfx.rumble(pan)],
      [CLOSE + 0.2, () => sfx.sizzle(pan)],
    ];
    f.flames.clock.value = 0;
    f.pivot.visible = f.flames.mesh.visible = true;
    let emitted = 0;
    return new Promise((resolve) => {
      let whole = false;
      f.finish = () => {
        f.finish = null;
        f.tween?.kill();
        f.tween = null;
        f.pivot.visible = f.flames.mesh.visible = false;
        rift.set(0, 0, 0, 0);
        this.shine();
        for (const d of due) if (!d.done) { d.done = true; d.o.gone(); }
        resolve(whole);
      };
      const st = { t: 0 };
      f.tween = gsap.to(st, {
        t: END, duration: END, ease: 'none',
        onUpdate: () => {
          const t = st.t;
          while (beats.length && t >= beats[0][0]) beats.shift()![1]();
          const open = smooth(OPEN, 1.5, t) * (1 - smooth(CLOSE, END - 0.35, t));
          rift.set(at.x, at.z, hole * open, smooth(0, 0.7, t) * (1 - smooth(CLOSE + 0.3, END, t)));
          lost[index] = THREE.MathUtils.clamp((t - FIRE) / (BURNT - FIRE), 0, 1);
          for (const d of due) {
            if (d.done || t < d.from) continue;
            const v = Math.min(1, (t - d.from) / BURN);
            d.o.burn(v);
            if (v >= 1) { d.done = true; d.o.gone(); }
          }
          this.act(f, t);
          f.flames.clock.value = t;
          emitted = this.spit(f, t, emitted, at, hole, mat, reached);
          this.shine();
          this.stage.wake();
        },
        onComplete: () => {
          whole = true;
          f.finish?.();
        },
      });
    });
  }

  /** How big he can be, standing at `at`: as big as the view allows, his horns within its top. */
  private sizeAt(at: THREE.Vector3, axis: THREE.Vector3, away: THREE.Vector3, tall: boolean): number {
    const cam = this.stage.camera;
    cam.updateMatrixWorld();
    const across = new THREE.Vector3(-away.z, 0, away.x);
    // (at the sides of a table of four, no bigger than leaves the seat beside it in view)
    const full = cam.position.distanceTo(at) * (tall ? 0.0152 : 0.0232);
    let size = full;
    for (; size > full * 0.62; size *= 0.96) {
      const horns = at.clone().addScaledVector(axis, 11 * size).project(cam);
      const wing = [-1, 1].map((s) => at.clone().addScaledVector(axis, 9 * size).addScaledVector(across, s * 11 * size).project(cam));
      if (horns.y < 1.0 && wing.every((p) => Math.abs(p.x) < 1.15)) break;
    }
    return size;
  }

  /** His part: where he is and how he holds himself at t. */
  private act(f: Fiend, t: number): void {
    const rise = 1 - Math.pow(1 - THREE.MathUtils.clamp((t - RISE) / (UP - RISE), 0, 1), 2.6);
    const sink = Math.pow(THREE.MathUtils.clamp((t - SINK) / (UNDER - SINK), 0, 1), 2.0);
    f.body.position.y = -DEPTH * (1 - rise + sink);
    f.pivot.visible = t > RISE && t < UNDER;
    const breath = Math.sin(t * 2.1);
    // arms: crossed, flung up, then swept down over the mat one after the other, and back
    const wake = smooth(SPREAD, SPREAD + 0.95, t), wrap = smooth(WRAP, WRAP + 0.85, t);
    const sweep = (lag: number) => {
      const p = (t - FIRE - lag) / (WRAP - FIRE);
      return p <= 0 ? 0 : (0.5 - 0.5 * Math.cos(Math.min(1, p) * Math.PI * 4)) * 0.35 + smooth(0, 0.2, p) * 0.65;
    };
    const side = (lag: number): [Pose, Pose, number] => (t < FIRE + lag ? [FOLDED, RAISED, wake] : wrap > 0 ? [CAST, WRAPPED, wrap] : [RAISED, CAST, sweep(lag)]);
    const roar = smooth(ROAR - 0.25, ROAR + 0.15, t) * (1 - smooth(FIRE + 0.2, FIRE + 0.7, t));
    const casting = smooth(FIRE, FIRE + 0.35, t) * (1 - wrap);
    const lean = 0.34 * (1 - wake) - 0.24 * roar + 0.16 * casting + 0.4 * wrap + 0.02 * breath;
    f.pose(side(0), side(0.28), lean, casting * 0.32 * Math.sin((t - FIRE) * 3.1), 0.42 * (1 - smooth(1.9, 2.7, t)) - 0.42 * roar + 0.1 * casting + 0.45 * wrap, 0.5 * roar + 0.16 * casting);
    f.eye(smooth(1.7, 2.5, t) * (0.65 + 0.5 * roar + 0.25 * casting) * (1 - smooth(SINK + 0.5, UNDER - 0.2, t)));
    f.glow.uFire.value = 0.75 * smooth(OPEN, 1.4, t) + 0.55 * smooth(FIRE, FIRE + 0.6, t) * (1 - smooth(BURNT - 0.4, BURNT + 0.6, t)) - 0.6 * smooth(CLOSE - 0.3, END, t);
    f.glow.uTime.value = t;
    f.glow.uOver.value = 9 * smooth(UP - 0.5, UP + 0.6, t) * (1 - smooth(SINK - 0.05, SINK + 0.6, t)) * f.pivot.scale.x;
  }

  /** What flies off it: sparks from the pit, fire from his hands as he casts it, and afterwards ash coming down. */
  private spit(f: Fiend, t: number, emitted: number, at: THREE.Vector3, hole: number, mat: THREE.Vector4, reached: (x: number, z: number) => number): number {
    const share = particles();
    if (!share) return 0;
    const k = f.pivot.scale.x;
    // (by the clock, not the frame)
    const n = Math.floor(t * 60);
    for (let i = Math.min(n - emitted, 6); i > 0; i--) {
      const go = (chance: number) => Math.random() < chance * share;
      if (t > OPEN + 0.2 && t < CLOSE && go(0.9)) {
        const a = Math.random() * Math.PI * 2, d = hole * Math.sqrt(Math.random());
        this.magic.add.emit({ pos: new THREE.Vector3(at.x + Math.cos(a) * d, 0.2, at.z + Math.sin(a) * d), vel: new THREE.Vector3(r(-1.6, 1.6), r(3, 8), r(-1.6, 1.6)), frame: Frame.Dot, color: Math.random() < 0.5 ? '#ffd27a' : '#ff8a2a', colorEnd: '#5a1006', size: r(0.1, 0.28) * k, life: r(0.9, 2.1), drag: 0.9, gravity: -0.4, sway: 1.2, fadeIn: 0.05 });
      }
      if (t > FIRE - 0.1 && t < BURNT - 0.35) {
        for (const s of ['L', 'R'] as const) {
          if (!go(0.95)) continue;
          const pos = f.hand(s, new THREE.Vector3());
          const to = new THREE.Vector3(r(mat.x, mat.z), 0, r(mat.y, mat.w));
          const vel = to.sub(pos).multiplyScalar(r(1.1, 1.8));
          this.magic.add.emit({ pos, vel, frame: Frame.Flame, color: '#ff8a24', colorEnd: '#8a1004', size: r(0.35, 0.95) * k, alpha: 0.7, life: r(0.4, 0.7), rot: r(-3, 3), spin: r(-3, 3), grow: 1.7, drag: 0.8, fadeIn: 0.06 });
        }
      }
      if (t > FIRE + 0.2 && t < BURNT + 0.4 && go(0.8)) {
        const x = r(mat.x, mat.z), z = r(mat.y, mat.w);
        if (t > reached(x, z)) this.magic.add.emit({ pos: new THREE.Vector3(x, 0.3, z), vel: new THREE.Vector3(r(-0.8, 0.8), r(2, 5.5), r(-0.8, 0.8)), frame: Frame.Dot, color: '#ffb24a', colorEnd: '#4a1206', size: r(0.08, 0.22), life: r(1.2, 2.6), drag: 0.6, gravity: -0.3, sway: 1.4, fadeIn: 0.06 });
      }
      if (t > FIRE + 1.2 && go(0.6)) {
        // ash, turning as it settles
        const pos = new THREE.Vector3(r(mat.x, mat.z), r(3, 8), r(mat.y, mat.w));
        this.magic.norm.emit({ pos, vel: new THREE.Vector3(r(-0.5, 0.5), r(-1.4, -0.6), r(-0.5, 0.5)), frame: Frame.Splat, color: '#8d8788', colorEnd: '#5c585b', size: r(0.08, 0.2), life: r(2.2, 4), alpha: 0.75, rot: r(-3, 3), spin: r(-2, 2), sway: 1.6, drag: 0.2, fadeIn: 0.2 });
      }
      if (t > FIRE + 0.8 && t < BURNT + 1.5 && go(0.14)) {
        this.magic.norm.emit({ pos: new THREE.Vector3(r(mat.x, mat.z), 0.5, r(mat.y, mat.w)), vel: new THREE.Vector3(r(-0.3, 0.3), r(0.8, 1.6), r(-0.6, 0)), frame: Frame.Smoke, color: '#2a2528', size: r(1.6, 3) * k, life: r(1.6, 2.8), alpha: 0.28, rot: r(-3, 3), spin: r(-0.4, 0.4), grow: 2, fadeIn: 0.35 });
      }
    }
    return n;
  }

  /** The fire's light, from all that are out. */
  private shine(): void {
    const out = this.fiends.filter((f) => f.finish);
    const sum = out.reduce((a, f) => a + Math.max(0, f.glow.uFire.value), 0);
    this.light.intensity = 190 * Math.min(1.6, sum) * (0.9 + 0.1 * Math.sin(this.time * 17));
    if (!sum) return;
    this.light.position.set(0, 0, 0);
    for (const f of out) this.light.position.addScaledVector(f.pivot.position, Math.max(0, f.glow.uFire.value) / sum);
    this.light.position.y = 5.5;
  }

  private shake(v: number): void {
    if (!REDUCED_MOTION.matches) this.stage.addShake(v);
  }

  /** The table closing up into a duel: the ash heaps blow away with the mats they lie on. */
  sweep(seconds: number): Promise<void> {
    return this.ashes.clear(seconds);
  }

  /** A new game, or the end of it: nothing of them left. */
  clear(): void {
    for (const f of this.fiends) f.finish?.();
    this.ashes.clear();
  }
}
