import { cardArtUrl, keptArt, type KeptArt } from '../scene/textures';
import type { CardState } from '../protocol';
import { settings } from '../settings';
import { phone } from '../scene/phone';

/**
 * The background of the menus, from the start screen through setting up a game or waiting in a lobby: two paintings from the cards kept on this machine, one either side, running into each
 * other behind the menu. They drift, and every few seconds one of them melts into another that goes with the one beside
 * it. An art crop is only some 600 pixels wide, so each is first repainted larger in strokes (a Kuwahara filter, once,
 * a strip a frame): at the size of a window it reads as paint instead of blur.
 *
 * On a phone there's no room for two side by side: one painting hangs across the top, fading out above the buttons.
 *
 * Behind the fuller screens it is dimmer, and out of focus across the middle. It has a small WebGL context of its own,
 * there only from show() to hide().
 */

/** how long a painting stands before one of the two changes, and how long the change takes (s) */
const HOLD = 7.5;
const MELT = 4.2;
/** the scroll to the left, both sides as one: window heights a second, for how long (s; then it eases to rest), and where it starts */
const SCROLL = 0.014;
const SCROLL_FOR = 27;
const SCROLL_FROM = 0.19;
/** a repainted art's width, and the strips it's painted in */
const PAINT_W = 1536;
const STRIPS = 10;
/** where each side's painting has its middle, across the window */
const CENTRE = [0.225, 0.775];
/** a phone's one painting: how high it is, in window heights (the shader's fade ends above its foot) */
const HUNG = 0.68;
/** on a machine with nothing kept yet (a first run), these are fetched, and kept from then on */
const STARTERS = ['Atraxa, Praetors\' Voice', 'The Ur-Dragon', 'Meren of Clan Nel Toth', 'Edgar Markov', 'Breya, Etherium Shaper', 'Krenko, Mob Boss', 'Sol Ring', 'Command Tower', 'Lathril, Blade of the Elves', 'Muldrotha, the Gravetide', 'Talrand, Sky Summoner', 'Gishath, Sun\'s Avatar'];

const VERTEX = `#version 300 es
in vec2 p; out vec2 vUv;
void main() { vUv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

/** Each pixel takes the average of whichever neighbouring sector is the most even: flat strokes with clean edges. */
const PAINT = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uSrc;
void main() {
  vec2 px = 1.0 / vec2(textureSize(uSrc, 0));
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  vec4 m[8]; vec3 s[8]; vec2 d[8];
  for (int k = 0; k < 8; k++) { m[k] = vec4(0.0); s[k] = vec3(0.0); float a = float(k) * 0.7853982; d[k] = vec2(cos(a), sin(a)); }
  for (int y = -5; y <= 5; y++) for (int x = -5; x <= 5; x++) {
    vec2 v = vec2(x, y) / 5.0;
    float r = dot(v, v);
    if (r > 1.05) continue;
    vec3 c = texture(uSrc, uv + v * px * 3.1).rgb;
    float g = exp(-2.2 * r);
    for (int k = 0; k < 8; k++) {
      float along = dot(v, d[k]), across = dot(v, vec2(-d[k].y, d[k].x));
      float w = max(0.0, along + 0.12 - 1.1 * across * across);
      w *= w * g;
      m[k] += vec4(c, 1.0) * w; s[k] += c * c * w;
    }
  }
  vec4 sum = vec4(0.0);
  for (int k = 0; k < 8; k++) {
    vec3 mean = m[k].rgb / m[k].w, var_ = abs(s[k] / m[k].w - mean * mean);
    float w = 1.0 / (1.0 + pow(900.0 * (var_.r + var_.g + var_.b), 3.2));
    sum += vec4(mean, 1.0) * w;
  }
  // (a little of the picture as it was, for its finest marks)
  o = vec4(mix(sum.rgb / max(sum.w, 1e-9), texture(uSrc, uv).rgb, 0.28), 1.0);
}`;

const SHOW = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uA0, uB0, uA1, uB1;
/** for each painting: its size in window heights, and how far its middle is moved */
uniform vec4 uPlaceA[2], uPlaceB[2];
uniform vec2 uMelt, uCentre, uGainA, uGainB, uPointer;
uniform float uAspect, uTime, uFlow, uDeep, uOne;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= 0.5; } return v / 0.9375; }
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 art(sampler2D t, vec4 place, float gain, vec2 q, float lod) { return textureLod(t, (q - place.zw) / place.xy + 0.5, lod).rgb * gain; }

/** One side: its painting, and the next coming through it like wet paint, the light parts first. */
vec3 side(sampler2D a, sampler2D b, vec4 pa, vec4 pb, float ga, float gb, vec2 q, float m, float lod, float seed) {
  if (m <= 0.0) return art(a, pa, ga, q, lod);
  vec2 w = vec2(fbm(q * 1.7 + seed + uTime * 0.03), fbm(q * 1.7 + seed + 31.7 - uTime * 0.03)) - 0.5;
  float swell = sin(m * 3.14159) * uFlow;
  vec3 was = art(a, pa, ga, q + w * 0.34 * m * uFlow, lod + swell * 1.5);
  vec3 is = art(b, pb, gb, q - w * 0.34 * (1.0 - m) * uFlow, lod + swell * 1.5);
  float order = mix(0.5, clamp(0.5 + (fbm(q * 1.25 + w * 1.6 + seed * 1.7) - 0.5) * 1.7 - (lum(art(b, pb, gb, q, 4.0)) - 0.35) * 0.45, 0.0, 1.0), uFlow);
  float soft = mix(1.0, 0.36, uFlow);
  float t = smoothstep(order - soft * 0.5, order + soft * 0.5, m * (1.0 + soft) - soft * 0.5);
  // where they meet, light builds on light, as in a double exposure
  vec3 both = 1.0 - (1.0 - was * 0.82) * (1.0 - is * 0.82);
  return mix(mix(was, is, t), both, t * (1.0 - t) * 1.5 * uFlow);
}

void main() {
  vec2 uv = vUv;
  vec2 q = vec2(uv.x * uAspect, uv.y - 0.5);
  if (uOne > 0.5) {
    vec3 c = side(uA0, uB0, uPlaceA[0], uPlaceB[0], uGainA.x, uGainB.x, q - vec2(0.5 * uAspect, 0.0) - uPointer * 0.010, uMelt.x, uDeep * 3.2, 3.1);
    float g = lum(c);
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);
    c *= mix(vec3(0.9, 0.96, 1.08), vec3(1.05, 1.0, 0.93), smoothstep(0.1, 0.7, g));
    c *= mix(1.0, 0.34, uDeep);
    // the clock and the painting's name stand at its top, the logo where it has faded away
    c *= 1.0 - 0.5 * smoothstep(0.84, 1.0, uv.y);
    c = mix(vec3(0.043, 0.051, 0.071), c, smoothstep(0.36, 0.64, uv.y + (fbm(vec2(q.x * 3.0, uTime * 0.03)) - 0.5) * 0.07));
    o = vec4(c + (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 160.0, 1.0);
    return;
  }
  // the middle, behind the menu: out of focus and dim
  vec2 c = (uv - vec2(0.5, 0.47)) * vec2(1.0, 0.86);
  float hush = 1.0 - smoothstep(0.1, 0.36, length(c * vec2(1.0, 0.62)));
  // (a fuller screen: the whole column it stands in)
  hush = mix(hush, 1.0 - smoothstep(0.2, 0.46, abs(uv.x - 0.5)), uDeep);
  float lod = hush * 3.6;
  vec3 l = side(uA0, uB0, uPlaceA[0], uPlaceB[0], uGainA.x, uGainB.x, q - vec2(uCentre.x * uAspect, 0.0) - uPointer * 0.010, uMelt.x, lod, 3.1);
  vec3 r = side(uA1, uB1, uPlaceA[1], uPlaceB[1], uGainA.y, uGainB.y, q - vec2(uCentre.y * uAspect, 0.0) - uPointer * 0.016, uMelt.y, lod, 11.9);
  // the seam wanders, slowly, and each picture's lights reach a little into the other's darks
  float wander = (fbm(vec2(q.x * 1.1, q.y * 1.6) + vec2(0.0, uTime * 0.022)) - 0.5) * 0.3;
  float x = uv.x + wander + (lum(l) - lum(r)) * 0.09;
  vec3 col = mix(l, r, smoothstep(0.37, 0.63, x));

  // graded together: one depth of shadow, highlights a touch warm, the whole held down so the menu leads
  float y = lum(col);
  col = mix(vec3(y), col, 0.94);
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.45);
  col *= mix(vec3(0.86, 0.95, 1.12), vec3(1.06, 1.0, 0.91), smoothstep(0.1, 0.7, y));
  col *= 0.86 + 0.24 * fbm(q * 0.9 + vec2(uTime * 0.035, -uTime * 0.02));
  col *= mix(0.8, 0.62, uDeep) * (1.0 - 0.7 * hush);
  vec2 e = abs(uv - 0.5) * 2.0;
  col *= 1.0 - 0.55 * smoothstep(0.55, 1.25, length(e * vec2(0.86, 0.9)));
  col *= 1.0 - 0.62 * smoothstep(0.24, 0.0, uv.y);
  col *= 1.0 - 0.3 * smoothstep(0.88, 1.0, uv.y);
  col = max(col, 0.0) + vec3(0.012, 0.013, 0.02);
  o = vec4(col + (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) / 160.0, 1.0);
}`;

interface Painting {
  art: KeptArt;
  texture: WebGLTexture;
  aspect: number;
  /** brings light and dark pictures to the same depth */
  gain: number;
  /** its strongest colour, as a point on the colour wheel (its length how strong) */
  hue: [number, number];
  light: number;
  born: number;
}

interface Sketch { art: KeptArt; image: ImageBitmap; gain: number; hue: [number, number]; light: number }

/** A picture decoded and measured; null if it can't be had, or has too little colour in it to be a painting. */
async function sketch(art: KeptArt): Promise<Sketch | null> {
  const blob = await art.load().catch(() => null);
  const image = blob && (await createImageBitmap(blob).catch(() => null));
  if (!image || image.width < 400 || image.width < image.height * 1.05) return image?.close(), null;
  const g = new OffscreenCanvas(24, 18).getContext('2d', { willReadFrequently: true })!;
  g.drawImage(image, 0, 0, 24, 18);
  const px = g.getImageData(0, 0, 24, 18).data;
  let light = 0, a = 0, b = 0, chroma = 0;
  const n = px.length / 4;
  for (let i = 0; i < px.length; i += 4) {
    const [r, gr, bl] = [px[i] / 255, px[i + 1] / 255, px[i + 2] / 255];
    light += (0.299 * r + 0.587 * gr + 0.114 * bl) / n;
    a += (r - 0.5 * (gr + bl)) / n;
    b += (0.866 * (gr - bl)) / n;
    chroma += (Math.max(r, gr, bl) - Math.min(r, gr, bl)) / n;
  }
  if (chroma < 0.07 || light > 0.72) return image.close(), null;
  return { art, image, light, hue: [a, b], gain: Math.min(1.5, Math.max(0.62, 0.36 / light)) };
}

/** How badly two pictures sit side by side: their colours pulling apart, one bright and the other dark. */
function clash(a: { hue: [number, number]; light: number }, b: { hue: [number, number]; light: number }): number {
  return Math.hypot(a.hue[0] - b.hue[0], a.hue[1] - b.hue[1]) + Math.abs(a.light - b.light) * 0.4;
}

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export class MenuArt {
  private readonly root = document.createElement('div');
  private view: Gallery | null = null;
  /** true while it hides the table behind it completely (the stage hardly draws then) */
  onCover: (covered: boolean) => void = () => {};

  constructor(before: HTMLElement) {
    this.root.className = 'menu-art';
    before.before(this.root);
  }

  /** Fades away, for the battlefield: a game is starting. */
  hide(): void {
    this.view?.leave();
  }

  /** Behind the menus, from now until hide(). */
  show(): void {
    if (this.view && !this.view.over && !this.view.leaving) return;
    this.view?.free();
    this.root.replaceChildren();
    this.root.classList.add('show');
    document.body.classList.add('menu-art-on');
    const view = new Gallery(this.root, (seen) => {
      if (this.view === view) this.onCover(seen);
    });
    this.view = view;
    void view.run().catch((e) => (console.warn('[menu art]', e), false)).then(() => {
      if (this.view !== view) return;
      // (nothing to show, or no way to: the battlefield behind the menus)
      document.body.classList.remove('menu-art-on');
      this.onCover(false);
      this.root.classList.remove('show');
      view.over = true;
      setTimeout(() => {
        view.free();
        if (this.view === view) {
          this.view = null;
          this.root.replaceChildren();
        }
      }, 900);
    });
  }
}

class Gallery {
  over = false;
  leaving = false;
  /** 0 behind the start screen, 1 behind the fuller ones */
  private deep = 0;
  private readonly canvas = document.createElement('canvas');
  private readonly credits = [0, 1].map((i) => Object.assign(document.createElement('div'), { className: `menu-art-credit ${i ? 'right' : 'left'}` }));
  private gl: WebGL2RenderingContext | null = null;
  private paint!: WebGLProgram;
  private showing!: WebGLProgram;
  private readonly at = new Map<string, WebGLUniformLocation | null>();
  private readonly fbo: { f: WebGLFramebuffer | null } = { f: null };
  private freed = false;
  private readonly pointer = { x: 0, y: 0, toX: 0, toY: 0 };
  private readonly onPointer = (e: PointerEvent) => {
    this.pointer.toX = (e.clientX / innerWidth - 0.5) * 2;
    this.pointer.toY = (0.5 - e.clientY / innerHeight) * 2;
  };

  constructor(private readonly root: HTMLElement, private readonly seen: (covers: boolean) => void) {}

  leave(): void {
    this.leaving = true;
  }

  private get present(): boolean {
    return !this.freed && !this.leaving;
  }

  /** Shows the paintings until told to leave. False if there was nothing to show. */
  async run(): Promise<boolean> {
    if (!this.start()) return false;
    let source = await pictures();
    const pool: Sketch[] = [];
    let dry = false;
    /** a few pictures ahead, so there's a choice of what goes with what */
    const fill = async (n: number) => {
      // (many in a row that can't be had: no network, and it's no use going round and round)
      for (let missed = 0; pool.length < n && !dry && missed < 40 && !this.freed; ) {
        const art = await source();
        if (!art) dry = true;
        else {
          const s = await sketch(art);
          missed = s ? 0 : missed + 1;
          if (s) pool.push(s);
        }
      }
    };
    await fill(2);
    if (pool.length < 2 && this.present) {
      source = await pictures(true);
      dry = false;
      await fill(2);
    }
    if (pool.length < 2) return pool.forEach((s) => s.image.close()), this.present ? false : true;
    const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
    const pick = (beside: Painting | Sketch | null): Sketch => {
      let best = 0;
      if (beside) pool.forEach((s, i) => { if (clash(s, beside) < clash(pool[best], beside)) best = i; });
      return pool.splice(best, 1)[0];
    };
    const t0 = performance.now();
    const now = () => (performance.now() - t0) / 1000;
    const first = pick(null);
    const sides: [Painting, Painting] = [await this.repaint(first, now, null), await this.repaint(pick(first), now, null)];
    if (!this.present) return true;
    let filling = fill(7);
    sides.forEach((s, i) => (i === 0 || !phone.on) && this.credit(i, s.art));
    this.canvas.classList.add('show');
    addEventListener('pointermove', this.onPointer, { passive: true });
    setTimeout(() => this.present && this.seen(true), 1500);

    let next = null as Painting | null;
    let turn = phone.on ? 0 : 1, changeAt = HOLD, painting = false, from = 0, last = 0, credited = false;
    while (this.present && !this.gl!.isContextLost()) {
      const ms = await frame();
      // slow as it all is, 30 frames a second are plenty, but for the change itself (and at the full rate if asked for)
      const melting = !!next && from > 0;
      const gap = settings.frameRate === 'max' ? 0 : melting && settings.frameRate !== '30' ? 1000 / 60 : 1000 / 30;
      if (ms - last < gap - 3) continue;
      const dt = Math.min(0.1, (ms - last) / 1000);
      last = ms;
      const t = now();
      const { pointer: p } = this;
      p.x += (p.toX - p.x) * (1 - Math.exp(-dt * 2.2));
      p.y += (p.toY - p.y) * (1 - Math.exp(-dt * 2.2));
      const start = !!document.querySelector('.overlay.start:not(.leaving)');
      this.deep += ((start ? 0 : 1) - this.deep) * (1 - Math.exp(-dt * 4));
      this.root.classList.toggle('deep', !start);
      // the next one is painted while the two stand
      if (!next && !painting && t > changeAt - 3 && pool.length) {
        painting = true;
        const s = pick(sides[1 - turn]);
        void this.repaint(s, now, frame).then((n) => {
          next = n;
          painting = false;
        });
        filling = filling.then(() => fill(7));
      }
      let m = 0;
      if (next && t >= changeAt) {
        if (!from) {
          from = t;
          next.born = t;
          this.credit(turn, null);
          credited = false;
        }
        const k = Math.min(1, (t - from) / (still() ? 1.6 : MELT));
        m = k * k * (3 - 2 * k);
        if (k > 0.55 && !credited) {
          credited = true;
          this.credit(turn, next.art);
        }
        if (k >= 1) {
          this.gl!.deleteTexture(sides[turn].texture);
          sides[turn] = next;
          next = null;
          from = 0;
          m = 0;
          if (!phone.on) turn = 1 - turn;
          changeAt = t + HOLD;
        }
      }
      this.draw(sides, next, turn, m, t);
    }
    pool.forEach((s) => s.image.close());
    return !this.gl!.isContextLost();
  }

  private start(): boolean {
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
    if (!gl) return false;
    this.gl = gl;
    this.root.append(this.canvas, ...this.credits);
    const program = (fragment: string) => {
      const p = gl.createProgram()!;
      for (const [type, src] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        gl.attachShader(p, s);
        gl.deleteShader(s);
      }
      gl.bindAttribLocation(p, 0, 'p');
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`menu art: ${gl.getProgramInfoLog(p)} ${gl.getAttachedShaders(p)?.map((s) => gl.getShaderInfoLog(s))}`);
      return p;
    };
    this.paint = program(PAINT);
    this.showing = program(SHOW);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.fbo.f = gl.createFramebuffer();
    return true;
  }

  /** The picture painted again, larger: all at once, or (given a frame to wait for) a strip at a time. */
  private async repaint(s: Sketch, now: () => number, frame: (() => Promise<number>) | null): Promise<Painting> {
    const gl = this.gl!;
    const texture = (wrap: number) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      return t;
    };
    gl.activeTexture(gl.TEXTURE0);
    const src = texture(gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, s.image);
    const aspect = s.image.width / s.image.height, w = PAINT_W, h = Math.round(PAINT_W / aspect);
    s.image.close();
    const out = texture(gl.MIRRORED_REPEAT);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.RGBA8, w, h);
    for (let i = 0; i < STRIPS && !this.freed; i++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo.f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
      gl.viewport(0, 0, w, h);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, Math.floor((h * i) / STRIPS), w, Math.ceil(h / STRIPS) + 1);
      gl.useProgram(this.paint);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, src);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (frame) await frame();
    }
    gl.deleteTexture(src);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, out);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    return { art: s.art, texture: out, aspect, gain: s.gain, hue: s.hue, light: s.light, born: now() };
  }

  private draw(sides: [Painting, Painting], next: Painting | null, turn: number, melt: number, t: number): void {
    const gl = this.gl!;
    const ratio = Math.min(devicePixelRatio, 1.5);
    const w = Math.round(this.canvas.clientWidth * ratio), h = Math.round(this.canvas.clientHeight * ratio);
    if (!w || !h) return;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const aspect = w / h;
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.showing);
    const u = (name: string) => {
      if (!this.at.has(name)) this.at.set(name, gl.getUniformLocation(this.showing, name));
      return this.at.get(name)!;
    };
    // filling its side, past the seam's furthest wandering, scrolling left and coming slowly closer
    const place = (p: Painting): number[] => {
      const age = still() ? 0 : t - p.born;
      if (phone.on) {
        const size = Math.max(HUNG, (aspect * 1.12) / p.aspect) * (1.02 + 0.05 * (1 - Math.exp(-age / 22)));
        // (to the left as far as it has picture for)
        const room = Math.max(0, (p.aspect * size - aspect) / 2 - 0.01);
        return [p.aspect * size, size, still() ? 0 : room * 0.8 * Math.cos(Math.min(1, age / 40) * Math.PI), 0.5 - size / 2];
      }
      const far = Math.max(CENTRE[0], 0.68 - CENTRE[0]) * aspect + 0.05;
      const size = Math.max(1.05, (far * 2) / p.aspect) * (1.03 + 0.05 * (1 - Math.exp(-age / 22)));
      const over = Math.max(0, age - SCROLL_FOR);
      const slide = still() ? 0 : SCROLL_FROM - SCROLL * (Math.min(age, SCROLL_FOR) + 6 * (1 - Math.exp(-over / 6)));
      // (hung from its top edge: heads are near it)
      return [p.aspect * size, size, slide, -(size - 1) * 0.46];
    };
    const b = [0, 1].map((i) => (next && i === turn ? next : sides[i]));
    [sides[0], b[0], sides[1], b[1]].forEach((p, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, p.texture);
      gl.uniform1i(u(['uA0', 'uB0', 'uA1', 'uB1'][i]), i);
    });
    gl.uniform4fv(u('uPlaceA'), [...place(sides[0]), ...place(sides[1])]);
    gl.uniform4fv(u('uPlaceB'), [...place(b[0]), ...place(b[1])]);
    gl.uniform2f(u('uGainA'), sides[0].gain, sides[1].gain);
    gl.uniform2f(u('uGainB'), b[0].gain, b[1].gain);
    gl.uniform2f(u('uMelt'), turn === 0 ? melt : 0, turn === 1 ? melt : 0);
    gl.uniform2f(u('uCentre'), CENTRE[0], CENTRE[1]);
    gl.uniform2f(u('uPointer'), still() ? 0 : this.pointer.x, still() ? 0 : this.pointer.y);
    gl.uniform1f(u('uAspect'), aspect);
    gl.uniform1f(u('uDeep'), this.deep);
    gl.uniform1f(u('uOne'), phone.on ? 1 : 0);
    gl.uniform1f(u('uTime'), still() ? 0 : t);
    gl.uniform1f(u('uFlow'), still() ? 0 : 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Whose painting it is, in the corner below it. */
  private credit(i: number, art: KeptArt | null): void {
    const el = this.credits[i];
    el.classList.toggle('show', !!art);
    if (!art) return;
    const name = document.createElement('b');
    name.textContent = art.name;
    el.replaceChildren(name, ...(art.artist ? [`Illustrated by ${art.artist}`] : []));
  }

  free(): void {
    if (this.freed) return;
    this.freed = true;
    removeEventListener('pointermove', this.onPointer);
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** The art to show, one after another in no order, round again when it's been through. `more`: a few are fetched first. */
async function pictures(more = false): Promise<() => Promise<KeptArt | null>> {
  if (more) {
    await Promise.all(STARTERS.map((name) => cardArtUrl({ name } as unknown as CardState).catch(() => null)));
    // (their lookups are kept as they come: read back like the rest, artist and all)
    await new Promise((r) => setTimeout(r, 300));
  }
  const kept = await keptArt(more);
  let queue: (typeof kept) = [], rounds = 0, found = 0;
  return async () => {
    for (;;) {
      if (!queue.length) {
        if (!kept.length || (rounds && !found)) return null;
        rounds++;
        queue = [...kept];
        for (let i = queue.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [queue[i], queue[j]] = [queue[j], queue[i]];
        }
      }
      const art = await queue.pop()!();
      if (art) {
        found++;
        return art;
      }
    }
  };
}
