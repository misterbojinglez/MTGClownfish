// The battlefield's environments: what the table floor is, how the players' mats (their card zones) are set apart
// on it, and what moves on it while nothing else does.
//   ritual: the ritual circle, built and lit in Blender (arenas/ritual): a night clearing of dark swept earth, a carved medallion
//           of silver and violet glass at its heart, its seal alight; play areas are marked out by votive candles;
//           great candles under glass, gnarled trees, stumps and violet wisps round them (arenaSet.ts); gold sparks
//           rising (Stage).
//   selesnya: the Selesnya enclave, built and lit in Blender (arenas/selesnya): a flagstone plaza in a mossy forest
//           clearing, a tree of life inlaid in gold at its heart; low golden sunlight slanting in between the trunks,
//           with motes in it, and leaves falling; mats are drawn round by living vines; ancient trees, dryads'
//           statues, stone lanterns, ferns and benches round the mats (arenaSet.ts).
//   orzhov: the Orzhov basilica, built and lit in Blender (arenas/orzhov): black and white marble with a great gilded
//           medallion under the table, coloured light from the stained glass lying across it, beams of it in the air
//           with dust drifting in them; mats are crimson carpet runners; pillars, statues, braziers and pews round the
//           mats (arenaSet.ts).
//   boros: the Boros Legion's training fortress, built and lit in Blender (arenas/boros): a courtyard of sandstone
//           flagstones round a raised dais (a red band with gold shields, a gilded compass star, the Legion's sunburst and
//           fist), sandy drill yards in the corners, the low afternoon sun over the right-hand wall (its crenellated shadow across that side) and a few clouds' shadows drifting over the
//           field; mats are sparring rings inlaid in gold with a chalk line inside; winged knights,
//           braziers, banners, weapon racks, dummies and targets round the mats (arenaSet.ts).
//   dimir: a Dimir hideout, built and lit in Blender (arenas/dimir): a drowned stone passage under dead trees, its flags
//           half under black water (raised by the floor's height map, mirroring the branches, the mist and the glowing
//           arches: mirror.ts), an arch's stones laid in a ring round a well with the house's eye in its bed, blue
//           lightning alive in the cracks; cold shafts of light in a ray-marched mist (mist.ts); mats are
//           masonry platforms standing out of the water (platforms.ts); arches, trees, slabs and glowing shards round them (arenaSet.ts).
//   shoals: shallow turquoise sea; mats are sandbars with water lapping and foaming at their shores, the sea
//           rippling, glinting and throwing caustics on the sand beneath; rock formations, seagrass beds and fish
//           swimming under the surface (ShoalsLife).
// Every environment's floor is one fragment shader over the same uniforms (Stage.buildTable), worked out from the
// mats' world boxes, so it fits any seat arrangement. uMatLost[i] (0..1) is mat i's defeat: the enclave's
// vine wilts once the brambles have dragged the board under (vines.ts), the basilica's carpet burns away, the tide covers a lost
// sandbar (a stand-in); the ritual circle's is burnt to ash by the demon who rises from it (demon.ts); the hideout's opens as a trapdoor (platforms.ts).

export type EnvId = 'ritual' | 'selesnya' | 'shoals' | 'orzhov' | 'boros' | 'dimir' | 'classic';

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

/** In the chooser's order: the default (settings.ts) first, and Classic always last. */
export const ENVIRONMENTS: EnvInfo[] = [
  { id: 'orzhov', name: 'Orzhov Basilica', blurb: 'Marble, gold and stained glass', thumb: '/env/orzhov.jpg', sky: '#08070a', fade: '#ff8a3a' },
  { id: 'ritual', name: 'Ritual Circle', blurb: 'Violet magic, golden moss and candlelight', thumb: '/env/ritual.jpg', sky: '#05040a', fade: '#ff7a2a' },
  { id: 'selesnya', name: 'Selesnya Enclave', blurb: 'Roots, moss and sunlight', thumb: '/env/selesnya.jpg', sky: '#141c0c', fade: '#b8e070' },
  { id: 'shoals', name: 'Shoals', blurb: 'Sandbars in a shallow sea', thumb: '/env/shoals.jpg', sky: '#0b3d63', fade: '#8fe6ff' },
  { id: 'boros', name: 'Boros Fortress', blurb: 'Sandstone, steel and sunfire', thumb: '/env/boros.jpg', sky: '#140d08', fade: '#ff7a2a' },
  { id: 'dimir', name: 'Dimir Hideout', blurb: 'Black water, mist and blue lightning', thumb: '/env/dimir.jpg', sky: '#05080d', fade: '#4a78ff' },
  { id: 'classic', name: 'Classic', blurb: 'Every board facing you, side by side on dark glass', thumb: '/env/classic.jpg', sky: '#030407', fade: '#9fd8ff' },
];

/**
 * The basilica's floor texture (arenas/orzhov/render.py, rendered straight down): the world area it covers at the
 * table circle's usual radius (9), and where the medallion's centre (the table circle's) sits in it, up from its
 * bottom edge. The floor is scaled with the circle.
 */
export const ORZHOV_FLOOR = { src: '/arena/orzhov/floor.webp', light: '/arena/orzhov/light.webp', w: 116, h: 104, v: 0.5226, ringR: 9 };

/** The enclave's floor and lightmap (arenas/selesnya/render.py), laid out as the basilica's are. */
export const SELESNYA_FLOOR = { src: '/arena/selesnya/floor.webp', light: '/arena/selesnya/light.webp', w: 116, h: 104, v: 0.5226, ringR: 9 };

/** The fortress's floor and lightmap (arenas/boros/render.py), laid out as the basilica's are. */
export const BOROS_FLOOR = { src: '/arena/boros/floor.webp', light: '/arena/boros/light.webp', gold: '/arena/boros/gold.webp', w: 116, h: 104, v: 0.5226, ringR: 9 };

/**
 * The hideout's floor and lightmap (arenas/dimir/render.py), laid out as the basilica's are. gold: where the blue magic
 * glows (its light on the stone up to 0.62, the lines themselves above). height: how high the stone stands, black
 * hMin to white hMax with the water at 0 (maps.py). carve: the sigil engraved round the eye (CARVE_GLSL). canopy: what the water mirrors overhead, laid out as the floor is.
 */
export const DIMIR_FLOOR = {
  src: '/arena/dimir/floor.webp', light: '/arena/dimir/light.webp', gold: '/arena/dimir/glow.webp', height: '/arena/dimir/height.webp',
  carve: '/arena/dimir/carve.webp', canopy: '/arena/dimir/canopy.webp', hMin: -1.6, hMax: 0.6, w: 116, h: 104, v: 0.5226, ringR: 9,
};

/** The ritual circle's floor (arenas/ritual/render.py), laid out as the basilica's is. light: where the moon gets through, for the
 *  mist. gold: red its violet magic and the light it throws (up to 0.6), green its silver. height: its relief, four
 *  pictures in one (RITUAL_MAIN relief()). dais...: the same of the medallion alone, 34 across. */
export const RITUAL_FLOOR = {
  src: '/arena/ritual/floor.webp', light: '/arena/ritual/light.webp', gold: '/arena/ritual/glow.webp', height: '/arena/ritual/relief.webp',
  dais: '/arena/ritual/floor_dais.webp', daisRelief: '/arena/ritual/relief_dais.webp', daisGlow: '/arena/ritual/glow_dais.webp', w: 116, h: 104, v: 0.5226, ringR: 9,
};

/** How high the hideout's water lies: below the table (0), so the players' platforms stand out of it (platforms.ts). */
export const DIMIR_GROUND = -1.5;

/**
 * The house's sigil round its eye, engraved: how deep the stone is cut there (maps.py carving(): a square CARVE_R each way
 * from the well's centre), and stone shaded by it. The cut lies in its own shade; the side facing the light (low, from
 * the far left) catches it, the other falls dark. fuv: the floor picture's; lip: how brightly the lit edge
 * shows (more under water, which swallows most of it).
 */
export const CARVE_GLSL = /* glsl */ `
  uniform sampler2D uCarve; uniform float uHasCarve;
  float cut(vec2 at) { return texture2D(uCarve, at).r; }
  vec3 engrave(vec3 col, vec2 fuv, float strength, float lip) {
    if (uHasCarve < 0.5) return col;
    vec2 at = (fuv - vec2(0.5, 0.5226)) * vec2(116.0, 104.0) / 17.2 + 0.5;
    if (abs(at.x - 0.5) > 0.5 || abs(at.y - 0.5) > 0.5) return col;
    float e = 1.5 / 1024.0;
    float lit = dot(vec2(cut(at + vec2(e, 0.0)) - cut(at - vec2(e, 0.0)), cut(at + vec2(0.0, e)) - cut(at - vec2(0.0, e))), vec2(-0.8, 0.6));
    col *= 1.0 - 0.72 * strength * cut(at);
    return col * (1.0 + strength * clamp(lit * 4.0, -0.5, 1.6)) + vec3(0.5, 0.6, 0.68) * max(lit, 0.0) * lip * strength;
  }
`;

/** The broken rim of a shaft in the hideout's floor (a box): how far outside it a point is. Needs NOISE_GLSL. */
export const RIM_GLSL = /* glsl */ `
  const float RIM_IN = 0.3;
  float rag(vec2 p) { return (noise(p * 0.8) - 0.5) * 0.34 + (noise(p * 2.6) - 0.5) * 0.16; }
  float sdRim(vec2 p, vec4 b) {
    vec2 q = abs(p - (b.xy + b.zw) * 0.5) - (b.zw - b.xy) * 0.5;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) + RIM_IN + rag(p);
  }
`;

/** A Blender arena's floor: where it is, or null for the shoals, whose floor is all shader. */
export function blenderFloor(id: EnvId): { src: string; light: string; gold?: string; detail?: string; detailSize?: number; height?: string; canopy?: string; carve?: string; dais?: string; daisRelief?: string; daisGlow?: string; w: number; h: number; v: number; ringR: number } | null {
  return id === 'ritual' ? RITUAL_FLOOR : id === 'orzhov' ? ORZHOV_FLOOR : id === 'selesnya' ? SELESNYA_FLOOR : id === 'boros' ? BOROS_FLOOR : id === 'dimir' ? DIMIR_FLOOR : null;
}

export function envInfo(id: EnvId): EnvInfo {
  return ENVIRONMENTS.find((e) => e.id === id) ?? ENVIRONMENTS[0];
}

/** Hashes and value noise, shared by the floor shaders. */
export const NOISE_GLSL = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1,0)), u.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), u.x), u.y);
  }
`;

/**
 * Places an environment marks out on the open ground around the mats (uSpots: x, z, radius, kind), chosen where the
 * camera sees them (envLife.ts). Shoals: 0 = a seagrass bed; the Blender arenas: 2 = a brazier's or lantern's warm pool,
 * 3 = a candelabrum's. spot() is how far a point is inside one of a kind (0..1, a ragged edge), gSpot which one.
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
 * The fire crossing a lost player's mat in the ritual circle: x how long since it passed a point (in shares of the whole;
 * below 0 it's still to come), y how far from where it began the point is. Needs NOISE_GLSL, fbm3, uMats, uMatLost, uRift.
 */
export const BURN_GLSL = /* glsl */ `
  vec2 burnAt(vec2 p, int i) {
    if (uMatLost[i] <= 0.0) return vec2(-1.0, 1.0);
    vec4 b = uMats[i], rift = uRift[i];
    vec2 from = rift.z > 0.0 ? rift.xy : (b.xy + b.zw) * 0.5;
    vec2 ext = max(abs(b.xy - from), abs(b.zw - from));
    float far = length((p - from) / ext) / 1.42 * 0.7 + (fbm3(p * 0.45 + float(i) * 9.1) * 0.75 + noise(p * 2.4) * 0.25) * 0.3;
    return vec2(uMatLost[i] * 1.35 - 0.12 - far, far);
  }
`;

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
  // the i-th colour of a mat's commander identity (k wraps), or a fallback when it has none
  vec3 identity(int owner, float k, vec3 fallback) {
    int nc = uMatColN[owner];
    if (nc == 0) return fallback;
    return uMatCols[owner * 5 + int(mod(floor(k * float(nc)), float(nc)))];
  }
`;

/**
 * The ritual circle: dark swept earth round a carved medallion, at night. Blender gives its colours evenly lit and its relief
 * (which way each point leans, how high it stands, and the moon falling through bare branches onto it); every other light
 * is worked out here for each point, off the relief itself: the seal and the gems, low over the stone so its carving
 * rakes; the candles, their light stopped by whatever stands up between; the votive candles round the play areas (votives.ts). Two sets of maps: the
 * whole floor, and the medallion close up.
 * uRift[i] (x, z, radius, how hot) is the fire opening under a lost player's mat (demon.ts); uMatLost[i] the fire running out from it over
 * the mat, which leaves charred ground under drifts of pale ash.
 */
const RITUAL_MAIN = /* glsl */ `
  uniform sampler2D uFloorLight; uniform float uHasLight;
  uniform sampler2D uGold; uniform float uHasGold;
  uniform sampler2D uHeight; uniform float uHasHeight;
  uniform sampler2D uDais; uniform float uHasDais;
  uniform sampler2D uDaisRelief; uniform float uHasDaisRelief;
  uniform sampler2D uDaisGlow; uniform float uHasDaisGlow;
  uniform sampler2D uVotive; uniform vec4 uVotiveAt; uniform float uVotiveAge; uniform float uVotiveOut;
  uniform vec4 uRift[4];
  ${BURN_GLSL}
  const vec3 VIOLET = vec3(0.36, 0.1, 1.0);
  const vec3 CANDLE = vec3(1.0, 0.47, 0.13);
  const vec3 FIRE = vec3(1.0, 0.3, 0.05);
  // a relief picture's four parts (render.py): xy how the ground leans (toward the game's x and z), z how high it stands,
  // w the moon on it
  vec4 relief(sampler2D t, vec2 at) {
    vec2 q = clamp(at, 0.001, 0.999) * 0.5;
    vec2 g = clamp(vec2(texture2D(t, q + vec2(0.0, 0.5)).r, texture2D(t, q + 0.5).r) * 2.0 - 1.0, -0.97, 0.97);
    g = log((1.0 + g) / (1.0 - g)) * 0.625;
    float m = texture2D(t, q + vec2(0.5, 0.0)).r;
    return vec4(g.x, -g.y, texture2D(t, q).r * 1.6 - 0.6, m * m / 0.62);
  }
  float dais; vec2 daisUv; vec2 floorAt(vec2 p) { return vec2(0.5 + (p.x - uFloorRect.x) / uFloorRect.z, ORZ_V - (p.y - uFloorRect.y) / uFloorRect.w); }
  float heightAt(vec2 p, float k) {
    float h = textureLod(uHeight, clamp(floorAt(p), 0.001, 0.999) * 0.5, 1.0).r;
    vec2 c = (p - uCircle.xy) / k;
    if (dot(c, c) < 256.0) h = textureLod(uDaisRelief, clamp(0.5 + vec2(c.x, -c.y) / 34.0, 0.001, 0.999) * 0.5, 1.0).r;
    return h * 1.6 - 0.6;
  }
  // light from one place: on the ground as it lies, and the shine it leaves on it (GGX)
  vec3 N, V; float rough; vec3 shine;
  float lay(vec3 L, float wrap) { return max((dot(N, L) + wrap) / (1.0 + wrap), 0.0); }
  vec3 gleam(vec3 L, vec3 F0) {
    vec3 H = normalize(L + V);
    float nl = max(dot(N, L), 0.0), nv = max(dot(N, V), 1e-3), nh = max(dot(N, H), 0.0), vh = max(dot(V, H), 0.0);
    float a2 = rough * rough * rough * rough, dd = nh * nh * (a2 - 1.0) + 1.0, k = (rough + 1.0) * (rough + 1.0) / 8.0;
    float G = 1.0 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
    return a2 / (3.14159 * dd * dd) * G * (F0 + (1.0 - F0) * pow(1.0 - vh, 5.0)) * 0.25 * nl;
  }
  // does the ground itself stand between a point and a light low over it?
  float shade(vec2 p, float h, vec3 to, float k) {
    #ifdef LOW_DETAIL
    return 1.0;
    #else
    float d = length(to.xz), up = to.y / max(d, 1e-3), s = 1.0;
    vec2 dir = to.xz / max(d, 1e-3);
    float t = 0.05 + 0.05 * hash(p * 31.0);
    for (int i = 0; i < 6; i++) {
      if (t > d) break;
      float over = heightAt(p + dir * t * k, k) - (h + up * t + 0.015);
      s = min(s, 1.0 - clamp(over * 9.0 / (1.0 + t * 2.0), 0.0, 1.0));
      t *= 1.75;
    }
    return s;
    #endif
  }
  void main() {
    vec2 p = vWorld.xz;
    vec2 fuv = floorAt(p);
    float inside = smoothstep(0.0, 0.05, fuv.x) * smoothstep(1.0, 0.95, fuv.x) * smoothstep(0.0, 0.05, fuv.y) * smoothstep(1.0, 0.95, fuv.y);
    float k = uCircle.z / 9.0;
    vec2 c = (p - uCircle.xy) / k;
    float d = length(c);
    float t = uTime;
    float breath = 0.8 + 0.2 * sin(t * 0.7);
    V = normalize(cameraPosition - vWorld);

    // the ground: its colour, how it lies, what of the moon reaches it; close up, on the medallion
    vec3 albedo = vec3(0.03, 0.025, 0.035) * (0.7 + 0.6 * fbm3(p * 0.07));
    vec4 lie = vec4(0.0, 0.0, 0.0, 0.25);
    vec2 magic = vec2(0.0);
    if (uHasFloor > 0.5) albedo = mix(albedo, texture2D(uFloor, clamp(fuv, 0.0, 1.0)).rgb, inside);
    if (uHasHeight > 0.5) lie = mix(lie, relief(uHeight, fuv), inside);
    if (uHasGold > 0.5) magic = texture2D(uGold, clamp(fuv, 0.0, 1.0)).rg * inside;
    vec2 duv = 0.5 + vec2(c.x, -c.y) / 34.0;
    float close = smoothstep(16.8, 16.2, max(abs(c.x), abs(c.y)));
    // (read outside the branch: a texture's sharpness is worked out from its neighbours)
    vec3 da = texture2D(uDais, duv).rgb;
    vec4 dl = relief(uDaisRelief, duv);
    vec2 dg = texture2D(uDaisGlow, clamp(duv, 0.0, 1.0)).rg;
    if (uHasDais > 0.5) albedo = mix(albedo, da, close);
    if (uHasDaisRelief > 0.5) lie = mix(lie, dl, close);
    if (uHasDaisGlow > 0.5) magic = mix(magic, dg, close);
    float silver = magic.g;

    // burnt ground: black and cracked, ash lying over it in the hollows
    float ashen = 0.0, ember = 0.0, sBest = 1e3;
    vec3 frontLight = vec3(0.0);
    vec2 slope = lie.xy * 1.15;
    int owner = 0;
    for (int i = 0; i < 4; i++) {
      if (i >= uMatCount) break;
      float s0 = sdBox(p, uMats[i]);
      if (s0 < sBest) { sBest = s0; owner = i; }
    }
    float fi = float(owner);
    vec2 b = burnAt(p, owner);
    if (uMatLost[owner] > 0.0 && sBest < 5.0) {
      float within = smoothstep(1.25, -0.4, sBest + (noise(p * 0.8 + fi) - 0.5) * 1.5);
      float burnt = smoothstep(-0.015, 0.03, b.x) * within;
      float grain = noise(p * 9.0) * 0.5 + noise(p * 19.0) * 0.5;
      vec2 lay_ = mat2(0.88, 0.47, -0.47, 0.88) * p * vec2(0.6, 0.85) + fi * 4.0 + (vec2(noise(p * 0.55), noise(p * 0.55 + 31.0)) - 0.5) * 0.6;
      float drift = smoothstep(0.42, 0.72, fbm3(lay_) * 0.55 + fbm3(lay_ * 4.3 + 5.0) * 0.45 - lie.z * 0.5) * smoothstep(0.05, 0.35, b.x);
      albedo = mix(albedo, mix(albedo * 0.12 + 0.002, vec3(0.2, 0.19, 0.2) * (0.6 + 0.7 * grain), drift * 0.85), burnt);
      slope = mix(slope, slope * (1.0 - 0.6 * drift) + (vec2(noise(p * 14.0), noise(p * 14.0 + 40.0)) - 0.5) * 0.9, burnt);
      silver *= 1.0 - burnt * 0.75;
      ashen = burnt;
      // embers in its cracks, cooling; a few never quite out
      float vein = smoothstep(0.035, 0.0, abs(noise(p * 1.5 + fi * 3.0) - 0.5)) + 0.6 * smoothstep(0.03, 0.0, abs(noise(p * 3.7 + fi) - 0.5)) + smoothstep(0.02, -0.2, lie.z) * 0.6;
      float hot = max(1.0 - smoothstep(0.0, 0.7, b.x), 0.12 * smoothstep(0.55, 0.8, noise(p * 0.7 + fi * 6.0)));
      ember = vein * hot * hot * (0.65 + 0.35 * sin(t * 2.3 + p.x * 1.7 + p.y)) * (1.0 - drift * 0.7) * burnt * 1.1;
      // the fire's front throws its light ahead of it
      if (uMatLost[owner] < 1.0) frontLight = FIRE * exp(-abs(b.x) * 9.0) * 0.8 * smoothstep(1.7, -0.3, sBest) * (0.8 + 0.2 * sin(t * 17.0 + p.x * 3.1) * sin(t * 11.0 + p.y * 2.3));
    }
    // the ground heaved up round a rift, in slabs
    // (whosever it is: it breaks out past their mat's edge)
    vec4 rift = uRift[owner];
    for (int i = 0; i < 4; i++) {
      if (i < uMatCount && uRift[i].z > 0.0 && (rift.z <= 0.0 || length(p - uRift[i].xy) < length(p - rift.xy))) { rift = uRift[i]; fi = float(i); }
    }
    float x = 1e3, R = 1.0;
    vec2 rv = p - rift.xy;
    if (rift.w > 0.0 && rift.z > 0.0) {
      float a = atan(rv.y, rv.x);
      float rag = 1.0 + (noise(vec2(cos(a), sin(a)) * 2.3 + fi * 7.0) - 0.5) * 0.3 + (noise(vec2(cos(a), sin(a)) * 6.0) - 0.5) * 0.24 + (noise(p * 3.1) - 0.5) * 0.12;
      R = max(rift.z, 0.01) * rag;
      x = length(rv) / R;
      float slab = floor((a / 6.2832 + 0.5) * 13.0 + (noise(rv * 0.8) - 0.5) * 1.2);
      vec2 tip = normalize(rv + 1e-4) + (vec2(hash(vec2(slab, fi)), hash(vec2(slab, fi + 4.0))) - 0.5) * 1.3;
      slope -= tip * 0.75 * smoothstep(2.1, 1.05, x) * step(1.0, x);
    }
    N = normalize(vec3(-slope.x, 1.0, -slope.y));
    rough = mix(mix(0.82, 0.62, smoothstep(0.0, 0.3, lie.z)), 0.33 + 0.12 * noise(c * 2.7), silver);
    rough = mix(rough, 0.95, ashen);
    vec3 F0 = mix(vec3(0.04), vec3(0.78, 0.78, 0.86) * clamp(albedo * 1.7, 0.25, 1.0), silver);
    float dull = 1.0 - 0.82 * silver;

    // the night, and the moon in its pools
    vec3 col = albedo * dull * vec3(0.135, 0.12, 0.29) * (0.75 + 0.25 * N.y);
    vec3 moon = vec3(0.5, 0.58, 1.0) * 1.55;
    vec3 Lm = normalize(vec3(-0.58, 0.64, -0.5));
    col += albedo * dull * moon * lie.w + moon * gleam(Lm, F0) * min(lie.w, 1.4) * 2.2;
    // (what silver mirrors: a dark sky, paler overhead, the wood round it)
    vec3 Rf = reflect(-V, N);
    col += F0 * silver * mix(vec3(0.012, 0.008, 0.03), vec3(0.17, 0.17, 0.34), smoothstep(0.55, 1.0, Rf.y + 0.12 * noise(c * 0.9)));

    // the magic at the heart of it, low over the stone, so all its carving rakes: the seal, and the gem nearest
    vec2 gem = abs(c.x) > abs(c.y) ? vec2(sign(c.x) * 11.75, 0.0) : vec2(0.0, sign(c.y) * 11.75);
    float glass = smoothstep(0.62, 0.95, magic.r);
    if (d < 20.0) {
      vec3 l = vec3(-c.x, 1.0, -c.y);
      float q = dot(l, l), s = shade(p, lie.z, l, k);
      l /= sqrt(q);
      col += (albedo * dull * lay(l, 0.12) + gleam(l, F0) * 1.3) * VIOLET * s * 26.0 / (q + 5.0) * breath * smoothstep(20.0, 8.0, d);
      l = vec3(gem.x - c.x, 0.75, gem.y - c.y);
      q = dot(l, l); l /= sqrt(q);
      col += (albedo * dull * lay(l, 0.15) + gleam(l, F0)) * VIOLET * 4.2 / (q + 0.9) * breath * smoothstep(5.0, 2.0, sqrt(q)) * (1.0 - glass);
    }
    // candles (kind 2) and wisps (kind 3)
    for (int i = 0; i < 8; i++) {
      if (i >= uSpotCount) break;
      vec4 s = uSpots[i];
      bool wisp = s.w > 2.5;
      vec3 l = vec3(s.x - p.x, wisp ? 0.8 : 2.3, s.y - p.y);
      float q = dot(l, l), far = length(l.xz);
      if (far > 19.0) continue;
      float fl = 0.88 + 0.07 * sin(t * 6.3 + s.x) + 0.05 * sin(t * 10.7 + s.y * 1.3);
      float sh = far < 13.0 ? shade(p, lie.z, l / k, k) : 1.0;
      l /= sqrt(q);
      // (it stands on a stump, in its own shade)
      if (!wisp) sh *= smoothstep(0.7, 2.3, far);
      vec3 on = wisp ? VIOLET * 9.0 : CANDLE * 34.0;
      col += (albedo * dull * lay(l, 0.1) + gleam(l, F0)) * on * fl * sh / (q + (wisp ? 1.2 : 3.0)) * smoothstep(19.0, 9.0, far);
    }
    // the votive candles round the play areas: all their light, and which way it comes
    if (uVotiveAt.z > 1.0) {
      vec4 vo = texture2D(uVotive, clamp((p - uVotiveAt.xy) / uVotiveAt.zw, 0.0, 1.0));
      if (vo.x > 0.002) {
        vec3 l = vec3(vo.y, 0.0, vo.z) / vo.x;
        l = normalize(vec3(l.x, sqrt(max(1.0 - dot(l, l), 0.08)), l.z));
        float lit = smoothstep(0.4, 1.3, uVotiveAge - abs(p.x) / 9.0) * (1.0 - smoothstep(0.0, 0.4, uVotiveOut)) * (0.8 + 0.4 * noise(p * 0.6 + vec2(t * 1.9, -t * 1.3)));
        col += (albedo * dull * lay(l, 0.12) + gleam(l, F0) * 0.8) * CANDLE * vo.x * 3.4 * lit * (1.0 - ashen);
      }
    }
    // the panes and gems: deep glass with light moving in it
    if (glass > 0.001) {
      float swirl = noise(c * 1.4 + vec2(t * 0.25, -t * 0.2)) * 0.65 + noise(c * 3.1 - vec2(t * 0.2, t * 0.13)) * 0.35;
      vec3 pane = VIOLET * (0.12 + 0.75 * swirl * swirl);
      vec2 lc = c - gem;
      if (abs(lc.x) < 1.6 && abs(lc.y) < 1.6) {
        // a gem: a dome of it, seen into (its heart lies deeper than its face), dark at the rim, the moon in a glint
        float gr = length(lc / (abs(gem.x) > 1.0 ? vec2(1.02, 1.18) : vec2(1.18, 1.02)));
        vec2 heart = lc + V.xz / V.y * 0.35;
        float smoke = noise(heart * 3.0 + t * 0.15) * 0.6 + noise(heart * 7.0 - t * 0.2) * 0.4;
        pane = VIOLET * (0.05 + (0.5 + 0.9 * smoke) * exp(-dot(heart, heart) * 2.6) + 0.35 * smoothstep(0.6, 0.86, gr) * smoothstep(1.0, 0.86, gr));
        pane += vec3(0.85, 0.7, 1.0) * exp(-dot(heart, heart) * 22.0) * 1.3;
        pane += vec3(0.8, 0.85, 1.0) * smoothstep(0.2, 0.06, length((lc - vec2(-0.36, -0.36)) * vec2(1.0, 1.5))) * 0.7;
      }
      col = mix(col, pane * breath, glass);
    }
    col += VIOLET * min(magic.r, 0.62) * (1.0 - glass) * 0.05 * breath;
    // the seal: a dish of violet glass with rings of light hung at different depths in it round a burning orb
    if (d < 3.4) {
      vec2 sink = V.xz / V.y;
      float dish = smoothstep(2.75, 2.66, d);
      float smoke = 0.0;
      #ifdef LOW_DETAIL
      smoke = noise(c * 2.6 + t * 0.1) * 0.6;
      #else
      for (int i = 0; i < 5; i++) {
        vec2 q = c + sink * (0.12 + 0.2 * float(i));
        float s = noise(q * 1.7 + vec2(t * 0.14, float(i) * 3.7)) * noise(q * 3.9 - vec2(float(i) * 1.3, t * 0.2));
        smoke += s * (1.0 - 0.13 * float(i));
      }
      smoke *= 0.4;
      #endif
      vec3 deep = VIOLET * (0.05 + 1.5 * smoke * smoothstep(2.8, 0.6, d));
      float rings = 0.0;
      vec2 q0 = c + sink * 0.04, q1 = c + sink * 0.28, q2 = c + sink * 0.55;
      float d0 = length(q0), d1 = length(q1), d2 = length(q2), a0 = atan(q0.y, q0.x), a1 = atan(q1.y, q1.x), a2 = atan(q2.y, q2.x);
      rings += ring(d0, 2.55, 0.045) + 0.5 * ring(d0, 2.34, 0.022);
      rings += 0.7 * ring(d1, 2.04, 0.15) * smoothstep(0.35, 0.75, sin(a1 * 16.0 + t * 0.11) * 0.6 + sin(a1 * 37.0 + t * 0.11) * 0.5);
      rings += 0.8 * ring(d1, 1.75, 0.032) + 0.6 * ring(d1, 1.6, 0.02);
      rings += 0.6 * ring(d2, 1.3, 0.1) * smoothstep(0.2, 0.7, sin(a2 * 9.0 - t * 0.17) * 0.7 + sin(a2 * 23.0 - t * 0.17) * 0.4) + 0.9 * ring(d2, 1.0, 0.04);
      deep += (VIOLET * 1.1 + vec3(0.2, 0.12, 0.16)) * rings * 1.25;
      vec2 o = c + sink * 0.35;
      float od = length(o), flick = noise(vec2(atan(o.y, o.x) * 2.0, t * 0.6 - od * 2.0));
      deep += VIOLET * exp(-od * od * 1.5) * (0.9 + 0.5 * flick) + vec3(0.95, 0.66, 1.0) * exp(-od * od * 9.0) * 1.7;
      col = mix(col, deep * breath, dish);
    }

    col += frontLight * albedo * 9.0 + FIRE * ember;
    if (uMatLost[owner] > 0.0 && uMatLost[owner] < 1.0) {
      float edge = smoothstep(0.9, -0.5, sBest + (noise(p * 0.8 + fi) - 0.5) * 1.5);
      col += (vec3(0.9, 0.16, 0.012) * smoothstep(0.05, 0.0, abs(b.x)) + vec3(1.5, 0.6, 0.1) * smoothstep(0.01, 0.0, abs(b.x))) * edge;
    }
    // the rift: its light on the ground round it, cracks running out, and the pit itself seen down into
    if (x < 8.0) {
      float a = atan(rv.y, rv.x), rr = length(rv), heat = rift.w;
      float beat = 0.85 + 0.15 * noise(vec2(t * 7.0, fi));
      float ray = abs(fract((a + (noise(vec2(rr * 1.3, floor((a / 6.2832 + 0.5) * 3.0) + fi)) - 0.5) * 0.34 + (noise(p * 2.6 + fi) - 0.5) * 0.16 + 0.35 * noise(vec2(rr * 0.35, fi))) / 6.2832 * 11.0) - 0.5) / 11.0 * 6.2832 * rr;
      float run = smoothstep(2.9, 1.0, x + (hash(vec2(floor((a / 6.2832 + 0.5) * 11.0), fi)) - 0.5) * 1.5);
      float crack = smoothstep(0.02 + 0.13 * run, 0.0, ray) * smoothstep(0.0, 0.2, run) * step(1.0, x);
      vec3 l = normalize(vec3(-rv.x, 0.9, -rv.y));
      col += (albedo + 0.012) * FIRE * 9.0 * lay(l, 0.3) * exp(-max(x - 1.0, 0.0) * 0.85) * heat * beat * step(1.0, x);
      col = mix(col, vec3(1.7, 0.42, 0.04) * (0.25 + 1.2 * noise(p * 3.0 - t)) * run, crack * heat);
      if (x < 1.0) {
        // down the pit: the line of sight meets its wall, or the fire at the bottom
        float deepest = 7.0;
        vec3 dir = -V;
        vec2 o = rv;
        float A = dot(dir.xz, dir.xz), B = dot(o, dir.xz), C = dot(o, o) - R * R;
        float hit = (-B + sqrt(max(B * B - A * C, 0.0))) / max(A, 1e-4);
        float y = dir.y * hit;
        vec3 fire;
        if (y > -deepest) {
          vec2 w = o + dir.xz * hit;
          float wa = atan(w.y, w.x);
          float rock = noise(vec2(wa * 7.0, y * 1.3)) * 0.5 + noise(vec2(wa * 17.0, y * 3.1)) * 0.3 + noise(vec2(wa * 5.0 + y, y * 7.0)) * 0.2;
          float down = clamp(-y / deepest, 0.0, 1.0);
          float seam = smoothstep(0.06, 0.0, abs(noise(vec2(wa * 4.0, y * 0.8 + 9.0)) - 0.5)) * down;
          fire = vec3(1.0, 0.24, 0.04) * (0.02 + 2.2 * down * down * down) * (0.2 + 1.2 * rock) * beat + vec3(2.0, 0.6, 0.08) * seam;
        } else {
          vec2 w = o + dir.xz * (-deepest / dir.y);
          vec2 q = w * 0.55;
          q += (vec2(fbm3(q + t * 0.3), fbm3(q - t * 0.25 + 7.0)) - 0.5) * 1.6;
          float boil = fbm3(q * 1.5 + vec2(0.0, t * 0.35)), skin = smoothstep(0.42, 0.62, boil);
          fire = mix(vec3(0.7, 0.1, 0.012), vec3(4.0, 1.7, 0.4), skin * skin) + vec3(3.0, 0.9, 0.1) * smoothstep(0.05, 0.0, abs(boil - 0.45));
        }
        fire *= smoothstep(1.0, 0.93, x) * 0.9 + 0.1;
        col = mix(col * 0.1, fire * heat, smoothstep(0.0, 0.12, heat) * smoothstep(1.0, 0.985, x));
      }
    }
    // the wood's dark closes in
    col *= mix(1.0, 0.22, smoothstep(24.0, 60.0, length(p - uCircle.xy) / max(1.0, k * 0.9)));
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
 * The basilica: the Blender floor (marble, the gilded medallion, the stained glass light on it) under the mats, which
 * are crimson carpet runners as a church lays down its aisles: a woven nap, a darker border with a gold thread, a
 * gold edge, the marble just round it in their shadow. The carpets are lit by the same light as the floor, read
 * from a lightmap rendered with it (uFloorLight: that light on a white floor), so the window pools lie across them
 * too; a lost player's carpet burns away to the scorched marble. Braziers (uSpots, kind 2) and candelabra (kind 3) throw warm,
 * flickering pools round where they stand. The nave falls into shadow away from the table.
 */
const ORZHOV_MAIN = /* glsl */ `
  uniform sampler2D uFloorLight;
  uniform float uHasLight;
  void main() {
    vec2 p = vWorld.xz;
    vec2 fuv = vec2(0.5 + (p.x - uFloorRect.x) / uFloorRect.z, ORZ_V - (p.y - uFloorRect.y) / uFloorRect.w);
    float inside = smoothstep(0.0, 0.025, fuv.x) * smoothstep(1.0, 0.975, fuv.x) * smoothstep(0.0, 0.025, fuv.y) * smoothstep(1.0, 0.975, fuv.y);
    vec3 col = vec3(0.05, 0.045, 0.055) * (0.75 + 0.5 * fbm(p * 0.07));
    if (uHasFloor > 0.5) {
      vec3 f = texture2D(uFloor, clamp(fuv, 0.0, 1.0)).rgb;
      // a touch darker than rendered, the brightest light (the window pools) eased off so the cards stay brightest
      f = f * 0.8 / (1.0 + dot(f, vec3(0.3, 0.5, 0.2)) * 0.35);
      col = mix(col, f, inside);
    }
    // the light falling here (for the carpets): the lightmap, or a dim even light until it has loaded
    vec3 light = vec3(0.12);
    if (uHasLight > 0.5) light = mix(light, texture2D(uFloorLight, clamp(fuv, 0.0, 1.0)).rgb, inside);
    // warm pools round the braziers and candelabra, flickering
    vec3 warm = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      if (i >= uSpotCount) break;
      vec4 s = uSpots[i];
      if (s.w < 1.5) continue;
      float d = length(p - s.xy) / s.z;
      float flick = 0.82 + 0.1 * sin(uTime * 7.3 + s.x) + 0.08 * sin(uTime * 13.1 + s.y * 1.7);
      warm += vec3(1.0, 0.5, 0.18) * exp(-d * d * 2.6) * flick * (s.w > 2.5 ? 0.35 : 0.7);
    }
    col += col * warm * 2.0 + vec3(0.12, 0.045, 0.012) * warm;
    light += warm * 0.35;
    // the carpets
    for (int i = 0; i < 4; i++) {
      if (i >= uMatCount) break;
      vec4 b = uMats[i];
      float sd = sdBox(p, b);
      if (sd > 0.45) continue;
      // the marble round a carpet lies in its shadow
      float lost = uMatLost[i];
      if (sd > 0.0) { col *= 1.0 - 0.35 * smoothstep(0.45, 0.0, sd) * (1.0 - lost); continue; }
      // crimson wool: a fine weave, the nap brushed lighter and darker in drifts, worn a little paler where walked
      float weave = 0.92 + 0.08 * sin(p.x * 38.0) * sin(p.y * 38.0);
      float nap = 0.82 + 0.36 * fbm(p * 0.9 + float(i) * 5.0);
      vec3 wool = vec3(0.2, 0.014, 0.02) * weave * nap;
      // a border band of deeper red with a gold thread through it, then a gold edge
      float border = smoothstep(-1.05, -0.95, sd);
      wool = mix(wool, vec3(0.11, 0.008, 0.013) * weave, border);
      float thread = smoothstep(0.05, 0.015, abs(sd + 0.6));
      float edge = smoothstep(-0.16, -0.1, sd);
      vec3 gold = vec3(0.62, 0.42, 0.14) * (0.8 + 0.4 * noise(p * 3.0));
      wool = mix(wool, gold, max(thread * 0.85, edge));
      vec3 carpet = wool * (0.3 + light * 1.7);
      // the edge rolls down to the floor, a little darker
      carpet *= 0.85 + 0.15 * smoothstep(0.0, -0.3, sd);
      if (lost <= 0.0) { col = carpet; continue; }
      // a lost player's carpet burns away: a ragged front of flame eats across it (where the noise field is below
      // the front it's gone), charring it just ahead; behind, the marble it lay on, scorched. Cinders rise from the
      // front (table.ts)
      float n = fbm(p * 0.32 + float(i) * 9.1) * 0.8 + noise(p * 2.3) * 0.2;
      float front = lost * 1.3 - 0.15;
      float gone = smoothstep(n - 0.015, n + 0.015, front);
      float charred = smoothstep(n - 0.14, n - 0.01, front);
      carpet = mix(carpet, vec3(0.02, 0.012, 0.01), charred);
      vec3 scorched = col * mix(0.42, 0.6, noise(p * 1.1 + float(i)));
      vec3 burnt = mix(carpet, scorched, gone);
      float flick = 0.75 + 0.25 * sin(uTime * 17.0 + p.x * 3.1) * sin(uTime * 11.0 + p.y * 2.3);
      float flame = smoothstep(0.07, 0.0, abs(front - n)) * step(lost, 0.995);
      burnt += vec3(1.0, 0.42, 0.08) * flame * flick * 2.2 + vec3(1.0, 0.8, 0.4) * smoothstep(0.025, 0.0, abs(front - n)) * flick * step(lost, 0.995);
      col = burnt;
    }
    // lit from the middle: the nave falls into shadow away from the table
    col *= mix(1.0, 0.4, smoothstep(24.0, 60.0, length(p - uCircle.xy)));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

/**
 * The enclave: the Blender floor (the flagstone plaza in its clearing, the tree of life, the sunlight on them) under the
 * mats, which are the clearing itself (a touch dimmer, so the cards read) drawn round by a living vine: two strands
 * twisting round each other along each edge, leaves sprouting off them on alternate sides, a bud here and there, a soft
 * shadow under them. Lit by the lightmap rendered with the floor (the dappled light and the low sun's shafts lie across
 * them) and the lanterns' pools (uSpots kind 2). A lost player's vine browns and wilts (after the brambles take their
 * board, vines.ts).
 * The clearing falls into shadow toward the trees.
 */
const SELESNYA_MAIN = /* glsl */ `
  uniform sampler2D uFloorLight;
  uniform float uHasLight;
  // the canopy moving overhead: soft shade drifting and swaying over the clearing (0 shade .. 1 lit)
  float leafShade(vec2 p) {
    vec2 sway = vec2(sin(uTime * 0.6), cos(uTime * 0.45)) * 0.35;
    float a = noise(p * 0.16 + vec2(uTime * 0.012, uTime * 0.008) + sway * 0.4);
    float b = noise(p * 0.42 - vec2(uTime * 0.02, -uTime * 0.015) + sway);
    return smoothstep(0.3, 0.72, a * 0.6 + b * 0.4);
  }
  void main() {
    vec2 p = vWorld.xz;
    vec2 fuv = vec2(0.5 + (p.x - uFloorRect.x) / uFloorRect.z, ORZ_V - (p.y - uFloorRect.y) / uFloorRect.w);
    float inside = smoothstep(0.0, 0.025, fuv.x) * smoothstep(1.0, 0.975, fuv.x) * smoothstep(0.0, 0.025, fuv.y) * smoothstep(1.0, 0.975, fuv.y);
    vec3 col = vec3(0.03, 0.05, 0.015) * (0.75 + 0.5 * fbm(p * 0.07));
    // the tree of life's gold (told from the stone and moss by its colour), kept warm in the shade below
    float gold = 0.0;
    if (uHasFloor > 0.5) {
      vec3 f = texture2D(uFloor, clamp(fuv, 0.0, 1.0)).rgb;
      gold = smoothstep(0.1, 0.25, (f.r + f.g) * 0.5 - f.b) * smoothstep(0.0, 0.08, f.r - f.g + 0.06) * inside;
      f = f * 0.85 / (1.0 + dot(f, vec3(0.3, 0.5, 0.2)) * 0.35);
      col = mix(col, f, inside);
    }
    vec3 light = vec3(0.12);
    if (uHasLight > 0.5) light = mix(light, texture2D(uFloorLight, clamp(fuv, 0.0, 1.0)).rgb, inside);
    // the lanterns' warm pools, a gentle flicker
    vec3 warm = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      if (i >= uSpotCount) break;
      vec4 s = uSpots[i];
      if (s.w < 1.5) continue;
      float d = length(p - s.xy) / s.z;
      float flick = 0.92 + 0.05 * sin(uTime * 5.3 + s.x) + 0.03 * sin(uTime * 9.1 + s.y);
      warm += vec3(1.0, 0.78, 0.4) * exp(-d * d * 2.6) * flick * (s.w > 2.5 ? 0.3 : 0.6);
    }
    col += col * warm * 1.6 + vec3(0.08, 0.06, 0.02) * warm;
    light += warm * 0.35;
    for (int i = 0; i < 4; i++) {
      if (i >= uMatCount) break;
      vec4 b = uMats[i];
      float sd = sdBox(p, b);
      float lost = uMatLost[i];
      if (sd > 0.0) continue;
      // the floor shows through, a touch dimmer so the cards read; the area is drawn by a living vine along its edge:
      // two strands twisting round each other, leaves sprouting off them on alternate sides, now and then a bud
      vec3 bed = col * 0.86;
      vec2 c0 = (b.xy + b.zw) * 0.5, hb = (b.zw - b.xy) * 0.5;
      float along = perimeter(p - c0, hb) * 4.0 * (hb.x + hb.y);
      float wob = (noise(vec2(along * 0.25, float(i) * 3.0)) - 0.5) * 0.35;
      float line = sd + 0.7 + wob;
      float o1 = 0.24 * sin(along * 0.95 + float(i));
      float o2 = 0.24 * sin(along * 0.95 + float(i) + 3.1416);
      float d1 = abs(line - o1), d2 = abs(line - o2);
      float strand = max(smoothstep(0.12, 0.06, d1), smoothstep(0.1, 0.05, d2) * 0.9);
      // leaves: one every 0.75 along, each side in turn, a pointed oval angled off the stem
      float cellL = floor(along / 1.2);
      float side = mod(cellL, 2.0) * 2.0 - 1.0;
      float u = (fract(along / 1.2) - 0.5) * 1.2;
      float v = (line - o1) * side;
      float tilt = 0.7;
      vec2 lq = vec2(u * cos(tilt) - v * sin(tilt), u * sin(tilt) + v * cos(tilt)) - vec2(0.18, 0.3);
      float leafD = (lq.x * lq.x) / (0.36 * 0.36) + (lq.y * lq.y) / (0.15 * 0.15);
      float leaf = smoothstep(1.0, 0.75, leafD) * step(0.25, hash(vec2(cellL, float(i) + 1.0)));
      float rib = smoothstep(0.022, 0.0, abs(lq.y)) * step(leafD, 1.0);
      // buds: a few small blossoms on the strands
      float bud = smoothstep(0.13, 0.08, length(vec2(u - 0.3, line - o2))) * step(0.86, hash(vec2(cellL, float(i) + 7.0)));
      // a soft shadow under it all on the stone
      float shade = smoothstep(0.55, 0.0, abs(line - 0.12));
      bed *= 1.0 - 0.4 * shade;
      vec3 lit = 0.35 + light * 1.9;
      float hue = hash(vec2(cellL, float(i) + 3.0));
      // brown and gold, to stand out against the green floor: bark-brown strands, leaves from olive-gold to gilt
      vec3 leafCol = mix(vec3(0.42, 0.3, 0.07), vec3(0.78, 0.58, 0.16), hue) * (0.85 + 0.3 * (1.0 - leafD));
      leafCol = mix(leafCol, vec3(0.95, 0.78, 0.35), rib * 0.6);
      vec3 stemCol = vec3(0.26, 0.15, 0.06) * (0.8 + 0.4 * noise(vec2(along * 6.0, 0.0)));
      vec3 budCol = hash(vec2(cellL, 11.0)) > 0.5 ? vec3(0.95, 0.9, 0.82) : vec3(0.92, 0.55, 0.62);
      // once the player has lost, the vine dulls to a dead grey-brown and wilts
      vec3 brown = vec3(0.16, 0.12, 0.08);
      leafCol = mix(leafCol, brown * (0.8 + 0.3 * hue), lost);
      stemCol = mix(stemCol, brown * 0.6, lost);
      bed = mix(bed, stemCol * lit, strand);
      bed = mix(bed, leafCol * lit, leaf * (1.0 - lost * 0.5));
      bed = mix(bed, budCol * lit, bud * (1.0 - lost));
      col = bed;
    }
    // the canopy's shade moving over everything (the floor's own dapples are still; these drift and sway over them)
    col *= 0.78 + 0.34 * leafShade(p);
    // a clearing deep in the woods: under the canopy the stone sinks into a cool green shade, and only where the sun
    // gets through (the lightmap's dapples and, strongest, the low sun's shafts between the trunks) is it warm and
    // bright, so the light falls on the clearing in pools and the eye goes to them
    float sunL = dot(light, vec3(0.333));
    float sun = smoothstep(0.3, 0.92, sunL);
    float shaft = smoothstep(0.78, 0.95, sunL);
    vec3 shadeTint = mix(vec3(0.34, 0.42, 0.36), vec3(0.62, 0.5, 0.3), gold);
    col *= mix(shadeTint, vec3(1.0, 0.95, 0.8), sun) + vec3(0.12, 0.09, 0.03) * shaft;
    // the tone curve: highlights rolled off (the pale stone stops glaring), mid-tones left as they are, and an S in
    // the shadows so the unlit ground keeps its depth and detail rather than going murky; colour a little richer
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    float knee = 0.42;
    float hi = lum > knee ? knee + (lum - knee) / (1.0 + (lum - knee) * 3.2) : lum;
    float sh = smoothstep(0.0, knee, hi);
    float curved = lum > knee ? hi : hi * (0.85 + 0.15 * sh);
    col *= curved / max(lum, 1e-4);
    col = mix(vec3(dot(col, vec3(0.299, 0.587, 0.114))), col, 1.12);
    // the woods close in round the clearing: darkening from just past the plaza into the trees
    col *= mix(1.0, 0.3, smoothstep(16.0, 52.0, length(p - uCircle.xy)));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

/**
 * The fortress: the Blender floor (the courtyard's flagstones and yards, the dais, the afternoon sun and the
 * battlements' shadows on them) under the mats, which are sparring rings marked out on the paving as the courtyard's
 * drill lines are: the stone a touch dimmer so the cards read, a gold line inlaid round the edge with a ring at each
 * corner, a chalk line inside it, scuffed. Lit by the lightmap rendered with the floor and the braziers' pools
 * (uSpots kind 2). A lost player's ring is scorched: a front of fire runs across it, leaving the stone blackened and
 * the gold tarnished, embers glowing in the cracks and dying away. The low afternoon sun warms it all, a haze glowing
 * on its side; the clouds' shadows drift
 * over it from above (clouds.ts). The courtyard falls into shadow toward the walls.
 */
const BOROS_MAIN = /* glsl */ `
  uniform sampler2D uFloorLight;
  uniform float uHasLight;
  // where the floor's gold is (arenas/boros render.py gold), to shade it as metal
  uniform sampler2D uGold;
  uniform float uHasGold;
  // gold as metal under the afternoon sun, shaded the way real-time renderers shade metal (GGX microfacets, Schlick fresnel):
  // F0 its reflectance (gold's colour, worn a little by the render's own shading), wear 0..1 roughening it, tilt how an
  // edge falls away. The surface is smooth (only a broad, gentle unevenness: nothing finer than the screen can show); it
  // mirrors the sky, blurred by its roughness (bright sky overhead, the warmer walls toward the horizon), and the sun
  // gives it a soft highlight where its reflection meets the eye
  vec3 metal(vec3 F0, vec2 p, vec2 tilt, float wear) {
    vec2 wob = vec2(noise(p * 0.9) - 0.5, noise(p * 0.9 + 9.0) - 0.5) * 0.05;
    vec3 N = normalize(vec3(tilt.x + wob.x, 1.0, tilt.y + wob.y));
    vec3 V = normalize(cameraPosition - vWorld);
    // the afternoon sun: low over the right-hand wall, a little toward the gatehouse (fortress.py SUN_FROM)
    vec3 L = normalize(vec3(0.908, 0.292, -0.296));
    vec3 H = normalize(L + V);
    float nl = max(dot(N, L), 0.0), nv = max(dot(N, V), 1e-3), nh = max(dot(N, H), 0.0), vh = max(dot(V, H), 0.0);
    float rough = mix(0.3, 0.52, wear);
    float a2 = rough * rough * rough * rough;
    float dd = nh * nh * (a2 - 1.0) + 1.0;
    float D = a2 / (3.14159 * dd * dd);
    float k = (rough + 1.0) * (rough + 1.0) / 8.0;
    float G = (nl / (nl * (1.0 - k) + k)) * (nv / (nv * (1.0 - k) + k));
    vec3 F = F0 + (1.0 - F0) * pow(1.0 - vh, 5.0);
    vec3 sun = D * G * F / (4.0 * nl * nv + 1e-4) * nl * vec3(1.0, 0.93, 0.8) * 1.4;
    vec3 R = reflect(-V, N);
    // (the scene warms and exposes everything up after this, so the sky is pitched low here: gold stays a deep,
    // saturated gold, darker than the pale stone round it, as real gold inlay is)
    vec3 sky = mix(vec3(0.3, 0.24, 0.17), vec3(0.46, 0.48, 0.52), smoothstep(-0.05, 0.85, R.y)) * (1.0 - 0.35 * rough);
    vec3 Fe = F0 + (1.0 - F0) * pow(1.0 - nv, 5.0);
    return sky * Fe + sun;
  }
  void main() {
    vec2 p = vWorld.xz;
    vec2 fuv = vec2(0.5 + (p.x - uFloorRect.x) / uFloorRect.z, ORZ_V - (p.y - uFloorRect.y) / uFloorRect.w);
    float inside = smoothstep(0.0, 0.025, fuv.x) * smoothstep(1.0, 0.975, fuv.x) * smoothstep(0.0, 0.025, fuv.y) * smoothstep(1.0, 0.975, fuv.y);
    vec3 col = vec3(0.06, 0.045, 0.03) * (0.75 + 0.5 * fbm(p * 0.07));
    if (uHasFloor > 0.5) {
      vec3 f = texture2D(uFloor, clamp(fuv, 0.0, 1.0)).rgb;
      // full strength: a sunny courtyard (the other arenas ease their floors off; this one wants all its light, and the
      // render is lit as brightly as it should look: the sunlit stone two and a half times the shade, as in sun)
      f = f * 0.98;
      col = mix(col, f, inside);
      // the gold, shaded as metal: its own colour (the render's wear and shading kept in its brightness), its edges
      // found from the mask's slope
      if (uHasGold > 0.5) {
        float g = texture2D(uGold, clamp(fuv, 0.0, 1.0)).r * inside;
        if (g > 0.01) {
          // the edges' slope, read over a few texels so the bevel is soft rather than a stair-stepped line
          vec2 tx = vec2(3.0 / 2048.0, 0.0), ty = vec2(0.0, 3.0 / 1836.0);
          float gx = texture2D(uGold, fuv + tx).r - texture2D(uGold, fuv - tx).r;
          float gv = texture2D(uGold, fuv + ty).r - texture2D(uGold, fuv - ty).r;
          float lum = dot(f, vec3(0.299, 0.587, 0.114));
          // gold's reflectance, a touch lower where the render shaded it darker (the aged gold, worn hollows)
          vec3 F0 = vec3(1.0, 0.71, 0.29) * clamp(0.6 + 0.65 * lum, 0.55, 1.05);
          float wear = smoothstep(0.35, 0.75, noise(p * 0.35)) * 0.7;
          col = mix(col, metal(F0, p, vec2(-gx, gv) * 0.35, wear), g);
        }
      }
    }
    vec3 light = vec3(0.12);
    if (uHasLight > 0.5) light = mix(light, texture2D(uFloorLight, clamp(fuv, 0.0, 1.0)).rgb, inside);
    // the braziers' warm pools, flickering
    vec3 warm = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      if (i >= uSpotCount) break;
      vec4 s = uSpots[i];
      if (s.w < 1.5) continue;
      float d = length(p - s.xy) / s.z;
      float flick = 0.84 + 0.09 * sin(uTime * 7.1 + s.x) + 0.07 * sin(uTime * 12.7 + s.y * 1.3);
      warm += vec3(1.0, 0.52, 0.2) * exp(-d * d * 2.6) * flick * 0.6;
    }
    col += col * warm * 1.8 + vec3(0.1, 0.04, 0.012) * warm;
    light += warm * 0.35;
    for (int i = 0; i < 4; i++) {
      if (i >= uMatCount) break;
      vec4 b = uMats[i];
      float sd = sdBox(p, b);
      if (sd > 0.25) continue;
      float lost = uMatLost[i];
      // a soft shadow off the ring's gold, just outside it
      if (sd > 0.0) { col *= 1.0 - 0.18 * smoothstep(0.25, 0.0, sd) * (1.0 - lost); continue; }
      vec3 lit = 0.35 + light * 1.8;
      // the floor shows through, dimmed and its colour eased (the dais's red and gold under the cards would compete)
      vec3 bed = mix(vec3(dot(col, vec3(0.299, 0.587, 0.114))), col, 0.62) * 0.8;
      // the gold line inlaid round the edge, and a ring where it turns each corner
      vec2 c0 = (b.xy + b.zw) * 0.5, hb = (b.zw - b.xy) * 0.5;
      vec2 q = abs(p - c0) - hb + 0.36;
      float corner = length(q);
      float goldLine = smoothstep(0.1, 0.06, abs(sd + 0.36));
      float node = smoothstep(0.1, 0.06, abs(corner - 0.42)) * step(0.0, q.x + 0.6) * step(0.0, q.y + 0.6);
      // the gold as metal, like the floor's: each edge of the line bevelled (falling away across it, outward and inward)
      float across = sd + 0.36;
      vec2 out2 = normalize(vec2(sdBox(p + vec2(0.02, 0.0), b) - sdBox(p - vec2(0.02, 0.0), b), sdBox(p + vec2(0.0, 0.02), b) - sdBox(p - vec2(0.0, 0.02), b)) + 1e-5);
      vec2 tilt = out2 * clamp(across / 0.1, -1.0, 1.0) * smoothstep(0.03, 0.09, abs(across)) * 0.35;
      vec3 gold = metal(vec3(1.0, 0.71, 0.29) * (0.7 + 0.3 * lit), p, tilt, smoothstep(0.35, 0.75, noise(p * 0.35)) * 0.7);
      // the chalk line inside, scuffed through in places
      float chalk = smoothstep(0.075, 0.035, abs(sd + 1.0)) * smoothstep(0.32, 0.6, noise(p * 1.3 + float(i) * 7.0) * 0.75 + noise(p * 6.0) * 0.25);
      vec3 white = vec3(0.78, 0.76, 0.7) * lit * 0.62;
      // the paving inside the ring scuffed a little paler by feet, between the chalk and the gold
      bed *= 1.0 + 0.05 * smoothstep(-0.95, -0.4, sd) * (1.0 - lost);
      vec3 ring = mix(bed, white, chalk * 0.85);
      ring = mix(ring, gold, max(goldLine, node));
      if (lost <= 0.0) { col = ring; continue; }
      // a lost player's ring is scorched: the fire runs across it as a ragged front (gone where the noise field is
      // under the front), the stone behind blackened, the gold tarnished, embers in the cracks glowing and dying
      float n = fbm(p * 0.3 + float(i) * 9.1) * 0.8 + noise(p * 2.2) * 0.2;
      float front = lost * 1.3 - 0.15;
      float burnt = smoothstep(n - 0.02, n + 0.06, front);
      // the stone blackened: soot laid on in blotches, heaviest in drifts, the paving's pattern still showing through
      vec3 scorched = bed * mix(0.36, 0.52, noise(p * 1.4 + float(i)));
      float soot = smoothstep(0.3, 0.72, fbm(p * 0.45 + float(i) * 4.0) * 0.75 + noise(p * 2.6) * 0.25);
      scorched = mix(scorched, vec3(0.035, 0.028, 0.022), soot * 0.75);
      // the gold tarnished almost black, a dull glint left
      scorched = mix(scorched, vec3(0.13, 0.09, 0.05) * lit * 0.5, max(goldLine, node) * 0.85);
      // embers in the cracks behind the fire, cooling as it finishes
      float cracks = smoothstep(0.028, 0.0, abs(noise(p * 1.8 + float(i) * 3.0) - 0.5)) * burnt;
      float cooling = 1.0 - smoothstep(0.35, 1.0, lost);
      float glow = 0.7 + 0.3 * sin(uTime * 3.0 + p.x * 2.0 + p.y);
      scorched += vec3(1.0, 0.32, 0.05) * cracks * cooling * glow * 1.1;
      vec3 out_ = mix(ring, scorched, burnt);
      // the fire's front: a band of flame with a white-hot edge, and the stone just ahead of it browning
      float ahead = smoothstep(0.08, 0.0, n - front) * (1.0 - burnt);
      out_ *= 1.0 - 0.35 * ahead * step(lost, 0.995);
      float flick = 0.75 + 0.25 * sin(uTime * 17.0 + p.x * 3.1) * sin(uTime * 11.0 + p.y * 2.3);
      float flame = smoothstep(0.05, 0.0, abs(front - n)) * step(lost, 0.995);
      out_ += vec3(1.0, 0.38, 0.06) * flame * flick * 1.5 + vec3(1.0, 0.75, 0.4) * smoothstep(0.012, 0.0, abs(front - n)) * flick * 0.8 * step(lost, 0.995);
      col = out_;
    }
    // the afternoon sun: the stone warm and golden (the clouds' shadows are laid over it all from above: clouds.ts)
    col *= vec3(1.2, 1.06, 0.86);
    // and the air toward it glowing, a warm haze rising on the sun's side of the courtyard (over the right wall, a
    // little toward the gatehouse), lighting even the shade there, as in the concept art
    float toSun = dot(p - uCircle.xy, vec2(0.95, -0.31));
    col += vec3(1.0, 0.66, 0.34) * 0.07 * smoothstep(10.0, 60.0, toSun) * (0.85 + 0.15 * noise(p * 0.05 + uTime * 0.02));
    // the tone curve: only the brightest highlights rolled off, so the sunlit stone stays bright but the cards still
    // read brightest
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    float knee = 0.72;
    float hi = lum > knee ? knee + (lum - knee) / (1.0 + (lum - knee) * 3.0) : lum;
    col *= hi / max(lum, 1e-4);
    col = mix(vec3(dot(col, vec3(0.299, 0.587, 0.114))), col, 1.08);
    col *= mix(1.0, 0.6, smoothstep(40.0, 70.0, length(p - uCircle.xy)));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

/**
 * The Dimir hideout: the dry floor rendered in Blender, flooded here. The water lies level at 0 and the height map says
 * how deep it is over each point: the flags' tops stand out of it, wet and dark at the waterline; the joints, the
 * sunken stones and the well are under it, seen through ripples (wandering waves, and rings from drips) and drowned in
 * its colour with depth. It mirrors what's above it: the canopy (branches against pale mist, a picture Blender drew,
 * at its true height, so it slides as the camera moves) and the glowing props (mirror.ts). The magic in the cracks
 * pulses along them and flares with uBolt. The mats are platforms of masonry standing out of it (platforms.ts); a lost
 * player's opens as a trapdoor, and the water here runs to the shaft, streaked and white at its edge, and over.
 */
const DIMIR_MAIN = /* glsl */ `
  uniform sampler2D uFloorLight; uniform float uHasLight;
  uniform sampler2D uGold; uniform float uHasGold;
  uniform sampler2D uHeight; uniform float uHasHeight;
  uniform sampler2D uCanopy; uniform float uHasCanopy;
  uniform sampler2D uMirror; uniform float uHasMirror; uniform mat4 uMirrorAt;
  uniform float uBolt;
  uniform vec4 uPlats[4]; uniform float uHoleFlow[4];
  ${RIM_GLSL}
  ${CARVE_GLSL}
  // rings spreading from drips: one drip a cell, each at its own moments and places
  vec2 drips(vec2 p, float cell, float seed) {
    vec2 id = floor(p / cell);
    float r0 = hash(id + seed);
    float t = uTime * (0.16 + 0.1 * r0) + r0 * 17.0;
    float n = floor(t), a = fract(t);
    if (hash(id + seed + n * 3.1) > 0.45) return vec2(0.0);
    vec2 c = (id + 0.5 + (vec2(hash(id + n + seed), hash(id + n * 1.7 + 5.0 + seed)) - 0.5) * 0.3) * cell;
    vec2 d = p - c;
    float r = length(d) + 1e-4, front = a * cell * 0.62;
    float band = smoothstep(1.1, 0.0, abs(r - front + 0.55)) * smoothstep(cell * 0.4, cell * 0.3, r) * (1.0 - a) * (1.0 - a);
    return d / r * cos((r - front) * 7.5) * band * 0.3;
  }
  // the water's slope at p: a few slow waves crossing, their paths bent by noise, a fine shiver over them
  vec2 ripples(vec2 p) {
    vec2 q = p + vec2(noise(p * 0.17 + uTime * 0.05), noise(p * 0.17 + 7.0 - uTime * 0.04)) * 4.0;
    vec2 g = vec2(0.0);
    g += vec2(0.80, 0.60) * cos(dot(q, vec2(0.80, 0.60)) * 1.35 + uTime * 0.75) * 0.034;
    g += vec2(-0.45, 0.89) * cos(dot(q, vec2(-0.45, 0.89)) * 2.1 - uTime * 0.95) * 0.030;
    g += vec2(0.98, -0.2) * cos(dot(q, vec2(0.98, -0.2)) * 3.3 + uTime * 1.25) * 0.022;
    #ifndef LOW_DETAIL
    vec2 s = p * 1.7 + vec2(uTime * 0.21, -uTime * 0.17);
    float n0 = noise(s);
    g += vec2(noise(s + vec2(0.35, 0.0)) - n0, noise(s + vec2(0.0, 0.35)) - n0) * 0.16;
    g += drips(p + 4.0, 9.0, 11.0);
    #endif
    g += drips(p, 7.0, 0.0);
    return g;
  }
  void main() {
    vec2 p = vWorld.xz;
    float k = uCircle.z / 9.0;
    vec2 fuv = vec2(0.5 + (p.x - uFloorRect.x) / uFloorRect.z, ORZ_V - (p.y - uFloorRect.y) / uFloorRect.w);
    float inside = smoothstep(0.0, 0.03, fuv.x) * smoothstep(1.0, 0.97, fuv.x) * smoothstep(0.0, 0.03, fuv.y) * smoothstep(1.0, 0.97, fuv.y);
    vec2 cuv = clamp(fuv, 0.0, 1.0);

    // the players' platforms standing in it: how far off the nearest is
    float edge = 1e3;
    for (int i = 0; i < 4; i++) if (i < uMatCount) edge = min(edge, sdBox(p, uPlats[i]));
    // the shafts where lost players' trapdoors have opened: the water runs to them and over
    float pull = 0.0, off = 1e3;
    vec2 to = vec2(0.0);
    // (always built in, so the first trapdoor of a game doesn't stop to build a shader)
    for (int i = 0; i < 4; i++) {
      if (i >= uHoleCount) break;
      float sd = sdRim(p, uHoles[i]);
      if (sd < 0.0) discard;
      float f = exp(-sd * 0.42) * uHoleFlow[i];
      if (f > pull) {
        pull = f; off = sd;
        vec2 q = p - (uHoles[i].xy + uHoles[i].zw) * 0.5, h = (uHoles[i].zw - uHoles[i].xy) * 0.5;
        to = -normalize(sign(q) * max(abs(q) - h, vec2(0.0)) + 1e-4);
      }
    }

    // how deep the water is here (in table units)
    float h = -1.0;
    if (uHasHeight > 0.5) h = mix(-1.0, mix(H_MIN, H_MAX, texture2D(uHeight, cuv).r), inside) * k;
    float level = 0.012 * sin(uTime * 0.6 + p.x * 0.13) + 0.018 * (noise(p * 0.5 + uTime * 0.12) - 0.5);
    // the course each platform stands on, just under the surface; and the water thinning as it runs to a shaft
    float ledge = smoothstep(1.15, 0.75, edge + (noise(p * 1.1) - 0.5) * 0.5);
    h = mix(h, max(h, -0.42 * k), ledge);
    level -= 0.3 * k * pull * pull;
    float depth = level - h;
    float wet = smoothstep(-0.02 * k, 0.07 * k, depth);
    // it wets the stone a good way above itself (a narrow band drew squiggles round every flag lying at the waterline)
    float damp = smoothstep(-0.6 * k, -0.05 * k, depth) * (1.0 - wet);

    vec2 g = vec2(0.0);
    if (depth > 0.0) g = ripples(p) * smoothstep(0.0, 0.3, depth) * (1.0 - 0.6 * pull);
    // drawn out into streaks as it runs, faster and whiter toward the edge
    float rush = 0.0;
    if (pull > 0.01) {
      vec2 q = vec2(dot(p, vec2(-to.y, to.x)) * 1.5, off * 0.42 + uTime * 2.1);
      float a = noise(q), b = noise(q + vec2(0.35, 0.0));
      float c = noise(q * vec2(3.2, 1.7) + vec2(0.0, uTime * 1.6));
      g += vec2(-to.y, to.x) * (b - a) * 0.8 * pull + to * 0.12 * pull;
      rush = smoothstep(0.5, 0.95, a * 0.6 + c * 0.5) * pull * pull;
    }

    // the stone: seen straight, or through the moving surface
    vec2 seen = cuv - vec2(-g.x, g.y) * min(depth, 1.0) * wet * 1.6 / uFloorRect.zw;
    vec3 stone = vec3(0.02, 0.025, 0.03);
    if (uHasFloor > 0.5) stone = mix(stone, texture2D(uFloor, seen).rgb, inside);
    stone = engrave(stone, seen, 1.0, 1.1);
    vec3 light = vec3(0.1);
    if (uHasLight > 0.5) light = mix(light, texture2D(uFloorLight, cuv).rgb, inside);
    // (0 in the shade, 1 in the middle of a shaft)
    float shaft = smoothstep(0.12, 0.6, light.g);

    // the magic: its light on the stone round it, and the lines themselves, pulsing outward from the well
    float halo = 0.0, core = 0.0;
    if (uHasGold > 0.5) {
      float m = texture2D(uGold, seen).r * inside;
      float r = length(p - uCircle.xy) / k;
      float pulse = 0.55 + 0.45 * noise(vec2(r * 0.35 - uTime * 0.55, atan(p.y - uCircle.y, p.x - uCircle.x) * 2.0));
      pulse *= uBolt * mix(1.0, 0.6, smoothstep(11.0, 17.0, r));
      halo = min(m / 0.62, 1.0);
      halo *= halo * pulse;
      core = smoothstep(0.66, 0.9, m) * pulse;
    }

    vec3 col = stone * mix(0.72, 1.05, shaft);
    // wet stone: darker and deeper in colour, with a cold sheen where the light finds it
    col *= mix(vec3(1.0), vec3(0.55, 0.58, 0.63), max(damp * 0.8, wet));
    col += vec3(0.5, 0.62, 0.72) * damp * (0.018 + 0.09 * shaft) * noise(p * 6.0);

    vec3 blue = vec3(0.07, 0.2, 1.0);
    col += blue * (halo * 0.55) * (0.35 + 1.8 * dot(stone, vec3(0.4)));

    if (wet > 0.0) {
      // drowned: each colour lost with depth, the water's own faint teal coming in
      vec3 through = exp(-depth / k * vec3(2.3, 1.45, 1.15));
      vec3 murk = vec3(0.006, 0.014, 0.019) * (0.6 + 1.6 * shaft);
      vec3 under = col * through + murk * (1.0 - through);
      #ifndef LOW_DETAIL
      // light the ripples gather, on the bed in the shafts
      float ca = 1.0 - abs(noise(p * 0.95 + g * 5.0 + uTime * 0.12) - noise(p * 1.1 - uTime * 0.1 + 4.0)) * 3.4;
      under += vec3(0.35, 0.5, 0.55) * pow(max(ca, 0.0), 6.0) * shaft * through * smoothstep(0.15, 0.5, depth) * 0.12;
      #endif
      // what it mirrors
      vec3 V = normalize(cameraPosition - vWorld);
      vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
      vec3 R = reflect(-V, N);
      float up = max(R.y, 0.15);
      vec3 sky = vec3(0.05, 0.065, 0.08);
      if (uHasCanopy > 0.5) {
        vec2 at = p + R.xz / up * 26.0 * k;
        vec2 cu = vec2(0.5 + (at.x - uFloorRect.x) / uFloorRect.z, ORZ_V - (at.y - uFloorRect.y) / uFloorRect.w);
        // (mirrored at the picture's edges, so it never runs out)
        cu = 1.0 - abs(1.0 - mod(cu, 2.0));
        // (deepened: still water in a dark place shows only the brightest of the mist, and the branches against it)
        sky = texture2D(uCanopy, cu).rgb;
        sky = sky * sky * vec3(1.0, 1.12, 1.18) * 1.15 + sky * 0.1;
      }
      if (uHasMirror > 0.5) {
        vec4 c = uMirrorAt * vec4(p.x + g.x * 5.0, vWorld.y, p.y + g.y * 5.0, 1.0);
        vec4 m = texture2D(uMirror, c.xy / c.w);
        // (the lightning in it flares with the rest)
        sky = mix(sky, m.rgb * mix(1.0, uBolt * 1.5, smoothstep(0.05, 0.5, m.b - m.r)), clamp(m.a, 0.0, 1.0));
      }
      // real water mirrors only a fiftieth of what's straight above it; this is black, still and deep, and the arena
      // is all about what's in it, so it mirrors far more, and more still at a slant
      float fres = 0.3 + 0.7 * pow(1.0 - max(dot(N, V), 0.0), 3.0);
      vec3 water = mix(under, sky, fres * smoothstep(-0.03 * k, 0.03 * k, depth));
      // glitter where a ripple turns to face the shaft
      float face = dot(g, vec2(0.8, 0.6)) + (noise(p * 7.0 + uTime * 0.7) - 0.5) * 0.05;
      water += vec3(0.75, 0.9, 1.0) * smoothstep(0.05, 0.1, face) * (0.012 + 0.34 * shaft) * smoothstep(0.12, 0.4, depth);
      // a thin bright lip where it meets the stone
      water += vec3(0.3, 0.42, 0.5) * smoothstep(0.06 * k, 0.02 * k, depth) * (0.02 + 0.12 * shaft);
      // it laps at the platforms, and runs white to a shaft
      water += vec3(0.3, 0.42, 0.5) * smoothstep(0.16, 0.02, abs(edge - 0.06 - 0.12 * noise(p * 2.2 + uTime * 0.5))) * (0.05 + 0.25 * shaft) * noise(p * 5.0 - uTime * 0.4);
      water = mix(water, vec3(0.26, 0.36, 0.44) * (0.45 + 0.9 * shaft), rush * 0.75);
      water += vec3(0.25, 0.36, 0.45) * smoothstep(0.5, 0.0, off) * pull * (0.12 + 0.4 * shaft);
      col = mix(col, water, wet);
      // the magic shines up through it, and lights it
      col += blue * halo * 0.16 * wet;
    }
    col += (blue * 0.9 + vec3(0.12, 0.2, 0.25) * core) * core * mix(1.5, 1.05, wet);
    // the platforms' own shade on the water at their feet
    col *= 1.0 - 0.45 * exp(-max(edge, 0.0) * 1.3);

    // the shards' light on the ground round them
    for (int i = 0; i < 8; i++) {
      if (i >= uSpotCount) break;
      vec4 s = uSpots[i];
      if (s.w < 1.5) continue;
      float d = length(p - s.xy) / s.z;
      col += blue * exp(-d * d * 3.0) * uBolt * (0.05 + 1.1 * dot(stone, vec3(0.33)));
    }
    col *= mix(1.0, 0.45, smoothstep(38.0, 72.0, length(p - uCircle.xy) / max(1.0, k * 0.9)));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

/**
 * The Classic board's floor: nothing but dark under the panels (classicBoard.ts), and the light their edges throw down
 * onto it (uGlow: each mat's colour, and how strongly it shines).
 */
const CLASSIC_MAIN = /* glsl */ `
  uniform vec4 uGlow[4];
  void main() {
    vec2 p = vWorld.xz;
    // a little cool light pooled in the middle, so the dark has depth
    vec3 col = vec3(0.0026, 0.0032, 0.0052) * (0.35 + 1.5 * exp(-dot(p * vec2(0.014, 0.03), p * vec2(0.014, 0.03))));
    for (int i = 0; i < 4; i++) {
      if (i >= uMatCount) break;
      float d = max(sdBox(p, vec4(uMats[i].xy + 1.0, uMats[i].zw - 1.0)) - 1.0, 0.0);
      col += uGlow[i].rgb * uGlow[i].w * (0.1 * exp(-d * 1.5) + 0.02 * exp(-d * 0.4));
    }
    col += (hash(gl_FragCoord.xy) - 0.5) * 0.0011;
    gl_FragColor = vec4(max(col, 0.0), 1.0);
    #include <colorspace_fragment>
  }
`;

/** The full fragment shader for an environment's floor. */
export function floorFragment(id: EnvId): string {
  if (id === 'classic') return PRELUDE + CLASSIC_MAIN;
  if (id === 'orzhov') return PRELUDE + ORZHOV_MAIN.replace('ORZ_V', ORZHOV_FLOOR.v.toFixed(4));
  if (id === 'selesnya') return PRELUDE + SELESNYA_MAIN.replace('ORZ_V', SELESNYA_FLOOR.v.toFixed(4));
  if (id === 'boros') return PRELUDE + BOROS_MAIN.replace('ORZ_V', BOROS_FLOOR.v.toFixed(4));
  if (id === 'dimir') return PRELUDE + DIMIR_MAIN.replaceAll('ORZ_V', DIMIR_FLOOR.v.toFixed(4)).replace('H_MIN', DIMIR_FLOOR.hMin.toFixed(2)).replace('H_MAX', DIMIR_FLOOR.hMax.toFixed(2));
  return PRELUDE + (id === 'shoals' ? SHOALS_MAIN : RITUAL_MAIN.replaceAll('ORZ_V', RITUAL_FLOOR.v.toFixed(4)));
}
