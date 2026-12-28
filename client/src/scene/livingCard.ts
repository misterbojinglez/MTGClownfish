/**
 * A card brought to life for a moment as it's played, on a phone: held up large, whoever it pictures standing out of its
 * frame in front of the ground behind them, light running over it as it turns. Drawn in the camera's rig, over the table
 * and in its true colours. table.ts moves it (living); cutout.ts makes its layers.
 */
import * as THREE from 'three';
import type { CardState } from '../protocol';
import { CARD_W } from './cardMesh';
import type { Layers } from './cutout';
import { OVERLAY_LAYER } from './stage';
import { FRAMES, shortName, TILE_H } from './tile';
import { CANVAS_FONT, roundRect } from './textures';
import { fontAt, titleFont } from './titleFont';

/** how far past the card's edges it's drawn, as a share of the card */
const ROOM = 0.22;
const TITLE_W = 720;

let blank: THREE.Texture | null = null;
const none = () => (blank ??= (() => {
  const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
})());

export class LivingCard {
  readonly root = new THREE.Group();
  /** its shadow, on the table */
  readonly shade: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  /** the way it's turned (radians), its bend, the place of the light across it (0 to 1; outside: none), how solid it is */
  readonly look = { x: 0, y: 0, z: 0, bend: 0, sweep: -1, alpha: 1, pop: 1 };
  private readonly mat: THREE.ShaderMaterial;
  private readonly title = document.createElement('canvas');
  private readonly titleTex: THREE.CanvasTexture;

  constructor() {
    this.title.width = TITLE_W;
    this.title.height = Math.round((TITLE_W * TILE_H) / CARD_W);
    this.titleTex = new THREE.CanvasTexture(this.title);
    this.titleTex.colorSpace = THREE.SRGBColorSpace;
    this.titleTex.generateMipmaps = false;
    this.titleTex.minFilter = THREE.LinearFilter;
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: {
        uArt: { value: none() }, uMask: { value: none() }, uGround: { value: none() }, uTitle: { value: this.titleTex },
        uLayered: { value: 0 }, uAspect: { value: 1.37 }, uMiddle: { value: 0.5 }, uOut: { value: 0 }, uTop: { value: 0 },
        uTurn: { value: new THREE.Vector2() }, uBend: { value: 0 }, uSweep: { value: -1 }, uAlpha: { value: 1 }, uPop: { value: 1 },
        uEdge: { value: new THREE.Color() },
      },
      vertexShader: /* glsl */ `
        uniform float uBend;
        varying vec2 vP;
        void main() {
          // the card is 0 to 1; what stands out of it is round that
          vP = (uv - 0.5) * ${(1 + 2 * ROOM).toFixed(3)} + 0.5;
          vec3 at = position;
          vec2 q = vP - 0.5;
          at.z += uBend * (q.y * q.y * 1.6 + q.x * q.x * 0.5);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uArt, uMask, uGround, uTitle;
        uniform float uLayered, uAspect, uMiddle, uOut, uTop, uSweep, uAlpha, uPop;
        uniform vec2 uTurn; uniform vec3 uEdge;
        varying vec2 vP;
        const float SHAPE = ${(CARD_W / TILE_H).toFixed(4)};

        // how far outside the card's rounded outline, in card widths
        float outline(vec2 p) {
          vec2 h = vec2(0.5, 0.5 / SHAPE), q = abs((p - 0.5) * vec2(1.0, 1.0 / SHAPE)) - h + 0.085;
          return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.085;
        }
        // a place on the card to one in the picture, which fills it from top to bottom
        vec2 inArt(vec2 p, float size, vec2 by) {
          float across = SHAPE / uAspect, c = clamp(uMiddle, across * 0.5, 1.0 - across * 0.5);
          return vec2(c + (p.x - 0.5) * across / size, p.y / size) + by;
        }
        float inside(vec2 a) { return step(0.0, a.x) * step(a.x, 1.0) * step(0.0, a.y) * step(a.y, 1.0); }

        void main() {
          float d = outline(vP), soft = fwidth(d);
          float card = 1.0 - smoothstep(-soft, soft, d);
          vec2 lean = uTurn;

          // the ground, behind the frame's opening: it goes against the turn
          vec2 ga = inArt(vP - vec2(0.0, -0.03), 1.07, lean * vec2(-0.05, 0.05));
          vec3 col = mix(texture2D(uArt, clamp(ga, 0.0, 1.0)).rgb, texture2D(uGround, clamp(ga, 0.0, 1.0)).rgb, uLayered);

          // the subject, larger and nearer, with its shadow on the ground
          float size = 1.0 + 0.13 * uPop;
          // (larger from its feet up, or from the top down when that's where the picture cuts it off)
          vec2 sa = inArt(vP, size, lean * vec2(0.07, -0.05)) + vec2(0.0, (1.0 - uTop) * (1.0 - 1.0 / size));
          float shade = texture2D(uMask, sa + vec2(-0.022, 0.03)).r * inside(sa);
          col *= 1.0 - 0.5 * shade * uLayered;

          // the frame: its colour, lit along the edge that's turned to the light
          float rim = smoothstep(-0.034, -0.03, d);
          float lit = 0.75 + 0.6 * clamp(dot(normalize(vP - 0.5 + 1e-4), normalize(vec2(-0.5, 0.85))) + lean.x * 1.5, -0.6, 1.0);
          col = mix(col, uEdge * lit, rim);
          col = mix(col, vec3(1.0), rim * smoothstep(-0.008, -0.002, d) * 0.35);

          float a = card;
          if (uLayered > 0.5) {
            float m = smoothstep(0.35, 0.65, texture2D(uMask, sa).r) * inside(sa);
            // past the edge it goes a good way over the top (not when the picture cuts it off there), a little to the sides,
            // and never below; the less, the more of the picture it fills
            float above = smoothstep(0.93, 1.02, vP.y);
            float reach = uOut * uPop * mix(0.075 * smoothstep(0.08, 0.35, vP.y), 0.2 * uTop, above);
            float over = (1.0 - smoothstep(reach - 0.022, reach, d)) * step(0.004, reach) * smoothstep(0.0, 0.02, min(sa.x, 1.0 - sa.x));
            m *= mix(over, 1.0, 1.0 - smoothstep(-0.034 - soft, -0.034 + soft, d));
            vec3 who = texture2D(uArt, sa).rgb;
            // a bright line down its lit side
            float side = m - smoothstep(0.35, 0.65, texture2D(uMask, sa + vec2(-0.008, 0.01)).r);
            who += uEdge * max(side, 0.0) * 0.55;
            col = mix(col, who, m);
            a = max(a, m);
          }

          // light running across
          float s = (vP.x + vP.y * 0.45) / 1.45 - uSweep;
          col += (0.55 * exp(-s * s * 260.0) + 0.2 * exp(-s * s * 30.0)) * vec3(1.0, 0.97, 0.9) * a;

          // its name, nearest of all
          vec4 t = texture2D(uTitle, clamp((vP - 0.5 + lean * vec2(0.035, -0.03)) / ${(1 + 2 * ROOM).toFixed(3)} + 0.5, 0.0, 1.0));
          if (t.a > 0.0) t.rgb /= t.a;
          col = mix(col, t.rgb, t.a);
          a = max(a, t.a);
          if (a * uAlpha < 0.004) discard;
          gl_FragColor = vec4(col, a * uAlpha);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W * (1 + 2 * ROOM), TILE_H * (1 + 2 * ROOM), 10, 24), this.mat);
    mesh.layers.set(OVERLAY_LAYER);
    mesh.renderOrder = 60;
    mesh.frustumCulled = false;
    this.root.add(mesh);
    this.root.visible = false;

    this.shade = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W * 2, TILE_H * 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uNear: { value: 0 } },
      vertexShader: 'varying vec2 vP; void main() { vP = (uv - 0.5) * 2.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uNear; varying vec2 vP;
        void main() {
          vec2 q = abs(vP) - 0.32;
          float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0), soft = mix(0.5, 0.24, uNear);
          gl_FragColor = vec4(0.0, 0.0, 0.0, (1.0 - smoothstep(-0.1, soft, d)) * mix(0.0, 0.75, uNear));
        }`,
    }));
    this.shade.rotation.x = -Math.PI / 2;
    this.shade.visible = false;
  }

  /** Its shadow round a place on the table: wide and faint with the card high up (`near` 0), tight and dark under it (1). */
  shadow(at: THREE.Vector3, scale: number, near: number): void {
    this.shade.visible = near > 0 && near < 1;
    this.shade.position.set(at.x, at.y + 0.06, at.z);
    this.shade.scale.setScalar(scale * (1.9 - 0.8 * near));
    this.shade.material.uniforms.uNear.value = near;
  }

  hide(): void {
    this.root.visible = this.shade.visible = false;
  }

  /** What there is of it to draw once ahead of time (Stage.rehearse). */
  rehearse(): THREE.Object3D[] {
    for (const o of [this.root, this.shade]) {
      o.visible = true;
      o.position.set(0, 0, 900);
    }
    return [this.root, this.shade];
  }

  wear(c: CardState, l: Layers): void {
    const u = this.mat.uniforms;
    u.uArt.value = l.art;
    u.uMask.value = l.mask ?? none();
    u.uGround.value = l.ground ?? none();
    u.uLayered.value = l.mask ? 1 : 0;
    u.uAspect.value = l.aspect;
    u.uMiddle.value = l.middle;
    u.uOut.value = l.out;
    u.uTop.value = l.top ? 1 : 0;
    u.uEdge.value.set((c.colors ?? '').replace('C', '').length > 1 ? '#d9b45f' : FRAMES[c.colors ?? ''] ?? '#9aa3b2');
    this.write(c);
    Object.assign(this.look, { x: 0, y: 0, z: 0, bend: 0, sweep: -1, alpha: 1, pop: 1 });
    this.apply();
  }

  /** Shows it as `look` now has it. */
  apply(): void {
    const { x, y, z, bend, sweep, alpha, pop } = this.look, u = this.mat.uniforms;
    this.root.children[0].rotation.set(x, y, z);
    u.uTurn.value.set(y, x);
    u.uBend.value = bend;
    u.uSweep.value = sweep;
    u.uAlpha.value = alpha;
    u.uPop.value = pop;
  }

  /** The name across its foot, over the frame's edge, and a creature's size. */
  private write(c: CardState): void {
    const g = this.title.getContext('2d')!, W = this.title.width, H = this.title.height, k = W / (1 + 2 * ROOM);
    const foot = H - (H * ROOM) / (1 + 2 * ROOM), left = (W - k) / 2;
    g.clearRect(0, 0, W, H);
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.lineJoin = 'round';
    const name = shortName(c.name ?? ''), words = name.split(' ');
    let px = k * 0.17, lines = [name];
    const f = titleFont(c.colors), font = () => (g.font = fontAt(f, px * f.size));
    font();
    if (g.measureText(name).width > k * 1.05 && words.length > 1) {
      // in two lines as even as they come
      let best = Infinity;
      for (let i = 1; i < words.length; i++) {
        const two = [words.slice(0, i).join(' '), words.slice(i).join(' ')], w = Math.max(...two.map((t) => g.measureText(t).width));
        if (w < best) [best, lines] = [w, two];
      }
      px *= 0.86;
    }
    for (font(); px > 20 && Math.max(...lines.map((t) => g.measureText(t).width)) > k * 1.08; font()) px -= 2;
    lines.forEach((t, i) => {
      const y = foot + px * 0.1 - (lines.length - 1 - i) * px * 0.88;
      g.lineWidth = px * 0.24;
      g.strokeStyle = 'rgba(8, 9, 13, 0.94)';
      g.strokeText(t, W / 2, y);
      const fill = g.createLinearGradient(0, y - px * 0.72, 0, y);
      fill.addColorStop(0, '#ffffff');
      fill.addColorStop(1, '#f0d9a2');
      g.fillStyle = fill;
      g.fillText(t, W / 2, y);
    });
    if (c.creature && c.power != null) {
      const text = `${c.power}/${c.toughness ?? 0}`, big = k * 0.12;
      g.font = `800 ${big}px 'Alegreya Sans', ${CANVAS_FONT}`;
      const w = g.measureText(text).width + big * 0.8, h = big * 1.35, x = left + k - w * 0.8, y = (H - k * (TILE_H / CARD_W)) / 2 - h * 0.35;
      roundRect(g, x, y, w, h, big * 0.32);
      g.fillStyle = '#f0ece0';
      g.fill();
      g.lineWidth = 5;
      g.strokeStyle = '#17130d';
      g.stroke();
      g.fillStyle = '#17130d';
      g.fillText(text, x + w / 2, y + h * 0.77);
    }
    this.titleTex.needsUpdate = true;
  }
}
