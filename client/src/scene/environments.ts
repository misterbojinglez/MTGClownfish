// The battlefield's environments: what the table floor is, how the players' mats (their card zones) are set apart
// on it, and what moves on it while nothing else does.
//   ritual: the painted arena of rune stone; mats bounded by cracks with lava beneath; embers rising (Stage).
//   meadow: a wind-swept field; mats are worn earth clearings fringed with clover and wildflowers, and the grass
//           around them bends in gusts that roll across the field (painted strokes and real blades, MeadowGrass);
//           swathes of long and short grass, wildflower patches, and a goat grazing her lawns (goat.ts).
//   orzhov: the Orzhov basilica, built and lit in Blender (arenas/orzhov): black and white marble with a great gilded
//           medallion under the table, coloured light from the stained glass lying across it; mats inlaid in gold
//           with glowing runes in the players' colours; pillars, statues, braziers and pews round the mats (orzhov.ts).
//   shoals: shallow turquoise sea; mats are sandbars with water lapping and foaming at their shores, the sea
//           rippling, glinting and throwing caustics on the sand beneath; rock formations, seagrass beds and fish
//           swimming under the surface (ShoalsLife).
// Every environment's floor is one fragment shader over the same uniforms (Stage.buildTable), worked out from the
// mats' world boxes, so it fits any seat arrangement. uMatLost[i] (0..1) is mat i's defeat: the meadow grows back
// over a lost clearing once vines have dragged the board under (vines.ts), the tide covers a lost sandbar (a stand-in),
// and the ritual mat collapses into magma instead.

export type EnvId = 'ritual' | 'meadow' | 'shoals' | 'orzhov';

export interface EnvInfo {
  id: EnvId;
  name: string;
  blurb: string;
  /** a picture for the chooser (client/public/env) */
  thumb: string;
  /** what's beyond the floor, and the fog it fades into */
  sky: string;
  /** the colour a lost player's cards dissolve in */
  fade: string;
}

export const ENVIRONMENTS: EnvInfo[] = [
  { id: 'ritual', name: 'Ritual Circle', blurb: 'Rune stone, lava and embers', thumb: '/env/ritual.jpg', sky: '#07060a', fade: '#ff7a2a' },
  { id: 'meadow', name: 'Meadow', blurb: 'Wind across a wildflower field', thumb: '/env/meadow.jpg', sky: '#5f6b3a', fade: '#b8e070' },
  { id: 'shoals', name: 'Shoals', blurb: 'Sandbars in a shallow sea', thumb: '/env/shoals.jpg', sky: '#0b3d63', fade: '#8fe6ff' },
  { id: 'orzhov', name: 'Orzhov Basilica', blurb: 'Marble, gold and stained glass', thumb: '/env/orzhov.jpg', sky: '#08070a', fade: '#ffd98a' },
];

/**
 * The basilica's floor texture (arenas/orzhov/render.py, rendered straight down): the world area it covers at the
 * table circle's usual radius (9), and where the medallion's centre (the table circle's) sits in it, up from its
 * bottom edge. The floor is scaled with the circle, as the ritual painting is.
 */
export const ORZHOV_FLOOR = { src: '/arena/orzhov/floor.webp', w: 116, h: 104, v: 0.5226, ringR: 9 };

export function envInfo(id: EnvId): EnvInfo {
  return ENVIRONMENTS.find((e) => e.id === id) ?? ENVIRONMENTS[0];
}

/** Hashes and value noise, shared by the floor shaders and the grass blades. */
export const NOISE_GLSL = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1,0)), u.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), u.x), u.y);
  }
`;

/** the wind's direction on the table (x, z), as WIND in WIND_GLSL */
export const WIND_DIR = { x: 0.9439, y: -0.3304 };

/**
 * The meadow's wind: one direction, and gusts (0..1) rolling across the field along it, broad bands with finer
 * flutter inside them. The floor's painted grass and the 3D blades both read it, so they move as one.
 */
export const WIND_GLSL = /* glsl */ `
  const vec2 WIND = vec2(0.9439, -0.3304);
  float gust(vec2 p, float t) {
    vec2 q = p * 0.05 - WIND * t * 0.32;
    float g = noise(q) * 0.62 + noise(q * 2.3 + vec2(5.2, 1.3) - WIND * t * 0.25) * 0.28 + noise(q * 5.1 + 9.0) * 0.1;
    return smoothstep(0.42, 0.78, g);
  }
`;

/**
 * Places an environment marks out on the open ground around the mats (uSpots: x, z, radius, kind), chosen where the
 * camera sees them (envLife.ts). Meadow: 0 = a wildflower patch, 1 = a lawn the goat has grazed short. Shoals: 0 = a
 * seagrass bed. spot() is how far a point is inside one of a kind (0..1, a ragged edge), gSpot which one.
 */
export const SPOT_GLSL = /* glsl */ `
  uniform vec4 uSpots[8];
  uniform int uSpotCount;
  int gSpot;
  float spot(vec2 p, float kind) {
    float c = 0.0;
    gSpot = 0;
    for (int i = 0; i < 8; i++) {
      if (i >= uSpotCount) break;
      vec4 s = uSpots[i];
      if (abs(s.w - kind) > 0.5) continue;
      vec2 q = p - s.xy;
      if (dot(q, q) > s.z * s.z * 1.8) continue;
      float d = length(q) / s.z + (noise(p * 0.6 + s.xy) - 0.5) * 0.45 + (noise(p * 2.1) - 0.5) * 0.12;
      float k = smoothstep(1.0, 0.65, d);
      if (k > c) { c = k; gSpot = i; }
    }
    return c;
  }
`;

/**
 * How long the meadow's grass grows (0 short..1 long): broad swathes of long grass and shorter sward, cropped short
 * on the goat's lawns. grassLen (GLSL) and grassLenAt (the blades' placement) share the swathes exactly.
 */
const GRASS_LEN_GLSL = /* glsl */ `
  float grassLen(vec2 p) {
    float v = sin(p.x * 0.11 + sin(p.y * 0.07) * 1.7) * 0.5 + sin(p.y * 0.13 + p.x * 0.05 + 1.3) * 0.35 + sin((p.x - p.y) * 0.21 + 2.0) * 0.15;
    return clamp(0.5 + 0.65 * v, 0.0, 1.0) * (1.0 - 0.85 * spot(p, 1.0));
  }
`;

export function grassLenAt(x: number, z: number, lawns: { x: number; z: number; r: number }[]): number {
  const v = Math.sin(x * 0.11 + Math.sin(z * 0.07) * 1.7) * 0.5 + Math.sin(z * 0.13 + x * 0.05 + 1.3) * 0.35 + Math.sin((x - z) * 0.21 + 2.0) * 0.15;
  let cut = 0;
  for (const l of lawns) {
    const d = Math.hypot(x - l.x, z - l.z) / l.r;
    const k = Math.min(1, Math.max(0, (1 - d) / 0.35));
    cut = Math.max(cut, k * k * (3 - 2 * k));
  }
  return Math.min(1, Math.max(0, 0.5 + 0.65 * v)) * (1 - 0.85 * cut);
}

/** The dominant colour of the meadow's i-th wildflower patch (linear RGB): lavender, poppy, buttercup, daisy, cornflower. */
export const PATCH_HUES: [number, number, number][] = [[0.45, 0.2, 0.75], [0.8, 0.08, 0.04], [0.9, 0.65, 0.03], [0.88, 0.88, 0.82], [0.15, 0.28, 0.9]];

/** Uniforms and helpers every floor shader starts with. */
const PRELUDE = /* glsl */ `
  uniform float uTime;
  uniform vec4 uMats[4];
  uniform int uMatCount;
  uniform vec3 uMatCols[20];
  uniform int uMatColN[4];
  uniform float uMatLost[4];
  uniform vec3 uCircle;
  uniform sampler2D uFloor;
  uniform vec4 uFloorRect;
  uniform float uHasFloor;
  uniform vec4 uHoles[4];
  uniform int uHoleCount;
  varying vec2 vUv; varying vec3 vWorld;
  ${NOISE_GLSL}
  ${SPOT_GLSL}
  // Low floor detail: fewer noise layers (the finest ones), no fine warp, no drifting crust
  #ifdef LOW_DETAIL
  #define FBM_OCTAVES 2
  #else
  #define FBM_OCTAVES 5
  #endif
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < FBM_OCTAVES; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
  float fbm3(vec2 p) { return noise(p) * 0.57 + noise(p * 2.03) * 0.29 + noise(p * 4.1) * 0.14; }
  float ring(float d, float r, float w) { return smoothstep(w, 0.0, abs(d - r)); }
  // how far round a box's edge (centre-relative q, half-size h) a point lies, 0..1, so colours share it evenly
  float perimeter(vec2 q, vec2 h) {
    float s;
    if (abs(q.x) / h.x >= abs(q.y) / h.y) s = q.x > 0.0 ? q.y + h.y : 2.0 * h.y + 2.0 * h.x + (h.y - q.y);
    else s = q.y > 0.0 ? 2.0 * h.y + (h.x - q.x) : 4.0 * h.y + 2.0 * h.x + (q.x + h.x);
    return s / (4.0 * (h.x + h.y));
  }
  float sdBox(vec2 p, vec4 b) { vec2 q = abs(p - (b.xy + b.zw) * 0.5) - (b.zw - b.xy) * 0.5; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
  // A mat's outline as an organic shape: its box with rounded corners (radius r), the edge wandering by up to
  // \`amp\` (wander: a 0..1 field), but only where no other mat is close, so the narrow gaps between mats stay open.
  float matShape(vec2 p, vec2 pw, int i, float r, float amp, float wander) {
    vec4 b = uMats[i];
    float d = sdBox(pw, vec4(b.xy + r, b.zw - r)) - r;
    float other = 1e3;
    for (int j = 0; j < 4; j++) {
      if (j >= uMatCount) break;
      if (j != i) other = min(other, sdBox(p, uMats[j]));
    }
    return d - (wander - 0.35) * amp * smoothstep(1.5, 7.0, other);
  }
  // a lost player's mat: the floor isn't drawn inside a collapsed (ritual) pit
  void holes(vec2 p) {
    #ifdef FLOOR_HOLES
    for (int i = 0; i < 4; i++) {
      if (i >= uHoleCount) break;
      if (p.x > uHoles[i].x && p.x < uHoles[i].z && p.y > uHoles[i].y && p.y < uHoles[i].w) discard;
    }
    #endif
  }
  // the i-th colour of a mat's commander identity (k wraps), or a fallback when it has none
  vec3 identity(int owner, float k, vec3 fallback) {
    int nc = uMatColN[owner];
    if (nc == 0) return fallback;
    return uMatCols[owner * 5 + int(mod(floor(k * float(nc)), float(nc)))];
  }
`;

/** The ritual arena: the floor painting with lava cracks bounding the mats (the original table). */
function ritualMain(ringV: string): string {
  return /* glsl */ `
  void main() {
    vec2 p = vWorld.xz;
    holes(p);

    // the painted arena floor over the procedural stone, its ring on the table's circle; the painting
    // fades into darker stone past its edges so the arena never ends in a hard line. Worked out first:
    // where it covers fully, the stone beneath can't be seen and isn't computed
    float inside = 0.0;
    vec3 floorCol = vec3(0.0);
    if (uHasFloor > 0.5) {
      vec2 fuv = vec2(0.5 + (p.x - uFloorRect.x) / uFloorRect.z, ${ringV} - (p.y - uFloorRect.y) / uFloorRect.w);
      floorCol = texture2D(uFloor, clamp(fuv, 0.0, 1.0)).rgb;
      inside = smoothstep(0.0, 0.06, fuv.x) * smoothstep(1.0, 0.94, fuv.x) * smoothstep(0.0, 0.08, fuv.y) * smoothstep(1.0, 0.92, fuv.y);
    }
    vec3 stone;
    if (inside > 0.999) {
      stone = floorCol * 0.92;
    } else {
      float n = fbm(p * 0.09) * 0.6 + fbm(p * 0.6) * 0.4;
      float vn = fbm(p * 0.21 + 3.1); float veins = smoothstep(0.012, 0.0, abs(vn - 0.5)) * 0.55;
      stone = mix(vec3(0.035, 0.035, 0.05), vec3(0.11, 0.1, 0.13), n);
      stone += veins * vec3(0.16, 0.12, 0.06);

      // ritual circle at the table's centre line, slowly breathing
      vec2 c = (p - uCircle.xy) * (9.0 / uCircle.z);
      float d = length(c);
      float pulse = 0.65 + 0.35 * sin(uTime * 0.6);
      float glyph = ring(d, 9.0, 0.06) + ring(d, 8.4, 0.03) + ring(d, 3.2, 0.04);
      float spokes = smoothstep(0.03, 0.0, abs(sin(atan(c.y, c.x) * 6.0 + uTime * 0.05))) * step(3.2, d) * step(d, 8.4);
      stone += (glyph + spokes * 0.35) * vec3(0.35, 0.24, 0.85) * 0.45 * pulse;
      if (uHasFloor > 0.5) stone = mix(stone * 0.35, floorCol * 0.92, inside);
    }

    // player mats: slightly darker inset, bounded by cracks in the stone with lava flowing beneath.
    // Distances are measured from a gently warped point so the edges meander organically. The warp moves
    // a point at most ~1.06 units and a box's distance changes no faster than the point moves, while
    // nothing about an edge (crack, scorch, offshoots, glow) shows more than ~2.5 units out: so farther
    // than 3.6 from every edge only the inset darkening applies, and the rest is skipped
    float near = 1e3, mat0 = 0.0;
    for (int i = 0; i < 4; i++) {
      if (i >= uMatCount) break;
      float s0 = sdBox(p, uMats[i]);
      near = min(near, abs(s0));
      if (s0 < 0.0) mat0 = 1.0;
    }
    if (near > 3.6) {
      stone = mix(stone, stone * 0.82, mat0 * 0.5);
    } else {
    vec2 pw = p + (vec2(fbm(p * 0.33 + 11.0), fbm(p * 0.33 + 27.0)) - 0.5) * 1.1
                + (vec2(noise(p * 1.7), noise(p * 1.7 + 5.0)) - 0.5) * 0.3
    #ifndef LOW_DETAIL
                + (vec2(noise(p * 4.3 + 2.0), noise(p * 4.3 + 8.0)) - 0.5) * 0.1
    #endif
                ;
    float mat = 0.0, e = 1e3;
    int owner = 0;
    for (int i = 0; i < 4; i++) {
      if (i >= uMatCount) break;
      float s = sdBox(pw, uMats[i]);
      mat = max(mat, smoothstep(0.1, -0.1, s));
      if (abs(s) < e) { e = abs(s); owner = i; }
    }
    // the nearest mat's colours: one alone, or several blending as they drift around its edge
    vec3 tint = vec3(1.0, 0.3, 0.04);
    int nc = uMatColN[owner];
    if (nc > 0) {
      vec4 b = uMats[owner];
      vec2 q = p - (b.xy + b.zw) * 0.5, h = (b.zw - b.xy) * 0.5;
      float x = fract(perimeter(q, h) + uTime * 0.012) * float(nc);
      int k = int(floor(x));
      tint = mix(uMatCols[owner * 5 + k], uMatCols[owner * 5 + (k + 1) % nc], smoothstep(0.15, 0.85, fract(x)));
    }
    stone = mix(stone, stone * 0.82, mat * 0.5);

    // the crack: width wanders and nearly pinches shut in places; hairline offshoots branch off it
    float w = 0.045 + 0.13 * smoothstep(0.25, 0.8, noise(p * 0.45 + 3.0));
    float crack = smoothstep(w, w * 0.3, e);
    float ridge = 1.0 - abs(noise(pw * 2.2 + vec2(4.0, 9.0)) * 2.0 - 1.0);
    float branch = smoothstep(0.965 + e * 0.02, 0.99, ridge) * smoothstep(1.3, 0.1, e) * step(0.35, noise(p * 0.8 + 17.0));

    // molten flow: slow drifting heat with faster ripples, hottest at the crack's centre
    float t = uTime;
    float heat = fbm(pw * 0.9 + vec2(t * 0.22, -t * 0.15)) * 1.1 + noise(pw * 3.1 - vec2(t * 0.5, t * 0.35)) * 0.35 - 0.2;
    heat = clamp(heat * (0.85 + 0.15 * sin(t * 0.9 + p.x * 0.15 + p.y * 0.1)), 0.0, 1.0);
    vec3 lava = mix(tint * 0.35, tint * 1.25, smoothstep(0.15, 0.6, heat));
    lava = mix(lava, mix(tint * 1.2, vec3(1.6, 1.5, 1.3), 0.45), smoothstep(0.65, 0.95, heat));
    lava *= 0.65 + 0.55 * smoothstep(w, 0.0, e);
    // cooled crust drifts over stretches of the flow, leaving it dim and dark
    #ifdef LOW_DETAIL
    float crust = 0.0;
    #else
    float crust = smoothstep(0.5, 0.7, fbm(pw * 0.6 + vec2(-t * 0.05, t * 0.04) + 40.0));
    #endif
    lava = mix(lava, tint * 0.12 + 0.02, crust * 0.8);

    // scorched lip, then heat glowing out across the stone
    stone *= 1.0 - smoothstep(w + 0.35, w, e) * (1.0 - crack) * 0.45;
    stone += tint * 0.55 * exp(-max(e - w, 0.0) * 3.0) * (0.25 + 0.75 * heat) * (1.0 - crust * 0.7) * 0.35;
    // offshoots: dark fissures with only a faint ember line deep inside
    stone = mix(stone, mix(vec3(0.02, 0.01, 0.01), lava * 0.45, smoothstep(0.985, 1.0, ridge)), branch * (1.0 - crack));
    stone = mix(stone, lava, crack);
    }

    if (uHasFloor < 0.5) {
      // light pool + vignette (wider for a multiplayer table)
      vec2 lp = p - (uMatCount > 2 ? vec2(0.0) : vec2(-3.0, 2.0));
      float pool = exp(-dot(lp, lp) * (uMatCount > 2 ? 0.0009 : 0.0022));
      stone *= 0.55 + 0.9 * pool;
      stone += vec3(0.05, 0.03, 0.01) * pool;
    }
    gl_FragColor = vec4(stone, 1.0);
    #include <colorspace_fragment>
  }`;
}

/**
 * The meadow. Colours are linear (the frame is tone-mapped at the end), so they sit darker here than they read.
 * Each mat is a clearing of packed earth, its ragged edge kept a little outside the mat box (the cards never sit
 * on its fringe), short grass creeping in at the margins; along the edge, clover and flowers in the mat's commander
 * colours. Around them, long grass painted in strokes laid along the wind, a gust passing over showing paler, and
 * wildflower patches here and there (cloud shadows are laid over it from above, clouds.ts).
 */
const MEADOW_MAIN = /* glsl */ `
  ${WIND_GLSL}
  ${GRASS_LEN_GLSL}
  vec3 earth(vec2 p) {
    // packed earth: warm browns in broad mottling, darker damp patches, a fine scuffed grain along the wind
    float n = fbm(p * 0.16);
    vec3 c = mix(vec3(0.13, 0.08, 0.04), vec3(0.24, 0.16, 0.085), n);
    c = mix(c, vec3(0.09, 0.058, 0.03), smoothstep(0.58, 0.75, fbm3(p * 0.09 + 13.0)) * 0.4);
    vec2 sp = vec2(dot(p, WIND), dot(p, vec2(-WIND.y, WIND.x)));
    c *= 0.88 + 0.16 * noise(vec2(sp.x * 0.9, sp.y * 4.0)) + 0.08 * noise(p * 6.0);
    // small stones, each with a lit top and a shadowed foot, rare
    vec2 cell = floor(p * 1.1), f = fract(p * 1.1) - 0.5;
    vec2 o = (vec2(hash(cell + 2.3), hash(cell + 8.1)) - 0.5) * 0.5;
    float has = step(hash(cell + 4.4), 0.03);
    float pr = length((f - o) * vec2(1.0, 1.3));
    float stone = has * smoothstep(0.12, 0.08, pr);
    c *= 1.0 - has * smoothstep(0.16, 0.1, length(f - o - vec2(0.03, -0.05))) * (1.0 - stone) * 0.4;
    c = mix(c, mix(vec3(0.12, 0.1, 0.08), vec3(0.22, 0.19, 0.15), smoothstep(0.08, -0.06, f.y - o.y)), stone);
    // the odd tuft of grass that survived the trampling
    float tuft = smoothstep(0.78, 0.86, noise(p * 0.7 + 60.0)) * smoothstep(0.35, 0.7, noise(vec2(sp.x * 2.5, sp.y * 9.0)));
    c = mix(c, vec3(0.07, 0.1, 0.025), tuft * 0.8);
    return c;
  }
  vec3 grass(vec2 p, float g, float t, float len) {
    // broad areas of lush, mid and straw-dry grass
    float patchA = fbm3(p * 0.035), patchB = fbm3(p * 0.11 + 7.0);
    vec3 c = mix(vec3(0.055, 0.085, 0.018), vec3(0.13, 0.15, 0.035), smoothstep(0.3, 0.72, patchA));
    c = mix(c, vec3(0.27, 0.22, 0.075), smoothstep(0.6, 0.82, patchB) * 0.75);
    float tall = smoothstep(0.15, 0.75, len);
    // long grass: blades in noise stretched along the wind, swaying where a gust is passing, deeper and darker
    vec2 d = WIND, nrm = vec2(-WIND.y, WIND.x);
    vec2 sp = vec2(dot(p, d), dot(p, nrm));
    sp.y += sin(t * 2.1 + sp.x * 0.6) * 0.05 * g;
    float s1 = noise(vec2(sp.x * 0.55, sp.y * 3.4));
    float s2 = noise(vec2(sp.x * 1.4, sp.y * 8.5) + 11.0);
    #ifdef LOW_DETAIL
    float strokes = s1;
    float grain = noise(p * 3.1);
    #else
    float strokes = s1 * 0.55 + s2 * 0.45;
    float grain = noise(p * 3.1) * 0.6 + noise(p * 7.3) * 0.4;
    #endif
    vec3 longC = c * (0.62 + 0.62 * strokes) * 0.9;
    // sunlit tips where strokes crest, and a gust lays it over to show its paler side
    longC = mix(longC, longC * 1.25 + vec3(0.045, 0.04, 0.008), smoothstep(0.68, 0.95, strokes) * 0.5);
    longC = mix(longC, longC * 1.3 + vec3(0.06, 0.06, 0.025), g * 0.55);
    // short sward: a brighter, even green with a fine grain, hardly stirred
    vec3 shortC = mix(c, vec3(0.1, 0.15, 0.035), 0.55) * (0.88 + 0.28 * grain);
    shortC = mix(shortC, shortC * 1.12 + vec3(0.02, 0.025, 0.008), g * 0.15);
    return mix(shortC, longC, tall);
  }
  void main() {
    vec2 p = vWorld.xz;
    holes(p);
    float t = uTime;

    // the clearing nearest this point: a warped box, a little larger than the mat; a lost mat is grown over
    // (at the mat's edge, as the ritual cracks are: in a duel the mats are only ~1.3 apart, and a strip of meadow
    // between them keeps them two clearings)
    // the clearing nearest this point. Out in the field, more than 4.5 from every mat box, the warped and wandering
    // outline can't come nearer than 2.4 (the warp moves a point at most 0.78, the wander pulls an edge out at most
    // 1.43), beyond the reach of anything drawn from it (bare earth, the fringe, the shade beside the long grass):
    // there it isn't worked out
    float s0 = 1e3;
    for (int i = 0; i < 4; i++) {
      if (i >= uMatCount) break;
      s0 = min(s0, sdBox(p, uMats[i]));
    }
    float s = s0;
    int owner = 0;
    float bare = 0.0;
    if (s0 < 4.5) {
      vec2 pw = p + (vec2(fbm3(p * 0.19 + 11.0), fbm3(p * 0.19 + 27.0)) - 0.5) * 1.1;
      s = 1e3;
      // (the edge's wander is the same field for every mat: worked out once; the regrowth pattern only once a mat
      // has been lost)
      float wander = fbm3(p * 0.09 + 3.0);
      float lostAny = 0.0;
      for (int i = 0; i < 4; i++) lostAny = max(lostAny, uMatLost[i]);
      float regrow = lostAny > 0.0 ? noise(p * 0.45 + 30.0) * 0.8 + noise(p * 1.7) * 0.2 : 0.0;
      for (int i = 0; i < 4; i++) {
        if (i >= uMatCount) break;
        float d = matShape(p, pw, i, 1.6, 2.2, wander) + 0.15;
        // grass returning across a lost clearing, patch by patch
        if (lostAny > 0.0) d = mix(d, 6.0, smoothstep(regrow - 0.08, regrow + 0.08, uMatLost[i] * 1.2 - 0.1));
        if (d < s) { s = d; owner = i; }
      }
      // the clearing: a ragged edge, worn short grass creeping in near it. Worked out first: deep in a clearing
      // the earth covers the grass entirely, and the grass isn't computed there
      float rag = (noise(p * 0.8) - 0.5) * 0.7 + (noise(p * 2.9) - 0.5) * 0.35;
      bare = smoothstep(0.3, -0.3, s + rag);
    }
    vec3 col = vec3(0.0);
    if (bare < 1.0) {
      float g = gust(p, t);
      float len = grassLen(p);
      col = grass(p, g, t, len);
      // long grass shades the shorter beside it (the sun is up and to the left, behind the far side)
      col *= 1.0 - clamp(grassLen(p + vec2(-0.7, 0.5)) - len, 0.0, 1.0) * 0.5;
    }
    if (bare > 0.0) {
      vec3 dirt = earth(p);
      float creep = smoothstep(0.7, 0.85, fbm3(p * 0.3 + 40.0) * 0.8 + smoothstep(-2.5, 0.0, s) * 0.35);
      vec3 shortGrass = mix(vec3(0.05, 0.075, 0.018), vec3(0.11, 0.13, 0.035), noise(p * 3.0)) * (0.8 + 0.4 * noise(p * 9.0));
      dirt = mix(dirt, shortGrass, creep * 0.75);
      col = mix(col, dirt, bare);
    }

    // the fringe: clover leaves and flowers along the clearing's edge (just outside it, reaching a little in)
    float band = smoothstep(2.2, 0.3, s) * smoothstep(-1.0, -0.05, s);
    if (band > 0.0) {
      float clover = smoothstep(0.52, 0.7, noise(p * 1.8 + 3.0) * 0.7 + noise(p * 6.0) * 0.3) * band;
      col = mix(col, vec3(0.05, 0.14, 0.03) * (0.75 + 0.6 * noise(p * 8.0)), clover * 0.85);
    }
    // tall grass shades the earth beside it
    col *= 1.0 - smoothstep(1.4, 0.0, abs(s - 0.5)) * 0.22 * (1.0 - bare * 0.4);

    // the wildflower patches: lusher ground, crowded with one flower above all (PATCH_HUES)
    float fp = bare < 1.0 ? spot(p, 0.0) * (1.0 - bare) : 0.0;
    int fpi = gSpot;
    float hue = mod(float(fpi), 5.0);
    vec3 patchCol = hue < 0.5 ? vec3(0.45, 0.2, 0.75) : hue < 1.5 ? vec3(0.8, 0.08, 0.04) : hue < 2.5 ? vec3(0.9, 0.65, 0.03) : hue < 3.5 ? vec3(0.88, 0.88, 0.82) : vec3(0.15, 0.28, 0.9);
    col = mix(col, col * 1.08 + vec3(0.0, 0.02, 0.0), fp * 0.5);
    // flowers: a bloom in some cells of a fine grid, dense on the fringe and in wildflower patches, sparse elsewhere
    float wild = max(smoothstep(0.64, 0.8, fbm3(p * 0.065 + 20.0)), fp);
    vec2 cell = floor(p * 2.3), f = fract(p * 2.3) - 0.5;
    float h = hash(cell);
    vec2 o = (vec2(hash(cell + 7.1), hash(cell + 3.3)) - 0.5) * 0.55;
    float r = length(f - o);
    float density = band * 0.2 + wild * 0.4 + fp * 0.3 + 0.006;
    float bloom = smoothstep(0.17, 0.1, r) * step(h, density) * (1.0 - bare * 0.85);
    float k = hash(cell + 13.0);
    // wild colours: purple, yellow, white, blue, red; on the fringe, the commander's colours
    vec3 wildCol = k < 0.3 ? vec3(0.45, 0.16, 0.6) : k < 0.55 ? vec3(0.85, 0.62, 0.05) : k < 0.75 ? vec3(0.85, 0.85, 0.8) : k < 0.92 ? vec3(0.18, 0.3, 0.85) : vec3(0.75, 0.1, 0.06);
    vec3 fringeCol = k < 0.45 ? vec3(0.85, 0.85, 0.8) : k < 0.7 ? vec3(0.85, 0.62, 0.05) : identity(owner, k * 3.0, wildCol) * 0.85;
    vec3 fc = band > 0.3 ? fringeCol : fp > 0.3 && k < 0.72 ? patchCol * (0.85 + 0.3 * hash(cell + 21.0)) : wildCol;
    col = mix(col, fc * (0.75 + 0.35 * smoothstep(0.17, 0.0, r)), bloom);
    col = mix(col, vec3(0.9, 0.7, 0.15), smoothstep(0.05, 0.02, r) * bloom * 0.8);
    // dandelion clocks, rare white puffs out in the long grass
    vec2 c2 = floor(p * 0.9), f2 = fract(p * 0.9) - 0.5;
    float puff = step(hash(c2 + 31.0), 0.012) * smoothstep(0.16, 0.08, length(f2 - (vec2(hash(c2 + 1.7), hash(c2 + 9.2)) - 0.5) * 0.5)) * (1.0 - bare) * (1.0 - band);
    col = mix(col, vec3(0.8, 0.82, 0.78), puff * 0.85);

    // (cloud shadows drift over it all from above: Clouds)
    // a warm sunlit middle, the far field hazier
    col *= 0.88 + 0.22 * exp(-dot(p * vec2(0.02, 0.03), p * vec2(0.02, 0.03)));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

/**
 * The shoals. Each mat is a sandbar (a warped box, larger than the mat, so its shore stays clear of the cards); the
 * sea deepens away from them from pale turquoise to blue, with reef and weed on the darker floor. Its surface is a
 * few wave trains whose slopes light it (sun glints, which bloom) and bend the view of the floor, with caustics
 * playing over the sand beneath. At every shore the water laps up and back, wetting the sand and leaving foam, with
 * a second line of foam drifting out. A lost sandbar sinks under the tide.
 */
const SHOALS_MAIN = /* glsl */ `
  // rock formations standing out of the water (x, z, waterline radius; ShoalsLife's meshes), and the fish
  // swimming beneath it (x, z, heading, length; a negative length is a ray)
  uniform vec4 uRocks[12];
  uniform int uRockCount;
  uniform vec4 uFish[16];
  uniform int uFishCount;
  // a fish seen from above (its own frame: nose at +x 0.5, tail at -0.5), its tail beating with phase ph
  float fishSil(vec2 l, float ph) {
    float back = 0.5 - l.x;
    l.y += sin(ph - l.x * 6.0) * 0.07 * back * back;
    float body = smoothstep(1.0, 0.75, length(vec2((l.x - 0.08) / 0.42, l.y / 0.12)));
    float tx = (-0.26 - l.x) / 0.24;
    float tail = smoothstep(-0.05, 0.1, tx) * smoothstep(1.0, 0.85, tx) * smoothstep(0.02, 0.0, abs(l.y) - (0.025 + tx * 0.15));
    tail *= 1.0 - smoothstep(0.55, 0.8, tx) * smoothstep(0.03, 0.0, abs(l.y) - (tx - 0.55) * 0.35);
    float fins = smoothstep(1.0, 0.6, length(vec2((l.x - 0.12) / 0.09, (abs(l.y) - 0.13) / 0.05)));
    return max(max(body, tail), fins);
  }
  // a ray: a broad diamond whose wingtips rise and fall, a long thin tail behind
  float raySil(vec2 l, float t) {
    float span = 0.5 * (0.82 + 0.18 * sin(t * 1.7));
    float edge = abs(l.y) / span + (l.x > 0.0 ? l.x / 0.3 : -l.x / 0.24) + (abs(l.y) / span) * (l.x > 0.0 ? 0.0 : 0.3) * sin(t * 1.7 + abs(l.y) * 4.0);
    float body = smoothstep(1.0, 0.85, edge + 0.12 * pow(abs(l.y) / span, 2.0));
    float tail = smoothstep(0.012, 0.004, abs(l.y + sin(t * 1.2 + l.x * 5.0) * 0.02 * (-l.x))) * step(l.x, -0.15) * step(-0.95, l.x);
    return max(body, tail);
  }
  vec3 sand(vec2 p) {
    float n = fbm3(p * 0.18);
    vec3 c = mix(vec3(0.42, 0.32, 0.18), vec3(0.56, 0.44, 0.26), n);
    // ripple marks left by the tide
    vec2 q = p + (vec2(noise(p * 0.25), noise(p * 0.25 + 4.0)) - 0.5) * 4.0;
    c *= 0.93 + 0.07 * sin(dot(q, vec2(0.38, 0.92)) * 3.4 + noise(p * 0.7) * 3.0);
    c *= 0.9 + 0.14 * noise(p * 7.0);
    // shells and pebbles, few and small
    vec2 cell = floor(p * 1.3), f = fract(p * 1.3) - 0.5;
    vec2 o = (vec2(hash(cell + 2.3), hash(cell + 8.1)) - 0.5) * 0.5;
    float shell = step(hash(cell + 5.5), 0.05) * smoothstep(0.1, 0.06, length(f - o));
    vec3 sc = hash(cell + 9.9) < 0.5 ? vec3(0.62, 0.42, 0.36) : vec3(0.7, 0.66, 0.6);
    return mix(c, sc, shell * 0.8);
  }
  float caustic(vec2 p, float t) {
    // light focused by the moving surface: bright ridges where two drifting noise fields cross, a net of
    // threads that crawls over the floor (a second, finer net on high detail)
    float a = noise(p + vec2(t * 0.42, t * 0.31));
    float b = noise(p * 1.27 - vec2(t * 0.36, -t * 0.22) + 5.3);
    float c = pow(1.0 - abs(a - b), 14.0);
    #ifndef LOW_DETAIL
    float a2 = noise(p * 2.1 + vec2(-t * 0.5, t * 0.4) + 9.1);
    float b2 = noise(p * 2.6 + vec2(t * 0.45, t * 0.33) + 2.7);
    c = c * 0.75 + pow(1.0 - abs(a2 - b2), 16.0) * 0.45;
    #endif
    return c;
  }
  void main() {
    vec2 p = vWorld.xz;
    holes(p);
    float t = uTime;

    // the nearest sandbar's shore (negative on the sand); a lost one sinks
    // (the shore runs along the mat's edge, its wander kept small enough that a channel of water always parts
    // two mats, which in a duel lie only ~1.3 apart)
    vec2 pw = p + (vec2(fbm3(p * 0.11 + 11.0), fbm3(p * 0.11 + 27.0)) - 0.5) * 1.3 + (vec2(noise(p * 0.55), noise(p * 0.55 + 5.0)) - 0.5) * 0.35;
    float s = 1e3;
    int owner = 0;
    float wander = fbm3(p * 0.07 + 3.0);     // the same field for every mat: once
    for (int i = 0; i < 4; i++) {
      if (i >= uMatCount) break;
      float d = matShape(p, pw, i, 2.6, 4.5, wander) + 0.25 + uMatLost[i] * 7.0;
      if (d < s) { s = d; owner = i; }
    }
    // the rocks' waterlines: ragged close to, plain circles farther off (where only the shelving depth reads them)
    float rockD = 1e3;
    for (int i = 0; i < 12; i++) {
      if (i >= uRockCount) break;
      vec4 r = uRocks[i];
      float d0 = length(p - r.xy) - r.z;
      if (d0 < 4.0) d0 -= r.z * (noise(p * 1.3 + r.xy) - 0.5) * 0.3 * smoothstep(4.0, 2.5, d0);
      rockD = min(rockD, d0);
    }
    // little sand islets out in the open water, kept well away from the mats (and from the rocks): within 4.5 of a
    // sandbar they can never be nearer than it, and aren't worked out
    if (s > 4.5) {
      float islet = (0.8 - fbm3(p * 0.045 + 50.0)) * 60.0;
      s = min(s, max(max(islet, 9.0 - s), 6.0 - rockD));
    }

    // the waterline: water lapping up the sand and back (> 0: under water). The sea is worked out only where it
    // shows, the beach only where the sand does
    float lap = 0.3 + 0.38 * sin(t * 0.55 + noise(p * 0.12) * 6.28);
    float wl = s + lap;
    float depth = min(clamp(s / 13.0, 0.0, 1.0), max(rockD, 0.0) / 9.0 + 0.05);

    vec3 water = vec3(0.0);
    if (wl > -0.06) {
      // the surface: wave trains whose slopes light it and bend the floor seen through it
      vec2 grad = vec2(0.0);
      vec2 d1 = vec2(0.8, 0.6), d2 = vec2(-0.45, 0.89), d3 = vec2(0.97, -0.24);
      grad += d1 * cos(dot(p, d1) * 0.9 + t * 1.1) * 0.9 * 0.08;
      grad += d2 * cos(dot(p, d2) * 1.6 - t * 1.4) * 1.6 * 0.035;
      grad += d3 * cos(dot(p, d3) * 2.9 + t * 1.9) * 2.9 * 0.012;
      #ifndef LOW_DETAIL
      float e = 0.15;
      float n0 = noise(p * 1.3 + vec2(t * 0.35, -t * 0.22));
      grad += vec2(noise(p * 1.3 + vec2(t * 0.35 + e * 1.3, -t * 0.22)) - n0, noise(p * 1.3 + vec2(t * 0.35, -t * 0.22 + e * 1.3)) - n0) / e * 0.06;
      #endif
      vec3 nrm = normalize(vec3(-grad.x, 1.0, -grad.y));

      // the floor shelves up around a rock to a rubbly shallow skirt
      vec2 bp = p + grad * 1.4 * (0.2 + depth);
      // the floor below: sand shelving down to darker ground, reefs and weed in the middle depths
      // (in the deepest water the bed shows through at a few percent: its detail, a fraction of a shade there, gives
      // way to the sand's plain colour)
      float detail = smoothstep(0.92, 0.8, depth);
      vec3 bed = vec3(0.49, 0.38, 0.22);
      if (detail > 0.0) bed = mix(bed, sand(bp), detail);
      bed *= mix(1.0, 0.5, smoothstep(0.0, 0.5, depth));
      float reef = detail > 0.0 ? smoothstep(0.6, 0.72, fbm3(bp * 0.16 + 70.0)) * smoothstep(0.15, 0.4, depth) * detail : 0.0;
      if (reef > 0.0) {
        vec3 reefCol = identity(owner, noise(bp * 0.35 + 60.0), mix(vec3(0.35, 0.12, 0.4), vec3(0.08, 0.3, 0.26), noise(bp * 0.8)));
        bed = mix(bed, reefCol * (0.4 + 0.5 * noise(bp * 3.0)), reef * 0.85);
      }
      float weedBand = smoothstep(0.12, 0.25, depth) * smoothstep(0.55, 0.35, depth);
      if (weedBand > 0.0) {
        float weed = smoothstep(0.66, 0.72, noise(bp * 0.5 + 90.0)) * weedBand * (0.6 + 0.4 * noise(bp * 4.0 + vec2(sin(t * 0.8), 0.0)));
        bed = mix(bed, vec3(0.03, 0.12, 0.05), weed * 0.45);
      }
      // boulders and rubble tumbled about the rocks' feet
      if (rockD < 3.4) {
        float rubble = smoothstep(2.6, 0.2, rockD + (noise(bp * 1.6) - 0.5) * 1.4);
        bed = mix(bed, mix(vec3(0.07, 0.07, 0.06), vec3(0.2, 0.18, 0.14), noise(bp * 3.3)) * (0.6 + 0.4 * noise(bp * 9.0)), rubble * 0.8);
      }
      // seagrass beds: long ribbons streaming in the current, swaying
      float sg = spot(bp, 0.0) * smoothstep(0.02, 0.1, depth);
      float lush = 0.0;
      vec3 sgCol = vec3(0.0);
      if (sg > 0.0) {
        // the current's direction wanders a little across the bed, the grass grows in clumps
        vec2 cur = normalize(vec2(0.81, 0.59) + (vec2(noise(bp * 0.15), noise(bp * 0.15 + 7.0)) - 0.5) * 0.9);
        vec2 sq = vec2(dot(bp, cur), dot(bp, vec2(-cur.y, cur.x)));
        sq.y += sin(t * 1.1 + sq.x * 0.7 + noise(bp * 0.3) * 4.0) * 0.12;
        float ribbons = noise(vec2(sq.x * 1.1, sq.y * 5.0)) * 0.55 + noise(vec2(sq.x * 2.3, sq.y * 11.0) + 3.0) * 0.45;
        ribbons *= 0.7 + 0.45 * smoothstep(0.25, 0.7, noise(bp * 0.9 + 40.0));
        lush = smoothstep(0.24, 0.52, ribbons) * sg;
        sgCol = mix(vec3(0.02, 0.06, 0.015), vec3(0.11, 0.22, 0.04), smoothstep(0.4, 0.85, ribbons));
        bed = mix(bed, sgCol, lush * 0.92);
      }

      // the water over it: clear and pale in the shallows, blue as it deepens
      vec3 shallow = vec3(0.015, 0.3, 0.3), mid = vec3(0.004, 0.13, 0.25), deep = vec3(0.002, 0.04, 0.14);
      vec3 wcol = mix(shallow, mid, smoothstep(0.0, 0.45, depth));
      wcol = mix(wcol, deep, smoothstep(0.45, 1.0, depth));
      float clarity = exp(-depth * 3.0);
      // seen through clear shallow water the sand turns turquoise: red is the first light the water takes
      water = mix(wcol, bed * vec3(0.1, 0.62, 0.6), clarity * 0.8);
      // a seagrass bed shows from above as a dark meadow under the water, its ribbons catching the light
      water = mix(water, water * 0.3 + sgCol * 0.45, lush * 0.7);
      if (depth < 0.8) water += caustic(bp * 0.9, t) * (0.08 + clarity) * vec3(0.11, 0.25, 0.21) * smoothstep(0.8, 0.15, depth) * (1.0 - lush * 0.5);
      // fish: dark shapes gliding through the water (seen through its bent surface), their shadows on the bed
      // beneath, set off away from the sun; none over the sand
      float swim = smoothstep(0.03, 0.12, depth);
      if (swim > 0.0) {
        float fish = 0.0, fishShadow = 0.0;
        vec2 shadowOff = vec2(0.42, -0.48) * (0.6 + depth * 3.0);
        for (int i = 0; i < 16; i++) {
          if (i >= uFishCount) break;
          vec4 f = uFish[i];
          float L = abs(f.w);
          vec2 q = bp - f.xy, qs = q - shadowOff;
          float reach = L * L * (f.w < 0.0 ? 1.2 : 0.4);
          bool nearF = dot(q, q) < reach, nearS = dot(qs, qs) < reach;
          if (!nearF && !nearS) continue;
          vec2 dir = vec2(cos(f.z), sin(f.z)), side = vec2(-dir.y, dir.x);
          float ph = t * (f.w < 0.0 ? 1.0 : 9.0) + float(i) * 1.7;
          if (nearF) {
            vec2 l = vec2(dot(q, dir), dot(q, side)) / L;
            fish = max(fish, f.w < 0.0 ? raySil(l, ph) : fishSil(l, ph));
          }
          if (nearS) {
            vec2 l = vec2(dot(qs, dir), dot(qs, side)) / L;
            fishShadow = max(fishShadow, f.w < 0.0 ? raySil(l, ph) : fishSil(l, ph));
          }
        }
        water *= 1.0 - fishShadow * swim * clarity * 0.35;
        water = mix(water, water * 0.22 + vec3(0.0, 0.01, 0.025), fish * swim * (0.88 - depth * 0.3));
      }
      // sun glints off the wave slopes, and a little sky at the grazing angles
      vec3 view = normalize(cameraPosition - vWorld);
      vec3 sun = normalize(vec3(-0.35, 0.85, 0.4));
      float spec = pow(max(dot(nrm, normalize(sun + view)), 0.0), 900.0);
      water += vec3(1.0, 0.97, 0.9) * spec * 2.5;
      water += vec3(0.05, 0.12, 0.16) * pow(1.0 - max(dot(nrm, view), 0.0), 3.0);
    }

    // the shore: wet sand behind the water's edge, foam at it and drifting out
    vec3 beach = vec3(0.0);
    if (wl < 0.06) {
      beach = sand(p);
      // washed up along the shore: weed in dark green tangles, a bleached stick of driftwood now and then
      float shore = smoothstep(-3.0, -0.8, s) * smoothstep(0.2, -0.6, s);
      if (shore > 0.0) {
        vec2 wc = floor(p * 0.7), wf = fract(p * 0.7) - 0.5;
        vec2 wo = (vec2(hash(wc + 4.0), hash(wc + 6.0)) - 0.5) * 0.5;
        float wrack = step(hash(wc + 12.0), 0.22) * smoothstep(0.22, 0.1, length((wf - wo) * vec2(1.0, 2.2))) * (0.6 + 0.4 * noise(p * 9.0)) * shore;
        beach = mix(beach, vec3(0.05, 0.1, 0.035), wrack * 0.75);
      }
      vec2 dc = floor(p * 0.25), df = fract(p * 0.25) - 0.5;
      float ang = hash(dc + 1.0) * 3.14;
      vec2 dl = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * (df - (vec2(hash(dc + 2.0), hash(dc + 3.0)) - 0.5) * 0.4);
      float drift = step(hash(dc + 7.0), 0.18) * smoothstep(0.05, 0.02, abs(dl.y)) * smoothstep(0.32, 0.26, abs(dl.x)) * smoothstep(-3.5, -1.0, s) * step(s, -0.4);
      beach = mix(beach, mix(vec3(0.36, 0.3, 0.22), vec3(0.2, 0.15, 0.1), smoothstep(-0.02, 0.04, dl.y)), drift);
      beach *= 1.0 - smoothstep(-1.8, 0.0, s + lap * 0.5) * 0.32;     // wet sand near the water
    }
    vec3 col = mix(beach, water, smoothstep(-0.06, 0.06, wl));
    // a thin sheet of water running up over the sand shows lighter
    col = mix(col, beach * vec3(0.75, 0.9, 0.9), smoothstep(-0.5, 0.0, wl) * smoothstep(0.06, -0.06, wl) * 0.5);
    // foam, each layer worked out only in the band where it can show
    float foam = 0.0;
    float edge = smoothstep(0.22, 0.0, abs(wl - 0.06));
    if (edge > 0.0) {
      float lace = smoothstep(0.32, 0.62, noise(p * 2.4 - vec2(t * 0.15, 0.0)) * 0.7 + noise(p * 6.5 + t * 0.2) * 0.3);
      foam = edge * (0.55 + 0.45 * lace);
    }
    bool outBand = s > 0.2 && s < 3.1;
    float lace2 = outBand || rockD < 2.2 ? smoothstep(0.5, 0.75, noise(p * 1.7 + vec2(0.0, t * 0.1))) : 0.0;
    if (outBand) {
      float out1 = fract(t * 0.07 + noise(p * 0.2) * 0.25);
      foam += smoothstep(0.14, 0.0, abs(s - 0.35 - out1 * 2.6)) * (1.0 - out1) * lace2 * 0.45;
    }
    foam *= smoothstep(9.0, 2.0, s);
    // the swell breaking white about the rocks, and a ring of it spreading off them
    if (rockD < 0.9) {
      float surge = 0.12 + 0.12 * sin(t * 1.3 + noise(p * 0.5) * 6.28);
      float rockLace = smoothstep(0.3, 0.7, noise(p * 3.1 + vec2(t * 0.3, -t * 0.2)) * 0.6 + noise(p * 0.9 - t * 0.1) * 0.4);
      foam += smoothstep(0.3, 0.0, abs(rockD - surge + (noise(p * 1.7) - 0.5) * 0.5)) * rockLace;
    }
    if (rockD < 2.2) {
      float out2 = fract(t * 0.12 + noise(p * 0.3) * 0.3);
      foam += smoothstep(0.12, 0.0, abs(rockD - 0.2 - out2 * 1.8)) * (1.0 - out2) * lace2 * 0.4;
    }
    col = mix(col, vec3(0.86, 0.9, 0.9), clamp(foam, 0.0, 1.0) * 0.9);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

/**
 * The basilica: the Blender floor (marble, the gilded medallion, the stained glass light on it) under the mats.
 * Each mat is inlaid in the floor: a gold line at its edge and another inside it, between them a band of black
 * marble with runes glowing in the player's colours (pale silver-blue without a commander), a shimmer running round
 * them; inside, the floor a little darker so the cards read. A lost player's runes go out and their mat dims under
 * ash. Braziers (uSpots, kind 2) and candelabra (kind 3) throw warm, flickering pools round where they stand.
 */
const ORZHOV_MAIN = /* glsl */ `
  // one made-up rune in a cell (u along the band, v across it, both -0.5..0.5): a stave and a branch or two
  float segDist(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
  float rune(vec2 q, float seed) {
    float d = segDist(q, vec2(0.0, -0.36), vec2(0.0, 0.36));
    float h1 = hash(vec2(seed, 1.7)), h2 = hash(vec2(seed, 4.3)), h3 = hash(vec2(seed, 8.1));
    float y1 = h1 < 0.5 ? 0.36 : 0.06;
    d = min(d, segDist(q, vec2(0.0, y1), vec2(h2 < 0.5 ? -0.26 : 0.26, y1 - 0.24)));
    if (h3 > 0.35) d = min(d, segDist(q, vec2(0.0, -0.1), vec2(h3 > 0.68 ? -0.26 : 0.26, h1 < 0.5 ? -0.34 : 0.14)));
    if (h2 > 0.7) d = min(d, segDist(q, vec2(-0.2, 0.2), vec2(0.2, -0.05)));
    return d;
  }
  void main() {
    vec2 p = vWorld.xz;
    holes(p);
    vec3 col = vec3(0.05, 0.045, 0.055) * (0.75 + 0.5 * fbm(p * 0.07));
    if (uHasFloor > 0.5) {
      vec2 fuv = vec2(0.5 + (p.x - uFloorRect.x) / uFloorRect.z, ORZ_V - (p.y - uFloorRect.y) / uFloorRect.w);
      vec3 f = texture2D(uFloor, clamp(fuv, 0.0, 1.0)).rgb;
      float inside = smoothstep(0.0, 0.025, fuv.x) * smoothstep(1.0, 0.975, fuv.x) * smoothstep(0.0, 0.025, fuv.y) * smoothstep(1.0, 0.975, fuv.y);
      // darker than rendered, and the brightest light (the window pools) compressed, so the cards stay the brightest thing
      f = f * 0.66 / (1.0 + dot(f, vec3(0.3, 0.5, 0.2)) * 0.45);
      col = mix(col, f, inside);
    }
    // lit from the middle: the nave falls into shadow away from the table
    col *= mix(1.0, 0.42, smoothstep(26.0, 62.0, length(p - uCircle.xy)));
    // warm pools round the braziers and candelabra, flickering
    for (int i = 0; i < 8; i++) {
      if (i >= uSpotCount) break;
      vec4 s = uSpots[i];
      if (s.w < 1.5) continue;
      float d = length(p - s.xy) / s.z;
      float flick = 0.82 + 0.1 * sin(uTime * 7.3 + s.x) + 0.08 * sin(uTime * 13.1 + s.y * 1.7);
      float pool = exp(-d * d * 2.6) * flick;
      col += col * vec3(1.0, 0.55, 0.22) * pool * (s.w > 2.5 ? 0.7 : 1.4) + vec3(0.16, 0.06, 0.015) * pool;
    }
    // the mats, inlaid
    for (int i = 0; i < 4; i++) {
      if (i >= uMatCount) break;
      vec4 b = uMats[i];
      float sd = sdBox(p, b);
      if (sd > 0.35) continue;
      float lost = uMatLost[i];
      if (sd < -1.15) {
        // inside: darker so the cards read, and under ash once the player has lost
        col *= 0.74;
        col = mix(col, vec3(dot(col, vec3(0.3, 0.5, 0.2))) * 0.45, lost * 0.85);
        continue;
      }
      vec3 gold = vec3(0.95, 0.68, 0.28) * (0.7 + 0.45 * noise(p * 1.7 + float(i) * 7.0));
      // the band between the lines: black marble with runes
      float band = smoothstep(-0.12, -0.18, sd) * smoothstep(-1.08, -1.02, sd);
      vec2 c = (b.xy + b.zw) * 0.5, h = (b.zw - b.xy) * 0.5;
      float along = perimeter(p - c, h) * 4.0 * (h.x + h.y);
      float cell = floor(along / 0.82);
      vec2 q = vec2(fract(along / 0.82) - 0.5, (sd + 0.6) / 0.82);
      float glyph = smoothstep(0.075, 0.03, rune(q, cell + float(i) * 31.0));
      vec3 glowCol = identity(i, hash(vec2(cell, float(i))), vec3(0.72, 0.84, 1.0));
      float shimmer = 0.65 + 0.35 * sin(uTime * 1.4 - along * 0.35);
      vec3 bandCol = mix(col * 0.25, vec3(0.02, 0.018, 0.024), 0.7);
      bandCol += glowCol * glyph * shimmer * 0.85 * (1.0 - lost);
      // a soft glow spilling onto the stone either side of the band
      col += glowCol * 0.025 * shimmer * (1.0 - lost) * smoothstep(0.35, -0.6, sd) * smoothstep(-1.15, -0.6, sd);
      col = mix(col, bandCol, band);
      // the gold lines: at the edge and inside it
      float line = smoothstep(0.09, 0.03, abs(sd + 0.08)) + smoothstep(0.08, 0.025, abs(sd + 1.1));
      col = mix(col, gold * mix(1.0, 0.45, lost), clamp(line, 0.0, 1.0));
      if (sd < 0.0) col = mix(col, col * 0.82, smoothstep(-0.95, -1.15, sd));
    }
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

/** The full fragment shader for an environment's floor. ringV: where the ritual painting's ring sits (Stage). */
export function floorFragment(id: EnvId, ringV: number): string {
  if (id === 'orzhov') return PRELUDE + ORZHOV_MAIN.replace('ORZ_V', ORZHOV_FLOOR.v.toFixed(4));
  const main = id === 'meadow' ? MEADOW_MAIN : id === 'shoals' ? SHOALS_MAIN : ritualMain(ringV.toFixed(3));
  return PRELUDE + main;
}
