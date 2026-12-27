/** how long (ms) a finger rests on a card in a dialog before it's shown large, and how far it may stray (points) */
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
