import * as THREE from 'three';
import type { CardState } from '../protocol';
import { native } from '../native';

/** The interface's typeface (theme.css --display), for text drawn onto card textures. */
export const CANVAS_FONT = 'Alegreya, Georgia, serif';
// a canvas draws with whatever is loaded at that moment and keeps it: load the weights card text uses now,
// so a card drawn early doesn't keep a fallback face
if (typeof document !== 'undefined' && document.fonts) {
  for (const w of ['500', '600', '700', '800']) void document.fonts.load(`${w} 20px Alegreya`).catch(() => {});
}

/**
 * Card art from Scryfall. Unknown cards are resolved in batches through /cards/collection (75 per call,
 * spaced to respect Scryfall's rate guidance); images then come straight from the CDN.
 *
 * Everything is kept on this machine, so a card seen once still shows when Scryfall is down: each card's lookup here
 * (Cache Storage, `card-lookups-v1`), its images and symbols by the service worker (public/card-cache-sw.js). A card
 * never seen, with Scryfall down, is drawn from the game's own card data (setOfflineFace) rather than left blank.
 */

interface Resolved {
  normal: string;
  large: string;
  art: string;
  /** Scryfall's whole card object (its words and colours, for the rebuilt cards) */
  raw: any;
}

const resolved = new Map<string, Resolved | null>();
/** lookups under way: looking in what's kept first, then (if need be) waiting for a Scryfall batch */
const resolving = new Map<string, Promise<Resolved | null>>();
const pending = new Map<string, { card: CardState; waiters: ((r: Resolved | null) => void)[] }>();
const textureCache = new Map<string, Promise<THREE.Texture>>();
let flushTimer: number | null = null;
let lastApiCall = 0;

const loader = new THREE.TextureLoader();
loader.setCrossOrigin('anonymous');

function keyOf(c: CardState): string {
  return `${c.name}|${c.set ?? ''}|${c.cn ?? ''}|${c.state ?? ''}`;
}

/** A name for comparing faces: Forge and Scryfall can differ in punctuation ("Max Speed!" / "Max Speed"). */
function plainName(name: string | undefined): string {
  return (name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Forge names transformed / split faces by the face shown; pick that face's art from a Scryfall card. */
function pickImages(card: any, faceName: string | undefined): Resolved | null {
  const faces: any[] = card.card_faces ?? [];
  const face = faces.find((f) => f.name === faceName && f.image_uris) ?? faces.find((f) => plainName(f.name) === plainName(faceName) && f.image_uris) ?? null;
  const uris = face?.image_uris ?? card.image_uris ?? faces[0]?.image_uris;
  return uris ? { normal: uris.normal, large: uris.large ?? uris.normal, art: uris.art_crop ?? uris.normal, raw: card } : null;
}

async function flush(): Promise<void> {
  flushTimer = null;
  const batch = [...pending.entries()].slice(0, 75);
  if (batch.length === 0) return;
  for (const [k] of batch) pending.delete(k);

  const wait = Math.max(0, lastApiCall + 120 - performance.now());
  if (wait) await new Promise((r) => setTimeout(r, wait));
  lastApiCall = performance.now();

  const identifiers = batch.map(([, { card }]) =>
    card.set && card.cn ? { set: card.set.toLowerCase(), collector_number: card.cn } : { name: frontName(card.name ?? '') },
  );
  let data: any[] = [];
  try {
    const res = await fetch('https://api.scryfall.com/cards/collection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ identifiers }),
    });
    data = res.ok ? (await res.json()).data ?? [] : [];
  } catch {
    data = [];
  }

  const misses: [string, (typeof batch)[number][1]][] = [];
  for (const entry of batch) {
    const [k, { card, waiters }] = entry;
    const match = data.find(
      (d) =>
        (card.cn && d.collector_number === card.cn && d.set === card.set?.toLowerCase()) ||
        d.name === card.name ||
        d.card_faces?.some((f: any) => f.name === card.name),
    );
    if (match) {
      const r = pickImages(match, card.name);
      resolved.set(k, r);
      if (r) keepLookup(k, match);
      waiters.forEach((w) => w(r));
    } else {
      misses.push(entry);
    }
  }
  // set/number misses (promos, Forge-only set codes) get one retry by name
  for (const [k, { card, waiters }] of misses) {
    if (!card.name) {
      resolved.set(k, null);
      waiters.forEach((w) => w(null));
      continue;
    }
    // the printing the bridge named, asked for on its own (the batch may have failed as a whole: an error or
    // a rate limit), before any search by name, which for a card that isn't a real one ("Start Your
    // Engines!", speed's effect) finds an unrelated card of the same name
    let r = card.set && card.cn ? await byPrinting(card.set, card.cn, card.name) : null;
    // an effect is never looked up by name: without its printing it gets a drawn face
    // a token is either a copy of a real card (Offspring, clones: same name) or a token printing
    if (!r && !card.effect) r = card.token ? ((await byName(card.name)) ?? (await byTokenName(card.name))) : await byName(card.name);
    resolved.set(k, r);
    if (r) keepLookup(k, r.raw);
    waiters.forEach((w) => w(r));
  }
  if (pending.size) flushTimer = window.setTimeout(flush, 0);
}

function frontName(name: string): string {
  return name.split(' // ')[0];
}

/** One printing, by set and collector number (a batch that failed as a whole gets its cards this way). */
async function byPrinting(set: string, cn: string, faceName: string | undefined): Promise<Resolved | null> {
  const wait = Math.max(0, lastApiCall + 120 - performance.now());
  if (wait) await new Promise((r) => setTimeout(r, wait));
  lastApiCall = performance.now();
  try {
    const res = await fetch(`https://api.scryfall.com/cards/${encodeURIComponent(set.toLowerCase())}/${encodeURIComponent(cn)}`);
    if (!res.ok) return null;
    return pickImages(await res.json(), faceName);
  } catch {
    return null;
  }
}

async function byName(name: string): Promise<Resolved | null> {
  const wait = Math.max(0, lastApiCall + 120 - performance.now());
  if (wait) await new Promise((r) => setTimeout(r, wait));
  lastApiCall = performance.now();
  try {
    const res = await fetch(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(frontName(name))}`);
    if (!res.ok) return null;
    return pickImages(await res.json(), name);
  } catch {
    return null;
  }
}

/** The newest token printing with this name ("Soldier", "Treasure"), when Forge didn't say which. */
async function byTokenName(name: string): Promise<Resolved | null> {
  const clean = frontName(name).replace(/\s+Token$/i, '').trim();
  const wait = Math.max(0, lastApiCall + 120 - performance.now());
  if (wait) await new Promise((r) => setTimeout(r, wait));
  lastApiCall = performance.now();
  try {
    const q = encodeURIComponent(`!"${clean}" is:token`);
    const res = await fetch(`https://api.scryfall.com/cards/search?q=${q}&order=released&dir=desc&unique=art`);
    if (!res.ok) return null;
    const data = (await res.json()).data ?? [];
    return data.length ? pickImages(data[0], clean) : null;
  } catch {
    return null;
  }
}

export function resolveCard(card: CardState): Promise<Resolved | null> {
  const k = keyOf(card);
  if (resolved.has(k)) return Promise.resolve(resolved.get(k)!);
  let job = resolving.get(k);
  if (!job) {
    job = (async () => {
      // kept from an earlier session: no need to ask Scryfall at all
      const raw = await keptLookup(k);
      const kept = raw ? pickImages(raw, card.name) : null;
      if (kept) {
        resolved.set(k, kept);
        return kept;
      }
      return new Promise<Resolved | null>((resolve) => {
        const p = pending.get(k);
        if (p) p.waiters.push(resolve);
        else pending.set(k, { card, waiters: [resolve] });
        if (flushTimer === null) flushTimer = window.setTimeout(flush, 30);
      });
    })();
    resolving.set(k, job);
    void job.finally(() => resolving.delete(k));
  }
  return job;
}

// ---- kept lookups ---------------------------------------------------------------------------------

const LOOKUPS = 'card-lookups-v1';
let lookupStore: Promise<Cache | null> | null = null;
function lookups(): Promise<Cache | null> {
  // (Cache Storage needs a secure context: 127.0.0.1 and localhost are; elsewhere nothing is kept)
  lookupStore ??= typeof caches === 'undefined' ? Promise.resolve(null) : caches.open(LOOKUPS).catch(() => null);
  return lookupStore;
}
// (only http addresses can be kept under: the iPhone app's page has one of its own, so there it's one that leads nowhere)
const keptUnder = location.protocol.startsWith('http') ? location.origin : 'https://clownfish.invalid';
const lookupUrl = (k: string) => `${keptUnder}/__card-lookup/${encodeURIComponent(k)}`;

/** Scryfall's card object for this card, as kept from an earlier lookup (null: never looked up here). */
async function keptLookup(k: string): Promise<any | null> {
  try {
    const res = await (await lookups())?.match(lookupUrl(k));
    return res ? await res.json() : null;
  } catch {
    return null;
  }
}

/** Without what nothing here reads (prices, legalities, links): a card object is a third the size then. */
const UNUSED = ['prices', 'legalities', 'purchase_uris', 'related_uris', 'games', 'finishes', 'set_uri', 'set_search_uri', 'scryfall_set_uri', 'rulings_uri', 'prints_search_uri', 'uri', 'scryfall_uri', 'preview'];

function keepLookup(k: string, raw: any): void {
  if (!raw) return;
  const slim = { ...raw };
  for (const key of UNUSED) delete slim[key];
  void lookups().then((c) => c?.put(lookupUrl(k), new Response(JSON.stringify(slim), { headers: { 'Content-Type': 'application/json' } }))).catch(() => {});
}

/** An illustration kept on this machine. */
export interface KeptArt {
  name: string;
  artist: string;
  load: () => Promise<Blob>;
}

/** where the service worker keeps images (public/card-cache-sw.js) */
const KEPT_IMAGES = 'card-art-v1';
/** the iPhone app can't have a service worker: there, illustrations are fetched as they're wanted and kept here, up to this many */
const KEEP_HERE = 300;

/** An illustration: the kept copy, or fetched (and, in the iPhone app, kept). */
async function illustration(images: Cache, url: string): Promise<Blob> {
  const kept = await images.match(url);
  if (kept) return kept.blob();
  const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!res.ok) throw new Error(`${res.status}: ${url}`);
  if (native) {
    await images.put(url, res.clone()).catch(() => {});
    const all = await images.keys();
    for (const old of all.slice(0, Math.max(0, all.length - KEEP_HERE))) await images.delete(old);
  }
  return res.blob();
}

/**
 * Every card looked up on this machine, each to be opened for its illustration (null: it has none worth showing alone,
 * or the picture itself isn't kept). `fetching`: a picture that isn't kept is fetched instead.
 */
export async function keptArt(fetching = false): Promise<(() => Promise<KeptArt | null>)[]> {
  const [store, images] = [await lookups(), typeof caches === 'undefined' ? null : await caches.open(KEPT_IMAGES).catch(() => null)];
  if (!store || !images) return [];
  const have = new Set((await images.keys()).map((r) => r.url).filter((u) => u.includes('/art_crop/')));
  if (native && navigator.onLine) fetching = true;
  if (!have.size && !fetching) return [];
  // (the same card can have been looked up by name and by printing: once is enough)
  const seen = new Map<string, Request>();
  for (const r of await store.keys()) {
    const name = decodeURIComponent(r.url.split('/__card-lookup/')[1] ?? '').split('|')[0];
    if (name) seen.set(name, r);
  }
  return [...seen].map(([name, req]) => async () => {
    const card = await store.match(req).then((r) => r?.json()).catch(() => null);
    if (!card || !/^(normal|transform|modal_dfc|meld|adventure|mutate|prototype)$/.test(card.layout ?? '')) return null;
    // (the crop is cut where an ordinary frame has its picture: on these, some of the frame or the name is in it)
    if (card.flavor_name || card.full_art || card.border_color === 'borderless') return null;
    if ((card.frame_effects ?? []).some((e: string) => /showcase|inverted|extendedart|etched/.test(e))) return null;
    if (/memorabilia|funny|token/.test(card.set_type ?? '') || card.image_status === 'placeholder' || card.image_status === 'missing') return null;
    // (printings from before 2015 are scans of paper: their print's dots show at a window's size)
    if (card.frame !== '2015' && card.frame !== 'future') return null;
    const face = card.card_faces?.find((f: any) => f.name === name && f.image_uris) ?? card.card_faces?.find((f: any) => f.image_uris) ?? card;
    const url: string | undefined = face.image_uris?.art_crop;
    if (!url || (!fetching && !have.has(url))) return null;
    return {
      name: face.printed_name ?? face.name ?? name,
      artist: face.artist ?? card.artist ?? '',
      load: () => illustration(images, url),
    };
  });
}

/**
 * Keeps every card in these decks on this machine ahead of play: its lookup, and its images (the service worker keeps
 * them as they're fetched). Quietly, a few at a time, in the background; a card kept already costs nothing.
 */
export function keepDeckImages(cards: { name: string; set?: string; cn?: string | null }[]): void {
  const queue: string[] = [];
  let running = 0;
  const next = () => {
    while (running < 3 && queue.length) {
      const url = queue.shift()!;
      running++;
      void fetch(url, { mode: 'cors', credentials: 'omit' }).then((r) => r.blob()).catch(() => null).finally(() => {
        running--;
        next();
      });
    }
  };
  for (const c of cards) {
    if (!c.name) continue;
    void resolveCard({ name: c.name, set: c.set, cn: c.cn } as unknown as CardState).then((r) => {
      if (!r) return;
      for (const url of new Set([r.normal, r.large, r.art])) queue.push(url);
      next();
    });
  }
}

/** Draws a card that has no Scryfall art (never seen, Scryfall down) from the game's own card data: set by the rebuilt cards. */
let offlineFace: ((card: CardState) => Promise<string | null>) | null = null;
export function setOfflineFace(fn: (card: CardState) => Promise<string | null>): void {
  offlineFace = fn;
}
const offlineFaces = new Map<string, Promise<string | null>>();
/** The card drawn from its own data (null: it can't be: a token, an effect, an unusual layout). */
export function offlineFaceUrl(card: CardState): Promise<string | null> {
  if (!offlineFace || !card.name) return Promise.resolve(null);
  const k = keyOf(card);
  if (!offlineFaces.has(k)) offlineFaces.set(k, offlineFace(card).catch(() => null));
  return offlineFaces.get(k)!;
}

function loadTexture(url: string): Promise<THREE.Texture> {
  let p = textureCache.get(url);
  if (!p) {
    p = new Promise((resolve, reject) =>
      loader.load(
        url,
        (t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.anisotropy = 8;
          resolve(t);
        },
        undefined,
        reject,
      ),
    );
    textureCache.set(url, p);
  }
  return p;
}

export async function cardFaceTexture(card: CardState): Promise<THREE.Texture> {
  const r = await resolveCard(card);
  if (r) {
    try {
      return await loadTexture(r.normal);
    } catch {
      /* fall through to the drawn face */
    }
  }
  // no art to be had: the card drawn from its own data, as the rebuilt cards draw it (else the plain stand-in)
  const offline = (await effectFaceUrl(card)) ?? (await offlineFaceUrl(card));
  if (offline) {
    try {
      return await loadTexture(offline);
    } catch {
      /* the plain stand-in */
    }
  }
  return drawnFace(card);
}

/** The image the 3D card already uses (so it's in the browser cache and shows instantly). */
export async function cardImageUrl(card: CardState): Promise<string | null> {
  const r = await resolveCard(card);
  return r?.normal ?? (await effectFaceUrl(card)) ?? (await offlineFaceUrl(card));
}

/** Just the illustration, for deck tiles. */
export async function cardArtUrl(card: CardState): Promise<string | null> {
  const r = await resolveCard(card);
  return r?.art ?? (card.effectOf ? cardArtUrl(card.effectOf) : null);
}

/** Scryfall's card object for this card (the same lookup the images come from), for the rebuilt cards */
export async function cardJson(card: CardState): Promise<any | null> {
  const r = await resolveCard(card);
  return r?.raw ?? null;
}

export async function cardZoomUrl(card: CardState): Promise<string | null> {
  const r = await resolveCard(card);
  return r?.large ?? (await effectFaceUrl(card)) ?? (await offlineFaceUrl(card));
}

// ---- generated faces ----------------------------------------------------------------------------

const W = 488;
const H = 680;

let backTexture: THREE.Texture | null = null;
/** fetched as the app starts, so it's there before the first card is dealt */
const backImage = new Image();
backImage.src = '/card-back.webp';

/**
 * The card back: brown leather and gilt, the clownfish helmed and scarred before a sword and a d20 (drawn by
 * client/art/card-back.py). Plain leather until the picture is in, which it nearly always is before a game starts.
 */
export function cardBackTexture(): THREE.Texture {
  if (backTexture) return backTexture;
  const c = document.createElement('canvas');
  c.width = W * 2;
  c.height = H * 2;
  const g = c.getContext('2d')!;
  g.fillStyle = '#5a3418';
  g.fillRect(0, 0, c.width, c.height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const draw = () => {
    // the arenas' light reddens and deepens it: this keeps the leather brown on the table
    g.filter = 'hue-rotate(8deg) saturate(0.85) brightness(1.25)';
    g.drawImage(backImage, 0, 0, c.width, c.height);
    g.filter = 'none';
    tex.needsUpdate = true;
  };
  if (backImage.complete && backImage.naturalWidth) draw();
  else backImage.addEventListener('load', draw, { once: true });
  backTexture = tex;
  return tex;
}

const COLOR_FRAMES: Record<string, [string, string]> = {
  W: ['#efe6c8', '#cdbd8a'],
  U: ['#2f6fb5', '#1b4677'],
  B: ['#3c3340', '#1c181e'],
  R: ['#c4482f', '#7c2416'],
  G: ['#2f7d48', '#1a4a2a'],
  M: ['#c8a54a', '#7d6424'],
  C: ['#9aa0a6', '#5f656b'],
};

export function frameColors(colors: string | undefined): [string, string] {
  const cs = (colors ?? '').replace(/[^WUBRG]/g, '');
  if (cs.length > 1) return COLOR_FRAMES.M;
  return COLOR_FRAMES[cs] ?? COLOR_FRAMES.C;
}

/** Rules text as printed: without the engine's ids ("(93)") and its notes about what an effect remembers. */
export function cleanText(text: string): string {
  return text.split(/\r?\n/).map((l) => l.replace(/\s*\(\d+\)/g, '').trim())
    .filter((l, i, all) => l && !/^(Remembered|Imprinted|Chosen [a-z]+|Exiled):?/i.test(l) && !/^(Remembered|Imprinted):?$/i.test(all[i - 1] ?? '')).join(' ');
}

const effectFaces = new Map<string, Promise<string | null>>();
/** An effect's face with the picture of the card that made it (null: not an effect, or no picture to be had). */
function effectFaceUrl(card: CardState): Promise<string | null> {
  const from = card.effectOf;
  if (!from) return Promise.resolve(null);
  const key = `${keyOf(card)}|${keyOf(from)}|${card.text ?? ''}`;
  if (!effectFaces.has(key)) {
    effectFaces.set(key, (async () => {
      const url = await cardArtUrl(from);
      if (!url) return null;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = url;
      await img.decode();
      const c = drawFaceCanvas(card, img), face = c.toDataURL('image/webp', 0.92);
      // (WebKit holds a canvas's pixels until it's collected)
      c.width = c.height = 0;
      return face;
    })().catch(() => null).then((url) => {
      // (Scryfall may answer next time)
      if (!url) effectFaces.delete(key);
      return url;
    }));
  }
  return effectFaces.get(key)!;
}

/** Tokens and cards Scryfall can't find get a clean, readable stand-in face. */
const drawnFaces = new Map<string, THREE.Texture>();
function drawnFace(card: CardState): THREE.Texture {
  // (all that's drawn on it: the same face is the same texture, whoever asks)
  const key = [card.name, card.colors, card.typeLine, card.effect, card.text, card.power, card.toughness].join('|');
  const have = drawnFaces.get(key);
  if (have) return have;
  const t = new THREE.CanvasTexture(drawFaceCanvas(card));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  drawnFaces.set(key, t);
  return t;
}

function drawFaceCanvas(card: CardState, picture?: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const [light, dark] = frameColors(card.colors);
  roundRect(g, 0, 0, W, H, 26);
  g.fillStyle = '#111';
  g.fill();
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, light);
  grad.addColorStop(1, dark);
  roundRect(g, 14, 14, W - 28, H - 28, 16);
  g.fillStyle = grad;
  g.fill();
  // art window
  const art = g.createLinearGradient(0, 80, W, 380);
  art.addColorStop(0, 'rgba(255,255,255,0.25)');
  art.addColorStop(1, 'rgba(0,0,0,0.35)');
  g.fillStyle = art;
  g.fillRect(34, 84, W - 68, 300);
  // an effect has no picture: a gilt ring in its place, so the window doesn't look missing
  if (picture) {
    const s = Math.max((W - 68) / picture.width, 300 / picture.height);
    const w = (W - 68) / s, h = 300 / s;
    g.drawImage(picture, (picture.width - w) / 2, (picture.height - h) / 2, w, h, 34, 84, W - 68, 300);
  } else if (card.effect) {
    g.strokeStyle = 'rgba(245,220,154,0.75)';
    for (const [r, w] of [[104, 6], [86, 2], [38, 4]]) {
      g.lineWidth = w;
      g.beginPath();
      g.arc(W / 2, 234, r, 0, Math.PI * 2);
      g.stroke();
    }
    g.lineWidth = 3;
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      g.beginPath();
      g.moveTo(W / 2 + Math.cos(a) * 38, 234 + Math.sin(a) * 38);
      g.lineTo(W / 2 + Math.cos(a) * 86, 234 + Math.sin(a) * 86);
      g.stroke();
    }
  }
  // name bar
  g.fillStyle = 'rgba(245,240,225,0.92)';
  roundRect(g, 26, 28, W - 52, 46, 10);
  g.fill();
  g.fillStyle = '#111';
  g.font = `600 26px ${CANVAS_FONT}`;
  g.fillText(fit(g, cleanText(card.name ?? 'Card'), W - 90), 40, 60);
  // type bar
  g.fillStyle = 'rgba(245,240,225,0.92)';
  roundRect(g, 26, 394, W - 52, 40, 10);
  g.fill();
  g.fillStyle = '#111';
  g.font = `600 20px ${CANVAS_FONT}`;
  g.fillText(fit(g, card.typeLine || (card.effect ? 'Effect' : ''), W - 90), 40, 421);
  // rules text
  g.fillStyle = 'rgba(250,247,238,0.94)';
  g.fillRect(34, 444, W - 68, 190);
  g.fillStyle = '#222';
  g.font = `500 18px ${CANVAS_FONT}`;
  wrap(g, cleanText(card.text ?? ''), 46, 470, W - 92, 22, 7);
  if (card.power !== undefined && card.toughness !== undefined) {
    g.fillStyle = 'rgba(245,240,225,0.95)';
    roundRect(g, W - 128, H - 74, 100, 48, 12);
    g.fill();
    g.fillStyle = '#111';
    g.font = `700 30px ${CANVAS_FONT}`;
    g.textAlign = 'center';
    g.fillText(`${card.power}/${card.toughness}`, W - 78, H - 40);
  }
  return c;
}

export function fit(g: CanvasRenderingContext2D, text: string, max: number): string {
  let t = text;
  while (t.length > 3 && g.measureText(t).width > max) t = t.slice(0, -2);
  return t === text ? t : t + '…';
}

export function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number, maxLines: number): void {
  const words = text.split(' ');
  let line = '';
  let n = 0;
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (g.measureText(test).width > max && line) {
      g.fillText(line, x, y + n * lh);
      line = w;
      if (++n >= maxLines) return;
    } else {
      line = test;
    }
  }
  if (line) g.fillText(line, x, y + n * lh);
}

export function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
