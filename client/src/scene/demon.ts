import * as THREE from 'three';
import gsap from 'gsap';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Stage } from './stage';
import { NOISE_GLSL } from './environments';
import { Blaze } from './blaze';
import { Frame, type Magic } from './magic';
import { settings } from '../settings';
import { sfx } from '../audio';

/**
 * The ritual circle's defeat, a night on a bare mountain: the ground in the lost player's mat breaks open round a pit of fire, and what
 * comes up out of it looks like a black peak until its eyes open. The peak is a demon wrapped in his own wings. They unfold, their shadow
 * and his hands' creeping out over the table; he gathers himself and flings his arms up, and fire goes up with them and out over the mat.
 * He conducts it, one hand and then the other, as the ghosts of the burning cards are drawn whirling up into his claws; he
 * holds a flame in his palm and closes his fist on it. Then a bell, and a pale light: he throws an arm across his face, shrouds
 * himself and sinks, and the mat is left charred, with a heap of ash where each card lay.
 *
 * The demon is one skinned body built in Blender (arenas/ritual/demon.py). He's keyframed here (KEYS): every limb is aimed at a
 * direction in his own axes, and each reads the clock a little later than the one it hangs from, so a movement starts in the
 * shoulder and runs out through the wrist to the claws. The pit, the fire's front and the burnt ground are the floor shader's (environments.ts
 * RITUAL_MAIN: uRift, uMatLost); the fire that stands up, his shadow and the pale light are blaze.ts's; the souls and the ash are here.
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
const OPEN = 0.25, RISE = 0.9, UP = 3.7, EYES = 3.25, UNFOLD = 3.7, COIL = 5.35, FIRE = 5.95, BURNT = 8.7, GAZE = 8.75, SNUFF = 9.95, DAWN = 10.15, WRAP = 10.95, SINK = 11.35, UNDER = 13.0, CLOSE = 12.6, END = 13.9;
/** how long a card takes to burn away */
const BURN = 0.95;
/** (the beats above are as he was first timed; he plays them this much faster) */
const RATE = 1.3;
/** when he's seen to come and when he's beaten, in seconds from the start (the cultists: Table.damned) */
export const COMES = (RISE + 0.5) / RATE, BEATEN = (DAWN + 0.4) / RATE;
/** the pit's radius (his own units), and how far down he starts (his horns reach about 12 over his hips) */
const HOLE = 3.1;
const DEPTH = 14.5;
/** how many can be out at once (every opponent at a table of four), how many ash heaps there's room for, and souls */
const POOL = 3, HEAPS = 180, SOULS = 15;

// ---- his poses: which way each bone points, in his own axes (x his left, y up, z the way he faces), for his left side ----------

/** (the last: how far it's rolled about itself, in radians) */
type Dir = readonly [number, number, number, number?];
const ARM = ['Arm', 'Fore', 'Hand'] as const, WING = ['WingA', 'WingB', 'Wing1', 'Wing2', 'Wing3', 'Wing4'] as const;
const LIMBS = [...ARM, ...WING] as const;
type Limb = (typeof LIMBS)[number];
type Pose = Record<Limb, Dir>;
type Arms = Pick<Pose, (typeof ARM)[number]>;
type Wings = Pick<Pose, (typeof WING)[number]>;
/** what each bone hangs from (null: his chest), and how much later than his body it moves, in seconds */
const FROM: Record<Limb, Limb | null> = { Arm: null, Fore: 'Arm', Hand: 'Fore', WingA: null, WingB: 'WingA', Wing1: 'WingB', Wing2: 'WingB', Wing3: 'WingB', Wing4: 'WingB' };
const LAG: Record<Limb, number> = { Arm: 0.03, Fore: 0.1, Hand: 0.2, WingA: 0.02, WingB: 0.13, Wing1: 0.3, Wing2: 0.27, Wing3: 0.24, Wing4: 0.2 };
/** as he was built (demon.py) */
const REST: Pose = {
  Arm: [0.76, -0.64, 0.1], Fore: [0.7, -0.64, 0.32], Hand: [0.7, -0.65, 0.3],
  WingA: [3.0, 4.1, -0.4], WingB: [4.7, 1.2, -0.05], Wing1: [8.2, -1.5, 0.2], Wing2: [6.2, -7.3, 0.2], Wing3: [1.8, -10.9, 0.2], Wing4: [-2.8, -11.9, 0.2],
};
const arms = (Arm: Dir, Fore: Dir, Hand: Dir): Arms => ({ Arm, Fore, Hand });
/** crossed on his chest */
const CROSSED = arms([0.4, -0.88, 0.32], [-0.62, 0.3, 0.72], [-0.7, 0.62, 0.35]);
/** hanging, elbows out, claws half open: only just loosed */
const LOOSED = arms([0.8, -0.58, 0.05], [0.4, -0.55, 0.72], [0.12, -0.6, 0.8]);
/** held out over the mat, the claws hanging from the wrists */
const LOOMING = arms([0.9, 0.14, 0.42], [0.42, 0.16, 0.9], [0.2, -0.62, 0.76]);
/** drawn in and down before the blow */
const COILED = arms([0.76, -0.52, 0.3], [-0.05, 0.45, 0.9], [-0.35, 0.3, 0.85]);
/** flung up */
const FLUNG = arms([0.74, 0.66, 0.14], [0.42, 0.9, 0.12], [0.3, 0.9, 0.3]);
/** conducting: a hand high, and one sweeping low over the mat */
const HIGH = arms([0.8, 0.48, 0.36], [0.3, 0.86, 0.42], [0.05, 0.5, 0.86]);
const LOW = arms([0.92, -0.2, 0.36], [0.68, -0.22, 0.7], [0.5, -0.42, 0.76]);
/** a palm turned up before his face, and the other arm left out and low */
const HOLDING = arms([0.6, -0.34, 0.74], [-0.42, 0.52, 0.74], [-0.3, 0.72, 0.62]);
/** thrown across his eyes */
const SHIELD = arms([0.62, 0.42, 0.66], [-0.82, 0.42, 0.38], [-0.92, 0.12, 0.36]);

const wings = (WingA: Dir, WingB: Dir, Wing1: Dir, Wing2: Dir, Wing3: Dir, Wing4: Dir): Wings => ({ WingA, WingB, Wing1, Wing2, Wing3, Wing4 });
/** drawn round him like a cloak, their wrists together over his head: the peak */
const COWL = wings([0.5, 0.82, 0.3], [-0.78, 0.0, 0.62], [-0.26, -0.96, 0.02], [-0.02, -1, 0.02], [0.2, -0.97, 0], [0.42, -0.9, -0.1]);
/** ...and parted a hand's breadth, to look out */
const PARTED = wings([0.56, 0.8, 0.24], [-0.5, -0.12, 0.84], [-0.1, -0.99, 0.08], [0.08, -0.99, 0.05], [0.24, -0.96, 0.02], [0.42, -0.9, -0.08]);
/** half open: the wrists out, the fingers still hanging shut */
const HALF = wings([0.62, 0.78, 0.06], [0.72, -0.4, 0.55], [0.26, -0.9, 0.34], [0.14, -0.96, 0.24], [0.04, -0.99, 0.14], [-0.06, -1, 0.06]);
/** as wide as they go, bowed forward over the mat */
const WIDE = wings([0.62, 0.78, -0.08], [0.93, 0.32, 0.16], [0.95, -0.04, 0.32], [0.72, -0.64, 0.28], [0.26, -0.94, 0.2], [-0.16, -0.98, 0.1]);
/** drawn back and up for the blow */
const BACK = wings([0.5, 0.82, -0.3], [0.7, 0.7, -0.22], [0.86, 0.36, -0.1], [0.66, -0.44, 0], [0.26, -0.9, 0.05], [-0.14, -0.98, 0.05]);
/** flung open, higher still */
const SPLIT = wings([0.7, 0.72, 0.02], [0.9, 0.5, 0.12], [0.98, 0.26, 0.22], [0.84, -0.44, 0.24], [0.36, -0.92, 0.2], [-0.12, -0.99, 0.12]);

interface Key {
  t: number;
  /** his left side and his right: arm and wing */
  l: Arms; r: Arms; w: Wings;
  /** his back bent forward (+), his chest turned to his left (+), his head bowed (+) and turned, his jaw dropped */
  lean: number; turn: number; nod: number; look: number; jaw: number;
  /** his hands closed: 0 spread, 1 a fist */
  cl: number; cr: number;
  /** how it's come into: slow at both ends (the default), or struck: all at once, past the mark and back */
  hit?: true;
}
const still = { lean: 0, turn: 0, nod: 0, look: 0, jaw: 0, cl: 0.4, cr: 0.4 };
const KEYS: Key[] = [
  { ...still, t: 0, l: CROSSED, r: CROSSED, w: COWL, lean: 0.34, nod: 0.62, cl: 0.8, cr: 0.8 },
  { ...still, t: EYES - 0.25, l: CROSSED, r: CROSSED, w: COWL, lean: 0.3, nod: 0.6, cl: 0.8, cr: 0.8 },
  // the head comes up first, and he looks
  { ...still, t: UNFOLD + 0.1, l: CROSSED, r: CROSSED, w: PARTED, lean: 0.2, nod: 0.12, cl: 0.7, cr: 0.7 },
  { ...still, t: UNFOLD + 0.75, l: LOOSED, r: CROSSED, w: HALF, lean: 0.1, nod: 0.1, look: 0.18, cl: 0.45, cr: 0.6 },
  { ...still, t: COIL - 0.35, l: LOOMING, r: LOOMING, w: WIDE, lean: 0.24, turn: -0.06, nod: 0.16, look: -0.12, jaw: 0.05, cl: 0.16, cr: 0.22 },
  { ...still, t: COIL + 0.25, l: COILED, r: COILED, w: BACK, lean: 0.4, nod: 0.36, cl: 0.95, cr: 0.95 },
  { ...still, t: FIRE, l: FLUNG, r: FLUNG, w: SPLIT, lean: -0.3, nod: -0.34, jaw: 0.62, cl: -0.1, cr: -0.1, hit: true },
  { ...still, t: FIRE + 0.65, l: FLUNG, r: FLUNG, w: SPLIT, lean: -0.24, nod: -0.26, jaw: 0.55, cl: 0.1, cr: 0.05 },
  { ...still, t: FIRE + 1.25, l: LOW, r: HIGH, w: WIDE, lean: 0.1, turn: 0.26, nod: 0.16, look: 0.3, jaw: 0.2, cl: 0.05, cr: 0.45 },
  { ...still, t: FIRE + 1.95, l: HIGH, r: LOW, w: WIDE, lean: 0.12, turn: -0.26, nod: 0.16, look: -0.32, jaw: 0.14, cl: 0.5, cr: 0.02 },
  { ...still, t: FIRE + 2.5, l: LOW, r: LOW, w: WIDE, lean: 0.16, turn: 0.04, nod: 0.12, jaw: 0.08, cl: 0.2, cr: 0.3 },
  // the flame in his palm
  { ...still, t: GAZE + 0.45, l: LOW, r: HOLDING, w: WIDE, lean: 0.12, turn: -0.12, nod: 0.36, look: -0.34, cl: 0.45, cr: 0.32 },
  { ...still, t: SNUFF - 0.12, l: LOOSED, r: HOLDING, w: WIDE, lean: 0.16, turn: -0.16, nod: 0.42, look: -0.38, jaw: 0.06, cl: 0.4, cr: 0.26 },
  { ...still, t: SNUFF + 0.12, l: LOOSED, r: HOLDING, w: WIDE, lean: 0.17, turn: -0.16, nod: 0.4, look: -0.36, cl: 0.5, cr: 1.05, hit: true },
  // the light
  { ...still, t: DAWN + 0.4, l: SHIELD, r: LOOSED, w: BACK, lean: -0.2, turn: -0.3, nod: 0.14, look: -0.42, jaw: 0.4, cl: 0.1, cr: 0.0, hit: true },
  { ...still, t: WRAP, l: SHIELD, r: SHIELD, w: HALF, lean: 0.16, turn: -0.16, nod: 0.4, look: -0.3, jaw: 0.16, cl: 0.3, cr: 0.35 },
  { ...still, t: SINK + 0.45, l: CROSSED, r: CROSSED, w: COWL, lean: 0.42, nod: 0.66, cl: 0.85, cr: 0.85 },
  { ...still, t: END, l: CROSSED, r: CROSSED, w: COWL, lean: 0.44, nod: 0.7, cl: 0.9, cr: 0.9 },
];

/** Between which keys t falls, and how far along. */
function along(t: number): [Key, Key, number] {
  let i = 0;
  while (i < KEYS.length - 2 && t >= KEYS[i + 1].t) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const x = THREE.MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1);
  if (!b.hit) return [a, b, x * x * x * (x * (x * 6 - 15) + 10)];
  const y = x - 1;
  return [a, b, 1 + 2.3 * y * y * y + 1.3 * y * y];
}

const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);
const r = (a: number, b: number) => a + Math.random() * (b - a);
const particles = () => (settings.particles === 'off' ? 0 : settings.particles === 'reduced' ? 0.45 : 1);

/** Everything the demon is lit by, shared by his materials. */
interface Glow {
  uFire: THREE.IUniform<number>;
  /** where his hips are, and his size; which way he stands, and which way he faces */
  uBase: THREE.IUniform<THREE.Vector4>;
  uAxis: THREE.IUniform<THREE.Vector3>;
  uFace: THREE.IUniform<THREE.Vector3>;
  uTime: THREE.IUniform<number>;
  /** how far over the pit's near rim he may hang */
  uOver: THREE.IUniform<number>;
  /** the flame in his palm: where, how bright */
  uPalm: THREE.IUniform<THREE.Vector4>;
  /** the pale light */
  uDawn: THREE.IUniform<number>;
  /** his wings' skin bellying out (+: forward) */
  uBelly: THREE.IUniform<number>;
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

/**
 * His hide, horns and wings: nearly black, so it's the light that draws him: the fire from beneath, wrapping up round every muscle, a
 * thin cold edge of moon and violet along his shoulders, the flame in his own palm; the wings glow through where the fire's behind them.
 */
function hide(kind: 'skin' | 'horn' | 'wing', glow: Glow, rest: THREE.Matrix4): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    color: kind === 'horn' ? '#191514' : kind === 'wing' ? '#0b080c' : '#0b090d', roughness: kind === 'horn' ? 0.34 : 0.5, metalness: 0, vertexColors: true,
    side: kind === 'wing' ? THREE.DoubleSide : THREE.FrontSide,
  });
  m.onBeforeCompile = (s) => {
    underground(s, glow);
    s.uniforms.uRest = { value: rest };
    // (uRest takes the packed vertices back to how he was built, so his hide's grain moves with him)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uRest; uniform float uBelly; varying vec3 vRest;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRest = (uRest * vec4(position, 1.0)).xyz;
        ${kind === 'wing' ? 'transformed.z += color.b * (uBelly + 0.12 * sin(vRest.y * 1.3 + vRest.x * 0.7 + uBelly * 9.0)) / length(uRest[0].xyz);' : ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      uniform float uFire; uniform float uTime; uniform vec3 uFace; uniform vec4 uPalm; uniform float uDawn; varying vec3 vRest;
      ${NOISE_GLSL}
      float grain(vec3 p) {
        vec2 a = vec2(p.x + p.z * 0.7, p.y), b = vec2(p.z - p.x * 0.5, p.y * 0.9);
        ${kind === 'horn' ? 'return noise(vec2(p.y * 5.0 + noise(a * 2.0) * 1.5, p.x)) * 0.7 + noise(a * 9.0) * 0.3;' : `
        // sinews running along him, over a hide of fine creases
        a = mat2(0.8, 0.6, -0.6, 0.8) * a + (vec2(noise(b * 1.3), noise(b * 1.3 + 17.0)) - 0.5) * 1.1;
        float s = 1.0 - abs(noise(a * vec2(1.9, 1.5)) * 2.0 - 1.0), c = 1.0 - abs(noise(mat2(0.6, -0.8, 0.8, 0.6) * a * 4.3) * 2.0 - 1.0);
        return s * 0.22 + c * c * 0.2 + noise(mat2(0.7, 0.71, -0.71, 0.7) * a * 13.0) * 0.2;`}
      }`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        float gr = grain(vRest);
        {
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(gr) * r1 + dFdy(gr) * r2) * uBase.w * ${kind === 'wing' ? '0.045' : '0.055'});
        }`)
      // (the vertex colours are his hollows, not a tint)
      .replace('#include <color_fragment>', kind === 'wing' ? '' : 'diffuseColor.rgb *= 0.25 + 0.75 * vColor.r;')
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        {
          vec3 Vv = normalize(vViewPosition), Nv = normalize(normal);
          vec3 upV = normalize((viewMatrix * vec4(uAxis, 0.0)).xyz);
          float up = dot(vAt - uBase.xyz, uAxis) / uBase.w;
          float fres = pow(1.0 - min(abs(dot(Nv, Vv)), 1.0), 3.0);
          float open_ = ${kind === 'wing' ? '1.0' : 'vColor.r'};
          float flick = 0.84 + 0.16 * sin(uTime * 13.0 + up) * sin(uTime * 7.7 + vRest.x);
          float near_ = exp(-max(up, 0.0) * 0.27);
          // the pit's fire, from in front of his feet
          vec3 at = uBase.xyz + (uFace * 3.6 - uAxis * 1.5) * uBase.w - vAt;
          vec3 L = normalize((viewMatrix * vec4(at, 0.0)).xyz), H = normalize(L + Vv);
          float nl = dot(Nv, L), wrap = pow(max((nl + 0.18) / 1.18, 0.0), 1.6);
          float sheen = pow(max(dot(Nv, H), 0.0), 34.0) * step(0.0, nl);
          vec3 hot = vec3(1.0, 0.3, 0.045);
          float fire = (0.12 + uFire) * near_ * flick * open_;
          ${kind === 'wing' ? /* glsl */ `
          // fire seen through the skin, dark along the bones, gathered into veins
          float bone = vColor.g;
          vec2 q = vRest.xy;
          float vein = smoothstep(0.07, 0.0, abs(noise(q * vec2(0.9, 0.7) + noise(q * 1.7) * 0.6) - 0.5)) + 0.6 * smoothstep(0.06, 0.0, abs(noise(q * 2.3 + 9.0) - 0.5));
          float thin = (0.25 + 0.75 * noise(q * 0.5 + 3.0)) * (1.0 - bone) * (1.0 - 0.55 * min(vein, 1.0));
          totalEmissiveRadiance += vec3(0.5, 0.04, 0.012) * thin * thin * (0.01 + 0.17 * uFire) * flick * (0.08 + near_);
          totalEmissiveRadiance += hot * (wrap * 0.035 + sheen * 0.1) * fire;
          totalEmissiveRadiance += vec3(0.26, 0.13, 0.8) * fres * 0.24;` : /* glsl */ `
          totalEmissiveRadiance += hot * (wrap * wrap * 0.24 + sheen * (0.5 + 0.5 * gr) * 0.55) * fire;
          // a cold edge from the moon behind him, along whatever faces up
          float rim = fres * smoothstep(-0.25, 0.7, dot(Nv, upV));
          totalEmissiveRadiance += vec3(0.4, 0.3, 1.0) * rim * (0.35 + 0.65 * open_) * smoothstep(-1.0, 4.0, up) * 1.15;
          totalEmissiveRadiance += hot * fres * smoothstep(0.35, -0.5, dot(Nv, upV)) * near_ * uFire * 0.4 * open_;`}
          if (uPalm.w > 0.01) {
            vec3 d = (viewMatrix * vec4(uPalm.xyz - vAt, 0.0)).xyz / uBase.w;
            float nd = max(dot(Nv, normalize(d)), 0.0);
            totalEmissiveRadiance += vec3(1.0, 0.42, 0.1) * nd * uPalm.w * flick / (1.0 + dot(d, d) * 0.42) * open_ * 1.1;
          }
          if (uDawn > 0.01) {
            vec3 D = normalize((viewMatrix * vec4(-0.62, 0.66, 0.42, 0.0)).xyz);
            totalEmissiveRadiance += vec3(0.5, 0.62, 0.95) * uDawn * (pow(max(dot(Nv, D), 0.0), 1.6) * 0.05 * open_ + pow(max(dot(Nv, normalize(D + Vv)), 0.0), 26.0) * 0.2);
          }
        }`);
  };
  m.customProgramCacheKey = () => `demon2-${kind}`;
  return m;
}

/** One demon: his body and bones. */
class Fiend {
  readonly pivot = new THREE.Group();
  readonly body: THREE.Object3D;
  private readonly bones = new Map<string, THREE.Object3D>();
  readonly glow: Glow = {
    uFire: { value: 0 }, uBase: { value: new THREE.Vector4(0, 0, 0, 1) }, uAxis: { value: new THREE.Vector3(0, 1, 0) }, uFace: { value: new THREE.Vector3(0, 0, 1) },
    uTime: { value: 0 }, uOver: { value: 0 }, uPalm: { value: new THREE.Vector4(0, 0, 0, 0) }, uDawn: { value: 0 }, uBelly: { value: 0 },
  };
  private readonly eyes = this.lamp('demon-eyes');
  private readonly mouth = this.lamp('demon-mouth');
  tween: gsap.core.Tween | null = null;
  finish: (() => void) | null = null;

  constructor(template: THREE.Object3D, scene: THREE.Object3D) {
    this.body = SkeletonUtils.clone(template);
    this.body.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if ((o as THREE.Bone).isBone) this.bones.set(o.name, o);
      if (!mesh.isMesh) return;
      const name = (mesh.material as THREE.Material).name;
      const root = mesh.skeleton.bones.findIndex((b) => b.name === 'Root');
      const rest = mesh.skeleton.boneInverses[root];
      mesh.material = name === 'DemonEyes' ? this.eyes : name === 'DemonMouth' ? this.mouth : hide(name === 'DemonHorn' ? 'horn' : name === 'DemonWing' ? 'wing' : 'skin', this.glow, rest);
      mesh.frustumCulled = false;
    });
    this.pivot.rotation.order = 'YXZ';
    this.pivot.add(this.body);
    this.pivot.visible = false;
    scene.add(this.pivot);
  }

  private lamp(key: string): THREE.MeshBasicMaterial {
    return Object.assign(new THREE.MeshBasicMaterial({ color: '#000000', side: THREE.DoubleSide }), { onBeforeCompile: (s: THREE.WebGLProgramParametersWithUniforms) => underground(s, this.glow), customProgramCacheKey: () => key });
  }

  /** Eyes and throat, how bright: 0 dark. */
  shine(eyes: number, throat: number): void {
    this.eyes.color.setRGB(5.2 * eyes, 3.5 * eyes, 0.95 * eyes);
    this.mouth.color.setRGB(3.2 * throat, 0.75 * throat, 0.08 * throat);
  }

  /** The hollow of a hand. */
  hand(side: 'L' | 'R', out: THREE.Vector3): THREE.Vector3 {
    this.bones.get(`F1A${side}`)!.getWorldPosition(out);
    return out.lerp(this.bones.get(`Hand${side}`)!.getWorldPosition(V3), 0.35);
  }

  /** How he holds himself at t. */
  pose(t: number): void {
    const [a, b, k] = along(t);
    const mix = (f: (q: Key) => number, late = 0) => {
      if (!late) return f(a) + (f(b) - f(a)) * k;
      const [c, d, j] = along(t - late);
      return f(c) + (f(d) - f(c)) * j;
    };
    const breath = Math.sin(t * 1.7);
    const set = (name: string, x: number, y: number, z = 0) => this.bones.get(name)?.rotation.set(x, y, z);
    const lean = mix((q) => q.lean) + 0.018 * breath, turn = mix((q) => q.turn), nod = mix((q) => q.nod, 0.09), look = mix((q) => q.look, 0.07);
    set('Spine', lean * 0.55, turn * 0.5);
    set('Chest', lean * 0.45 - 0.02 * breath, turn * 0.5);
    set('Neck', nod * 0.45, look * 0.4);
    set('Head', nod * 0.55, look * 0.6, look * -0.12);
    set('Jaw', mix((q) => q.jaw, 0.05), 0);
    for (const [side, s] of [['L', 1], ['R', -1]] as const) {
      const at: Partial<Record<Limb, THREE.Quaternion>> = {};
      for (const limb of LIMBS) {
        // (his right follows his left by a hair: nothing alive moves in step)
        const [c, d, j] = along(t - LAG[limb] - (s < 0 ? 0.05 : 0));
        const of = (q: Key): Dir => (limb in q.w ? q.w[limb as keyof Wings] : (s > 0 ? q.l : q.r)[limb as keyof Arms]);
        const u = REST[limb], p = of(c), q = of(d);
        const from = V1.set(u[0] * s, u[1], u[2]).normalize();
        const to = V2.set(p[0], p[1], p[2]).normalize().lerp(V3.set(q[0], q[1], q[2]).normalize(), j);
        // the wings never hold quite still: a slow beat, later toward the tips
        if (limb.startsWith('Wing')) to.add(V3.set(0.02, 0.035, 0.04).multiplyScalar(Math.sin(t * 1.55 - LAG[limb] * 5 + s * 0.2)));
        to.x *= s;
        const aim = (at[limb] = new THREE.Quaternion().setFromUnitVectors(from, to.normalize()));
        const above = FROM[limb] ? at[FROM[limb]!]! : null;
        const bone = this.bones.get(limb + side);
        if (!bone) continue;
        bone.quaternion.copy(aim);
        if (above) bone.quaternion.premultiply(Q1.copy(above).invert());
      }
      // the fingers close one after another, the little one first
      for (let i = 0; i < 5; i++) {
        const curl = mix((q) => (s > 0 ? q.cl : q.cr), 0.2 + (i < 4 ? (3 - i) * 0.045 : 0.05)) + 0.05 * Math.sin(t * 2.3 + i * 1.3 + s);
        const thumb = i === 4;
        const spread = thumb ? 0 : (i - 1.5) * 0.17 * (1 - Math.max(0, curl));
        const axis = V1.set(-0.68 * s, -0.73, 0).normalize();
        if (thumb) axis.set(0.3 * s, -0.9, 0.2).normalize();
        this.bones.get(`F${i}A${side}`)?.quaternion.setFromAxisAngle(axis, curl * (thumb ? 0.7 : 1.35) - 0.08).premultiply(Q1.setFromAxisAngle(V2.set(0, 0, 1), spread * s));
        this.bones.get(`F${i}B${side}`)?.quaternion.setFromAxisAngle(axis, curl * (thumb ? 0.8 : 1.55) + 0.06);
      }
    }
    // his wings fill as they're thrown open, and slacken after
    const wide = (x: number) => smooth(UNFOLD + 0.3, COIL - 0.2, x) - 0.5 * smooth(COIL, COIL + 0.3, x) + 1.1 * smooth(FIRE - 0.15, FIRE + 0.2, x) - 0.8 * smooth(FIRE + 0.3, FIRE + 1.1, x) - 0.8 * smooth(WRAP - 0.4, WRAP + 0.2, x);
    this.glow.uBelly.value = -0.5 * wide(t - 0.12) + 0.12 * Math.sin(t * 1.55);
  }
}

const V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3(), Q1 = new THREE.Quaternion();

/** The ghosts of what burns: pale ribbons drawn out of the fire, whirling, into the hand that calls them. */
class Souls {
  readonly mesh: THREE.Mesh;
  readonly clock = { value: 0 };
  readonly hands = { value: [new THREE.Vector3(), new THREE.Vector3()] };
  private readonly size = { value: 1 };
  private readonly from = new THREE.InstancedBufferAttribute(new Float32Array(SOULS * 4), 4);
  private readonly when = new THREE.InstancedBufferAttribute(new Float32Array(SOULS * 4), 4);
  private readonly geo = new THREE.InstancedBufferGeometry();

  constructor() {
    const strip = new THREE.PlaneGeometry(2, 1, 2, 30).translate(0, 0.5, 0);
    this.geo.index = strip.index;
    this.geo.setAttribute('position', strip.attributes.position);
    this.geo.setAttribute('aFrom', this.from);
    this.geo.setAttribute('aWhen', this.when);
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uClock: this.clock, uHands: this.hands, uSize: this.size },
      vertexShader: /* glsl */ `
        attribute vec4 aFrom; attribute vec4 aWhen; // from, seed; starts, lasts, which hand, how wide it whirls
        uniform float uClock; uniform vec3 uHands[2]; uniform float uSize;
        varying vec2 vP; varying float vLife; varying float vSeed;
        vec3 way(float s) {
          vec3 to = aWhen.z < 0.5 ? uHands[0] : uHands[1];
          float e = s * s * (3.0 - 2.0 * s);
          vec3 p = mix(aFrom.xyz, to, vec3(e, 1.0 - pow(1.0 - s, 1.6), e));
          float a = aFrom.w * 40.0 + s * (8.0 + 5.0 * aFrom.w), w = aWhen.w * uSize * sin(3.14159 * pow(s, 0.75));
          return p + vec3(cos(a) * w, 0.35 * sin(a * 1.7) * w, sin(a) * w);
        }
        void main() {
          float t = (uClock - aWhen.x) / aWhen.y;
          vP = position.xy; vSeed = aFrom.w; vLife = clamp(t, 0.0, 1.0);
          if (t <= 0.0 || t >= 1.3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          // (its head leads; the rest of it is where the head was)
          float s = clamp(t - (1.0 - position.y) * 0.3, 0.0, 1.0);
          vec3 at = way(s), on = way(min(s + 0.012, 1.0)) - way(max(s - 0.012, 0.0));
          vec3 side = normalize(cross(on + vec3(0.0, 1e-4, 0.0), cameraPosition - at));
          float head = smoothstep(0.0, 0.8, position.y) * sqrt(max(1.0 - smoothstep(0.86, 1.0, position.y), 0.0) + 0.02);
          at += side * position.x * uSize * 0.42 * head * (1.0 - 0.7 * smoothstep(0.75, 1.0, s));
          vLife = s;
          gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uClock; varying vec2 vP; varying float vLife; varying float vSeed;
        ${NOISE_GLSL}
        void main() {
          float n = noise(vec2(vP.x * 1.6 + vSeed * 20.0, vP.y * 6.0 - uClock * 2.4)) * 0.6 + noise(vec2(vP.x * 3.7, vP.y * 15.0 - uClock * 4.0 + vSeed * 9.0)) * 0.4;
          float a = smoothstep(1.0, 0.1, abs(vP.x)) * smoothstep(0.0, 0.7, vP.y) * smoothstep(0.18, 0.75, n + vP.y * 0.35);
          // two hollows for eyes and a long open mouth, near its head
          vec2 f = vec2(abs(vP.x), (vP.y - 0.86) * 9.0);
          float face = smoothstep(0.2, 0.1, length((f - vec2(0.34, 0.25)) * vec2(1.0, 1.1))) + smoothstep(0.25, 0.12, length((f - vec2(0.0, -0.45)) * vec2(1.2, 0.62)));
          a *= 1.0 - 0.6 * min(face, 1.0);
          a *= smoothstep(0.0, 0.12, vLife) * smoothstep(1.0, 0.93, vLife);
          vec3 col = mix(vec3(0.3, 0.1, 1.0), vec3(0.6, 0.62, 1.2), smoothstep(0.45, 0.95, vP.y) * (1.0 - 0.6 * abs(vP.x)));
          gl_FragColor = vec4(col * a * 0.42, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    this.mesh.visible = false;
  }

  /** One from each of these places (or as many as there's room for), each leaving as that place burns. */
  set(from: { at: THREE.Vector3; when: number }[], size: number): void {
    const n = Math.min(SOULS, from.length), step = from.length / Math.max(1, n);
    this.size.value = size;
    for (let i = 0; i < n; i++) {
      const o = from[Math.floor(i * step)];
      this.from.setXYZW(i, o.at.x, 0.3, o.at.z, Math.random());
      this.when.setXYZW(i, o.when + r(0.2, 0.9), r(1.7, 2.3), Math.random() < 0.5 ? 0 : 1, r(1.3, 3));
    }
    this.geo.instanceCount = n;
    this.from.needsUpdate = this.when.needsUpdate = true;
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
          vec3 col = mix(vec3(0.03, 0.028, 0.032), vec3(0.145, 0.138, 0.143), smoothstep(0.15, 0.85, h)) * lit * (0.65 + 0.7 * grain);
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
  private readonly blaze: Blaze;
  private readonly fiends: Fiend[] = [];
  private readonly souls: Souls[] = [];
  private readonly ashes = new Ashes();
  /** the fire's light on the cards and trees round it (one for all of them: a light more would rebuild every material) */
  private readonly light = new THREE.PointLight('#ff6a24', 0, 60, 2);
  private loading = false;
  private warm: { made: Fiend[]; frames: number } | null = null;
  private time = 0;

  constructor(private readonly stage: Stage, private readonly magic: Magic) {
    this.blaze = new Blaze(stage);
    this.group.visible = false;
    this.group.add(this.light, this.ashes.mesh, this.blaze.group);
    for (let i = 0; i < POOL; i++) {
      this.souls.push(new Souls());
      this.group.add(this.souls[i].mesh);
    }
    this.light.position.set(0, 6, 0);
    stage.scene.add(this.group);
    stage.beforeDraw.add(() => {
      if (this.group.visible) this.blaze.render(!!this.warm);
    });
    stage.onTick((dt) => {
      const here = stage.environment() === 'ritual';
      if (here && !this.loading) this.load();
      // (another arena chosen in the middle of it: they're gone)
      if (!here && this.group.visible) this.clear();
      this.group.visible = here;
      this.time += dt;
      this.ashes.clock.value = this.time;
      if (this.warm && here && ++this.warm.frames > 2) {
        for (const f of this.warm.made) f.pivot.visible = false;
        for (const s of this.souls) s.mesh.visible = false;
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
      const made = Array.from({ length: POOL }, () => new Fiend(gltf.scene, this.blaze.cast));
      // (the shaders now, and a frame or two with him deep underground, where none of him is drawn, for his mesh to be sent to the GPU:
      // not as he rises)
      for (const f of made) {
        f.pivot.position.y = -200;
        f.pivot.visible = true;
      }
      for (const s of this.souls) s.mesh.visible = true;
      await this.stage.renderer.compileAsync(this.group, this.stage.camera, this.stage.scene);
      await this.blaze.compile();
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
    const slot = this.fiends.findIndex((x) => !x.finish);
    const f = this.fiends[slot], souls = this.souls[slot];
    if (!f) return Promise.resolve(false);
    const u = this.stage.lifeUniforms;
    const rift = (u.uRift.value as THREE.Vector4[])[index], lost = u.uMatLost.value as number[];
    // which way is up the screen on the ground: he leans that way, less than the camera looks down, so he towers
    const view = this.stage.camera.getWorldDirection(new THREE.Vector3());
    let tilt = THREE.MathUtils.clamp(Math.asin(-view.y) - 0.3, 0.2, 0.95);
    const away = view.setY(0).normalize();
    const deep = Math.abs(away.x) * (mat.z - mat.x) + Math.abs(away.z) * (mat.w - mat.y);
    const at = new THREE.Vector3((mat.x + mat.z) / 2, 0, (mat.y + mat.w) / 2);
    const axis = new THREE.Vector3();
    let size = 0;
    // (across the table there's little screen above him: he stands straighter there, so as not to have to be small)
    for (const least = Math.max(0.1, tilt - 0.4); ; tilt -= 0.08) {
      axis.copy(away).multiplyScalar(Math.sin(tilt)).setY(Math.cos(tilt));
      const [s, whole] = this.sizeAt(at, axis, away, deep > 16);
      size = s;
      if (whole || tilt - 0.08 < least) break;
    }
    const hole = HOLE * size;
    f.pivot.position.copy(at);
    f.pivot.rotation.set(-tilt, Math.atan2(-away.x, -away.z), 0);
    f.pivot.scale.setScalar(size);
    f.glow.uBase.value.set(at.x, at.y, at.z, size);
    f.glow.uAxis.value.copy(axis);
    f.glow.uFace.value.copy(away).negate();
    this.blaze.size.value = size;
    // (the moon's behind him: his shadow falls toward whoever's watching)
    this.blaze.slant[slot].set(-away.x, -away.z).multiplyScalar(1.05).add(new THREE.Vector2(0.18 * -away.z, 0.18 * away.x));

    // when the fire reaches a point: the floor shader's front, without its raggedness (RITUAL_MAIN)
    const ex = Math.max(at.x - mat.x, mat.z - at.x), ez = Math.max(at.z - mat.y, mat.w - at.z);
    const spread = (x: number, z: number) => (Math.hypot((x - at.x) / ex, (z - at.z) / ez) / 1.42) * 0.7 + 0.15;
    const reached = (x: number, z: number) => FIRE + ((spread(x, z) + 0.12) / 1.35) * (BURNT - FIRE);
    const from = this.time;
    const due = offerings.map((o) => ({
      o, done: false,
      // (what lies over the pit goes as it opens)
      from: Math.hypot(o.at.x - at.x, o.at.z - at.z) < hole * 1.15 ? OPEN + 0.35 + Math.random() * 0.4 : reached(o.at.x, o.at.z) + r(-0.05, 0.2),
    }));
    for (const d of due) if (d.from > FIRE) this.ashes.add(d.o, from + (d.from + BURN * 0.45) / RATE);
    souls.set(due.map((d) => ({ at: d.o.at, when: Math.max(d.from, FIRE + 0.2) })), size);

    const beats: [number, () => void][] = [
      [0, () => sfx.rumble(pan)],
      [OPEN, () => { sfx.collapse(pan); this.shake(0.45); }],
      [RISE, () => sfx.demonRise(pan)],
      [UNFOLD, () => sfx.demonWings(pan)],
      [FIRE - 0.15, () => { sfx.demonRoar(pan); this.shake(0.7); }],
      [FIRE, () => { sfx.inferno(pan, (BURNT - FIRE + 1) / RATE); this.shake(0.4); }],
      [FIRE + 1, () => sfx.souls(pan)],
      [SNUFF, () => sfx.sizzle(pan)],
      [DAWN, () => sfx.toll(pan)],
      [SINK, () => sfx.rumble(pan)],
      [CLOSE + 0.2, () => sfx.sizzle(pan)],
    ];
    f.pivot.visible = souls.mesh.visible = true;
    let emitted = 0;
    return new Promise((resolve) => {
      let whole = false;
      f.finish = () => {
        f.finish = null;
        f.tween?.kill();
        f.tween = null;
        f.pivot.visible = souls.mesh.visible = false;
        rift.set(0, 0, 0, 0);
        this.blaze.heat[index].set(0, 0, 0, 0);
        this.blaze.palms[slot].set(0, 0, 0, 0);
        this.shine();
        for (const d of due) if (!d.done) { d.done = true; d.o.gone(); }
        resolve(whole);
      };
      const st = { t: 0 };
      f.tween = gsap.to(st, {
        t: END, duration: END / RATE, ease: 'none',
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
          this.act(f, slot, index, t);
          souls.clock.value = t;
          f.hand('L', souls.hands.value[0]);
          f.hand('R', souls.hands.value[1]);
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
  private sizeAt(at: THREE.Vector3, axis: THREE.Vector3, away: THREE.Vector3, tall: boolean): [number, boolean] {
    const cam = this.stage.camera;
    cam.updateMatrixWorld();
    const across = new THREE.Vector3(-away.z, 0, away.x);
    // (at the sides of a table of four, no bigger than leaves the seat beside it in view)
    const full = cam.position.distanceTo(at) * (tall ? 0.0145 : 0.026);
    let size = full;
    for (; size > full * 0.45; size *= 0.96) {
      const horns = at.clone().addScaledVector(axis, 13 * size).project(cam);
      const wing = [-1, 1].map((s) => at.clone().addScaledVector(axis, 9 * size).addScaledVector(across, s * 13 * size).project(cam));
      if (horns.y < 0.98 && wing.every((p) => Math.abs(p.x) < 1.1)) break;
    }
    return [size, size > full * 0.7];
  }

  /** His part: where he is, how he holds himself at t, and what burns round him. */
  private act(f: Fiend, slot: number, index: number, t: number): void {
    const x = THREE.MathUtils.clamp((t - RISE) / (UP - RISE), 0, 1);
    // (slow as a mountain: he heaves up, checks, and heaves again)
    const rise = 1 - Math.pow(1 - x, 2.2) - 0.03 * Math.sin(x * Math.PI * 4) * (1 - x);
    const sink = Math.pow(THREE.MathUtils.clamp((t - SINK) / (UNDER - SINK), 0, 1), 2.0);
    f.body.position.y = -DEPTH * (1 - rise + sink) + 0.5 * smooth(COIL + 0.3, FIRE, t) * (1 - smooth(FIRE + 0.3, FIRE + 1.2, t)) - 0.5 * smooth(COIL - 0.2, COIL + 0.2, t) * (1 - smooth(COIL + 0.3, FIRE, t));
    f.pivot.visible = t > RISE && t < UNDER;
    f.pose(t);
    f.pivot.updateMatrixWorld(true);
    const roar = smooth(FIRE - 0.25, FIRE + 0.05, t) * (1 - smooth(FIRE + 0.6, FIRE + 1.2, t));
    const dawn = smooth(DAWN - 0.1, DAWN + 0.55, t) * (1 - smooth(UNDER - 0.2, END, t));
    // a blink as he first looks out
    const lids = smooth(EYES, EYES + 0.5, t) * (1 - 0.95 * Math.exp(-Math.pow((t - EYES - 0.95) / 0.07, 2)));
    const eyes = lids * (0.75 + 0.6 * roar) * (1 - 0.85 * smooth(WRAP - 0.1, WRAP + 0.5, t));
    f.shine(eyes, smooth(EYES + 0.3, FIRE, t) * (0.16 + 1.1 * roar + 0.3 * smooth(FIRE, FIRE + 0.4, t)) * (1 - smooth(WRAP - 0.2, WRAP + 0.4, t)));

    const blast = smooth(FIRE - 0.12, FIRE + 0.12, t) * (1 - smooth(FIRE + 0.5, FIRE + 1.5, t));
    const burn = smooth(FIRE, FIRE + 0.4, t) * (1 - smooth(BURNT - 0.2, BURNT + 0.9, t));
    const pit = smooth(OPEN + 0.2, 1.5, t) * (1 - smooth(CLOSE - 0.4, CLOSE + 0.5, t));
    // (it draws down as he gathers himself, leaps with his arms, and shrinks from the light)
    const column = pit * (0.95 - 0.35 * smooth(COIL - 0.2, COIL + 0.25, t) * (1 - smooth(FIRE - 0.12, FIRE, t)) + 1.9 * blast + 0.35 * burn - 0.45 * dawn);
    this.blaze.heat[index].set(column, burn, 0.8 * smooth(UNFOLD - 0.6, COIL - 0.4, t) * (1 - 0.55 * burn) * (1 - smooth(SINK, UNDER - 0.2, t)), dawn);

    // the flame he holds: caught out of the fire, then crushed
    const held = smooth(GAZE + 0.15, GAZE + 0.6, t) * (1 - smooth(SNUFF - 0.02, SNUFF + 0.12, t));
    const palm = f.hand('R', V2), k = f.pivot.scale.x;
    this.blaze.palms[slot].set(palm.x, palm.y + 0.25 * k, palm.z, held * 1.25 * k);
    f.glow.uPalm.value.set(palm.x, palm.y + 0.9 * k, palm.z, held);

    f.glow.uFire.value = pit * (0.62 + 0.25 * smooth(FIRE - 0.1, FIRE + 0.15, t) + 0.75 * blast + 0.35 * burn - 0.35 * held - 0.3 * dawn);
    f.glow.uDawn.value = dawn;
    f.glow.uTime.value = t;
    f.glow.uOver.value = 11 * smooth(UP - 0.9, UP + 0.3, t) * (1 - smooth(SINK + 0.1, SINK + 0.8, t)) * k;
  }

  /** What flies off it: sparks from the pit and the mat, and afterwards ash coming down. */
  private spit(f: Fiend, t: number, emitted: number, at: THREE.Vector3, hole: number, mat: THREE.Vector4, reached: (x: number, z: number) => number): number {
    const share = particles();
    if (!share) return 0;
    const k = f.pivot.scale.x;
    // (by the clock, not the frame)
    const n = Math.floor(t * 60);
    const spark = (pos: THREE.Vector3, up: number, wide: number) => this.magic.add.emit({ pos, vel: new THREE.Vector3(r(-wide, wide), r(up * 0.4, up), r(-wide, wide)), frame: Frame.Dot, color: Math.random() < 0.4 ? '#ffd890' : '#ff8a2a', colorEnd: '#5a1006', size: r(0.05, 0.17) * k, life: r(0.9, 2.4), drag: 0.7, gravity: -0.5, sway: 1.7, fadeIn: 0.05 });
    for (let i = Math.min(n - emitted, 6); i > 0; i--) {
      const go = (chance: number) => Math.random() < chance * share;
      if (t > OPEN + 0.2 && t < CLOSE) {
        const blast = Math.abs(t - FIRE - 0.15) < 0.4 ? 5 : 1;
        for (let j = 0; j < blast; j++) {
          if (!go(0.8)) continue;
          const a = Math.random() * Math.PI * 2, d = hole * Math.sqrt(Math.random());
          spark(new THREE.Vector3(at.x + Math.cos(a) * d, 0.2, at.z + Math.sin(a) * d), blast > 1 ? 17 : 8, blast > 1 ? 5 : 1.6);
        }
      }
      if (t > FIRE + 0.2 && t < BURNT + 0.4) {
        for (let j = 0; j < 2; j++) {
          const x = r(mat.x, mat.z), z = r(mat.y, mat.w);
          if (go(0.8) && t > reached(x, z)) spark(new THREE.Vector3(x, 0.4, z), 7, 1);
        }
      }
      if (t > FIRE + 1.6 && go(0.6)) {
        // ash, turning as it settles
        const pos = new THREE.Vector3(r(mat.x, mat.z), r(3, 8), r(mat.y, mat.w));
        this.magic.norm.emit({ pos, vel: new THREE.Vector3(r(-0.5, 0.5), r(-1.4, -0.6), r(-0.5, 0.5)), frame: Frame.Splat, color: '#8d8788', colorEnd: '#5c585b', size: r(0.08, 0.2), life: r(2.2, 4), alpha: 0.75, rot: r(-3, 3), spin: r(-2, 2), sway: 1.6, drag: 0.2, fadeIn: 0.2 });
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
