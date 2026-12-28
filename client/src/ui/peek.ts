/**
 * A card held under a finger, on a phone: it comes up out of the card itself, in brief (scene/brief.ts), and stands
 * beside it, clear of the finger. Slid on to another card, the first sinks back into its own as the next one's rises.
 */
import { phone } from '../scene/phone';
import { drawBrief, loadBrief, type Brief } from '../scene/brief';

/** a place on the screen, in points */
export interface Box { x: number; y: number; w: number; h: number }

const EDGE = 10, GAP = 12;
/** the room a finger takes under where it touches */
const FINGER = 34;

export class Peek {
  private up: { key: string; el: HTMLElement; ring: HTMLElement; small: string } | null = null;

  constructor(private readonly root: HTMLElement) {}

  /** key: which card, so that the same one isn't raised twice; `from`: where it is. */
  show(key: string, b: Brief, from: Box): void {
    if (this.up?.key === key) return;
    this.hide();
    const canvas = document.createElement('canvas');
    const w = Math.min(286, phone.w - EDGE * 2), top = phone.top + 4, floor = phone.h - phone.bottom - 4;
    const draw = () => drawBrief(canvas, b, w, Math.min(430, floor - top), true);
    const h = draw();
    loadBrief(b, draw);

    // over the card, where the hand holding the phone never is; under it when there's more room there
    const above = from.y - GAP - top, below = floor - (from.y + from.h + FINGER);
    const over = above >= h || above >= below;
    const y = over ? Math.max(top, from.y - GAP - h) : Math.min(floor - h, from.y + from.h + FINGER);
    const mid = from.x + from.w / 2, x = Math.min(Math.max(mid - w / 2, EDGE), phone.w - EDGE - w);

    const el = document.createElement('div');
    el.className = 'ph-peek';
    el.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', [b.name, b.type, ...b.text].join('. '));
    el.append(canvas);
    const ring = document.createElement('div');
    ring.className = 'ph-peek-ring';
    ring.style.cssText = `left:${from.x - 3}px;top:${from.y - 3}px;width:${from.w + 6}px;height:${from.h + 6}px`;
    this.root.append(ring, el);

    // from the card's own place and size
    const small = `translate(${mid - (x + w / 2)}px, ${from.y + from.h / 2 - (y + h / 2)}px) scale(${from.w / w}, ${from.h / h})`;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.animate(still ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: small, opacity: 0.3 }, { opacity: 1, offset: 0.35 }, { transform: 'none', opacity: 1 }], { duration: still ? 80 : 190, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)' });
    this.up = { key, el, ring, small: still ? 'none' : small };
  }

  /** Back into its card; whether there was one. */
  hide(): boolean {
    const { up } = this;
    if (!up) return false;
    this.up = null;
    up.ring.remove();
    const going = up.el.animate([{ transform: 'none', opacity: 1 }, { transform: up.small, opacity: 0 }], { duration: 130, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)', fill: 'forwards' });
    going.onfinish = going.oncancel = () => up.el.remove();
    return true;
  }
}
