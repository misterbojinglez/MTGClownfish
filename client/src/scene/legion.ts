import * as THREE from 'three';
import gsap from 'gsap';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Stage } from './stage';
import type { Blood } from './blood';
import { noonSky } from './arenaSet';
import { settings } from '../settings';
import { sfx } from '../audio';

/**
 * The Boros fortress's defeat: legionnaires charge into the lost player's ring and spear everything on it, and it
 * bleeds out where it lies; then they withdraw and the ring burns (the floor shader's scorch, started by the table).
 *
 * The board is read as wounds: cards lying over one another are run through together. The best of them go to a squad of
 * up to eight, who come in from the ring's outer side, each down a lane of his own so none crosses another, and strike
 * one or two each; the last spear each man carries stays standing where he drove it. Spears thrown from behind them take
 * the rest, so nothing is missed on a full board.
 *
 * The legionnaire is built in Blender in the pieces that move (arenas/boros/soldier.py), each with its joint at its
 * origin; the squad is one instanced mesh a piece. Nothing is keyframed: a man's whole pose is worked out from the
 * clock, his feet planted by how far he has run and his limbs bent to reach (two-bone IK), so a stride never slides
 * and a spear always goes in exactly where it was aimed.
 */

/** something of theirs on the table */
export interface Victim {
  obj: THREE.Object3D;
  /** what jolts as it's struck (a card's wobble layer) */
  body?: THREE.Object3D;
  /** the higher, the sooner a legionnaire is sent to it rather than a thrown spear */
  worth: number;
  /** half its width and length, as it lies unturned */
  half: THREE.Vector2;
  /** how high its top is over its position */
  top: number;
  /** the blood gone out of it, 0..1 */
  drain?: (v: number) => void;
}

/** the piece's joints (soldier.py JOINTS): from the ground up, from the hips' centre, along the limbs */
const HIP = 1.86, HIP_X = 0.27, THIGH = 0.92, SHIN = 0.98;
const SHOULDER = new THREE.Vector3(0.66, 1.24, 0), UPPER = 0.62, FORE = 0.66;
const CAPE = new THREE.Vector3(0, 1.38, 0.42);
/** how far a spear's point is ahead of its grip, and how deep it goes in */
const REACH = 2.95, DEEP = 0.3;

const SQUAD = 8;
const SPEARS = 48;
/** how far outside the ring they appear, and how far from a wound they plant themselves */
const FROM = 9;
/** (at the table's left and right the fortress's racks and targets stand close by: they come from just inside those) */
const FROM_SIDE = 1.2;
const STANCE = 2.1;
/** the ground they tread: over the cards */
const TREAD = 0.1;
/** a stride (both feet), in table units */
const STRIDE = 4.2;
/** the beats of a blow, in seconds: arm raised, driven home; held; drawn out again */
const RAISE = 0.3, THRUST = 0.09, HOLD = 0.24, DRAW = 0.2;
/** from the last blow until the fire: time to bleed */
const BLEED = 1.5;

const PIECES = ['Torso', 'Cape', 'UpperArm', 'ForeArm', 'Thigh', 'Shin', 'Shield', 'Spear'] as const;
type Piece = (typeof PIECES)[number];
/** how many of each a man has */
const EACH: Record<Piece, number> = { Torso: 1, Cape: 1, UpperArm: 2, ForeArm: 2, Thigh: 2, Shin: 2, Shield: 1, Spear: 1 };

interface Wound {
  /** the one on top, which the spear goes in through, and all that lie under it */
  anchor: Victim;
  all: Victim[];
  worth: number;
  at: THREE.Vector3;
  /** when it's struck */
  hit: number;
  struck: boolean;
  /** the spear left in it: its slot, grip and line */
  slot: number;
  grip: THREE.Vector3;
  dir: THREE.Vector3;
  /** thrown from here (null: driven in by hand) */
  thrown: THREE.Vector3 | null;
}

interface Blow {
  wound: Wound;
  /** where he stands for it, when he gets there and when he strikes home */
  x: number;
  z: number;
  arrive: number;
}

interface Man {
  blows: Blow[];
  from: THREE.Vector2;
  /** when he sets off, turns to go, and is gone */
  start: number;
  leave: number;
  out: THREE.Vector2;
  end: number;
  seed: number;
}

const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);
const lerp = THREE.MathUtils.lerp;
const r = (a: number, b: number) => a + Math.random() * (b - a);
const UP = new THREE.Vector3(0, 1, 0);

/** Pieces burn into being and away: each instance by its own amount, with a glowing edge. */
function burnable(m: THREE.Material, edge: THREE.IUniform<THREE.Color>): void {
  m.onBeforeCompile = (s) => {
    s.uniforms.uEdge = edge;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float gone; varying float vGone; varying vec3 vOwn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGone = gone; vOwn = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      uniform vec3 uEdge; varying float vGone; varying vec3 vOwn;
      float bHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float bNoise(vec3 p) {
        vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(bHash(i), bHash(i + vec3(1,0,0)), f.x), mix(bHash(i + vec3(0,1,0)), bHash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(bHash(i + vec3(0,0,1)), bHash(i + vec3(1,0,1)), f.x), mix(bHash(i + vec3(0,1,1)), bHash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }`)
      .replace('#include <logdepthbuf_fragment>', /* glsl */ `#include <logdepthbuf_fragment>
        float left = 1.0;
        if (vGone > 0.0) {
          left = bNoise(vOwn * 5.0 + 40.0) * 0.65 + bNoise(vOwn * 14.0 + 80.0) * 0.35 - vGone * 1.1 + 0.05;
          if (left < 0.0 || vGone >= 1.0) discard;
        }`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        if (vGone > 0.0) totalEmissiveRadiance += uEdge * smoothstep(0.1, 0.0, left) * 3.5;`);
  };
  m.customProgramCacheKey = () => 'legion';
}

/** The legionnaire's pieces, loaded once for every squad (the first time the fortress is chosen). */
export class LegionModel {
  readonly pieces = new Map<Piece, { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial; depth: THREE.Material }>();
  private readonly edge = { value: new THREE.Color('#ffb54a') };
  private loading = false;

  constructor(private readonly stage: Stage, loaded: () => void) {
    stage.onTick(() => { if (!this.loading && stage.environment() === 'boros') this.load(loaded); });
  }

  private load(loaded: () => void): void {
    this.loading = true;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    loader.loadAsync('/arena/boros/soldier.glb').then((gltf) => {
      gltf.scene.updateMatrixWorld(true);
      const sky = noonSky(this.stage.renderer);
      for (const name of PIECES) {
        let mesh: THREE.Mesh | null = null;
        gltf.scene.getObjectByName(name)?.traverse((o) => { if ((o as THREE.Mesh).isMesh) mesh ??= o as THREE.Mesh; });
        if (!mesh) throw new Error(`${name} missing`);
        const src = mesh as THREE.Mesh;
        const mat = src.material as THREE.MeshStandardMaterial;
        mat.envMap = sky;
        mat.envMapIntensity = 0.5;
        // (the cape's gold thread, not plate: it doesn't flare in the sun)
        if (name === 'Cape') mat.metalness = 0.45;
        burnable(mat, this.edge);
        const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
        burnable(depth, this.edge);
        this.pieces.set(name, { geo: this.plain(src), mat, depth });
        for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) if (t) this.stage.renderer.initTexture(t);
      }
      loaded();
    }).catch((err) => {
      this.pieces.clear();
      console.warn('[boros] legionnaires failed to load', err);
    });
  }

  /** A piece's geometry with its node's transform worked in, in plain floats (the file's are packed). */
  private plain(src: THREE.Mesh): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(src.geometry.attributes)) {
      const out = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
      geo.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
    }
    if (src.geometry.index) geo.setIndex(src.geometry.index.clone());
    geo.applyMatrix4(src.matrixWorld);
    return geo;
  }

  get ready(): boolean {
    return this.pieces.size === PIECES.length;
  }
}

/** One squad, and the defeat it's sent to. */
export class Legion {
  private readonly group = new THREE.Group();
  private readonly meshes = new Map<Piece, THREE.InstancedMesh>();
  private readonly used = new Map<Piece, number>();
  private readonly clock = { value: 0 };
  private readonly burnt = { value: 0 };
  private readonly pools: { mesh: THREE.Mesh; at: THREE.InstancedBufferAttribute; when: THREE.InstancedBufferAttribute; card: THREE.InstancedBufferAttribute; n: number };
  private men: Man[] = [];
  private wounds: Wound[] = [];
  private tween: gsap.core.Tween | null = null;
  private burning: gsap.core.Tween | null = null;
  /** settles the defeat being played: true as the fire is due, false if it was cut short */
  private settle: ((burn: boolean) => void) | null = null;

  constructor(private readonly stage: Stage, private readonly blood: Blood, model: LegionModel) {
    this.pools = this.makePools();
    this.group.visible = false;
    for (const [name, { geo, mat, depth }] of model.pieces) {
      const count = name === 'Spear' ? SQUAD + SPEARS : SQUAD * EACH[name];
      const own = new THREE.BufferGeometry();
      own.index = geo.index;
      for (const [k, a] of Object.entries(geo.attributes)) own.setAttribute(k, a);
      own.setAttribute('gone', new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage));
      const inst = new THREE.InstancedMesh(own, mat, count);
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      inst.customDepthMaterial = depth;
      inst.castShadow = inst.receiveShadow = true;
      inst.frustumCulled = false;
      this.meshes.set(name, inst);
      this.group.add(inst);
    }
    stage.scene.add(this.group);
    // (another arena chosen in the middle of it: they're gone)
    stage.onTick(() => { if (!this.idle && stage.environment() !== 'boros') this.clear(); });
    // (the shaders now, not as they charge)
    void stage.renderer.compileAsync(this.group, stage.camera, stage.scene);
  }

  /** Not out on a defeat. */
  get idle(): boolean {
    return !this.group.visible;
  }

  /**
   * Send them in. `mat` is the ring (a world box), `out` which way is out of the table from it (a step along x or z).
   * Resolves when it's time for the fire (true), or if it's cut short by a new game (false).
   */
  play(victims: Victim[], mat: THREE.Vector4, out: THREE.Vector2): Promise<boolean> {
    this.clear();
    this.wounds = this.read(victims);
    this.men = this.muster(this.wounds, mat, out);
    const last = Math.max(1.5, ...this.wounds.map((w) => w.hit));
    const burnAt = last + BLEED;
    const end = Math.max(burnAt, ...this.men.map((m) => m.end)) + 0.1;
    const cx = (mat.x + mat.z) / 2, cz = (mat.y + mat.w) / 2;
    sfx.charge(this.pan(cx, cz), Math.min(...this.men.map((m) => m.blows[0].arrive)));
    this.clock.value = 0;
    this.burnt.value = 0;
    this.group.visible = true;
    this.pools.mesh.visible = false;
    return new Promise((resolve) => {
      this.settle = resolve;
      const st = { t: 0 };
      this.tween = gsap.to(st, {
        t: end, duration: end, ease: 'none',
        onUpdate: () => {
          this.frame(st.t);
          if (st.t >= burnAt) this.finish(true);
        },
        onComplete: () => {
          this.finish(true);
          this.men = [];
          this.frame(end);
        },
      });
    });
  }

  private finish(burn: boolean): void {
    this.settle?.(burn);
    this.settle = null;
  }

  /** The fire takes the spears and the blood, over these seconds. */
  burn(seconds: number): void {
    this.burning = gsap.to(this.burnt, {
      value: 1, duration: seconds, ease: 'sine.inOut',
      onUpdate: () => { if (!this.men.length) this.frame(this.clock.value + 1 / 60); },
      onComplete: () => this.clear(),
    });
  }

  /** A new game, or the end of it: nothing of them left. */
  clear(): void {
    this.tween?.kill();
    this.burning?.kill();
    this.tween = this.burning = null;
    this.finish(false);
    this.men = [];
    this.wounds = [];
    this.pools.n = 0;
    this.pools.mesh.visible = false;
    this.group.visible = false;
  }

  /** The board as wounds: what lies over one another goes under one spear. */
  private read(victims: Victim[]): Wound[] {
    const sorted = [...victims].sort((a, b) => b.obj.position.y + b.top - a.obj.position.y - a.top);
    let wounds: Wound[] = [];
    // (a very full board: wider and wider gathered, until there are spears enough)
    for (let reach = 1; ; reach *= 1.25) {
      wounds = [];
      for (const v of sorted) {
        const p = v.obj.position;
        const w = wounds.find((o) => Math.abs(o.anchor.obj.position.x - p.x) < 1.25 * reach && Math.abs(o.anchor.obj.position.z - p.z) < 1.6 * reach);
        if (w) {
          w.all.push(v);
          w.worth = Math.max(w.worth, v.worth);
        } else {
          wounds.push({ anchor: v, all: [v], worth: v.worth, at: new THREE.Vector3(p.x + r(-0.25, 0.25), 0, p.z + r(-0.35, 0.35)), hit: 0, struck: false, slot: 0, grip: new THREE.Vector3(), dir: new THREE.Vector3(0, -1, 0), thrown: null });
        }
      }
      if (wounds.length <= SPEARS) break;
    }
    wounds.forEach((w, i) => (w.slot = i));
    return wounds;
  }

  /** Who goes where, and when. */
  private muster(wounds: Wound[], mat: THREE.Vector4, out: THREE.Vector2): Man[] {
    // measured out from the table's middle (deep) and along the ring's outer edge (their right hands' way, across)
    const right = new THREE.Vector2(out.y, -out.x);
    const deep = (w: { x: number; z: number }) => w.x * out.x + w.z * out.y;
    const across = (w: { x: number; z: number }) => w.x * right.x + w.z * right.y;
    const spot = (a: number, d: number) => new THREE.Vector2(right.x * a + out.x * d, right.y * a + out.y * d);
    const edge = Math.max(deep({ x: mat.x, z: mat.y }), deep({ x: mat.z, z: mat.w }));
    const off = out.x ? FROM_SIDE : FROM;
    const best = [...wounds].sort((a, b) => b.worth - a.worth);
    const theirs = best.slice(0, SQUAD * 2).sort((a, b) => across(a.at) - across(b.at));
    const men: Man[] = [];
    const squad = Math.min(SQUAD, theirs.length);
    for (let i = 0; i < squad; i++) {
      // a lane each: his share of them along the ring, the outermost first
      const lane = theirs.slice(Math.floor((i * theirs.length) / squad), Math.floor(((i + 1) * theirs.length) / squad)).sort((a, b) => deep(b.at) - deep(a.at));
      const seed = Math.random();
      const from = spot(across(lane[0].at) + r(-0.6, 0.6), edge + off + r(0, off / 5));
      const start = seed * 0.3;
      const blows: Blow[] = [];
      let t = start, x = from.x, z = from.y;
      for (const wound of lane) {
        // (a little to the left of it, so his spear arm is over it)
        const to = spot(across(wound.at) - 0.35, deep(wound.at) + STANCE);
        const far = Math.hypot(to.x - x, to.y - z);
        // (at a run: harder, the farther he has to come)
        t += blows.length ? Math.max(0.32, far / 8) : THREE.MathUtils.clamp(far / 9.5, 0.6, 1.7);
        blows.push({ wound, x: to.x, z: to.y, arrive: t });
        wound.hit = t + RAISE + THRUST;
        t = wound.hit + HOLD + DRAW;
        x = to.x;
        z = to.y;
      }
      const leave = blows[blows.length - 1].wound.hit + 0.95;
      const away = spot(across({ x, z }) + r(-1, 1), edge + off + off / 5);
      men.push({ blows, from, start, leave, out: away, end: leave + Math.max(0.9, Math.hypot(away.x - x, away.y - z) / 8.5), seed });
    }
    // the rest: spears thrown from behind them, coming down among them as they strike
    const last = Math.max(1.6, ...men.map((m) => m.blows[m.blows.length - 1].wound.hit));
    best.slice(SQUAD * 2).forEach((w) => {
      w.hit = r(1.15, last);
      const from = spot(across(w.at) + r(-5, 5), edge + r(9, 13));
      w.thrown = new THREE.Vector3(from.x, 8, from.y);
    });
    return men;
  }

  // ---- each frame ----------------------------------------------------------------------------------------------

  private frame(t: number): void {
    this.clock.value = t;
    for (const p of PIECES) this.used.set(p, 0);
    for (const w of this.wounds) this.strike(w, t);
    for (const m of this.men) this.pose(m, t);
    for (const p of PIECES) {
      const mesh = this.meshes.get(p);
      if (!mesh) continue;
      mesh.count = this.used.get(p)!;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.geometry.attributes.gone.needsUpdate = true;
    }
    this.stage.wake(0.1);
  }

  private put(p: Piece, m: THREE.Matrix4, gone: number): void {
    const mesh = this.meshes.get(p);
    if (!mesh || gone >= 1) return;
    const i = this.used.get(p)!;
    this.used.set(p, i + 1);
    mesh.setMatrixAt(i, m);
    (mesh.geometry.attributes.gone.array as Float32Array)[i] = gone;
  }

  /** where a blow goes in: on top of what's struck, wherever it lies by then (a flyer comes down to the ground first) */
  private top(w: Wound): number {
    return w.anchor.obj.position.y + w.anchor.top;
  }

  /** A wound as it's struck, and the spear standing in it after. */
  private strike(w: Wound, t: number): void {
    if (w.thrown) {
      const flight = 0.62;
      const u = 1 - (w.hit - t) / flight;
      if (u <= 0) return;
      if (u < 1) {
        // an arc, the shaft turning along it
        const to = A.set(w.at.x, this.top(w), w.at.z);
        const rise = 5;
        const p = B.lerpVectors(w.thrown, to, u);
        p.y += rise * 4 * u * (1 - u);
        w.dir.subVectors(to, w.thrown);
        w.dir.y += rise * 4 * (1 - 2 * u);
        w.dir.normalize();
        w.grip.copy(p).addScaledVector(w.dir, -REACH);
        this.put('Spear', aim(w.grip, w.dir), 1 - smooth(0, 0.18, u));
        return;
      }
    }
    if (t < w.hit) return;
    if (!w.struck) {
      w.struck = true;
      w.at.y = this.top(w);
      if (w.thrown) w.dir.subVectors(w.at, w.thrown).add(A.set(0, -20, 0)).normalize();
      w.grip.copy(w.at).addScaledVector(w.dir, DEEP - REACH);
      this.wounded(w);
    }
    const drained = smooth(0.2, 1.9, t - w.hit);
    for (const v of w.all) v.drain?.(drained);
    if (!w.thrown && !this.left(w, t)) return;
    // it stands quivering, then still; burning, it goes from one end
    const q = Math.exp(-(t - w.hit) * 5) * Math.sin((t - w.hit) * 62) * 0.055;
    const d = B.copy(w.dir);
    d.x += q;
    d.normalize();
    const grip = A.copy(w.at).addScaledVector(d, DEEP - REACH);
    this.put('Spear', aim(grip, d), smooth(0.12 + 0.3 * frac(w.slot * 0.618), 0.6 + 0.3 * frac(w.slot * 0.618), this.burnt.value));
  }

  /** whether the man who struck this has let go of his spear in it (it was his last) */
  private left(w: Wound, t: number): boolean {
    for (const m of this.men) {
      const i = m.blows.findIndex((b) => b.wound === w);
      if (i >= 0) return i === m.blows.length - 1 && t >= w.hit;
    }
    return w.slot < 0 || this.stood.has(w);
  }
  /** wounds with a man's spear standing in them, for when the men have gone */
  private readonly stood = new WeakSet<Wound>();

  /** The blow lands: a jolt, a spurt, and the pool begins to spread. */
  private wounded(w: Wound): void {
    const pan = this.pan(w.at.x, w.at.z);
    if (!w.thrown && this.men.some((m) => m.blows[m.blows.length - 1].wound === w)) this.stood.add(w);
    sfx.spear(pan);
    for (const v of w.all) {
      if (!v.body) continue;
      const k = r(0.05, 0.09) * (Math.random() < 0.5 ? -1 : 1);
      gsap.timeline()
        .to(v.body.rotation, { x: k, y: -k, duration: 0.05 })
        .to(v.body.rotation, { x: 0, y: 0, duration: 0.45, ease: 'elastic.out(1.1,0.35)' });
      gsap.timeline().to(v.body.position, { z: 0.16, duration: 0.05 }).to(v.body.position, { z: 0, duration: 0.25, ease: 'bounce.out' });
    }
    this.stage.addShake(w.thrown ? 0.05 : 0.11);
    const n = Math.min(9, Math.max(4, Math.round(110 / this.wounds.length)));
    this.blood.fling(w.at, Array.from({ length: n }, (_, i) => {
      const a = r(0, Math.PI * 2), far = i < 2 ? r(1.7, 2.6) : r(1.5, 4.2);
      return { x: w.at.x + Math.cos(a) * far, z: w.at.z + Math.sin(a) * far, size: i < 2 ? r(0.6, 1.0) : r(0.12, 0.42) };
    }), () => sfx.splatter(3, pan));
    if (settings.particles !== 'off') this.pool(w);
  }

  private pan(x: number, z: number): number {
    const v = new THREE.Vector3(x, 0, z).project(this.stage.camera);
    return THREE.MathUtils.clamp(v.x, -1, 1) * 0.6;
  }

  /** One man, wholly from the clock. */
  private pose(m: Man, t: number): void {
    if (t < m.start || t > m.end) return;
    // where he is, how fast he's going, and which blow he's at
    let x = m.from.x, z = m.from.y, speed = 0, gone = 0, run = 0, toX = 0, toZ = 0;
    let blow: Blow | null = null;
    let px = x, pz = z, pt = m.start;
    const go = (tx: number, tz: number, a: number, b: number): void => {
      // off the mark quickly, and hard up to where he stops
      const u = THREE.MathUtils.clamp((t - a) / (b - a), 0, 1);
      const e = u < 0.75 ? u * 1.14 : 0.855 + (1 - (1 - (u - 0.75) * 4) ** 2) * 0.145;
      x = lerp(px, tx, e);
      z = lerp(pz, tz, e);
      const far = Math.hypot(tx - px, tz - pz);
      run += far * e;
      speed = u < 1 ? (far / (b - a)) * Math.min(1, u * 8, (1 - u) * 5) : 0;
      toX = tx - px;
      toZ = tz - pz;
    };
    if (t >= m.leave) {
      const b = m.blows[m.blows.length - 1];
      px = b.x; pz = b.z;
      go(m.out.x, m.out.y, m.leave + 0.12, m.end);
      gone = smooth(m.end - 0.5, m.end, t);
    } else {
      for (const b of m.blows) {
        blow = b;
        if (t < b.arrive) {
          go(b.x, b.z, pt, b.arrive);
          break;
        }
        x = px = b.x; z = pz = b.z;
        run += 1;
        pt = b.wound.hit + HOLD + DRAW;
        if (t < pt || b === m.blows[m.blows.length - 1]) break;
      }
      gone = 1 - smooth(m.start, m.start + 0.45, t);
    }
    const w = blow?.wound;
    const last = blow === m.blows[m.blows.length - 1];
    const hit = w?.hit ?? 0;
    /** arm raised, driven home, let go of */
    const raise = w ? smooth(hit - THRUST - RAISE - 0.12, hit - THRUST - 0.03, t) : 0;
    const drive = w ? THREE.MathUtils.clamp((t - hit + THRUST) / THRUST, 0, 1) ** 2 : 0;
    const drawn = w && !last ? smooth(hit + HOLD, hit + HOLD + DRAW, t) : 0;
    const free = last || !w ? smooth(hit + 0.32, hit + 0.55, t) * (w ? 1 : 0) + (w ? 0 : 1) : 0;
    const strikes = drive * (1 - drawn) * (1 - free);

    // facing: the way he's going, or what he's striking; turning about as he goes
    const last_ = m.blows[m.blows.length - 1];
    const face = (dx: number, dz: number) => Math.atan2(-dx, -dz);
    let yaw: number;
    if (!w) {
      const a = face(last_.wound.at.x - last_.x, last_.wound.at.z - last_.z), b = face(toX, toZ);
      const turn = Math.atan2(Math.sin(b - a), Math.cos(b - a));
      yaw = a + turn * smooth(m.leave, m.leave + 0.4, t);
    } else {
      const a = face(w.at.x - blow!.x, w.at.z - blow!.z);
      const b = toX || toZ ? face(toX, toZ) : a;
      const turn = Math.atan2(Math.sin(b - a), Math.cos(b - a));
      yaw = a + turn * smooth(1.5, 5, speed);
    }
    const running = smooth(0.5, 5, speed);
    const beat = (run / STRIDE + m.seed) * Math.PI * 2;
    // the frame he stands in: on the ground, facing his way
    const base = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, TREAD, z);
    const at = (a: number, b: number, c: number) => new THREE.Vector3(a, b, c).applyMatrix4(base);
    const ahead = new THREE.Vector3(0, 0, -1).transformDirection(base);
    const right = new THREE.Vector3(1, 0, 0).transformDirection(base);

    // the hips: sunk into the stride, dropping into the thrust
    const hipY = HIP - 0.06 - 0.2 * running + 0.09 * running * Math.cos(beat * 2) - 0.3 * strikes + 0.03 * raise * (1 - drive);
    const hips = at(0, hipY, -0.42 * strikes + 0.18 * raise * (1 - drive));
    const lean = 0.1 + 0.26 * running + 0.5 * strikes - 0.24 * raise * (1 - drive) - 0.1 * free;
    const twist = 0.16 * running * Math.sin(beat) - 0.42 * raise * (1 - drive) + 0.38 * strikes;
    const torso = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-lean, yaw + twist, 0, 'YXZ')).setPosition(hips);
    this.put('Torso', torso, gone);
    // the cape streams out behind him as he runs
    const flow = 0.12 + 0.75 * running + 0.35 * strikes + lean + 0.07 * Math.sin(t * 9 + m.seed * 40) * (0.4 + running);
    this.put('Cape', new THREE.Matrix4().multiplyMatrices(torso, new THREE.Matrix4().makeRotationX(-flow + 0.1).setPosition(CAPE)), gone);

    // legs: planted, or running
    for (const s of [-1, 1]) {
      const phase = frac(beat / (Math.PI * 2) + (s > 0 ? 0.5 : 0));
      const half = STRIDE / 4;
      // (on the ground for the first half of it, going back under him exactly as fast as he goes forward)
      const stance = phase < 0.5;
      const fz = stance ? lerp(-half, half, phase * 2) : lerp(half, -half, smooth(0, 1, phase * 2 - 1));
      const fy = stance ? 0 : Math.sin((phase * 2 - 1) * Math.PI) * 0.62;
      const brace = s < 0 ? -0.55 - 0.35 * strikes : 0.45;
      const foot = at(s * lerp(0.36, 0.2, running), 0.0 + fy * running, lerp(brace, fz, running));
      const hip = at(s * HIP_X, hipY, 0).add(A.subVectors(hips, at(0, hipY, 0)));
      this.limb('Thigh', 'Shin', hip, foot, THIGH, SHIN, ahead, ahead, gone);
    }

    // the spear: levelled as he runs, raised over the shoulder, driven down through it
    const shoulder = SHOULDER.clone().applyMatrix4(torso);
    const carry = at(0.72, 2.0 + 0.06 * running * Math.sin(beat * 2), -0.5);
    const level = B.copy(ahead).multiplyScalar(1).addScaledVector(UP, 0.16).addScaledVector(right, -0.06).normalize().clone();
    let grip = carry, dir = level;
    if (w) {
      const target = new THREE.Vector3(w.at.x, w.struck ? w.at.y : this.top(w), w.at.z);
      const high = at(0.6, 3.75, -0.05);
      const line = target.clone().sub(high).normalize();
      if (!w.struck) w.dir.copy(line);
      const home = target.clone().addScaledVector(line, DEEP - REACH);
      const up = raise * (1 - drawn);
      grip = carry.clone().lerp(high, up).lerp(home, drive * (1 - drawn));
      dir = level.clone().lerp(line, up).normalize();
      if (!last || t < hit) this.put('Spear', aim(grip, dir), gone);
    }
    // his hand on it; or, his spear left where it stands, his fist brought to his breast, and then away
    const salute = at(0.12, 2.86, -0.52);
    const swing = at(0.62, 2.05, -0.1 - 0.5 * Math.sin(beat) * running);
    const hand = free > 0 ? (w ? grip.clone().lerp(salute, free) : salute.clone().lerp(swing, smooth(m.leave, m.leave + 0.3, t))) : grip;
    const down = A.copy(UP).multiplyScalar(-1).addScaledVector(right, 0.7).addScaledVector(ahead, -0.5).normalize().clone();
    this.limb('UpperArm', 'ForeArm', shoulder, hand, UPPER, FORE, down, ahead, gone);

    // the shield: before him as he comes, swept wide as he strikes
    const wide = Math.max(raise * 0.7, strikes) * (1 - drawn);
    const left = SHOULDER.clone().setX(-SHOULDER.x).applyMatrix4(torso);
    const fist = at(lerp(-0.62, -1.0, wide), lerp(2.3, 2.25, wide), lerp(-0.72, -0.4, wide) + 0.1 * running * Math.sin(beat));
    const got = this.limb('UpperArm', 'ForeArm', left, fist, UPPER, FORE, A.copy(UP).multiplyScalar(-1).addScaledVector(right, -0.6).normalize().clone(), ahead, gone);
    this.put('Shield', new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.16 - 0.1 * running, yaw + 0.3 + 0.55 * wide, 0, 'YXZ')).setPosition(got), gone);
  }

  /** Two pieces bent to reach from `root` to `to`, the joint pushed out toward `pole`. Returns where the end got to. */
  private limb(upper: Piece, lower: Piece, root: THREE.Vector3, to: THREE.Vector3, a: number, b: number, pole: THREE.Vector3, front: THREE.Vector3, gone: number): THREE.Vector3 {
    const line = to.clone().sub(root);
    const far = THREE.MathUtils.clamp(line.length(), Math.abs(a - b) + 0.05, (a + b) * 0.999);
    line.normalize();
    const end = root.clone().addScaledVector(line, far);
    const along = (a * a - b * b + far * far) / (2 * far);
    const off = Math.sqrt(Math.max(0, a * a - along * along));
    const side = pole.clone().addScaledVector(line, -pole.dot(line)).normalize();
    const joint = root.clone().addScaledVector(line, along).addScaledVector(side, off);
    this.put(upper, hang(root, joint, front), gone);
    this.put(lower, hang(joint, end, front), gone);
    return end;
  }

  // ---- the blood ---------------------------------------------------------------------------------------------------

  /** It spreads over what was struck, and out over the stone round it: one pool, drawn in two layers (each card's, kept
   *  to the card, and the floor's), so it runs off the edge. */
  private pool(w: Wound): void {
    const { at, when, card, mesh } = this.pools;
    const size = Math.min(3.1, 1.75 + 0.22 * w.all.length + 0.25 * w.worth) * r(0.85, 1.12) * THREE.MathUtils.clamp(1.12 - this.wounds.length * 0.018, 0.66, 1);
    // (a crowded board: smaller, so each can still be told from the next)
    const seed = r(0, 90);
    const e = new THREE.Euler().setFromQuaternion(w.anchor.obj.getWorldQuaternion(new THREE.Quaternion()), 'YXZ');
    // (lying flat, a card's turn about the upright is the way its top edge points)
    const top = new THREE.Vector3(0, 1, 0).applyQuaternion(w.anchor.obj.getWorldQuaternion(new THREE.Quaternion()));
    const turn = w.anchor.body ? Math.atan2(top.x, top.z) : e.y;
    const c = w.anchor.obj.position, h = w.anchor.half;
    for (const onCard of [false, true]) {
      if (this.pools.n >= at.count) return;
      const i = this.pools.n++;
      at.setXYZW(i, w.at.x, onCard ? w.at.y + 0.035 : 0.03, w.at.z, size);
      when.setXYZW(i, w.hit, seed, turn, onCard ? 1 : 0);
      card.setXYZW(i, c.x, c.z, h.x, h.y);
    }
    (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = this.pools.n;
    for (const a of [at, when, card]) a.needsUpdate = true;
    mesh.visible = true;
  }

  private makePools(): Legion['pools'] {
    const n = SPEARS * 2;
    const quad = new THREE.PlaneGeometry(2, 2);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    const own = () => new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const at = own(), when = own(), card = own();
    geo.setAttribute('aAt', at);
    geo.setAttribute('aWhen', when);
    geo.setAttribute('aCard', card);
    geo.instanceCount = 0;
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
      uniforms: { uTime: this.clock, uBurnt: this.burnt },
      vertexShader: /* glsl */ `
        attribute vec4 aAt;   // where, and how far it spreads
        attribute vec4 aWhen; // struck, seed, the card's turn, whether this is the card's layer
        attribute vec4 aCard; // the card's middle and half size
        varying vec2 vP; varying vec2 vC; varying vec4 vWhen; varying vec4 vCard; varying float vSize;
        void main() {
          vP = vec2(position.x, -position.y) * aAt.w;
          vec3 p = vec3(aAt.x + vP.x, aAt.y, aAt.z + vP.y);
          vC = p.xz - aCard.xy; vWhen = aWhen; vCard = aCard; vSize = aAt.w;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uBurnt;
        varying vec2 vP; varying vec2 vC; varying vec4 vWhen; varying vec4 vCard; varying float vSize;
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        // how thick it lies at p: spreading from the wound, slower and slower, in lobes
        float thick(vec2 p, float t) {
          float d = length(p);
          vec2 ring = p / max(d, 1e-3);
          float lobes = 0.5 + 0.34 * noise(ring * 1.6 + vWhen.y) + 0.16 * noise(ring * 4.5 + vWhen.y * 1.7);
          float reach = vSize * lobes * (1.0 - exp(-t * 1.25)) + 0.12;
          return reach - d + (noise(p * 3.2 + vWhen.y) - 0.5) * 0.12;
        }
        void main() {
          float t = uTime - vWhen.x;
          if (t < 0.0) discard;
          if (vWhen.w > 0.5) {
            float c = cos(vWhen.z), s = sin(vWhen.z);
            vec2 q = abs(vec2(c * vC.x - s * vC.y, s * vC.x + c * vC.y)) - vCard.zw + 0.12;
            if (length(max(q, 0.0)) > 0.12) discard;
          }
          float h = thick(vP, t);
          float a = smoothstep(0.0, 0.05, h);
          if (a <= 0.003) discard;
          float lift = smoothstep(0.0, 0.28, h);
          vec2 e = vec2(0.05, 0.0);
          vec2 g = vec2(smoothstep(0.0, 0.28, thick(vP + e.xy, t)) - lift, smoothstep(0.0, 0.28, thick(vP + e.yx, t)) - lift);
          // (wet, and stirring a little as it wells up)
          g += (vec2(noise(vP * 2.4 + uTime * 0.25), noise(vP * 2.4 + 9.0 - uTime * 0.2)) - 0.5) * 0.05;
          float glint = pow(clamp(dot(normalize(vec3(-g * 5.0, 1.0)), normalize(vec3(0.42, -0.4, 0.8))), 0.0, 1.0), 22.0);
          vec3 col = mix(vec3(0.24, 0.005, 0.008), vec3(0.1, 0.001, 0.004), lift);
          col += vec3(0.62, 0.3, 0.26) * glint * lift * 0.5 * (1.0 - uBurnt);
          // the fire: it blackens, then burns away behind a glowing edge
          float n = noise((vP + vWhen.y) * 1.3) * 0.65 + noise((vP - vWhen.y) * 4.1) * 0.35;
          float left = n + 0.12 - uBurnt * 1.25;
          if (left < 0.0) discard;
          col = mix(col, vec3(0.02, 0.008, 0.005), smoothstep(0.45, 0.1, left) * step(0.001, uBurnt));
          col += vec3(1.0, 0.33, 0.06) * smoothstep(0.06, 0.0, left) * step(0.001, uBurnt) * 1.6;
          gl_FragColor = vec4(col, a * 0.94);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.visible = false;
    this.group.add(mesh);
    return { mesh, at, when, card, n: 0 };
  }
}

const A = new THREE.Vector3(), B = new THREE.Vector3();
const frac = (x: number) => x - Math.floor(x);

/** A spear held at `grip`, pointing along `dir` (built pointing -z). */
function aim(grip: THREE.Vector3, dir: THREE.Vector3): THREE.Matrix4 {
  const z = dir.clone().negate();
  const x = (Math.abs(z.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3().crossVectors(UP, z)).normalize();
  return new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(z, x), z).setPosition(grip);
}

/** A piece hanging from `from` (built down -y, its front to -z) turned to end at `to`, its front kept toward `front`. */
function hang(from: THREE.Vector3, to: THREE.Vector3, front: THREE.Vector3): THREE.Matrix4 {
  const y = from.clone().sub(to).normalize();
  const z = front.clone().negate();
  z.addScaledVector(y, -z.dot(y));
  if (z.lengthSq() < 1e-4) z.set(0, 1, 0).addScaledVector(y, -y.y);
  z.normalize();
  return new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z).setPosition(from);
}
