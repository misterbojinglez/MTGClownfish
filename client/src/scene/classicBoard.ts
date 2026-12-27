import * as THREE from 'three';
import type { CardState, GameState } from '../protocol';
import { gridPanels, lowerSplit, SLOT_CAPTION, type Panel, type Rect } from './grid';
import { panelViews, seating, type PanelView } from './layout';
import { cardArtUrl } from './textures';
import type { Stage } from './stage';

/**
 * The Classic board: no place, just the game. Each player has a slab of dark glass facing you (grid.ts), lit from
 * behind by their own commander's art, thrown far out of focus, and edged in a colour taken from it. The slabs float
 * over a dark floor that catches the light their edges give off; the one whose turn it is burns brightest, a glint
 * running round its rim. A lost player's goes out: its light stutters, the picture drains away from the top, and
 * dead glass is left.
 *
 * The glass is one shader per panel, worked out from the panel's own measurements (so it holds its shape while the
 * table closes up into a duel); the words on it are a canvas drawn only when they change. The light on the floor is
 * the floor shader's (CLASSIC_MAIN, environments.ts), from uGlow.
 */

/** how far a panel's quad reaches past its glass: room for the slab's front edge */
const MARGIN = 0.6;
/** the seats' colours until their commanders' art is in, and in games without commanders */
const PLAIN = ['#39c6e8', '#6f7cff', '#4fd18b', '#f0784a'];
/** the smallest the art is squeezed to: its colours, with nothing left to make out (the shader smooths between) */
const WASH_W = 14, WASH_H = 7;

const PANEL_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const PANEL_FRAGMENT = /* glsl */ `
  uniform vec4 uRect;
  // the framed part (all of it, but on a phone, where the colour runs on to the edges of the screen), and whether it is one
  uniform vec4 uMat; uniform float uPhone;
  uniform vec4 uHeader;
  uniform vec4 uRows[3];
  uniform vec3 uLabels;
  uniform vec4 uSlots[4];
  uniform sampler2D uWash; uniform float uHasWash;
  uniform sampler2D uInk; uniform float uHasInk;
  uniform vec3 uAccent;
  uniform float uActive, uAsked, uLost, uAlpha, uTime, uSeed;
  varying vec3 vWorld;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  // how far outside a rounded rectangle (corner x, z, width, depth) a point is
  float box(vec2 p, vec4 r, float round_) {
    vec2 h = r.zw * 0.5, q = abs(p - r.xy - h) - h + round_;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - round_;
  }
  // a line of half-width w, one pixel soft whatever the distance
  float line(float d, float w) { float a = fwidth(d); return smoothstep(w + a, w - a * 0.25, abs(d)); }
  // the picture behind the glass: a cubic B-spline over its few pixels, so no pixel shows
  vec3 wash(vec2 uv) {
    vec2 size = vec2(${WASH_W}.0, ${WASH_H}.0);
    vec2 p = clamp(uv, 0.0, 1.0) * size - 0.5, f = fract(p), i = p - f;
    vec2 f2 = f * f, f3 = f2 * f;
    vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
    vec2 a = w0 + w1, b = w2 + w3;
    vec2 lo = (i - 0.5 + w1 / a + 0.0) / size, hi = (i + 1.5 + w3 / b) / size;
    return a.y * (a.x * texture2D(uWash, vec2(lo.x, lo.y)).rgb + b.x * texture2D(uWash, vec2(hi.x, lo.y)).rgb)
         + b.y * (a.x * texture2D(uWash, vec2(lo.x, hi.y)).rgb + b.x * texture2D(uWash, vec2(hi.x, hi.y)).rgb);
  }
  // how far round the rim a point is, 0..1, from the top left corner clockwise
  float round01(vec2 p) {
    vec2 q = clamp((p - uMat.xy) / uMat.zw, 0.0, 1.0);
    float w = uMat.z, h = uMat.w, s;
    vec2 e = min(q, 1.0 - q) * uMat.zw;
    if (e.y < e.x) s = q.y < 0.5 ? q.x * w : w + h + (1.0 - q.x) * w;
    else s = q.x > 0.5 ? w + q.y * h : 2.0 * w + h + (1.0 - q.y) * h;
    return s / (2.0 * (w + h));
  }

  void main() {
    vec2 p = vWorld.xz;
    float rounded = uPhone > 0.5 ? 0.0 : 1.15;
    float d = box(p, uRect, rounded);
    float aa = fwidth(d);
    float face = smoothstep(aa, -aa, d);
    // the slab's front edge, just below its face
    float side = smoothstep(aa, -aa, box(p - vec2(0.0, 0.3), uRect, rounded)) * (1.0 - face) * (1.0 - uPhone);
    if (face + side < 0.004) discard;

    vec3 V = normalize(cameraPosition - vWorld);
    vec2 uv = (p - uRect.xy) / uRect.zw;
    // going out: a stutter, then the light sinks down the panel and is gone
    float stutter = uLost <= 0.0 ? 1.0 : uLost < 0.3 ? 0.35 + 0.65 * step(0.42, hash(vec2(floor(uTime * 19.0), uSeed))) : 1.0;
    float gone = smoothstep(0.28, 0.85, uLost);
    float fall = uv.y * 0.85 + 0.1;
    float lit = stutter * (uLost <= 0.0 ? 1.0 : smoothstep(gone * 1.3 - 0.12, gone * 1.3, fall));

    // the light behind the glass, its picture lying deeper than the surface: it slides under it as the camera moves
    vec2 deep = -V.xz / max(V.y, 0.3) * 1.6 / uRect.zw;
    vec2 drift = vec2(sin(uTime * 0.11 + uSeed * 5.0 + uv.y * 2.0), cos(uTime * 0.09 + uSeed * 3.0 + uv.x * 2.4)) * vec2(0.022, 0.04);
    vec2 at = uv + deep + drift;
    vec3 plain = uAccent * (0.25 + 0.55 * smoothstep(1.1, 0.0, length((at - vec2(0.24, 0.2)) * vec2(1.1, 1.0))) + 0.25 * smoothstep(0.8, 0.0, length(at - vec2(0.85, 0.9))));
    vec3 back = uHasWash > 0.5 ? wash(vec2(at.x, 1.0 - at.y)) : plain;
    float lum = dot(back, vec3(0.2126, 0.7152, 0.0722));
    // bright art is held down and dark art lifted, so every panel sits at the same depth of dark, in its own colours
    back = mix(vec3(lum), back, 1.3) * 0.125 / (0.3 + lum);
    back = mix(back, uAccent * dot(back, vec3(0.45)), 0.38);
    back = max(back, 0.0);
    float centre = length((uv - 0.5) * vec2(1.0, 1.15));
    back *= (0.5 + 0.75 * smoothstep(0.1, 0.72, centre)) * (0.8 + 0.5 * uActive);
    vec3 col = vec3(0.0055, 0.0065, 0.0095) + back * lit;

    // the header, a shade lighter, and a hairline under it
    float head = smoothstep(aa, -aa, p.y - uHeader.y - uHeader.w);
    col += head * (uAccent * 0.006 + 0.0025) * lit;

    // the rows: shallow wells, shaded at the rim nearest the light, with a broken line round them
    float ink = 0.0;
    float dead = 1.0 - 0.7 * gone;
    for (int i = 0; i < 3; i++) {
      vec4 r = uRows[i];
      float w = box(p, r, 0.55);
      col *= 1.0 - 0.3 * smoothstep(0.12, -0.12, w);
      col *= 1.0 - 0.3 * smoothstep(-0.9, 0.0, w) * step(w, 0.0) * smoothstep(1.4, 0.0, p.y - r.y);
      if (abs(w) < 0.25) {
        vec2 q = p - r.xy;
        bool flat_ = min(q.y, r.w - q.y) < min(q.x, r.z - q.x);
        float run = flat_ ? q.x : q.y;
        float n = max(1.0, floor((flat_ ? r.z : r.w) / 0.92)), k = run / (flat_ ? r.z : r.w) * n;
        float soft = fwidth(k);
        float dash = smoothstep(0.3 + soft, 0.3 - soft, abs(fract(k) - 0.5));
        // open where the label stands on it
        float label = i == 0 ? uLabels.x : i == 1 ? uLabels.y : uLabels.z;
        float open = q.y < 0.6 ? smoothstep(0.55, 0.7, q.x) * smoothstep(label + 0.15, label, q.x - 0.9) : 0.0;
        ink = max(ink, line(w, 0.032) * dash * (1.0 - open) * 0.34);
      }
    }
    // the slots: smoked a little darker, a fine whole line round them
    for (int i = 0; i < 4; i++) {
      vec4 r = uSlots[i];
      if (r.z < 0.5) continue;
      float w = box(p, r, 0.35);
      col *= 1.0 - 0.45 * smoothstep(0.06, -0.06, w);
      ink = max(ink, line(w, 0.025) * 0.2);
    }
    vec3 pale = mix(vec3(0.72, 0.78, 0.88), uAccent, 0.18);
    col += pale * ink * dead;
    if (uHasInk > 0.5) col = mix(col, pale * 0.95, texture2D(uInk, vec2(uv.x, 1.0 - uv.y)).a * 0.86 * dead);

    // the glass itself: a wide soft lamp overhead mirrored in it as a slanting sheen, which slides as the camera does
    vec3 R = reflect(-V, vec3(0.0, 1.0, 0.0));
    float slant = dot(p, vec2(0.86, -0.5)) * 0.045 + R.z * 1.6 + uSeed * 0.35;
    float sheen = exp(-pow(sin(slant * 1.35) * 3.2, 2.0)) * 0.6 + exp(-pow(sin(slant * 1.35 + 0.42) * 9.0, 2.0)) * 0.4;
    col += vec3(0.75, 0.86, 1.0) * sheen * 0.0065 * (1.0 - 0.5 * gone);

    vec3 cutEdge = vec3(d);
    if (uPhone > 0.5) {
      // the ground round the mat lies a shade darker, and the rim is the mat's
      d = box(p, uMat, 0.62);
      aa = fwidth(d);
      col = mix(col * 0.62, col * 1.12 + uAccent * 0.004, smoothstep(aa, -aa, d));
    }
    // its bevelled rim: turned toward the lamp it is white, turned away it carries the panel's own light
    float bevel = smoothstep(-0.34, -0.02, d);
    vec2 g = vec2(dFdx(d), dFdy(d));
    vec2 n = normalize(vec2(box(p + vec2(0.02, 0.0), uMat, uPhone > 0.5 ? 0.62 : 1.15), box(p + vec2(0.0, 0.02), uMat, uPhone > 0.5 ? 0.62 : 1.15)) - d + 1e-6);
    float toward = dot(n, normalize(vec2(-0.45, -0.9)));
    col += vec3(0.85, 0.93, 1.0) * bevel * max(toward, 0.0) * 0.035;
    vec3 rimCol = mix(uAccent, vec3(1.0, 0.62, 0.16), uAsked);
    float power = (0.3 - 0.12 * uPhone + (1.0 - 0.3 * uPhone) * uActive + 0.7 * uAsked * (0.75 + 0.25 * sin(uTime * 4.0))) * lit;
    float rim = line(d + 0.07, 0.05 + 0.02 * uActive);
    // light bleeding in from the edge
    float bleed = d > 0.0 ? exp(-d * 2.6) * 0.03 * uPhone * uActive : exp(d * 1.5) * 0.028 + exp(d * 0.4) * 0.0045;
    col += rimCol * (rim * power + bleed * (0.5 + 1.5 * uActive + uAsked) * lit);
    col += mix(uAccent, vec3(1.0), 0.3) * rim * 0.05;
    // whose turn it is: a glint going round
    float go = fract(round01(p) - uTime * 0.055);
    float glint = pow(go, 26.0) + 0.6 * smoothstep(0.996, 1.0, go);
    col += (rimCol * 1.6 + 0.7) * glint * (rim + 0.12 * exp(-abs(d) * 2.6)) * uActive * lit;
    // the edge of the falling dark
    if (uLost > 0.0 && uLost < 1.0) col += (uAccent + 0.35) * exp(-abs(fall - gone * 1.3) * 60.0) * 0.9 * step(0.001, gone) * (1.0 - smoothstep(0.92, 1.0, gone));

    // the front edge, lit through from inside like cut acrylic
    vec3 cut = uAccent * (0.16 + 0.5 * uActive + 0.3 * uAsked) * stutter * (1.0 - gone) + vec3(0.012, 0.014, 0.019);
    col = mix(cut * smoothstep(0.36, 0.0, cutEdge.x), col, face);
    // (a dark so deep would band)
    col += (hash(gl_FragCoord.xy) - 0.5) * 0.0011;
    gl_FragColor = vec4(max(col, 0.0), (face + side) * uAlpha);
    #include <colorspace_fragment>
  }
`;

/** One player's glass. */
class Slab {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  readonly accent = new THREE.Color();
  readonly want = new THREE.Color();
  /** its art's own colour, before it's told apart from the others' (ClassicBoard.tellApart) */
  readonly own = new THREE.Color();
  private readonly canvas = document.createElement('canvas');
  private readonly ink: THREE.CanvasTexture;
  private inkKey = '';
  /** whose art is wanted, and which picture is in */
  private artKey: string | null = null;
  private wash: THREE.Texture | null = null;
  active = 0;
  asked = 0;
  alpha = 1;
  /** where the lower row divides, on its way to where it should */
  split: number | null = null;
  wantSplit = 0;

  constructor(readonly seed: number, private readonly changed: () => void, anisotropy: number) {
    const v4 = (n: number) => Array.from({ length: n }, () => new THREE.Vector4());
    this.ink = new THREE.CanvasTexture(this.canvas);
    this.ink.anisotropy = anisotropy;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, vertexShader: PANEL_VERTEX, fragmentShader: PANEL_FRAGMENT,
      uniforms: {
        uRect: { value: new THREE.Vector4() }, uMat: { value: new THREE.Vector4() }, uPhone: { value: 0 }, uHeader: { value: new THREE.Vector4() }, uRows: { value: v4(3) }, uLabels: { value: new THREE.Vector3() }, uSlots: { value: v4(4) },
        uWash: { value: null }, uHasWash: { value: 0 }, uInk: { value: this.ink }, uHasInk: { value: 0 }, uAccent: { value: this.accent },
        uActive: { value: 0 }, uAsked: { value: 0 }, uLost: { value: 0 }, uAlpha: { value: 1 }, uTime: { value: 0 }, uSeed: { value: seed },
      },
    }));
    // under the shadows the cards throw on it (Stage's catcher)
    this.mesh.position.y = -0.03;
    this.mesh.renderOrder = -2;
    this.mesh.frustumCulled = false;
    this.accent.set(PLAIN[seed % 4]);
    this.want.copy(this.accent);
    this.own.copy(this.accent);
  }

  /** Lies where the panel does. */
  place(panel: Panel, lands: Rect, other: Rect): void {
    const u = this.mesh.material.uniforms;
    const put = (v: THREE.Vector4, r: Rect) => v.set(r.x, r.z, r.w, r.h);
    const r = panel.phone?.bleed ?? panel.rect;
    put(u.uRect.value, r);
    put(u.uMat.value, panel.phone?.mat ?? r);
    u.uPhone.value = panel.phone ? 1 : 0;
    put(u.uHeader.value, panel.header);
    // (a phone's board has no wells: its tiles wrap where they like)
    if (panel.phone) (u.uRows.value as THREE.Vector4[]).forEach((v) => v.set(1e4, 1e4, 1, 1));
    else [panel.creatures, lands, other].forEach((row, i) => put(u.uRows.value[i], row));
    panel.slots.forEach((s, i) => put(u.uSlots.value[i], panel.phone ? { x: 0, z: 0, w: 0, h: 0 } : s));
    this.mesh.position.x = r.x + r.w / 2;
    this.mesh.position.z = r.z + r.h / 2;
    this.mesh.scale.set(r.w + MARGIN * 2, 1, r.h + MARGIN * 2);
  }

  /** The words on it: each row's name and how many lie there, each slot's. Drawn again only when one changes. */
  write(panel: Panel, lands: Rect, other: Rect, counts: { creatures: number; lands: number; other: number }, piles: number[], planeswalkers: boolean): void {
    // (a phone's has none: what there is to say is on the page)
    if (panel.phone) return;
    const f = (r: Rect) => `${r.x.toFixed(1)},${r.z.toFixed(1)},${r.w.toFixed(1)},${r.h.toFixed(1)}`;
    const key = [f(panel.rect), f(lands), f(other), f(panel.slots[0]), f(panel.slots[3]), counts.creatures, counts.lands, counts.other, ...piles, planeswalkers].join('|');
    if (key === this.inkKey) return;
    this.inkKey = key;
    const { rect } = panel;
    const k = rect.w > 60 ? 36 : 44; // pixels a table unit
    const w = Math.round(rect.w * k), h = Math.round(rect.h * k);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.ink.dispose();
    }
    const g = this.canvas.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    g.setTransform(k, 0, 0, k, -rect.x * k, -rect.z * k);
    g.textBaseline = 'middle';
    const spaced = g as CanvasRenderingContext2D & { letterSpacing: string };
    /** a row's name standing on its top line, its count in a pill after it: how wide the two are */
    const label = (r: Rect, long: string, short: string, n: number): number => {
      g.font = `500 0.6px ${LABEL_FONT}`;
      spaced.letterSpacing = '0.13px';
      const pill = Math.max(1.05, 0.6 + String(n).length * 0.38);
      const text = g.measureText(long).width + pill + 2.4 < r.w ? long : short;
      const x = r.x + 0.9, tw = g.measureText(text).width;
      g.fillStyle = 'rgba(255,255,255,0.62)';
      g.fillText(text, x, r.z + 0.04);
      const px = x + tw + 0.22;
      g.fillStyle = 'rgba(255,255,255,0.16)';
      g.beginPath();
      g.roundRect(px, r.z - 0.42, pill, 0.84, 0.42);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.95)';
      g.font = `600 0.62px ${LABEL_FONT}`;
      spaced.letterSpacing = '0px';
      g.textAlign = 'center';
      g.fillText(String(n), px + pill / 2, r.z + 0.05);
      g.textAlign = 'left';
      return tw + 0.22 + pill;
    };
    const u = this.mesh.material.uniforms;
    u.uLabels.value.set(
      label(panel.creatures, planeswalkers ? 'CREATURES & PLANESWALKERS' : 'CREATURES', 'CREATURES', counts.creatures),
      label(lands, 'LANDS', 'LANDS', counts.lands),
      label(other, 'ARTIFACTS & ENCHANTMENTS', other.w > 14 ? 'ARTIFACTS & ENCH.' : 'ARTIFACTS', counts.other),
    );
    panel.slots.forEach((s, i) => {
      if (s.w < 1) return;
      const name = ['DECK', 'GRAVE', 'EXILE', 'CMDR'][i], y = s.z + SLOT_CAPTION / 2 + 0.07;
      const size = s.w > 4 ? 0.62 : 0.59;
      g.font = `600 ${size}px ${LABEL_FONT}`;
      spaced.letterSpacing = '0.05px';
      g.fillStyle = 'rgba(255,255,255,0.62)';
      g.fillText(name, s.x + 0.24, y);
      if (i === 3) return;
      g.font = `700 ${size + 0.06}px ${LABEL_FONT}`;
      spaced.letterSpacing = '0px';
      g.textAlign = 'right';
      g.fillStyle = 'rgba(255,255,255,0.98)';
      g.fillText(String(piles[i]), s.x + s.w - 0.24, y);
      g.textAlign = 'left';
    });
    this.ink.needsUpdate = true;
    u.uHasInk.value = 1;
  }

  /** The light behind it: this player's commanders' art (two partners', side by side), or plain light. */
  show(cards: CardState[]): void {
    const key = cards.map((c) => `${c.id}:${c.name}`).join('|');
    if (key === this.artKey) return;
    this.artKey = key;
    if (!cards.length) return this.bare();
    void Promise.all(cards.slice(0, 2).map(async (c) => {
      const url = await cardArtUrl(c).catch(() => null);
      return url ? new THREE.ImageLoader().loadAsync(url).catch(() => null) : null;
    })).then((found) => {
      const art = found.filter((i): i is HTMLImageElement => !!i);
      // (another player's by now, or none of it to be had)
      if (this.artKey !== key || !art.length) return;
      const { texture, accent } = squeeze(art);
      this.wash?.dispose();
      this.wash = texture;
      this.mesh.material.uniforms.uWash.value = texture;
      this.mesh.material.uniforms.uHasWash.value = 1;
      this.own.copy(accent);
      this.changed();
    });
  }

  private bare(): void {
    this.mesh.material.uniforms.uHasWash.value = 0;
    this.own.set(PLAIN[this.seed % 4]);
    this.changed();
  }
}

const LABEL_FONT = "'Avenir Next', 'Segoe UI', system-ui, sans-serif";

/**
 * Art squeezed to a handful of pixels, halving as it goes so each keeps the whole of what it covers, and the colour to
 * edge the panel in: the hue most of its strong colours share, always as bright and as clear.
 */
function squeeze(art: HTMLImageElement[]): { texture: THREE.Texture; accent: THREE.Color } {
  let w = WASH_W * 16, h = WASH_H * 16;
  let from = document.createElement('canvas');
  from.width = w;
  from.height = h;
  const g0 = from.getContext('2d')!;
  art.forEach((img, i) => {
    const cw = w / art.length;
    // filled to cover, a little above its middle (where faces are)
    const s = Math.max(cw / img.width, h / img.height), sw = cw / s, sh = h / s;
    g0.drawImage(img, (img.width - sw) / 2, (img.height - sh) * 0.35, sw, sh, i * cw, 0, cw, h);
  });
  while (w > WASH_W) {
    const to = document.createElement('canvas');
    to.width = w /= 2;
    to.height = h /= 2;
    const g = to.getContext('2d', { willReadFrequently: true })!;
    g.imageSmoothingEnabled = true;
    g.drawImage(from, 0, 0, w, h);
    from = to;
  }
  const px = from.getContext('2d')!.getImageData(0, 0, w, h).data;
  // the hues, each pixel's by how strong its colour is, round a wheel of 24; the best three neighbours win
  const wheel = new Array<number>(24).fill(0);
  const c = new THREE.Color(), hsl = { h: 0, s: 0, l: 0 };
  let total = 0;
  for (let i = 0; i < px.length; i += 4) {
    c.setRGB(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255).getHSL(hsl, THREE.LinearSRGBColorSpace);
    const strength = hsl.s * (1 - Math.abs(hsl.l * 2 - 1));
    wheel[Math.floor(hsl.h * 24) % 24] += strength * strength;
    total += strength;
  }
  const sum = (i: number) => wheel[(i + 23) % 24] * 0.7 + wheel[i] + wheel[(i + 1) % 24] * 0.7;
  let best = 0;
  for (let i = 1; i < 24; i++) if (sum(i) > sum(best)) best = i;
  const [a, b, d] = [wheel[(best + 23) % 24], wheel[best], wheel[(best + 1) % 24]];
  const hue = (best + 0.5 + (d - a) / Math.max(1e-6, a + b + d) + 24) / 24;
  // (art with next to no colour in it: a cool silver)
  const grey = total / (px.length / 4) < 0.05;
  const accent = new THREE.Color().setHSL(hue % 1, grey ? 0.18 : 0.78, grey ? 0.68 : 0.58, THREE.SRGBColorSpace);
  const texture = new THREE.CanvasTexture(from);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  return { texture, accent };
}

export class ClassicBoard {
  private readonly group = new THREE.Group();
  private readonly slabs = new Map<number, Slab>();
  /** the panels shown behind the menus, before there's a game */
  private readonly empty = [new Slab(0, () => {}, 1), new Slab(1, () => {}, 1)];
  private views: PanelView[] = [];
  private shown = false;
  private readonly asked = new Set<number>();
  /** each player's commanders as last seen (one shuffled into a library has no card to look at) */
  private readonly commanders = new Map<string, CardState>();

  constructor(private readonly stage: Stage) {
    this.group.visible = false;
    stage.scene.add(this.group);
    const [mine, theirs] = gridPanels(2);
    [mine, theirs].forEach((panel, i) => {
      const { lands, other } = lowerSplit(panel, i === 0, 0, 0);
      this.empty[i].place(panel, lands, other);
      this.empty[i].active = i === 0 ? 1 : 0;
      this.group.add(this.empty[i].mesh);
    });
    stage.onTick((dt, t) => this.shown && this.tick(dt, t));
  }

  setActive(on: boolean): void {
    this.shown = on;
    this.group.visible = on;
  }

  /** The colour a player's panel is edged in, as CSS (the HUD's bars take it), or null before they have one. */
  accentOf(pid: number): string | null {
    const s = this.slabs.get(pid);
    return s ? `#${s.want.getHexString()}` : null;
  }

  /** Players you may pick, or are attacking: their panels' edges turn amber. */
  ask(pids: Iterable<number>): void {
    this.asked.clear();
    for (const p of pids) this.asked.add(p);
  }

  /** A new game: nobody's panels yet. */
  clear(): void {
    for (const s of this.slabs.values()) {
      s.mesh.removeFromParent();
      s.mesh.geometry.dispose();
      s.mesh.material.dispose();
    }
    this.slabs.clear();
    this.commanders.clear();
    this.views = [];
  }

  /** The table as it stands: called with every change to it, and every frame while the seats move. */
  sync(state: GameState | null, localId: number): void {
    if (!this.shown || !seating.grid || !state) return;
    const before = this.views.length;
    this.views = panelViews(state, localId);
    const seats = state.players.length;
    const at = state.players.findIndex((p) => p.id === localId);
    for (const v of this.views) {
      const { player, panel } = v;
      let slab = this.slabs.get(player.id);
      if (!slab) {
        const seat = (state.players.findIndex((p) => p.id === player.id) - at + seats) % seats;
        slab = new Slab(seat, () => this.tellApart(), Math.min(8, this.stage.renderer.capabilities.getMaxAnisotropy()));
        this.slabs.set(player.id, slab);
        this.group.add(slab.mesh);
      }
      slab.wantSplit = v.lands.w / panel.lower.w;
      slab.split ??= slab.wantSplit;
      this.settle(slab, v);
      slab.show(this.commandersOf(state, v));
    }
    if (before !== this.views.length) for (const [pid, s] of this.slabs) s.mesh.visible = this.views.some((v) => v.player.id === pid);
  }

  /**
   * Each panel in a colour of its own: where two players' art shares one, the later seat's moves round the wheel to the
   * nearest that's clear of the rest. (Greys keep theirs: they're told apart by having none.)
   */
  private tellApart(): void {
    const taken: number[] = [], hsl = { h: 0, s: 0, l: 0 };
    for (const slab of [...this.slabs.values()].sort((a, b) => a.seed - b.seed)) {
      slab.own.getHSL(hsl, THREE.SRGBColorSpace);
      if (hsl.s < 0.3) {
        slab.want.copy(slab.own);
        continue;
      }
      const clear = (h: number) => taken.every((t) => Math.abs(((h - t + 1.5) % 1) - 0.5) >= 0.14);
      let hue = hsl.h;
      for (let i = 1; i < 50 && !clear(hue); i++) hue = (hsl.h + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.02 + 1) % 1;
      taken.push(hue);
      slab.want.setHSL(hue, hsl.s, hsl.l, THREE.SRGBColorSpace);
    }
    this.stage.wake();
  }

  private commandersOf(state: GameState, v: PanelView): CardState[] {
    const pid = v.player.id;
    const ids = v.player.commanders?.length ? v.player.commanders : Object.values(state.cards).filter((c) => c.commander && c.owner === pid).map((c) => c.id);
    return ids.slice(0, 2).flatMap((id) => {
      const key = `${pid}:${id}`, now = state.cards[id];
      if (now?.name && now.visible) this.commanders.has(key) || this.commanders.set(key, now);
      const known = this.commanders.get(key);
      return known ? [known] : [];
    });
  }

  /** A panel's glass where it lies this moment, its lower row divided as far as it has got. */
  private settle(slab: Slab, v: PanelView): void {
    const { lower } = v.panel, gap = lower.w - v.lands.w - v.other.w;
    const w = lower.w * (slab.split ?? slab.wantSplit);
    const lands = { ...lower, w }, other = { ...lower, x: lower.x + w + gap, w: lower.w - w - gap };
    slab.place(v.panel, lands, other);
    slab.write(v.panel, lands, other, v.counts, v.piles, v.planeswalkers);
  }

  private tick(dt: number, t: number): void {
    const inGame = this.views.length > 0;
    for (const e of this.empty) e.mesh.visible = !inGame;
    const ease = 1 - Math.exp(-dt * 5);
    const glow = this.stage.lifeUniforms.uGlow.value as THREE.Vector4[];
    const lost = this.stage.matLost();
    const leaving = seating.morph;
    for (const g of glow) g.set(0, 0, 0, 0);
    const step = (slab: Slab, i: number, active: number, asked: number, out: number, alpha: number) => {
      slab.active += (active - slab.active) * ease;
      slab.asked += (asked - slab.asked) * ease;
      slab.accent.lerp(slab.want, ease * 0.6);
      const u = slab.mesh.material.uniforms;
      u.uActive.value = slab.active;
      u.uAsked.value = slab.asked;
      u.uLost.value = out;
      u.uAlpha.value = alpha;
      u.uTime.value = t;
      const a = slab.accent, amber = slab.asked;
      glow[i]?.set(a.r + (1 - a.r) * amber, a.g + (0.62 - a.g) * amber, a.b + (0.16 - a.b) * amber, (0.16 + slab.active * 0.75 + 0.45 * amber) * alpha * (1 - Math.min(1, out * 1.4)));
    };
    if (!inGame) return this.empty.forEach((e, i) => step(e, i, i === 0 ? 1 : 0, 0, 0, 1));
    this.views.forEach((v, i) => {
      const slab = this.slabs.get(v.player.id);
      if (!slab) return;
      if (slab.split != null && Math.abs(slab.split - slab.wantSplit) > 1e-4) {
        slab.split += (slab.wantSplit - slab.split) * (1 - Math.exp(-dt * 9));
        if (Math.abs(slab.split - slab.wantSplit) < 2e-3) slab.split = slab.wantSplit;
        this.settle(slab, v);
      }
      const going = leaving?.leaving.has(v.player.id) ? Math.max(0, 1 - leaving.t * 2.5) : 1;
      slab.mesh.renderOrder = going < 1 ? -3 : -2;
      step(slab, i, v.player.id === this.turn && !v.player.lost ? 1 : 0, this.asked.has(v.player.id) ? 1 : 0, lost[i] ?? 0, going);
    });
  }

  /** whose turn it is */
  turn: number | null = null;
}
