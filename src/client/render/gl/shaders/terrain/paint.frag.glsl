#version 300 es
precision highp float;
precision highp int;

// The world, painted once per tile (MapPaint.ts): what grows there, the lie
// of the land lit from the north west, the depth of the sea. What the rules
// make hard to cross stands up from the map (lift.frag.glsl): seen a little
// from the south, it hides what is behind it and throws its shadow. Real
// pictures of the Earth say what is where; the colours are the game's own, a
// few shades to each kind of land, dithered into one another like a hand
// painted map.
//
// Alpha: bit 7 is land, the rest is how cold the place is (0 never freezes,
// 127 always does), for the snow and the ice that come and go. On water, bit
// 6 is a river, and the cold has six bits.

uniform sampler2D uTerrain;  // alpha = kind and height (ColorUtils.ts)
uniform sampler2D uLand;     // the land from space, in January
uniform sampler2D uSea;      // the sea floor: the darker the deeper
uniform sampler2D uAltitude; // R8, 0 at sea level
uniform sampler2D uLift;     // R8, how high each place stands, 0..1
uniform sampler2D uWaters;   // how clear, muddy, green, dark the sea is (Waters.ts)
uniform sampler2D uBlasted;  // R8, 1 where a bomb took everything
uniform float uEarth;        // 1 when the three pictures are there
uniform vec2 uShare;         // of the painting over plain colours: land, sea
// The player's colours over ours: sea, sand, plains, highland, mountain.
uniform vec3 uTint[5];

out vec4 fragColor;

const float TAG_SHORE = 64.0;
const float TAG_LAND = 128.0;
const float TAG_BEACH = 160.0;

const int KINDS = 9;
const int JUNGLE = 0;
const int FOREST = 1;
const int GRASS = 2;
const int STEPPE = 3;
const int SAND = 4;
const int RED = 5;
const int TUNDRA = 6;
const int ROCK = 7;
const int SNOW = 8;

// How each looks from space.
const vec3 SEEN[KINDS] = vec3[](
  vec3(0.075, 0.2, 0.075), vec3(0.17, 0.25, 0.1), vec3(0.3, 0.36, 0.16),
  vec3(0.53, 0.46, 0.31), vec3(0.87, 0.71, 0.5), vec3(0.72, 0.42, 0.26),
  vec3(0.4, 0.36, 0.27), vec3(0.45, 0.42, 0.38), vec3(0.94, 0.95, 0.97)
);

// And its shades in the game, dark to light.
const int SHADES = 5;
const vec3 PAINT[KINDS * SHADES] = vec3[](
  vec3(0.13, 0.27, 0.22), vec3(0.17, 0.35, 0.25), vec3(0.22, 0.44, 0.28), vec3(0.31, 0.54, 0.32), vec3(0.45, 0.65, 0.38),
  vec3(0.18, 0.31, 0.23), vec3(0.24, 0.39, 0.26), vec3(0.32, 0.48, 0.29), vec3(0.43, 0.58, 0.34), vec3(0.57, 0.69, 0.41),
  vec3(0.29, 0.40, 0.25), vec3(0.38, 0.50, 0.29), vec3(0.49, 0.61, 0.34), vec3(0.61, 0.71, 0.41), vec3(0.74, 0.80, 0.51),
  vec3(0.43, 0.41, 0.27), vec3(0.55, 0.52, 0.33), vec3(0.68, 0.64, 0.41), vec3(0.79, 0.75, 0.50), vec3(0.89, 0.85, 0.62),
  vec3(0.62, 0.47, 0.31), vec3(0.76, 0.60, 0.39), vec3(0.88, 0.74, 0.50), vec3(0.95, 0.84, 0.62), vec3(0.99, 0.93, 0.76),
  vec3(0.47, 0.27, 0.23), vec3(0.61, 0.36, 0.27), vec3(0.75, 0.47, 0.32), vec3(0.85, 0.59, 0.41), vec3(0.93, 0.72, 0.53),
  vec3(0.36, 0.35, 0.30), vec3(0.46, 0.45, 0.36), vec3(0.57, 0.56, 0.44), vec3(0.68, 0.67, 0.53), vec3(0.79, 0.78, 0.64),
  vec3(0.32, 0.29, 0.32), vec3(0.43, 0.39, 0.40), vec3(0.55, 0.50, 0.49), vec3(0.68, 0.62, 0.59), vec3(0.81, 0.76, 0.71),
  vec3(0.56, 0.62, 0.76), vec3(0.70, 0.76, 0.87), vec3(0.83, 0.88, 0.95), vec3(0.93, 0.96, 0.99), vec3(1.0, 1.0, 1.0)
);

// The sea from the abyss to the shallows.
const int DEPTHS = 8;
const vec3 SEA[DEPTHS] = vec3[](
  vec3(0.135, 0.29, 0.43), vec3(0.155, 0.335, 0.475), vec3(0.18, 0.385, 0.52), vec3(0.21, 0.44, 0.565),
  vec3(0.24, 0.485, 0.595), vec3(0.285, 0.54, 0.625), vec3(0.36, 0.61, 0.655), vec3(0.5, 0.715, 0.695)
);

// The same, for the waters known for another colour (utils/Waters.ts).
const int WATERS = 4;
const vec3 WATER[WATERS * DEPTHS] = vec3[](
  // Clear, over white sand and reefs.
  vec3(0.105, 0.3, 0.49), vec3(0.11, 0.36, 0.55), vec3(0.12, 0.435, 0.61), vec3(0.14, 0.525, 0.665),
  vec3(0.185, 0.615, 0.7), vec3(0.28, 0.705, 0.735), vec3(0.43, 0.8, 0.765), vec3(0.64, 0.885, 0.81),
  // Brown with the mud of a river.
  vec3(0.23, 0.33, 0.38), vec3(0.27, 0.355, 0.385), vec3(0.315, 0.385, 0.38), vec3(0.365, 0.415, 0.375),
  vec3(0.415, 0.445, 0.375), vec3(0.465, 0.475, 0.385), vec3(0.525, 0.52, 0.42), vec3(0.6, 0.585, 0.48),
  // Green with life.
  vec3(0.135, 0.285, 0.36), vec3(0.155, 0.33, 0.385), vec3(0.185, 0.38, 0.405), vec3(0.225, 0.435, 0.42),
  vec3(0.275, 0.49, 0.44), vec3(0.34, 0.55, 0.465), vec3(0.425, 0.615, 0.5), vec3(0.54, 0.695, 0.56),
  // Dark: deep, cold or closed.
  vec3(0.095, 0.2, 0.31), vec3(0.11, 0.235, 0.345), vec3(0.13, 0.275, 0.38), vec3(0.155, 0.32, 0.415),
  vec3(0.185, 0.365, 0.445), vec3(0.23, 0.42, 0.485), vec3(0.3, 0.49, 0.53), vec3(0.42, 0.59, 0.59)
);

float dice(ivec2 p, int n) {
  uvec2 q = uvec2(p + 4096);
  uint h = q.x * 0x9E3779B1u + q.y * 0x85EBCA77u + uint(n) * 0xC2B2AE3Du;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) >> 8) / 16777216.0;
}

float cloud(vec2 p, int n) {
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dice(i, n), dice(i + ivec2(1, 0), n), f.x),
             mix(dice(i + ivec2(0, 1), n), dice(i + ivec2(1, 1), n), f.x), f.y);
}

// 0..1, the even grid of dots that pixel art shades with.
float sieve(ivec2 p) {
  const float grid[16] = float[](
    0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0,
    3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0
  );
  return (grid[(p.y & 3) * 4 + (p.x & 3)] + 0.5) / 16.0;
}

float tagAt(ivec2 t) {
  t = clamp(t, ivec2(0), textureSize(uTerrain, 0) - 1);
  return floor(texelFetch(uTerrain, t, 0).a * 255.0 + 0.5);
}

bool land(float tag) { return tag >= TAG_LAND; }

// Metres, more or less smooth.
float altitude(vec2 at) {
  if (uEarth > 0.5) {
    vec2 uv = at / vec2(textureSize(uTerrain, 0));
    return textureLod(uAltitude, uv, 0.0).r * 255.0 * 24.0;
  }
  float tag = tagAt(ivec2(floor(at)));
  return tag >= TAG_LAND && tag < TAG_BEACH ? (tag - TAG_LAND) * 130.0 : 0.0;
}

float slope(vec2 at, float reach) {
  float w = altitude(at - vec2(reach, 0.0)), e = altitude(at + vec2(reach, 0.0));
  float n = altitude(at - vec2(0.0, reach)), s = altitude(at + vec2(0.0, reach));
  return ((e - w) + (s - n)) / (2.0 * reach);
}

// Tiles it stands above the plain.
float lift(vec2 at) {
  return textureLod(uLift, at / vec2(textureSize(uTerrain, 0)), 0.0).r * float(TALL);
}

// Bands with a narrow edge of dots between them.
float edged(float dot_) { return 0.5 + (dot_ - 0.5) * 0.42; }

vec3 shades(int kind, float light, float dot_) {
  float at = clamp(light, 0.0, 1.0) * float(SHADES - 1);
  int shade = min(SHADES - 1, int(floor(at + edged(dot_))));
  return PAINT[kind * SHADES + shade];
}

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  vec2 size = vec2(textureSize(uTerrain, 0));
  vec2 at = vec2(t) + 0.5;
  vec2 uv = at / size;
  float tag = tagAt(t);
  float dot_ = sieve(t);
  float north = 90.3 - uv.y * 175.5;
  float away = abs(north);

  // Where nobody can go: the great ice, or nothing at all.
  bool barred = tag > 250.0;
  if (barred && (uEarth < 0.5 || texture(uLand, uv).a < 0.5)) {
    fragColor = vec4(texelFetch(uTerrain, t, 0).rgb, 1.0);
    return;
  }

  if (!land(tag)) {
    float shallow;
    float floor_ = 0.0;
    float off = tag >= TAG_SHORE ? 0.0 : tag - 32.0 + 1.0;
    if (uEarth > 0.5) {
      // The picture is blotched, the more the nearer to the poles, so that it
      // is read through a haze.
      float haze = mix(3.0, 13.0, smoothstep(35.0, 58.0, away));
      float deep = 0.0;
      vec2 stray = (vec2(dice(t, 21), dice(t, 22)) - 0.5) * 0.6 * haze;
      for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
          vec2 near = (at + stray + vec2(i, j) * 0.9 * haze) / size;
          deep += dot(texture(uSea, near).rgb, vec3(0.3, 0.5, 0.2)) / 9.0;
        }
      }
      // The ridges and trenches of the sea floor, faintly lit.
      vec2 px = 1.5 / size;
      float w = dot(texture(uSea, uv - px).rgb, vec3(0.333));
      float e = dot(texture(uSea, uv + px).rgb, vec3(0.333));
      floor_ = clamp((e - w) * 5.0, -1.0, 1.0) * smoothstep(62.0, 40.0, away);
      shallow = smoothstep(0.04, 0.46, deep) * 0.72;
    } else {
      shallow = 0.72 * exp2(-off / 9.0);
    }
    float shore = exp2(-off / 2.6);
    // Warm seas are clear and pale along the coast, cold ones are not.
    float warm = uEarth > 0.5 ? smoothstep(42.0, 18.0, away) : 0.6;
    shallow += shore * mix(0.12, 0.42, warm);
    // Reefs: small pale banks a little way off a warm coast.
    if (warm * shallow > 0.5 && off > 1.0) {
      float bank = cloud(at * 0.21, 3) * 0.75 + cloud(at * 0.03, 4) * 0.5;
      shallow += 0.2 * smoothstep(0.87, 0.97, bank);
    }
    // Clear, brown, green, dark: in ragged clouds, thinner far from the coast
    // for what comes from the land.
    vec4 waters = vec4(0.0);
    if (uEarth > 0.5) {
      vec2 drift = vec2(cloud(at * 0.035, 23), cloud(at * 0.035, 24)) - 0.5;
      drift += (vec2(cloud(at * 0.13, 25), cloud(at * 0.13, 26)) - 0.5) * 0.4;
      waters = texture(uWaters, (at + drift * 24.0) / size);
      float ragged = cloud(at * 0.06, 27) * 0.65 + cloud(at * 0.19, 28) * 0.35 - 0.5;
      waters = clamp(waters + ragged * vec4(0.5, 0.12, 0.5, 0.5) * waters * (1.6 - waters), 0.0, 1.0);
      waters.y *= min(1.0, 0.4 + 0.9 * exp2(-off / 18.0));
      // Sand shines through clear water, not through the other kinds.
      shallow += 0.14 * waters.x * smoothstep(0.3, 0.7, shallow);
      shallow = mix(shallow, 0.66, 0.7 * waters.y);
    }
    shallow += floor_ * 0.09 * (1.0 - waters.y) + (cloud(at * 0.019, 5) - 0.5) * 0.05;
    float step_ = clamp(shallow, 0.0, 1.0) * float(DEPTHS - 1);
    int depth = min(DEPTHS - 1, int(floor(step_ + 0.5 + (dot_ - 0.5) * 0.3)));
    vec3 c = SEA[depth];
    if (uEarth > 0.5) {
      // Grey and green towards the poles.
      c = mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))) * vec3(0.86, 1.02, 1.12), 0.4 * smoothstep(42.0, 70.0, away));
      for (int k = 0; k < WATERS; k++) {
        // Dark first, mud over everything, in steps with dots between them.
        int kind = k == 0 ? 3 : k == 1 ? 2 : k == 2 ? 0 : 1;
        float much = floor(waters[kind] * 4.0 + edged(dot_)) / 4.0;
        c = mix(c, WATER[kind * DEPTHS + depth], much);
      }
    }
    // The ice's edge is laid round the pole, as on the ball of the Earth.
    float lon = uv.x * 6.28318;
    vec2 cap = vec2(cos(lon), sin(lon)) * (90.0 - away) * 11.4;
    float cold = uEarth > 0.5
      ? clamp((away - 52.0) / 30.0 + (cloud(cap * 0.03, 6) - 0.5) * 0.22 + shore * 0.06, 0.0, 1.0)
      : 0.0;
    bool river = off < 3.0;
    for (int j = -5; j <= 5 && river; j++) {
      for (int i = -5; i <= 5; i++) {
        float n = tagAt(t + ivec2(i, j));
        if (n >= 35.0 && n < TAG_SHORE) { river = false; break; }
      }
    }
    if (river) c = mix(SEA[4], SEA[6], 0.35 + 0.4 * step(0.5, dot_));
    c = mix(texelFetch(uTerrain, t, 0).rgb, c * uTint[0], uShare.y);
    fragColor = vec4(c, (river ? 64.0 : 0.0) / 255.0 + floor(cold * 63.0 + 0.5) / 255.0);
    return;
  }

  // Something higher to the south may stand in front of this place: then that
  // is what shows here. Water is never hidden, so valleys keep their rivers.
  ivec2 place = t;
  for (int k = TALL; k > 0; k--) {
    if (lift(at + vec2(0.0, float(k))) < float(k)) continue;
    float front = tagAt(place + ivec2(0, k));
    if (!land(front)) break;
    t = place + ivec2(0, k);
    at = vec2(t) + 0.5;
    uv = at / size;
    tag = front;
    break;
  }

  float high = altitude(at);
  // What lies there, seen from space.
  int kind = GRASS, other = GRASS;
  float between = 0.0;
  float bright = 0.0;
  bool white = false;
  if (uEarth > 0.5) {
    vec3 seen = texture(uLand, uv).rgb;
    float lum = dot(seen, vec3(0.333));
    float hue = max(seen.r, max(seen.g, seen.b)) - min(seen.r, min(seen.g, seen.b));
    // January's snow, or a grey mix of snow and ground: look under it.
    white = lum > 0.42 && hue < 0.13;
    if (white) {
      kind = high > 2600.0 ? ROCK : away > 67.0 ? TUNDRA : away > 47.0 ? FOREST : ROCK;
      other = high > 1500.0 ? ROCK : TUNDRA;
      between = clamp(0.15 + smoothstep(56.0, 72.0, away) + (cloud(at * 0.07, 7) - 0.5), 0.0, 0.8);
      bright = (lum - 0.65) * 0.4;
    } else {
      float best = 9.0, next = 9.0;
      for (int i = 0; i < SNOW; i++) {
        vec3 d = seen - SEEN[i];
        float far = dot(d, d) + 0.8 * pow(length(normalize(seen + 0.02) - normalize(SEEN[i] + 0.02)), 2.0);
        if (far < best) { next = best; other = kind; best = far; kind = i; }
        else if (far < next) { next = far; other = i; }
      }
      between = 0.5 * smoothstep(0.35, 1.0, sqrt(best / max(next, 1e-5)));
      bright = (lum - dot(SEEN[kind], vec3(0.333))) * 1.6;
    }
  } else {
    float h = tag >= TAG_LAND && tag < TAG_BEACH ? tag - TAG_LAND : 0.0;
    float wood = cloud(at * 0.06, 8);
    kind = h > 19.0 ? ROCK : h > 9.0 ? STEPPE : wood > 0.6 ? FOREST : GRASS;
    other = kind;
  }
  // High up nothing grows.
  if (high > 3300.0 - 38.0 * away && kind != ROCK && dice(t, 11) < 0.75) kind = ROCK;
  if (tag == TAG_BEACH) {
    // The rim of the land: a beach, green banks along a desert river, or
    // bare rock where the land falls steeply into the sea.
    bool sea = false;
    for (int j = -3; j <= 3 && !sea; j += 3) {
      for (int i = -3; i <= 3; i += 3) {
        float n = tagAt(t + ivec2(i, j));
        if (!land(n) && n < TAG_SHORE && n >= 34.0) { sea = true; break; }
      }
    }
    float steep = abs(slope(at, 2.0));
    if (!sea) {
      if (kind == SAND || kind == STEPPE || kind == RED) kind = dice(t, 12) < 0.7 ? GRASS : FOREST;
    } else if (away > 60.0 || steep > 160.0) kind = ROCK;
    else if (dice(t / 3, 13) < 0.8) kind = SAND;
    other = kind;
  }
  if (between > edged(dot_)) kind = other;

  // Lit from the north west, twice over: the range, then its ridges.
  float wide = clamp(slope(at, 5.0) / 170.0, -1.0, 1.0);
  float fine = clamp(slope(at, 1.2) / 330.0, -1.0, 1.0);
  float rough = smoothstep(300.0, 1800.0, high);
  float light = 0.5 + bright + 0.34 * wide + 0.34 * fine;
  light += (dice(t, 14) - 0.5) * mix(0.1, 0.2, rough);
  light += (cloud(at * 0.09, 15) - 0.5) * 0.16;

  // What stands up has its own light: its slopes, its crests, and the shadow
  // of whatever is higher to the north west.
  float up = lift(at);
  float stands = smoothstep(0.6, 3.0, up);
  float dark = 0.0;
  if (up > 0.0 || lift(at - vec2(9.0, 8.0)) > 0.0) {
    float east = lift(at + vec2(1.5, 0.0)) - lift(at - vec2(1.5, 0.0));
    float south = lift(at + vec2(0.0, 1.5)) - lift(at - vec2(0.0, 1.5));
    float face = clamp((east + south * 1.25) * 0.25, -1.0, 1.0);
    light = mix(light, 0.52 + bright * 0.6 + 0.55 * face + (dice(t, 14) - 0.5) * 0.12, stands);
    for (int k = 1; k <= SHADOW; k++) {
      float over = lift(at - vec2(0.72, 0.62) * float(k)) - up - float(k) * 0.6;
      dark = max(dark, smoothstep(0.0, 1.6, over));
    }
    light = light * (1.0 + 0.22 * stands * face) - dark * 0.2;
  }
  if (up > 5.5 && kind != ROCK && kind != SAND && dice(t, 11) < 0.7) kind = ROCK;
  vec3 c = shades(kind, light, dot_);
  // Light and bluish: a dark patch of a country's own colour is its army.
  c *= mix(vec3(1.0), vec3(0.8, 0.86, 0.98), dark);
  if (up > 2.0 && lift(at - vec2(0.0, 1.5)) < up - 0.75) {
    // A crest: behind it the ground drops out of sight.
    c = mix(c, vec3(1.0, 0.98, 0.92), 0.35);
  }

  int ground = tag == TAG_BEACH ? 1 : tag < TAG_LAND + 10.0 ? 2 : tag < TAG_LAND + 20.0 ? 3 : 4;
  vec3 plain = texelFetch(uTerrain, place, 0).rgb * (0.7 + 0.6 * clamp(light, 0.0, 1.0));
  c = mix(plain, c * uTint[ground], barred ? 1.0 : uShare.x);
  float cold = barred ? 1.0 : 0.0;
  if (texelFetch(uBlasted, place, 0).r > 0.5) {
    // Where a bomb took everything, the scar stays.
    float ash = clamp(light * 0.7 + (cloud(at * 0.3, 16) - 0.5) * 0.5, 0.0, 1.0);
    c = mix(vec3(0.27, 0.235, 0.24), vec3(0.6, 0.545, 0.5), floor(ash * 5.0 + dot_) / 5.0);
  }
  if (uEarth > 0.5 && !barred) {
    cold = (away - 26.0) / 52.0 + high / 6200.0 + (white ? 0.05 : -0.05);
    cold += (cloud(at * 0.03, 17) - 0.5) * 0.05 + (dice(t, 18) - 0.5) * 0.03;
    cold += 0.06 * (wide + fine);
  }
  fragColor = vec4(c, (128.0 + floor(clamp(cold, 0.0, 1.0) * 125.0 + 0.5)) / 255.0);
}
