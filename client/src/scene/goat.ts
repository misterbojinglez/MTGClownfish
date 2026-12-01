import * as THREE from 'three';
import type { Stage } from './stage';
import { cardPoints, groundClearance, openGround, onScreen, type Ground } from './envLife';

/**
 * The meadow's goat: a little low-poly nanny goat grazing the open field around the clearings. She crops her lawns
 * (the short patches the floor shows, MeadowGrass), now and then lifts her head to chew and look about, flicks an
 * ear or her tail, and ambles off to graze somewhere else, always round the clearings and never across them (where
 * the cards are). Her places are picked where the camera can see them, so she stays in the picture.
 *
 * Built facing +x with her hooves at y 0; heading a means walking toward (cos a, sin a) on the table.
 */

/** keep this far from every mat (her body is ~4 long; she never stands over a card) */
const CLEAR = 3.2;
const WALK_SPEED = 0.7;
const SCALE = 1.9;

type Mode = 'graze' | 'look' | 'walk';

function damp(cur: number, target: number, rate: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-rate * dt));
}

function angleTo(from: number, to: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class Goat {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly neckYaw = new THREE.Group();
  private readonly neck = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly ears: THREE.Group[] = [];
  private readonly legs: THREE.Group[] = [];
  private readonly tail = new THREE.Group();

  private mats: THREE.Vector4[] = [];
  /** the cards on the table, looked up every so often (she keeps off them as off the mats) */
  private cards: { x: number; z: number }[] = [];
  private cardsAge = 99;
  private lawns: { x: number; z: number; r: number }[] = [];
  private placed = false;
  private x = 0;
  private z = 0;
  private heading = 0;
  private mode: Mode = 'graze';
  private modeLeft = 6;
  private target: { x: number; z: number } | null = null;
  private gait = 0;
  /** a few shuffling steps forward while grazing (units left) */
  private shuffle = 0;
  private pose = { neck: -2.4, head: 1.0, yaw: 0 };
  private earFlick = [0, 0];
  private tailWag = 0;
  private nextTwitch = 2;

  /** her coat's own colours, darkened under a passing cloud's shadow (shade: the clouds at a point, 1 in sun) */
  private readonly tints: { mat: THREE.MeshStandardMaterial; base: THREE.Color }[] = [];

  constructor(private readonly stage: Stage, private readonly shade: (x: number, z: number) => number = () => 1) {
    this.build();
    this.root.visible = false;
    this.root.scale.setScalar(SCALE);
    stage.scene.add(this.root);
    stage.onTick((dt, t) => {
      if (this.root.visible) this.tick(dt, t);
    });
  }

  setActive(on: boolean): void {
    this.root.visible = on && this.placed;
  }

  /** The mats she keeps off, and her lawns (where she likes to graze); she's put on one if she must move. */
  setGround(mats: THREE.Vector4[], lawns: { x: number; z: number; r: number }[], active: boolean): void {
    this.mats = mats;
    this.lawns = lawns;
    this.cards = cardPoints(this.stage);
    this.cardsAge = 0;
    if (!this.placed || this.clearance(this.x, this.z) < CLEAR) {
      const home = lawns[0] ?? this.anywhere();
      if (home) {
        this.x = home.x;
        this.z = home.z;
        this.heading = Math.random() * Math.PI * 2;
        this.placed = true;
        this.mode = 'graze';
        this.modeLeft = 4 + Math.random() * 6;
        this.target = null;
      }
    }
    this.root.visible = active && this.placed;
    this.place();
  }

  private anywhere(): Ground | undefined {
    const g = openGround(this.stage, this.mats, CLEAR + 0.5, 14, 2);
    const seen = g.filter((p) => p.seen);
    const from = seen.length ? seen : g;
    return from[Math.floor(Math.random() * from.length)];
  }

  // ---- the model ---------------------------------------------------------------------------------------------

  private build(): void {
    const coats = ['#f1ebdd', '#f1ebdd', '#e9dcc0', '#9a6a44'];
    const coatHex = coats[Math.floor(Math.random() * coats.length)];
    const pale = coatHex !== '#9a6a44';
    const coat = new THREE.MeshStandardMaterial({ color: coatHex, roughness: 0.95 });
    const face = new THREE.MeshStandardMaterial({ color: pale ? '#d9cfba' : '#efe7d6', roughness: 0.95 });
    const dark = new THREE.MeshStandardMaterial({ color: '#2a2420', roughness: 0.7 });
    const horn = new THREE.MeshStandardMaterial({ color: '#9c8d72', roughness: 0.6 });
    const pink = new THREE.MeshStandardMaterial({ color: '#c99a8c', roughness: 0.9 });
    for (const mat of [coat, face, dark, horn, pink]) this.tints.push({ mat, base: mat.color.clone() });
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      parent.add(m);
      return m;
    };

    this.root.add(this.body);
    // one smooth barrel, deep in the chest, with a slight dip behind the shoulders
    const barrelGeo = new THREE.SphereGeometry(1, 24, 16);
    const bp = barrelGeo.attributes.position;
    for (let i = 0; i < bp.count; i++) {
      const x = bp.getX(i);
      const y = bp.getY(i);
      // deeper and broader toward the front, the belly hanging a little
      const chest = 1 + 0.12 * x;
      bp.setXYZ(i, x * 0.8, (y < 0 ? y * 1.08 : y * (1 - 0.06 * Math.exp(-((x - 0.25) ** 2) * 12))) * 0.37 * chest, bp.getZ(i) * 0.33 * chest);
    }
    barrelGeo.computeVertexNormals();
    add(this.body, barrelGeo, coat, 0, 1.0, 0);

    // legs: pivots at the hips and shoulders, stocky, a hoof at the foot
    for (const [lx, lz] of [[0.5, 0.15], [0.5, -0.15], [-0.52, 0.15], [-0.52, -0.15]]) {
      const hip = new THREE.Group();
      hip.position.set(lx, 0.8, lz);
      add(hip, new THREE.CylinderGeometry(0.1, 0.06, 0.72, 8), coat, 0, -0.34, 0);
      add(hip, new THREE.CylinderGeometry(0.062, 0.072, 0.1, 8), dark, 0, -0.74, 0);
      this.body.add(hip);
      this.legs.push(hip);
    }

    // tail: a short tuft, carried up
    this.tail.position.set(-0.78, 1.15, 0);
    add(this.tail, new THREE.ConeGeometry(0.06, 0.22, 6), coat, 0, 0.1, 0);
    this.tail.rotation.z = 0.5;
    this.body.add(this.tail);

    // the neck rises forward from the shoulders; its yaw turns the head to look about
    this.neckYaw.position.set(0.6, 1.1, 0);
    this.body.add(this.neckYaw);
    this.neckYaw.add(this.neck);
    add(this.neck, new THREE.CylinderGeometry(0.15, 0.23, 0.66, 12), coat, 0, 0.3, 0);
    this.head.position.set(0, 0.62, 0);
    this.head.scale.setScalar(1.15);
    this.neck.add(this.head);

    // the head, its muzzle along +x
    add(this.head, new THREE.SphereGeometry(0.2, 14, 10), face, 0.04, 0.04, 0).scale.set(1.05, 0.95, 0.85);
    add(this.head, new THREE.SphereGeometry(0.14, 12, 8), face, 0.27, -0.04, 0).scale.set(1.5, 0.85, 0.8);
    add(this.head, new THREE.SphereGeometry(0.06, 8, 6), dark, 0.47, -0.03, 0).scale.set(0.6, 0.9, 1.2);
    for (const s of [1, -1]) {
      add(this.head, new THREE.SphereGeometry(0.032, 8, 6), dark, 0.13, 0.1, 0.15 * s);
      // ears stick out sideways and droop a little
      const ear = new THREE.Group();
      ear.position.set(-0.02, 0.1, 0.16 * s);
      const e = add(ear, new THREE.ConeGeometry(0.065, 0.26, 6), pink, 0, 0.13, 0);
      e.scale.set(1, 1, 0.45);
      ear.rotation.x = s * (Math.PI / 2 + 0.25);
      this.head.add(ear);
      this.ears.push(ear);
      // horns sweep up and back
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.02, 0.16, 0.07 * s),
        new THREE.Vector3(-0.1, 0.32, 0.09 * s),
        new THREE.Vector3(-0.27, 0.4, 0.12 * s),
        new THREE.Vector3(-0.4, 0.31, 0.15 * s),
      ]);
      const hornGeo = new THREE.TubeGeometry(curve, 10, 0.034, 6, false);
      // taper toward the tip
      const pos = hornGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const seg = Math.floor(i / 7) / 10;
        const c = curve.getPoint(Math.min(1, seg));
        const k = 1 - seg * 0.75;
        pos.setXYZ(i, c.x + (pos.getX(i) - c.x) * k, c.y + (pos.getY(i) - c.y) * k, c.z + (pos.getZ(i) - c.z) * k);
      }
      hornGeo.computeVertexNormals();
      add(this.head, hornGeo, horn);
    }
    // the beard
    const beard = add(this.head, new THREE.ConeGeometry(0.055, 0.22, 6), face, 0.2, -0.2, 0);
    beard.rotation.z = Math.PI + 0.25;
  }

  // ---- behaviour ---------------------------------------------------------------------------------------------

  private clearance(x: number, z: number): number {
    return groundClearance(this.mats, this.cards, x, z);
  }

  /** Whether she can walk straight from here to there without coming near a clearing. */
  private pathClear(tx: number, tz: number): boolean {
    const d = Math.hypot(tx - this.x, tz - this.z);
    const n = Math.max(2, Math.ceil(d / 0.7));
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      if (this.clearance(this.x + (tx - this.x) * k, this.z + (tz - this.z) * k) < CLEAR - 0.2) return false;
    }
    return true;
  }

  /** Somewhere new to graze: mostly one of her lawns, otherwise any open ground in view; a straight walk away. */
  private chooseTarget(): { x: number; z: number } | null {
    const options: { x: number; z: number }[] = [];
    for (const l of this.lawns) {
      for (let k = 0; k < 4; k++) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * l.r * 0.75;
        options.push({ x: l.x + Math.cos(a) * r, z: l.z + Math.sin(a) * r });
      }
    }
    if (Math.random() < 0.4 || !options.length) {
      const g = openGround(this.stage, this.mats, CLEAR + 0.3, 12, 2).filter((p) => p.seen && Math.hypot(p.x - this.x, p.z - this.z) < 22);
      for (let k = 0; k < 8 && g.length; k++) options.unshift(g[Math.floor(Math.random() * g.length)]);
    }
    const seen = onScreen(this.stage, options.map((o) => new THREE.Vector3(o.x, 0, o.z)));
    const ranked = options
      .map((o, i) => ({ o, ok: this.clearance(o.x, o.z) >= CLEAR, seen: seen[i], d: Math.hypot(o.x - this.x, o.z - this.z) }))
      .filter((c) => c.ok && c.d > 2.5 && c.d < 26)
      .sort((a, b) => Number(b.seen) - Number(a.seen) || Math.random() - 0.5);
    for (const c of ranked) if (this.pathClear(c.o.x, c.o.z)) return c.o;
    return null;
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    if (mode === 'graze') {
      this.modeLeft = 7 + Math.random() * 9;
      this.shuffle = 0;
    } else if (mode === 'look') {
      this.modeLeft = 2.5 + Math.random() * 3;
      this.pose.yaw = 0;
    }
  }

  private tick(dt: number, t: number): void {
    this.modeLeft -= dt;
    this.cardsAge += dt;
    if (this.cardsAge > 1.5) {
      this.cards = cardPoints(this.stage);
      this.cardsAge = 0;
      // a card has landed by her: she moves off
      if (this.mode !== 'walk' && this.clearance(this.x, this.z) < CLEAR - 0.4) this.startWalk();
    }
    let speed = 0;
    let neck = -2.45;
    let head = 1.05;
    let yaw = 0;

    if (this.mode === 'graze') {
      // nibbling: the head bobs as she tears at the grass, and every so often she shuffles forward a step or two
      head += Math.sin(t * 7.5) * 0.06 * (0.5 + 0.5 * Math.sin(t * 0.9));
      yaw = Math.sin(t * 0.4) * 0.25;
      if (this.shuffle <= 0 && Math.random() < dt * 0.15) this.shuffle = 0.4 + Math.random() * 0.5;
      if (this.shuffle > 0) {
        speed = 0.3;
        this.shuffle -= speed * dt;
        const nx = this.x + Math.cos(this.heading) * speed * dt;
        const nz = this.z + Math.sin(this.heading) * speed * dt;
        if (this.clearance(nx, nz) < CLEAR) {
          this.shuffle = 0;
          speed = 0;
          this.heading += 0.8;
        }
      }
      if (this.modeLeft <= 0) {
        if (Math.random() < 0.45) this.setMode('look');
        else this.startWalk();
      }
    } else if (this.mode === 'look') {
      // head up, chewing, gazing about (sometimes straight at you)
      neck = -0.55;
      head = 0.2 + Math.sin(t * 5.5) * 0.03;
      const cam = this.stage.camera.position;
      const toCam = angleTo(this.heading, Math.atan2(cam.z - this.z, cam.x - this.x));
      yaw = THREE.MathUtils.clamp(toCam, -1.1, 1.1) * (Math.sin(t * 0.5) > -0.2 ? 1 : 0.2);
      if (this.modeLeft <= 0) {
        if (Math.random() < 0.5) this.setMode('graze');
        else this.startWalk();
      }
    } else if (this.target) {
      neck = -0.75;
      head = 0.35;
      const want = Math.atan2(this.target.z - this.z, this.target.x - this.x);
      const turn = angleTo(this.heading, want);
      this.heading += THREE.MathUtils.clamp(turn, -1.3 * dt, 1.3 * dt);
      // slow while turning hard, never straying toward a clearing
      speed = WALK_SPEED * (Math.abs(turn) > 0.9 ? 0.25 : 1);
      const nx = this.x + Math.cos(this.heading) * speed * dt;
      const nz = this.z + Math.sin(this.heading) * speed * dt;
      if (this.clearance(nx, nz) < CLEAR - 0.3) {
        speed = 0;
        this.target = null;
        this.setMode('graze');
      }
      const left = Math.hypot(this.target ? this.target.x - this.x : 0, this.target ? this.target.z - this.z : 0);
      if (left < 0.4 || this.modeLeft < -40) {
        this.target = null;
        this.setMode('graze');
      }
    } else {
      this.setMode('graze');
    }

    if (speed > 0) {
      this.x += Math.cos(this.heading) * speed * dt;
      this.z += Math.sin(this.heading) * speed * dt;
      this.gait += dt * speed * 7.5;
    }

    // ease into the pose
    this.pose.neck = damp(this.pose.neck, neck, 3, dt);
    this.pose.head = damp(this.pose.head, head, 4, dt);
    this.pose.yaw = damp(this.pose.yaw, yaw, 2.5, dt);
    this.neck.rotation.z = this.pose.neck;
    this.head.rotation.z = this.pose.head;
    this.neckYaw.rotation.y = this.pose.yaw;

    // legs swing in diagonal pairs; the body rides up and down on them
    const swing = speed > 0 ? Math.sin(this.gait) * Math.min(1, speed / WALK_SPEED) * 0.45 : 0;
    this.legs[0].rotation.z = damp(this.legs[0].rotation.z, swing, 12, dt);
    this.legs[3].rotation.z = damp(this.legs[3].rotation.z, swing, 12, dt);
    this.legs[1].rotation.z = damp(this.legs[1].rotation.z, -swing, 12, dt);
    this.legs[2].rotation.z = damp(this.legs[2].rotation.z, -swing, 12, dt);
    this.body.position.y = speed > 0 ? Math.abs(Math.cos(this.gait)) * 0.035 : 0;

    // twitches: an ear flicked at a fly, the tail wagging
    this.nextTwitch -= dt;
    if (this.nextTwitch <= 0) {
      this.nextTwitch = 1.5 + Math.random() * 4;
      if (Math.random() < 0.6) this.earFlick[Math.random() < 0.5 ? 0 : 1] = 1;
      else this.tailWag = 1;
    }
    this.ears.forEach((ear, i) => {
      const s = i === 0 ? 1 : -1;
      this.earFlick[i] = Math.max(0, this.earFlick[i] - dt * 3);
      ear.rotation.x = s * (Math.PI / 2 + 0.25 - Math.sin(this.earFlick[i] * Math.PI * 3) * 0.5 * this.earFlick[i]);
    });
    this.tailWag = Math.max(0, this.tailWag - dt * 1.2);
    this.tail.rotation.x = Math.sin(t * 18) * 0.6 * this.tailWag;

    this.place();
  }

  private startWalk(): void {
    this.target = this.chooseTarget();
    if (this.target) {
      this.mode = 'walk';
      this.modeLeft = 0;
    } else {
      this.setMode('graze');
    }
  }

  private place(): void {
    const k = this.shade(this.x, this.z);
    for (const t of this.tints) t.mat.color.copy(t.base).multiplyScalar(k);
    this.root.position.set(this.x, 0, this.z);
    this.root.rotation.y = -this.heading;
  }
}
