import * as THREE from 'three';
import gsap from 'gsap';
import { Fx, colorFor } from '../scene/fx';
import { pointScale } from '../scene/insets';
import { Magic, type Hue } from '../scene/magic';
import { ManaFlow } from '../scene/manaFlow';
import type { Stage } from '../scene/stage';

/**
 * The game's own effects (magic.ts, fx.ts, manaFlow.ts) over the prototype's page: a see-through canvas with just as
 * much of a stage as they ask for. Screen points become points on a table under it, seen from the table's own angle,
 * so motes arc and embers rise as they do in the game. Its bloom, spotlight and card dissolves aren't here.
 */

/** a table unit on the screen, in points: about what the desktop's cards come to at this size */
const UNIT = 20;
const FOV = 34;
const PITCH = 1.12;
/** fx.ts sizes its dust in pixels for the desktop's view: this much larger here (and magic.ts's told to allow for it) */
const DUST = 2.6;

export interface Spot { x: number; y: number }
/** a place on the screen that may move, asked for every frame; null when it can't be seen */
export type Follow = () => Spot | null;

export class Effects {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 1, 400);
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private readonly flat = new THREE.Scene();
  private readonly lens = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly tickers: ((dt: number, t: number) => void)[] = [];
  private readonly busy: (() => boolean)[] = [];
  private readonly followers = new Set<(dt: number) => boolean>();
  private readonly ray = new THREE.Raycaster();
  private readonly fx: Fx;
  private readonly magic: Magic;
  private readonly mana: ManaFlow;
  private w = 1;
  private h = 1;
  private ratio = 1;
  private last = 0;
  private time = 0;
  private clean = false;
  private manaId = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: false });
    this.renderer.setClearColor(0, 0);
    // what's lit is added to the page under it and hides none of it; smoke and leaves still cover
    const add = this.scene.add.bind(this.scene);
    this.scene.add = (...things) => {
      for (const o of things) {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m?.blending !== THREE.AdditiveBlending) continue;
        // the rings are drawn hot for the game's bloom to soften: without it, thinner and dimmer
        const mesh = o as THREE.Mesh;
        if (mesh.geometry instanceof THREE.RingGeometry) {
          mesh.geometry.dispose();
          mesh.geometry = new THREE.RingGeometry(0.955, 1, 72);
          (m as THREE.MeshBasicMaterial).color.multiplyScalar(0.4);
        }
        Object.assign(m, { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
      }
      return add(...things);
    };
    const stage = {
      scene: this.scene,
      camera: this.camera,
      view: { yaw: 0 },
      onTick: (fn: (dt: number, t: number) => void) => this.tickers.push(fn),
      onBusy: (fn: () => boolean) => this.busy.push(fn),
      sceneBufferHeight: () => (this.h * this.ratio) / pointScale.value,
    } as unknown as Stage;
    this.fx = new Fx(stage);
    this.magic = new Magic(stage);
    this.mana = new ManaFlow(stage, this.magic, () => 1);
    // the game's last step: from light to screen colours
    this.flat.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { tScene: { value: this.target.texture } },
      transparent: true,
      blending: THREE.NoBlending,
      depthTest: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene; varying vec2 vUv;
        void main() {
          vec4 c = texture2D(tScene, vUv);
          vec3 l = c.rgb / (1.0 + 0.22 * max(max(c.r, c.g), c.b));
          gl_FragColor = vec4(pow(max(l, 0.0), vec3(1.0 / 2.2)), c.a);
        }`,
    })));
    requestAnimationFrame(this.frame);
  }

  resize(w: number, h: number): void {
    this.w = w;
    this.h = h;
    this.ratio = Math.min(devicePixelRatio, 2);
    pointScale.value = DUST * this.ratio;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    this.target.setSize(w * this.ratio, h * this.ratio);
    const dist = h / UNIT / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    this.camera.aspect = w / h;
    this.camera.position.set(0, Math.sin(PITCH) * dist, Math.cos(PITCH) * dist);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  private at(p: Spot): THREE.Vector3 {
    this.ray.setFromCamera(new THREE.Vector2((p.x / this.w) * 2 - 1, 1 - (p.y / this.h) * 2), this.camera);
    return this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3()) ?? new THREE.Vector3();
  }

  /** a tile's size, as the effects count a card's */
  private scale(width: number): number {
    return width / UNIT / 2.5;
  }

  /** One mana from what made it to what it pays for. */
  pay(from: Spot, to: Follow, hue: Hue, delay: number): void {
    this.mana.emerge(++this.manaId, hue, this.at(from), () => {
      const p = to();
      return p && this.at(p);
    }, { landing: 'card', delay });
  }

  /** What a card sheds in its colours while it flies (a third of a second or so). */
  trail(follow: Follow, colors: string, seconds: number): void {
    let left = seconds;
    this.followers.add((dt) => {
      const p = follow();
      if (p) {
        const at = this.at(p).setY(0.4);
        this.fx.trail(at, colorFor(colors), 0.3);
        for (let i = 0; i < 2; i++) this.magic.trail(at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2.4)), colors, 0.9);
      }
      return (left -= dt) > 0;
    });
  }

  /** A permanent lands; one that was cast bursts in its colours too, a bigger creature more. */
  land(p: Spot, width: number, colors: string, cast: boolean, power = 0, commander = false): void {
    const at = this.at(p), s = this.scale(width);
    this.fx.etb(at, colorFor(colors), s * (commander ? 1.5 : 1));
    if (cast) this.magic.burst(at, colors, 0.7 + Math.min(0.8, power / 6));
    if (commander) this.fx.shockwave(at, colorFor(colors), 1.4);
  }

  /** A spell with no card to leave behind goes off where it stands. */
  burst(p: Spot, colors: string, strength: number): void {
    this.magic.burst(this.at(p), colors, strength);
  }

  bolt(from: Spot, to: Spot, colors: string): Promise<void> {
    return this.magic.bolt(this.at(from), this.at(to), colors, 0.5);
  }

  death(p: Spot, width: number, exile: boolean): void {
    this.fx[exile ? 'exile' : 'death'](this.at(p), this.scale(width));
  }

  /** A blow lands: sparks, and on a player blood and a ring. */
  hit(p: Spot, amount: number, from: Spot | null, player: boolean): void {
    const at = this.at(p);
    this.fx.impact(at, '#ffb35a', Math.min(amount, 8) * 0.5);
    if (!player) return;
    this.fx.shockwave(at, '#ff5a2a', Math.min(amount / 5, 2));
    this.magic.wound(at, Math.min(amount, 10), from && this.at(from), true);
  }

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const dt = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;
    const live = this.followers.size > 0 || this.busy.some((b) => b()) || gsap.globalTimeline.getChildren(false, true, true).length > 0;
    // nothing about: one last empty frame, then rest
    if (!live && this.clean) return;
    this.time += dt;
    for (const f of this.followers) if (!f(dt)) this.followers.delete(f);
    for (const t of this.tickers) t(dt, this.time);
    this.renderer.setRenderTarget(this.target);
    this.renderer.clear();
    if (live) this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.flat, this.lens);
    this.clean = !live;
    this.canvas.dataset.live = live ? '1' : '';
  };
}
