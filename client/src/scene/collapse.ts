import * as THREE from 'three';
import gsap from 'gsap';
import { FLOOR_RING_V, type Stage } from './stage';
import { Frame, type Magic } from './magic';
import { sfx } from '../audio';
import { settings } from '../settings';

/**
 * A lost player's mat collapses into magma (five seconds): the ground shudders and cracks into plates whose seams
 * glow, magma wells up beneath them, the plates break free one after another, rock and sink into it, the lava
 * heaving with rings where each goes under and lapping at the crater's shore, and then it cools over into a scar:
 * the battlefield's own painted ground, charred and resealed, crossed by a few molten fissures. The scar stays for
 * the rest of the game.
 *
 * Two finely divided planes per pit:
 * - the ground, drawn with the floor's painting so it starts out as the floor. Its vertex shader drops, tilts and
 *   rocks each vertex's Voronoi plate; where neighbouring plates part, the stretched triangles between them become
 *   the pit's walls. The fragment shader lights each plate by its tilt and heats it where the lava touches it.
 * - the magma, a surface of its own whose vertex shader raises long swells, the rings spreading from each plate as
 *   it plunges in, and wavelets running in to the shore. It's lit from the waves' slopes, coloured by temperature
 *   (dark crust rafts with glowing cracks, which the waves break up, over molten rock), and shows the plates going
 *   under it as dark shapes.
 * The plates meet the lava by depth: where a plate's surface goes below the magma's, the magma hides it. Seams,
 * walls, the waterline and the scar are worked out per pixel from the same functions, so nothing follows the
 * meshes' triangles. The floor cuts a hole where the pit is (Stage.setFloorHoles), or its plane would hide the pit.
 *
 * The plates' randomness uses a hash that plain float arithmetic reproduces, so the splashes thrown up (particles,
 * from TypeScript) come from the plate and the moment the shader sinks it.
 */

/** How far around the mat the ground gives way (world units): the crater's rim. */
const RIM = 2.0;
/** Total length of the collapse, seconds. */
export const COLLAPSE_SECONDS = 5;

// the timeline, seconds from the start (the shaders' clock)
const T_TREMOR = 0;
const T_CRACK = 0.15;
const T_MAGMA = 0.3;
const MAGMA_SPAN = 1.25;
const T_SINK = 0.65;
const SINK_SPAN = 2.5;
const T_COOL = 3.35;
const COOL_SPAN = 1.55;
/** each plate lets go somewhere in the first part of the sink (as a share of it), then falls for the rest */
const RELEASE = 0.5;
/** the magma's surface when it's up: a little below the floor, so the crater's lip stands clear */
const LEVEL_UP = -0.3;
const LEVEL_DOWN = -3.2;
/** plates are about this many world units across (the Voronoi grid's cell) */
const CELL = 1 / 0.32;
/** how thick the ground's plates are (their broken sides show as they part) */
const THICK = 1.1;

const f = (n: number): string => n.toFixed(4);

/** Shared by the ground and the magma: the crater, the plates, how each falls, and the lava's waves. */
const common = /* glsl */ `
  uniform float uSink;    // 0..1, linear in time: the plates letting go and falling
  uniform float uMagma;   // 0..1: the magma rising
  uniform float uTremor;  // 0..1: the ground shuddering before and as it goes
  uniform float uCool;    // 0..1: the magma sealing over (its waves die away)
  uniform float uTime;    // the stage's clock (the lava's drift, the scar's glow)
  uniform float uClock;   // seconds since the collapse began (waves, rings, rocking)
  uniform vec4 uHole;     // the pit's world box (minX, minZ, maxX, maxZ)

  // a hash plain float arithmetic reproduces (no sin), so TypeScript finds the same plates
  vec2 h2(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
  }
  // gradient noise, -1..1: smooth, with none of value noise's grid
  float gnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec2 a = h2(i) * 2.0 - 1.0, b = h2(i + vec2(1, 0)) * 2.0 - 1.0;
    vec2 c = h2(i + vec2(0, 1)) * 2.0 - 1.0, d = h2(i + vec2(1, 1)) * 2.0 - 1.0;
    return mix(mix(dot(a, f), dot(b, f - vec2(1, 0)), u.x), mix(dot(c, f - vec2(0, 1)), dot(d, f - vec2(1, 1)), u.x), u.y) * 1.4;
  }
  float sdBox(vec2 p, vec4 b) {
    vec2 q = abs(p - (b.xy + b.zw) * 0.5) - (b.zw - b.xy) * 0.5;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  }
  // 0 at the crater's (wandering) edge, 1 from a little inside the mat's edge
  float crater(vec2 p) {
    float m = clamp((-sdBox(p, uHole) - 0.25 + gnoise(p * 0.45) * 0.65) / ${(RIM - 0.5).toFixed(2)}, 0.0, 1.0);
    return m * m * (3.0 - 2.0 * m);
  }
  vec2 plateCentre(vec2 cid) { return (cid + 0.1 + h2(cid) * 0.8) * ${f(CELL)}; }
  // which plate p is on (the nearest of a jittered grid of points), the way to its centre (in cell units), and
  // how far p is from the nearest seam
  void plate(vec2 p, out vec2 cid, out vec2 toCentre, out float edge) {
    vec2 g = p / ${f(CELL)};
    vec2 gi = floor(g), gf = fract(g);
    float f1 = 8.0, f2 = 8.0;
    vec2 r1 = vec2(0.0);
    cid = vec2(0.0);
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 o = vec2(float(i), float(j));
        vec2 r = o + 0.1 + h2(gi + o) * 0.8 - gf;
        float d = dot(r, r);
        if (d < f1) { f2 = f1; f1 = d; cid = gi + o; r1 = r; }
        else if (d < f2) { f2 = d; }
      }
    }
    toCentre = r1;
    edge = sqrt(f2) - sqrt(f1);
  }
  // when the plate lets go (share of the sink), how deep it ends up, and the share of its fall at which it meets
  // the lava (its surface reaching the risen magma)
  float releaseOf(vec2 cid) { return h2(cid + 7.0).x * ${f(RELEASE)}; }
  float depthOf(vec2 cid) { return 2.4 + h2(cid + 7.0).y * 2.2; }
  float impactK(vec2 cid) { return pow(${f(-LEVEL_UP + 0.25)} / depthOf(cid), 1.0 / 1.7); }
  // how far through its fall the plate is (0..1)
  float fallOf(vec2 cid) { return clamp((uSink - releaseOf(cid)) / ${f(1 - RELEASE)}, 0.0, 1.0); }
  float dropOf(vec2 cid) { float k = fallOf(cid); return k * k; }
  // the plate's surface height at p: a jolt as it breaks free, then sinking faster, tipping as it goes and rocking
  // on the lava as it goes under; held to the floor toward the rim
  // (slope: how it rises across the world, for lighting the tipped plate)
  float plateY(vec2 cid, vec2 toCentre, float m, out vec2 slope) {
    float k = fallOf(cid);
    vec2 hs = h2(cid + 3.0);
    float age = uClock - (${f(T_SINK)} + releaseOf(cid) * ${f(SINK_SPAN)});
    float y = -0.16 * smoothstep(0.0, 0.05, k) - depthOf(cid) * pow(k, 1.7);
    vec2 tilt = (hs - 0.5) * 0.55 * (0.2 + 0.8 * k) * smoothstep(0.0, 0.06, k);
    vec2 rockAxis = vec2(-tilt.y, tilt.x) + vec2(0.12, 0.05);
    float rock = sin(age * 4.6 + hs.x * 6.28) * 0.22 * exp(-max(age, 0.0) * 0.7) * step(0.0, age);
    vec2 g = (tilt + rockAxis * rock) * 0.32;
    slope = -g * m;
    return (y + dot(toCentre * ${f(CELL)}, g)) * m;
  }
  float plateY(vec2 cid, vec2 toCentre, float m) { vec2 s; return plateY(cid, toCentre, m, s); }
  float magmaLevel() { return mix(${f(LEVEL_DOWN)}, ${f(LEVEL_UP)}, uMagma); }

  // the lava's waves at p (height above its level), and how churned it is there (the rings' energy, 0..~1)
  float magmaWaves(vec2 p, out float energy) {
    float t = uClock;
    float live = uMagma * (1.0 - uCool);
    energy = 0.0;
    if (live <= 0.001) return 0.0;
    // long swells crossing, and a slow heave
    float h = sin(dot(p, vec2(0.33, 0.13)) + t * 1.35) * 0.045
            + sin(dot(p, vec2(-0.19, 0.29)) + t * 1.1) * 0.035
            + sin(dot(p, vec2(0.07, -0.41)) - t * 1.7) * 0.022
            + gnoise(p * 0.21 + vec2(t * 0.13, -t * 0.09)) * 0.07;
    // wavelets running in to the shore, broken up so they don't ring the crater evenly
    float m = crater(p);
    float shore = smoothstep(0.0, 0.1, m) * (1.0 - smoothstep(0.1, 0.6, m));
    h += sin(m * 24.0 + t * 3.4 + gnoise(p * 0.5) * 2.5) * 0.06 * shore * (0.6 + 0.4 * gnoise(p * 0.3 + t * 0.2));
    // rings from the plates going under: a dip where it plunged, a dome as the lava closes back over, and a ring
    // running outward; each plate's reach ends before the next cells' plates take over
    vec2 gi = floor(p / ${f(CELL)});
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 cid = gi + vec2(float(i), float(j));
        vec2 c = plateCentre(cid);
        float mc = crater(c);
        if (mc < 0.35) continue;
        float age = uClock - (${f(T_SINK)} + (releaseOf(cid) + impactK(cid) * ${f(1 - RELEASE)}) * ${f(SINK_SPAN)});
        if (age <= 0.0) continue;
        float d = length(p - c);
        float reach = 1.0 - smoothstep(2.3, 3.25, d);
        float front = age * 3.0;
        float dr = d + gnoise(p * 0.9 + cid * 1.7) * 0.45;
        float ring = sin((dr - front) * 3.2) * exp(-(dr - front) * (dr - front) * 1.2) * exp(-age * 1.15);
        float plunge = -0.42 * exp(-age * 3.2) * exp(-d * d * 0.22) + 0.3 * exp(-(age - 0.55) * (age - 0.55) * 9.0) * exp(-d * d * 0.45);
        h += (ring * 0.13 + plunge) * reach * mc;
        energy += (abs(ring) * 0.5 + exp(-age * 1.8) * exp(-d * d * 0.35)) * reach * mc;
      }
    }
    return h * live;
  }
  float magmaH(vec2 p) { float e; return magmaLevel() + magmaWaves(p, e); }
`;

/** Shared by both fragment shaders: noise, the lava's colours, the painted floor and the scar. */
const surface = /* glsl */ `
  uniform sampler2D uFloor;
  uniform vec4 uFloorRect;
  uniform float uHasFloor;
  uniform vec4 uMat;      // the mat's world box

  const vec3 TINT = vec3(1.0, 0.3, 0.04);
  const mat2 ROT = mat2(0.8, -0.6, 0.6, 0.8);
  const vec3 LIGHT = vec3(-0.33, 0.85, 0.42); // toward the key light (normalised below)

  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * gnoise(p); p = ROT * p * 2.03; a *= 0.5; }
    return v * 0.5 + 0.5;
  }
  // temperature to colour, black through deep red, orange and yellow to white hot (the hot end past the bloom's
  // threshold)
  vec3 heatColor(float T) {
    vec3 c = vec3(0.018, 0.008, 0.006);
    c = mix(c, vec3(0.22, 0.02, 0.006), smoothstep(0.05, 0.28, T));
    c = mix(c, vec3(0.75, 0.12, 0.012), smoothstep(0.25, 0.5, T));
    c = mix(c, vec3(1.25, 0.42, 0.05), smoothstep(0.48, 0.72, T));
    c = mix(c, vec3(1.8, 1.05, 0.35), smoothstep(0.74, 1.0, T));
    return c;
  }
  // molten rock, as the floor's borders flow: slow drifting heat with faster ripples, crust drifting over it
  vec3 lava(vec2 p, float hotter) {
    float t = uTime;
    float heat = fbm(p * 0.6 + vec2(t * 0.22, -t * 0.15)) * 1.15 + gnoise(p * 2.0 - vec2(t * 0.5, t * 0.35)) * 0.18 - 0.2 + hotter;
    heat = clamp(heat, 0.0, 1.0);
    vec3 c = mix(TINT * 0.3, TINT * 1.2, smoothstep(0.2, 0.62, heat));
    c = mix(c, mix(TINT * 1.2, vec3(1.6, 1.5, 1.3), 0.4), smoothstep(0.7, 0.95, heat));
    float crust = smoothstep(0.52, 0.72, fbm(p * 0.4 + vec2(-t * 0.05, t * 0.04) + 40.0));
    return mix(c, TINT * 0.1 + 0.015, crust * 0.8);
  }
  // the painted floor at p, exactly as the floor draws it (dark stone beyond the painting)
  vec3 floorAt(vec2 p) {
    vec3 stone = vec3(0.05, 0.048, 0.06) * (0.75 + 0.5 * fbm(p * 0.3));
    if (uHasFloor < 0.5) return stone;
    vec2 fuv = vec2(0.5 + (p.x - uFloorRect.x) / uFloorRect.z, ${FLOOR_RING_V.toFixed(3)} - (p.y - uFloorRect.y) / uFloorRect.w);
    float inside = smoothstep(0.0, 0.06, fuv.x) * smoothstep(1.0, 0.94, fuv.x) * smoothstep(0.0, 0.08, fuv.y) * smoothstep(1.0, 0.92, fuv.y);
    return mix(stone * 0.35, texture2D(uFloor, clamp(fuv, 0.0, 1.0)).rgb * 0.92, inside);
  }
  // distance (world units) to the zero line of gradient noise at scale f: its value over its slope, so a line
  // keeps an even width where the noise is flat instead of smearing into a band
  float lineDist(vec2 q, float f) {
    vec2 x = q * f;
    float n = gnoise(x);
    vec2 g = vec2(gnoise(x + vec2(0.02, 0.0)) - n, gnoise(x + vec2(0.0, 0.02)) - n) / 0.02;
    return abs(n) / max(length(g), 0.35) / f;
  }
  // the resealed ground: the painting itself, a shade darker and scorched, the old plate seams left as fine
  // dark cracks in it, and a few thin molten fissures meandering through like the floor's own lava cracks
  vec3 scar(vec2 p, vec3 ground, float m, float edge, float aa) {
    vec2 pw = p + vec2(fbm(p * 0.18 + 3.0), fbm(p * 0.18 + 9.0)) * 4.0;
    float d = lineDist(pw, 0.13);
    float open = smoothstep(0.42, 0.62, fbm(p * 0.11 + 21.0)) * m;
    float w = 0.05 + 0.07 * fbm(p * 0.4);
    float fissure = smoothstep(w + aa, w - aa, d) * open;
    float near = exp(-d * 2.2) * open;
    float d2 = lineDist(pw + 17.0, 0.42);
    float offshoot = smoothstep(0.03 + aa, 0.03 - aa, d2) * smoothstep(0.55, 0.75, fbm(p * 0.5 + 11.0)) * m;

    vec3 c = ground * mix(1.0, 0.8, m);
    c *= 1.0 - near * 0.45;
    c += TINT * 0.22 * near * near * (0.7 + 0.3 * sin(uTime * 1.1 + p.x * 0.3));
    float seamLine = smoothstep(0.03 + aa * 0.3, 0.012, edge) * m;
    c *= 1.0 - seamLine * 0.5;
    vec3 hot = lava(p, -0.05) * 0.75;
    c = mix(c, mix(vec3(0.02, 0.012, 0.01), hot * 0.5, 0.4), offshoot);
    c = mix(c, hot, fissure);
    float core = smoothstep(w * 0.35 + aa * 0.6, w * 0.35 - aa * 0.6, d) * open;
    return mix(c, mix(TINT * 1.3, vec3(1.5, 1.2, 0.7), 0.35), core * 0.85);
  }
`;

// ---- the ground: plates ------------------------------------------------------------------------

const groundVertex = /* glsl */ `
  ${common}
  attribute vec2 aCell;   // the plate this vertex belongs to
  attribute float aWall;  // 0 on the plate's top, 1 on its broken sides
  attribute float aDown;  // on a side: 0 along the top edge, 1 along the bottom
  varying vec3 vW;
  flat varying vec2 vCell;
  varying float vWall;
  varying float vDown;

  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vec2 p = w.xz;
    vec2 toCentre = (plateCentre(aCell) - p) / ${f(CELL)};
    float m = crater(p);
    float y = plateY(aCell, toCentre, m);
    y += sin(uTime * 47.0 + h2(aCell + 7.0).x * 30.0) * 0.045 * uTremor * (1.0 - dropOf(aCell)) * m;
    w.y += y - aDown * ${f(THICK)};
    vW = w.xyz;
    vCell = aCell;
    vWall = aWall;
    vDown = aDown;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const groundFragment = /* glsl */ `
  ${common}
  ${surface}
  uniform float uCrack;   // 0..1: the seams opening and glowing
  varying vec3 vW;
  flat varying vec2 vCell;
  varying float vWall;
  varying float vDown;

  void main() {
    vec2 p = vW.xz;
    float aa = max(fwidth(p.x), fwidth(p.y));
    float m = crater(p);
    vec2 cid = vCell;
    vec2 toCentre = (plateCentre(cid) - p) / ${f(CELL)};
    float k = fallOf(cid) * m;
    float drop = dropOf(cid) * m;
    vec2 slope;
    float yPlate = plateY(cid, toCentre, m, slope);
    float molten = uMagma * (1.0 - uCool);
    float level = magmaH(p);
    float dz = vW.y - level;
    vec3 hot = lava(p, 0.1);

    if (vWall > 0.5) {
      // the plate's broken side: raw rock, glowing in the fresh crack, lit from below by the lava, molten where
      // it's going under
      float grain = fbm(vec2(p.x + p.y, vW.y * 2.5) * 1.7 + cid * 3.1);
      vec3 rock = mix(vec3(0.05, 0.035, 0.03), vec3(0.15, 0.11, 0.09), grain);
      float T = uCrack * 0.3 * (1.0 - vDown * 0.5) + exp(-max(dz, 0.0) * 0.85) * smoothstep(0.0, 0.25, uMagma) * 0.62;
      T += exp(-vDown * 10.0) * 0.22 * uCrack;
      vec3 col = rock * (0.35 + 0.65 * (1.0 - vDown)) + heatColor(clamp(T + grain * 0.08, 0.0, 1.0));
      // where the lava climbs it
      float lick = 0.06 + 0.08 * gnoise(p * 2.6 + vec2(uTime * 0.9, -uTime * 0.7));
      col = mix(col, heatColor(0.66 + 0.1 * grain), smoothstep(lick + 0.03, lick - 0.03, dz) * molten);
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
      return;
    }

    vec2 cell, tc;
    float edge;
    plate(p, cell, tc, edge);

    vec3 ground = floorAt(p);
    float sm = sdBox(p, uMat);
    ground *= mix(1.0, 0.91, smoothstep(aa, -aa, sm));

    // the mat's molten border, as the floor drew it, until the ground gives way
    vec2 pw = p + vec2(gnoise(p * 0.33 + 11.0), gnoise(p * 0.33 + 27.0)) * 0.55;
    float border = smoothstep(0.09 + aa, 0.09 - aa, abs(sdBox(pw, uMat))) * (1.0 - smoothstep(0.0, 0.5, uSink));
    vec3 col = mix(ground, lava(p, 0.25), border);

    // each plate lit by its own tilt (flat ground keeps its colour)
    vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
    vec3 L = normalize(LIGHT);
    col *= clamp(dot(n, L) / L.y, 0.3, 1.3);

    // the plate heating as it sinks: charring, then hairline cracks opening in it and glowing from within
    vec2 cw = p + vec2(gnoise(p * 0.7 + 3.0), gnoise(p * 0.7 + 8.0)) * 0.6;
    float fracture = lineDist(cw + cid * 5.3, 0.5);
    float heat = smoothstep(0.2, 0.9, k);
    col *= 1.0 - heat * 0.5;
    float fw = 0.012 + 0.018 * heat;
    float glowCrack = smoothstep(fw + aa, fw - aa * 0.5, fracture) * heat;
    col = mix(col, heatColor(0.55 + 0.2 * heat), glowCrack);
    col += heatColor(0.5) * exp(-fracture * 18.0) * heat * 0.25;

    // seams: hairline cracks glowing as the ground splits; on a fallen plate, the hot edge it broke along
    float sw = 0.03 + 0.06 * drop;
    float seam = smoothstep(sw + aa * 0.5, sw - aa * 0.5, edge) * m * uCrack;
    col = mix(col, hot * (1.1 + 0.25 * sin(uTime * 9.0 + p.x)), seam);

    // the waterline: rock the lava touches glows, a film of it licks up the plate, and the lava's light falls
    // on everything near it
    float wet = molten * smoothstep(0.0, 0.1, m);
    float lick = 0.05 + 0.035 * gnoise(p * 1.1 + vec2(uTime * 0.6, -uTime * 0.45));
    float film = smoothstep(lick + 0.03 + aa * 0.3, lick - 0.03, dz) * wet;
    float front = exp(-abs(dz - lick) * 40.0) * wet;
    float glow = exp(-max(dz, 0.0) * 5.0) * wet;
    col += heatColor(0.55) * glow * 0.45;
    col = mix(col, heatColor(0.55 + 0.08 * gnoise(p * 1.5 + uTime * 0.5)), film);
    col += heatColor(0.75) * front * 0.5;
    col += TINT * 0.08 * exp(-max(dz, 0.0) * 1.4) * molten * smoothstep(0.0, 0.15, m);

    // the crater's lip: scorched where the heat came up to it (the floor carries on unchanged beyond)
    float lip = smoothstep(0.0, 0.12, m) * (1.0 - smoothstep(0.12, 0.45, m)) * uMagma;
    col *= 1.0 - lip * 0.35;

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

// ---- the magma ---------------------------------------------------------------------------------

const magmaVertex = /* glsl */ `
  ${common}
  varying vec3 vW;

  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    w.y = magmaH(w.xz);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const magmaFragment = /* glsl */ `
  ${common}
  ${surface}
  varying vec3 vW;

  // cellular noise: distance to the nearest seam between cells (for the cracks in the crust)
  float cells(vec2 p) {
    vec2 gi = floor(p), gf = fract(p);
    float f1 = 8.0, f2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 o = vec2(float(i), float(j));
        vec2 r = o + h2(gi + o + 19.0) - gf;
        float d = dot(r, r);
        if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
      }
    }
    return sqrt(f2) - sqrt(f1);
  }

  void main() {
    vec2 p = vW.xz;
    float aa = max(fwidth(p.x), fwidth(p.y));
    float m = crater(p);
    float t = uClock;
    float molten = 1.0 - uCool;

    // sealed for good (the rest of the game): just the scar, none of the lava's work beneath it
    if (uCool >= 0.999) {
      vec2 sc, st;
      float se;
      plate(p, sc, st, se);
      vec3 g = floorAt(p) * mix(1.0, 0.91, smoothstep(aa, -aa, sdBox(p, uMat)));
      vec3 c = scar(p, g, m, se, aa);
      c *= 1.0 - smoothstep(0.0, 0.12, m) * (1.0 - smoothstep(0.12, 0.45, m)) * 0.35;
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
      return;
    }

    // the surface's slope, from the waves themselves
    float energy, e1, e2;
    float h0 = magmaWaves(p, energy);
    float hx = magmaWaves(p + vec2(0.12, 0.0), e1);
    float hz = magmaWaves(p + vec2(0.0, 0.12), e2);
    vec3 n = normalize(vec3(-(hx - h0) / 0.12, 1.0, -(hz - h0) / 0.12));

    // the flow: everything drifts on a slow warped current
    vec2 flow = vec2(uTime * 0.11, -uTime * 0.075);
    vec2 q = p * 0.28 + flow;
    vec2 warp = vec2(fbm(q + 3.1), fbm(q + 8.7)) - 0.5;
    // convection: broad hot upwellings and cooler lanes
    float conv = fbm(p * 0.42 + warp * 2.4 - flow * 1.6);
    // crust rafts riding the current, cracked into plates whose seams glow; churned lava breaks them up
    vec2 rp = p * 0.55 + warp * 2.0 + flow * 2.4;
    float raftField = fbm(p * 0.19 + warp * 1.2 + flow * 1.4 + 50.0);
    float crust = smoothstep(0.41, 0.57, raftField) * (1.0 - smoothstep(0.2, 0.8, energy));
    float crack = cells(rp * 1.6);
    float vw = 0.03 + 0.07 * fbm(rp * 0.7 + 4.0);
    float vein = 1.0 - smoothstep(0.0, vw + aa * 0.8, crack);
    float veinCore = 1.0 - smoothstep(0.0, vw * 0.3 + aa * 0.5, crack);
    // the crust's skin also wrinkles across the crests
    float stretch = clamp((1.0 - n.y) * 18.0, 0.0, 1.0);

    // the molten rock's own texture: ropy skin dragged along the current, and hot filaments where it tears
    vec2 fd = normalize(vec2(1.0, -0.68) + warp * 1.6);
    vec2 fp = vec2(dot(p, fd), dot(p, vec2(-fd.y, fd.x)));
    float rope = gnoise(vec2(fp.x * 0.55, fp.y * 3.2) - vec2(uTime * 0.35, 0.0) + warp * 2.0);
    float fil = pow(1.0 - abs(gnoise(p * 0.6 + warp * 3.2 - flow * 2.2)), 16.0);

    float T = 0.13 + conv * 0.52 + gnoise(p * 2.2 - flow * 4.0) * 0.04;
    T += rope * 0.045 + fil * 0.16;
    T += energy * 0.16 + stretch * 0.1;
    // rafts: cool rock with glowing cracks of varying width, a hot rim where they meet the melt
    float crustT = 0.035 + vein * (0.42 + 0.1 * fbm(rp * 2.0)) + veinCore * 0.12 + stretch * 0.12;
    T = mix(T, crustT, crust) + crust * (1.0 - crust) * 4.0 * 0.12;

    // a rocky bump on the crust and a fine skin on the melt, for the light to catch
    vec2 bp = rp * 2.6;
    float b0 = fbm(bp), b1 = fbm(bp + vec2(0.06, 0.0)), b2 = fbm(bp + vec2(0.0, 0.06));
    float bump = mix(0.35, 1.6, crust);
    n = normalize(n + vec3(-(b1 - b0), 0.0, -(b2 - b0)) / 0.06 * 0.12 * bump);

    // the plates going under: dark cooler shapes beneath the surface, fading with depth, and a bright band where
    // a plate breaks the surface (the lava climbing its edge)
    vec2 cid, toCentre;
    float edge;
    plate(p, cid, toCentre, edge);
    float under = (magmaLevel() + h0) - plateY(cid, toCentre, m);
    float fallen = smoothstep(0.0, 0.15, dropOf(cid)) * m;
    T -= 0.38 * exp(-max(under, 0.0) * 1.6) * smoothstep(0.0, 0.08, under) * fallen;
    T += 0.35 * exp(-abs(under) * 9.0) * fallen;
    // and the seams between them, still hot channels as they sink
    T += 0.18 * (1.0 - smoothstep(0.0, 0.18, edge)) * fallen * exp(-max(under, 0.0) * 0.8);

    // toward the shore it's cooler and crusted against the rock
    T -= (1.0 - smoothstep(0.05, 0.35, m)) * 0.25;
    T = clamp(T, 0.0, 1.05);
    vec3 col = heatColor(T);

    // light: the crust is rock (lit by the key light, glossy where it's fresh), the molten rock catches glints
    vec3 L = normalize(LIGHT);
    vec3 V = normalize(cameraPosition - vW);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(n, H), 0.0), 70.0);
    float rough = mix(0.35, 0.8, crust);
    col += vec3(0.16, 0.13, 0.11) * crust * (1.0 - vein) * pow(max(dot(n, L), 0.0), 1.5) * 0.55;
    col += vec3(1.0, 0.75, 0.5) * spec * (0.25 + 0.5 * crust) * rough;
    float fres = pow(1.0 - max(dot(n, V), 0.0), 4.0);
    col += heatColor(0.6) * fres * 0.18 * (1.0 - crust);
    // a slow throb in the heat
    col *= 0.92 + 0.08 * sin(uTime * 1.7 + conv * 6.0);

    // sealing over: the waves die away and it crusts into the scar
    vec2 pc, tc;
    float pe;
    plate(p, pc, tc, pe);
    float skin = smoothstep(uCool * 1.35 - 0.3, uCool * 1.35, fbm(p * 0.3 + 5.0));
    float sealed = (1.0 - skin) * smoothstep(0.0, 0.12, uCool);
    vec3 ground = floorAt(p);
    ground *= mix(1.0, 0.91, smoothstep(aa, -aa, sdBox(p, uMat)));
    col = mix(col, scar(p, ground, m, pe, aa), sealed);
    // the lip's scorch carries over the shore
    float lip = smoothstep(0.0, 0.12, m) * (1.0 - smoothstep(0.12, 0.45, m));
    col *= 1.0 - lip * 0.35 * sealed;

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

// ---- the same plates in TypeScript (for the splashes) ------------------------------------------

const fract = (x: number): number => x - Math.floor(x);
function hash2(x: number, y: number): [number, number] {
  let a = fract(x * 0.1031), b = fract(y * 0.103), c = fract(x * 0.0973);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return [fract((a + b) * c), fract((a + c) * b)];
}

/** A plate's site (its Voronoi point) in world units. */
function site(gx: number, gz: number): [number, number] {
  const [jx, jz] = hash2(gx, gz);
  return [(gx + 0.1 + jx * 0.8) * CELL, (gz + 0.1 + jz * 0.8) * CELL];
}

/** Clips a convex polygon to the half-plane where dot(p - o, n) <= 0. */
function clip(poly: [number, number][], ox: number, oz: number, nx: number, nz: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = (a[0] - ox) * nx + (a[1] - oz) * nz;
    const db = (b[0] - ox) * nx + (b[1] - oz) * nz;
    if (da <= 0) out.push(a);
    if ((da < 0) !== (db < 0) && da !== db) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/**
 * The ground of a pit as solid plates: each Voronoi cell (the same cells the shaders use) clipped to the pit, its
 * top divided finely enough to bend where the crater's edge holds it, and its sides hanging THICK below, so plates
 * that part show clean broken edges and the lava between them.
 */
function plateGeometry(hole: THREE.Vector4, fine: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const cell: number[] = [];
  const wall: number[] = [];
  const down: number[] = [];
  const vert = (x: number, z: number, gx: number, gz: number, isWall: number, d: number) => {
    pos.push(x, 0, z);
    cell.push(gx, gz);
    wall.push(isWall);
    down.push(d);
  };
  for (let gx = Math.floor(hole.x / CELL) - 1; gx <= Math.ceil(hole.z / CELL); gx++) {
    for (let gz = Math.floor(hole.y / CELL) - 1; gz <= Math.ceil(hole.w / CELL); gz++) {
      const [sx, sz] = site(gx, gz);
      let poly: [number, number][] = [[hole.x, hole.y], [hole.z, hole.y], [hole.z, hole.w], [hole.x, hole.w]];
      for (let dx = -2; dx <= 2 && poly.length; dx++) {
        for (let dz = -2; dz <= 2 && poly.length; dz++) {
          if (!dx && !dz) continue;
          const [nx, nz] = site(gx + dx, gz + dz);
          poly = clip(poly, (sx + nx) / 2, (sz + nz) / 2, nx - sx, nz - sz);
        }
      }
      if (poly.length < 3) continue;
      // the outline, each side divided into short steps
      const ring: [number, number][] = [];
      let cx = 0, cz = 0;
      for (const v of poly) { cx += v[0]; cz += v[1]; }
      cx /= poly.length; cz /= poly.length;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * fine));
        for (let j = 0; j < n; j++) ring.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]);
      }
      // the top: rings from the centre out to the outline
      const rings = Math.max(2, Math.ceil(CELL * 0.5 * fine));
      const at = (r: number, j: number): [number, number] => {
        const v = ring[j % ring.length];
        return [cx + (v[0] - cx) * r / rings, cz + (v[1] - cz) * r / rings];
      };
      for (let j = 0; j < ring.length; j++) {
        for (let r = 0; r < rings; r++) {
          const a0 = at(r, j), a1 = at(r, j + 1), b0 = at(r + 1, j), b1 = at(r + 1, j + 1);
          if (r === 0) {
            vert(cx, cz, gx, gz, 0, 0); vert(b1[0], b1[1], gx, gz, 0, 0); vert(b0[0], b0[1], gx, gz, 0, 0);
          } else {
            vert(a0[0], a0[1], gx, gz, 0, 0); vert(a1[0], a1[1], gx, gz, 0, 0); vert(b1[0], b1[1], gx, gz, 0, 0);
            vert(a0[0], a0[1], gx, gz, 0, 0); vert(b1[0], b1[1], gx, gz, 0, 0); vert(b0[0], b0[1], gx, gz, 0, 0);
          }
        }
      }
      // the sides, hanging down from the outline (facing outward)
      for (let j = 0; j < ring.length; j++) {
        const a = ring[j], b = ring[(j + 1) % ring.length];
        vert(a[0], a[1], gx, gz, 1, 0); vert(b[0], b[1], gx, gz, 1, 1); vert(b[0], b[1], gx, gz, 1, 0);
        vert(a[0], a[1], gx, gz, 1, 0); vert(a[0], a[1], gx, gz, 1, 1); vert(b[0], b[1], gx, gz, 1, 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCell', new THREE.Float32BufferAttribute(cell, 2));
  g.setAttribute('aWall', new THREE.Float32BufferAttribute(wall, 1));
  g.setAttribute('aDown', new THREE.Float32BufferAttribute(down, 1));
  return g;
}

interface Impact { at: THREE.Vector3; time: number; size: number }

/** Each plate well inside the crater, where it is and when it plunges into the lava (seconds from the start). */
function impacts(mat: THREE.Vector4): Impact[] {
  const out: Impact[] = [];
  for (let gx = Math.floor((mat.x - RIM) / CELL) - 1; gx <= Math.ceil((mat.z + RIM) / CELL); gx++) {
    for (let gz = Math.floor((mat.y - RIM) / CELL) - 1; gz <= Math.ceil((mat.w + RIM) / CELL); gz++) {
      const [x, z] = site(gx, gz);
      // well inside the mat: the crater's wandering edge is the shader's business
      if (x < mat.x + 0.6 || x > mat.z - 0.6 || z < mat.y + 0.6 || z > mat.w - 0.6) continue;
      const [rel, dep] = hash2(gx + 7, gz + 7);
      const release = rel * RELEASE;
      const depth = 2.4 + dep * 2.2;
      const k = Math.pow((-LEVEL_UP + 0.25) / depth, 1 / 1.7);
      out.push({ at: new THREE.Vector3(x, LEVEL_UP, z), time: T_SINK + (release + k * (1 - RELEASE)) * SINK_SPAN, size: depth });
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

interface Pit {
  ground: THREE.Mesh;
  magma: THREE.Mesh;
  materials: THREE.ShaderMaterial[];
  hole: THREE.Vector4;
}

export class Collapse {
  private readonly pits: Pit[] = [];
  private live = 0;

  constructor(private readonly stage: Stage, private readonly magic: Magic) {
    stage.onTick((_dt, t) => {
      for (const pit of this.pits) for (const m of pit.materials) m.uniforms.uTime.value = t;
    });
    stage.onBusy(() => this.live > 0);
  }

  /** A pit for a mat's world box (minX, minZ, maxX, maxZ), flat and whole: the floor as it was. */
  private open(mat: THREE.Vector4): Pit {
    const hole = new THREE.Vector4(mat.x - RIM, mat.y - RIM, mat.z + RIM, mat.w + RIM);
    const w = hole.z - hole.x;
    const d = hole.w - hole.y;
    const low = settings.floorDetail === 'low';
    // shared uniforms: both surfaces follow one timeline
    const uniforms = {
      ...this.stage.floorUniforms(),
      uSink: { value: 0 },
      uMagma: { value: 0 },
      uTremor: { value: 0 },
      uCrack: { value: 0 },
      uCool: { value: 0 },
      uTime: { value: 0 },
      uClock: { value: 0 },
      uHole: { value: hole.clone() },
      uMat: { value: mat.clone() },
    };
    const place = (mesh: THREE.Mesh, y: number) => {
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set((hole.x + hole.z) / 2, y, (hole.y + hole.w) / 2);
      mesh.frustumCulled = false;
      this.stage.scene.add(mesh);
    };
    // the ground: solid plates, finely divided enough to bend at the crater's edge
    const groundMat = new THREE.ShaderMaterial({ uniforms, vertexShader: groundVertex, fragmentShader: groundFragment, side: THREE.DoubleSide });
    const ground = new THREE.Mesh(plateGeometry(hole, low ? 1.6 : 2.6), groundMat);
    ground.position.y = -0.02;
    ground.frustumCulled = false;
    this.stage.scene.add(ground);
    // the magma: fine enough for its rings (about six vertices a wavelength)
    const mper = low ? 2.5 : 4.5;
    const magmaMat = new THREE.ShaderMaterial({ uniforms, vertexShader: magmaVertex, fragmentShader: magmaFragment });
    const magma = new THREE.Mesh(new THREE.PlaneGeometry(w, d, Math.ceil(w * mper), Math.ceil(d * mper)), magmaMat);
    place(magma, 0);
    const pit = { ground, magma, materials: [groundMat, magmaMat], hole };
    this.pits.push(pit);
    this.stage.setFloorHoles(this.pits.map((x) => x.hole));
    return pit;
  }

  /** A scar from a collapse that happened before this view joined (a reload mid-game): no animation. */
  scar(mat: THREE.Vector4): void {
    const u = this.open(mat).materials[0].uniforms;
    u.uSink.value = 1;
    u.uMagma.value = 1;
    u.uCrack.value = 1;
    u.uCool.value = 1;
    u.uClock.value = 1000;
  }

  /**
   * The mat at `mat` collapses into magma and cools to a scar (COLLAPSE_SECONDS). Resolves once it has cooled.
   */
  play(mat: THREE.Vector4): Promise<void> {
    const pit = this.open(mat);
    const u = pit.materials[0].uniforms;
    const centre = new THREE.Vector3((mat.x + mat.z) / 2, 0, (mat.y + mat.w) / 2);
    const pan = Math.max(-1, Math.min(1, centre.x / 30));
    const span = Math.max(mat.z - mat.x, mat.w - mat.y);
    this.live++;

    const tl = gsap.timeline();
    // the ground shudders and splits
    tl.to(u.uTremor, { value: 1, duration: 0.3, ease: 'power1.in' }, T_TREMOR);
    tl.to(u.uCrack, { value: 1, duration: 0.55, ease: 'power2.in' }, T_CRACK);
    // magma wells up beneath it
    tl.to(u.uMagma, { value: 1, duration: MAGMA_SPAN, ease: 'power2.out' }, T_MAGMA);
    // the plates break free and sink, one after another (linear: the shaders time each plate from it)
    tl.to(u.uSink, { value: 1, duration: SINK_SPAN, ease: 'none' }, T_SINK);
    tl.to(u.uTremor, { value: 0, duration: 0.8 }, 1.8);
    // and it crusts over into a scar
    tl.to(u.uCool, { value: 1, duration: COOL_SPAN, ease: 'power1.inOut' }, T_COOL);

    // the lava lights the table around it: a warm light over the pit that breathes and flickers
    const light = new THREE.PointLight('#ff6a22', 0, span * 1.6, 1.6);
    light.position.set(centre.x, 3.2, centre.z);
    this.stage.scene.add(light);
    const glow = { v: 0 };
    tl.to(glow, { v: 1, duration: 1.0, ease: 'power2.out' }, T_MAGMA + 0.2);
    tl.to(glow, { v: 0, duration: COOL_SPAN, ease: 'power1.in' }, T_COOL);

    // the earth answering: a long rumble, jolts as the plates go, a hiss as it cools
    sfx.rumble(pan);
    tl.call(() => this.stage.addShake(0.22), [], 0.1);
    tl.call(() => this.stage.addShake(0.3), [], 0.6);
    tl.call(() => {
      sfx.collapse(pan);
      this.stage.addShake(0.45);
      this.stage.hitPulse(0.4, this.screenPoint(centre));
    }, [], 1.15);
    tl.call(() => sfx.sizzle(pan), [], T_COOL);

    // each plate going under throws up lava and a puff of flame, with a jolt
    const splashes = impacts(mat);
    for (const s of splashes) tl.call(() => this.splash(s), [], s.time);

    // dust as it splits, embers and flames while it's molten, steam as it cools
    const start = performance.now();
    const at = new THREE.Vector3();
    const stopTick = this.stage.onTick((dt) => {
      const t = (performance.now() - start) / 1000;
      u.uClock.value = t;
      const g = glow.v * (0.85 + 0.1 * Math.sin(t * 13) + 0.08 * Math.sin(t * 31 + 1.3));
      light.intensity = g * 60;
      const point = () => at.set(mat.x + Math.random() * (mat.z - mat.x), 0, mat.y + Math.random() * (mat.w - mat.y));
      const rate = (n: number) => Math.floor(n * dt + Math.random());
      if (t > 0.2 && t < 2.2) for (let i = rate(24); i > 0; i--) {
        this.magic.norm.emit({ pos: point().setY(0.2), vel: new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.8 + Math.random(), (Math.random() - 0.5) * 0.6), frame: Frame.Smoke, color: '#3a2e28', size: 1.4 + Math.random(), life: 1.4, alpha: 0.5, grow: 2.4, spin: Math.random() - 0.5 });
      }
      if (t > 0.9 && t < T_COOL + 0.3) for (let i = rate(60); i > 0; i--) {
        this.magic.add.emit({ pos: point().setY(LEVEL_UP + 0.05), vel: new THREE.Vector3((Math.random() - 0.5) * 1.5, 2 + Math.random() * 3.5, (Math.random() - 0.5) * 1.5), frame: Frame.Dot, color: '#ffd36a', colorEnd: '#ff3a10', size: 0.15 + Math.random() * 0.15, life: 0.8 + Math.random() * 0.8, gravity: -1.5 });
        if (Math.random() < 0.12) this.magic.add.emit({ pos: point().setY(LEVEL_UP + 0.1), vel: new THREE.Vector3(0, 1.4 + Math.random(), 0), frame: Frame.Flame, color: '#ffb347', colorEnd: '#ff2a00', size: 1 + Math.random() * 0.8, life: 0.45, grow: 0.5 });
      }
      // heat haze: faint dark smoke rising off the molten surface
      if (t > 1.3 && t < T_COOL) for (let i = rate(6); i > 0; i--) {
        this.magic.norm.emit({ pos: point().setY(0.3), vel: new THREE.Vector3((Math.random() - 0.5) * 0.3, 1.0 + Math.random() * 0.6, (Math.random() - 0.5) * 0.3), frame: Frame.Smoke, color: '#2a1a14', size: 1.6 + Math.random(), life: 2.2, alpha: 0.22, grow: 2.6, fadeIn: 0.3, spin: Math.random() - 0.5 });
      }
      if (t > T_COOL && t < COLLAPSE_SECONDS) for (let i = rate(22); i > 0; i--) {
        this.magic.norm.emit({ pos: point().setY(0.1), vel: new THREE.Vector3((Math.random() - 0.5) * 0.4, 1.2 + Math.random() * 0.8, (Math.random() - 0.5) * 0.4), frame: Frame.Smoke, color: '#8d8a90', size: 1.2 + Math.random(), life: 1.8, alpha: 0.35, grow: 3, fadeIn: 0.2, spin: Math.random() - 0.5 });
      }
    });

    return new Promise((resolve) => {
      tl.call(() => {
        stopTick();
        u.uClock.value = 1000;
        light.removeFromParent();
        light.dispose();
        this.live--;
        resolve();
      }, [], COLLAPSE_SECONDS);
    });
  }

  /** A plate plunging into the lava: a burst of molten droplets arcing out, a puff of flame and a jolt. */
  private splash(s: Impact): void {
    const big = Math.min(1.4, s.size / 3.4);
    this.stage.addShake(0.12 * big);
    const n = Math.round(14 * big);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const out = 1.2 + Math.random() * 2.6;
      this.magic.add.emit({
        pos: s.at.clone().add(new THREE.Vector3(Math.cos(a) * 0.5, 0.05, Math.sin(a) * 0.5)),
        vel: new THREE.Vector3(Math.cos(a) * out, 3.5 + Math.random() * 4 * big, Math.sin(a) * out),
        frame: Frame.Dot, color: '#ffb44a', colorEnd: '#c41800', size: 0.14 + Math.random() * 0.16, life: 0.7 + Math.random() * 0.5, gravity: 11,
      });
    }
    for (let i = 0; i < 2; i++) {
      this.magic.add.emit({ pos: s.at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.1, (Math.random() - 0.5) * 1.2)), vel: new THREE.Vector3(0, 1.8 + Math.random(), 0), frame: Frame.Flame, color: '#ff9a3a', colorEnd: '#c01800', size: 1.1 + Math.random() * 0.7, life: 0.45, grow: 0.6, alpha: 0.7 });
    }
    this.magic.norm.emit({ pos: s.at.clone().setY(0.4), vel: new THREE.Vector3(0, 1.4, 0), frame: Frame.Smoke, color: '#33241c', size: 2.2, life: 1.6, alpha: 0.45, grow: 2.2, spin: Math.random() - 0.5 });
  }

  /**
   * When the plate under a point on a collapsing mat lets go and when it has gone under the lava (seconds from the
   * collapse's start), so what stands on it can go down with it.
   */
  plateTiming(x: number, z: number): { release: number; under: number } {
    const gx0 = Math.floor(x / CELL), gz0 = Math.floor(z / CELL);
    let best = Infinity, bx = gx0, bz = gz0;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const [sx, sz] = site(gx0 + dx, gz0 + dz);
        const d = (sx - x) ** 2 + (sz - z) ** 2;
        if (d < best) { best = d; bx = gx0 + dx; bz = gz0 + dz; }
      }
    }
    const [rel, dep] = hash2(bx + 7, bz + 7);
    const release = T_SINK + rel * RELEASE * SINK_SPAN;
    const depth = 2.4 + dep * 2.2;
    const k = Math.pow((-LEVEL_UP + 0.25) / depth, 1 / 1.7);
    return { release, under: release + k * (1 - RELEASE) * SINK_SPAN };
  }

  /**
   * The scar on a mat that's leaving the table (a game down to two closing up into a duel) closes over: the floor
   * grows back in from the pit's edges to its middle while what's in it sinks away beneath, over `seconds`.
   */
  close(mat: THREE.Vector4, seconds: number): Promise<void> {
    const cx = (mat.x + mat.z) / 2;
    const cz = (mat.y + mat.w) / 2;
    const pit = this.pits.find((p) => cx > p.hole.x && cx < p.hole.z && cz > p.hole.y && cz < p.hole.w);
    if (!pit) return Promise.resolve();
    const from = pit.hole.clone();
    const st = { k: 0 };
    return new Promise((resolve) => {
      gsap.to(st, {
        k: 1,
        duration: seconds,
        ease: 'power2.inOut',
        onUpdate: () => {
          // cleared away meanwhile (a new game)
          if (!this.pits.includes(pit)) return;
          const k = st.k;
          pit.hole.set(from.x + (cx - from.x) * k, from.y + (cz - from.y) * k, from.z + (cx - from.z) * k, from.w + (cz - from.w) * k);
          pit.ground.position.y = -0.02 - k * 1.2;
          pit.magma.position.y = -k * 1.2;
          this.stage.setFloorHoles(this.pits.map((x) => x.hole));
        },
        onComplete: () => {
          for (const mesh of [pit.ground, pit.magma]) {
            mesh.removeFromParent();
            mesh.geometry.dispose();
          }
          for (const m of pit.materials) m.dispose();
          const at = this.pits.indexOf(pit);
          if (at >= 0) this.pits.splice(at, 1);
          this.stage.setFloorHoles(this.pits.map((x) => x.hole));
          resolve();
        },
      });
    });
  }

  /** Every pit filled in again (a new game). */
  clear(): void {
    for (const pit of this.pits) {
      for (const mesh of [pit.ground, pit.magma]) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
      }
      for (const m of pit.materials) m.dispose();
    }
    this.pits.length = 0;
    this.stage.setFloorHoles([]);
  }

  private screenPoint(world: THREE.Vector3): { x: number; y: number } {
    const v = world.clone().project(this.stage.camera);
    return { x: (v.x + 1) / 2, y: (v.y + 1) / 2 };
  }
}
