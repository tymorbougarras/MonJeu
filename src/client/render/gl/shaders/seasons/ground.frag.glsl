#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

// The ground as the season leaves it: mud where the snow has just gone, rivers
// over their banks, rivers run dry, woods on fire and their ashes. Light on
// purpose: a country's land keeps its colour, and what is dark on it is still
// its army.

uniform usampler2D uTerrain;  // R8UI, the engine's bytes: 128 for land
uniform float uAnyLaid;
uniform vec2 uMud;            // land of that frost or less is mud: north, south
uniform float uPixel;         // side of a drawn pixel, tiles
uniform float uTime;          // seconds, stands still with the motions off

#include_season
#include_ramp
#include_sieve
#include_laid

in vec2 vTile;
flat in float vDay;
out vec4 fragColor;

const uint LAND = 128u;
// Muddy water: the map's own brown (paint.frag.glsl, WATER's second row) with
// some of the sky in it, from deep to shallow, and the silt along its edge.
const vec3 MURK[4] = vec3[](
  vec3(0.35, 0.435, 0.43), vec3(0.405, 0.475, 0.44), vec3(0.465, 0.51, 0.435), vec3(0.545, 0.55, 0.44)
);
const vec3 GLINT = vec3(0.72, 0.755, 0.67);
const vec3 SILT = vec3(0.851, 0.784, 0.576);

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
  // Puddles, that hold the sky: here and there, once near enough.
  if (uPixel < 0.75) {
    const ivec2 SIZE = ivec2(23, 15);
    ivec2 cell = ivec2(floor(vec2(q) / vec2(SIZE)));
    float h = hash(cell);
    ivec2 heart = cell * SIZE + ivec2(6, 3) + ivec2(vec2(11.0, 9.0) * vec2(hash(cell + 71), hash(cell + 193)));
    float soft = h < 0.55 ? softAt((vec2(heart) + 0.5) * uPixel) : 0.0;
    if (h < 0.55 * soft) {
      vec2 d = vec2(q - heart);
      // Uneven round, wider than tall.
      float wide = 3.0 + floor(h * 5.0);
      float tall = 1.2 + 1.3 * hash(cell + 5);
      float bend = 0.7 * (hash(ivec2(q.y - heart.y, cell.x * 7 + cell.y)) - 0.5);
      float far = length(vec2(d.x / wide + bend * 0.4, d.y / tall));
      if (far < 1.25) {
        // Wet earth round it, darker where the light comes from.
        if (far > 0.95) return vec4(0.5, 0.425, 0.345, d.y < 0.0 || d.x < -1.0 ? 0.55 : 0.3);
        bool glint = d.y == 0.0 && d.x >= -1.0 && d.x <= 0.0;
        return vec4(glint ? vec3(0.76, 0.8, 0.79) : vec3(0.565, 0.6, 0.59), 0.78);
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

vec4 flood(ivec2 q, vec2 at) {
  float much = smoothAt(at, FLOOD) + (cloud(at / 3.3) - 0.5) * 0.6 - 0.45;
  if (much <= 0.0) return vec4(0.0);
  bool river = (groundAt(ivec2(at)) & LAND) == 0u;
  if (!river && much < 0.09) {
    // The silt along its edge, with gaps: neither a border nor a wall.
    return hash(q) < 0.75 ? vec4(SILT, 0.75) : vec4(0.0);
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

vec4 dry(ivec2 q, vec2 at) {
  ivec2 t = ivec2(at);
  if ((groundAt(t) & LAND) != 0u) return vec4(0.0);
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
  // The bed has cracked into plates.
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
  bool crack = uPixel < 1.5 && sqrt(next) - sqrt(best) < 0.16;
  vec3 c = crack ? vec3(0.55, 0.455, 0.345)
                 : mix(vec3(0.67, 0.57, 0.435), vec3(0.765, 0.665, 0.515), step(0.5, hash(q)));
  return vec4(c, 0.95);
}

vec4 fire(ivec2 q, vec2 at) {
  // Fire leaps from one place to the next: each pixel has its own delay.
  ivec2 cell = ivec2(at) >> 1;
  float age;
  bool going;
  vec2 bent = at + (vec2(cloud(at / 3.0), cloud(at / 3.0 + 60.0)) - 0.5) * 4.0;
  if (kindAt(ivec2(bent) >> 1, age, going) != FIRE) return vec4(0.0);
  if ((groundAt(ivec2(at)) & LAND) == 0u) return vec4(0.0);
  float left = going ? 1.0 - clamp(age / float(COMES), 0.0, 1.0) : 1.0;
  float since = going ? 999.0 : age - 4.0 * cloud(at / 2.5 + 20.0);
  if (since < 0.0) return vec4(0.0);
  if (since < float(BURNS)) {
    // Tongues of flame, eight pictures a second, each where it likes.
    const ivec2 SIZE = ivec2(6, 6);
    int row = int(floor(float(q.y) / float(SIZE.y)));
    ivec2 p = q + ivec2(int(hash(ivec2(row, 77)) * 6.0), 0);
    ivec2 lane = ivec2(int(floor(float(p.x) / float(SIZE.x))), row);
    ivec2 d = p - lane * SIZE;
    float h = hash(lane + 501);
    int turn = int(floor(uTime * 8.0 + h * 40.0));
    float dying = smoothstep(float(BURNS), float(BURNS) * 0.4, since);
    int big = h < 0.3 ? 1 : 0;
    int tall = 2 + big + int(hash(lane + turn * 3 + 11) * 2.0);
    int foot = SIZE.y - 1 - int(hash(lane + 31) * 2.0);
    int middle = 1 + int(hash(lane + 57) * 3.0) + (d.y < foot - 1 ? int(hash(lane + turn) * 2.0) : 0);
    int up = foot - d.y;
    int wide = up == 0 || (big == 1 && up == 1) ? 1 : 0;
    if (h < 0.75 * dying && up >= 0 && up < tall && abs(d.x - middle) <= wide) {
      float heat = float(up) / float(tall) * 0.5 + (d.x == middle ? 0.02 : 0.3);
      return vec4(fireStep(clamp(heat, 0.0, 0.62)), 1.0);
    }
    // The ground glows between them.
    if (sieve(q) < 0.4 * dying) return vec4(fireStep(0.45), 0.4);
  }
  // Embers, then ashes: pale, for the army is what is dark.
  float ember = smoothstep(22.0, float(BURNS), since);
  if (hash(q + 7) < 0.035 * ember && hash(q + int(uTime * 3.0)) < 0.7) return vec4(fireStep(0.45), 0.9);
  float ash = floor((0.5 + 0.5 * cloud(at / 4.0)) * left * 3.0 + sieve(q)) / 3.0;
  if (ash <= 0.0) return vec4(0.0);
  float grain = hash(q);
  if (uPixel < 1.5 && grain < 0.06) return vec4(0.43, 0.38, 0.37, 0.75 * ash);
  return vec4(grain < 0.5 ? vec3(0.62, 0.585, 0.56) : vec3(0.72, 0.69, 0.655), 0.5 * ash);
}

void main() {
  ivec2 q = ivec2(floor(vTile / uPixel));
  vec2 at = (vec2(q) + 0.5) * uPixel;
  vec4 c = vec4(0.0);
  if (uAnyLaid > 0.5) {
    c = flood(q, at);
    if (c.a == 0.0) c = dry(q, at);
    if (c.a == 0.0) c = fire(q, at);
  }
  if (c.a == 0.0 && (groundAt(ivec2(at)) & LAND) != 0u) c = mud(q);
  if (c.a == 0.0) discard;
  bool burns = c.r > 0.9 && c.b < 0.5;
  if (!burns) c.rgb *= mix(vec3(0.5, 0.5, 0.58), vec3(1.0), vDay);
  fragColor = c;
}
