/**
 * On a phone every dialog is a sheet up from the bottom edge (phoneSheets.css). One that can be left without answering
 * anything (its Done, Close, Cancel or Back button) also gets a handle: pulled down by it, or tapped beside, it goes. A
 * question the game asks has none, so that it can't be answered by a slip of the finger.
 */
const LEAVE = /^(done|close|cancel|back)$/i;

/** What leaving this dialog presses; null if it has to be answered. */
function wayOut(layer: HTMLElement): (() => void) | null {
  if (layer.classList.contains('ph-over')) return () => layer.click();
  if (layer.querySelector(':scope > .peek-btn')) return null;
  const buttons = [...layer.querySelectorAll<HTMLButtonElement>('.modal-buttons button')];
  return buttons.some((b) => LEAVE.test(b.textContent?.trim() ?? ''))
    ? () => [...layer.querySelectorAll<HTMLButtonElement>('.modal-buttons button')].find((b) => LEAVE.test(b.textContent?.trim() ?? ''))?.click()
    : null;
}

function fit(layer: HTMLElement): void {
  const panel = layer.querySelector<HTMLElement>(':scope > .modal-panel, :scope > .ph-sheet');
  if (!panel || panel.querySelector(':scope > .ph-grab') || !wayOut(layer)) return;
  const grab = document.createElement('div');
  grab.className = 'ph-grab';
  grab.setAttribute('aria-hidden', 'true');
  panel.prepend(grab);
  layer.addEventListener('click', (e) => {
    // (many already leave when tapped beside; one that's leaving isn't pressed twice)
    if (e.target === layer && layer.classList.contains('modal') && layer.isConnected && !layer.matches('.leaving, .out')) wayOut(layer)?.();
  });

  let from: { y: number; t: number } | null = null, down = 0;
  grab.addEventListener('pointerdown', (e) => {
    from = { y: e.clientY, t: performance.now() };
    down = 0;
    grab.setPointerCapture(e.pointerId);
    // (its way in may still be running, and would hold it)
    panel.style.animation = 'none';
    panel.style.transition = 'none';
  });
  grab.addEventListener('pointermove', (e) => {
    if (!from) return;
    down = Math.max(0, e.clientY - from.y);
    panel.style.transform = down ? `translateY(${down}px)` : '';
  });
  const end = (e: PointerEvent) => {
    if (!from) return;
    const speed = down / Math.max(1, performance.now() - from.t);
    from = null;
    panel.style.transition = 'transform 0.24s cubic-bezier(0.16, 1, 0.3, 1)';
    if (e.type === 'pointerup' && (down > 120 || (down > 24 && speed > 0.5))) {
      panel.style.transform = 'translateY(100%)';
      window.setTimeout(() => wayOut(layer)?.(), 110);
    } else panel.style.transform = '';
  };
  grab.addEventListener('pointerup', end);
  grab.addEventListener('pointercancel', end);
}

/** Watches for dialogs opening in `root`. */
export function sheets(root: HTMLElement): void {
  new MutationObserver((changes) => {
    for (const c of changes) for (const n of c.addedNodes) if (n instanceof HTMLElement && n.matches('.modal, .ph-over')) fit(n);
  }).observe(root, { childList: true });
}
