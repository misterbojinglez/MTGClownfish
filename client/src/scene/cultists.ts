import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Stage } from './stage';
import { NOISE_GLSL } from './environments';
import { DUEL_CIRCLE } from './layout';
import { settings } from '../settings';
import { sfx } from '../audio';

/**
 * The two cultists at the heart of the ritual circle. While three or four play they stand either side of the seal,
 * facing each other, chanting under their breath and weaving something out of its light. When a demon comes (Table.damned)
 * they throw their hands up to the sky, and go back to their chant once he's gone. When the table closes up into a duel
 * (Table.reseat) there's no room for them: they fold their hands in their sleeves and walk off, one left, one right,
 * down the aisle that opens between the two play areas.
 *
 * One skinned body (arenas/ritual/cultist.py), no baked animation: as with the demon, each limb is aimed at a direction, here a
 * blend of three ways of holding himself (chanting, exulting, walking) by how far he is into each.
 */

type Dir = readonly [number, number, number];
const LIMBS = ['Arm', 'Fore', 'Hand'] as const;
/** how he's built (cultist.py prints it): the way each limb runs, his left's (his right mirrors it) */
const REST: Record<(typeof LIMBS)[number], Dir> = { Arm: [0.723, -0.622, 0.301], Fore: [0.45, -0.53, 0.719], Hand: [0.4, -0.449, 0.799] };

/** how far from the seal's middle they stand, and how fast they walk */
const APART = 5.4, PACE = 5;
/** his size: a head and more over a man's, to be made out from so high up */
const SIZE = 1.32;
const TURN = 0.9;
/** one gesture's length */
const BEAT = 6.5;
const VIOLET = 'vec3(0.36, 0.1, 1.0)';

const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);
const V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3(), Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion();

interface Shared {
  uTime: THREE.IUniform<number>;
  /** the seal: x, z; how strongly the conjuring burns */
  uSeal: THREE.IUniform<THREE.Vector3>;
}
interface Own { uWalk: THREE.IUniform<number>; uJoy: THREE.IUniform<number>; uStep: THREE.IUniform<number> }

/** Cloth and skin: dark, drawn by the seal's violet light from below and before them, and the moon along their edges. */
function garb(kind: 'cloth' | 'skin', shared: Shared, own: Own, rest: THREE.Matrix4): THREE.MeshStandardMaterial {
  const cloth = kind === 'cloth';
  const m = new THREE.MeshStandardMaterial({ color: cloth ? '#4b2f5e' : '#b59a94', roughness: cloth ? 0.86 : 0.6, metalness: 0, vertexColors: true, side: cloth ? THREE.DoubleSide : THREE.FrontSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, own, { uRest: { value: rest } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uRest; uniform float uTime; uniform float uWalk; uniform float uJoy; uniform float uStep; varying vec3 vRest; varying vec3 vAt;')
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vRest = (uRest * vec4(position, 1.0)).xyz;
        #ifdef USE_COLOR
        {
          // his skirts: stirring as he sways, streaming behind him and kicked out by each step as he walks, billowing as he exults
          float l = vColor.b, a = atan(vRest.x, vRest.z);
          vec3 off = vec3(sin(uTime * 0.9 + vRest.y * 0.8), 0.0, sin(uTime * 0.7 + a)) * 0.05 * l;
          off.z -= uWalk * l * l * (0.42 + 0.1 * sin(uTime * 7.0 + vRest.y * 3.0));
          off.xz += vec2(sin(a), cos(a)) * uWalk * l * 0.09 * sin(uStep + a * 2.0 - vRest.y * 2.0);
          off.z += uWalk * l * 0.34 * max(vRest.z, 0.0) * max(sin(uStep + (vRest.x > 0.0 ? 0.0 : 3.14159)), 0.0) * smoothstep(0.75, 0.2, abs(abs(vRest.x) - 0.35));
          off.xz += vec2(sin(a), cos(a)) * uJoy * l * (0.17 + 0.09 * sin(uTime * 5.0 + a * 3.0 + vRest.y * 2.0));
          transformed += off / length(uRest[0].xyz);
        }
        #endif`)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      uniform vec3 uSeal; uniform float uTime; varying vec3 vRest; varying vec3 vAt;
      ${NOISE_GLSL}
      float weave(vec3 p) {
        float a = atan(p.x, p.z + 0.05);
        return noise(vec2(a * 9.0, p.y * 1.6)) * 0.6 + noise(vec2(a * 40.0, p.y * 38.0)) * 0.25 + noise(p.xy * 5.0 + p.z * 4.0) * 0.4;
      }`)
      .replace('#include <normal_fragment_maps>', cloth ? /* glsl */ `#include <normal_fragment_maps>
        {
          float gr = weave(vRest);
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          normal = normalize(abs(det) * normal - sign(det) * (dFdx(gr) * r1 + dFdy(gr) * r2) * 0.05);
        }` : '#include <normal_fragment_maps>')
      .replace('#include <color_fragment>', /* glsl */ `
        float open_ = 0.25 + 0.75 * vColor.r;
        ${cloth ? /* glsl */ `
        // (gold thread along every hem, in a pattern; the lining nearly black)
        float gold = vColor.g * (0.55 + 0.45 * step(0.5, fract(vRest.y * 6.0 + atan(vRest.x, vRest.z) * 5.0)));
        diffuseColor.rgb *= 0.75 + 0.5 * noise(vRest.xy * 2.0 + vRest.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.56, 0.16), gold);
        if (!gl_FrontFacing) { diffuseColor.rgb *= 0.22; open_ *= 0.35; }` : ''}
        diffuseColor.rgb *= open_;`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        {
          vec3 Nv = normalize(normal), Vv = normalize(vViewPosition);
          vec3 to = vec3(uSeal.x, 0.9, uSeal.y) - vAt;
          float d2 = dot(to, to);
          float nl = max((dot(Nv, normalize((viewMatrix * vec4(to, 0.0)).xyz)) + 0.25) / 1.25, 0.0);
          float beat = 0.88 + 0.12 * sin(uTime * 2.3) * sin(uTime * 1.1);
          totalEmissiveRadiance += (diffuseColor.rgb + 0.012 * open_) * ${VIOLET} * nl * nl * beat * (44.0 + 60.0 * uSeal.z) / (d2 * 0.55 + 2.0);
          float rim = pow(1.0 - min(abs(dot(Nv, Vv)), 1.0), 3.0) ${cloth ? '* (gl_FrontFacing ? 1.0 : 0.0)' : ''};
          vec3 moon = normalize((viewMatrix * vec4(-0.58, 0.64, -0.5, 0.0)).xyz);
          totalEmissiveRadiance += vec3(0.3, 0.32, 0.7) * rim * smoothstep(-0.2, 0.7, dot(Nv, moon)) * open_ * 1.1;
        }`);
  };
  m.customProgramCacheKey = () => `cultist-${kind}`;
  return m;
}

/** One of them. */
class Cultist {
  readonly body: THREE.Object3D;
  private readonly bones = new Map<string, THREE.Object3D>();
  private readonly own: Own = { uWalk: { value: 0 }, uJoy: { value: 0 }, uStep: { value: 0 } };
  readonly glow = new THREE.MeshBasicMaterial({ color: '#000' });
  /** his long shadow, thrown outward by the seal */
  readonly shadow: THREE.Mesh;
  /** how far into each: walking, exulting */
  walk = 0;
  joy = 0;
  gone = false;
  private went = 0;

  constructor(template: THREE.Object3D, shared: Shared, readonly side: 1 | -1) {
    this.body = SkeletonUtils.clone(template);
    this.body.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if ((o as THREE.Bone).isBone) this.bones.set(o.name, o);
      if (!mesh.isMesh) return;
      const name = (mesh.material as THREE.Material).name;
      const rest = mesh.skeleton.boneInverses[mesh.skeleton.bones.findIndex((b) => b.name === 'Root')];
      mesh.material = name === 'CultGlow' ? this.glow : garb(name === 'CultSkin' ? 'skin' : 'cloth', shared, this.own, rest);
      mesh.frustumCulled = false;
    });
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uFar: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uFar; varying vec2 vUv;
        void main() {
          // under him, and stretching away from the light
          vec2 q = vec2(vUv.x * 8.0 - 1.6, (vUv.y - 0.5) * 4.0);
          float under = smoothstep(1.55, 0.5, length(q));
          float w = 0.95 + 0.12 * q.x;
          float thrown = smoothstep(w, w * 0.35, abs(q.y)) * smoothstep(-0.4, 0.5, q.x) * smoothstep(6.2, 1.0, q.x) * uFar;
          gl_FragColor = vec4(0.0, 0.0, 0.004, max(under * 0.75, thrown * 0.62));
        }`,
    }));
    this.shadow.scale.set(10, 1, 5);
    this.shadow.renderOrder = 1;
  }

  /** Back beside the seal. */
  enter(): void {
    this.walk = this.joy = this.went = 0;
    this.gone = false;
  }

  /** On his way off: moved along by dt, until he's out of sight. */
  leave(dt: number, camera: THREE.Camera): void {
    this.walk += dt;
    this.went += dt * PACE * smooth(0.45, 1.3, this.walk);
    if (this.went < 8) return;
    V1.copy(this.body.position).setY(2).project(camera);
    if (this.went > 60 || Math.abs(V1.x) > 1.12) this.gone = true;
  }

  /** Where he stands and how he holds himself. `t`: his own time; `look`: where a demon stands, if one does. */
  pose(t: number, seal: THREE.Vector3, look: THREE.Vector3 | null): void {
    const s = this.side;
    const w = smooth(0, 0.7, this.walk), e = this.joy * (1 - w), c = Math.max(0, 1 - w - e);
    const x = seal.x + s * (APART + this.went);
    // (into the aisle between the two play areas)
    const z = seal.z + 0.45 + (DUEL_CIRCLE.z - seal.z - 0.45) * smooth(0, 9, this.went);
    const stride = this.went * 1.7;
    this.body.scale.setScalar(SIZE);
    this.body.position.set(x, Math.abs(Math.sin(stride)) * 0.07 * w, z);
    // facing the other across the seal, a little toward whoever's watching; then round, by way of them, to go
    const facing = -s * (Math.PI / 2 - 0.3), out = s * (Math.PI / 2 + 0.1 * (1 - smooth(5, 9, this.went)));
    let turn = facing + (out - facing) * smooth(0, TURN, this.walk);
    if (look && e > 0) {
      let to = Math.atan2(look.x - x, look.z - z) - facing;
      to = Math.atan2(Math.sin(to), Math.cos(to));
      turn += THREE.MathUtils.clamp(to, -0.55, 0.55) * e;
    }
    this.body.rotation.set(0, turn, 0);
    this.shadow.position.set(x + s * 3, 0.035, z);
    this.shadow.rotation.y = s > 0 ? 0 : Math.PI;
    (this.shadow.material as THREE.ShaderMaterial).uniforms.uFar.value = 1 - smooth(1, 9, this.went);

    const set = (name: string, a: number, b: number, d = 0) => this.bones.get(name)?.rotation.set(a, b, d);
    const sway = Math.sin(t * 0.97), breath = Math.sin(t * 1.9);
    const roll = Math.sin(stride) * 0.045 * w;
    set('Hips', 0.05 * w + c * 0.035 * Math.sin(t * 0.6) - 0.05 * e, c * 0.09 * sway + 0.08 * w * Math.sin(stride), c * 0.03 * sway + roll);
    set('Chest', 0.03 * breath * c + 0.07 * w - 0.24 * e, c * 0.06 * Math.sin(t * 0.97 - 0.5), c * 0.035 * Math.sin(t * 0.97 - 0.6) - roll);
    set('Hood', c * (0.13 + 0.07 * Math.sin(t * 1.9 - 0.4)) + 0.2 * w - 0.5 * e, c * 0.1 * Math.sin(t * 0.43) + e * 0.06 * Math.sin(t * 2.1), c * 0.05 * Math.sin(t * 0.97 - 1));

    // the chant's gestures, one flowing into the next: weaving over the seal; one hand drawing a sign on the air; gathering and giving
    const n = Math.floor(t / BEAT), k = smooth(0.72, 1, t / BEAT - n);
    for (const [S, m] of [['L', 1], ['R', -1]] as const) {
      const at: THREE.Quaternion[] = [];
      const [g, h] = [n, n + 1].map((i) => gesture(((i % 4) + 4) % 4, t, m));
      LIMBS.forEach((limb, i) => {
        const late = t - i * 0.1;
        const to = V1.fromArray(g[i]).normalize().lerp(V2.fromArray(h[i]).normalize(), k).multiplyScalar(c);
        const shiver = 0.05 * Math.sin(late * 11 + m) + 0.05 * Math.sin(late * 2.6 + m * 0.7);
        const up: Dir[] = [[0.56, 0.78, 0.26 + shiver], [0.26 + shiver, 0.95, 0.1], [0.12, 0.95, -0.2 + shiver]];
        const folded: Dir[] = [[0.2, -0.86, 0.42], [-0.74, 0.02, 0.62], [-0.94, 0.02, 0.3]];
        to.addScaledVector(V2.fromArray(up[i]).normalize(), e).addScaledVector(V2.fromArray(folded[i]).normalize(), w);
        to.x *= m;
        const r = REST[limb];
        at[i] = new THREE.Quaternion().setFromUnitVectors(V3.set(r[0] * m, r[1], r[2]).normalize(), to.normalize());
        const bone = this.bones.get(limb + S)!;
        bone.quaternion.copy(at[i]);
        if (i) bone.quaternion.premultiply(Q1.copy(at[i - 1]).invert());
      });
      // (his cuff hangs straight down whatever his arm does, swinging a little after it)
      this.bones.get(`Sleeve${S}`)!.quaternion.copy(at[1]).invert().multiply(Q2.setFromEuler(new THREE.Euler(0.1 * Math.sin(t * 1.3 + m) + 0.25 * w * Math.sin(stride - 0.8), 0, 0.09 * Math.sin(t * 1.1))));
      const curl = c * (0.3 + 0.28 * Math.sin(t * 1.25 + m * 1.2)) + e * -0.12 + w * 0.6;
      const r = REST.Hand;
      this.bones.get(`Fing${S}`)!.quaternion.setFromAxisAngle(V1.set(r[0] * m, r[1], r[2]).cross(V2.set(0, -1, 0)).normalize(), curl);
    }
    this.own.uWalk.value = smooth(0.4, 1.3, this.walk);
    this.own.uStep.value = stride;
    this.own.uJoy.value = e;
    const lit = (0.8 + 0.2 * Math.sin(t * 1.7)) * (1 + 1.3 * e);
    this.glow.color.setRGB(1.1 * lit, 0.42 * lit, 2.6 * lit);
  }

  hand(S: 'L' | 'R', out: THREE.Vector3): THREE.Vector3 {
    return this.bones.get(`Fing${S}`)!.getWorldPosition(out);
  }
}

/** The way his arm runs, shoulder to fingers, in one of the chant's gestures. m: 1 his left, -1 his right. */
function gesture(i: number, t: number, m: number): Dir[] {
  const a = t * 1.35 + (m > 0 ? 0 : Math.PI), C = Math.cos(a), S = Math.sin(a);
  if (i === 0) return [[0.48 + 0.1 * C, -0.42 + 0.12 * S, 0.76], [0.02 + 0.34 * C, 0.26 + 0.34 * S, 0.9], [-0.05 + 0.4 * C, 0.36 + 0.3 * S, 0.8]];
  if (i === 1 || i === 3) {
    // (his right hand draws it the first time, his left the next)
    if ((i === 1) === m < 0) return [[0.46, 0.22 + 0.1 * S, 0.84], [0.12 + 0.42 * Math.cos(t * 1.1), 0.78 + 0.24 * Math.sin(t * 2.2), 0.52], [0.05 + 0.4 * Math.cos(t * 1.1 - 0.4), 0.74, 0.62]];
    return [[0.42, -0.74, 0.5], [-0.24, 0.04 + 0.08 * S, 0.95], [-0.3, 0.4, 0.86]];
  }
  const o = 0.5 - 0.5 * Math.cos(t * 1.05);
  return [[0.3 + 0.52 * o, -0.55 + 0.42 * o, 0.7], [-0.5 + 1.02 * o, 0.2 + 0.26 * o, 0.84], [-0.4 + 0.9 * o, 0.45 + 0.2 * o, 0.7]];
}

const MOTES = 260;

export class Cultists {
  private readonly group = new THREE.Group();
  private pair: Cultist[] = [];
  private loading = false;
  private state: 'away' | 'here' | 'leaving' = 'away';
  private time = 0;
  private joyFrom = 0;
  private joyTill = -1;
  private readonly look = new THREE.Vector3();
  private nextVerse = 0;
  /** a game is on (behind the menus they only mouth it) */
  singing = false;
  private readonly shared: Shared = { uTime: { value: 0 }, uSeal: { value: new THREE.Vector3() } };
  private readonly hands = { value: Array.from({ length: 4 }, () => new THREE.Vector3()) };
  private readonly scale = { value: 800 };
  private readonly motes: THREE.Points;
  private readonly orb: THREE.Mesh;

  constructor(private readonly stage: Stage) {
    this.group.visible = false;
    this.motes = this.sparks();
    this.orb = this.conjured();
    this.group.add(this.motes, this.orb);
    stage.scene.add(this.group);
    stage.onTick((dt) => this.tick(dt));
  }

  /** What they weave: motes drawn from their hands and up out of the seal, winding in to the light between them. */
  private sparks(): THREE.Points {
    const how = new Float32Array(MOTES * 4);
    for (let i = 0; i < how.length; i++) how[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MOTES * 3), 3));
    g.setAttribute('aHow', new THREE.BufferAttribute(how, 4));
    const p = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { ...this.shared, uHands: this.hands, uScale: this.scale },
      vertexShader: /* glsl */ `
        uniform float uTime; uniform vec3 uSeal; uniform vec3 uHands[4]; uniform float uScale; attribute vec4 aHow; varying vec3 vC;
        void main() {
          float u = fract(uTime * (0.1 + 0.09 * aHow.y) * (1.0 + 0.5 * step(1.2, uSeal.z)) + aHow.x);
          float joy = max(uSeal.z - 1.0, 0.0);
          vec3 heart = vec3(uSeal.x, 2.9 + 1.1 * joy, uSeal.y), at;
          float a = aHow.z * 6.2832 + u * 7.0;
          if (aHow.w < 0.55) {
            // from a hand, in a slack thread
            int h = int(aHow.w / 0.1375);
            vec3 from = h == 0 ? uHands[0] : h == 1 ? uHands[1] : h == 2 ? uHands[2] : uHands[3];
            at = mix(from, heart, u * u * (3.0 - 2.0 * u));
            at.y += sin(u * 3.1416) * (0.35 + 0.5 * aHow.y);
            at += vec3(cos(a), sin(a * 1.3), sin(a)) * 0.26 * sin(u * 3.1416);
          } else {
            // up out of the seal, winding
            float r = mix(2.3, 0.25, pow(u, 0.7)) * (0.7 + 0.5 * aHow.y);
            at = vec3(uSeal.x + cos(a) * r, u * (3.2 + 5.0 * joy) * (0.6 + 0.6 * aHow.y), uSeal.y + sin(a) * r);
          }
          vec4 mv = viewMatrix * vec4(at, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (0.1 + 0.13 * aHow.y) * (1.0 + 0.4 * joy) * uScale / -mv.z;
          vC = mix(vec3(0.42, 0.12, 1.15), vec3(1.0, 0.72, 1.3), aHow.y * aHow.y) * smoothstep(0.0, 0.12, u) * smoothstep(1.0, 0.8, u) * min(uSeal.z, 1.0) * (0.75 + 0.7 * joy);
        }`,
      fragmentShader: 'varying vec3 vC; void main() { float a = max(1.0 - length(gl_PointCoord - 0.5) * 2.0, 0.0); gl_FragColor = vec4(vC * a * a * 1.5, 1.0); }',
    }));
    p.frustumCulled = false;
    p.renderOrder = 7;
    return p;
  }

  /** The light between them: a small knot of violet smoke turning on itself, that leaps up when they exult. */
  private conjured(): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...this.shared },
      vertexShader: /* glsl */ `
        uniform vec3 uSeal; varying vec2 vQ;
        void main() {
          float joy = max(uSeal.z - 1.0, 0.0);
          vQ = position.xy;
          vec4 c = viewMatrix * vec4(uSeal.x, 2.9 + 1.1 * joy, uSeal.y, 1.0);
          c.xy += position.xy * vec2(1.7, 1.7 + 1.3 * joy);
          gl_Position = projectionMatrix * c;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec3 uSeal; varying vec2 vQ;
        ${NOISE_GLSL}
        void main() {
          float r = length(vQ);
          if (r > 1.0) discard;
          // smoke wound round the middle, tighter toward it
          float a = 2.6 / (r + 0.35) + uTime * 0.7;
          vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * vQ;
          float n = noise(q * 3.2 + uTime * 0.2) * 0.6 + noise(q * 7.5 - uTime * 0.3) * 0.4;
          float thread = smoothstep(0.13, 0.0, abs(n - 0.5)) * smoothstep(0.95, 0.15, r);
          float heart = exp(-r * r * 30.0);
          vec3 col = ${VIOLET} * (thread * 0.5 + exp(-r * r * 6.0) * 0.35) + vec3(0.9, 0.62, 1.2) * heart * 0.8;
          gl_FragColor = vec4(col * uSeal.z * (0.85 + 0.15 * sin(uTime * 2.3)) * smoothstep(1.0, 0.7, r), 1.0);
        }`,
    }));
    m.frustumCulled = false;
    m.renderOrder = 7;
    return m;
  }

  private load(): void {
    this.loading = true;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.loadAsync('/arena/ritual/cultist.glb').then((gltf) => {
      const pair = ([-1, 1] as const).map((side) => new Cultist(gltf.scene, this.shared, side));
      for (const c of pair) {
        c.body.visible = c.shadow.visible = false;
        this.group.add(c.body, c.shadow);
      }
      this.pair = pair;
      this.stage.wake();
    }).catch((err) => console.warn('[ritual] the cultists failed to load', err));
  }

  /** A demon comes, at `at`: hands to the sky from `from` seconds from now until `till`. */
  exult(from: number, till: number, at: THREE.Vector3): void {
    // (another one while they're at it: they go on)
    if (this.time > this.joyTill) this.joyFrom = this.time + from;
    this.joyTill = Math.max(this.joyTill, this.time + till);
    this.look.copy(at);
  }

  /** The table closes up into a duel: off they go. */
  dismiss(): void {
    if (this.state !== 'here') return;
    this.state = 'leaving';
    this.joyTill = -1;
    sfx.stopChant(2.5);
  }

  /** A new game, or the end of one. */
  clear(): void {
    this.state = 'away';
    this.joyTill = -1;
    this.singing = false;
    sfx.stopChant(0.6);
  }

  private tick(dt: number): void {
    const here = this.stage.environment() === 'ritual';
    if (here && !this.loading) this.load();
    const u = this.stage.lifeUniforms;
    const many = (u.uMatCount.value as number) >= 3;
    if (!here) {
      if (this.group.visible) sfx.stopChant(0.4);
      if (this.state === 'leaving') this.state = 'away';
      this.group.visible = false;
      this.nextVerse = 0;
      return;
    }
    if (this.state === 'away' && many) {
      this.state = 'here';
      for (const c of this.pair) c.enter();
      this.nextVerse = this.time + 1.5;
    } else if (this.state === 'here' && !many) this.clear();
    if (this.state === 'leaving' && this.pair.every((c) => c.gone)) this.state = 'away';
    this.group.visible = this.state !== 'away' && this.pair.length > 0;
    this.time += dt;
    if (!this.group.visible) return;

    const circle = this.stage.tableCircle();
    const seal = V3.set(circle.x, 0, circle.z).clone();
    const joyful = this.time >= this.joyFrom && this.time < this.joyTill;
    const leaving = this.state === 'leaving';
    if (leaving) this.stage.wake();
    const power = leaving ? 0 : 1 + (this.pair[0].joy + this.pair[1].joy) / 2;
    this.shared.uTime.value = this.time;
    this.shared.uSeal.value.set(seal.x, seal.z, THREE.MathUtils.damp(this.shared.uSeal.value.z, power, 3, dt));
    this.scale.value = this.stage.sceneBufferHeight() / (2 * Math.tan(THREE.MathUtils.degToRad(this.stage.camera.fov / 2)));
    this.pair.forEach((c, i) => {
      c.body.visible = c.shadow.visible = !c.gone;
      if (leaving) c.leave(dt, this.stage.camera);
      // (one throws his hands up a beat before the other)
      c.joy = THREE.MathUtils.damp(c.joy, joyful && this.time > this.joyFrom + i * 0.22 ? 1 : 0, joyful ? 5 : 1.9, dt);
      // (out of step: half a verse, and a little, apart)
      c.pose(this.time + i * (BEAT * 1.5 + 0.7), seal, joyful ? this.look : null);
      c.body.updateMatrixWorld();
      c.hand('L', this.hands.value[i * 2]);
      c.hand('R', this.hands.value[i * 2 + 1]);
    });
    this.motes.visible = settings.particles !== 'off';
    this.motes.geometry.setDrawRange(0, settings.particles === 'reduced' ? MOTES * 0.45 : MOTES);

    if (!this.singing || leaving) return;
    if (joyful && this.pair[0].joy < 0.3 && this.time - dt < this.joyFrom) {
      sfx.stopChant(0.25);
      this.nextVerse = this.time;
    }
    if (this.time >= this.nextVerse) this.nextVerse = this.time + sfx.chant(joyful);
  }
}
