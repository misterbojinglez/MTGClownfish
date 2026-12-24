import * as THREE from 'three';
import type { Stage } from './stage';
import { FULLSCREEN, noiseVolume } from './mist';
import { settings } from '../settings';

/**
 * The ritual circle's fire, as a real volume (demon.ts): every pixel's line of sight is walked through it. What burns at a point is
 * a field: a column standing over the open pit, a sheet running out over the lost player's mat with the floor's own fire front
 * (environments.ts burnAt), and a flame in a demon's palm; torn by noise that streams upward and is itself bent by slower noise,
 * so tongues curl and pinch off. The hotter the field the nearer white; round and above it hangs soot, lit from beneath. The demon stands
 * in it: how far away he is at each pixel is drawn first, and the walk stops there.
 *
 * The same small pass draws his shadow, thrown over the table by the moon behind him, and the pale light that drives him back.
 */

/** how many mats can burn at once, and how many palms can hold a flame */
const MATS = 4, PALMS = 3;

export class Blaze {
  /** what's laid over the picture: add it to the arena's group */
  readonly group = new THREE.Group();
  /** those it burns round and who cast the shadow: they're drawn with the rest of the scene, and by themselves here */
  readonly cast = new THREE.Scene();
  /** by mat: how high the pit's column stands (its radii), how strongly the sheet burns, how dark his shadow lies, the pale light */
  readonly heat = Array.from({ length: MATS }, () => new THREE.Vector4(0, 0, 0, 0));
  /** flames held in a hand: where, and how big (0: none) */
  readonly palms = Array.from({ length: PALMS }, () => new THREE.Vector4(0, 0, 0, 0));
  /** the way his shadow falls: along the ground, for each unit of height */
  readonly slant = Array.from({ length: PALMS }, () => new THREE.Vector2());
  /** what size the fire's drawn at */
  readonly size = { value: 1 };

  private readonly target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  private readonly depth = new THREE.WebGLRenderTarget(4, 4, { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  private readonly shade = new THREE.WebGLRenderTarget(512, 512, { depthBuffer: false });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly march: THREE.ShaderMaterial;
  private readonly far: THREE.ShaderMaterial;
  private readonly flat: THREE.ShaderMaterial;
  private readonly inverse = { value: new THREE.Matrix4() };
  private readonly eye = { value: new THREE.Vector3() };
  private readonly screen = { value: new THREE.Vector2(1, 1) };
  private readonly lo = { value: new THREE.Vector3() };
  private readonly hi = { value: new THREE.Vector3() };
  /** the stretch of ground the shadow's picture covers: x, z, width, depth */
  private readonly field = { value: new THREE.Vector4(0, 0, 1, 1) };
  private readonly fall = { value: new THREE.Vector2() };
  private readonly fire: THREE.Mesh;
  private readonly ground: THREE.Mesh;

  constructor(private readonly stage: Stage) {
    const u = stage.lifeUniforms;
    this.march = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false,
      defines: { STEPS: 34 },
      uniforms: {
        uTime: u.uTime, uMats: u.uMats, uMatLost: u.uMatLost, uRift: u.uRift,
        uHeat: { value: this.heat }, uPalms: { value: this.palms }, uSize: this.size,
        uInverse: this.inverse, uEye: this.eye, uLo: this.lo, uHi: this.hi,
        uNoise: { value: noiseVolume() }, uDepth: { value: this.depth.texture },
      },
      vertexShader: FULLSCREEN,
      fragmentShader: /* glsl */ `
        precision highp sampler3D;
        uniform float uTime; uniform vec4 uMats[4]; uniform float uMatLost[4]; uniform vec4 uRift[4]; uniform vec4 uHeat[4]; uniform vec4 uPalms[${PALMS}];
        uniform float uSize; uniform mat4 uInverse; uniform vec3 uEye; uniform vec3 uLo; uniform vec3 uHi;
        uniform sampler3D uNoise; uniform sampler2D uDepth;
        varying vec2 vUv;
        float n3(vec3 p) { return texture(uNoise, p).r; }
        // how fiercely it burns at x (above 0 it's alight), and how much soot hangs there
        float dense;
        float burning(vec3 x, out float soot) {
          dense = 1.0;
          vec3 q = x / uSize;
          float t = uTime;
          // slow, large curls that carry the finer ones with them
          vec3 bend = vec3(n3(q * 0.041 + vec3(0.0, -t * 0.1, t * 0.02)), 0.5, n3(q * 0.041 + vec3(0.47, -t * 0.12, 0.31))) - 0.5;
          vec3 w = q + bend * (1.4 + q.y * 0.9);
          // (stretched tall: it's tongues, not cloud)
          float n = n3(w * vec3(0.17, 0.042, 0.17) - vec3(0.0, t * 0.34, 0.0)) * 0.56 + n3(w * vec3(0.41, 0.105, 0.41) - vec3(0.2, t * 0.7, 0.4)) * 0.29;
          #if STEPS > 20
          n += n3(w * vec3(0.9, 0.27, 0.9) - vec3(0.6, t * 1.25, 0.1)) * 0.15;
          #else
          n += 0.075;
          #endif
          float torn = (n - 0.52) * 4.4;
          float f = -9.0;
          soot = 0.0;
          for (int i = 0; i < ${MATS}; i++) {
            vec4 heat = uHeat[i];
            if (heat.x > 0.01) {
              // out of the pit: broad at its foot, drawn in and up, open round whoever stands in it
              vec4 r = uRift[i];
              float d = length(w.xz * uSize - r.xy) / max(r.z, 0.01), h = x.y / (max(r.z, 0.01) * heat.x);
              float col = 1.12 - d * (0.66 + 0.5 * h) - h * 1.3;
              f = max(f, col);
              soot = max(soot, smoothstep(1.5, 0.3, d) * smoothstep(0.35, 0.8, h) * smoothstep(1.7, 0.9, h));
            }
            if (heat.y > 0.01 && uMatLost[i] > 0.0) {
              vec4 b = uMats[i];
              vec2 c = (b.xy + b.zw) * 0.5, from = uRift[i].z > 0.0 ? uRift[i].xy : c;
              vec2 e = abs(x.xz - c) - (b.zw - b.xy) * 0.5;
              float edge = max(e.x, e.y);
              if (edge < 1.5) {
                vec2 ext = max(abs(b.xy - from), abs(b.zw - from));
                float far = length((x.xz - from) / ext) / 1.42 * 0.7 + (0.35 + n3(vec3(x.xz * 0.05, 0.3)) * 0.3) * 0.3;
                float age = uMatLost[i] * 1.35 - 0.12 - far;
                // it leaps up as the front passes, then burns down to nothing
                float tall = smoothstep(-0.035, 0.05, age) * (0.16 + 0.84 * smoothstep(0.55, 0.06, age)) * smoothstep(1.0, 0.45, age);
                float up = tall * heat.y * (4.2 + 8.0 * n3(vec3(x.xz / uSize * 0.045, t * 0.06))) * uSize;
                f = max(f, 0.8 * smoothstep(0.0, 0.25, up / uSize) - x.y / max(up, 0.02) * 1.15 - smoothstep(-2.6, 0.9, edge + bend.x * 5.0) * 1.7 - (1.0 - smoothstep(0.0, 0.12, tall)) * 2.0);
                soot = max(soot, 0.55 * tall * heat.y * smoothstep(0.7, 1.1, x.y / max(up, 0.02)) * smoothstep(2.1, 1.3, x.y / max(up, 0.02)));
              }
            }
          }
          f += torn;
          for (int i = 0; i < ${PALMS}; i++) {
            if (uPalms[i].w < 0.02) continue;
            vec3 p = (x - uPalms[i].xyz) / uPalms[i].w;
            p.xz += bend.xz * max(p.y, 0.0) * 2.0;
            float up = max(p.y, 0.0);
            float g = 1.25 - length(vec3(p.x, p.y < 0.0 ? p.y * 1.5 : 0.0, p.z)) * (1.35 + up * 0.35) - up * 0.45 + torn * 0.5 * smoothstep(-0.3, 1.0, p.y);
            if (g > f) { f = g; dense = 6.0; }
          }
          soot *= smoothstep(0.36, 0.7, n);
          return f;
        }
        void main() {
          vec4 end = uInverse * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
          vec3 dir = normalize(end.xyz / end.w - uEye);
          vec3 a = (uLo - uEye) / dir, b = (uHi - uEye) / dir;
          vec3 near = min(a, b), away = max(a, b);
          float t0 = max(max(near.x, near.y), max(near.z, 0.0)), t1 = min(away.x, min(away.y, away.z));
          float him = texture2D(uDepth, vUv).r;
          if (him > 0.0) t1 = min(t1, him + 0.15);
          gl_FragColor = vec4(0.0);
          if (t1 <= t0) return;
          float dt = (t1 - t0) / float(STEPS);
          float t = t0 + dt * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec3 sum = vec3(0.0);
          float seen = 1.0;
          for (int i = 0; i < STEPS; i++) {
            vec3 x = uEye + dir * t;
            t += dt;
            float soot, f = burning(x, soot);
            float body = smoothstep(0.0, 0.5, f);
            if (body + soot < 0.004) continue;
            float hot = clamp(f, 0.0, 1.6);
            // red where it's thin, through orange to a pale gold at its heart; the circle's violet in the last wisps of it
            vec3 col = mix(vec3(0.5, 0.018, 0.006), vec3(1.5, 0.2, 0.012), smoothstep(0.05, 0.5, hot));
            col = mix(col, vec3(3.0, 0.82, 0.07), smoothstep(0.5, 1.05, hot));
            col = mix(col, vec3(5.0, 2.5, 0.55), smoothstep(1.1, 1.6, hot));
            col = mix(col, vec3(0.42, 0.1, 1.1), smoothstep(0.2, 0.0, hot) * 0.55);
            float d = body * (0.22 + hot * 0.55) * 0.8 * dense + soot * 0.13;
            float thick = 1.0 - exp(-d * dt / uSize);
            // (soot takes the fire's colour from below, less the higher it is)
            vec3 smoke = vec3(0.17, 0.045, 0.02) * exp(-x.y / uSize * 0.14) + vec3(0.012, 0.009, 0.02);
            sum += mix(smoke, col, body / (body + soot * 0.3 + 1e-4)) * thick * seen;
            seen *= 1.0 - thick;
            if (seen < 0.02) break;
          }
          gl_FragColor = vec4(sum, 1.0 - seen);
        }`,
    });
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const m = new THREE.Mesh(tri, this.march);
    m.frustumCulled = false;
    this.scene.add(m);

    const bones = /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      varying vec3 vAt;
      vec3 stands() {
        vec3 transformed = position;
        #include <skinbase_vertex>
        #include <skinning_vertex>
        return (modelMatrix * vec4(transformed, 1.0)).xyz;
      }`;
    this.far = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexShader: `${bones} void main() { vAt = stands(); gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0); }`,
      fragmentShader: /* glsl */ `varying vec3 vAt; void main() { if (vAt.y < 0.03) discard; gl_FragColor = vec4(distance(vAt, cameraPosition), 0.0, 0.0, 1.0); }`,
    });
    this.flat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, depthTest: false, depthWrite: false,
      uniforms: { uField: this.field, uFall: this.fall },
      vertexShader: /* glsl */ `uniform vec4 uField; uniform vec2 uFall; ${bones}
        void main() { vAt = stands(); gl_Position = vec4((vAt.xz + uFall * vAt.y - uField.xy) / uField.zw * 2.0 - 1.0, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `varying vec3 vAt; void main() { if (vAt.y < 0.0) discard; gl_FragColor = vec4(1.0); }`,
    });

    this.fire = new THREE.Mesh(tri, new THREE.ShaderMaterial({
      uniforms: { uFire: { value: this.target.texture }, uScreen: this.screen },
      transparent: true, depthWrite: false, depthTest: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: FULLSCREEN,
      fragmentShader: /* glsl */ `
        uniform sampler2D uFire; uniform vec2 uScreen;
        void main() {
          vec2 uv = gl_FragCoord.xy / uScreen, t = 1.0 / vec2(textureSize(uFire, 0));
          vec4 c = texture2D(uFire, uv) * 0.4 + 0.15 * (texture2D(uFire, uv + t * vec2(1.0, 0.4)) + texture2D(uFire, uv + t * vec2(-0.4, 1.0)) + texture2D(uFire, uv + t * vec2(-1.0, -0.4)) + texture2D(uFire, uv + t * vec2(0.4, -1.0)));
          gl_FragColor = vec4(c.rgb, c.a * 0.8);
        }`,
    }));
    this.fire.renderOrder = 8;

    // (over the cards as well as the floor: it lies on whatever is there)
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { uShade: { value: this.shade.texture }, uDepth: { value: this.depth.texture }, uScreen: this.screen, uTime: u.uTime, uField: this.field, uMats: u.uMats, uHeat: { value: this.heat } },
      transparent: true, depthWrite: false, depthTest: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `varying vec2 vUv; varying vec3 vAt; void main() { vUv = vec2(uv.x, 1.0 - uv.y); vAt = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uShade; uniform sampler2D uDepth; uniform vec2 uScreen; uniform float uTime; uniform vec4 uField; uniform vec4 uMats[4]; uniform vec4 uHeat[4];
        varying vec2 vUv; varying vec3 vAt;
        void main() {
          // (it falls on the ground behind him, not on him)
          if (texture2D(uDepth, gl_FragCoord.xy / uScreen).r > 0.0) discard;
          float dark = 0.0, pale = 0.0;
          for (int i = 0; i < ${MATS}; i++) {
            if (uHeat[i].z + uHeat[i].w <= 0.0) continue;
            vec4 b = uMats[i];
            vec2 c = (b.xy + b.zw) * 0.5, half_ = (b.zw - b.xy) * 0.5, e = abs(vAt.xz - c) - half_;
            dark = max(dark, uHeat[i].z * smoothstep(13.0, 3.0, max(e.x, e.y)));
            vec2 q = (vAt.xz - c) / (half_ + 5.0);
            pale = max(pale, uHeat[i].w * exp(-dot(q, q) * 1.5));
          }
          // softer than the thing that throws it: two rings of taps
          float s = texture2D(uShade, vUv).r * 0.16;
          for (int i = 0; i < 12; i++) {
            float a = float(i) * 2.399963, r = 0.35 + 0.95 * sqrt((float(i) + 0.5) / 12.0);
            s += texture2D(uShade, vUv + vec2(cos(a), sin(a)) * r * 0.9 / uField.zw).r * 0.07;
          }
          // (it comes through the wood in rays)
          float ray = dot(vAt.xz, vec2(0.64, -0.77));
          ray = 0.35 + 0.65 * smoothstep(-0.5, 1.2, sin(ray * 0.7 + 1.0 + uTime * 0.05) + sin(ray * 1.63) * 0.6 + sin(ray * 3.1 + 2.0) * 0.3);
          vec3 dawn = vec3(0.1, 0.125, 0.19) * pale * ray * (1.0 - 0.9 * s);
          gl_FragColor = vec4(dawn, s * dark);
        }`,
    }));
    this.ground.renderOrder = 5;
    this.ground.position.y = 0.05;
    for (const x of [this.fire, this.ground]) { x.frustumCulled = false; this.group.add(x); }
    this.group.add(this.cast);
  }

  /** Anything of it to draw this frame? */
  private get lit(): boolean {
    return this.heat.some((h) => h.x + h.y + h.z + h.w > 0.001) || this.palms.some((p) => p.w > 0.02);
  }

  /** Every program it needs, built now rather than as a player loses. */
  async compile(): Promise<void> {
    const { renderer, camera } = this.stage;
    await renderer.compileAsync(this.scene, this.camera);
    for (const over of [this.far, this.flat]) {
      this.cast.overrideMaterial = over;
      await renderer.compileAsync(this.cast, camera);
    }
    this.cast.overrideMaterial = null;
  }

  /** March the fire for this frame's camera, and draw his shadow (once the camera is placed, before the scene is drawn). */
  render(force = false): void {
    const on = this.lit || force;
    this.fire.visible = this.ground.visible = on;
    if (!on) return;
    const { renderer, camera } = this.stage, u = this.stage.lifeUniforms;
    const low = settings.floorDetail === 'low';
    const buffer = this.stage.sceneBuffer(this.screen.value);
    const cut = Math.max(low ? 3 : 2, buffer.y / (low ? 300 : 620));
    const w = Math.max(1, Math.round(buffer.x / cut)), h = Math.max(1, Math.round(buffer.y / cut));
    if (this.target.width !== w || this.target.height !== h) {
      this.target.setSize(w, h);
      this.depth.setSize(w, h);
    }
    const steps = low ? 18 : 34;
    if (this.march.defines.STEPS !== steps) { this.march.defines.STEPS = steps; this.march.needsUpdate = true; }

    // the box that holds all of it
    const lo = this.lo.value.set(1e3, 0, 1e3), hi = this.hi.value.set(-1e3, 0.5, -1e3);
    const mats = u.uMats.value as THREE.Vector4[], rifts = u.uRift.value as THREE.Vector4[];
    const k = this.size.value;
    const field = new THREE.Box2().makeEmpty(), at = new THREE.Vector2();
    this.heat.forEach((q, i) => {
      const b = mats[i], r = rifts[i];
      if (q.y > 0.01) {
        lo.min(V.set(b.x - 1.5, 0, b.y - 1.5));
        hi.max(V.set(b.z + 1.5, 12 * k, b.w + 1.5));
      }
      if (q.x > 0.01) {
        lo.min(V.set(r.x - r.z * 1.9, 0, r.y - r.z * 1.9));
        hi.max(V.set(r.x + r.z * 1.9, r.z * q.x * 1.5, r.y + r.z * 1.9));
      }
      if (q.z + q.w > 0) field.expandByPoint(at.set(b.x - 14, b.y - 14)).expandByPoint(at.set(b.z + 14, b.w + 14));
    });
    for (const p of this.palms) {
      if (p.w < 0.02) continue;
      lo.min(V.set(p.x - p.w * 2, Math.max(0, p.y - p.w * 1.2), p.z - p.w * 2));
      hi.max(V.set(p.x + p.w * 2, p.y + p.w * 4, p.z + p.w * 2));
    }

    // (warming up: all of it drawn once, over a patch of ground nobody sees change)
    if (force) field.expandByPoint(at.set(-1, -1)).expandByPoint(at.set(1, 1));

    camera.updateMatrixWorld();
    this.eye.value.setFromMatrixPosition(camera.matrixWorld);
    this.inverse.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    const before = renderer.getRenderTarget(), shadows = renderer.shadowMap.needsUpdate, clear = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
    renderer.shadowMap.needsUpdate = false;
    renderer.setClearColor(0x000000, 0);
    this.cast.overrideMaterial = this.far;
    renderer.setRenderTarget(this.depth);
    renderer.render(this.cast, camera);
    if (!field.isEmpty()) {
      this.field.value.set(field.min.x, field.min.y, field.max.x - field.min.x, field.max.y - field.min.y);
      this.ground.position.set((field.min.x + field.max.x) / 2, 0.05, (field.min.y + field.max.y) / 2);
      this.ground.scale.set(this.field.value.z, 1, this.field.value.w);
      this.cast.overrideMaterial = this.flat;
      renderer.setRenderTarget(this.shade);
      renderer.clear();
      // (each throws it his own way, so each is drawn by himself)
      const auto = renderer.autoClear, shown = this.cast.children.map((c) => c.visible);
      renderer.autoClear = false;
      this.cast.children.forEach((_, i) => {
        if (!shown[i]) return;
        this.cast.children.forEach((o, j) => (o.visible = i === j));
        this.fall.value.copy(this.slant[i] ?? this.slant[0]);
        this.flat.uniformsNeedUpdate = true;
        renderer.render(this.cast, camera);
      });
      this.cast.children.forEach((c, i) => (c.visible = shown[i]));
      renderer.autoClear = auto;
    }
    this.cast.overrideMaterial = null;
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(before);
    renderer.setClearColor(clear, alpha);
    renderer.shadowMap.needsUpdate = shadows;
  }
}

const V = new THREE.Vector3();
