import * as THREE from 'three';
import gsap from 'gsap';
import type { CardState, GameState, UpdateMsg } from '../protocol';
import { seating } from '../scene/layout';
import { areas, phone } from '../scene/phone';
import type { Stage } from '../scene/stage';
import type { Inset, ScreenRect } from '../scene/insets';
import type { CameraDirector } from './camera';

/**
 * The Classic board with the camera on Auto and closed in on one player's panel: when something happens on a panel
 * that's out of sight (creatures dying to a board wipe, a trigger, a token arriving, life lost), a live picture of
 * that panel opens until it's over. Each has its own corner of the screen, the one its panel has in the two by two, so
 * together they're the table in small, and the middle stays clear for the board in view and the stack.
 */

/** how long a picture stays once what it showed is over */
const LINGER_MS = 1600;
/** a picture opening on something about to be destroyed: the time to see what's there first (seconds) */
const LEAD = 0.4;
/** clear of the window's edges, and of the buttons along its top */
const EDGE = 14;
const TOP = 58;
/** the phase bar, in the middle of the top: half its width, and what's clear below it (for windows too narrow to stand beside it) */
const PHASES = 300, BELOW_PHASES = 86;

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');

export interface Happenings {
  /** players on whose board something happens */
  boards: Set<number>;
  /** those who lose something there, or see it hurt: over in a moment */
  losses: Set<number>;
}

/** On whose boards an update changes something worth seeing (tapping for mana, drawing and the like aren't). */
export function happenings(before: GameState | null, next: UpdateMsg['state']): Happenings {
  const boards = new Set<number>(), losses = new Set<number>();
  if (!before) return { boards, losses };
  const on = (c: CardState | undefined) => c?.zone === 'Battlefield' && c.controller != null;
  const mark = (pid: number | null | undefined, loss = false) => {
    if (pid == null) return;
    boards.add(pid);
    if (loss) losses.add(pid);
  };
  const lie = new Set(next.players.flatMap((p) => p.zones.Battlefield));
  for (const p of before.players) {
    for (const id of p.zones.Battlefield) if (!lie.has(id)) mark(p.id, true);
    const now = next.players.find((q) => q.id === p.id);
    if (now && (now.life !== p.life || now.lost !== p.lost)) mark(p.id);
  }
  // (an update carries only the cards that changed)
  for (const c of Object.values(next.cards)) {
    if (!on(c)) continue;
    const was = before.cards[c.id];
    if (!on(was)) {
      mark(c.controller);
      // an Aura or Equipment arriving on someone else's creature
      const host = c.attachedTo != null ? (next.cards[c.attachedTo] ?? before.cards[c.attachedTo]) : undefined;
      if (on(host)) mark(host!.controller);
      continue;
    }
    if (was.controller !== c.controller) {
      mark(was.controller);
      mark(c.controller);
    }
    if ((c.damage ?? 0) > (was.damage ?? 0)) mark(c.controller, true);
    if (was.state !== c.state || !!was.phasedOut !== !!c.phasedOut || JSON.stringify(was.counters ?? {}) !== JSON.stringify(c.counters ?? {})) mark(c.controller);
  }
  // an ability triggered or activated by something that's there
  const known = new Set(before.stack.map((i) => i.id));
  for (const item of next.stack) {
    if (!item.ability || item.source == null || known.has(item.id)) continue;
    const src = next.cards[item.source] ?? before.cards[item.source];
    if (on(src)) mark(src!.controller);
  }
  return { boards, losses };
}

interface Picture {
  pid: number;
  inset: Inset;
  el: HTMLButtonElement;
  name: HTMLElement;
  life: HTMLElement;
  /** updates still playing out on it, and when it closes after the last */
  busy: number;
  until: number;
  open: boolean;
  /** 0..1, how far open */
  shown: { v: number };
}

/** Where things are on screen that the pictures keep clear of (CSS pixels from the top). */
export interface Clearance {
  /** the top of your hand */
  hand: number;
  /** the top of the prompt and buttons at the bottom right */
  prompt: number;
}

export class OffscreenBoards {
  private readonly pictures = new Map<number, Picture>();

  constructor(private readonly stage: Stage, private readonly director: CameraDirector, private readonly root: HTMLElement) {}

  /**
   * An update is about to play out: open the pictures it needs. Returns how long to hold it (seconds), so a board
   * that has only just come into view is seen before it's swept away.
   */
  begin(h: Happenings): number {
    if (!seating.grid) return 0;
    let lead = 0;
    for (const pid of h.boards) {
      const pic = this.picture(pid);
      pic.busy++;
      const opening = !pic.open && this.director.offScreen(pid);
      this.sync(pic);
      if (opening && h.losses.has(pid)) lead = LEAD;
    }
    return lead;
  }

  /** It has played out. */
  end(h: Happenings): void {
    for (const pid of h.boards) {
      const pic = this.pictures.get(pid);
      if (!pic) continue;
      pic.busy = Math.max(0, pic.busy - 1);
      pic.until = performance.now() + LINGER_MS;
    }
  }

  /** Every frame: open, close, and lay out what's open. */
  frame(state: GameState, clear: Clearance): void {
    // (there from the start, so a life total that changes is seen changing)
    for (const s of this.director.seats) if (this.director.offScreen(s.playerId)) this.picture(s.playerId);
    for (const pic of this.pictures.values()) {
      this.sync(pic);
      const seat = this.director.seats.find((s) => s.playerId === pic.pid);
      const player = state.players.find((p) => p.id === pic.pid);
      if (!seat || !player) {
        this.close(pic, true);
        continue;
      }
      if (pic.name.textContent !== (seat.local ? 'You' : player.name)) pic.name.textContent = seat.local ? 'You' : player.name;
      if (pic.life.textContent !== String(player.life)) {
        const was = Number(pic.life.textContent);
        pic.life.textContent = String(player.life);
        pic.life.classList.remove('hurt', 'heal');
        void pic.life.offsetWidth;
        if (pic.shown.v > 0) pic.life.classList.add(player.life < was ? 'hurt' : 'heal');
      }
      // (closed ones too: a number may rise from one the moment it opens)
      this.place(pic, seat.corners, clear);
      pic.el.style.setProperty('--seat', this.stage.board.accentOf(pic.pid) ?? '');
    }
  }

  /** A new game, or none: nothing left of the last one. */
  reset(): void {
    for (const pic of this.pictures.values()) {
      pic.busy = 0;
      pic.until = 0;
      this.close(pic, true);
    }
  }

  /** Where a card on a player's board shows, if it's in a picture. */
  toScreen(pid: number | null | undefined, world: THREE.Vector3): { x: number; y: number } | null {
    const pic = pid != null ? this.pictures.get(pid) : undefined;
    return pic?.open ? pic.inset.toScreen(world) : null;
  }

  /** Where a player's life total shows, if it's in a picture. */
  lifeAt(pid: number): { x: number; y: number } | null {
    const pic = this.pictures.get(pid);
    if (!pic?.open) return null;
    const { rect } = pic.inset;
    return { x: rect.x + rect.w - 24, y: rect.y + 12 };
  }

  /** The pictures' outlines, as SVG paths (for Hud.cutBars: the players' bars are on the page, over the canvas). */
  outlines(): string[] {
    return [...this.pictures.values()].filter((p) => p.shown.v > 0.3).map(({ inset: { rect: r } }) => `M${r.x} ${r.y}L${r.x + r.w} ${r.y}L${r.x + r.w} ${r.y + r.h}L${r.x} ${r.y + r.h}Z`);
  }

  private picture(pid: number): Picture {
    let pic = this.pictures.get(pid);
    if (pic) return pic;
    const el = document.createElement('button');
    el.className = 'board-inset';
    el.title = 'Look at this board';
    el.tabIndex = -1;
    const name = document.createElement('span'), life = document.createElement('span');
    name.className = 'inset-name';
    life.className = 'inset-life';
    el.append(name, life);
    el.onclick = () => this.director.focusPlayer(pid);
    this.root.prepend(el);
    pic = { pid, inset: this.stage.insets.add(), el, name, life, busy: 0, until: 0, open: false, shown: { v: 0 } };
    this.pictures.set(pid, pic);
    return pic;
  }

  private sync(pic: Picture): void {
    const hidden = this.director.offScreen(pic.pid);
    if (!pic.open && hidden && pic.busy > 0) this.fade(pic, true);
    // (one whose board the camera has come to goes at once)
    else if (pic.open && (!hidden || (pic.busy === 0 && performance.now() > pic.until))) this.close(pic);
  }

  private close(pic: Picture, now = false): void {
    if (now) {
      gsap.killTweensOf(pic.shown);
      pic.open = false;
      pic.shown.v = 0;
      this.apply(pic);
    } else this.fade(pic, false);
  }

  private fade(pic: Picture, open: boolean): void {
    pic.open = open;
    gsap.killTweensOf(pic.shown);
    gsap.to(pic.shown, { v: open ? 1 : 0, duration: open ? 0.26 : 0.32, ease: open ? 'power3.out' : 'power2.in', onUpdate: () => this.apply(pic), onComplete: () => this.apply(pic) });
  }

  private apply(pic: Picture): void {
    const { v } = pic.shown;
    pic.inset.opacity = v;
    pic.el.style.opacity = String(v);
    pic.el.classList.toggle('show', pic.open);
  }

  /** On a phone they hang under the row of opponents, one to a side. */
  private placeOnPhone(pic: Picture, corners: THREE.Vector3[]): void {
    const a = areas(), w = Math.round(phone.w * 0.45), h = Math.round((w * a.upH) / phone.w);
    const others = this.director.opponents.filter((p) => p !== this.director.shownOpponent);
    const right = others.indexOf(pic.pid) === 1 || (others.length === 1 && this.director.opponents.indexOf(pic.pid) > 0);
    const rect = { x: right ? phone.w - 8 - w : 8, y: a.upTop + 6 - 14 * (1 - pic.shown.v), w, h };
    pic.inset.full = { w, h };
    pic.inset.rect = rect;
    pic.inset.lookAt(corners);
    Object.assign(pic.el.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${w}px`, height: `${h}px` });
  }

  private place(pic: Picture, corners: THREE.Vector3[], clear: Clearance): void {
    const W = window.innerWidth;
    if (phone.on) return this.placeOnPhone(pic, corners);
    const xs = corners.map((c) => c.x), zs = corners.map((c) => c.z);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const aspect = (x1 - x0) / (z1 - z0);
    // (yours, across the whole table's width in a game of three, gets a wider picture)
    const w = Math.round(Math.min(500, Math.max(300, W * 0.29)) * (aspect > 3 ? 1.5 : 1));
    const h = Math.round(w / aspect);
    const right = x1 > 1, bottom = (z0 + z1) / 2 > 0;
    const floor = Math.min(clear.hand, right ? clear.prompt : Infinity) - 8;
    const at: ScreenRect = { x: right ? W - EDGE - w : EDGE, y: bottom ? floor - h : EDGE + w > W / 2 - PHASES ? BELOW_PHASES : TOP, w, h };
    // it grows a little out of its corner
    const k = REDUCED_MOTION.matches ? 1 : 0.88 + 0.12 * pic.shown.v;
    const rect = { x: right ? at.x + w * (1 - k) : at.x, y: bottom ? at.y + h * (1 - k) : at.y, w: w * k, h: h * k };
    pic.inset.full = { w, h };
    pic.inset.rect = rect;
    pic.inset.lookAt(corners);
    if (pic.shown.v <= 0) return;
    const { style } = pic.el;
    style.left = `${rect.x}px`;
    style.top = `${rect.y}px`;
    style.width = `${rect.w}px`;
    style.height = `${rect.h}px`;
  }
}
