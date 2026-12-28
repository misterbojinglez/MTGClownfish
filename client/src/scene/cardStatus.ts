import * as THREE from 'three';
import type { CardState } from '../protocol';
import { CANVAS_FONT, cardFaceTexture, roundRect } from './textures';
import { fxPiece, loadFxModels, phantasm } from './cardFx';

/** indestructible's shield (effects/: the Blender shield), one material for every card that has one: pale gold light,
 *  brightest round its rim, a faint hexagonal weave through it */
let shieldMat: THREE.ShaderMaterial | null = null;
function shieldMaterial(): THREE.ShaderMaterial {
  shieldMat ??= phantasm({ core: '#8a6a24', rim: '#fff3c8', fill: 0.14, rimPow: 2.0, flow: 0.35, hex: 0.4, opacity: 0.9 });
  return shieldMat;
}

/**
 * What's happening to a permanent beyond its printed self, drawn over it on the battlefield: goad, suspicion,
 * ward's crystal, frost (detained, stunned, kept from untapping), indestructible, hexproof/shroud, shield counters, phasing; the
 * face-down card's emblem, the commander's crown notch, a clone's mirror tab, and the labels that go with them
 * (who goaded it, an override stamp).
 *
 * Every frame effect is one small shader on one shared plane geometry. Effects whose look is the same on every card
 * (suspicion, frost, indestructible, shield, phasing) share a single material each, so a 4-player board of goaded
 * or phased creatures costs one program and one material per effect; the three that differ per card (goad's chevrons
 * point away from whoever goaded it, the hexproof dome flashes on that card alone, ward's crystal refracts that card's face) are clones sharing the program.
 * Everything sits under the bottom badge (P/T, counters) and is drawn before it (renderOrder 2 and 3; the badge is 4), and labels stay out of the bottom-right P/T corner.
 */

const CARD_W = 2.5;
const CARD_H = 3.5;

/** the clock every status shader runs on (one uniform object, ticked once a frame) */
const TIME = { value: 0 };
export function tickStatus(dt: number): void {
  TIME.value += dt;
}

type Kind = 'goad' | 'suspect' | 'frost' | 'indestructible' | 'hexproof' | 'shield' | 'phase' | 'ward';
const KIND_ID: Record<Kind, number> = { goad: 0, suspect: 1, frost: 2, indestructible: 3, hexproof: 4, shield: 5, phase: 6, ward: 7 };
/**
 * drawn in this order, bottom to top: all above the face and foil, below the labels and badge, and well off the face
 * (a hair's gap loses the depth test to the face on a tilted, floating card seen from the camera's distance)
 */
const KIND_Z: Record<Kind, number> = { phase: 0.028, suspect: 0.03, frost: 0.032, indestructible: 0.034, goad: 0.036, hexproof: 0.038, ward: 0.039, shield: 0.04 };

/** wide enough for the shield bubble and goad's outer glow */
const PLANE = { w: CARD_W * 1.32, h: CARD_H * 1.24 };
const FRAME_GEO = new THREE.PlaneGeometry(PLANE.w, PLANE.h);

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const FRAG = `
uniform float uTime; uniform vec2 uDir; uniform float uFlash; uniform sampler2D uFace; uniform float uHasFace;
varying vec2 vUv;
const vec2 SIZE = vec2(${PLANE.w.toFixed(4)}, ${PLANE.h.toFixed(4)});
const vec2 HALF = vec2(${(CARD_W / 2).toFixed(4)}, ${(CARD_H / 2).toFixed(4)});
float sdRR(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hexLines(vec2 p) {
  vec2 r = vec2(1.0, 1.7320508); vec2 h = r * 0.5;
  vec2 a = mod(p, r) - h; vec2 b = mod(p - h, r) - h;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  vec2 q = abs(g); float d = max(dot(q, normalize(vec2(1.0, 1.7320508))), q.x);
  return smoothstep(0.42, 0.5, d);
}
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec2 p = (vUv - 0.5) * SIZE;
  float d = sdRR(p, HALF, 0.13);
  vec3 col = vec3(0.0); float a = 0.0;
#if KIND == 0
  // goaded: pulsing crimson trim, chevrons pointing away from the goader and marching the way they point
  vec2 dir = normalize(uDir); vec2 perp = vec2(-dir.y, dir.x);
  float s = fract((dot(p, dir) + abs(dot(p, perp)) * 0.6) * 1.3 - uTime * 1.1);
  float chev = smoothstep(0.0, 0.12, s) * (1.0 - smoothstep(0.32, 0.46, s));
  float band = smoothstep(0.17, 0.02, abs(d + 0.03));
  float pulse = 0.68 + 0.32 * sin(uTime * 4.2);
  col = mix(vec3(0.55, 0.02, 0.05), vec3(1.0, 0.32, 0.22), chev);
  a = band * (0.5 + 0.5 * chev) * pulse + step(0.0, d) * smoothstep(0.4, 0.0, d) * 0.32 * pulse;
#elif KIND == 1
  // suspected: a dark purple vignette creeping in from the edges
  float inside = 1.0 - smoothstep(-0.01, 0.02, d);
  col = vec3(0.26, 0.04, 0.4);
  a = inside * smoothstep(-0.75, 0.0, d) * 0.66 + (1.0 - inside) * smoothstep(0.16, 0.0, d) * 0.45;
#elif KIND == 2
  // frozen in place (detained, stunned, won't untap): frost creeping in from the frame, and two shackle bands
  vec2 g = p * 5.5; vec2 id = floor(g); vec2 f = fract(g) - 0.5; float h = hash(id);
  float ang = h * 6.2831;
  float shard = smoothstep(0.07, 0.0, abs(f.x * cos(ang) + f.y * sin(ang))) * step(0.35, h);
  float edge = smoothstep(-0.95, 0.0, d) * (1.0 - smoothstep(-0.01, 0.03, d));
  float glint = 0.7 + 0.3 * sin(uTime * 2.0 + h * 9.0);
  float frost = edge * edge * (0.45 + 0.55 * shard * glint);
  float links = step(0.5, fract(p.x * 2.6 + 0.25));
  float shackle = smoothstep(0.08, 0.02, abs(abs(p.y + 0.15) - 0.62)) * step(d, 0.0) * (0.55 + 0.45 * links);
  col = mix(vec3(0.62, 0.85, 1.0), vec3(0.95, 1.0, 1.0), shard) * (1.0 - 0.25 * shackle) + vec3(0.1, 0.35, 0.9) * shackle;
  a = max(frost * 0.8, shackle * 0.5);
#elif KIND == 3
  // indestructible: metallic gold corner brackets, and a faint gold rim
  vec2 q = HALF - abs(p);
  float arms = step(q.x, 0.62) * step(q.y, 0.62);
  float band = smoothstep(0.1, 0.03, abs(d + 0.05));
  float sheen = 0.55 + 0.45 * sin((p.x + p.y) * 2.4 - uTime * 1.8);
  col = mix(vec3(0.72, 0.52, 0.14), vec3(1.0, 0.9, 0.55), sheen);
  a = band * arms * 0.95 + smoothstep(0.14, 0.0, abs(d)) * 0.2;
#elif KIND == 4
  // hexproof / shroud: a hexagonal dome, faint at rest, rippling bright on hover or when targeted
  float e = length(p / (HALF * vec2(1.12, 1.08)));
  float dome = 1.0 - smoothstep(0.98, 1.04, e);
  float lines = hexLines(p * 2.2);
  float ring = smoothstep(0.1, 0.0, abs(e - fract(uTime * 0.7) * 1.15));
  float rim = smoothstep(0.86, 1.0, e) * dome;
  col = mix(vec3(0.3, 0.75, 1.0), vec3(0.85, 0.97, 1.0), ring);
  a = dome * (lines * (0.06 + 0.5 * uFlash) + ring * 0.5 * uFlash) + rim * (0.12 + 0.45 * uFlash);
#elif KIND == 5
  // shield counter: a translucent bubble with a slow sheen round its rim
  float e = length(p / (HALF * vec2(1.16, 1.12)));
  float rim = smoothstep(0.76, 1.0, e) * (1.0 - smoothstep(1.0, 1.05, e));
  float sheen = 0.5 + 0.5 * sin(atan(p.y, p.x) * 3.0 + uTime * 1.4);
  col = mix(vec3(0.55, 0.92, 1.0), vec3(1.0, 0.96, 0.75), sheen);
  a = rim * (0.4 + 0.4 * sheen) + (1.0 - smoothstep(0.0, 1.0, e)) * 0.05;
#elif KIND == 7
  // ward: a plate of cut crystal laid over the card: a lattice of triangular facets, each tilted its own way, so the
  // card seen through it is broken up and shifted facet by facet, its colours split a little at every bend; a light
  // sweeping slowly round catches the facets turned toward it, and the facet edges shine
  float inside = 1.0 - smoothstep(-0.02, 0.0, d);
  vec2 g = p * 1.7 + vec2(0.31, 0.17);
  vec2 sk = vec2(g.x - g.y * 0.57735, g.y * 1.1547);
  vec2 ci = floor(sk); vec2 f = fract(sk);
  float up = step(f.x, f.y);
  float e = up > 0.5 ? min(min(f.x, 1.0 - f.y), f.y - f.x) : min(min(f.y, 1.0 - f.x), f.x - f.y);
  vec2 fid = ci + vec2(up * 0.37, up * 0.71);
  vec3 n = normalize(vec3((vec2(hash(fid), hash(fid + 4.7)) - 0.5) * 0.8, 1.0));
  vec2 uv = p / (HALF * 2.0) + 0.5;
  vec2 off = n.xy * 0.034;
  vec3 refr = vec3(texture2D(uFace, uv + off * 1.3).r, texture2D(uFace, uv + off).g, texture2D(uFace, uv + off * 0.7).b);
  float t = uTime * 0.5;
  vec3 L = normalize(vec3(cos(t) * 0.9, sin(t * 0.8) * 0.9, 1.0));
  vec3 hv = normalize(L + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(n, hv), 0.0), 400.0);
  float shade = 0.95 + 0.25 * (dot(n, L) - 0.8);
  float edge = 1.0 - smoothstep(0.0, max(fwidth(e) * 1.6, 0.02), e);
  float edgeLit = edge * (0.3 + 0.7 * pow(0.5 + 0.5 * sin((p.x * 0.8 + p.y) * 1.6 - uTime * 1.4), 3.0));
  vec3 face = refr * vec3(0.9, 1.0, 1.02) * shade + spec * vec3(0.8, 1.0, 1.0) * 0.55 + edgeLit * vec3(0.55, 0.92, 1.0) * 0.6;
  float rim = smoothstep(0.05, 0.0, abs(d + 0.012));
  col = mix(face, vec3(0.7, 0.98, 1.0), rim * 0.7);
  a = inside * uHasFace * 0.97 + rim * 0.75;
#else
  // phased out: cyan and violet scanlines shimmering over the faded card
  float inside = 1.0 - smoothstep(-0.01, 0.01, d);
  float scan = 0.5 + 0.5 * sin(p.y * 38.0 - uTime * 7.0);
  col = mix(vec3(0.3, 0.95, 1.0), vec3(0.75, 0.4, 1.0), 0.5 + 0.5 * sin(p.y * 1.7 + uTime * 1.3));
  a = inside * (0.08 + 0.2 * scan) + smoothstep(0.1, 0.0, abs(d)) * 0.5;
#endif
  gl_FragColor = vec4(col, a);
}`;

function frameMaterial(kind: Kind): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: TIME, uDir: { value: new THREE.Vector2(0, 1) }, uFlash: { value: 0 }, uFace: { value: null as THREE.Texture | null }, uHasFace: { value: 0 } },
    defines: { KIND: KIND_ID[kind] },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
}

/** the effects that look alike on every card: one material each, for the whole table */
const SHARED: Partial<Record<Kind, THREE.ShaderMaterial>> = {};
function sharedMaterial(kind: Kind): THREE.ShaderMaterial {
  return (SHARED[kind] ??= frameMaterial(kind));
}
/** One of each of the effects above, for Stage.rehearse (the shield's model has to be loaded). */
export function statusSamples(): (THREE.Object3D | null)[] {
  return [...(Object.keys(KIND_ID) as Kind[]).map((k) => new THREE.Mesh(FRAME_GEO, frameMaterial(k))), fxPiece('Shield', shieldMaterial())];
}
const PER_CARD = new Set<Kind>(['goad', 'hexproof', 'ward']);

// ---- emblems and notches (one texture each, shared) ----------------------------------------------------

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let wardEye: THREE.CanvasTexture | null = null;
/** disguise / cloak: a glowing ward-eye crest (it has ward {2}) */
function wardEyeTexture(): THREE.CanvasTexture {
  return (wardEye ??= canvasTexture(256, 256, (g) => {
    const glow = g.createRadialGradient(128, 128, 10, 128, 128, 124);
    glow.addColorStop(0, 'rgba(120,230,255,0.85)');
    glow.addColorStop(0.55, 'rgba(60,150,255,0.28)');
    glow.addColorStop(1, 'rgba(40,80,200,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, 256, 256);
    // the shield
    g.beginPath();
    g.moveTo(128, 40);
    g.quadraticCurveTo(196, 58, 200, 70);
    g.quadraticCurveTo(200, 168, 128, 214);
    g.quadraticCurveTo(56, 168, 56, 70);
    g.quadraticCurveTo(60, 58, 128, 40);
    g.lineWidth = 9;
    g.strokeStyle = '#bff1ff';
    g.stroke();
    // the eye
    g.beginPath();
    g.moveTo(80, 124);
    g.quadraticCurveTo(128, 78, 176, 124);
    g.quadraticCurveTo(128, 170, 80, 124);
    g.fillStyle = 'rgba(10,30,60,0.75)';
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = '#e8fbff';
    g.stroke();
    g.beginPath();
    g.arc(128, 124, 17, 0, Math.PI * 2);
    g.fillStyle = '#8fe8ff';
    g.fill();
    g.beginPath();
    g.arc(128, 124, 7, 0, Math.PI * 2);
    g.fillStyle = '#0b1830';
    g.fill();
  }));
}

let swirl: THREE.CanvasTexture | null = null;
/** morph / megamorph / manifest: a subtle arcane swirl */
function swirlTexture(): THREE.CanvasTexture {
  return (swirl ??= canvasTexture(256, 256, (g) => {
    const glow = g.createRadialGradient(128, 128, 6, 128, 128, 120);
    glow.addColorStop(0, 'rgba(210,170,255,0.7)');
    glow.addColorStop(0.6, 'rgba(140,90,230,0.2)');
    glow.addColorStop(1, 'rgba(90,40,180,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(236,220,255,0.9)';
    g.lineCap = 'round';
    for (let arm = 0; arm < 3; arm++) {
      g.beginPath();
      for (let t = 0; t <= 1; t += 0.02) {
        const a = arm * ((Math.PI * 2) / 3) + t * Math.PI * 2.1;
        const r = 10 + t * 74;
        const x = 128 + Math.cos(a) * r;
        const y = 128 + Math.sin(a) * r;
        if (t === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.lineWidth = 7;
      g.stroke();
    }
    g.beginPath();
    g.arc(128, 128, 9, 0, Math.PI * 2);
    g.fillStyle = '#f4ebff';
    g.fill();
  }));
}
const EMBLEM_GEO = new THREE.PlaneGeometry(1.7, 1.7);

let crown: THREE.CanvasTexture | null = null;
/** the commander's crown notch, set into the top border */
function crownTexture(): THREE.CanvasTexture {
  return (crown ??= canvasTexture(192, 96, (g) => {
    // the notch: a gilt tab with a crown in it
    g.beginPath();
    g.moveTo(6, 4);
    g.lineTo(186, 4);
    g.lineTo(160, 90);
    g.lineTo(32, 90);
    g.closePath();
    const fill = g.createLinearGradient(0, 4, 0, 90);
    fill.addColorStop(0, '#3a2a10');
    fill.addColorStop(1, '#15100a');
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = '#e6c46a';
    g.stroke();
    g.beginPath();
    g.moveTo(58, 72);
    g.lineTo(52, 30);
    g.lineTo(76, 50);
    g.lineTo(96, 20);
    g.lineTo(116, 50);
    g.lineTo(140, 30);
    g.lineTo(134, 72);
    g.closePath();
    const gold = g.createLinearGradient(0, 20, 0, 72);
    gold.addColorStop(0, '#fff0b0');
    gold.addColorStop(1, '#c8962c');
    g.fillStyle = gold;
    g.fill();
    g.lineWidth = 3;
    g.strokeStyle = '#5a3c0c';
    g.stroke();
  }));
}
const CROWN_W = CARD_W * 0.42;
const CROWN_GEO = new THREE.PlaneGeometry(CROWN_W, CROWN_W / 2);

// ---- labels (one canvas per card, made only when it has one) -------------------------------------------

/** label canvas: the card's whole face, at this many pixels per card unit */
const PX = 128;

/** A rounded pill with text; returns its width. */
function pill(g: CanvasRenderingContext2D, x: number, y: number, text: string, bg: string, fg: string, rim: string, align: 'left' | 'right' | 'center' = 'left'): number {
  g.font = `700 25px ${CANVAS_FONT}`;
  const w = Math.min(g.measureText(text).width + 30, CARD_W * PX - 16);
  const left = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
  roundRect(g, left, y, w, 38, 19);
  g.fillStyle = bg;
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = rim;
  g.stroke();
  g.fillStyle = fg;
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.fillText(text, left + w / 2, y + 20, w - 20);
  g.textAlign = 'left';
  return w;
}

/** what a card's labels say, so the canvas is redrawn only when that changes */
interface Labels {
  goad: string | null;
  suspected: boolean;
  override: string | null;
  cloneOf: string | null;
}

export interface StatusContext {
  /** a player's name, for "Goaded: P2" */
  playerName: (id: number) => string;
  /** the direction (card-local, x right / y up the card) pointing away from whoever goaded it */
  goadAway: () => THREE.Vector2 | null;
}

/**
 * One card's status visuals. Lives in the card's lift group (so it floats with flyers and turns with the card);
 * shows only while the card is on the battlefield table.
 */
export class CardStatus {
  readonly group = new THREE.Group();
  private readonly frames = new Map<Kind, THREE.Mesh>();
  private emblem: THREE.Mesh | null = null;
  private crownNotch: THREE.Mesh | null = null;
  private mirror: THREE.Mesh | null = null;
  private mirrorKey = '';
  private under: THREE.Mesh[] = [];
  private underKey = '';
  private labelMesh: THREE.Mesh | null = null;
  private labelCanvas: HTMLCanvasElement | null = null;
  private labelTex: THREE.CanvasTexture | null = null;
  private labelKey = '';
  private flash = 0;
  private flashTarget = 0;

  constructor() {
    this.group.visible = false;
  }

  /** Brings the visuals in line with the card's state (on the table and on the battlefield, or hidden). */
  sync(s: CardState, onTable: boolean, ctx: StatusContext): void {
    const show = onTable && s.zone === 'Battlefield';
    this.group.visible = show;
    if (!show) return;
    const kws = s.keywords ?? [];
    const counters = s.counters ?? {};
    const faceUp = s.visible && !s.faceDown;
    const stunned = (counters.Stun ?? counters.STUN ?? 0) > 0;
    this.frame('goad', !!s.goadedBy?.length);
    this.frame('suspect', !!s.suspected);
    this.frame('frost', !!s.detained || stunned || (!!s.noUntap && s.tapped));
    this.shield(faceUp && kws.includes('Indestructible'));
    this.frame('hexproof', faceUp && (kws.includes('Hexproof') || kws.includes('Shroud')));
    this.frame('shield', (counters.Shield ?? counters.SHIELD ?? 0) > 0);
    this.frame('phase', !!s.phasedOut);
    this.frame('ward', faceUp && (!!s.ward || kws.includes('Ward')));
    this.aimGoad(ctx);

    // the face-down card's emblem, on its back
    const kind = !faceUp ? s.faceDownKind : undefined;
    if (kind) {
      if (!this.emblem) {
        this.emblem = new THREE.Mesh(EMBLEM_GEO, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
        this.emblem.position.set(0, 0.15, 0.03);
        this.group.add(this.emblem);
      }
      const mat = this.emblem.material as THREE.MeshBasicMaterial;
      const tex = kind === 'ward' ? wardEyeTexture() : swirlTexture();
      if (mat.map !== tex) {
        mat.map = tex;
        mat.needsUpdate = true;
      }
    }
    if (this.emblem) this.emblem.visible = !!kind;

    // commanders on the battlefield: a crown notch in the top border (sources of commander damage at a glance)
    if (s.commander && faceUp) {
      if (!this.crownNotch) {
        this.crownNotch = new THREE.Mesh(CROWN_GEO, new THREE.MeshBasicMaterial({ map: crownTexture(), transparent: true, depthWrite: false }));
        this.crownNotch.position.set(0, CARD_H / 2 + (CROWN_W / 2) * 0.2, 0.05);
        this.crownNotch.renderOrder = 3;
        this.group.add(this.crownNotch);
      }
      this.crownNotch.visible = true;
    } else if (this.crownNotch) this.crownNotch.visible = false;

    this.syncMirror(faceUp ? s.cloneOf : undefined);
    this.syncMutated(s.mutatedUnder);
    this.syncLabels(
      {
        goad: s.goadedBy?.length ? `Goaded: ${s.goadedBy.map((id) => ctx.playerName(id)).join(', ')}` : null,
        suspected: !!s.suspected,
        override: faceUp ? (s.override ?? null) : null,
        cloneOf: faceUp && s.cloneOf ? s.cloneOf.name : null,
      },
    );
  }

  /** Points goad's chevrons away from whoever goaded it (cheap: called every frame while goaded). */
  aimGoad(ctx: StatusContext): void {
    const goad = this.frames.get('goad');
    if (!goad?.visible) return;
    const away = ctx.goadAway();
    if (away && away.lengthSq() > 0) (goad.material as THREE.ShaderMaterial).uniforms.uDir.value.copy(away).normalize();
  }

  /** The card's face, for the ward crystal to refract (cheap: called every frame, sets it only when it changes). */
  setFace(tex: THREE.Texture | null): void {
    const ward = this.frames.get('ward');
    if (!ward?.visible) return;
    const u = (ward.material as THREE.ShaderMaterial).uniforms;
    if (u.uFace.value === tex) return;
    u.uFace.value = tex;
    u.uHasFace.value = tex ? 1 : 0;
  }

  /** The hexproof dome lights up while the card is hovered or targeted. */
  setFlash(on: boolean): void {
    this.flashTarget = on ? 1 : 0;
  }

  tick(dt: number): void {
    if (this.flash === this.flashTarget) return;
    this.flash += (this.flashTarget - this.flash) * Math.min(1, dt * 9);
    if (Math.abs(this.flash - this.flashTarget) < 0.01) this.flash = this.flashTarget;
    const dome = this.frames.get('hexproof');
    if (dome) (dome.material as THREE.ShaderMaterial).uniforms.uFlash.value = this.flash;
  }

  /** whether a shield bubble is up (the table pops it with a shatter when the counter goes) */
  get shielded(): boolean {
    return !!this.frames.get('shield')?.visible;
  }

  /**
   * Indestructible: a translucent phantasmal shield standing just over the card's face, upright to it, its point toward
   * the card's foot (the Blender shield; until it has loaded, nothing). Replaces the old corner brackets.
   */
  private shieldMesh: THREE.Object3D | null = null;
  private wantShield = false;
  private shield(on: boolean): void {
    this.wantShield = on;
    if (!this.shieldMesh && on) {
      const m = fxPiece('Shield', shieldMaterial());
      if (!m) {
        void loadFxModels().then(() => this.shield(this.wantShield));
        return;
      }
      // the model lies flat, bulging up (+y), its point toward +z: stood up on the face, bulging out of it
      m.rotation.x = Math.PI / 2;
      m.position.set(0, 0.12, 0.1);
      m.scale.setScalar(0.98);
      (m.userData.mesh as THREE.Mesh).renderOrder = 3;
      this.shieldMesh = m;
      this.group.add(m);
    }
    if (this.shieldMesh) this.shieldMesh.visible = on;
  }

  private frame(kind: Kind, on: boolean): void {
    let m = this.frames.get(kind);
    if (!m) {
      if (!on) return;
      m = new THREE.Mesh(FRAME_GEO, PER_CARD.has(kind) ? frameMaterial(kind) : sharedMaterial(kind));
      m.position.z = KIND_Z[kind];
      m.renderOrder = 2;
      this.frames.set(kind, m);
      this.group.add(m);
    }
    m.visible = on;
  }

  /** A clone: a small translucent "mirror" tab in the top-left corner with the original card's art. */
  private syncMirror(from: CardState['cloneOf']): void {
    const key = from ? `${from.name}|${from.set}|${from.cn}` : '';
    if (key === this.mirrorKey) return;
    this.mirrorKey = key;
    if (!from) {
      if (this.mirror) this.mirror.visible = false;
      return;
    }
    if (!this.mirror) {
      // the art box of a card face (x 8–92%, y 11–55% from the top), on a small tab
      const geo = new THREE.PlaneGeometry(0.95, 0.68);
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.08 + uv.getX(i) * 0.84, 0.45 + uv.getY(i) * 0.44);
      this.mirror = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.88, depthWrite: false }));
      this.mirror.position.set(-CARD_W / 2 + 0.42, CARD_H / 2 - 0.62, 0.046);
      this.mirror.rotation.z = 0.06;
      this.mirror.renderOrder = 3;
      this.group.add(this.mirror);
    }
    const mesh = this.mirror;
    mesh.visible = false;
    void cardFaceTexture({ id: -1, owner: null, controller: null, zone: null, tapped: false, visible: true, name: from.name, set: from.set, cn: from.cn ?? null }).then((tex) => {
      if (this.mirrorKey !== key) return;
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.map = tex;
      mat.needsUpdate = true;
      mesh.visible = true;
    });
  }

  /** Mutated: the cards merged under the top one, tucked beneath it, their rules text peeking out below. */
  private syncMutated(under: CardState['mutatedUnder']): void {
    const key = (under ?? []).map((u) => `${u.name}|${u.set}|${u.cn}`).join(';');
    if (key === this.underKey) return;
    this.underKey = key;
    for (const m of this.under) {
      m.removeFromParent();
      (m.material as THREE.Material).dispose();
    }
    this.under = [];
    (under ?? []).forEach((u, i) => {
      const geo = UNDER_GEO;
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x9e9e9e, emissive: 0xffffff, emissiveIntensity: 0.38, roughness: 0.7 }));
      // each a strip further down (its text box shows), and a little further under
      m.position.set(0, -MUTATE_PEEK * (i + 1), -0.02 - i * 0.012);
      m.castShadow = true;
      this.group.add(m);
      this.under.push(m);
      void cardFaceTexture({ id: -1, owner: null, controller: null, zone: null, tapped: false, visible: true, name: u.name, set: u.set, cn: u.cn ?? null }).then((tex) => {
        if (this.underKey !== key) return;
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.map = tex;
        mat.emissiveMap = tex;
        mat.needsUpdate = true;
      });
    });
  }

  private syncLabels(l: Labels): void {
    const key = JSON.stringify(l);
    if (key === this.labelKey) return;
    this.labelKey = key;
    const any = l.goad || l.suspected || l.override || l.cloneOf;
    if (!any) {
      if (this.labelMesh) this.labelMesh.visible = false;
      return;
    }
    if (!this.labelMesh) {
      this.labelCanvas = document.createElement('canvas');
      this.labelCanvas.width = CARD_W * PX;
      this.labelCanvas.height = CARD_H * PX;
      this.labelTex = new THREE.CanvasTexture(this.labelCanvas);
      this.labelTex.colorSpace = THREE.SRGBColorSpace;
      this.labelMesh = new THREE.Mesh(LABEL_GEO, new THREE.MeshBasicMaterial({ map: this.labelTex, transparent: true, depthWrite: false }));
      this.labelMesh.position.z = 0.044;
      this.labelMesh.renderOrder = 3;
      this.group.add(this.labelMesh);
    }
    this.labelMesh.visible = true;
    const W = CARD_W * PX;
    const g = this.labelCanvas!.getContext('2d')!;
    g.clearRect(0, 0, W, CARD_H * PX);
    // the clone's original, under its mirror tab
    if (l.cloneOf) pill(g, 10, 0.39 * CARD_H * PX - 4, `↺ ${l.cloneOf}`, 'rgba(18,28,40,0.82)', '#cfe8ff', 'rgba(170,215,255,0.8)');
    // who goaded it: across the art, under the "Must attack" tag's place
    if (l.goad) pill(g, W / 2, 0.27 * CARD_H * PX, l.goad, 'rgba(120,10,14,0.92)', '#ffe9e4', '#ff8a70', 'center');
    // suspected: a crossed-out shield at the left of the art's foot
    if (l.suspected) {
      const x = 34;
      const y = 0.52 * CARD_H * PX;
      g.beginPath();
      g.arc(x, y, 24, 0, Math.PI * 2);
      g.fillStyle = 'rgba(52,10,74,0.92)';
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#d6a8ff';
      g.stroke();
      g.font = `700 26px ${CANVAS_FONT}`;
      g.fillStyle = '#efe0ff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('⛨', x, y + 1);
      g.beginPath();
      g.moveTo(x - 15, y + 15);
      g.lineTo(x + 15, y - 15);
      g.lineWidth = 5;
      g.strokeStyle = '#ff5a6a';
      g.stroke();
      g.textAlign = 'left';
    }
    // an override: a wax-seal stamp across the rules text (above the bottom badge row, clear of the P/T box)
    if (l.override) {
      const cy = 0.71 * CARD_H * PX;
      g.save();
      g.translate(W / 2, cy);
      g.rotate(-0.06);
      g.font = `800 27px ${CANVAS_FONT}`;
      const tw = Math.min(g.measureText(l.override).width + 70, W - 12);
      roundRect(g, -tw / 2, -27, tw, 54, 12);
      g.fillStyle = 'rgba(245,234,214,0.94)';
      g.fill();
      g.lineWidth = 4;
      g.strokeStyle = '#8e1b1b';
      g.stroke();
      // the seal
      g.beginPath();
      g.arc(-tw / 2 + 26, 0, 19, 0, Math.PI * 2);
      g.fillStyle = '#a01e1e';
      g.fill();
      g.fillStyle = '#ffd9cc';
      g.font = `800 18px ${CANVAS_FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('✕', -tw / 2 + 26, 1);
      g.fillStyle = '#7a1414';
      g.font = `800 26px ${CANVAS_FONT}`;
      g.fillText(l.override, 18, 2, tw - 64);
      g.restore();
    }
    this.labelTex!.needsUpdate = true;
  }

  dispose(): void {
    for (const [kind, m] of this.frames) if (PER_CARD.has(kind)) (m.material as THREE.Material).dispose();
    (this.emblem?.material as THREE.Material | undefined)?.dispose();
    (this.crownNotch?.material as THREE.Material | undefined)?.dispose();
    (this.mirror?.material as THREE.Material | undefined)?.dispose();
    this.mirror?.geometry.dispose();
    for (const m of this.under) (m.material as THREE.Material).dispose();
    (this.labelMesh?.material as THREE.Material | undefined)?.dispose();
    this.labelTex?.dispose();
  }
}

/** how far each mutated-under card shows below the one above it (its rules text box) */
export const MUTATE_PEEK = 1.15;
const UNDER_GEO = new THREE.PlaneGeometry(CARD_W, CARD_H);
const LABEL_GEO = new THREE.PlaneGeometry(CARD_W, CARD_H);
