#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

// The ground as the season leaves it: mud where the snow has just gone, rivers
// over their banks, rivers run dry, woods on fire and their ashes. Light on
// purpose: a country's land keeps its colour, and what is dark on it is still
// its army.

uniform usampler2D uTerrain;  // R8UI, the engine's bytes: 128 for land
uniform usampler2D uTiles;    // R16UI, who holds each tile
uniform vec2 uMud;            // land of that frost or less is mud: north, south
uniform float uPixel;         // side of a drawn pixel, tiles
uniform float uTime;          // seconds, stands still with the motions off

#include_season
#include_ramp
#include_sieve
#include_laid

uniform float uFine;  // 1 from near, where the cracks of dry earth show

in vec2 vTile;
flat in float vDay;
flat in int vKinds;
out vec4 fragColor;

const uint LAND = 128u;
// Muddy water: the map's own brown (paint.frag.glsl, WATER's second row) with
// some of the sky in it, from deep to shallow, and the silt along its edge.
const vec3 MURK[4] = vec3[](
  vec3(0.35, 0.435, 0.43), vec3(0.405, 0.475, 0.44), vec3(0.465, 0.51, 0.435), vec3(0.545, 0.55, 0.44)
);
const vec3 GLINT = vec3(0.72, 0.755, 0.67);
const vec3 SILT = vec3(0.851, 0.784, 0.576);

// Whether what is drawn gives its own light.
bool shines = false;

uint groundAt(ivec2 t) {
  return texelFetch(uTerrain, clamp(t, ivec2(0), textureSize(uTerrain, 0) - 1), 0).r;
}

// --- mud -------------------------------------------------------------------

// 1 where the snow has just gone, 0 where it is dry again.
float wetAt(ivec2 t) {
  float frost = frostAt(t);
  float mud = depthOf(uMud, frost, float(t.y));
  float snow = depthOf(uSnow, frost, float(t.y));
  return mud < 0.0 || snow >= 0.0 ? 0.0 : mud / max(1.0, mud - snow);
}

// How soft the ground is there: in patches, never all of it.
float softAt(vec2 at) {
  float wet = wetAt(ivec2(at));
  if (wet <= 0.0) return 0.0;
  float patch_ = cloud(at / 13.0) * 0.62 + cloud(at / 4.5 + 40.0) * 0.38;
  return smoothstep(0.4, 0.66, patch_ + 0.2 * (wet - 0.5)) * smoothstep(0.0, 0.25, wet);
}

vec4 mud(ivec2 q) {
  // Puddles in the hollows, two or three together, no two alike.
  if (uPixel < 0.75) {
    const ivec2 SIZE = ivec2(46, 32);
    ivec2 cell = ivec2(floor(vec2(q) / vec2(SIZE)));
    float h = hash(cell);
    ivec2 heart = cell * SIZE + ivec2(16, 9) + ivec2(vec2(14.0, 13.0) * vec2(hash(cell + 71), hash(cell + 193)));
    float soft = h < 0.6 ? softAt((vec2(heart) + 0.5) * uPixel) : 0.0;
    if (h < 0.6 * soft) {
      float far = 9.0;
      bool sky = false;
      int many = h < 0.3 ? 3 : 2;
      for (int i = 0; i < many; i++) {
        float n = float(i);
        ivec2 die = cell * 3 + ivec2(i * 31, i * 17);
        // The first is the largest, the others lie on either side of it.
        vec2 off = i == 0 ? vec2(0.0) : vec2((n * 2.0 - 3.0) * (6.0 + 4.0 * hash(die)), 2.0 + 3.0 * hash(die + 3));
        vec2 d = vec2(q - heart) - floor(off);
        float wide = i == 0 ? 4.0 + 3.0 * hash(die + 5) : 1.5 + 2.0 * hash(die + 5);
        float tall = i == 0 ? 1.5 + hash(die + 9) : 0.8 + 0.8 * hash(die + 9);
        // Two rounds that overlap: a shape, not an ellipse.
        vec2 e = d - vec2(wide * (hash(die + 13) - 0.5) * 1.6, i == 0 ? tall : 0.6);
        float one = min(length(d / vec2(wide, tall)), length(e / vec2(wide * 0.6, tall * 0.8)));
        far = min(far, one);
        sky = sky || (i == 0 && d == vec2(-1.0, 0.0));
      }
      if (far < 1.3) {
        // Wet earth round it.
        if (far > 1.0) return vec4(0.5, 0.425, 0.345, 0.4);
        return vec4(sky ? vec3(0.78, 0.82, 0.81) : vec3(0.53, 0.55, 0.53), 0.75);
      }
    }
  }
  vec2 at = (vec2(q) + 0.5) * uPixel;
  float soft = softAt(at);
  float level = floor(soft * 3.0 + sieve(q)) / 3.0;
  if (level <= 0.0) return vec4(0.0);
  // Grains of earth, light and less light: grey brown, on any colour.
  vec3 c = mix(vec3(0.6, 0.52, 0.425), vec3(0.72, 0.64, 0.53), step(0.5, hash(q)));
  return vec4(c, 0.4 * level);
}

// --- what events lay down --------------------------------------------------

uint ownerAt(ivec2 t) {
  return texelFetch(uTiles, clamp(t, ivec2(0), textureSize(uTiles, 0) - 1), 0).r & uint(OWNER_MASK);
}

// Whether two countries meet somewhere near.
bool parts(ivec2 t) {
  uint mine = ownerAt(t);
  for (int i = 1; i <= 2; i++) {
    int d = i * 6;
    if (ownerAt(t + ivec2(d, 0)) != mine || ownerAt(t - ivec2(d, 0)) != mine ||
        ownerAt(t + ivec2(0, d)) != mine || ownerAt(t - ivec2(0, d)) != mine) return true;
  }
  return false;
}

// How much of the ground there a bridge keeps dry, smooth from cell to cell.
float wayAt(vec2 at) {
  vec2 p = at * 0.5 - 0.5;
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  return mix(mix(keptAt(i), keptAt(i + ivec2(1, 0)), f.x),
             mix(keptAt(i + ivec2(0, 1)), keptAt(i + ivec2(1, 1)), f.x), f.y);
}

vec4 flood(ivec2 q, vec2 at) {
  bool river = (groundAt(ivec2(at)) & LAND) == 0u;
  // The water finds its own way: no edge of it runs straight, whatever the
  // cells. Three cells at the most (Soil.ts, STRAYS).
  vec2 to = river ? at : at + (vec2(cloud(at / 7.0 + 11.0), cloud(at / 7.0 + 71.0)) - 0.5) * 9.0;
  float much = smoothAt(to, FLOOD) + (cloud(at / 3.3) - 0.5) * 0.6 - 0.45;
  // The way over a military bridge stays dry: no water strays over it, and it
  // has no straight edge either.
  if (!river) {
    vec2 bent = at + (vec2(cloud(at / 4.0 + 31.0), cloud(at / 4.0 + 57.0)) - 0.5) * 6.0;
    much -= 1.3 * max(wayAt(at), wayAt(bent));
  }
  if (much <= 0.0) return vec4(0.0);
  if (!river && much < 0.09 && uPixel < 0.75) {
    // The silt along its edge, seen from near only, with gaps: it must never
    // be taken for a border, so there is none where the river is one.
    return hash(q) < 0.75 && !parts(ivec2(at)) ? vec4(SILT, 0.45) : vec4(0.0);
  }
  // Six frames a second, like the sea. Deepest where the river was.
  float t = floor(uTime * 6.0) / 6.0;
  float shallow = river ? 0.12
    : 0.75 * cloud(at / 7.0 + vec2(t * 0.04, 0.0)) + 0.5 * smoothstep(0.32, 0.08, much);
  vec3 c = MURK[int(clamp(floor(shallow * 4.0 + sieve(q) - 0.5), 0.0, 3.0))];
  // Short glints that go down with the stream, a few at a time.
  int lane = q.y / 3;
  float along = float(q.x) + t * (1.5 + 2.5 * hash(ivec2(lane, 3)));
  int piece = int(floor(along / 11.0));
  float g = hash(ivec2(piece, lane));
  float from = floor(g * 60.0) - floor(g * 7.5) * 8.0;
  float in_ = along - float(piece) * 11.0 - from;
  if (q.y - lane * 3 == 1 && g < 0.42 && in_ >= 0.0 && in_ < 2.0 + 3.0 * hash(ivec2(lane, piece))) {
    c = mix(c, GLINT, 0.75);
  }
  // What still stands out of the water: crowns, with their reflection.
  if (!river && uPixel < 1.5) {
    const ivec2 SIZE = ivec2(11, 8);
    ivec2 cell = ivec2(floor(vec2(q) / vec2(SIZE)));
    float h = hash(cell + 311);
    ivec2 d = q - cell * SIZE - ivec2(1 + int(hash(cell + 17) * 8.0), 1 + int(hash(cell + 23) * 5.0));
    if (h < 0.3) {
      if (d == ivec2(0) || d == ivec2(1, 0) || (h < 0.2 && d == ivec2(0, -1))) {
        return vec4(d == ivec2(1, 0) ? vec3(0.33, 0.42, 0.26) : vec3(0.47, 0.57, 0.3), 1.0);
      }
      if (d == ivec2(0, 1) || d == ivec2(1, 1)) c *= 0.8;
    }
  }
  return vec4(c, 0.9);
}

// Earth that has cracked into plates: whether a crack runs there.
bool cracked(vec2 at) {
  if (uPixel > 1.5) return false;
  vec2 p = at / 2.6;
  ivec2 i = ivec2(floor(p));
  float best = 9.0, next = 9.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      ivec2 n = i + ivec2(x, y);
      vec2 o = vec2(n) + 0.15 + 0.7 * vec2(hash(n), hash(n + 97)) - p;
      float far = dot(o, o);
      if (far < best) { next = best; best = far; } else if (far < next) next = far;
    }
  }
  return sqrt(next) - sqrt(best) < 0.16;
}

// Land that thirsts: a little straw on the banks of the dry rivers and by the
// fields. The river tells it, the land only goes along.
vec4 parched(ivec2 q, vec2 at) {
  float much = smoothAt(at, DRY);
  if (much <= 0.0) return vec4(0.0);
  float patch_ = cloud(at / 6.5 + 70.0) * 0.6 + cloud(at / 3.0 + 15.0) * 0.4;
  float bare = (patch_ - 0.98 + 0.5 * much) * 5.0;
  float level = floor(min(bare, 1.0) * 3.0 + sieve(q)) / 3.0;
  if (level <= 0.0 || parts(ivec2(at))) return vec4(0.0);
  if (bare > 0.95 && uPixel < 0.75 && uFine > 0.5 && cracked(at)) return vec4(0.64, 0.55, 0.4, 0.3);
  return vec4(mix(vec3(0.72, 0.625, 0.445), vec3(0.8, 0.72, 0.54), step(0.5, hash(q))), 0.3 * level);
}

vec4 dry(ivec2 q, vec2 at) {
  ivec2 t = ivec2(at);
  if ((groundAt(t) & LAND) != 0u) return parched(q, at);
  float much = smoothAt(at, DRY) * 1.4 - 0.4 * cloud(at / 2.5);
  if (much <= 0.45) return vec4(0.0);
  // Water stays longest in the hollows: a river, still, and not a road.
  float hollow = cloud(at / 6.0 + 90.0) * 0.8 + cloud(at / 2.2 + 30.0) * 0.2;
  if (hollow > 0.62) return vec4(0.0);
  if (hollow > 0.55) return vec4(0.5, 0.455, 0.37, 0.95);
  // The bank throws its shade down and to the right, a pixel wide.
  if (uPixel < 0.75) {
    bool bank = (groundAt(ivec2(at - vec2(0.0, uPixel))) & LAND) != 0u ||
      (groundAt(ivec2(at - vec2(uPixel, 0.0))) & LAND) != 0u;
    if (bank) return vec4(0.55, 0.46, 0.35, 0.95);
  }
  vec3 c = cracked(at) ? vec3(0.55, 0.455, 0.345)
                       : mix(vec3(0.67, 0.57, 0.435), vec3(0.765, 0.665, 0.515), step(0.5, hash(q)));
  return vec4(c, 0.95);
}

// How tall the flames that stand on a pixel are, in pixels: on the line where
// the fire advances, in tongues that lick upwards, eight pictures a second.
float tallAt(ivec2 q, float turn) {
  vec2 at = (vec2(q) + 0.5) * uPixel;
  float fuel, left;
  float since = burntAt(at, fuel, left);
  if (since < 0.0 || since > float(BURNS)) return 0.0;
  float front = smoothstep(float(BURNS), 0.8, since);
  float tongue = cloud(vec2(float(q.x) * 0.42, float(q.y) * 0.11 + turn * 0.55));
  float much = front * flaresAt(at) * (0.35 + 0.65 * fuel);
  return much * float(HIGH) * (0.2 + 1.5 * tongue * tongue) * min(1.0, 0.62 / uPixel);
}

// The flames on a pixel: of those that stand on it or below it, the hottest.
vec4 flames(ivec2 q) {
  float turn = floor(uTime * 8.0);
  float most = 0.0;
  float high = 0.0;
  for (int k = 0; k <= HIGH; k++) {
    float tall = tallAt(q + ivec2(0, k), turn);
    float rest = (tall - float(k)) / max(tall, 2.0);
    if (rest > most) { most = rest; high = tall; }
  }
  // What only smoulders shows here and there.
  if (most <= 0.0 || (high < 1.6 && hash(q + int(turn) * 3) > high * 0.4)) return vec4(0.0);
  shines = true;
  // Pale at the foot of the tall ones, red at every tip.
  float heat = high > 4.0 ? 0.6 - 0.46 * most : 0.62 - 0.26 * most;
  return vec4(fireStep(heat), 1.0);
}

vec4 fire(ivec2 q, vec2 at) {
  // Nothing to look for where nothing burns or burnt, here or just below.
  float age;
  bool going;
  bool near = false;
  for (int i = 0; i < 3; i++) {
    ivec2 cell = ivec2(floor((at + vec2(0.0, float(i) * 2.0)) * 0.5));
    for (int x = -1; x <= 1; x++) near = near || kindAt(cell + ivec2(x, 0), age, going) == FIRE;
  }
  if (!near) return vec4(0.0);
  vec4 c = flames(q);
  if (c.a > 0.0) return c;
  if ((groundAt(ivec2(at)) & LAND) == 0u) return vec4(0.0);
  float fuel, left;
  float since = burntAt(at, fuel, left);
  // The light of the front on what it is about to reach.
  if (since < 0.0) {
    shines = true;
    return since > -1.2 && sieve(q) < 0.3 * fuel ? vec4(fireStep(0.45), 0.45) : vec4(0.0);
  }
  float ember = smoothstep(16.0, 2.0, since);
  if (hash(q + 7) < 0.05 * ember && hash(q + int(uTime * 3.0)) < 0.7) {
    shines = true;
    return vec4(fireStep(0.52), 0.9);
  }
  // Ashes: pale, for the army is what is dark. Grey where the wood was, whose
  // trunks others draw (NaturePass); thin on the grass.
  float grain = hash(q);
  float ash = (0.35 + 0.65 * fuel) * (0.6 + 0.6 * cloud(at / 4.0) + 0.3 * fuel) * left;
  ash = floor(ash * 3.0 + sieve(q)) / 3.0;
  if (ash <= 0.0) return vec4(0.0);
  // The grass comes back through it; from afar it is a veil and no stain.
  float old = (1.0 - 0.45 * smoothstep(25.0, 90.0, since)) * (uPixel < 0.75 ? 1.0 : 0.72);
  return vec4(grain < 0.5 ? vec3(0.62, 0.585, 0.56) : vec3(0.72, 0.69, 0.655), min(1.0, ash) * (0.42 + 0.24 * fuel) * old);
}

void main() {
  ivec2 q = ivec2(floor(vTile / uPixel));
  vec2 at = (vec2(q) + 0.5) * uPixel;
  vec4 c = vec4(0.0);
  if ((vKinds & (1 << FLOOD)) != 0) c = flood(q, at);
  if (c.a == 0.0 && (vKinds & (1 << DRY)) != 0) c = dry(q, at);
  if (c.a == 0.0 && (vKinds & (1 << FIRE)) != 0) c = fire(q, at);
  if (c.a == 0.0 && (groundAt(ivec2(at)) & LAND) != 0u) c = mud(q);
  if (c.a == 0.0) discard;
  if (!shines) c.rgb *= mix(vec3(0.5, 0.5, 0.58), vec3(1.0), vDay);
  fragColor = c;
}
