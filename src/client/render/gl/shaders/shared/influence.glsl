// What the countries are under (influence/InfluenceBoard.ts): one column a
// country, its small id. Row 0: its power is cut from .x to .y (seconds of
// the game), the outage starting from its capital .zw. Row 1: .x how far its
// furthest land is from there, tiles; .y .z mobilized from, to.
uniform sampler2D uInfluence;
uniform float uInfluenceNow; // seconds of the game; below zero: nobody is

/** Tiles from one district to the next. */
const float DISTRICT = 26.0;
// CUT_WAVE, seconds from the capital's lights going out to those of the
// borders, is written before this by withInfluence().

struct District {
  vec2 heart;
  float seed; // 0..1
  float edge; // tiles to the nearest neighbour
};

// Two numbers 0..1 for a square; in whole numbers, a sine is slow without a
// graphics card.
vec2 influenceDice(ivec2 c) {
  uvec2 q = uvec2(c + 65536);
  uint h = q.x * 0x9E3779B1u + q.y * 0x85EBCA77u;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  h ^= h >> 12;
  return vec2(float(h & 0xffffu), float(h >> 16)) / 65535.0;
}

District districtOf(vec2 at) {
  // Bent twice over, so that no edge runs straight.
  at += 5.0 * vec2(sin(at.y * 0.13 + at.x * 0.05), sin(at.x * 0.11 - at.y * 0.06));
  at += 1.7 * vec2(sin(at.y * 0.47 + at.x * 0.21), sin(at.x * 0.53 - at.y * 0.17));
  vec2 p = at / DISTRICT;
  ivec2 c = ivec2(floor(p));
  float d1 = 9.0, d2 = 9.0;
  District d = District(at, 0.0, 0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      ivec2 n = c + ivec2(x, y);
      vec2 dice = influenceDice(n);
      vec2 heart = vec2(n) + 0.02 + 0.96 * dice;
      // Some are large, some are small.
      float far = distance(p, heart) + 0.3 * fract(dice.x * 13.0 + dice.y * 5.0);
      if (far < d1) {
        d2 = d1;
        d1 = far;
        d.heart = heart * DISTRICT;
        d.seed = fract(dice.x * 7.0 + dice.y * 3.0);
      } else d2 = min(d2, far);
    }
  }
  d.edge = (d2 - d1) * 0.5 * DISTRICT;
  return d;
}

// Seconds since the district went dark and since its power came back; below
// zero, that is still to come.
vec2 cutTimes(vec4 cut, float reach, District d) {
  float late = min(1.0, distance(d.heart, cut.zw) / max(reach, 1.0)) * CUT_WAVE;
  return uInfluenceNow - cut.xy - late - 0.3 * d.seed;
}

// 0 lit, 1 dark: the lights stutter before they go out, and before they stay.
float cutLevel(vec2 since) {
  if (since.x < 0.0) return 0.0;
  if (since.y >= 0.0) {
    float t = since.y;
    return t < 0.1 ? 0.2 : t < 0.24 ? 1.0 : t < 0.36 ? 0.0 : t < 0.44 ? 0.7 : 0.0;
  }
  float t = since.x;
  return t < 0.08 ? 1.0 : t < 0.2 ? 0.2 : t < 0.3 ? 1.0 : t < 0.38 ? 0.4 : 1.0;
}
