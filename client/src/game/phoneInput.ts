import * as THREE from 'three';
import { areas, handSpots, held, heldSpeed, phone } from '../scene/phone';
import { HAND } from '../scene/layout';
import type { Stage } from '../scene/stage';
import type { Table } from './table';
import { Input, type InputHandlers } from './input';

/** a finger held this long (ms) on a card reads it; moved this far (points), it's dragging something */
const HOLD_MS = 330, SLOP = 10;
/** a hand card lifted this far is played when it's let go */
const PLAY_LIFT = 90;

export interface PhoneHandlers extends InputHandlers {
  /** show a card in brief beside itself, until `stopReading` or the next touch */
  read(id: number): void;
  /** put the card being read away; whether there was one */
  stopReading(): boolean;
  /** open or close the hand, and pick a card out in it */
  hand(open: boolean, picked: number | null): void;
  /** whether a touch on this card in your hand chooses it (a discard) rather than picking it out to look at */
  choosing(id: number): boolean;
  /** whether a hand card let go over the table is played; if not, the player is told why it goes back */
  playable(id: number): boolean;
  /** the upper board dragged sideways, in points; let go: which way it goes on (0: back) */
  swipe(dx: number): void;
  swiped(step: number): void;
}

type Kind = 'none' | 'aim' | 'swipe' | 'lift' | 'scrub' | 'read' | 'dead';
interface Press { pointer: number; id: number | null; inHand: boolean; aim: 'attack' | 'block' | null; x: number; y: number; t: number; kind: Kind; hold: number; point: THREE.Vector3 | null }

/**
 * Touches on the table, on a phone: a tap does what a click does; a finger held on a card reads it, and the others it slides
 * over in turn, until it lifts. The hand opens at
 * a tap; a card lifted out of it, open or not, is played. A drag from your creature aims it, and one across the upper
 * board goes to the next opponent's.
 */
export class PhoneInput extends Input {
  private press: Press | null = null;
  /** where the finger has just been, for how fast it was going when it let go */
  private trail: { x: number; y: number; t: number }[] = [];

  constructor(stage: Stage, table: Table, private readonly on: PhoneHandlers) {
    super(stage, table, on);
  }

  protected override listen(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', (e) => this.start(e));
    window.addEventListener('pointermove', (e) => this.drag1(e));
    window.addEventListener('pointerup', (e) => this.end(e, false));
    window.addEventListener('pointercancel', (e) => this.end(e, true));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  protected override pick(e: PointerEvent): number | null {
    this.ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.stage.camera);
    const front = this.table.hoveredHand != null ? this.table.cards.get(this.table.hoveredHand) : undefined;
    if (phone.hand && front && this.ray.intersectObjects(front.meshes, false).length) return front.id;
    const hand = this.ray.intersectObjects(this.table.handZoneMeshes(), false);
    if (hand.length) return hand.sort((a, b) => a.distance - b.distance)[0].object.userData.cardId as number;
    if (phone.hand) return null;
    const hits = this.ray.intersectObjects(this.table.pickables(), false);
    return hits.length ? (hits[0].object.userData.cardId as number) : null;
  }

  private start(e: PointerEvent): void {
    if (this.press || !e.isPrimary) return;
    if (this.on.stopReading()) return;
    const id = this.pick(e);
    const inHand = id != null && this.table.inPhoneHand(id);
    const p: Press = { pointer: e.pointerId, id, inHand, aim: null, x: e.clientX, y: e.clientY, t: performance.now(), kind: 'none', hold: 0, point: this.tablePoint(e.clientX, e.clientY) };
    this.press = p;
    this.trail = [];
    p.hold = window.setTimeout(() => {
      if (this.press !== p || p.kind !== 'none' || id == null) return;
      p.kind = 'read';
      this.on.read(id);
    }, HOLD_MS);
  }

  private begin(p: Press, dx: number, dy: number): Kind {
    const across = Math.abs(dx) > Math.abs(dy);
    if (p.inHand) {
      // (along the bottom, a finger may slide sideways before it goes up: nothing's decided until it does)
      if (!phone.hand) return -dy > Math.max(SLOP, Math.abs(dx) * 0.4) ? 'lift' : 'none';
      if (!across && dy > 0) {
        this.on.hand(false, null);
        return 'dead';
      }
      return across ? 'scrub' : 'lift';
    }
    if (phone.hand) return 'dead';
    p.aim = p.id != null && p.id >= 0 ? this.on.aimKind?.(p.id) ?? null : null;
    if (p.aim) return 'aim';
    return across && p.y < areas().strip ? 'swipe' : 'dead';
  }

  private drag1(e: PointerEvent): void {
    const p = this.press;
    if (!p || e.pointerId !== p.pointer || p.kind === 'dead') return;
    const x = e.clientX, y = e.clientY, dx = x - p.x, dy = y - p.y;
    if (p.kind === 'none') {
      if (Math.hypot(dx, dy) < SLOP) return;
      clearTimeout(p.hold);
      p.kind = this.begin(p, dx, dy);
      if (p.kind === 'lift') this.table.beginDrag(p.id!);
    }
    if (p.kind === 'read') {
      const id = this.pick(e);
      if (id != null) this.on.read(id);
    } else if (p.kind === 'aim') {
      const target = this.aimTargetAt(e, { id: p.id!, kind: p.aim! });
      this.on.aimMove?.(p.aim!, p.id!, target, this.tablePoint(x, y));
      this.stage.wake(0.3);
    } else if (p.kind === 'swipe') this.on.swipe(dx);
    else if (p.kind === 'lift') {
      const obj = this.table.cards.get(p.id!);
      if (!obj) return;
      const now = performance.now();
      this.trail = [...this.trail.filter((s) => now - s.t < 90), { x, y, t: now }];
      // small enough to see past, and above the finger
      const at = held(x, y - 60, 150, HAND.distance - 1);
      obj.root.position.set(at.x, at.y, 1 - HAND.distance);
      obj.root.scale.setScalar(at.scale);
      this.stage.wake(0.3);
    } else if (p.kind === 'scrub') {
      // slide along the hand and each card under your finger comes up in turn
      const ids = this.table.handZoneMeshes().sort((a, b) => (Math.abs(a.position.y - b.position.y) > 1 ? b.position.y - a.position.y : a.position.x - b.position.x)).map((m) => m.userData.cardId as number);
      const at = handSpots(ids.length, -1);
      let best = 0;
      at.forEach((s, i) => Math.hypot(s.x - x, s.y - y) < Math.hypot(at[best].x - x, at[best].y - y) && (best = i));
      if (ids[best] !== this.table.hoveredHand) this.on.hand(true, ids[best] ?? null);
    }
  }

  private end(e: PointerEvent, cancelled: boolean): void {
    const p = this.press;
    if (!p || e.pointerId !== p.pointer) return;
    this.press = null;
    clearTimeout(p.hold);
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    switch (p.kind) {
      case 'read':
        this.on.stopReading();
        return;
      case 'aim': {
        this.on.aimMove?.(p.aim!, p.id!, null, null);
        const target = cancelled ? null : this.aimTargetAt(e, { id: p.id!, kind: p.aim! });
        if (target) this.on.aimDrop?.(p.aim!, p.id!, target);
        return;
      }
      case 'swipe': {
        const fast = Math.abs(dx) / Math.max(performance.now() - p.t, 1) > 0.35;
        return this.on.swiped(!cancelled && (Math.abs(dx) > phone.w * 0.28 || fast) ? -Math.sign(dx) : 0);
      }
      case 'lift': {
        const play = !cancelled && dy < -PLAY_LIFT && this.on.playable(p.id!);
        // (put away first, while the card is still held, or it would go back with the others)
        if (play && phone.hand) this.on.hand(false, null);
        this.table.endDrag(p.id!, play, play ? this.speed() : undefined);
        if (!play) return;
        return this.on.clickCard(p.id!, 1);
      }
      case 'none':
        if (!cancelled && Math.hypot(dx, dy) < SLOP * 1.5) this.tap(p);
    }
  }

  /** How fast the card in hand was going as the finger let go, in the camera's units a second (still, if it had stopped). */
  private speed(): THREE.Vector3 {
    const [a, b] = [this.trail[0], this.trail[this.trail.length - 1]];
    if (!a || b.t - a.t < 8 || performance.now() - b.t > 70) return new THREE.Vector3();
    const v = new THREE.Vector2(b.x - a.x, b.y - a.y).multiplyScalar(1000 / (b.t - a.t)).clampLength(0, 1300);
    const { x, y } = heldSpeed(v.x, v.y, HAND.distance - 1);
    return new THREE.Vector3(x, y, 0);
  }

  private tap(p: Press): void {
    const { id } = p;
    if (p.inHand && id != null) {
      if (phone.hand && this.on.choosing(id)) return this.on.clickCard(id, 1);
      return this.on.hand(true, phone.hand && this.table.hoveredHand !== id ? id : null);
    }
    if (phone.hand) return this.on.hand(false, null);
    if (p.y > areas().act) return;
    if (id == null) {
      const pid = p.point ? this.table.playerAt(p.point) : null;
      if (pid != null) this.on.clickTable(pid);
    } else if (id < 0 || (this.table.cards.get(id)?.state.zone === 'Stack' && !this.table.canPick(id))) this.on.read(id);
    else this.on.clickCard(id, 1);
  }
}
