import * as THREE from 'three';
import gsap from 'gsap';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { createPalmPass, PALM_DURATION, PALM_IMPACT } from './counterPalm';
import { onSettings, settings } from '../settings';
import { uiZoom } from '../uiScale';
import { LEAN, measurePhone, phone, phoneDistance, unit, watchCutout } from './phone';
import { blenderFloor, DIMIR_GROUND, envInfo, floorFragment, RITUAL_FLOOR, type EnvId } from './environments';
import { ShoalsLife } from './shoalsLife';
import { Platforms } from './platforms';
import { ClassicBoard } from './classicBoard';
import { seating } from './layout';
import { Insets } from './insets';
import { ArenaSet, BOROS, DIMIR, ORZHOV, RITUAL, SELESNYA } from './arenaSet';

// Camera framing measured from Arena's battlefield scenes (docs/arena-reference.md).
export const CAMERA_FOV = 34;
const CAMERA_POS = new THREE.Vector3(0, 47.5, 18);
const CAMERA_TARGET = new THREE.Vector3(0, 0, 0.71);
const DESIGN_ASPECT = 16 / 9;
/** Each colour of Magic as light (linear RGB), for the ground shaders' identity() (environments.ts). */
const MANA_LIGHT: Record<string, [number, number, number]> = {
  W: [1.0, 0.76, 0.36],
  U: [0.08, 0.36, 1.0],
  B: [0.48, 0.1, 0.9],
  R: [1.0, 0.24, 0.03],
  G: [0.14, 0.85, 0.12],
};
const COLORLESS_LIGHT: [number, number, number] = [0.62, 0.64, 0.72];

/**
 * Where the camera looks: a point on the table, the compass direction it looks from (yaw 0 = from your
 * side), how far away it is, and how steeply it looks down. The local hand rides along with the camera.
 */
export interface CameraView {
  target: THREE.Vector3;
  yaw: number;
  dist: number;
  pitch: number;
}

/** Arena's duel framing. */
export const HOME_VIEW: CameraView = {
  target: CAMERA_TARGET.clone(),
  yaw: 0,
  dist: CAMERA_POS.distanceTo(CAMERA_TARGET),
  pitch: Math.atan2(CAMERA_POS.y - CAMERA_TARGET.y, CAMERA_POS.z - CAMERA_TARGET.z),
};

/**
 * The ritual circle's: lower, looking across the clearing instead of down on it, so the medallion lies as an ellipse, the
 * candles and the trees stand up, and the demon is seen rising rather than from above.
 */
const LOW_VIEW: CameraView = { target: new THREE.Vector3(0, 0, 0.35), yaw: 0, dist: 52.5, pitch: 1.0 };

/** How a duel is framed in an arena, and how much lower than usual the camera sits there in bigger games. */
export function homeView(env: EnvId | null): CameraView {
  return env === 'ritual' ? LOW_VIEW : HOME_VIEW;
}
export function lowered(env: EnvId | null): number {
  return env === 'ritual' ? 0.17 : 0;
}

export function cameraPosition(v: CameraView, out = new THREE.Vector3()): THREE.Vector3 {
  const flat = Math.cos(v.pitch) * v.dist;
  return out.set(v.target.x + Math.sin(v.yaw) * flat, v.target.y + Math.sin(v.pitch) * v.dist, v.target.z + Math.cos(v.yaw) * flat);
}

/** the visitor's motion preference (the menus' camera drift holds still for it) */
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Camera layer for screen-space cards, rendered after post-processing. */
export const OVERLAY_LAYER = 1;

/**
 * Pixels per CSS pixel, counted in screen points, not CSS pixels: the interface size zooms the page (uiScale.ts),
 * which raises devicePixelRatio without adding any pixels to the screen.
 * The canvas always has the screen's full sharpness (up to 2 pixels per point), so the hand, stack and command
 * cards, drawn straight to it after post-processing, stay readable. The resolution setting governs only the 3D
 * scene behind them (the composer's buffers): High at the canvas's sharpness, Standard at 1 pixel per point,
 * scaled up by the final pass.
 */
function canvasRatio(): number {
  return Math.min(window.devicePixelRatio, 2 * uiZoom());
}
function sceneRatio(resolution = settings.resolution): number {
  return resolution === 'high' ? canvasRatio() : Math.min(window.devicePixelRatio, uiZoom());
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  /**
   * The same scene under a root of its own, for the hand's pass (renderOverlay). three keeps its lighting state per
   * root, and no light reaches that pass: drawn from one root, the two passes undid each other's state and every lit
   * material was set up again for every draw of every frame.
   */
  private readonly overlay = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** Children of this group stay fixed to the screen (the local hand lives here). */
  readonly cameraRig = new THREE.Group();
  private readonly composer: EffectComposer;
  /** the composer's pixels per CSS pixel (sceneRatio), which may be fewer than the canvas's */
  private composerRatio = 1;
  private readonly bloom: UnrealBloomPass;
  private readonly hitPass: ShaderPass;
  /** the counterspell palm (counterPalm.ts), and how far into it we are (seconds; <0 when not running) */
  private readonly palmPass: ShaderPass;
  private palmT = -1;
  private palmDone: (() => void) | null = null;
  private hitAmt = 0;
  private spotAmt = 0;
  private readonly tickers = new Set<(dt: number, t: number) => void>();
  /** pictures of other parts of the table, over the scene (game/offscreen.ts) */
  readonly insets = new Insets(this);
  /** drawn once the camera is placed, before the scene (Mist, Mirror) */
  readonly beforeDraw = new Set<() => void>();
  private readonly timer = new THREE.Timer();
  private tableMaterial!: THREE.ShaderMaterial;
  private matColorKey = '';
  private keyLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  /** the battlefield's environment (settings.environment) and what moves on it */
  private env: EnvId | null = null;
  private motes!: THREE.Points;
  private shoals!: ShoalsLife;
  /** the Blender-built arenas' sets round the table (props, the sunlight in the air) */
  private ritual!: ArenaSet;
  private orzhov!: ArenaSet;
  private selesnya!: ArenaSet;
  private boros!: ArenaSet;
  private dimir!: ArenaSet;
  /** the hideout's play areas, and the trapdoors they are */
  platforms!: Platforms;
  /** the Classic board's panels */
  board!: ClassicBoard;
  /** the floor, and what catches the shadows on it */
  private table!: THREE.Mesh;
  private catcher!: THREE.Mesh;
  /** the floor texture and lightmap the current environment wants (one arriving late for another is set aside) */
  private wantFloor = '';
  private wantLight = '';
  private wantDetail = '';
  private readonly lightTextures = new Map<string, THREE.Texture>();
  /** each environment's floor texture, loaded when first needed (the ritual painting, the basilica's floor) */
  private readonly floorTextures = new Map<string, THREE.Texture>();
  private lastMats: THREE.Vector4[] = [];
  private shake = 0;
  /** the view the menus' slow camera drift started from (null: not drifting), and how long it has drifted */
  private attractFrom: CameraView | null = null;
  private attractT = 0;
  /** the current camera view; tweened by setView */
  readonly view: CameraView = { ...HOME_VIEW, target: HOME_VIEW.target.clone() };
  private viewTween: gsap.core.Tween | null = null;
  private readonly basePos = new THREE.Vector3();
  /** a scratch camera for framing calculations */
  private readonly probe = new THREE.PerspectiveCamera();
  /** frame-rate governor: when the next frame is due (ms), and until when the table counts as moving */
  private nextFrameAt = 0;
  private wakeUntil = 0;
  /** something opaque lies over the whole table (the start screen's art): two frames a second keep it ready to be seen */
  private covered = false;
  /** when something last moved, or was touched */
  private movedAt = 0;
  setCovered(on: boolean): void {
    if (this.covered && !on) this.nextFrameAt = 0;
    this.covered = on;
    this.wake();
  }
  /** idle frames since shadows were last drawn */
  private idleShadowFrames = 0;
  /** other systems that are mid-animation (particles still alive...) */
  private readonly busyChecks = new Set<() => boolean>();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(canvasRatio());
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // shadows are drawn only on frames where something may have moved (see frame())
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, 16 / 9, 4, 400);
    this.camera.position.copy(cameraPosition(this.view));
    this.camera.lookAt(this.view.target);
    this.camera.add(this.cameraRig);
    this.scene.add(this.camera);

    this.scene.background = new THREE.Color('#07060a');
    this.scene.fog = new THREE.Fog('#07060a', 70, 140);
    // (only listed, not added: the scene stays its own root)
    this.overlay.children.push(this.scene);
    this.overlay.fog = this.scene.fog;

    this.buildLights();
    this.buildTable();
    this.buildMotes();
    this.shoals = new ShoalsLife(this);
    this.ritual = new ArenaSet(this, RITUAL);
    this.orzhov = new ArenaSet(this, ORZHOV);
    this.selesnya = new ArenaSet(this, SELESNYA);
    this.boros = new ArenaSet(this, BOROS);
    this.dimir = new ArenaSet(this, DIMIR);
    this.platforms = new Platforms(this, () => this.dimir.refreshMirror());

    this.board = new ClassicBoard(this);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.45, 0.35, 1.02);
    this.composer.addPass(this.bloom);
    this.hitPass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null }, uAmt: { value: 0 }, uCenter: { value: new THREE.Vector2(0.5, 0.5) },
        uSpot: { value: 0 }, uSpotTint: { value: new THREE.Color('#2a1a4a') }, uAspect: { value: 1 },
      },
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform float uAmt; uniform vec2 uCenter; varying vec2 vUv;
        uniform float uSpot; uniform vec3 uSpotTint; uniform float uAspect;
        void main() {
          vec2 dir = vUv - uCenter;
          vec2 off = dir * uAmt * 0.03;
          vec3 col = vec3(0.0);
          for (int i = 0; i < 6; i++) {
            vec2 uv = vUv - dir * uAmt * 0.05 * (float(i) / 5.0);
            col.r += texture2D(tDiffuse, uv + off).r;
            col.g += texture2D(tDiffuse, uv).g;
            col.b += texture2D(tDiffuse, uv - off).b;
          }
          col /= 6.0;
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          col = mix(col, vec3(lum) * vec3(1.15, 0.85, 0.82), clamp(uAmt * 0.3, 0.0, 0.35));
          float vig = smoothstep(0.55, 1.05, length((vUv - 0.5) * vec2(1.25, 1.0)) * 1.4);
          col = mix(col, col * vec3(0.9, 0.18, 0.14) + vec3(0.22, 0.0, 0.0), vig * clamp(uAmt, 0.0, 1.0) * 0.75);
          // the spotlight (a commander being cast): the fringes sink into a tinted dark, a round pool of
          // light left in the middle of the screen
          if (uSpot > 0.0) {
            float r = length((vUv - vec2(0.5, 0.52)) * vec2(uAspect, 1.0));
            float fringe = smoothstep(0.32, 0.95, r);
            col = mix(col, col * 0.22 + uSpotTint * 0.06, fringe * uSpot);
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.hitPass.enabled = false;
    this.composer.addPass(this.hitPass);
    this.palmPass = createPalmPass();
    this.composer.addPass(this.palmPass);
    this.composer.addPass(new OutputPass());

    window.addEventListener('resize', () => this.resize());
    if (phone.on) watchCutout(() => window.dispatchEvent(new Event('resize')));
    // anything the player does may move something: draw at the full rate for a moment. A pointer merely moving
    // doesn't: nothing follows it unless a button is held (dragging a card, aiming an attacker), hovering onto a
    // card wakes the table itself (input.ts) and the hand's hover lift is a gsap tween, which counts by itself.
    // Waking on every move kept the table at 60 fps the whole time the mouse was in use, for no visible gain.
    for (const ev of ['pointerdown', 'wheel', 'keydown'] as const) window.addEventListener(ev, () => this.wake(), { passive: true });
    window.addEventListener('pointermove', (e) => e.buttons !== 0 && this.wake(), { passive: true });
    onSettings((st) => {
      if (this.composerRatio !== sceneRatio(st.resolution)) this.resize();
      this.setEnvironment(st.environment);
      const low = st.floorDetail === 'low';
      if (('LOW_DETAIL' in this.tableMaterial.defines) !== low) {
        if (low) this.tableMaterial.defines.LOW_DETAIL = '';
        else delete this.tableMaterial.defines.LOW_DETAIL;
        this.tableMaterial.needsUpdate = true;
      }
      this.wake();
    });
    this.resize();
    requestAnimationFrame(this.loop);
  }

  /** Draw at the full frame rate for a while (seconds): input, incoming changes. */
  wake(seconds = 0.6): void {
    this.wakeUntil = Math.max(this.wakeUntil, performance.now() + seconds * 1000);
  }

  /** Register a check for something mid-animation that gsap doesn't drive (live particles). */
  onBusy(check: () => boolean): void {
    this.busyChecks.add(check);
  }

  /** Something on screen is moving fast enough to want the full frame rate. */
  private moving(now: number): boolean {
    if (now < this.wakeUntil || this.shake > 0.001 || this.hitAmt > 0.002 || this.palmT >= 0) return true;
    // card flights, camera glides, counters: gsap removes finished tweens from its global timeline
    if (gsap.globalTimeline.getChildren(false, true, true).length > 0) return true;
    for (const busy of this.busyChecks) if (busy()) return true;
    return false;
  }

  /** Milliseconds between frames under the frame-rate setting; 0 = every display refresh. */
  private frameInterval(moving: boolean): number {
    if (this.covered) return 500;
    switch (settings.frameRate) {
      case 'max':
        return 0;
      case '60':
        return 1000 / 60;
      case '30':
        return 1000 / 30;
      default:
        // (a phone's table that has been still a while: what drifts on it is slow, and every frame is warmth in the hand)
        return moving ? 1000 / 60 : phone.on && performance.now() - this.movedAt > 3000 ? 1000 / 15 : 1000 / 30;
    }
  }

  onTick(fn: (dt: number, t: number) => void): () => void {
    this.tickers.add(fn);
    return () => this.tickers.delete(fn);
  }

  /** A quick zoom toward the table and back, for heavy hits; strength ~0–1. */
  punch(strength: number): void {
    const cam = this.camera;
    const peak = 1 + 0.05 * Math.min(1, strength);
    const st = { z: cam.zoom };
    const apply = () => {
      cam.zoom = st.z;
      cam.updateProjectionMatrix();
    };
    gsap.timeline().to(st, { z: peak, duration: 0.08, ease: 'power2.out', onUpdate: apply }).to(st, { z: 1, duration: 0.45, ease: 'power2.inOut', onUpdate: apply });
  }

  /**
   * A blow that rattles the picture: colour splits and smears outward from where it landed, the frame
   * drains toward red at the edges, and it all snaps back. strength ~0.2–1.2; at = screen point (0–1, y up).
   */
  hitPulse(strength: number, at?: { x: number; y: number }): void {
    if (strength > this.hitAmt) {
      this.hitAmt = strength;
      if (at) this.hitPass.uniforms.uCenter.value.set(at.x, at.y);
      else this.hitPass.uniforms.uCenter.value.set(0.5, 0.5);
    }
  }

  /**
   * The commander spotlight's vignette: 0 (off) to 1, the fringes darkened and tinted toward `tint`. The
   * caller tweens it (gsap), which also keeps the frame rate up while it changes.
   */
  setSpotlight(amount: number, tint?: THREE.ColorRepresentation): void {
    this.spotAmt = Math.max(0, Math.min(1, amount));
    if (tint !== undefined) this.hitPass.uniforms.uSpotTint.value.set(tint);
    this.wake();
  }

  /**
   * Behind the menus: the camera pulls back a little and sways slowly over the empty battlefield, so the menus
   * stand over a living table. Turned off, the view it started from comes back.
   */
  setAttract(on: boolean): void {
    if (on && !this.attractFrom) {
      this.viewTween?.kill();
      this.attractFrom = { ...this.view, target: this.view.target.clone() };
      this.attractT = 0;
    } else if (!on && this.attractFrom) {
      const from = this.attractFrom;
      this.attractFrom = null;
      this.setView(from, 0);
    }
  }

  /** Glide the camera to a view (seconds; 0 = cut). Yaw takes the short way round. */
  setView(v: CameraView, duration = 0.9): void {
    this.viewTween?.kill();
    // (behind the menus: the drift goes on from here)
    if (this.attractFrom) {
      this.attractFrom = { ...v, target: v.target.clone() };
      return;
    }
    const from = this.view;
    let yaw = v.yaw;
    while (yaw - from.yaw > Math.PI) yaw -= Math.PI * 2;
    while (yaw - from.yaw < -Math.PI) yaw += Math.PI * 2;
    if (duration <= 0) {
      from.target.copy(v.target);
      Object.assign(from, { yaw, dist: v.dist, pitch: v.pitch });
      return;
    }
    const st = { tx: from.target.x, ty: from.target.y, tz: from.target.z, yaw: from.yaw, dist: from.dist, pitch: from.pitch };
    this.viewTween = gsap.to(st, {
      tx: v.target.x,
      ty: v.target.y,
      tz: v.target.z,
      yaw,
      dist: v.dist,
      pitch: v.pitch,
      duration,
      ease: 'power2.inOut',
      onUpdate: () => {
        from.target.set(st.tx, st.ty, st.tz);
        from.yaw = st.yaw;
        from.dist = st.dist;
        from.pitch = st.pitch;
      },
    });
  }

  /** Normalised screen positions (-1..1) of world points as seen from a view, without moving the camera. */
  projectFrom(v: CameraView, points: THREE.Vector3[]): THREE.Vector3[] {
    const c = this.probe;
    c.fov = this.camera.fov;
    c.aspect = this.camera.aspect;
    c.near = this.camera.near;
    c.far = this.camera.far;
    c.updateProjectionMatrix();
    c.position.copy(cameraPosition(v));
    c.lookAt(v.target);
    c.updateMatrixWorld(true);
    return points.map((p) => p.clone().project(c));
  }

  /**
   * Each mat's commander's colour identity, for the ground shaders' identity() (WUBRG letters, tableMats order):
   * one colour flows alone, several drift around the mat as a gradient. No identity keeps molten orange.
   */
  setMatColors(identities: (string | undefined)[]): void {
    const key = identities.map((id) => id ?? '-').join('|');
    if (key === this.matColorKey) return;
    this.matColorKey = key;
    const u = this.tableMaterial.uniforms;
    const n = [0, 0, 0, 0];
    identities.slice(0, 4).forEach((id, i) => {
      if (id === undefined) return;
      const cols = id === '' ? [COLORLESS_LIGHT] : [...id].map((c) => MANA_LIGHT[c]).filter(Boolean);
      cols.slice(0, 5).forEach((c, k) => (u.uMatCols.value[i * 5 + k] as THREE.Color).setRGB(c[0], c[1], c[2]));
      n[i] = Math.min(5, cols.length);
    });
    u.uMatColN.value = n;
  }

  /**
   * The battlefield's environment: its floor shader, what's beyond it, and what moves on it (embers for the
   * ritual arena, the Blender arenas' sets and sunlight; the shoals' water moves in the floor itself).
   */
  setEnvironment(id: EnvId): void {
    // a phone's boards are the Classic board's
    if (phone.on) id = 'classic';
    if (id === this.env) return;
    this.env = id;
    const info = envInfo(id);
    this.tableMaterial.fragmentShader = floorFragment(id);
    this.tableMaterial.needsUpdate = true;
    (this.scene.background as THREE.Color).set(info.sky);
    (this.scene.fog as THREE.Fog).color.set(info.sky);
    this.motes.visible = id === 'ritual' && settings.particles !== 'off';
    this.shoals.setActive(false);
    this.shoals.setActive(id === 'shoals');
    this.ritual.setActive(id === 'ritual');
    this.orzhov.setActive(id === 'orzhov');
    this.selesnya.setActive(id === 'selesnya');
    this.boros.setActive(id === 'boros');
    this.dimir.setActive(id === 'dimir');
    this.platforms.setActive(id === 'dimir');
    // (its seats are panels side by side, not places round a table)
    seating.grid = id === 'classic';
    this.board.setActive(id === 'classic');
    // the hideout's water lies below the table, whose level its platforms stand at
    const ground = id === 'dimir' ? DIMIR_GROUND : 0;
    // (the Classic board's panels float a little over theirs)
    this.table.position.y = id === 'classic' ? -0.7 : ground - 0.02;
    this.catcher.position.y = ground - 0.01;
    // (the platforms hide much of it: drawn first, they save shading it there)
    this.table.renderOrder = id === 'dimir' ? 1 : 0;
    // the sun: in the fortress low in the afternoon over the right-hand wall, a little toward the gatehouse (as its
    // floor was rendered: arenas/boros/fortress.py SUN_FROM), golden, so the props throw long shadows toward the near
    // left as the walls do; everywhere else from the left and behind you, as it always was
    if (id === 'boros') {
      this.keyLight.position.set(95, 30.6, -31).setLength(60);
      this.keyLight.color.set('#ffcf98');
    } else if (id === 'dimir') {
      // in the hideout, the cold light the shafts are made of: over the far left (arenas/dimir/hideout.py SUN_FROM)
      this.keyLight.position.set(-63, 62, -47).setLength(60);
      this.keyLight.color.set('#cfe2ff');
    } else if (id === 'ritual') {
      // the clearing's moon, over the far left (arenas/ritual/clearing.py SUN_FROM)
      this.keyLight.position.set(-58, 64, -50).setLength(60);
      this.keyLight.color.set('#cfc6ff');
    } else if (id === 'classic') {
      // a plain white studio lamp, high over your left shoulder: the cards in their own colours
      this.keyLight.position.set(-16, 52, 14).setLength(60);
      this.keyLight.color.set('#ffffff');
    } else {
      this.keyLight.position.set(-14, 40, 22);
      // in the enclave, sunlight come down through leaves: a warmer gold
      this.keyLight.color.set(id === 'selesnya' ? '#ffdca0' : '#ffe6c4');
    }
    this.keyLight.intensity = id === 'boros' ? 2.9 : id === 'dimir' ? 2.0 : id === 'ritual' ? 1.7 : 2.1;
    this.renderer.toneMappingExposure = id === 'boros' ? 1.12 : id === 'selesnya' ? 0.98 : 1.05;
    const bf = blenderFloor(id);
    if (bf) {
      this.useFloorTexture(bf.src);
      this.useLightmap(bf.light);
    }
    this.useGoldMask(bf?.gold ?? null);
    this.useMaps(bf);
    this.useDetail(bf?.detail ?? null, bf?.detailSize ?? 12);
    this.placeFloor();
    // daylight for the open-air tables: a brighter, neutral sky over the cards, the ground's colour beneath
    if (id === 'ritual') {
      // a moonlit clearing: a violet night sky over the cards, a little of the candles' gold from below
      this.hemiLight.color.set('#cfc8f4');
      this.hemiLight.groundColor.set('#2c1c10');
      this.hemiLight.intensity = 0.62;
    } else if (id === 'classic') {
      this.hemiLight.color.set('#f2f6ff');
      this.hemiLight.groundColor.set('#20242e');
      this.hemiLight.intensity = 0.7;
    } else if (id === 'orzhov') {
      // indoors: warm candlelit stone, a little gold coming up off the marble
      this.hemiLight.color.set('#ffe9cc');
      this.hemiLight.groundColor.set('#3a2a18');
      this.hemiLight.intensity = 0.6;
    } else if (id === 'boros') {
      // an open courtyard late in the day: a pale sky over the cards (the shade's light), sun-baked sandstone below
      this.hemiLight.color.set('#e2e4ea');
      this.hemiLight.groundColor.set('#8a6234');
      this.hemiLight.intensity = 0.8;
    } else if (id === 'dimir') {
      // under dead trees in the mist: a dim, blue-grey light from above, black water beneath
      this.hemiLight.color.set('#b4c8e2');
      this.hemiLight.groundColor.set('#121c2c');
      this.hemiLight.intensity = 0.7;
    } else if (id === 'selesnya') {
      // a clearing in deep woods: the shade's light is the canopy's green, dim, with dark moss below; the sun
      // (the key light, warmer here) does the rest
      this.hemiLight.color.set('#c8deb0');
      this.hemiLight.groundColor.set('#18220c');
      this.hemiLight.intensity = 0.4;
    } else {
      this.hemiLight.color.set('#e4f6ff');
      this.hemiLight.groundColor.set('#7a6a46');
      this.hemiLight.intensity = 0.75;
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.onEnvironment?.();
    this.wake();
  }

  /** Called when the arena changes: the camera sees each from its own height (camera.ts). */
  onEnvironment: (() => void) | null = null;

  /** The floor shader's uniforms, for what lives on it (ShoalsLife, the Blender arenas' sets). */
  get lifeUniforms(): Record<string, THREE.IUniform> {
    return this.tableMaterial.uniforms;
  }

  /** The current environment. */
  environment(): EnvId {
    return this.env ?? 'ritual';
  }

  /**
   * A lost player's mat (by tableMats index) in the Blender arenas or the shoals: withered, burnt away, under the tide (0..1),
   * over `seconds`, or at once. Resolves when it's done. (In the ritual circle, demon.ts drives it.)
   */
  setMatLost(index: number, seconds = 0, ease = 'sine.inOut'): Promise<void> {
    const u = this.tableMaterial.uniforms.uMatLost;
    if (index < 0 || index > 3) return Promise.resolve();
    if (seconds <= 0) {
      u.value[index] = 1;
      this.wake();
      return Promise.resolve();
    }
    const st = { v: u.value[index] as number };
    return new Promise((resolve) => {
      gsap.to(st, { v: 1, duration: seconds, ease, onUpdate: () => void (u.value[index] = st.v), onComplete: () => resolve() });
    });
  }

  /** A new game: every mat whole again. */
  clearMatLost(): void {
    this.tableMaterial.uniforms.uMatLost.value = [0, 0, 0, 0];
    for (const v of this.tableMaterial.uniforms.uRift.value as THREE.Vector4[]) v.set(0, 0, 0, 0);
  }

  /** The floor isn't drawn inside these world boxes (minX, minZ, maxX, maxZ): the hideout's shafts (Platforms). */
  setFloorHoles(holes: THREE.Vector4[]): void {
    const u = this.tableMaterial.uniforms;
    holes.slice(0, 4).forEach((h, i) => (u.uHoles.value[i] as THREE.Vector4).copy(h));
    u.uHoleCount.value = Math.min(4, holes.length);
  }

  /**
   * Just where the mats and the ritual circle are, drawn on the floor: cheap
   * enough to call every frame while the table rearranges itself. setTableLayout does this and dresses the rest.
   */
  setTableShape(mats: THREE.Vector4[], circle: { x: number; z: number; r: number }): void {
    const u = this.tableMaterial.uniforms;
    const list = mats.slice(0, 4).map((m) => m.clone());
    while (list.length < 4) list.push(new THREE.Vector4());
    u.uMats.value = list;
    u.uMatCount.value = Math.min(4, mats.length);
    u.uCircle.value.set(circle.x, circle.z, circle.r);
    this.placeFloor();
    this.wake();
  }

  /**
   * Where a Blender arena's floor lies, from the table's circle: its medallion centred on it, the floor scaled with it.
   */
  private placeFloor(): void {
    const u = this.tableMaterial.uniforms;
    const c = u.uCircle.value as THREE.Vector3;
    const bf = this.env ? blenderFloor(this.env) : null;
    if (!bf) return;
    const k = c.z / bf.ringR;
    u.uFloorRect.value.set(c.x, c.y, bf.w * k, bf.h * k);
  }

  /** Put an environment's floor texture under the floor shader (it shows once loaded; until then, plain stone). */
  private useFloorTexture(src: string): void {
    const u = this.tableMaterial.uniforms;
    this.wantFloor = src;
    const have = this.floorTextures.get(src);
    if (have) {
      u.uFloor.value = have;
      u.uHasFloor.value = 1;
      return;
    }
    u.uHasFloor.value = 0;
    new THREE.TextureLoader().load(src, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      this.floorTextures.set(src, tex);
      // still wanted (the environment may have changed again while it loaded)
      if (this.wantFloor === src) {
        u.uFloor.value = tex;
        u.uHasFloor.value = 1;
        this.wake();
      }
    });
  }

  /** A Blender arena's detail tile for its mats (repeating), each loaded once; null: none. */
  private useDetail(src: string | null, size: number): void {
    const u = this.tableMaterial.uniforms;
    u.uDetailSize.value = size;
    this.wantDetail = src ?? '';
    if (!src) {
      u.uHasDetail.value = 0;
      return;
    }
    const have = this.lightTextures.get(src);
    if (have) {
      u.uDetail.value = have;
      u.uHasDetail.value = 1;
      return;
    }
    u.uHasDetail.value = 0;
    new THREE.TextureLoader().load(src, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      this.lightTextures.set(src, tex);
      if (this.wantDetail !== src) return;
      u.uDetail.value = tex;
      u.uHasDetail.value = 1;
      this.wake();
    });
  }

  /** Where a Blender arena's floor has gold (a mask, white on the gold), each loaded once; null: none. */
  private wantGold = '';
  private useGoldMask(src: string | null): void {
    const u = this.tableMaterial.uniforms;
    this.wantGold = src ?? '';
    u.uHasGold.value = 0;
    if (!src) return;
    const have = this.lightTextures.get(src);
    if (have) {
      u.uGold.value = have;
      u.uHasGold.value = 1;
      return;
    }
    new THREE.TextureLoader().load(src, (tex) => {
      // a mask, not a colour: linear
      this.lightTextures.set(src, tex);
      if (this.wantGold !== src) return;
      u.uGold.value = tex;
      u.uHasGold.value = 1;
      this.wake();
    });
  }

  /**
   * The rest of a Blender arena's maps, each loaded once: how high its floor stands, what its water mirrors, what's
   * engraved in it (Dimir); its relief and the medallion's own (the ritual circle).
   */
  private wantMaps = '';
  private useMaps(bf: ReturnType<typeof blenderFloor>): void {
    const u = this.tableMaterial.uniforms;
    this.wantMaps = bf?.src ?? '';
    for (const [name, src] of [['Height', bf?.height], ['Canopy', bf?.canopy], ['Carve', bf?.carve], ['Dais', bf?.dais], ['DaisRelief', bf?.daisRelief], ['DaisGlow', bf?.daisGlow]] as const) {
      u[`uHas${name}`].value = 0;
      if (!src) continue;
      const put = (tex: THREE.Texture) => {
        if (this.wantMaps !== bf!.src) return;
        u[`u${name}`].value = tex;
        u[`uHas${name}`].value = 1;
        this.wake();
      };
      const have = this.lightTextures.get(src);
      if (have) {
        put(have);
        continue;
      }
      new THREE.TextureLoader().load(src, (tex) => {
        if (name === 'Canopy' || name === 'Dais') tex.colorSpace = THREE.SRGBColorSpace;
        if (name.startsWith('Dais') || src === RITUAL_FLOOR.height) tex.anisotropy = 8;
        // (grey: one byte a pixel on the graphics card, not four)
        if (src.includes('relief')) tex.format = THREE.RedFormat;
        this.lightTextures.set(src, tex);
        put(tex);
      });
    }
  }

  /** A Blender arena's lightmap (the light on its floor, on a white floor), each loaded once. */
  private useLightmap(src: string): void {
    const u = this.tableMaterial.uniforms;
    this.wantLight = src;
    const have = this.lightTextures.get(src);
    if (have) {
      u.uFloorLight.value = have;
      u.uHasLight.value = 1;
      return;
    }
    u.uHasLight.value = 0;
    new THREE.TextureLoader().load(src, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      this.lightTextures.set(src, tex);
      if (this.wantLight !== src) return;
      u.uFloorLight.value = tex;
      u.uHasLight.value = 1;
      this.wake();
    });
  }

  /** The circle setTableShape last drew. */
  tableCircle(): { x: number; z: number; r: number } {
    const c = this.tableMaterial.uniforms.uCircle.value as THREE.Vector3;
    return { x: c.x, z: c.y, r: c.z };
  }

  /** The mats setTableShape last drew (world boxes, tableMats order). */
  tableMatsShown(): THREE.Vector4[] {
    const u = this.tableMaterial.uniforms;
    return (u.uMats.value as THREE.Vector4[]).slice(0, u.uMatCount.value as number).map((m) => m.clone());
  }

  /** The lost-mat state (grown over / under the tide) of each mat, tableMats order: to carry over when mats go. */
  matLost(): number[] {
    return [...(this.tableMaterial.uniforms.uMatLost.value as number[])];
  }

  setMatLostAll(values: number[]): void {
    const v = values.slice(0, 4);
    while (v.length < 4) v.push(0);
    this.tableMaterial.uniforms.uMatLost.value = v;
    this.wake();
  }

  /**
   * Table dressing for the seat arrangement: battlefield mats (world boxes minX, minZ, maxX, maxZ), the
   * ritual circle at the centre, and shadow coverage wide enough for every seat.
   */
  setTableLayout(mats: THREE.Vector4[], circle: { x: number; z: number; r: number }): void {
    this.setTableShape(mats, circle);
    this.lastMats = mats.slice(0, 4);
    this.shoals.setMats(this.lastMats);
    this.ritual.setMats(this.lastMats);
    this.orzhov.setMats(this.lastMats);
    this.selesnya.setMats(this.lastMats);
    this.boros.setMats(this.lastMats);
    this.dimir.setMats(this.lastMats);
    let minX = -34, maxX = 34, minZ = -26, maxZ = 26;
    for (const m of mats) {
      minX = Math.min(minX, m.x - 6);
      minZ = Math.min(minZ, m.y - 6);
      maxX = Math.max(maxX, m.z + 6);
      maxZ = Math.max(maxZ, m.w + 6);
    }
    const sc = this.keyLight.shadow.camera;
    const half = phone.on ? 20 : Math.max(-minX, maxX, -minZ, maxZ);
    sc.left = -half;
    sc.right = half;
    sc.top = half;
    sc.bottom = -half;
    sc.far = 90 + half;
    sc.updateProjectionMatrix();
    this.keyLight.shadow.mapSize.set(half > 40 ? 4096 : 2048, half > 40 ? 4096 : 2048);
    this.keyLight.shadow.map?.dispose();
    this.keyLight.shadow.map = null;
    this.renderer.shadowMap.needsUpdate = true;
    this.wake();
  }

  /**
   * The counterspell palm: a phantasmal blue hand lands in the middle of the screen with a refractive ripple
   * running out from it (about 1.6 s). Resolves when it's over. lowDetail: fewer noise layers.
   */
  counterPalm(lowDetail = false): Promise<void> {
    this.palmDone?.();
    this.palmT = 0;
    this.palmPass.uniforms.uOctaves.value = lowDetail ? 2 : 4;
    this.palmPass.uniforms.uT.value = 0;
    this.palmPass.enabled = true;
    this.wake(PALM_DURATION + 0.2);
    return new Promise((resolve) => (this.palmDone = resolve));
  }

  /** A short camera jolt for heavy hits; strength ~0.2–1. */
  addShake(strength: number): void {
    this.shake = Math.min(1.2, this.shake + strength);
  }

  /** Whether the sun's shadow map exists yet (it's made as the scene is first drawn, and again after a new layout). */
  shadowsReady(): boolean {
    return !!this.keyLight.shadow.map;
  }

  /** The size in pixels of the buffer the 3D scene is drawn into. */
  sceneBuffer(out: THREE.Vector2): THREE.Vector2 {
    return out.set(this.composer.readBuffer.width, this.composer.readBuffer.height);
  }

  /** Height in pixels of the buffer the 3D scene is drawn into (for point sprites sized in table units). */
  sceneBufferHeight(): number {
    return window.innerHeight * this.composerRatio;
  }

  private resize(): void {
    // the interface size zooms the page, which changes the pixels behind each CSS pixel: keep the canvas sharp
    const ratio = canvasRatio();
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    if (phone.on) measurePhone();
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composerRatio = sceneRatio();
    this.composer.setPixelRatio(this.composerRatio);
    this.composer.setSize(w, h);
    this.bloom.setSize(w, h);
    const aspect = w / h;
    this.camera.aspect = aspect;
    this.hitPass.uniforms.uAspect.value = aspect;
    this.palmPass.uniforms.uAspect.value = aspect;
    // Arena frames for 16:9; on narrower windows widen the vertical FOV so the table's width still fits.
    if (aspect < DESIGN_ASPECT && !phone.on) {
      const halfH = Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV / 2)) * (DESIGN_ASPECT / aspect);
      this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfH));
    } else {
      this.camera.fov = CAMERA_FOV;
    }
    // (a phone's shifted lens: the camera stands below the middle of the screen, which it still shows in the middle)
    if (phone.on) this.camera.setViewOffset(w, h, 0, -LEAN * phoneDistance() * unit(), w, h);
    this.camera.updateProjectionMatrix();
  }

  /**
   * Asks for the next display refresh; while the table is still, only shortly before its next frame is due. Asking for
   * every one has the browser make a whole frame of the page 120 times a second (ProMotion) to draw 30 of them.
   */
  private refresh = 1000 / 60; // the display's refresh interval (ms): the shortest seen
  private lastRefresh = 0;
  private readonly loop = (now: number): void => {
    const gap = now - this.lastRefresh;
    this.lastRefresh = now;
    if (gap > 3 && gap < this.refresh) this.refresh = gap;
    this.frame(now);
    // asked for within one refresh of when it's due, the next refresh is the one. Only over the still table's long
    // waits: in motion a timer waking late would now and then drop a frame
    // (looking up 30 times a second at least, so that whatever starts to move is drawn as soon as ever)
    const wait = Math.min(this.nextFrameAt - performance.now(), this.covered ? 500 : 1000 / 30) - this.refresh * 0.7;
    if (wait > this.refresh) window.setTimeout(() => requestAnimationFrame(this.loop), wait);
    else requestAnimationFrame(this.loop);
  };

  private frame(now: number): void {
    // the display refreshes at 60-144 Hz; draw only as often as the setting asks (Auto: 60 fps while
    // anything moves, 30 when the table is still, where what drifts moves slowly enough to look the same)
    const moving = this.moving(now);
    if (moving) this.movedAt = now;
    const interval = this.frameInterval(moving);
    if (interval > 0) {
      // 1 ms early is fine: vsync timestamps jitter, and a frame missed by a hair would wait a whole refresh
      if (moving && !this.covered) this.nextFrameAt = Math.min(this.nextFrameAt, now + interval);
      if (now < this.nextFrameAt - 1) return;
      this.nextFrameAt += interval;
      if (this.nextFrameAt < now) this.nextFrameAt = now;
    }
    // shadows only change when something moves; while still, a slow refresh keeps flyers' bobbing shadows along
    if (moving || ++this.idleShadowFrames >= 3) {
      this.renderer.shadowMap.needsUpdate = true;
      this.idleShadowFrames = 0;
    }
    this.timer.update(now);
    const dt = Math.min(this.timer.getDelta(), 0.05);
    const t = this.timer.getElapsed();
    this.tableMaterial.uniforms.uTime.value = t;
    for (const fn of this.tickers) fn(dt, t);

    if (this.hitAmt > 0.002) {
      this.hitAmt *= Math.pow(0.004, dt);
    } else {
      this.hitAmt = 0;
    }
    // the pass runs only while a blow or the spotlight is showing
    this.hitPass.uniforms.uAmt.value = this.hitAmt;
    this.hitPass.uniforms.uSpot.value = this.spotAmt;
    this.hitPass.enabled = this.hitAmt > 0 || this.spotAmt > 0.002 || this.rehearsing;
    if (this.palmT >= 0) {
      const before = this.palmT;
      this.palmT += dt;
      // the landing: a jolt and a quick push in, as the ripple sets off
      if (before < PALM_IMPACT && this.palmT >= PALM_IMPACT) {
        this.addShake(0.55);
        this.punch(0.7);
      }
      if (this.palmT >= PALM_DURATION) {
        this.palmT = -1;
        this.palmPass.enabled = false;
        const done = this.palmDone;
        this.palmDone = null;
        done?.();
      } else {
        this.palmPass.uniforms.uT.value = this.palmT;
        this.palmPass.enabled = true;
      }
    }
    if (this.attractFrom) {
      const a = this.attractFrom;
      this.attractT += REDUCED_MOTION.matches ? 0 : dt;
      const k = this.attractT;
      this.view.target.copy(a.target);
      this.view.yaw = a.yaw + Math.sin(k * 0.045) * 0.32;
      this.view.dist = a.dist * (1.12 + Math.sin(k * 0.031) * 0.04);
      this.view.pitch = a.pitch - 0.06 + Math.sin(k * 0.037) * 0.03;
    }
    cameraPosition(this.view, this.basePos);
    if (phone.on) {
      const d = phoneDistance() * (this.view.dist / 60);
      this.view.dist = 60;
      this.basePos.set(0, d, LEAN * d);
    }
    // fog starts beyond whatever the camera is framing, however far back it has pulled
    const fog = this.scene.fog as THREE.Fog;
    fog.near = this.view.dist + 20;
    fog.far = this.view.dist + 90;
    this.camera.position.copy(this.basePos);
    if (this.shake > 0.001) {
      const s = this.shake * this.shake * 0.35;
      this.camera.position.add(new THREE.Vector3((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s));
      this.shake *= Math.pow(0.02, dt);
    } else {
      this.shake = 0;
    }
    if (phone.on) this.camera.rotation.set(-Math.PI / 2, 0, 0);
    else this.camera.lookAt(this.view.target);
    // what's drawn from this frame's camera before the scene is: the hideout's mist, and its water's mirror
    for (const fn of this.beforeDraw) fn();
    this.composer.render(dt);
    this.insets.draw(this.composerRatio);
    this.renderOverlay();
    this.keepPrograms();
    if (this.drawn.length) for (const done of this.drawn.splice(0)) done();
  }

  /** programs already held on to (keepPrograms) */
  private readonly kept = new WeakSet<object>();
  /**
   * three throws a shader program away with the last material using it, and an effect's material goes when it's over: the
   * same few were compiled again at every spell and blow, hundreds of times a game, each a small hitch. Counted as used
   * once more than they are, they stay.
   */
  private keepPrograms(): void {
    for (const p of this.renderer.info.programs ?? []) {
      if (this.kept.has(p)) continue;
      this.kept.add(p);
      (p as unknown as { usedTimes: number }).usedTimes++;
    }
  }

  /** called once the next frame has been drawn */
  private readonly drawn: (() => void)[] = [];
  private rehearsing = false;
  /**
   * Draws things once where nobody sees them, so that their shaders are made now and not in the middle of a game, where
   * the first of each stops everything for a moment. Each step makes some (or starts effects that add their own) and has
   * a frame to itself. They must be placed out of sight.
   */
  async rehearse(steps: (() => (THREE.Object3D | null)[] | void)[]): Promise<void> {
    // (a page in the background draws nothing: it goes on without)
    const frame = () => new Promise<void>((resolve) => {
      this.wake(0.5);
      this.drawn.push(resolve);
      window.setTimeout(resolve, 1500);
    });
    this.rehearsing = true;
    this.palmPass.enabled = true;
    await frame();
    this.palmPass.enabled = this.palmT >= 0;
    this.rehearsing = false;
    for (const step of steps) {
      const before = new Set(this.scene.children);
      const made = (step() ?? []).filter((o): o is THREE.Object3D => !!o);
      if (made.length) this.scene.add(...made);
      for (const o of this.scene.children) if (!before.has(o)) o.traverse((x) => (x.frustumCulled = false));
      await frame();
      for (const o of made) o.removeFromParent();
    }
  }

  /**
   * Hand, stack and command-slot cards are drawn straight to the screen after post-processing.
   * The composer's OutputPass tone-maps the whole frame (a material's toneMapped flag can't opt out),
   * which washes card art out; drawn here, faces with toneMapped=false show their exact sRGB colours.
   */
  private renderOverlay(): void {
    const r = this.renderer;
    r.autoClear = false;
    r.clearDepth();
    this.camera.layers.set(OVERLAY_LAYER);
    r.render(this.overlay, this.camera);
    this.camera.layers.set(0);
    r.autoClear = true;
  }

  private buildLights(): void {
    this.hemiLight = new THREE.HemisphereLight('#c9c2ff', '#1a120c', 0.55);
    this.scene.add(this.hemiLight);
    const key = new THREE.DirectionalLight('#ffe6c4', 2.1);
    this.keyLight = key;
    key.position.set(-14, 40, 22);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera;
    sc.left = -34;
    sc.right = 34;
    sc.top = 26;
    sc.bottom = -26;
    sc.near = 5;
    sc.far = 90;
    key.shadow.bias = -0.0004;
    key.shadow.radius = 4;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#7a8cff', 0.6);
    rim.position.set(18, 22, -30);
    this.scene.add(rim);
  }

  /** Procedural arcane stone table with a faint ritual circle and two player mats. */
  private buildTable(): void {
    this.tableMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        // duel layout until a game says otherwise
        uMats: { value: [new THREE.Vector4(-21.8, -0.6, 21.8, 10.6), new THREE.Vector4(-21.8, -14.8, 21.8, -4.1), new THREE.Vector4(), new THREE.Vector4()] },
        uMatCount: { value: 2 },
        // each mat's commander's colours as light (up to 5 per mat, mat i at [i*5]); a count of 0: none
        uMatCols: { value: Array.from({ length: 20 }, () => new THREE.Color()) },
        uMatColN: { value: [0, 0, 0, 0] },
        uCircle: { value: new THREE.Vector3(0, -2.35, 9) },
        // a Blender arena's floor: its medallion's centre x/z, and its world width/height
        uFloor: { value: null as THREE.Texture | null },
        uFloorRect: { value: new THREE.Vector4(0, -2.35, 116, 104) },
        uHasFloor: { value: 0 },
        // the basilica's lightmap (the floor's light on a white floor), for what lies on the floor there: its carpets
        uFloorLight: { value: null as THREE.Texture | null },
        // where a Blender floor's gold is (the Boros fortress), shaded as metal
        uGold: { value: null as THREE.Texture | null },
        uHasGold: { value: 0 },
        // the Dimir hideout: how high its stone stands (what's under water), what the water mirrors overhead and round
        // it (Mirror), and how the magic in it is burning (1: steadily; up to 2 as it flares)
        uHeight: { value: null as THREE.Texture | null },
        uHasHeight: { value: 0 },
        uCanopy: { value: null as THREE.Texture | null },
        uHasCanopy: { value: 0 },
        // the sigil engraved round the eye there (CARVE_GLSL)
        // the ritual circle's medallion close up, and its votive candles' light (votives.ts) over uVotiveAt (x, z, width, depth): seconds since they were lit, and how far gone out
        uDais: { value: null as THREE.Texture | null }, uHasDais: { value: 0 },
        uDaisRelief: { value: null as THREE.Texture | null }, uHasDaisRelief: { value: 0 },
        uDaisGlow: { value: null as THREE.Texture | null }, uHasDaisGlow: { value: 0 },
        uVotive: { value: null as THREE.Texture | null }, uVotiveAt: { value: new THREE.Vector4(0, 0, 0, 0) }, uVotiveAge: { value: 0 }, uVotiveOut: { value: 0 },
        uCarve: { value: null as THREE.Texture | null },
        uHasCarve: { value: 0 },
        uMirror: { value: null as THREE.Texture | null },
        uHasMirror: { value: 0 },
        uMirrorAt: { value: new THREE.Matrix4() },
        uBolt: { value: 1 },
        // its players' platforms (world boxes), and how hard the water is running into each shaft (uHoles)
        uPlats: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
        uHoleFlow: { value: [0, 0, 0, 0] },
        uHasLight: { value: 0 },
        // a Blender arena's detail tile for its mats (the enclave's moss), and the world size one tile covers
        uDetail: { value: null as THREE.Texture | null },
        uHasDetail: { value: 0 },
        uDetailSize: { value: 12 },
        // pits the floor isn't drawn in (the hideout's open shafts: Platforms)
        uHoles: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
        uHoleCount: { value: 0 },
        // each mat's defeat in the Blender arenas and the shoals (0..1): withered, burnt away, under the tide
        uMatLost: { value: [0, 0, 0, 0] },
        // the ritual circle: the fire opening under a lost player's mat (x, z, radius, how hot; demon.ts)
        uRift: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
        // the environments' life (envLife.ts): its places on the ground, the shoals' rocks and fish
        uSpots: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) },
        uSpotCount: { value: 0 },
        uRocks: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) },
        uRockCount: { value: 0 },
        uFish: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) },
        uFishCount: { value: 0 },
        // the light the Classic board's panels throw on the floor (classicBoard.ts)
        uGlow: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vWorld;
        void main() {
          vUv = uv;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      // the environment's floor (scene/environments.ts); setEnvironment swaps it
      fragmentShader: floorFragment('ritual'),

    });
    const table = this.table = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), this.tableMaterial);
    table.rotation.x = -Math.PI / 2;
    table.position.y = -0.02;
    this.scene.add(table);

    // shadows land on a transparent catcher above the shader surface
    const catcher = this.catcher = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), new THREE.ShadowMaterial({ opacity: 0.45 }));
    catcher.rotation.x = -Math.PI / 2;
    catcher.position.y = -0.01;
    catcher.receiveShadow = true;
    this.scene.add(catcher);
  }

  /**
   * The ritual circle's sparks: specks of gold rising off the ground and drifting on a light breeze, flickering and cooling to
   * amber before they go, one in five of them violet. Most over the open ground, few over the medallion. They spawn in the
   * floor's own units (x, z from the table's circle at its usual radius), so they keep to it whatever the table's layout.
   */
  private buildMotes(): void {
    const count = 600;
    const at = new Float32Array(count * 2);
    const seed = new Float32Array(count);
    const kind = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      let x = 0, z = 0;
      for (let tries = 0; tries < 12; tries++) {
        x = (Math.random() - 0.5) * 84;
        z = (Math.random() - 0.5) * 52;
        if (Math.random() < Math.min(1, Math.max(0.1, (Math.hypot(x, z) - 10) / 12))) break;
      }
      at[i * 2] = x;
      at[i * 2 + 1] = z;
      seed[i] = Math.random();
      // 1 in 25 is a big soft one, out of focus
      kind[i] = Math.random() < 0.04 ? 1 : 0;
    }
    const geo = new THREE.BufferGeometry();
    // positions are computed in the shader; the attribute only sizes the draw
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('spawn', new THREE.BufferAttribute(at, 2));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('kind', new THREE.BufferAttribute(kind, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uCircle: this.tableMaterial.uniforms.uCircle,
      },
      vertexShader: /* glsl */ `
        attribute vec2 spawn; attribute float seed; attribute float kind;
        uniform float uTime; uniform vec3 uCircle;
        varying float vAlpha; varying vec3 vColor; varying float vSoft;
        void main() {
          // each ember loops through a life of 3-7 s, starting at a different moment
          float life = mix(3.0, 7.0, fract(seed * 7.13));
          float age = fract(uTime / life + seed);
          float cycle = floor(uTime / life + seed);
          // a new spot each life, near its spawn point
          vec2 jitter = vec2(fract(sin(cycle * 12.9898 + seed * 78.233) * 43758.5453), fract(sin(cycle * 39.346 + seed * 11.135) * 24634.6345)) - 0.5;
          vec2 q = uCircle.xy + (spawn + jitter * 4.0) * uCircle.z / 9.0;
          vec3 p = vec3(q.x, 0.05, q.y);
          // rise, speeding up a little; drift with the breeze and swirl more as it climbs
          float rise = mix(0.7, 1.9, fract(seed * 3.7));
          p.y += age * life * rise * (0.8 + 0.4 * age);
          float t = uTime * mix(0.6, 1.4, fract(seed * 5.1)) + seed * 40.0;
          p.x += age * 2.4 + sin(t * 1.3) * (0.4 + 1.6 * age) + sin(t * 3.1 + seed) * 0.25;
          p.z += cos(t * 0.9) * (0.3 + 1.2 * age) - age * 0.8;
          // quick flare in, long fade out, flicker throughout
          float flicker = 0.62 + 0.38 * sin(uTime * mix(9.0, 17.0, fract(seed * 9.3)) + seed * 60.0);
          vAlpha = smoothstep(0.0, 0.06, age) * pow(1.0 - age, 1.6) * flicker;
          // cools from white-gold to orange to ember red
          vColor = mix(vec3(1.0, 0.68, 0.28), vec3(1.0, 0.38, 0.08), smoothstep(0.0, 0.45, age));
          vColor = mix(vColor, vec3(0.65, 0.1, 0.04), smoothstep(0.45, 1.0, age));
          // (and some of them the magic's)
          vColor = mix(vColor, vec3(0.5, 0.22, 1.0), step(0.8, fract(seed * 23.7)));
          vSoft = kind;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          // sized for a camera 40-90 units away: sparks a few pixels across, soft embers much larger
          float size = kind > 0.5 ? 2400.0 : mix(380.0, 720.0, fract(seed * 13.7)) * (1.0 - 0.45 * age);
          gl_PointSize = size / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vAlpha; varying vec3 vColor; varying float vSoft;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          // sparks: a warm core in a halo; out-of-focus ones: a faint disc
          if (vSoft > 0.5) {
            gl_FragColor = vec4(vColor, smoothstep(0.5, 0.3, d) * 0.08 * vAlpha);
            return;
          }
          float halo = pow(smoothstep(0.5, 0.0, d), 2.2) * 0.75;
          float core = smoothstep(0.1, 0.0, d);
          vec3 col = mix(vColor * 1.15, mix(vColor, vec3(1.0, 0.85, 0.6), 0.45) * 1.4, core);
          gl_FragColor = vec4(col, (halo + core * 0.8) * vAlpha);
        }`,
    });
    const motes = new THREE.Points(geo, mat);
    this.motes = motes;
    motes.frustumCulled = false;
    this.scene.add(motes);
    this.onTick((_, t) => (mat.uniforms.uTime.value = t));
    // spawn points are shuffled, so the first third is a fair sample of the whole floor
    onSettings((st) => {
      motes.visible = st.particles !== 'off' && this.environment() === 'ritual';
      geo.setDrawRange(0, st.particles === 'reduced' ? Math.round(count / 3) : count);
    });
  }
}
