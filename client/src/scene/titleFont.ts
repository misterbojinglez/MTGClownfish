/**
 * The lettering of a creature's name on a phone, by its colour: on the card held up as it arrives (livingCard.ts) and
 * along the foot of its tile (tile.ts). White and colourless keep the game's own. The files are in public/titles, each
 * with its licence (all SIL Open Font License).
 */
import { CANVAS_FONT } from './textures';

export interface TitleFont {
  css: string;
  /** its size for the same look as the game's own */
  size: number;
  /** thickened by this much where it's small (points) */
  bold: number;
}
const REST = `'Alegreya Sans', ${CANVAS_FONT}`;
const PLAIN: TitleFont = { css: `800 {}px ${REST}`, size: 1, bold: 0 };
const own = (family: string, size: number, bold: number): TitleFont => ({ css: `400 {}px '${family}', ${REST}`, size, bold });
const BY_COLOR: Record<string, TitleFont> = {
  U: own('Title Blue', 1.06, 0.55), B: own('Title Black', 1, 0), R: own('Title Red', 1.06, 0), G: own('Title Green', 0.88, 0.35), M: own('Title Many', 0.84, 0.45),
};
const FILES: Record<string, string> = {
  'Title Blue': 'IMFeENsc28P', 'Title Black': 'NewRocker-Regular', 'Title Red': 'MetalMania-Regular', 'Title Green': 'UncialAntiqua-Regular', 'Title Many': 'Metamorphous-Regular',
};

let loaded: Promise<void> | null = null;
let ready = false;
/** Whether they're in (until then names are in the game's own). */
export const titlesReady = (): boolean => ready;
export function loadTitleFonts(): Promise<void> {
  return (loaded ??= Promise.all(Object.entries(FILES).map(async ([family, file]) => {
    document.fonts.add(await new FontFace(family, `url(/titles/${file}.ttf)`).load());
  })).then(() => void (ready = true), (err) => console.warn('title fonts', err)));
}

export function titleFont(colors: string | undefined): TitleFont {
  const c = (colors ?? '').replace(/[^WUBRG]/g, '');
  return (ready && BY_COLOR[c.length > 1 ? 'M' : c]) || PLAIN;
}
export const fontAt = (f: TitleFont, px: number): string => f.css.replace('{}', String(px));
