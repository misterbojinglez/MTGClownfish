/** how long (ms) a finger rests on something in a dialog before that counts as holding it, and how far it may stray (points) */
const HOLD_MS = 420, SLOP = 12;

/**
 * On a phone: a finger held on `el` runs `held`, and lifting it then isn't a tap. (Hovering won't do there: a tap sends
 * the page a hover first, which showed the card large and often took the tap's place.)
 */
export function onHold(el: HTMLElement, held: () => void): void {
  let timer = 0, x = 0, y = 0, swallow = false;
  const stop = () => clearTimeout(timer);
  el.addEventListener('pointerdown', (e) => {
    stop();
    swallow = false;
    if (!e.isPrimary) return;
    x = e.clientX;
    y = e.clientY;
    timer = window.setTimeout(() => {
      swallow = true;
      held();
    }, HOLD_MS);
  });
  el.addEventListener('pointermove', (e) => Math.hypot(e.clientX - x, e.clientY - y) > SLOP && stop());
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, stop);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  // (before the buttons on it, and its own)
  el.addEventListener('click', (e) => {
    if (!swallow) return;
    swallow = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}

/** the cards on the page that can be read, and how */
const cards = new WeakMap<Element, () => void>();
/** what to do when the finger reading them lifts (null: none is) */
let done: (() => void) | null = null;

/** The same for a card in a dialog: `read` while it's held, the finger free to slide on to the others; `lifted` at the end. */
export function holdToRead(el: HTMLElement, read: () => void, lifted: () => void): void {
  cards.set(el, read);
  onHold(el, () => {
    done = lifted;
    read();
  });
}

window.addEventListener('pointermove', (e) => {
  if (!done || !e.isPrimary) return;
  for (let at = document.elementFromPoint(e.clientX, e.clientY); at; at = at.parentElement) {
    const read = cards.get(at);
    if (read) return read();
  }
});
for (const t of ['pointerup', 'pointercancel']) {
  window.addEventListener(t, (e) => {
    if (!done || !(e as PointerEvent).isPrimary) return;
    done();
    done = null;
  });
}
// (sliding reads the next card, it doesn't scroll the dialog)
document.addEventListener('touchmove', (e) => done && e.cancelable && e.preventDefault(), { passive: false });
