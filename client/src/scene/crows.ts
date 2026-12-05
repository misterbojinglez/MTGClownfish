import * as THREE from 'three';

/**
 * Crows on a fresh grave: a little low-poly crow that flies in from off the table, glides down, flares and lands on
 * the heap, then works the soil: pecking at it in bursts, hopping to a fresh spot, cocking its head to look about.
 *
 * Built facing +x with its feet at y 0; heading a means facing (cos a, sin a) on the table.
 */

/** where a crow may stand: the ground's height, and whether a spot is on the heap (and clear of the headstones) */
export interface Perch {
  heightAt(x: number, z: number): number;
  ok(x: number, z: number): boolean;
}

const SIZE = 2.1;

type Mode = 'wait' | 'fly' | 'settle' | 'peck' | 'look' | 'hop' | 'idle' | 'leave' | 'gone';

let shared: { mat: THREE.MeshStandardMaterial; beak: THREE.MeshStandardMaterial; geo: Record<string, THREE.BufferGeometry> } | undefined;

function parts(): NonNullable<typeof shared> {
  if (shared) return shared;
  const beakGeo = new THREE.ConeGeometry(0.05, 0.22, 8);
  beakGeo.rotateZ(-Math.PI / 2);
  const legGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.22, 5);
  legGeo.translate(0, 0.11, 0);
  shared = {
    // glossy black with a blue-violet sheen, as a crow's feathers catch the light
    mat: new THREE.MeshStandardMaterial({ color: '#16171d', roughness: 0.42, metalness: 0.2, emissive: '#0b0c14' }),
    beak: new THREE.MeshStandardMaterial({ color: '#25252a', roughness: 0.5 }),
    geo: {
      ball: new THREE.SphereGeometry(1, 14, 10),
      beak: beakGeo,
      tail: new THREE.BoxGeometry(0.38, 0.035, 0.2),
      leg: legGeo,
    },
  };
  return shared;
}

function damp(cur: number, target: number, rate: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-rate * dt));
}

function angleTo(from: number, to: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function bezier(p: THREE.Vector3[], s: number, out: THREE.Vector3): THREE.Vector3 {
  const u = 1 - s;
  return out
    .copy(p[0]).multiplyScalar(u * u * u)
    .addScaledVector(p[1], 3 * u * u * s)
    .addScaledVector(p[2], 3 * u * s * s)
    .addScaledVector(p[3], s * s * s);
}

export class Crow {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly wings: { pivot: THREE.Group; mesh: THREE.Mesh; side: number }[] = [];

  private mode: Mode = 'wait';
  private left: number;
  private x: number;
  private z: number;
  private heading = Math.random() * Math.PI * 2;
  private flight: { path: THREE.Vector3[]; t: number; dur: number } | null = null;
  private hop: { fx: number; fz: number; tx: number; tz: number; t: number } | null = null;
  /** wings: 0 folded, 1 spread; their beat */
  private spread = 0;
  private beat = 0;
  private flapAmp = 0;
  private pitch = 0;
  private pitchTo = 0;
  private headYaw = 0;
  private headYawTo = 0;
  private pecks = 0;
  /** called when it caws: on its way in, a moment before landing, and as it takes off for good */
  onCaw: (() => void) | null = null;
  private cawed = false;

  constructor(private readonly perch: Perch, land: THREE.Vector3, from: THREE.Vector3 | null, delay: number) {
    this.build();
    this.root.scale.setScalar(SIZE);
    this.x = land.x;
    this.z = land.z;
    this.left = delay;
    if (from) {
      // in from afar: a long glide down, then a steep last drop onto the spot
      const flat = new THREE.Vector3(land.x - from.x, 0, land.z - from.z);
      const path = [
        from.clone(),
        from.clone().addScaledVector(flat, 0.45).setY(from.y * 0.75),
        land.clone().addScaledVector(flat.clone().normalize(), -2.2).setY(land.y + 2.6),
        land.clone(),
      ];
      this.flight = { path, t: 0, dur: 2.4 + flat.length() * 0.035 };
      this.root.visible = false;
      this.spread = 1;
      this.place(from);
    } else {
      this.mode = 'idle';
      this.left = Math.random() * 2;
      this.place(land.clone().setY(perch.heightAt(land.x, land.z)));
    }
  }

  /** In the air or mid-hop: wants the full frame rate. */
  get moving(): boolean {
    return this.mode === 'fly' || this.mode === 'settle' || this.mode === 'hop' || this.mode === 'leave';
  }

  /**
   * Off and away: a hop up off the perch with a few hard wingbeats, then a climbing glide toward `to` (somewhere
   * off the table, high up), where it's gone. A crow that hasn't arrived yet just doesn't come.
   */
  flyOff(to: THREE.Vector3): void {
    if (this.mode === 'gone' || this.mode === 'leave') return;
    if (this.mode === 'wait' || this.mode === 'fly') {
      this.mode = 'gone';
      this.root.visible = false;
      return;
    }
    const from = this.root.position.clone();
    const flat = new THREE.Vector3(to.x - from.x, 0, to.z - from.z);
    const path = [
      from,
      from.clone().add(new THREE.Vector3(0, 1.6, 0)).addScaledVector(flat.clone().normalize(), 0.8),
      from.clone().addScaledVector(flat, 0.5).setY(from.y + (to.y - from.y) * 0.4),
      to.clone(),
    ];
    this.flight = { path, t: 0, dur: 2.2 + flat.length() * 0.03 };
    this.mode = 'leave';
    this.onCaw?.();
    this.headYawTo = 0;
  }

  private build(): void {
    const { mat, beak, geo } = parts();
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      o.castShadow = true;
      parent.add(o);
      return o;
    };
    this.root.add(this.body);
    this.body.position.set(0, 0.2, 0);
    mesh(geo.ball, mat, this.body, 0, 0.17, 0).scale.set(0.38, 0.23, 0.22);
    mesh(geo.tail, mat, this.body, -0.44, 0.13, 0).rotation.z = 0.28;
    this.body.add(this.head);
    this.head.position.set(0.34, 0.33, 0);
    mesh(geo.ball, mat, this.head, 0, 0, 0).scale.set(0.15, 0.135, 0.13);
    mesh(geo.beak, beak, this.head, 0.2, -0.02, 0).scale.set(1, 1, 0.8);
    for (const side of [1, -1]) {
      const pivot = new THREE.Group();
      pivot.position.set(0.06, 0.26, side * 0.15);
      this.body.add(pivot);
      const w = mesh(geo.ball, mat, pivot, -0.03, 0, side * 0.38);
      w.scale.set(0.22, 0.025, 0.42);
      this.wings.push({ pivot, mesh: w, side });
    }
    for (const side of [1, -1]) mesh(geo.leg, beak, this.root, 0.02, 0, side * 0.07);
  }

  private place(p: THREE.Vector3): void {
    this.root.position.copy(p);
    this.root.rotation.y = -this.heading;
  }

  update(dt: number): void {
    this.left -= dt;
    const pos = this.root.position;
    switch (this.mode) {
      case 'wait':
        if (this.left <= 0) {
          this.mode = 'fly';
          this.root.visible = true;
        }
        break;
      case 'fly': {
        const f = this.flight!;
        f.t = Math.min(1, f.t + dt / f.dur);
        // easing in to the landing, the wingbeats slowing to a glide then a flare
        const s = 1 - (1 - f.t) * (1 - f.t) * 0.6 - (1 - f.t) * 0.4;
        const prev = pos.clone();
        bezier(f.path, Math.min(1, s), pos);
        const v = pos.clone().sub(prev);
        if (v.x * v.x + v.z * v.z > 1e-8) this.heading = Math.atan2(v.z, v.x);
        this.root.rotation.y = -this.heading;
        this.spread = 1;
        const flare = THREE.MathUtils.smoothstep(f.t, 0.82, 1);
        const glide = THREE.MathUtils.smoothstep(f.t, 0.35, 0.6) * (1 - flare);
        this.flapAmp = 0.85 * (1 - glide * 0.85) + flare * 0.25;
        this.beat += dt * (11 - glide * 6 - flare * 3);
        this.pitchTo = -0.15 * (1 - flare) + flare * 0.55;
        // it calls out as it swoops in over the grave
        if (!this.cawed && f.t >= 0.6) {
          this.cawed = true;
          this.onCaw?.();
        }
        if (f.t >= 1) {
          this.mode = 'settle';
          this.left = 0.5;
          pos.y = this.perch.heightAt(this.x, this.z);
        }
        break;
      }
      case 'leave': {
        const f = this.flight!;
        f.t = Math.min(1, f.t + dt / f.dur);
        // a quick start, climbing ever faster away
        const s = f.t * f.t * (1.6 - 0.6 * f.t);
        const prev = pos.clone();
        bezier(f.path, Math.min(1, s), pos);
        const v = pos.clone().sub(prev);
        if (v.x * v.x + v.z * v.z > 1e-8) this.heading = Math.atan2(v.z, v.x);
        this.root.rotation.y = -this.heading;
        this.spread = damp(this.spread, 1, 14, dt);
        this.flapAmp = 0.95;
        this.beat += dt * 13;
        this.pitchTo = -0.25;
        if (f.t >= 1) {
          this.mode = 'gone';
          this.root.visible = false;
        }
        break;
      }
      case 'gone':
        break;
      case 'settle':
        this.flapAmp = damp(this.flapAmp, 0, 8, dt);
        this.beat += dt * 7;
        this.spread = damp(this.spread, 0, 6, dt);
        this.pitchTo = 0;
        if (this.left <= 0) this.next();
        break;
      case 'peck': {
        // quick stabs at the soil, a beat apart
        const k = Math.max(0, this.left % 0.34) / 0.34;
        this.pitchTo = k > 0.55 ? -0.95 : 0.05;
        if (this.left <= 0) this.next();
        break;
      }
      case 'look':
        this.pitchTo = 0.08;
        if (this.left <= 0) this.next();
        break;
      case 'hop': {
        const h = this.hop!;
        h.t = Math.min(1, h.t + dt / 0.32);
        this.x = h.fx + (h.tx - h.fx) * h.t;
        this.z = h.fz + (h.tz - h.fz) * h.t;
        pos.set(this.x, this.perch.heightAt(this.x, this.z) + Math.sin(h.t * Math.PI) * 0.25, this.z);
        this.spread = Math.sin(h.t * Math.PI) * 0.35;
        this.flapAmp = 0.3;
        this.beat += dt * 14;
        if (h.t >= 1) this.next();
        break;
      }
      case 'idle':
        this.pitchTo = 0;
        if (this.left <= 0) this.next();
        break;
    }
    if (this.mode === 'gone') return;
    if (this.mode !== 'fly' && this.mode !== 'hop' && this.mode !== 'wait' && this.mode !== 'leave') pos.y = this.perch.heightAt(this.x, this.z) - 0.02;
    if (this.mode === 'hop' || this.mode === 'idle' || this.mode === 'peck') this.root.rotation.y = -this.heading;
    if (this.mode !== 'fly' && this.mode !== 'hop' && this.mode !== 'settle' && this.mode !== 'leave') this.spread = damp(this.spread, 0, 6, dt);

    // pose: body pitch (pecks), head yaw (looking about), wings folded back or spread and beating
    this.pitch = damp(this.pitch, this.pitchTo, this.mode === 'peck' ? 30 : 8, dt);
    this.body.rotation.z = this.pitch;
    this.headYaw = damp(this.headYaw, this.headYawTo, 9, dt);
    this.head.rotation.y = this.headYaw;
    for (const w of this.wings) {
      const fold = 1 - this.spread;
      w.pivot.rotation.set(-w.side * Math.sin(this.beat) * this.flapAmp * this.spread + w.side * fold * 0.12, w.side * -1.42 * fold, 0);
      w.mesh.scale.z = 0.26 + 0.16 * this.spread;
      w.mesh.position.z = w.side * (0.24 + 0.14 * this.spread);
    }
  }

  /** What it does next on the ground: mostly pecking, now and then a look about or a hop to a fresh spot. */
  private next(): void {
    this.flapAmp = 0;
    this.headYawTo = 0;
    const r = Math.random();
    if (r < 0.5) {
      this.mode = 'peck';
      this.pecks = 2 + Math.floor(Math.random() * 4);
      this.left = this.pecks * 0.34;
    } else if (r < 0.72) {
      this.mode = 'look';
      this.headYawTo = (Math.random() - 0.5) * 1.8;
      this.left = 0.7 + Math.random() * 1.1;
    } else if (r < 0.92 && this.tryHop()) {
      this.mode = 'hop';
    } else {
      this.mode = 'idle';
      this.left = 0.5 + Math.random() * 1.2;
    }
  }

  private tryHop(): boolean {
    for (let i = 0; i < 8; i++) {
      const a = this.heading + (Math.random() - 0.5) * 2.4;
      const d = 0.35 + Math.random() * 0.6;
      const tx = this.x + Math.cos(a) * d;
      const tz = this.z + Math.sin(a) * d;
      if (!this.perch.ok(tx, tz)) continue;
      this.heading = a;
      this.hop = { fx: this.x, fz: this.z, tx, tz, t: 0 };
      return true;
    }
    // nowhere to go this way: turn round instead
    this.heading += angleTo(0, Math.PI * (Math.random() < 0.5 ? 0.6 : -0.6));
    return false;
  }

  dispose(): void {
    this.root.removeFromParent();
  }
}
