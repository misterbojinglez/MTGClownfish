/**
 * A card in a dialog, on a phone: in brief (scene/brief.ts), at whatever size the dialog gives it. Only those on the
 * screen, or about to be, are drawn: a search through a library can show ninety.
 */
import { drawBrief, loadBrief, type Brief } from '../scene/brief';

const near = new Map<Element, (seen: boolean) => void>();
let watch: IntersectionObserver | null = null;

export function briefThumb(b: Brief): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.className = 'thumb-brief';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', b.name);
  let seen = false, drawn = 0;
  const draw = (again: boolean) => {
    const w = canvas.clientWidth;
    if (!seen || !w || (!again && w === drawn)) return;
    drawn = w;
    drawBrief(canvas, b, w, w * 1.4);
  };
  watch ??= new IntersectionObserver((all) => all.forEach((e) => near.get(e.target)?.(e.isIntersecting)), { rootMargin: '300px' });
  near.set(canvas, (now) => {
    // (closed with its dialog)
    if (!canvas.isConnected) {
      watch!.unobserve(canvas);
      size.disconnect();
      near.delete(canvas);
    }
    if (now === seen && canvas.isConnected) return;
    seen = now && canvas.isConnected;
    if (seen) {
      draw(true);
      loadBrief(b, () => draw(true));
    } else canvas.width = canvas.height = drawn = 0;
  });
  const size = new ResizeObserver(() => requestAnimationFrame(() => draw(false)));
  size.observe(canvas);
  watch.observe(canvas);
  return canvas;
}
