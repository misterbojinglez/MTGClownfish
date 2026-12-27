import * as THREE from 'three';
import { areas, handSpots, held, phone } from '../scene/phone';
import { HAND } from '../scene/layout';
import type { Stage } from '../scene/stage';
import type { Table } from './table';
import { Input, type InputHandlers } from './input';

/** a finger held this long (ms) on a card reads it; moved this far (points), it's dragging something */
const HOLD_MS = 330, SLOP = 10;
/** a hand card lifted this far is played when it's let go */
const PLAY_LIFT = 90;

export interface PhoneHandlers extends InputHandlers {
  /** show a card large, until the next touch */
  read(id: number): void;
  /** put the card being read away; whether there was one */
  stopReading(): boolean;
  /** open or close the hand, and pick a card out in it */
  hand(open: boolean, picked: number | null): void;
  /** whether a touch on this card in your hand chooses it (a discard) rather than picking it out to look at */
  choosing(id: number): boolean;
  /** the upper board dragged sideways, in points; let go: which way it goes on (0: back) */
  swipe(dx: number): void;
  swiped(step: number): void;
}

type Kind = 'none' | 'aim' | 'swipe' | 'lift' | 'scrub' | 'dead';
interface Press { pointer: number; id: number | null; inHand: boolean; aim: 'attack' | 'block' | null; x: number; y: number; t: number; kind: Kind; hold: number; point: THREE.Vector3 | null }

/**
 * Touches on the table, on a phone: a tap does what a click does; a finger held on a card reads it. The hand opens at
 * a tap or a push up; a card lifted out of it is played. A drag from your creature aims it, and one across the upper
 * board goes to the next opponent's.
 */
export class PhoneInput extends Input {
  private press: Press | null = null;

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
    p.hold = window.setTimeout(() => {
      if (this.press !== p || p.kind !== 'none' || id == null) return;
      p.kind = 'dead';
      this.on.read(id);
    }, HOLD_MS);
  }

  private begin(p: Press, dx: number, dy: number): Kind {
    const across = Math.abs(dx) > Math.abs(dy);
    if (p.inHand) {
      if (!phone.hand) {
        if (dy < 0 && !across) this.on.hand(true, null);
        return 'dead';
      }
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
    if (p.kind === 'aim') {
      const target = this.aimTargetAt(e, { id: p.id!, kind: p.aim! });
      this.on.aimMove?.(p.aim!, p.id!, target, this.tablePoint(x, y));
      this.stage.wake(0.3);
    } else if (p.kind === 'swipe') this.on.swipe(dx);
    else if (p.kind === 'lift') {
      const obj = this.table.cards.get(p.id!);
      if (!obj) return;
      // small enough to see past, and above the finger
      const at = held(x, y - 60, 150, HAND.distance - 1);
      obj.root.position.set(at.x, at.y, 1 - HAND.distance);
      obj.root.scale.setScalar(at.scale);
      this.stage.wake(0.3);
    } else if (p.kind === 'scrub') {
      // slide along the hand and each card under your finger comes up in turn
      const ids = this.table.handZoneMeshes().map((m) => m.userData.cardId as number).sort((a, b) => this.slot(a) - this.slot(b));
      const at = handSpots(ids.length, -1);
      let best = 0;
      at.forEach((s, i) => Math.abs(s.x - x) < Math.abs(at[best].x - x) && (best = i));
      if (ids[best] !== this.table.hoveredHand) this.on.hand(true, ids[best] ?? null);
    }
  }

  private slot(id: number): number {
    return this.table.handZoneMeshes().find((m) => m.userData.cardId === id)?.position.x ?? 0;
  }

  private end(e: PointerEvent, cancelled: boolean): void {
    const p = this.press;
    if (!p || e.pointerId !== p.pointer) return;
    this.press = null;
    clearTimeout(p.hold);
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    switch (p.kind) {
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
        const play = !cancelled && dy < -PLAY_LIFT;
        this.table.endDrag(p.id!, play);
        if (!play) return;
        this.on.hand(false, null);
        return this.on.clickCard(p.id!, 1);
      }
      case 'none':
        if (!cancelled) this.tap(p);
    }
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
