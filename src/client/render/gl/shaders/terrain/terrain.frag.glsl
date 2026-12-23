#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

// The map: the painted world (paint.frag.glsl), and what moves on it, all in
// pixels of a tile or half a one. The sea has wind, crests and glints of sun,
// waves that break on the coast, rivers that run and ice that comes and goes
// with the season; the land has its snow and its autumn. Every step is a few
// frames a second, like pixel art, and fades out when it is too small to see.

uniform sampler2D uTerrain; // alpha = kind and height (ColorUtils.ts)
uniform sampler2D uPaint;   // the world as painted, alpha = land and its peaks, river
uniform sampler2D uNoise;   // RGBA8, four soft noises that tile, 64 x 64
uniform usampler2D uTiles;  // R16UI, owner in the low bits
uniform float uTime;        // seconds
uniform float uZoom;        // screen pixels per tile
uniform float uLively;      // 0 when nothing on the sea may move
uniform float uPlain;       // 1 for shades only
// The first temperate row and the one after the last: no farm stands beyond.
uniform vec2 uTemperateRows;
// The ice that was broken (BrokenIce.ts): R8, a texel to 2 x 2 tiles.
uniform sampler2D uBroken;
uniform float uCracked;             // 1 once some was: until then nothing is read
uniform vec4 uOpenings[OPENINGS];   // holes that open: middle, how far, how far at last

#include_season

in vec2 vUV;
out vec4 fragColor;

const float TAG_DEEP = 32.0;
const float TAG_SHORE = 64.0;

float hash(ivec2 p) {
  uvec2 q = uvec2(p + 65536);
  uint h = q.x * 0x9E3779B1u + q.y * 0x85EBCA77u;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) >> 8) / 16777216.0;
}

float luma(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }

// How high a peak has to be (paint.frag.glsl) to be white now.
float peakLine(float north) { return mix(0.88, 0.52, winterAt(north)); }

// The edge of the snow wanders: the engine's can be a straight line across a
// whole continent. Read from land only, water has a frost of its own.
float snowFrostAt(ivec2 t) {
  vec4 far = texture(uNoise, vec2(t) / 157.0), near = texture(uNoise, vec2(t) / 41.0);
  ivec2 at = t + ivec2((far.ag - 0.5) * vec2(30.0, 44.0) + (near.ga - 0.5) * 14.0);
  at = clamp(at, ivec2(0), textureSize(uPaint, 0) - 1);
  return frostAt(texelFetch(uPaint, at, 0).a > 0.5 ? at : t);
}

// `held`: under a country's colour the light and the shade are wanted, and only
// a trace of what grows there. Snow is a veil that thickens slowly behind its
// ragged edge: a clean line between light and dark would read as an army. Where
// it lies is where armies are slowed (`frost`); the white of the peaks (`peak`)
// is for the eye only, and lets the rock show.
vec3 landscape(vec3 c, float peak, float frost, float north, ivec2 t, float row, bool held) {
  float l = luma(c);
  // Autumn: broad leaves turn, one grove after another.
  float turning = turningAt(north);
  if (turning > 0.0 && c.g > c.r && c.g > c.b * 1.25) {
    vec4 grove = texture(uNoise, vec2(t) / 71.0);
    if (grove.a * 0.8 + 0.2 * hash(t) < turning * 0.62) {
      c = l * (grove.g > 0.56 ? vec3(1.38, 0.82, 0.52) : vec3(1.34, 1.04, 0.54));
    }
  }
  float line = peakLine(north);
  float depth = depthOf(uSnow, snowFrostAt(t), row);
  if (held) {
    c = (mix(c, vec3(luma(c)), 0.74) * 1.2 - 0.165) * vec3(1.02, 1.0, 0.88);
    // The shade of the mountains is held back: what is dark on a country's
    // land is its army.
    c += max(0.0, 0.31 - luma(c)) * 0.65;
    float veil = 0.7 * smoothstep(line - 0.02, line + 0.13, peak);
    if (depth >= 0.0) veil = max(veil, 0.36 + 0.54 * smoothstep(0.0, 34.0, depth));
    if (veil > 0.0) c = mix(c, vec3(0.62, 0.66, 0.74) + (l - 0.45) * 1.1, veil);
    // Drifts, so that it is snow and not only a paler colour.
    if (depth >= 0.0 && uZoom > 1.5) {
      float drift = texture(uNoise, vec2(t) / 43.0).a;
      if (hash(t + 5) < 0.05 + 0.42 * smoothstep(0.5, 0.72, drift)) {
        c = mix(c, vec3(0.97, 0.98, 1.0), 0.62);
      }
    }
  } else if (depth >= 0.0 || peak > line) {
    vec3 snow = vec3(0.83, 0.88, 0.95) + (l - 0.5) * vec3(0.62, 0.55, 0.42);
    float veil = depth >= 5.0 ? 0.92 : depth >= 0.0 ? 0.62 : peak > line + 0.035 ? 0.8 : 0.5;
    c = mix(c, min(snow, vec3(1.0)), veil);
  }
  // Frozen for good: a cold glaze and frost in lines, so that the land that
  // armies avoid can be told at a glance.
  if (uPolar > 0.5 && (uForever < 0.0
      ? row < uTemperateRows.x || row >= uTemperateRows.y
      : frost <= uForever)) {
    c = mix(c, vec3(0.84, 0.9, 1.0), 0.28);
    if ((t.x + t.y) % 9 == 0) c = mix(c, vec3(0.55, 0.7, 0.92), 0.26);
  }
  return c;
}

// How open the ice is there, 0..1: its edge is where it passes RIM.
const float RIM = 0.3;

float openAt(vec2 at) {
  if (uCracked < 0.5) return 0.0;
  float open = texture(uBroken, at * 0.5 / vec2(textureSize(uBroken, 0))).r;
  if (open <= 0.0) return 0.0;
  for (int i = 0; i < OPENINGS; i++) {
    vec4 hole = uOpenings[i];
    float d = distance(at, hole.xy);
    if (d < hole.w && d > hole.z) return 0.0;
  }
  return open;
}

// The middle of a cell's floe, in cells.
vec2 floeOf(ivec2 n) { return vec2(n) + 0.15 + 0.7 * vec2(hash(n), hash(n + 97)); }

// The sea in a hole: dark after all that white, with what is left of the ice
// afloat, thick along the rim and rare in the middle, rocking on its own spot.
vec3 brash(vec3 c, vec2 at) {
  float round_ = 0.0;
  for (int i = 0; i < 4; i++) {
    float side = i < 2 ? 5.0 : -5.0;
    round_ += min(openAt(at + ((i & 1) == 0 ? vec2(side, 0.0) : vec2(0.0, side))) / RIM, 1.0);
  }
  // The current gathers it: whole stretches of open water, then a drift.
  float drift = texture(uNoise, at / 73.0).g * 0.6 + texture(uNoise, at / 31.0).b * 0.4;
  float thick = mix(0.8, 0.5 * smoothstep(0.5, 0.68, drift), round_ * 0.25);
  c *= vec3(0.68, 0.76, 0.84);
  float ft = floor(uTime * 6.0) / 6.0;
  vec2 p = at / 4.0;
  ivec2 i = ivec2(floor(p));
  bool shade = false;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      ivec2 n = i + ivec2(x, y);
      float r1 = hash(n + 211);
      if (r1 > thick) continue;
      float r2 = hash(n + 53);
      float beat = ft * (0.35 + 0.3 * r2) + r1 * 40.0;
      vec2 mid = vec2(n) + 0.5 + 0.24 * vec2(sin(beat), cos(beat * 0.8 + r2 * 9.0));
      // A chip of ice: four or five uneven sides.
      vec2 d = p - mid;
      float turn = r2 * 6.28;
      vec2 q = vec2(d.x * cos(turn) + d.y * sin(turn), d.y * cos(turn) - d.x * sin(turn));
      q.x *= 0.7 + 0.5 * r2;
      // Most are small, a few are slabs.
      float r3 = hash(n + 7);
      float wide = 0.12 + 0.32 * r3 * r3;
      float far = max(max(abs(q.x), abs(q.y)), dot(abs(q), vec2(0.72)));
      if (far < wide) {
        bool low = d.x + d.y > wide * 0.75;
        return vec3(0.86, 0.93, 0.98) * (low ? 0.78 : 0.95 + 0.05 * r2);
      }
      if (far < wide + 0.13 && d.x + d.y > 0.0) shade = true;
    }
  }
  return shade ? c * 0.72 : c;
}

// Water that is ice for the engine too.
bool stopsShips(ivec2 at) {
  at = clamp(at, ivec2(0), textureSize(uPaint, 0) - 1);
  return texelFetch(uPaint, at, 0).a < 0.25 && iceAt(at, float(at.y)) >= 0.0;
}

// Share of the floes that are there: where the ice begins, and beside it.
const float PACKED = 0.82;
const float DRIFTING = 0.3;

// Broken ice: the colder, the closer the floes. `loose`: open water beside the
// ice. `open`: a bomb or a ship made a hole there, the sea is seen.
vec3 ice(vec3 c, vec2 at, float much, float north, bool loose, out bool open) {
  open = false;
  if (uZoom < 2.6) {
    // From afar a white veil, with leads of open water in it. Laid as on the
    // ball of the Earth, or the globe would show it in petals round the pole.
    if (uCracked > 0.5) {
      vec2 sway = texture(uNoise, at / 29.0).rg - 0.5;
      if (openAt(at + sway * 5.0) > RIM) {
        open = true;
        bool chip = hash(ivec2(floor(at)) + 3) < 0.1;
        return chip ? mix(c, vec3(0.74, 0.83, 0.9), 0.7) : c * vec3(0.72, 0.8, 0.87);
      }
    }
    float lon = at.x / float(textureSize(uTerrain, 0).x) * 6.28318;
    vec2 cap = vec2(cos(lon), sin(lon)) * (90.0 - abs(north)) * 11.4 + 700.0;
    float lead = texture(uNoise, cap / 131.0).g * 1.2 + texture(uNoise, cap / 67.0).b * 0.8;
    float veil = smoothstep(0.5, 1.0, much * 1.5 + 0.3 - lead * 0.55);
    return mix(c, vec3(0.74, 0.83, 0.9), floor(veil * 3.0 + 0.5) / 3.0 * 0.84);
  }
  vec2 p = at / 7.0;
  ivec2 i = ivec2(floor(p));
  float best = 9.0, next = 9.0;
  ivec2 mine = i;
  vec2 to = vec2(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      ivec2 n = i + ivec2(x, y);
      vec2 d = floeOf(n) - p;
      float far = dot(d, d);
      if (far < best) { next = best; best = far; mine = n; to = d; }
      else if (far < next) next = far;
    }
  }
  float gap = sqrt(next) - sqrt(best);
  bool cracked = false;
  if (uCracked > 0.5) {
    // The ice breaks along its floes: a floe whose middle is gone is gone
    // whole. A ship too narrow for that cuts its way through them.
    vec2 torn = texture(uNoise, at / 11.0).ba - 0.5;
    if (max(openAt(floeOf(mine) * 7.0), openAt(at + torn * 2.2)) > RIM) {
      open = true;
      return brash(c, at);
    }
    // Cracks run into what still holds, along its folds.
    if (gap < 0.075) {
      for (int k = 0; k < 4 && !cracked; k++) {
        float side = (k < 2 ? 1.0 : -1.0) * (3.0 + 9.0 * hash(mine + 61));
        cracked = openAt(at + ((k & 1) == 0 ? vec2(side, 0.0) : vec2(0.0, side))) > 0.0;
      }
    }
  }
  // The ice ends with its floes, whole ones, not with the climate's squares.
  if (loose && stopsShips(ivec2(floeOf(mine) * 7.0))) much = PACKED;
  float here = hash(mine + 31);
  if (here > much) return c;
  // Loose floes have water between them, packed ones a fold of snow.
  bool packed = here < much * 1.6 - 0.75;
  if (cracked) return c * vec3(0.72, 0.8, 0.88);
  if (gap < (packed ? 0.05 : 0.2)) return packed ? mix(c, vec3(0.74, 0.84, 0.92), 0.8) : c;
  bool shaded = to.x + to.y <= 0.0 && gap < (packed ? 0.12 : 0.3);
  float lit = shaded ? 0.84 : 0.97 + 0.05 * hash(mine + 7);
  return mix(c, vec3(0.86, 0.93, 0.98) * lit, 0.86);
}

// A river under the ice: pale and still, cracked here and there.
vec3 frozen(vec3 c, ivec2 q) {
  float crack = texture(uNoise, vec2(q) / 37.0).b;
  bool line = abs(crack - 0.5) < 0.035;
  return mix(c, line ? vec3(0.55, 0.7, 0.82) : vec3(0.78, 0.87, 0.94), 0.82);
}

vec3 water(vec3 c, vec2 pos, ivec2 t, float tag, bool river, float north, float detail) {
  // Six frames a second, and half a tile to a pixel up close.
  float ft = floor(uTime * 6.0) / 6.0;
  float fine = uZoom >= 4.0 ? 2.0 : 1.0;
  ivec2 q = ivec2(floor(pos * fine));
  float off = tag >= TAG_SHORE ? 0.0 : tag - TAG_DEEP + 1.0;
  // Ice wherever it stops a ship; a few loose floes tell that it is near.
  float depth = iceAt(t, float(t.y));
  // Never less of it than the engine's, or a ship would be stopped by open
  // water, and hardly more, or an army would seem to have a way across. Some
  // tiles beyond, here more, there less, floes drift with water between them.
  bool loose = false;
  if (depth < 0.0 && depth > -40.0 && !river) {
    float reach = 2.0 + 6.0 * texture(uNoise, vec2(t) / 61.0).b +
      4.0 * texture(uNoise, vec2(t) / 19.0).r;
    for (int i = 0; i < 8 && !loose; i++) {
      float a = float(i) * 0.7854;
      loose = stopsShips(t + ivec2(round(reach * vec2(cos(a), sin(a)))));
    }
  }

  if (river) {
    if (depth >= 0.0) return openAt(pos) > RIM ? brash(c, floor(pos * fine) / fine) : frozen(c, q);
    if (uLively < 0.5) return c;
    // It runs: glints follow one another down the stream.
    int lane = (q.x + 3 * q.y) & 7;
    float run = fract(hash(ivec2(lane, (q.x - q.y) / 9)) + ft * 0.35 - float(q.x + q.y) / 18.0);
    if (run < 0.1) c = mix(c, vec3(0.86, 0.95, 0.96), 0.42 * detail);
    return c;
  }

  // The wind goes over it in patches.
  float wind = 0.45;
  if (uLively > 0.5) {
    vec4 a = texture(uNoise, pos / 410.0 + vec2(ft * 0.0030, ft * 0.0011));
    vec4 b = texture(uNoise, pos / 173.0 - vec2(ft * 0.0047, -ft * 0.0021));
    wind = clamp((a.r + b.g - 1.0) * 1.6 + 0.5, 0.0, 1.0);
    c *= 1.0 + (floor(wind * 5.0) / 5.0 - 0.45) * 0.11;
  }

  if (loose || depth > -9.0) {
    float much = loose
      ? DRIFTING
      : depth < 0.0
        ? 0.22 * (1.0 + depth / 9.0)
        : PACKED + 0.165 * smoothstep(0.0, 14.0, depth);
    bool open;
    vec3 floes = ice(c, floor(pos * fine) / fine, much, north, loose, open);
    if (open || floes != c) return floes;
  }

  if (off < 4.0) {
    // Waves come in, break and draw back, each stretch of coast in its time.
    float place = texture(uNoise, pos / 97.0).b;
    float phase = fract(ft * 0.16 + place * 3.0);
    float at = mix(3.6, -0.6, phase);
    float broken = texture(uNoise, pos / 23.0 + 0.37).a;
    float near = abs(off + (broken - 0.5) * 1.6 - at);
    float strong = smoothstep(0.0, 0.35, phase) * smoothstep(1.0, 0.86, phase);
    if (near < 0.55 && broken > 0.44) {
      c = mix(c, vec3(0.9, 0.96, 0.95), 0.5 * strong * detail);
    }
    // What is left of the last one.
    if (off < 1.0 && hash(q + ivec2(floor(ft * 0.7 + place * 9.0)) * 13) > 0.72) {
      c = mix(c, vec3(0.9, 0.96, 0.95), 0.26 * detail);
    }
    return c;
  }
  if (detail * uLively <= 0.0) return c;

  // Crests roll down the wind: one to a cell, up and gone again.
  ivec2 size = ivec2(26, 11);
  int turn = int(floor(ft * 0.22));
  ivec2 cell = q / size;
  float r1 = hash(cell);
  float life = fract(ft * 0.22 + r1);
  int again = turn + (life < fract(ft * 0.22) ? 1 : 0);
  float r2 = hash(cell + ivec2(again * 7, 41));
  float r3 = hash(cell + ivec2(17, again * 5));
  if (r2 < 0.25 + wind * 0.75 && life < 0.62) {
    float grown = min(life, 0.62 - life) / 0.31;
    int wide = 2 + int(floor(grown * (2.0 + 6.0 * wind)));
    ivec2 in_ = q - cell * size;
    int x = in_.x - int(r3 * float(size.x - 13)) - 6 - int(life * 5.0);
    int y = in_.y - 2 - int(hash(cell + 77) * float(size.y - 5));
    // A bow: its two ends fall back.
    int bow = abs(x) * 2 > wide ? 1 : 0;
    if (abs(x) <= wide / 2 + 1) {
      if (y == bow) c = mix(c, vec3(0.8, 0.92, 0.96), (bow == 0 ? 0.5 : 0.3) * detail);
      else if (y == bow + 1) c *= 1.0 - 0.13 * detail;
    }
  }
  // Glints of sun where the wind ruffles it.
  float spark = hash(q + ivec2(floor(ft * 2.0 + hash(q / 5) * 8.0)) * 29);
  if (spark > 0.9992 - 0.0022 * wind) c = mix(c, vec3(1.0, 0.98, 0.9), 0.62 * detail);
  return c;
}

void main() {
  vec2 size = vec2(textureSize(uTerrain, 0));
  vec2 pos = vUV * size;
  // A pixel whose middle is right on the map's edge is of the last tile: there
  // is none beyond, and what is read there passes for a frozen sea.
  ivec2 t = min(ivec2(floor(pos)), ivec2(size) - 1);
  float tag = floor(texelFetch(uTerrain, t, 0).a * 255.0 + 0.5);
  float data = floor(texelFetch(uPaint, t, 0).a * 255.0 + 0.5);
  // Softened from afar, tile by tile up close.
  vec3 c = texture(uPaint, vUV).rgb;
  float detail = clamp((uZoom - 0.6) / 1.4, 0.0, 1.0);
  float row = float(t.y);
  float north = northOf(pos.y);

  if (data > 253.5) {
    // Neither land nor sea.
  } else if (data >= 128.0) {
    float frost = frostAt(t);
    bool held = (texelFetch(uTiles, t, 0).r & uint(OWNER_MASK)) != 0u;
    c = landscape(c, (data - 128.0) / 125.0, frost, north, t, row, held);
  } else {
    c = water(c, pos, t, tag, data >= 64.0, north, detail);
  }

  if (uPlain > 0.5) c = mix(c, vec3(luma(c)), 0.8);

  // The polar circles: a dotted ice-blue line across land and sea. With the
  // seasons, the cold draws its own edge.
  if (
    uPolar > 0.5 && uForever < 0.0 &&
    (abs(row - (uTemperateRows.x - 1.0)) < 1.5 ||
      abs(row - uTemperateRows.y) < 1.5) &&
    t.x % 8 < 5
  ) {
    c = mix(c, vec3(0.75, 0.9, 1.0), 0.7);
  }
  fragColor = vec4(c, 1.0);
}
