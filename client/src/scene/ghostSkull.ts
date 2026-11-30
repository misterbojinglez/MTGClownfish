import * as THREE from 'three';
import gsap from 'gsap';
import type { Stage } from './stage';
import { CARD_W } from './cardMesh';
import { settings } from '../settings';

/**
 * A creature killed by a spell or an effect (not in combat) gives up a little ghost: a wispy skull in the colours
 * of what killed it, rising off the card with a trail of gas, wobbling as it goes, then thinning into wisps.
 *
 * One ShaderMaterial plane per ghost, in the scene, turned to face the camera. The skull is drawn per pixel from
 * signed distances (a round cranium melted into a jaw, round eye sockets, a little nose, a row of teeth), warped by
 * the same drifting gradient noise as the commander's aura, so it never holds a hard edge. It's on the main layer,
 * so bloom catches its glowing rim; drawn over the table and the cards on it.
 */

const MANA: Record<string, string> = { W: '#fff1c4', U: '#5fb4ff', B: '#b07aff', R: '#ff6a2e', G: '#5fe07a' };
const COLOURLESS = '#cfd8ee';

/** the plane, in skull widths: the skull in its top half, the trail of gas below it */
const W = 1.6;
const H = 2.6;
const GEO = (() => {
  const g = new THREE.PlaneGeometry(W, H);
  g.translate(0, -0.55, 0); // the skull's middle at the origin, the trail hanging below
  return g;
})();

const VERTEX = /* glsl */ `
  varying vec2 vP;
  void main() {
    vP = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uLife;   // 0 → 1 over the ghost's rise
  uniform float uSeed;
  uniform vec3 uC0;
  uniform vec3 uC1;
  uniform vec3 uC2;
  uniform float uCount;
  varying vec2 vP;

  vec2 grad(vec2 i) {
    float h = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453) * 6.2831853;
    return vec2(cos(h), sin(h));
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float a = dot(grad(i), f);
    float b = dot(grad(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
    float c = dot(grad(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
    float d = dot(grad(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 0.5 + 0.5;
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < OCTAVES; i++) {
      v += a * noise(p);
      p = p * 2.03 + vec2(17.3, 9.1);
      a *= 0.5;
    }
    return v;
  }
  float roundRect(vec2 p, vec2 hs, float r) {
    vec2 q = abs(p) - hs + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
  float smin(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
  }
  vec3 palette(float k) {
    if (uCount < 1.5) return uC0;
    if (uCount < 2.5) return mix(uC0, uC1, smoothstep(0.3, 0.7, k));
    return k < 0.5 ? mix(uC0, uC1, smoothstep(0.1, 0.45, k)) : mix(uC1, uC2, smoothstep(0.55, 0.9, k));
  }

  void main() {
    float t = uTime + uSeed * 37.0;
    vec2 p = vP;
    // the gas the ghost is made of, drifting down past it as it rises; more of a smear as it fades
    vec2 flow = vec2(p.x * 1.4, p.y * 1.1 + t * 0.9);
    float n = fbm(flow * 1.7 + vec2(uSeed * 11.0, 0.0));
    vec2 warp = vec2(fbm(flow * 1.2 + vec2(3.7, 0.0)), fbm(flow * 1.2 + vec2(0.0, 8.1))) - 0.5;
    vec2 q = p + warp * (0.07 + 0.3 * uLife * uLife);

    // ---- the skull, about one unit wide: cranium melted into the jaw
    float cranium = length((q - vec2(0.0, 0.1)) * vec2(1.0, 1.05)) - 0.4;
    float jaw = roundRect(q - vec2(0.0, -0.27), vec2(0.21, 0.13), 0.08);
    float head = smin(cranium, jaw, 0.12);
    // sockets, a little nose and the teeth: holes that let the card show through
    vec2 e = vec2(abs(q.x) - 0.15, q.y - 0.06);
    float eyes = length(e * vec2(1.0, 0.9)) - 0.11;
    float nose = max(length(q - vec2(0.0, -0.1)) - 0.045, -(q.y + 0.14));
    float gaps = abs(fract(q.x * 9.0 + 0.5) - 0.5) / 9.0 - 0.012;
    float teeth = max(max(gaps, abs(q.y + 0.3) - 0.05), abs(q.x) - 0.15);
    float holes = min(min(eyes, nose), teeth);
    float aa = fwidth(head) + 0.004;
    float body = smoothstep(aa, -aa, head);
    float hole = smoothstep(aa, -aa, holes) * body;
    float rim = exp(-abs(head) * 22.0);               // the glowing outline
    float glow = exp(-max(head, 0.0) * 7.0) * 0.35;    // a soft halo round it
    // a faint glimmer deep in the sockets
    float ember = exp(-length(e * vec2(1.0, 0.9)) * 26.0) * 0.8;

    // ---- the trail: a plume hanging below the jaw, narrowing and swaying, broken into wisps
    float below = max(-0.3 - p.y, 0.0);
    float sway = (fbm(vec2(p.y * 0.8 + t * 0.4, uSeed * 5.0)) - 0.5) * 0.7 * smoothstep(0.0, 1.2, below);
    float width = 0.24 - below * 0.1;
    float plume = exp(-max(abs(p.x - sway) - max(width, 0.02), 0.0) * 7.0) * exp(-below * 1.1) * step(p.y, 0.0);
    float wisps = smoothstep(0.38, 0.72, n);
    float trail = plume * (0.35 + 1.2 * wisps) * smoothstep(-0.05, -0.3, p.y);

    // ---- colour: the killer's colours drifting through it, the hottest parts toward white
    float k = clamp((fbm(flow * 0.7 + vec2(1.3, 4.2)) - 0.5) * 3.0 + 0.5 + sin(p.y * 2.0 - t) * 0.2, 0.0, 1.0);
    vec3 c = palette(k);
    // kept below white so the colours survive bloom; only the rim's brightest wisps catch it
    vec3 skullCol = mix(c, vec3(1.0), 0.1 + 0.15 * wisps) * 0.62;
    vec3 col = skullCol * (body - hole) * (0.7 + 0.4 * n)
             + mix(c, vec3(1.0), 0.25) * rim * 0.95
             + mix(c, vec3(1.0), 0.15) * (glow * 0.8 + trail * 0.9)
             + mix(c, vec3(1.0), 0.3) * ember * hole;
    float a = (body - hole) * 0.55 + hole * 0.1 + rim * 0.75 + glow * 0.8 + trail * 0.95 + ember * hole * 0.5;

    // ---- its life: in quickly, then thinning from the edges into wisps that blow away
    float born = smoothstep(0.0, 0.12, uLife);
    float gone = smoothstep(0.45, 1.0, uLife);
    float survive = smoothstep(gone - 0.15, gone + 0.05, n + 0.25 * (1.0 - gone));
    a *= born * survive * (1.0 - smoothstep(0.85, 1.0, uLife));
    // nothing at the plane's edges
    a *= smoothstep(${(W / 2).toFixed(2)}, ${(W / 2 - 0.25).toFixed(2)}, abs(p.x)) * smoothstep(${(-H + 0.55).toFixed(2)}, ${(-H + 1.0).toFixed(2)}, p.y);
    gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class GhostSkulls {
  private readonly live = new Set<{ mesh: THREE.Mesh; material: THREE.ShaderMaterial }>();
  private time = 0;

  constructor(private readonly stage: Stage) {
    stage.onTick((dt) => {
      if (!this.live.size) return;
      this.time += dt;
      if (this.time > 600) this.time -= 600;
      for (const g of this.live) {
        g.material.uniforms.uTime.value = this.time;
        // always facing the camera (a ghost has no back)
        g.mesh.quaternion.copy(this.stage.camera.quaternion);
      }
    });
  }

  /**
   * A ghost rises from a card killed by a spell or effect at pos (the card's middle, in the world), sized to the
   * card (scale: the card's scale), in the colours of what killed it (WUBRG letters; none for colourless).
   */
  spawn(pos: THREE.Vector3, colors: string, scale = 1, timeScale = 1): void {
    if (settings.particles === 'off') return;
    const letters = colors.replace(/[^WUBRG]/g, '').split('');
    const cols = letters.length ? letters.map((l) => MANA[l]) : [COLOURLESS];
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: this.time },
        uLife: { value: 0 },
        uSeed: { value: Math.random() },
        uC0: { value: new THREE.Color(cols[0]) },
        uC1: { value: new THREE.Color(cols[1] ?? cols[0]) },
        uC2: { value: new THREE.Color(cols[2] ?? cols[1] ?? cols[0]) },
        uCount: { value: Math.min(3, cols.length) },
      },
      defines: { OCTAVES: settings.floorDetail === 'low' ? 3 : 4 },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
    });
    const mesh = new THREE.Mesh(GEO, material);
    mesh.renderOrder = 20;
    mesh.frustumCulled = false;
    const size = CARD_W * 0.95 * scale;
    mesh.scale.setScalar(size);
    // it rises up the screen (the camera looks down at the table, so the world's up would only bring it closer),
    // starting from the card's upper half and lifted a little off the table
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.stage.camera.quaternion);
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.stage.camera.quaternion);
    mesh.position.copy(pos).addScaledVector(camUp, 0.6 * scale).add(new THREE.Vector3(0, 1.2 * scale, 0));
    mesh.quaternion.copy(this.stage.camera.quaternion);
    this.stage.scene.add(mesh);
    const g = { mesh, material };
    this.live.add(g);

    const dur = 2.6 / timeScale;
    const drift = (Math.random() - 0.5) * 1.2 * scale;
    const rise = 5.5 * scale;
    const from = mesh.position.clone();
    const st = { v: 0 };
    gsap.to(st, {
      v: 1,
      duration: dur,
      ease: 'none',
      onUpdate: () => {
        const v = st.v;
        material.uniforms.uLife.value = v;
        // eases up and away, wobbling side to side, swelling a little as it goes
        const up = 1 - Math.pow(1 - v, 1.7);
        const side = drift * v + Math.sin(v * 9 + material.uniforms.uSeed.value * 6) * 0.25 * scale * (1 - v * 0.5);
        mesh.position.copy(from).addScaledVector(camUp, rise * up).addScaledVector(camRight, side);
        mesh.scale.setScalar(size * (0.85 + 0.35 * up));
      },
      onComplete: () => {
        this.live.delete(g);
        mesh.removeFromParent();
        material.dispose();
      },
    });
  }

  clear(): void {
    for (const g of this.live) {
      g.mesh.removeFromParent();
      g.material.dispose();
    }
    this.live.clear();
  }
}
