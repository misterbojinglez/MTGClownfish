import * as THREE from 'three';
import type { Stage } from './stage';
import { Frame, hueColor, manaFrame, type Hue, type Magic } from './magic';

/**
 * Mana on its way, as Arena shows it: each mana made leaves its source as a glowing mote carrying its colour's
 * symbol and arcs into its player's mana pool (the pips on their plate); spent, it arcs from the pool into the card
 * it pays for. Mana tapped in the middle of paying is spent as soon as it's made, so its mote turns in flight and
 * goes straight from the source to the spell (redirect). Built from the layers the effects lab uses for its staged
 * casts (shader-lab/src/vfx/recipes.js): a bright head with its symbol and a wide soft glow, motes shed behind it
 * in its colour, a glint where it sets off and a flare where it lands. All drawn with Magic's sprites.
 */

/** where a mote is headed, asked every frame: the pool's pips and the card both move (camera, layout, a flight) */
export type ManaTarget = () => THREE.Vector3 | null;

/** what happens when a mote arrives: it joins the pool, sinks into a card, or (going nowhere we can show) fades */
export type ManaLanding = 'pool' | 'card' | 'fade';

interface Orb {
  hue: Hue;
  pos: THREE.Vector3;
  start: THREE.Vector3;
  to: ManaTarget | null;
  /** the target's last known place, for when it can't be found any more (a card that's gone) */
  end: THREE.Vector3;
  t: number;
  duration: number;
  /** seconds before it sets off (a source's second and third mana follow the first) */
  wait: number;
  started: boolean;
  landing: ManaLanding;
  onLand?: () => void;
  /** time alive, for its shimmer */
  age: number;
}

const r = (a: number, b: number) => a + Math.random() * (b - a);
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const WHITE = new THREE.Color('#ffffff');

export class ManaFlow {
  private readonly orbs = new Map<number, Orb>();

  constructor(stage: Stage, private readonly magic: Magic, private readonly speed: () => number) {
    stage.onTick((dt) => this.tick(dt * this.speed()));
    stage.onBusy(() => this.orbs.size > 0);
  }

  /** A mote sets off from a point (its source, or the pool) for a target. Keyed by the mana's id, for redirect. */
  emerge(id: number, hue: Hue, from: THREE.Vector3, to: ManaTarget, o: { landing: ManaLanding; delay?: number; onLand?: () => void; glint?: boolean }): void {
    const start = from.clone().add(v3(0, 0.35, 0));
    const end = to()?.clone() ?? start.clone();
    this.orbs.set(id, { hue, pos: start.clone(), start, to, end, t: 0, duration: this.durationFor(start, end), wait: o.delay ?? 0, started: false, landing: o.landing, onLand: o.onLand, age: 0 });
    if (o.glint !== false) this.glint(start, hue, o.delay ?? 0);
  }

  /**
   * A mote still on its way (or waiting to set off) is sent somewhere else instead: mana spent while it flew to
   * the pool turns toward what it pays for (null: nowhere to show, so it fades where it is). False when there's no
   * such mote (it already reached the pool, or never set off), for the caller to start one from the pool.
   */
  redirect(id: number, to: ManaTarget | null, landing: ManaLanding, onLand?: () => void): boolean {
    const orb = this.orbs.get(id);
    if (!orb) return false;
    if (!to) {
      this.orbs.delete(id);
      this.fade(orb.pos, orb.hue);
      return true;
    }
    orb.start.copy(orb.pos);
    orb.to = to;
    orb.end.copy(to() ?? orb.end);
    orb.t = 0;
    // turning in flight: a touch quicker than a fresh start, so mana tapped mid-payment doesn't dawdle
    orb.duration = this.durationFor(orb.start, orb.end) * (orb.started ? 0.85 : 1);
    orb.landing = landing;
    orb.onLand = onLand;
    return true;
  }

  private durationFor(a: THREE.Vector3, b: THREE.Vector3): number {
    return THREE.MathUtils.clamp(a.distanceTo(b) / 18, 0.38, 0.75);
  }

  private tick(dt: number): void {
    if (this.orbs.size === 0) return;
    for (const [id, orb] of this.orbs) {
      orb.age += dt;
      if (orb.wait > 0) {
        orb.wait -= dt;
        // gathering at its source: a small glow swelling before it goes
        this.head(orb, 0.55 + 0.45 * Math.max(0, 1 - orb.wait * 6));
        continue;
      }
      orb.started = true;
      const target = orb.to?.();
      if (target) orb.end.copy(target);
      orb.t = Math.min(1, orb.t + dt / orb.duration);
      // eased (slow away, quick in, as if drawn in), along an arc that rises with the distance
      const k = orb.t < 0.5 ? 2 * orb.t * orb.t : 1 - Math.pow(-2 * orb.t + 2, 2) / 2;
      const lift = 0.9 + orb.start.distanceTo(orb.end) * 0.1;
      const prev = orb.pos.clone();
      const mid = orb.start.clone().lerp(orb.end, 0.5);
      mid.y = Math.max(orb.start.y, orb.end.y) + lift;
      const u = 1 - k;
      orb.pos.set(0, 0, 0).addScaledVector(orb.start, u * u).addScaledVector(mid, 2 * u * k).addScaledVector(orb.end, k * k);
      this.head(orb, 1);
      this.shed(orb, prev, dt);
      if (orb.t >= 1) {
        this.orbs.delete(id);
        this.land(orb);
      }
    }
  }

  /** the mote itself: its symbol, a hot core and a wide soft glow, redrawn each frame where it is */
  private head(orb: Orb, scale: number): void {
    const c = hueColor(orb.hue);
    const shimmer = 1 + Math.sin(orb.age * 22) * 0.06;
    const add = this.magic.add;
    add.emit({ pos: orb.pos, vel: v3(0, 0, 0), frame: Frame.Dot, color: c, size: 1.5 * scale, life: 0.05, alpha: 0.32, fadeIn: 0 });
    add.emit({ pos: orb.pos, vel: v3(0, 0, 0), frame: Frame.Dot, color: WHITE, size: 0.42 * scale * shimmer, life: 0.05, alpha: 0.9, fadeIn: 0 });
    add.emit({ pos: orb.pos, vel: v3(0, 0, 0), frame: manaFrame(orb.hue), color: new THREE.Color(c).lerp(WHITE, 0.45), size: 0.78 * scale * shimmer, life: 0.05, alpha: 0.95, rot: 0, fadeIn: 0 });
  }

  /** what it leaves behind: motes in its colour drifting off the path, and now and then its colour's own touch */
  private shed(orb: Orb, prev: THREE.Vector3, dt: number): void {
    const c = hueColor(orb.hue);
    const step = orb.pos.clone().sub(prev);
    const back = step.lengthSq() > 0 ? step.clone().normalize().multiplyScalar(-1) : v3(0, 0, 0);
    // a few along the way since last frame, so a fast mote still leaves an unbroken trail
    const n = Math.max(2, Math.min(6, Math.round(dt * 120)));
    for (let i = 0; i < n; i++) {
      const at = prev.clone().lerp(orb.pos, (i + 1) / n).add(v3(r(-0.06, 0.06), r(-0.06, 0.06), r(-0.06, 0.06)));
      const vel = back.clone().multiplyScalar(r(0.4, 1.4)).add(v3(r(-0.5, 0.5), r(-0.2, 0.7), r(-0.5, 0.5)));
      this.magic.add.emit({ pos: at, vel, frame: Frame.Dot, color: WHITE, colorEnd: c, size: r(0.14, 0.26), life: r(0.3, 0.55), drag: 2.4, alpha: 0.85, fadeIn: 0 });
    }
    if (Math.random() < 0.35) this.magic.trail(orb.pos, orb.hue, 0.5);
  }

  /** setting off: a glint at the source and a few sparks lifting off it */
  private glint(at: THREE.Vector3, hue: Hue, delay: number): void {
    const c = hueColor(hue);
    const go = () => {
      this.magic.add.emit({ pos: at, vel: v3(0, 0, 0), frame: Frame.Star, color: c, size: 1.6, life: 0.32, alpha: 0.8, grow: 1.4, spin: 3 });
      for (let i = 0; i < 8; i++) {
        const a = Math.random() * Math.PI * 2;
        this.magic.add.emit({ pos: at.clone().add(v3(Math.cos(a) * 0.3, -0.2, Math.sin(a) * 0.3)), vel: v3(Math.cos(a) * r(0.4, 1.2), r(1.2, 2.6), Math.sin(a) * r(0.4, 1.2)), frame: Frame.Dot, color: WHITE, colorEnd: c, size: r(0.12, 0.22), life: r(0.35, 0.6), drag: 2 });
      }
    };
    if (delay > 0) setTimeout(go, (delay / this.speed()) * 1000);
    else go();
  }

  /** arriving: a flare; into a card, its symbol lifts off it as it's absorbed, with a little spray of motes */
  private land(orb: Orb): void {
    const c = hueColor(orb.hue);
    const at = orb.pos;
    if (orb.landing === 'fade') {
      this.fade(at, orb.hue);
    } else {
      this.magic.add.emit({ pos: at, vel: v3(0, 0, 0), frame: Frame.Dot, color: c, size: orb.landing === 'card' ? 2.2 : 1.4, life: 0.28, alpha: 0.7, grow: 1.3, fadeIn: 0 });
      this.magic.add.emit({ pos: at, vel: v3(0, 0, 0), frame: Frame.Dot, color: WHITE, size: 0.7, life: 0.18, alpha: 0.9, grow: 1.6, fadeIn: 0 });
      if (orb.landing === 'card') {
        this.magic.add.emit({ pos: at, vel: v3(0, 1.2, 0), frame: manaFrame(orb.hue), color: new THREE.Color(c).lerp(WHITE, 0.4), colorEnd: c, size: 0.8, life: 0.5, alpha: 0.85, rot: 0, grow: 1.5, drag: 2, fadeIn: 0 });
      }
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = r(1, 3);
        this.magic.add.emit({ pos: at, vel: v3(Math.cos(a) * sp, r(0.3, 2), Math.sin(a) * sp), frame: Frame.Dot, color: WHITE, colorEnd: c, size: r(0.1, 0.2), life: r(0.3, 0.55), drag: 3 });
      }
    }
    orb.onLand?.();
  }

  /** mana going nowhere we can draw: its symbol swells and fades where it is */
  private fade(at: THREE.Vector3, hue: Hue): void {
    const c = hueColor(hue);
    this.magic.add.emit({ pos: at, vel: v3(0, 0.4, 0), frame: manaFrame(hue), color: c, size: 0.7, life: 0.4, alpha: 0.6, rot: 0, grow: 1.6, fadeIn: 0 });
  }
}
