import * as THREE from 'three';
import gsap from 'gsap';
import type { Stage } from './stage';
import { settings } from '../settings';
import { sfx } from '../audio';

/**
 * The meadow's defeat: grasping vines plunge out of the ground and drag the lost player's board under. For every
 * card (and the library) a thorned vine bursts from the soil beside it, throwing up clods, rears up like something
 * striking, dives onto the card and coils along it: a helix around the card's long axis, so wherever it passes
 * below the ground the floor hides it and it reads as arches binding the card down, plunging into the earth and
 * out again. The coils snap tight, the card shudders, and vine and card are pulled down into the ground together,
 * the card darkening to green as it goes. The vines start in a wave across the mat from where the first one breaks
 * out. The grass then grows back over the clearing (Stage.setMatLost, started by the table).
 *
 * Each vine is one tube built along two paths: loose (the coils standing clear of the card) and tight (cinched
 * down onto it), sampled at the same points, so tightening is a blend in the vertex shader. Growth is a front
 * running along the tube (vertices beyond it have no radius, a tapered tip at it); thorns are vertices of the tube
 * itself pushed outward, so they ride the coils as they tighten. Leaves unfurl along the rearing stretch.
 */

export interface VineTarget {
  /** what is seized: a card's root, or a library pile */
  obj: THREE.Object3D;
  /** what shudders as the coils tighten (a card's wobble layer; the object itself if it has none) */
  wobble?: THREE.Object3D;
  /** the card consumed, 0..1 (its dissolve), as it goes under */
  consume?: (v: number) => void;
}

const RADIAL = 7;
const SAMPLES = 150;
/** how far the seized are pulled down (the floor hides them on the way) */
const SINK = 2.8;

const VINE_VERTEX_HEAD = /* glsl */ `
  attribute vec3 centerTight;
  attribute vec3 normalTight;
  attribute float along;
  attribute float radius;
  uniform float uGrow;
  uniform float uTight;
  uniform float uTime;
  uniform float uSeed;
`;

const VINE_BEGIN = /* glsl */ `
  vec3 c = mix(position, centerTight, uTight);
  vec3 nr = normalize(mix(normal, normalTight, uTight));
  // alive: the stretch behind the growing tip writhes a little until the coils cinch
  float writhe = (1.0 - uTight) * smoothstep(0.0, 0.25, along) * 0.07;
  c += vec3(sin(uTime * 3.1 + along * 23.0 + uSeed), cos(uTime * 2.3 + along * 17.0 + uSeed) * 0.6, cos(uTime * 2.7 + along * 19.0 + uSeed)) * writhe;
  // the growing front: full girth behind it, a tapering tip at it, nothing beyond
  float tip = smoothstep(uGrow, uGrow - 0.06, along);
  vec3 transformed = c + nr * radius * tip;
`;

const LEAF_VERTEX_HEAD = /* glsl */ `
  attribute float along;
  uniform float uGrow;
`;

/** A vine's colour along its length and round it: deep green with a twist of darker ridges, paler toward the tip. */
function vineColor(u: number, a: number, out: number[]): void {
  const ridge = 0.78 + 0.22 * Math.cos(a * 2 + u * 70);
  const k = 0.8 + 0.45 * u;
  // a woody olive at the root, a living green out along it
  const g = Math.min(1, u * 3);
  out.push((0.2 - 0.08 * g) * ridge * k, (0.2 + 0.18 * g) * ridge * k, (0.06 + 0.02 * g) * ridge * k);
}

export class VineDefeat {
  private readonly clodGeo = new THREE.DodecahedronGeometry(0.12, 0);
  private readonly clodMat = new THREE.MeshStandardMaterial({ color: '#4a3220', roughness: 1 });
  private readonly leafGeo: THREE.BufferGeometry;
  private readonly clods: { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; life: number }[] = [];

  constructor(private readonly stage: Stage) {
    // a leaf: a pointed oval lying in its local xz plane, its stem at the origin, pointing along +x
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.quadraticCurveTo(0.22, 0.16, 0.5, 0);
    shape.quadraticCurveTo(0.22, -0.16, 0, 0);
    this.leafGeo = new THREE.ShapeGeometry(shape, 6);
    this.leafGeo.rotateX(-Math.PI / 2);
    stage.onTick((dt) => this.tickClods(dt));
    stage.onBusy(() => this.clods.length > 0);
  }

  /** Seize and consume every target: one promise each, resolving when it has gone under. */
  play(targets: VineTarget[]): Promise<void>[] {
    if (!targets.length) return [];
    const boxes = targets.map((t) => new THREE.Box3().setFromObject(t.obj));
    const centres = boxes.map((b) => b.getCenter(new THREE.Vector3()));
    // the wave starts where the first vine breaks out, somewhere on the board
    const origin = centres[Math.floor(Math.random() * centres.length)];
    const far = Math.max(1, ...centres.map((c) => c.distanceTo(origin)));
    sfx.rumble(this.pan(origin));
    this.stage.addShake(0.25);
    return targets.map((t, i) => this.seize(t, boxes[i], centres[i], 0.15 + (centres[i].distanceTo(origin) / far) * 1.3 + Math.random() * 0.2));
  }

  private pan(at: THREE.Vector3): number {
    return Math.max(-1, Math.min(1, at.x / 30));
  }

  /** One target: its vine bursts out, coils, cinches and drags it down. */
  private seize(target: VineTarget, box: THREE.Box3, centre: THREE.Vector3, delay: number): Promise<void> {
    const size = box.getSize(new THREE.Vector3());
    // the coils run along the target's long side
    const alongX = size.x >= size.z;
    const axis = alongX ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const across = alongX ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    const halfL = (alongX ? size.x : size.z) / 2;
    const halfW = (alongX ? size.z : size.x) / 2;
    const top = Math.max(box.max.y, 0.05);
    const { group, uniforms } = this.buildVine(centre, axis, across, halfL, halfW, top);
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
          group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
          obj.visible = false;
          resolve();
        },
      });
      // bursting out of the soil, rearing, diving onto it and coiling along
      tl.call(() => this.burst(group.userData.root as THREE.Vector3), [], 0.06);
      tl.to(uniforms.uGrow, { value: 1, duration: 1.15, ease: 'power2.out' }, 0);
      // the coils snap tight; it shudders in their grip
      tl.to(uniforms.uTight, { value: 1, duration: 0.45, ease: 'power3.in' }, 1.05);
      tl.call(() => sfx.thunk(this.pan(centre)), [], 1.45);
      tl.to(wob, {
        a: 1, duration: 0.7, ease: 'none',
        onUpdate: () => {
          const k = Math.sin(wob.a * Math.PI) * 0.05;
          wobble.rotation.set(baseRot.x + Math.sin(wob.a * 60) * k, baseRot.y + Math.cos(wob.a * 47) * k, baseRot.z + Math.sin(wob.a * 53) * k);
        },
        onComplete: () => void wobble.rotation.copy(baseRot),
      }, 1.45);
      // dragged under, vine and all, going green as it goes
      tl.to(sink, {
        y: SINK, duration: 1.5, ease: 'power2.in',
        onUpdate: () => {
          obj.position.y = startY - sink.y;
          group.position.y = -sink.y;
        },
      }, 1.85);
      if (target.consume) tl.to(consume, { v: 1, duration: 0.9, ease: 'power1.in', onUpdate: () => target.consume!(consume.v) }, 2.45);
      tl.to(uniforms.uTime, { value: 4, duration: 3.4, ease: 'none' }, 0);
    });
  }

  /**
   * A vine for one target: from under the soil beside it, up out of the ground and rearing high, over onto one end
   * of it, then coiling along it to the far end. Loose and tight paths share their sample points.
   */
  private buildVine(centre: THREE.Vector3, axis: THREE.Vector3, across: THREE.Vector3, halfL: number, halfW: number, top: number): { group: THREE.Group; uniforms: Record<string, THREE.IUniform<number>> } {
    const side = Math.random() < 0.5 ? -1 : 1;
    const end = Math.random() < 0.5 ? -1 : 1;
    const up = new THREE.Vector3(0, 1, 0);
    const at = (u: number, w: number, h: number) => centre.clone().setY(0).addScaledVector(axis, u).addScaledVector(across, w).addScaledVector(up, h);
    const rootW = side * (halfW + 1.5 + Math.random() * 0.7);
    const rootU = end * halfL * (0.3 + Math.random() * 0.5);
    const root = at(rootU, rootW, 0);
    // the strike: out of the ground and up, curling over toward the target
    const lead = [
      at(rootU, rootW, -1.3),
      at(rootU, rootW, 0.1),
      at(rootU * 0.8, rootW * 0.85, 1.3),
      at(rootU * 0.6, rootW * 0.55, 3.2 + Math.random() * 0.8),
      at(end * halfL * 0.95, side * (halfW + 0.6), 1.6),
    ];
    // the coils: a helix round the long axis, from this end to the other; the half-turns below ground are hidden
    const turns = Math.max(2, Math.round(halfL * 0.75)) + 0.5;
    const steps = 24 * Math.ceil(turns);
    const axisY = top * 0.5;
    const loose: THREE.Vector3[] = [];
    const tight: THREE.Vector3[] = [];
    const theta0 = side > 0 ? 0.35 : Math.PI - 0.35;
    for (let k = 0; k <= steps; k++) {
      const f = k / steps;
      const u = end * halfL * (0.95 - 1.9 * f);
      const th = theta0 + side * -end * f * turns * Math.PI * 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      loose.push(at(u, c * (halfW + 0.45), axisY + s * 1.1));
      tight.push(at(u, c * (halfW + 0.12), axisY + s * Math.max(0.22, top * 0.6)));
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
    for (let i = 0; i <= SAMPLES; i++) {
      const u = i / SAMPLES;
      const pl = looseCurve.getPoint(u);
      const pt = tightCurve.getPoint(u);
      // thick at the root, thinning to a whip at the tip, knotted along the way
      const girth = (0.34 - 0.24 * u) * (1 + 0.12 * Math.sin(u * 55));
      // a thorn on some rings, at one vertex of the ring
      const thorny = i > 4 && i < SAMPLES - 3 && i % 5 === 0;
      const thornAt = (i * 3) % RADIAL;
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
        radius.push(thorny && j === thornAt ? girth * 2.4 : girth);
        vineColor(u, a, color);
        if (thorny && j === thornAt) color.splice(color.length - 3, 3, 0.42, 0.36, 0.16);
      }
    }
    for (let i = 0; i < SAMPLES; i++) {
      for (let j = 0; j < RADIAL; j++) {
        const a = i * RADIAL + j;
        const b = i * RADIAL + ((j + 1) % RADIAL);
        const c = a + RADIAL;
        const d = b + RADIAL;
        idx.push(a, c, b, b, c, d);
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

    const uniforms = { uGrow: { value: 0 }, uTight: { value: 0 }, uTime: { value: 0 }, uSeed: { value: Math.random() * 10 } };
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = VINE_VERTEX_HEAD + sh.vertexShader
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(mix(normal, normalTight, uTight));')
        .replace('#include <begin_vertex>', VINE_BEGIN);
    };
    const tube = new THREE.Mesh(geo, mat);
    tube.castShadow = true;
    tube.frustumCulled = false;

    const group = new THREE.Group();
    group.add(tube);
    group.add(this.buildLeaves(looseCurve, lead.length / (lead.length + loose.length), uniforms.uGrow));
    group.userData.root = root;
    return { group, uniforms };
  }

  /** Leaves along the rearing stretch, each unfurling as the growing tip passes it. */
  private buildLeaves(curve: THREE.CatmullRomCurve3, leadShare: number, grow: THREE.IUniform<number>): THREE.InstancedMesh {
    const n = 9;
    const mat = new THREE.MeshStandardMaterial({ color: '#4f9a2c', roughness: 0.6, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uGrow = grow;
      sh.vertexShader = LEAF_VERTEX_HEAD + sh.vertexShader.replace(
        '#include <begin_vertex>',
        'vec3 transformed = position * smoothstep(along, along + 0.07, uGrow);',
      );
    };
    const mesh = new THREE.InstancedMesh(this.leafGeo, mat, n);
    const alongs = new Float32Array(n);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const u = (0.08 + (i / n) * 0.9) * leadShare;
      const p = curve.getPoint(u);
      const tangent = curve.getTangent(u);
      // out from the stem to alternate sides, tilted up
      const sideDir = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 1, 0)).normalize().multiplyScalar(i % 2 ? 1 : -1);
      const look = new THREE.Matrix4().lookAt(new THREE.Vector3(), sideDir, new THREE.Vector3(0, 1, 0));
      q.setFromRotationMatrix(look).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.5));
      s.setScalar(1.6 + Math.random() * 0.9);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      alongs[i] = u;
    }
    mesh.geometry = this.leafGeo.clone();
    mesh.geometry.setAttribute('along', new THREE.InstancedBufferAttribute(alongs, 1));
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    return mesh;
  }

  /** The soil bursting where a vine breaks out: clods thrown up and falling back. */
  private burst(at: THREE.Vector3): void {
    if (settings.particles === 'off') return;
    sfx.thunk(this.pan(at));
    const n = settings.particles === 'reduced' ? 4 : 10;
    for (let i = 0; i < n; i++) {
      const mesh = new THREE.Mesh(this.clodGeo, this.clodMat);
      mesh.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.05, (Math.random() - 0.5) * 0.5));
      mesh.scale.setScalar(0.5 + Math.random() * 0.9);
      mesh.castShadow = true;
      this.stage.scene.add(mesh);
      const a = Math.random() * Math.PI * 2;
      const out = 1 + Math.random() * 2.2;
      this.clods.push({
        mesh,
        v: new THREE.Vector3(Math.cos(a) * out, 3.5 + Math.random() * 3, Math.sin(a) * out),
        spin: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
        life: 1.6,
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
      if (c.mesh.position.y < 0.04) {
        c.mesh.position.y = 0.04 - (1.6 - c.life) * 0.05;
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
