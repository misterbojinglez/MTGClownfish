import * as THREE from 'three';
import gsap from 'gsap';
import type { Stage } from './stage';
import { settings } from '../settings';
import { sfx } from '../audio';

/**
 * The meadow's defeat: giant brambles plunge out of the ground and drag the lost player's board under. For every
 * card (and the library) a thick, smooth, lime-green bramble bursts from the soil beside it, heaving up rubble and
 * throwing clods, rears into a curl high over the table, dives onto the card and coils along it, a thinner second
 * vine coiling the other way from the far side, so the two knot over it. The coils are a helix round the card's
 * long axis: where they pass below the ground the floor hides them, so they read as great loops binding the card
 * down, plunging into the earth and out again. Big cone thorns and knobbly nodules stud them. The coils cinch
 * tight, the card shudders, and brambles and card are pulled down into the ground together, the card going green as
 * it goes. They start in a wave across the board from where the first breaks out. The grass then grows back over
 * the clearing (Stage.setMatLost, started by the table).
 *
 * Each vine is one tube built along two paths, loose (the coils standing clear of the card) and tight (cinched down
 * onto it), sampled at the same points, so tightening is a blend in the vertex shader; growth is a front running
 * along it (beyond it no radius, a rounded taper at it). Thorns and nodules are instanced, each carrying where it
 * sits on both paths and which way it points on each, so they ride the coils as they cinch, and sprout as the
 * growing front passes them.
 */

export interface VineTarget {
  /** what is seized: a card's root, or a library pile */
  obj: THREE.Object3D;
  /** what shudders as the coils tighten (a card's wobble layer; the object itself if it has none) */
  wobble?: THREE.Object3D;
  /** the card consumed, 0..1 (its dissolve), as it goes under */
  consume?: (v: number) => void;
}

const RADIAL = 16;
const SAMPLES = 200;
/** how far the seized are pulled down (the floor hides them on the way) */
const SINK = 4.5;
/** a main bramble's girth (radius) at its root */
const GIRTH = 0.6;

type Uniforms = { uGrow: THREE.IUniform<number>; uTight: THREE.IUniform<number>; uTime: THREE.IUniform<number>; uSeed: THREE.IUniform<number> };
type Frames = { normals: THREE.Vector3[]; binormals: THREE.Vector3[]; tangents: THREE.Vector3[] };

/** where a point on the vine has writhed to: alive until the coils cinch (the tube and its studs share it) */
const WRITHE_GLSL = /* glsl */ `
  uniform float uGrow;
  uniform float uTight;
  uniform float uTime;
  uniform float uSeed;
  vec3 writhe(vec3 c, float along) {
    float w = (1.0 - uTight) * smoothstep(0.0, 0.25, along) * 0.12;
    return c + vec3(sin(uTime * 2.6 + along * 17.0 + uSeed), cos(uTime * 2.1 + along * 13.0 + uSeed) * 0.5, cos(uTime * 2.4 + along * 15.0 + uSeed)) * w;
  }
`;

const TUBE_HEAD = /* glsl */ `
  attribute vec3 centerTight;
  attribute vec3 normalTight;
  attribute float along;
  attribute float radius;
  ${WRITHE_GLSL}
`;

const TUBE_BEGIN = /* glsl */ `
  vec3 c = writhe(mix(position, centerTight, uTight), along);
  vec3 nr = normalize(mix(normal, normalTight, uTight));
  // the growing front: full girth behind it, a rounded taper at it, nothing beyond
  float f = clamp((uGrow - along) / 0.045, 0.0, 1.0);
  vec3 transformed = c + nr * radius * sqrt(f * (2.0 - f));
`;

/** a stud (thorn or nodule): placed on both paths, pointing out along each, sprouting as the front passes */
const STUD_HEAD = /* glsl */ `
  attribute vec3 aPos;
  attribute vec3 aPosT;
  attribute vec3 aDir;
  attribute vec3 aDirT;
  attribute vec2 aStud;   // along, size
  ${WRITHE_GLSL}
  mat3 studBasis(vec3 d) {
    vec3 h = abs(d.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 x = normalize(cross(h, d));
    vec3 z = cross(d, x);
    return mat3(x, d, z);
  }
`;

const STUD_NORMAL = /* glsl */ `
  vec3 sDir = normalize(mix(aDir, aDirT, uTight));
  mat3 sBasis = studBasis(sDir);
  vec3 objectNormal = sBasis * normal;
`;

const STUD_BEGIN = /* glsl */ `
  float sGrow = smoothstep(aStud.x, aStud.x + 0.05, uGrow);
  vec3 transformed = writhe(mix(aPos, aPosT, uTight), aStud.x) + sBasis * (position * aStud.y * sGrow);
`;

/**
 * A soft fill of the bramble's own colour, so the side away from the sun reads as lime in shade (as a sculpted
 * bramble does under studio light) rather than going black against the grass.
 */
const FILL_GLSL = /* glsl */ `
  #include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * 0.38;
`;

function tubeMaterial(u: Uniforms): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = TUBE_HEAD + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(mix(normal, normalTight, uTight));')
      .replace('#include <begin_vertex>', TUBE_BEGIN);
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', FILL_GLSL);
  };
  mat.customProgramCacheKey = () => 'bramble-tube';
  return mat;
}

function studMaterial(u: Uniforms): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = STUD_HEAD + sh.vertexShader
      .replace('#include <beginnormal_vertex>', STUD_NORMAL)
      .replace('#include <begin_vertex>', STUD_BEGIN);
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', FILL_GLSL);
  };
  mat.customProgramCacheKey = () => 'bramble-stud';
  return mat;
}

/** A thorn: a cone standing on its base at the origin, pointing up +y; pale toward its point. */
function thornGeometry(): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(0.42, 1.25, 10, 1);
  g.translate(0, 0.6, 0);
  const pos = g.attributes.position;
  const col: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const k = Math.min(1, Math.max(0, pos.getY(i) / 1.25));
    col.push(0.24 + 0.36 * k, 0.52 + 0.2 * k, 0.05 + 0.14 * k);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** A nodule: a little rounded knob. */
function noduleGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 2);
  g.scale(1, 0.75, 1);
  const col: number[] = [];
  for (let i = 0; i < g.attributes.position.count; i++) col.push(0.32, 0.62, 0.08);
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

interface VineShape {
  /** which side of the target it rises on, and which end it starts its coils from */
  side: number;
  end: number;
  girth: number;
  /** where round the axis its coils start (radians past the main vine's) */
  phase: number;
  /** the rearing curl's height */
  rear: number;
}

interface TargetFrame {
  centre: THREE.Vector3;
  axis: THREE.Vector3;
  across: THREE.Vector3;
  halfL: number;
  halfW: number;
  top: number;
}

export class VineDefeat {
  private readonly clodGeo = new THREE.DodecahedronGeometry(0.16, 0);
  private readonly clodMat = new THREE.MeshStandardMaterial({ color: '#4a3220', roughness: 1 });
  private readonly rockGeo = new THREE.DodecahedronGeometry(1, 0);
  private readonly rockMat = new THREE.MeshStandardMaterial({ color: '#7a5c44', roughness: 0.95, flatShading: true });
  private readonly thornGeo = thornGeometry();
  private readonly noduleGeo = noduleGeometry();
  private readonly clods: { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; life: number }[] = [];

  constructor(private readonly stage: Stage) {
    stage.onTick((dt) => this.tickClods(dt));
    stage.onBusy(() => this.clods.length > 0);
  }

  /** Seize and consume every target: one promise each, resolving when it has gone under. */
  play(targets: VineTarget[]): Promise<void>[] {
    if (!targets.length) return [];
    const boxes = targets.map((t) => new THREE.Box3().setFromObject(t.obj));
    const centres = boxes.map((b) => b.getCenter(new THREE.Vector3()));
    // the wave starts where the first bramble breaks out, somewhere on the board
    const origin = centres[Math.floor(Math.random() * centres.length)];
    const far = Math.max(1, ...centres.map((c) => c.distanceTo(origin)));
    sfx.rumble(this.pan(origin));
    this.stage.addShake(0.3);
    return targets.map((t, i) => this.seize(t, boxes[i], centres[i], 0.15 + (centres[i].distanceTo(origin) / far) * 1.3 + Math.random() * 0.2));
  }

  private pan(at: THREE.Vector3): number {
    return Math.max(-1, Math.min(1, at.x / 30));
  }

  /** One target: its brambles burst out, coil, cinch and drag it down. */
  private seize(target: VineTarget, box: THREE.Box3, centre: THREE.Vector3, delay: number): Promise<void> {
    const size = box.getSize(new THREE.Vector3());
    // the coils run along the target's long side
    const alongX = size.x >= size.z;
    const frame: TargetFrame = {
      centre,
      axis: alongX ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1),
      across: alongX ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0),
      halfL: (alongX ? size.x : size.z) / 2,
      halfW: (alongX ? size.z : size.x) / 2,
      top: Math.max(box.max.y, 0.05),
    };
    const side = Math.random() < 0.5 ? -1 : 1;
    const end = Math.random() < 0.5 ? -1 : 1;
    const group = new THREE.Group();
    // the great bramble, and a thinner one from the other side coiling the other way, a beat behind
    const main = this.buildVine(frame, { side, end, girth: GIRTH, phase: 0, rear: 3.6 + Math.random() * 1.2 });
    const second = this.buildVine(frame, { side: -side, end: -end, girth: GIRTH * 0.62, phase: 0.5, rear: 2.4 + Math.random() * 0.8 });
    group.add(main.group, second.group);
    this.stage.scene.add(group);

    const obj = target.obj;
    const wobble = target.wobble ?? obj;
    const startY = obj.position.y;
    const wob = { a: 0 };
    const baseRot = wobble.rotation.clone();
    const sink = { y: 0 };
    const consume = { v: 0 };
    gsap.killTweensOf(obj.position);

    return new Promise((resolve) => {
      const tl = gsap.timeline({
        delay,
        onComplete: () => {
          group.removeFromParent();
          group.traverse((o) => {
            const m = o as THREE.Mesh;
            if (m.isMesh && m.geometry !== this.rockGeo) m.geometry.dispose();
          });
          obj.visible = false;
          resolve();
        },
      });
      // bursting out of the soil (rubble heaving up), rearing, diving onto it and coiling along
      tl.call(() => this.burst(main.root, main.rocks), [], 0.05);
      tl.call(() => this.burst(second.root, second.rocks), [], 0.3);
      tl.to(main.uniforms.uGrow, { value: 1, duration: 1.35, ease: 'power2.out' }, 0);
      tl.to(second.uniforms.uGrow, { value: 1, duration: 1.2, ease: 'power2.out' }, 0.25);
      // the coils snap tight; it shudders in their grip
      tl.to([main.uniforms.uTight, second.uniforms.uTight], { value: 1, duration: 0.5, ease: 'power3.in' }, 1.35);
      tl.call(() => sfx.thunk(this.pan(centre)), [], 1.8);
      tl.to(wob, {
        a: 1, duration: 0.7, ease: 'none',
        onUpdate: () => {
          const k = Math.sin(wob.a * Math.PI) * 0.06;
          wobble.rotation.set(baseRot.x + Math.sin(wob.a * 60) * k, baseRot.y + Math.cos(wob.a * 47) * k, baseRot.z + Math.sin(wob.a * 53) * k);
        },
        onComplete: () => void wobble.rotation.copy(baseRot),
      }, 1.8);
      // dragged under, brambles and all, going green as it goes
      tl.to(sink, {
        y: SINK, duration: 1.6, ease: 'power2.in',
        onUpdate: () => {
          obj.position.y = startY - sink.y;
          group.position.y = -sink.y;
        },
      }, 2.2);
      if (target.consume) tl.to(consume, { v: 1, duration: 0.9, ease: 'power1.in', onUpdate: () => target.consume!(consume.v) }, 2.8);
      tl.to([main.uniforms.uTime, second.uniforms.uTime], { value: 4, duration: 3.8, ease: 'none' }, 0);
    });
  }

  /**
   * One vine: from under the soil beside the target, up out of the ground into a curl rearing high, over onto one
   * end of the target, then coiling along it to the far end. Loose and tight paths share their sample points.
   */
  private buildVine(fr: TargetFrame, shape: VineShape): { group: THREE.Group; uniforms: Uniforms; root: THREE.Vector3; rocks: THREE.Mesh[] } {
    const { side, end, girth } = shape;
    const { halfL, halfW, top } = fr;
    const up = new THREE.Vector3(0, 1, 0);
    const at = (u: number, w: number, h: number) => fr.centre.clone().setY(0).addScaledVector(fr.axis, u).addScaledVector(fr.across, w).addScaledVector(up, h);
    const rootW = side * (halfW + girth * 2.6 + 0.8 + Math.random() * 0.6);
    const rootU = end * halfL * (0.2 + Math.random() * 0.5);
    const root = at(rootU, rootW, 0);
    const toward = -side;
    // the strike: out of the ground, leaning back, rearing up and curling over toward the target
    const r = shape.rear;
    const lead = [
      at(rootU, rootW, -2.4),
      at(rootU, rootW, 0.2),
      at(rootU, rootW - toward * 0.7, r * 0.55),
      at(rootU * 0.9, rootW - toward * 0.2, r),
      at(rootU * 0.8, rootW + toward * 1.2, r * 0.9),
      at(end * halfL * 0.9, side * (halfW + girth * 2.2), r * 0.45),
    ];
    // the coils: a helix round the long axis, from this end to the other; the turns below ground are hidden
    const turns = Math.max(1.25, halfL * 0.45) + 0.25;
    const steps = Math.ceil(40 * turns);
    const axisY = top * 0.5;
    const loose: THREE.Vector3[] = [];
    const tight: THREE.Vector3[] = [];
    const theta0 = (side > 0 ? 0.4 : Math.PI - 0.4) + shape.phase;
    for (let k = 0; k <= steps; k++) {
      const f = k / steps;
      const u = end * halfL * (0.9 - 1.8 * f);
      const th = theta0 + side * -end * f * turns * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      loose.push(at(u, c * (halfW + girth * 1.6 + 0.4), axisY + s * (1.2 + girth * 1.6)));
      tight.push(at(u, c * (halfW + girth * 0.85), axisY + s * Math.max(girth * 0.9, top * 0.6)));
    }
    const looseCurve = new THREE.CatmullRomCurve3([...lead, ...loose], false, 'centripetal');
    const tightCurve = new THREE.CatmullRomCurve3([...lead.slice(0, -1), tight[0].clone().lerp(lead[lead.length - 1], 0.3), ...tight], false, 'centripetal');

    const fl = looseCurve.computeFrenetFrames(SAMPLES, false);
    const ft = tightCurve.computeFrenetFrames(SAMPLES, false);
    const pos: number[] = [];
    const posT: number[] = [];
    const nrm: number[] = [];
    const nrmT: number[] = [];
    const along: number[] = [];
    const radius: number[] = [];
    const color: number[] = [];
    const idx: number[] = [];
    const v = new THREE.Vector3();
    const centresL: THREE.Vector3[] = [];
    const centresT: THREE.Vector3[] = [];
    // thick nearly all the way, tapering only toward the tip, swelling a little here and there
    const girthAt = (u: number) => girth * (1 - 0.62 * THREE.MathUtils.smoothstep(u, 0.55, 1)) * (1 + 0.07 * Math.sin(u * 31 + shape.phase * 9));
    for (let i = 0; i <= SAMPLES; i++) {
      const u = i / SAMPLES;
      const pl = looseCurve.getPoint(u);
      const pt = tightCurve.getPoint(u);
      centresL.push(pl);
      centresT.push(pt);
      const g = girthAt(u);
      // soil-stained near the root, a fresh lime along the rest, a little paler toward the tip
      const soil = 1 - THREE.MathUtils.smoothstep(u, 0.02, 0.1);
      for (let j = 0; j < RADIAL; j++) {
        const a = (j / RADIAL) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        v.copy(fl.normals[i]).multiplyScalar(ca).addScaledVector(fl.binormals[i], sa);
        nrm.push(v.x, v.y, v.z);
        v.copy(ft.normals[i]).multiplyScalar(ca).addScaledVector(ft.binormals[i], sa);
        nrmT.push(v.x, v.y, v.z);
        pos.push(pl.x, pl.y, pl.z);
        posT.push(pt.x, pt.y, pt.z);
        along.push(u);
        radius.push(g);
        const k = (1 + 0.25 * u) * (0.92 + 0.08 * Math.sin(u * 47 + a * 3));
        color.push((0.24 * (1 - soil) + 0.16 * soil) * k, (0.55 * (1 - soil) + 0.15 * soil) * k, (0.05 * (1 - soil) + 0.06 * soil) * k);
      }
    }
    for (let i = 0; i < SAMPLES; i++) {
      for (let j = 0; j < RADIAL; j++) {
        const a = i * RADIAL + j;
        const b = i * RADIAL + ((j + 1) % RADIAL);
        idx.push(a, a + RADIAL, b, b, a + RADIAL, b + RADIAL);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('centerTight', new THREE.Float32BufferAttribute(posT, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('normalTight', new THREE.Float32BufferAttribute(nrmT, 3));
    geo.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
    geo.setAttribute('radius', new THREE.Float32BufferAttribute(radius, 1));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geo.setIndex(idx);

    const uniforms: Uniforms = { uGrow: { value: 0 }, uTight: { value: 0 }, uTime: { value: 0 }, uSeed: { value: Math.random() * 10 } };
    const tube = new THREE.Mesh(geo, tubeMaterial(uniforms));
    tube.castShadow = true;
    tube.frustumCulled = false;

    const group = new THREE.Group();
    group.add(tube);
    // thorns: big, raking back toward the root; nodules: small knobs between them
    const scale = girth / GIRTH;
    group.add(this.studs(this.thornGeo, uniforms, Math.round(42 + 34 * scale), fl, ft, centresL, centresT, girthAt, (g) => g * (1.0 + Math.random() * 0.7), -0.35));
    group.add(this.studs(this.noduleGeo, uniforms, Math.round(40 + 40 * scale), fl, ft, centresL, centresT, girthAt, (g) => g * (0.12 + Math.random() * 0.1), 0));
    // rubble heaved up round where it breaks out (raised by burst)
    const rocks: THREE.Mesh[] = [];
    const nRocks = 4 + Math.floor(Math.random() * 4);
    for (let k = 0; k < nRocks; k++) {
      const rock = new THREE.Mesh(this.rockGeo, this.rockMat);
      const a = (k / nRocks) * Math.PI * 2 + Math.random() * 0.6;
      const d = girth * (1.4 + Math.random() * 1.2);
      const s = 0.18 + Math.random() * 0.3 * scale;
      rock.scale.set(s * (1 + Math.random() * 0.5), s * (0.7 + Math.random() * 0.4), s);
      rock.position.set(root.x + Math.cos(a) * d, -s * 1.5, root.z + Math.sin(a) * d);
      rock.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      rock.castShadow = true;
      group.add(rock);
      rocks.push(rock);
    }
    return { group, uniforms, root, rocks };
  }

  /** Studs (thorns or nodules) scattered over a vine, each knowing its place and heading on both paths. */
  private studs(
    base: THREE.BufferGeometry, uniforms: Uniforms, n: number, fl: Frames, ft: Frames,
    cl: THREE.Vector3[], ct: THREE.Vector3[], girthAt: (u: number) => number, size: (girth: number) => number, rake: number,
  ): THREE.Mesh {
    const aPos: number[] = [];
    const aPosT: number[] = [];
    const aDir: number[] = [];
    const aDirT: number[] = [];
    const aStud: number[] = [];
    const d = new THREE.Vector3();
    for (let k = 0; k < n; k++) {
      const u = 0.05 + Math.random() * 0.93;
      const i = Math.round(u * SAMPLES);
      const a = Math.random() * Math.PI * 2;
      const g = girthAt(u);
      const sides: [Frames, THREE.Vector3[], number[], number[]][] = [[fl, cl, aPos, aDir], [ft, ct, aPosT, aDirT]];
      for (const [f, c, outP, outD] of sides) {
        d.copy(f.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(f.binormals[i], Math.sin(a));
        const p = c[i].clone().addScaledVector(d, g * 0.88);
        // raked along the vine (thorns lean back toward the root)
        d.addScaledVector(f.tangents[i], rake).normalize();
        outP.push(p.x, p.y, p.z);
        outD.push(d.x, d.y, d.z);
      }
      aStud.push(u, size(g));
    }
    // its own copy of the (small) base shape, so it can be disposed with the vine
    const g = new THREE.InstancedBufferGeometry();
    if (base.index) g.setIndex(base.index.clone());
    g.setAttribute('position', base.attributes.position.clone());
    g.setAttribute('normal', base.attributes.normal.clone());
    g.setAttribute('color', base.attributes.color.clone());
    g.setAttribute('aPos', new THREE.InstancedBufferAttribute(new Float32Array(aPos), 3));
    g.setAttribute('aPosT', new THREE.InstancedBufferAttribute(new Float32Array(aPosT), 3));
    g.setAttribute('aDir', new THREE.InstancedBufferAttribute(new Float32Array(aDir), 3));
    g.setAttribute('aDirT', new THREE.InstancedBufferAttribute(new Float32Array(aDirT), 3));
    g.setAttribute('aStud', new THREE.InstancedBufferAttribute(new Float32Array(aStud), 2));
    g.instanceCount = aStud.length / 2;
    const mesh = new THREE.Mesh(g, studMaterial(uniforms));
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    return mesh;
  }

  /** The soil bursting where a vine breaks out: rubble heaving up round it, clods thrown and falling back. */
  private burst(at: THREE.Vector3, rocks: THREE.Mesh[]): void {
    sfx.thunk(this.pan(at));
    for (const rock of rocks) {
      gsap.to(rock.position, { y: rock.scale.y * 0.35, duration: 0.35, ease: 'back.out(2.2)' });
      gsap.to(rock.rotation, { x: rock.rotation.x + (Math.random() - 0.5) * 0.8, z: rock.rotation.z + (Math.random() - 0.5) * 0.8, duration: 0.4 });
    }
    if (settings.particles === 'off') return;
    const n = settings.particles === 'reduced' ? 5 : 12;
    for (let i = 0; i < n; i++) {
      const mesh = new THREE.Mesh(this.clodGeo, this.clodMat);
      mesh.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.05, (Math.random() - 0.5) * 0.8));
      mesh.scale.setScalar(0.5 + Math.random() * 1.1);
      mesh.castShadow = true;
      this.stage.scene.add(mesh);
      const a = Math.random() * Math.PI * 2;
      const out = 1.2 + Math.random() * 2.6;
      this.clods.push({
        mesh,
        v: new THREE.Vector3(Math.cos(a) * out, 4 + Math.random() * 3.5, Math.sin(a) * out),
        spin: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
        life: 1.7,
      });
    }
  }

  private tickClods(dt: number): void {
    for (let i = this.clods.length - 1; i >= 0; i--) {
      const c = this.clods[i];
      c.life -= dt;
      c.v.y -= 14 * dt;
      c.mesh.position.addScaledVector(c.v, dt);
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      // they land and settle into the soil
      if (c.mesh.position.y < 0.05) {
        c.mesh.position.y = 0.05 - (1.7 - c.life) * 0.05;
        c.v.multiplyScalar(0.3);
        c.v.y = 0;
      }
      if (c.life <= 0) {
        c.mesh.removeFromParent();
        this.clods.splice(i, 1);
      }
    }
  }

  /** A new game: anything still flying is cleared away. */
  clear(): void {
    for (const c of this.clods) c.mesh.removeFromParent();
    this.clods.length = 0;
  }
}
