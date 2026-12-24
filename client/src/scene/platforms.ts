import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Stage } from './stage';
import { CARVE_GLSL, DIMIR_GROUND, NOISE_GLSL, RIM_GLSL } from './environments';
import { Frame, type Magic } from './magic';
import { MIRROR_LAYER } from './mirror';
import { settings } from '../settings';
import { sfx } from '../audio';

/**
 * The Dimir hideout's play areas: a platform of heavy masonry standing out of the water under each seat (and its
 * piles), built in Blender in two halves (arenas/dimir/props.py leaf(), platform.json). The halves are the leaves of a
 * trapdoor. When a player loses, the latch gives, the leaves swing down on their outer edges, and everything on them
 * slides off and falls into the shaft beneath; the water round it, now higher than nothing, pours in over all four
 * sides, and goes on pouring for the rest of the game.
 *
 * All of it follows from the floor's own uniforms: where the mats are (uMats) and how far each one's defeat has got
 * (uMatLost, 0..1, even in time: TRAP_SECONDS of it). So a game joined after a loss, a table drawing in to a duel (the
 * platforms ride with their seats, a lost one's shaft closes over), and a new game all come out right by themselves.
 *
 * Every seat's mat is the same size, turned; a mat part of the way through its turn (Table.reseat) tells its angle by
 * its proportions.
 */

/** How long a trapdoor takes, from the first tremor to the water settling into its fall (seconds). */
export const TRAP_SECONDS = 6;
const T_LATCH = 0.95;
/** when the water starts over the edge */
const T_POUR = 1.25;
/** the model's half size (props.py PLAT_X, PLAT_Y), and how far it reaches past a mat along it (its piles) and across */
const MODEL = { x: 25, z: 6 };
const PAST = { x: 2.95, z: 0.42 };
/** a mat's half size along and across (layout.ts matRect; the opponents' are a little shallower) */
const MAT_HALF = 21.8;
const H = -DIMIR_GROUND;
const DEPTH = 18;
const GRAVITY = 21;
/** how long the water's fall is followed (seconds): down to the shaft's foot */
const FALL = 1.32;

/** The leaves' angle against time from the latch giving: a heavy door falling on its hinge, thumping on the wall twice. */
const SWING: number[] = (() => {
  const out: number[] = [];
  const dt = 1 / 240, stop = 1.52;
  let a = 0, w = 0;
  for (let t = 0; t < 4; t += dt) {
    w += (3.9 * Math.cos(a) - 0.25 * w) * dt;
    a += w * dt;
    if (a > stop) { a = stop; w = -w * 0.24; }
    out.push(a);
  }
  return out;
})();
function swing(t: number): number {
  return t <= 0 ? 0 : SWING[Math.min(SWING.length - 1, Math.floor(t * 240))];
}

/** Something on a platform that falls with it: where it is now, turned as it goes, and what to do once it's gone. */
export interface Falling {
  obj: THREE.Object3D;
  gone(): void;
}

const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);

/** What's deep in a shaft fades into this: black, with the magic glowing far down in it. */
const FOG_GLSL = /* glsl */ `
  vec3 deepColor(float d) { return mix(vec3(0.002, 0.004, 0.008), vec3(0.002, 0.006, 0.02) * uBolt, smoothstep(8.0, 18.0, d)); }
  float deepFog(float d) { return 1.0 - exp(-max(d, 0.0) * 0.16); }
`;

interface Slot {
  root: THREE.Group;
  far: THREE.Group;
  near: THREE.Group;
  shaft: THREE.Group;
  seam: THREE.Mesh;
  uniforms: { uBox: THREE.IUniform<THREE.Vector4>; uPour: THREE.IUniform<number>; uFlow: THREE.IUniform<number>; uOpen: THREE.IUniform<number> };
  /** half size of its platform as it stands, before turning */
  hx: number;
  hz: number;
}

export class Platforms {
  private readonly group = new THREE.Group();
  private readonly slots: Slot[] = [];
  private readonly light = new THREE.PointLight('#3a6cff', 0, 30, 1.6);
  private active = false;
  private loading: Promise<void> | null = null;
  private key = '';
  private falling = 0;

  /** moved: called whenever a platform has, for what mirrors them */
  constructor(private readonly stage: Stage, private readonly moved: () => void) {
    this.group.visible = false;
    this.light.layers.enable(MIRROR_LAYER);
    this.group.add(this.light);
    stage.scene.add(this.group);
    stage.onTick(() => this.active && this.follow());
    stage.onBusy(() => this.falling > 0);
  }

  setActive(on: boolean): void {
    if (this.active === on) return;
    this.active = on;
    this.group.visible = on;
    this.key = '';
    if (on) void this.load();
    else {
      this.stage.setFloorHoles([]);
      sfx.stopTorrent();
    }
  }

  private load(): Promise<void> {
    if (this.loading) return this.loading;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    this.loading = loader.loadAsync('/arena/dimir/platform.glb').then((gltf) => {
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.layers.enable(MIRROR_LAYER);
        for (const m of [mesh.material].flat()) this.dress(m as THREE.MeshStandardMaterial);
      });
      const far = gltf.scene.getObjectByName('LeafFar'), near = gltf.scene.getObjectByName('LeafNear');
      if (!far || !near) throw new Error('leaves missing');
      for (let i = 0; i < 4; i++) this.slots.push(this.slot(far.clone(), near.clone()));
      this.key = '';
      // (the shaft's and the water's shaders now, not when the first trapdoor opens)
      void this.stage.renderer.compileAsync(this.group, this.stage.camera, this.stage.scene);
      this.stage.wake();
    }).catch((err) => console.warn('[dimir] platforms failed to load', err));
    return this.loading;
  }

  /** The stone takes the light that falls on the floor there (the shafts' pools), the eye carried across it faintly, a
   *  dark wet band at the waterline, and the shaft's darkness as a leaf hangs down in it. */
  private dress(m: THREE.MeshStandardMaterial): void {
    const u = this.stage.lifeUniforms;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uFloorRect: u.uFloorRect, uFloorLight: u.uFloorLight, uHasLight: u.uHasLight, uGold: u.uGold, uHasGold: u.uHasGold, uBolt: u.uBolt, uCircle: u.uCircle, uCarve: u.uCarve, uHasCarve: u.uHasCarve });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = (modelMatrix * vec4(position, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vAt; uniform vec4 uFloorRect; uniform sampler2D uFloorLight; uniform float uHasLight; uniform sampler2D uGold; uniform float uHasGold; uniform float uBolt; uniform vec3 uCircle;
        ${FOG_GLSL}
        ${CARVE_GLSL}`)
        .replace('#include <opaque_fragment>', /* glsl */ `
          vec2 fuv = clamp(vec2(0.5 + (vAt.x - uFloorRect.x) / uFloorRect.z, 0.5226 - (vAt.z - uFloorRect.y) / uFloorRect.w), 0.0, 1.0);
          float lum = uHasLight > 0.5 ? texture2D(uFloorLight, fuv).g : 0.2;
          float under = max(-vAt.y - ${H.toFixed(2)}, 0.0);
          // (evened out, so cards stand off it wherever they lie)
          outgoingLight *= mix(0.78, 1.42, smoothstep(0.1, 0.62, lum)) * vec3(0.9, 0.97, 1.06);
          outgoingLight *= mix(0.42, 1.0, smoothstep(${(-H).toFixed(2)} + 0.1, ${(-H).toFixed(2)} + 0.75, vAt.y));
          // the sigil runs on across the stone: the eye alight, the rest engraved
          float top = smoothstep(-0.5, -0.15, vAt.y);
          outgoingLight = engrave(outgoingLight, fuv, top, 0.13);
          if (uHasGold > 0.5) {
            float g = texture2D(uGold, fuv).r;
            float eye = smoothstep(0.9, 0.84, length(vAt.xz - uCircle.xy) / uCircle.z);
            outgoingLight += vec3(0.05, 0.15, 0.75) * smoothstep(0.62, 0.9, g) * eye * top * 0.3 * uBolt;
          }
          outgoingLight = mix(outgoingLight, deepColor(under), deepFog(under));
          #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => 'dimir-platform';
  }

  private slot(far: THREE.Object3D, near: THREE.Object3D): Slot {
    const root = new THREE.Group(), shaft = new THREE.Group();
    // each leaf hangs from a hinge at the foot of its outer edge
    const leaf = (model: THREE.Object3D, side: number) => {
      const hinge = new THREE.Group();
      model.position.set(0, H, -side * MODEL.z);
      const size = new THREE.Group();
      size.add(model);
      hinge.add(size);
      root.add(hinge);
      return hinge;
    };
    const u = this.stage.lifeUniforms;
    const own = { uBox: { value: new THREE.Vector4() }, uPour: { value: 0 }, uFlow: { value: 0 }, uOpen: { value: 0 } };
    const uniforms = { ...own, uTime: u.uTime, uBolt: u.uBolt, uFloorRect: u.uFloorRect, uFloorLight: u.uFloorLight, uHasLight: u.uHasLight };
    const head = /* glsl */ `
      uniform vec4 uBox; uniform float uPour; uniform float uFlow; uniform float uOpen; uniform float uTime; uniform float uBolt;
      ${NOISE_GLSL} ${RIM_GLSL} ${FOG_GLSL}`;

    // the shaft: walls of old coursework going down into the dark, streaming wet, the magic stirring at its foot
    const walls = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 2), new THREE.ShaderMaterial({
      uniforms, side: THREE.BackSide,
      vertexShader: /* glsl */ `
        uniform vec4 uBox; varying vec3 vAt; varying vec3 vN;
        void main() {
          vec2 c = (uBox.xy + uBox.zw) * 0.5, h = (uBox.zw - uBox.xy) * 0.5 + 0.12;
          vAt = vec3(c.x + position.x * h.x, ${(-H - 0.05).toFixed(2)} + (position.y - 0.5) * ${DEPTH.toFixed(1)}, c.y + position.z * h.y);
          vN = normal;
          gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${head} varying vec3 vAt; varying vec3 vN;
        void main() {
          if (vN.y > 0.5) discard;
          float d = -vAt.y - ${H.toFixed(2)};
          vec3 col;
          if (vN.y < -0.5) {
            float n = noise(vAt.xz * 0.5 + vec2(uTime * 0.7, -uTime * 0.5)) * noise(vAt.xz * 1.3 - uTime * 0.9);
            float e = -sdRim(vAt.xz, uBox);
            col = deepColor(18.0) * (0.7 + 0.8 * n) + vec3(0.02, 0.035, 0.05) * exp(-max(e - 1.5, 0.0) * 0.5) * n * uFlow;
          } else {
            float a = abs(vN.x) > 0.5 ? vAt.z : vAt.x;
            float row = floor(d / 1.35);
            vec2 q = vec2(a / 2.7 + hash(vec2(row, 3.0)) * 5.0, d / 1.35);
            vec2 f = fract(q);
            float joint = smoothstep(0.0, 0.05, f.x) * smoothstep(1.0, 0.95, f.x) * smoothstep(0.0, 0.09, f.y) * smoothstep(1.0, 0.91, f.y);
            float tone = 0.55 + 0.6 * hash(floor(q)) + 0.5 * (noise(vec2(a, d) * 2.3) - 0.5);
            col = vec3(0.055, 0.067, 0.08) * tone * mix(0.25, 1.0, joint);
            float run = noise(vec2(a * 3.1, -d * 0.35 + uTime * 3.0));
            col += vec3(0.08, 0.11, 0.14) * smoothstep(0.55, 0.9, run) * uFlow;
            // the lightning has got into these stones too
            float v = abs(noise(vec2(a * 0.42, d * 0.5) + 8.0) - 0.5);
            col += vec3(0.05, 0.16, 0.9) * smoothstep(0.018, 0.0, v) * smoothstep(3.0, 9.0, d) * uBolt * 0.7;
            col = mix(col, deepColor(d), deepFog(d));
          }
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    shaft.add(walls);

    // the dark hanging in it: sheets of spray one under another, so what falls through them is lost by degrees
    const sheet: number[] = [], level: number[] = [];
    for (const y of [15, 12.5, 10, 7.5, 5]) {
      for (const [x, z] of [[-1, -1], [1, 1], [1, -1], [-1, -1], [-1, 1], [1, 1]]) { sheet.push(x, -y, z); level.push(y); }
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sheet, 3));
    sg.setAttribute('level', new THREE.Float32BufferAttribute(level, 1));
    const dark = new THREE.Mesh(sg, new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform vec4 uBox; attribute float level; varying vec3 vAt; varying float vLevel;
        void main() {
          vec2 c = (uBox.xy + uBox.zw) * 0.5, h = (uBox.zw - uBox.xy) * 0.5;
          vAt = vec3(c.x + position.x * h.x, position.y - ${H.toFixed(2)}, c.y + position.z * h.y);
          vLevel = level;
          gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${head} varying vec3 vAt; varying float vLevel;
        void main() {
          float n = noise(vAt.xz * 0.35 + vec2(uTime * 0.35 + vLevel, -uTime * 0.22)) * 0.6 + noise(vAt.xz * 0.9 - uTime * 0.3 + vLevel * 3.0) * 0.4;
          float e = -sdRim(vAt.xz, uBox) - 0.6;
          // the magic far down shows through in slow, drifting patches
          float glow = smoothstep(0.5, 0.85, noise(vAt.xz * 0.16 + vec2(uTime * 0.05, vLevel)));
          vec3 col = deepColor(vLevel) + vec3(0.035, 0.05, 0.068) * smoothstep(0.42, 0.85, n) * uFlow + vec3(0.006, 0.03, 0.15) * glow * uBolt;
          gl_FragColor = vec4(col, (0.10 + 0.02 * vLevel) * (0.35 + 1.1 * n) * smoothstep(0.3, 3.2, e) * smoothstep(0.0, 0.5, uOpen));
          #include <colorspace_fragment>
        }`,
    }));
    dark.renderOrder = -4;
    shaft.add(dark);

    // the water going over: sheets hung along all four sides, each point of them where water that left the edge that
    // long ago has fallen to. Its streaks are fixed to the water, so they stretch and speed up as it falls
    const low = settings.floorDetail === 'low';
    const along = low ? 1.0 : 0.5, down = low ? 12 : 22;
    const at: number[] = [], out: number[] = [], when: number[] = [], index: number[] = [];
    const L = (MAT_HALF + PAST.x) * 2, W = MODEL.z * 2;
    for (const [nx, nz, len] of [[0, 1, L], [0, -1, L], [1, 0, W], [-1, 0, W]]) {
      const n = Math.ceil(len / along);
      for (let i = 0; i <= n; i++) {
        const s = (i / n) * 2 - 1;
        for (let j = 0; j <= down; j++) {
          at.push(nz ? s : -nx, 0, nz ? -nz : s);
          out.push(nx, nz);
          when.push(j / down);
          if (i < n && j < down) {
            const a = at.length / 3 - 1, b = a + down + 1;
            index.push(a, a + 1, b, b, a + 1, b + 1);
          }
        }
      }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    fg.setAttribute('inward', new THREE.Float32BufferAttribute(out, 2));
    fg.setAttribute('when', new THREE.Float32BufferAttribute(when, 1));
    fg.setIndex(index);
    for (const layer of [0, 1]) {
      const fall = new THREE.Mesh(fg, new THREE.ShaderMaterial({
        uniforms: { ...uniforms, uLayer: { value: layer } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          ${head} uniform float uLayer; attribute vec2 inward; attribute float when;
          varying vec3 vAt; varying float vWhen; varying float vAlong; varying float vMuch; varying float vOver;
          void main() {
            vec2 c = (uBox.xy + uBox.zw) * 0.5, h = (uBox.zw - uBox.xy) * 0.5;
            vec2 b = c + position.xz * h;
            float s = abs(inward.y) > 0.5 ? b.x : b.y;
            // along the long sides the leaf hangs from the edge, its thickness a wet ledge the water runs across first
            float ledge = (abs(inward.y) > 0.5) == (h.x > h.y) ? ${(H + 0.12).toFixed(2)} * smoothstep(0.35, 1.0, uOpen) : 0.0;
            float cross = ledge > 0.0 ? 0.16 : 0.0;
            float over = cross > 0.0 ? min(when / cross, 1.0) : 1.0;
            float t = max(when - cross, 0.0) / (1.0 - cross) * ${FALL.toFixed(2)};
            // more comes over in some places than others, as the stones of the rim let it
            float much = 0.12 + 0.88 * smoothstep(0.3, 0.7, noise(vec2(s * 0.17 + inward.x * 9.0, inward.y * 7.0 + 2.0)));
            much *= 0.82 + 0.3 * noise(vec2(s * 0.6, uTime * 0.8)) ;
            much *= uFlow;
            float edge = RIM_IN + rag(b + inward * RIM_IN) - 0.12;
            edge = mix(edge, max(edge, ledge), over);
            float v = (0.5 + 2.3 * much) * (1.0 + 0.45 * uLayer);
            float in_ = edge + v * t + (noise(vec2(s * 0.9 + uLayer * 5.0, (uTime - t) * 1.7)) - 0.5) * t * (0.9 + uLayer);
            vAt = vec3(b.x + inward.x * in_, ${(-H + 0.015).toFixed(3)} + (ledge > 0.0 ? 0.2 * smoothstep(0.0, 0.3, over) : 0.0) - ${(GRAVITY / 2).toFixed(2)} * t * t, b.y + inward.y * in_);
            vWhen = t + over * step(0.01, cross) * 0.1 + 0.02; vOver = cross > 0.0 ? smoothstep(0.0, 0.12, t) : 1.0; vAlong = s + inward.x * 31.0 + inward.y * 17.0; vMuch = much;
            gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          ${head} uniform float uLayer; uniform vec4 uFloorRect; uniform sampler2D uFloorLight; uniform float uHasLight;
          varying vec3 vAt; varying float vWhen; varying float vAlong; varying float vMuch; varying float vOver;
          void main() {
            // the first of it hasn't got this far yet
            if (vWhen > uPour + (noise(vec2(vAlong * 0.8, 1.0)) - 0.5) * 0.3) discard;
            float left = uTime - vWhen;
            float broad = noise(vec2(vAlong * 1.5 + uLayer * 40.0, left * 2.6));
            float fine = noise(vec2(vAlong * 5.5 + uLayer * 13.0, left * 6.0));
            float hair = noise(vec2(vAlong * 15.0, left * 9.0 + uLayer * 7.0));
            float body = broad * 0.5 + fine * 0.32 + hair * 0.18;
            // a whole sheet at the lip, tearing into ropes and then spray
            float need = mix(0.12, 0.66, smoothstep(0.0, 0.8, vWhen)) + 0.2 * uLayer - 0.3 * vMuch;
            float a = smoothstep(need, need + 0.26, body) * smoothstep(0.02, 0.2, vMuch);
            // (white where it tears; between, the dark shows through)
            float white = mix(0.18, smoothstep(0.08, 0.5, vWhen), vOver) * smoothstep(0.34, 0.74, body) + 0.25 * uLayer * vOver;
            vec2 fuv = clamp(vec2(0.5 + (vAt.x - uFloorRect.x) / uFloorRect.z, 0.5226 - (vAt.z - uFloorRect.y) / uFloorRect.w), 0.0, 1.0);
            float lum = uHasLight > 0.5 ? smoothstep(0.1, 0.6, texture2D(uFloorLight, fuv).g) : 0.2;
            vec3 col = mix(vec3(0.018, 0.045, 0.06), vec3(0.34, 0.45, 0.54) * (0.4 + 0.85 * lum) * (0.35 + 1.25 * fine), clamp(white, 0.0, 1.0));
            // the gleam where it bends over the edge
            col += vec3(0.3, 0.42, 0.52) * exp(-pow((vWhen - 0.13) * 11.0, 2.0)) * (0.12 + 0.5 * lum) * (0.4 + fine);
            float d = -vAt.y - ${H.toFixed(2)};
            col += vec3(0.03, 0.10, 0.42) * uBolt * smoothstep(2.0, 12.0, d) * white * 0.5;
            col = mix(col, deepColor(d), deepFog(d) * 0.92);
            // on the ledge it's a thin dark film, the stone showing under it
            a *= mix(0.45 + 0.4 * smoothstep(0.5, 0.75, fine), 1.0, vOver);
            a *= mix(0.92, 0.5, uLayer) * smoothstep(0.0, 0.05, vWhen) * smoothstep(${FALL.toFixed(2)}, ${(FALL * 0.8).toFixed(2)}, vWhen);
            gl_FragColor = vec4(col, a);
            #include <colorspace_fragment>
          }`,
      }));
      fall.renderOrder = -3;
      shaft.add(fall);
    }
    shaft.traverse((o) => (o.frustumCulled = false));

    // the light that breaks through the joint before the latch gives
    const seam = new THREE.Mesh(new THREE.PlaneGeometry(2, 3.4).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { uTime: u.uTime, uAmt: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uAmt; varying vec2 vUv; ${NOISE_GLSL}
        void main() {
          float d = abs(vUv.y - 0.5) * 3.4 + (noise(vec2(vUv.x * 90.0, uTime * 7.0)) - 0.5) * 0.12;
          float n = 0.35 + noise(vec2(vUv.x * 26.0, uTime * 4.0));
          float ends = smoothstep(0.0, 0.03, vUv.x) * smoothstep(1.0, 0.97, vUv.x);
          vec3 c = vec3(0.07, 0.2, 1.0) * exp(-d * 2.6) * 0.8 + vec3(0.7, 0.9, 1.6) * smoothstep(0.09, 0.0, d);
          gl_FragColor = vec4(c * n * uAmt * ends, 1.0);
        }`,
    }));
    seam.position.y = 0.03;
    root.add(seam);
    root.visible = shaft.visible = seam.visible = false;
    this.group.add(root, shaft);
    return { root, far: leaf(far, -1), near: leaf(near, 1), shaft, seam, uniforms: own, hx: MODEL.x, hz: MODEL.z };
  }

  /** Every platform where its mat is, and as far through its trapdoor as its mat's defeat has got. */
  private follow(): void {
    if (!this.slots.length) return;
    const u = this.stage.lifeUniforms;
    const mats = u.uMats.value as THREE.Vector4[], lost = u.uMatLost.value as number[], count = u.uMatCount.value as number;
    const key = mats.slice(0, count).map((m, i) => `${m.x.toFixed(3)},${m.y.toFixed(3)},${m.z.toFixed(3)},${m.w.toFixed(3)},${lost[i].toFixed(4)}`).join(';');
    const busiest = Math.max(0, ...lost.slice(0, count));
    this.light.intensity = busiest > 0 ? 60 * smooth(0.12, 0.3, busiest) * (u.uBolt.value as number) * (1 - 0.45 * smooth(0.5, 1, busiest)) : 0;
    if (key === this.key) return;
    this.key = key;
    const holes: THREE.Vector4[] = [], flows: number[] = [];
    this.slots.forEach((s, i) => {
      s.root.visible = s.shaft.visible = false;
      const box = (u.uPlats.value as THREE.Vector4[])[i].set(1e4, 1e4, 1e4 + 1, 1e4 + 1);
      if (i >= count) return;
      const m = mats[i], hw = (m.z - m.x) / 2, hd = (m.w - m.y) / 2, cx = (m.x + m.z) / 2, cz = (m.y + m.w) / 2;
      const long = Math.max(hw, hd);
      if (long < 0.3) return;
      // a lost one shrinking away as the table draws in to a duel; any other is its full size, turned part way if it's
      // swinging round
      const shrink = lost[i] > 0 ? Math.min(1, long / MAT_HALF) : 1;
      const short = lost[i] > 0 ? Math.min(hw, hd) / shrink : 5.5;
      const turned = lost[i] > 0 ? Number(hd > hw) : THREE.MathUtils.clamp((MAT_HALF - hw) / (MAT_HALF - short), 0, 1);
      const square = turned < 0.02 || turned > 0.98;
      const across = square ? Math.min(hw, hd) / shrink : short;
      s.hx = (MAT_HALF + PAST.x) * shrink;
      s.hz = (across + PAST.z) * shrink;
      const t = lost[i] * TRAP_SECONDS;
      const shake = t > 0 && t < T_LATCH ? 0.05 * smooth(0, 0.5, t) : 0;
      s.root.position.set(cx + Math.sin(t * 71) * shake, Math.sin(t * 93) * shake * 0.6, cz + Math.sin(t * 83 + 1) * shake);
      s.root.rotation.y = (cx < 0 ? 1 : -1) * turned * Math.PI / 2;
      s.root.visible = shrink > 0.98;
      const angle = this.angles(t);
      for (const [leaf, side, a] of [[s.far, -1, angle.far], [s.near, 1, angle.near]] as const) {
        leaf.position.set(0, -H, side * s.hz);
        leaf.rotation.x = -side * a;
        leaf.children[0].scale.set(s.hx / MODEL.x, 1, s.hz / MODEL.z);
      }
      const glow = smooth(0.1, 0.8, t) * (1 - smooth(T_LATCH + 0.1, T_LATCH + 0.7, t));
      s.seam.visible = glow > 0.001;
      s.seam.scale.x = s.hx;
      (s.seam.material as THREE.ShaderMaterial).uniforms.uAmt.value = glow;
      if (!square) return;
      const bx = turned > 0.5 ? s.hz : s.hx, bz = turned > 0.5 ? s.hx : s.hz;
      box.set(cx - bx, cz - bz, cx + bx, cz + bz);
      if (t <= 0) return;
      // the shaft
      s.shaft.visible = true;
      s.uniforms.uBox.value.copy(box);
      s.uniforms.uOpen.value = smooth(T_LATCH, T_LATCH + 0.6, t);
      s.uniforms.uPour.value = Math.max(0, t - T_POUR);
      const flow = smooth(T_POUR - 0.1, T_POUR + 1.5, t) * (1 - 0.22 * smooth(3.4, TRAP_SECONDS, t)) * shrink;
      s.uniforms.uFlow.value = flow;
      holes.push(box.clone());
      flows.push(flow);
      this.light.position.set(cx, -H - 10, cz);
    });
    flows.forEach((f, i) => ((u.uHoleFlow.value as number[])[i] = f));
    this.stage.setFloorHoles(holes);
    this.moved();
  }

  private angles(t: number): { far: number; near: number } {
    return { far: swing(t - T_LATCH), near: swing(t - T_LATCH - 0.09) };
  }

  /** Whether a point on the table is over this mat's platform. */
  over(index: number, p: THREE.Vector3): boolean {
    const b = (this.stage.lifeUniforms.uPlats.value as THREE.Vector4[])[index];
    return !!b && p.x > b.x && p.x < b.z && p.z > b.y && p.z < b.w;
  }

  /**
   * A mat's trapdoor opens, and what's on it goes down: each thing rides its leaf as that swings away, slides down the
   * slope, and once it's off (or the leaf has dropped from under it) falls, tumbling, until the dark has it. Resolves
   * when the water has settled into its fall.
   */
  drop(index: number, things: Falling[], magic: Magic): Promise<void> {
    const s = this.slots[index];
    const done = this.stage.setMatLost(index, TRAP_SECONDS, 'none');
    if (!s) { for (const x of things) x.gone(); return done; }
    this.follow();
    const centre = s.root.position.clone().setY(0), turn = s.root.quaternion.clone(), back = turn.clone().invert();
    const pan = Math.max(-1, Math.min(1, centre.x / 30));
    const across = new THREE.Vector3(1, 0, 0).applyQuaternion(turn);
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const bodies = things.map(({ obj, gone }) => {
      const p = obj.position.clone().sub(centre).applyQuaternion(back);
      return {
        obj, gone, p, q0: obj.quaternion.clone(), side: p.z < 0 ? -1 : 1, rest: Math.max(0, p.y),
        // (vy up, vin toward the joint)
        vy: 0, vin: 0, slip: rnd(0.55, 0.95), loose: false, over: false,
        axis: new THREE.Vector3(rnd(-0.4, 0.4), rnd(-0.5, 0.5), rnd(-0.6, 0.6)).add(across.clone().multiplyScalar(p.z < 0 ? 1 : -1)).normalize(), spin: rnd(1.2, 3.4),
      };
    });
    this.falling++;
    let t = 0;
    const cues: [number, () => void][] = [
      [0.02, () => { sfx.rumble(pan); this.stage.addShake(0.2); }],
      [0.5, () => this.stage.addShake(0.28)],
      [T_LATCH, () => { sfx.trapdoor(pan); this.stage.addShake(0.5); }],
      [T_POUR, () => sfx.torrent(pan)],
      [T_LATCH + 1.0, () => { sfx.collapse(pan); this.stage.addShake(0.55); this.puff(s, centre, turn, magic, 26); }],
    ];
    const v = new THREE.Vector3(), tilt = new THREE.Quaternion();
    const world = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(turn).add(centre);
    const stop = this.stage.onTick((dt) => {
      t += dt;
      while (cues.length && t >= cues[0][0]) cues.shift()![1]();
      const now = this.angles(t);
      for (const b of bodies) {
        if (b.over) continue;
        const a = b.side < 0 ? now.far : now.near;
        const inward = s.hz - b.side * b.p.z;
        // the leaf's top under it: how far along the leaf that is from the hinge, and how high
        const r = (inward - H * Math.sin(a)) / Math.max(0.02, Math.cos(a));
        const top = -H + H * Math.cos(a) - r * Math.sin(a) + b.rest * Math.cos(a);
        const vy = b.vy - GRAVITY * dt, y = b.p.y + vy * dt;
        if (!b.loose && a < 1.25 && r < s.hz + 0.6 && y <= top) {
          // on the leaf still
          b.vy = (top - b.p.y) / Math.max(dt, 1e-3);
          b.p.y = top;
          b.vin += GRAVITY * Math.sin(a) * Math.cos(a) * b.slip * dt;
          b.p.z -= b.side * b.vin * dt;
          tilt.setFromAxisAngle(across, -b.side * a);
          b.obj.quaternion.copy(b.q0).premultiply(tilt);
        } else if (a > 0) {
          if (a > 0.12) b.loose = true;
          b.vy = vy;
          b.p.y = y;
          b.p.z -= b.side * b.vin * dt;
          b.vin *= Math.exp(-dt * 0.6);
          if (b.loose) b.obj.quaternion.premultiply(tilt.setFromAxisAngle(b.axis, b.spin * dt));
        }
        b.obj.position.copy(v.copy(b.p).applyQuaternion(turn).add(centre));
        if (b.p.y < -H - 15.5) {
          b.over = true;
          b.obj.visible = false;
          b.gone();
        }
      }
      // grit shaken out of the joints, then spray thrown up out of the shaft where the water lands
      if (t < T_LATCH + 0.5) for (let i = 0; i < 2; i++) {
        magic.norm.emit({ pos: world(rnd(-s.hx, s.hx), 0.05, rnd(-0.5, 0.5)), vel: new THREE.Vector3(rnd(-1, 1), rnd(0.3, 1.8), rnd(-1.4, 1.4)), frame: Frame.Smoke, color: '#5d6a78', size: rnd(0.8, 2.6), life: rnd(0.6, 1.3), alpha: 0.13, grow: 2.6, fadeIn: 0.2, spin: rnd(-0.5, 0.5) });
      }
      if (t > T_POUR + 0.3 && t < TRAP_SECONDS) {
        const n = 5 * (1 - smooth(4, TRAP_SECONDS, t));
        for (let i = 0; i < n; i++) {
          const end = Math.random() < 0.2, sx = Math.random() < 0.5 ? -1 : 1;
          const x = end ? sx * (s.hx - 0.4) : rnd(-s.hx, s.hx), z = end ? rnd(-s.hz, s.hz) : sx * (s.hz - 0.4);
          const push = new THREE.Vector3(end ? -sx * 2 : 0, rnd(0.4, 2.2), end ? 0 : -sx * 2).applyQuaternion(turn);
          magic.norm.emit({ pos: world(x, -H + 0.1, z), vel: push, frame: Frame.Dot, color: '#c4dcf0', size: rnd(0.06, 0.15), life: rnd(0.5, 0.9), alpha: 0.75, gravity: 14 });
        }
        if (Math.random() < 0.4) this.puff(s, centre, turn, magic, 1);
      }
      if (t > TRAP_SECONDS && bodies.every((b) => b.over)) {
        stop();
        this.falling--;
      }
    });
    return done;
  }

  /** Spray and dust rolling up out of the shaft. */
  private puff(s: Slot, centre: THREE.Vector3, turn: THREE.Quaternion, magic: Magic, n: number): void {
    for (let i = 0; i < n; i++) {
      const p = new THREE.Vector3((Math.random() * 2 - 1) * s.hx * 0.9, -H - 1 - Math.random() * 3, (Math.random() * 2 - 1) * s.hz * 0.7).applyQuaternion(turn).add(centre);
      magic.norm.emit({ pos: p, vel: new THREE.Vector3((Math.random() - 0.5) * 1.2, 1.2 + Math.random() * 1.8, (Math.random() - 0.5) * 1.2), frame: Frame.Smoke, color: '#6f8aa6', size: 1.8 + Math.random() * 1.6, life: 2 + Math.random(), alpha: 0.2, grow: 2.2, fadeIn: 0.25, spin: Math.random() - 0.5 });
    }
  }
}
