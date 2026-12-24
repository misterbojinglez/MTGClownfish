// Sleeves: the back of a Card Bling card. It is the same card back as everyone's (scene/textures.ts cardBackTexture),
// with the card's finish playing over it, each worked out in the shader (first made in the shader lab's card builder):
//
//   0 plain    the card back as it is
//   1 ghost    pale blue smoke swirling over it, a frosted rim
//   2 molten   gold flecks glinting as it turns, a molten glow welling up from one corner
//   3 aurora   curtains of aurora in stacked bands, twinkling stars
//   4 diamond  under cut glass: stepped facets round a clear middle, each catching the light by its own angle
//   5 rainbow  a hologram: rainbow light sweeping across a fine grating as the card turns
//   6 gold     gold leaf: the leather gilded, a bright sheen crossing its gilt as the card turns
//
// The view and light are in the sleeve's own space (common.js), so tilting the card is what moves them.

import * as THREE from 'three';
import { cardBackTexture } from '../scene/textures';
import { CARD_FX_GLSL, CARD_VERT, cardUniforms } from './common.js';

/** the sleeve for each Card Bling finish */
export const SLEEVE_FOR_FINISH = { none: 0, ghost: 1, molten: 2, aurora: 3, diamond: 4, rainbow: 5, gold: 6 };

/** shared: the card object's dissolve and phase uniforms (common.js) */
export function sleeveMaterial(shared, kind) {
  return new THREE.ShaderMaterial({
    // (a sleeve discards its rounded corners anyway)
    defines: { DISSOLVE: '' },
    uniforms: {
      ...cardUniforms(shared),
      uKind: { value: kind }, uGlare: { value: 0.6 }, uBack: { value: cardBackTexture() },
      uCardMM: { value: new THREE.Vector2(63, 88) }, uCornerR: { value: 3 },
    },
    vertexShader: CARD_VERT,
    fragmentShader: /* glsl */ `
      uniform sampler2D uBack; uniform int uKind; uniform float uTime, uGlare, uCornerR; uniform vec2 uCardMM;
      varying vec2 vUv; varying vec3 vView, vLight;
      ${CARD_FX_GLSL}
      float s_hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      vec2 s_hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
      float s_noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(s_hash12(i), s_hash12(i + vec2(1, 0)), u.x), mix(s_hash12(i + vec2(0, 1)), s_hash12(i + vec2(1, 1)), u.x), u.y);
      }
      float s_fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * s_noise(p); p *= 2.03; a *= 0.5; } return s; }

      float stars(vec2 uv, float T, float density) {
        vec2 sg = uv * uCardMM * 1.25;
        vec2 cell = floor(sg);
        float h = s_hash12(cell);
        vec2 o = s_hash22(cell + 3.1) * 0.6 + 0.2;
        float tw = 0.5 + 0.5 * sin(T * (1.2 + 2.6 * s_hash12(cell + 5.0)) + h * 40.0);
        return step(1.0 - density, h) * (0.35 + 0.65 * tw) * smoothstep(0.24, 0.0, length(fract(sg) - o));
      }
      float glitter(vec2 uv, vec3 V, vec3 N, vec3 L, float T, float perMM, float density) {
        vec2 gp = uv * uCardMM * perMM;
        vec2 cell = floor(gp), j = s_hash22(cell);
        vec3 Nf = normalize(N + vec3((j - 0.5) * 1.1, 0.0));
        float facing = pow(max(dot(reflect(-L, Nf), V), 0.0), 50.0);
        float tw = 0.75 + 0.25 * sin(T * 2.0 + s_hash12(cell + 2.0) * 30.0);
        return facing * tw * smoothstep(0.32, 0.0, length(fract(gp) - 0.2 - j * 0.6)) * step(1.0 - density, s_hash12(cell + 9.7));
      }

      vec3 ghost(vec2 uv, vec3 V, float T) {
        vec2 q = (uv - 0.5) * vec2(1.0, 1.4) + V.xy * 0.035;
        // smoke: noise warped by noise, its ridges the wisps, slowly turning about the middle
        float ang = T * 0.015;
        q = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * q;
        vec2 w = vec2(s_fbm(q * 2.0 + vec2(0.0, T * 0.02)), s_fbm(q * 2.0 + vec2(5.2, 1.3) - T * 0.015));
        float r1 = pow(1.0 - abs(s_fbm(q * 2.3 + w * 2.4) * 2.0 - 1.0), 4.0);
        float r2 = pow(1.0 - abs(s_fbm(q * 4.1 + w * 3.0 + 9.0) * 2.0 - 1.0), 7.0);
        vec2 gq = (uv - vec2(0.5, 0.55)) * vec2(1.0, 0.8);
        float glow = exp(-dot(gq, gq) * 7.0);
        vec3 c = mix(vec3(0.028, 0.04, 0.055), vec3(0.06, 0.085, 0.11), uv.y);
        c += vec3(0.42, 0.6, 0.78) * (r1 * 0.5 + r2 * 0.35) * (0.35 + glow);
        c += vec3(0.2, 0.3, 0.42) * glow * 0.3;
        c += vec3(0.85, 0.93, 1.0) * stars(uv, T, 0.012) * 0.5;
        return c;
      }

      vec3 heatRamp(float h) {
        return vec3(0.9, 0.22, 0.03) * smoothstep(0.12, 0.55, h) * 0.9
             + vec3(1.0, 0.62, 0.18) * smoothstep(0.45, 0.95, h) * 0.8
             + vec3(1.0, 0.92, 0.7) * smoothstep(0.9, 1.4, h) * 0.6;
      }
      vec3 molten(vec2 uv, vec3 V, vec3 L, float T) {
        vec3 N = vec3(0.0, 0.0, 1.0);
        float m = s_fbm(uv * vec2(3.0, 4.0) + vec2(s_fbm(uv * 3.0 + T * 0.02) * 1.5, 0.0));
        vec3 c = vec3(0.045, 0.028, 0.013) * (0.8 + 0.4 * s_fbm(uv * 7.0));
        c += vec3(0.11, 0.07, 0.03) * smoothstep(0.45, 0.8, m);
        // the glow welling up from the lower right, flowing upward
        vec2 d = (uv - vec2(0.95, 0.0)) * vec2(1.0, 0.75);
        float flow = s_fbm(vec2(uv.x * 4.0, uv.y * 3.0 - T * 0.12) + V.xy * 0.05);
        float heat = exp(-length(d) * 3.0) * (0.45 + 1.0 * flow);
        c += heatRamp(heat);
        // gold flecks: a few always faintly there, many flashing as they turn to the light
        c += vec3(1.0, 0.8, 0.42) * glitter(uv, V, N, L, T, 1.3, 0.45) * 2.2;
        c += vec3(0.9, 0.7, 0.35) * stars(uv, T * 0.4, 0.05) * 0.35;
        return c;
      }

      vec3 aurora(vec2 uv, vec3 V, float T) {
        vec3 c = mix(vec3(0.03, 0.026, 0.055), vec3(0.012, 0.016, 0.03), uv.y);
        for (int i = 0; i < 3; i++) {
          float fi = float(i);
          vec2 p = uv + V.xy * (0.02 + 0.02 * fi);
          float edge = 0.2 + 0.27 * fi + 0.045 * sin(p.x * 6.0 + T * 0.22 + fi * 2.1)
                     + 0.06 * (s_noise(vec2(p.x * 2.6 + fi * 7.0, T * 0.1 + fi)) - 0.5);
          float d = p.y - edge;
          float rise = d > 0.0 ? exp(-d * 16.0) : exp(d * 110.0);
          float ray = s_noise(vec2(p.x * 90.0 + fi * 13.0, T * 0.3 + fi * 4.0));
          ray = 0.1 + 0.9 * ray * ray * ray;
          float flick = 0.55 + 0.45 * s_noise(vec2(p.x * 3.5 - T * 0.35, fi * 3.0 + T * 0.05));
          vec3 col = i == 0 ? vec3(0.55, 0.4, 1.0) : i == 1 ? vec3(0.35, 0.5, 1.0) : vec3(0.3, 0.9, 0.75);
          c += col * rise * ray * flick * 0.8;
        }
        c += vec3(0.92, 0.96, 1.0) * stars(uv, T, 0.07) * 1.2;
        return c;
      }

      // the cut stone: its facets stepping inward from the edge (widths in mm, narrowing), the corners cut at 45°
      vec3 diamond(vec2 p, vec2 hs, vec3 V, vec3 L, float T, vec2 uv) {
        vec2 a = abs(p);
        vec2 inset = hs - a;
        float dc = (hs.x + hs.y - 4.0 - (a.x + a.y)) * 0.70711;
        float d = min(min(inset.x, inset.y), dc);
        vec2 n2 = d == dc ? normalize(sign(p + 1e-5)) : inset.x < inset.y ? vec2(sign(p.x), 0.0) : vec2(0.0, sign(p.y));
        // tiers: the bezel, then steps narrowing toward the table
        float edges[7];
        edges[0] = 0.0; edges[1] = 4.5; edges[2] = 7.5; edges[3] = 10.0; edges[4] = 12.0; edges[5] = 13.6; edges[6] = 14.9;
        float tier = 6.0, t0 = edges[6], t1 = 1e3;
        for (int i = 0; i < 6; i++) if (d >= edges[i] && d < edges[i + 1]) { tier = float(i); t0 = edges[i]; t1 = edges[i + 1]; }
        float inT = clamp((d - t0) / max(t1 - t0, 1e-3), 0.0, 1.0);
        // each tier slopes down toward the middle (the bezel steeper), alternating; the table is flat
        float slope = tier >= 6.0 ? 0.0 : tier == 0.0 ? 0.75 : mod(tier, 2.0) < 0.5 ? 0.55 : 0.28;
        vec3 N = normalize(vec3(-n2 * slope, 1.0));
        vec3 R = reflect(-V, N);
        vec3 F0 = vec3(0.95, 0.58, 0.42);
        float nv = max(dot(N, V), 0.0);
        vec3 Fr = F0 + (1.0 - F0) * pow(1.0 - nv, 5.0);
        float sky = smoothstep(-0.5, 0.9, R.y) * 0.6 + 0.4 * smoothstep(-0.1, 0.9, dot(R, L));
        vec3 env = mix(vec3(0.1, 0.04, 0.025), vec3(1.0, 0.76, 0.6), sky);
        vec3 c = Fr * env * 0.8 + vec3(1.0, 0.88, 0.78) * pow(max(dot(reflect(-L, N), V), 0.0), 36.0) * 1.3;
        // deeper is darker: the table sits at the bottom of the well, lit from within
        float depth = tier / 6.0;
        c *= 1.0 - 0.45 * depth;
        if (tier >= 6.0) {
          vec2 tq = p / max(hs - 15.0, vec2(1.0));
          c += vec3(0.9, 0.35, 0.2) * exp(-dot(tq, tq) * 1.2) * 0.25;
        }
        // the facets' edges: a bright line where a facet starts, a dark one where it ends
        float w = 0.12;
        c += vec3(1.0, 0.85, 0.7) * smoothstep(w, 0.0, d - t0) * 0.35 * step(0.5, tier + 0.5);
        c *= 1.0 - 0.45 * smoothstep(t1 - w * 2.0, t1, d) * step(tier, 5.5);
        // the corner seams (where the side facets meet the cut corner)
        float seam = abs(min(inset.x, inset.y) - dc);
        c *= 1.0 - 0.35 * smoothstep(0.18, 0.0, seam) * step(d, 14.9);
        c += vec3(1.0, 0.8, 0.6) * glitter(uv, V, N, L, T, 1.1, 0.25) * 1.4;
        return c;
      }

      vec3 rainbow(vec2 uv, vec3 V, float T) {
        vec3 c = vec3(0.045, 0.045, 0.065);
        float h = dot(uv, vec2(0.6, 0.9)) * 1.4 + V.x * 1.6 + V.y * 1.0 + T * 0.02;
        vec3 spec = 0.5 + 0.5 * cos(6.28318 * (h + vec3(0.0, 0.33, 0.67)));
        // a fine grating, and slow rings round the middle
        float lines = 0.65 + 0.35 * sin((uv.x * 0.7 + uv.y) * uCardMM.y * 5.0);
        float ring = 0.5 + 0.5 * sin(length((uv - 0.5) * uCardMM) * 1.1 - T * 0.3);
        float sweep = dot(uv, vec2(0.75, 0.65)) - (0.75 + V.x * 1.4 + V.y * 1.1);
        float band = exp(-sweep * sweep * 10.0);
        c += spec * (0.1 + 0.6 * band) * lines * (0.65 + 0.35 * ring);
        c += vec3(1.0) * stars(uv, T, 0.03) * (0.3 + band);
        return c;
      }

      // gold leaf: the back gilded, its bright parts most, with a sheen crossing it as the card turns
      vec3 goldLeaf(vec3 art, vec2 p, vec2 uv, vec3 V, vec3 L, float T) {
        float lum = dot(art, vec3(0.3, 0.59, 0.11));
        float brush = 0.85 + 0.3 * s_noise(vec2(p.x * 0.4, p.y * 9.0));
        float sweep = dot(uv, vec2(0.75, 0.65)) - (0.72 + V.x * 1.4 + V.y * 1.1);
        float band = exp(-sweep * sweep * 14.0);
        vec3 leaf = vec3(1.0, 0.76, 0.33) * (0.12 + 0.95 * lum) * brush;
        vec3 c = mix(art, leaf, 0.55) + vec3(1.0, 0.85, 0.5) * band * (0.06 + 0.22 * lum);
        return c + vec3(1.0, 0.85, 0.5) * glitter(uv, V, vec3(0.0, 0.0, 1.0), L, T, 1.1, 0.25);
      }

      // light laid over the back: it fills the dark leather and leaves the bright drawing clear
      vec3 over(vec3 art, vec3 fx) { return art + clamp(fx, 0.0, 1.0) * (1.0 - clamp(art, 0.0, 1.0)); }

      float sdRound(vec2 p, vec2 hs, float r) { vec2 q = abs(p) - (hs - r); return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }

      void main() {
        vec2 uv = vUv;
        vec2 hs = uCardMM * 0.5;
        vec2 p = (uv - 0.5) * uCardMM;
        vec3 V = normalize(vView), L = normalize(vLight);
        float T = uTime;
        float sd = sdRound(p, hs, uCornerR);
        float alpha = smoothstep(0.08, -0.08, sd);
        if (alpha <= 0.0) discard;
        // (the finishes' colours are picked as they're seen, sRGB: the back's too, until the end)
        vec3 art = pow(texture2D(uBack, uv).rgb, vec3(1.0 / 2.2));
        vec3 c = art; vec3 rim = vec3(0.0);
        if (uKind == 1) { c = over(art * 0.85, ghost(uv, V, T) * 0.8); rim = vec3(0.7, 0.85, 1.0); }
        else if (uKind == 2) { c = over(art * 0.85, molten(uv, V, L, T) * 0.9); rim = vec3(1.0, 0.75, 0.35); }
        else if (uKind == 3) { c = over(art * 0.8, aurora(uv, V, T) * 1.3); rim = vec3(0.4, 0.8, 0.85); }
        else if (uKind == 4) { vec3 cut = diamond(p, hs, V, L, T, uv); c = over(art * (0.72 + 0.7 * dot(cut, vec3(0.333))), cut * 0.22); rim = vec3(1.0, 0.7, 0.5); }
        else if (uKind == 5) { c = over(art * 0.9, rainbow(uv, V, T) * 0.75); rim = vec3(0.8, 0.85, 1.0); }
        else if (uKind == 6) { c = goldLeaf(art, p, uv, V, L, T); rim = vec3(1.0, 0.85, 0.5); }
        // the sleeve's edge: a frosted or coloured rim; and a broad glare that follows the view
        float edge = smoothstep(0.7, 0.0, -sd);
        c += rim * edge * 0.4;
        vec2 g = vec2(0.5) + V.xy * vec2(2.4, 2.0);
        vec2 gd = (uv - g) * vec2(1.0, 0.72);
        c += vec3(1.0, 0.97, 0.93) * exp(-dot(gd, gd) * 10.0) * uGlare * 0.25 * (uKind == 0 || uKind == 6 ? 0.3 : 1.0);
        // to linear, which the output converts back
        c = pow(max(c, 0.0), vec3(2.2));
        cardFx(c, alpha, uv);
        gl_FragColor = vec4(c, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}
