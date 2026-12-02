// The interface's size. The 3D table always fills the window, but the HUD (buttons, badges, dialogs, the Stack,
// the prompt) is laid out in CSS pixels tuned at the desktop app's default window, 1600×1000. On a bigger window the
// table grew and the HUD didn't, so on a 1440p screen everything around the table read small.
//
// Auto: the page zoom scales the whole page so the HUD keeps the proportions it has at the default window (never
// smaller than designed: small windows have their own layout rules). The Interface size setting multiplies that,
// for distance and eyesight, which nothing on screen can detect. Page zoom (not CSS zoom or a transform) keeps every
// coordinate — the pointer, element rectangles, labels pinned over 3D cards — in one consistent space, and the 3D
// camera frames by aspect only, so the table is untouched. Desktop app only; in a browser, its own zoom does this.

import { onSettings, setSetting, settings, UI_SIZES } from './settings';

interface ZoomApi {
  getZoom(): number;
  setZoom(f: number): void;
  onZoomStep(fn: (step: number) => void): void;
}

const desktop = (window as unknown as { desktop?: Partial<ZoomApi> }).desktop;
const api: ZoomApi | null = desktop?.getZoom && desktop.setZoom && desktop.onZoomStep ? (desktop as ZoomApi) : null;

/** Whether the interface size can be set here (the desktop app). */
export const uiScaleSupported = !!api;

/** the window the HUD was laid out for (the desktop app's default window, less the title bar) */
const DESIGN_W = 1600;
const DESIGN_H = 970;
/** the smallest window it still fits (the app's minimum): a larger setting never squeezes it below this */
const MIN_W = 1100;
const MIN_H = 700;

/** The page zoom in effect (1 in a browser). */
export function uiZoom(): number {
  return api ? api.getZoom() : 1;
}

/** The zoom for a window this size (in screen points, unaffected by the zoom) at a given setting. */
export function zoomFor(w: number, h: number, percent: number): number {
  const auto = Math.max(1, Math.min(w / DESIGN_W, h / DESIGN_H));
  // never so large that the page would be smaller than the smallest window it's laid out for
  const f = Math.min(auto * (percent / 100), w / MIN_W, h / MIN_H);
  // steps of 5%, so dragging the window's edge doesn't relayout the HUD on every pixel
  return Math.max(0.5, Math.round(f * 20) / 20);
}

function apply(): void {
  if (!api) return;
  const z = api.getZoom();
  // the window in screen points: what the page measures, undone by the zoom it already has
  const next = zoomFor(window.innerWidth * z, window.innerHeight * z, Number(settings.uiSize));
  if (Math.abs(next - z) > 0.001) api.setZoom(next);
}

if (api) {
  window.addEventListener('resize', apply);
  onSettings(apply);
  api.onZoomStep((step) => {
    const i = UI_SIZES.indexOf(settings.uiSize);
    const next = step === 0 ? '100' : UI_SIZES[Math.max(0, Math.min(UI_SIZES.length - 1, i + step))];
    setSetting('uiSize', next);
  });
}
