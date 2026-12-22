#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

uniform usampler2D uTiles;
uniform usampler2D uTerrain;  // bit 7: land
uniform sampler2D uPaints;    // materials across, styles down
uniform float uNow;

#include_season

in vec2 vAt;
flat in vec4 vRect;
flat in int vKind;
flat in int vDress;
flat in float vWide;
flat in ivec2 vPaint;
flat in int vWild;
flat in uint vOwner;
flat in float vSeed;
flat in float vOpen;
out vec4 fragColor;

const int YARD = 0;
const int PLAZA = 1;
const int DOWN = 2;
const int UP = 3;
const int RUNWAY = 4;
const int PIER = 5;
const int FIELDS = 6;
const int WHEAT = 7;
const int ROWS = 8;
const int FOREST = 9;
const int RUBBLE = 10;
const int RUNWAY_UP = 11;
const int POND = 12;
const int BLOOM = 13;
// How flowers grow (Plan.ts, Bed).
const int BANDS = 1;
const int MEADOW = 2;

// 0..1, the same for the same quarter of a pixel. In whole numbers: there are
// dozens of these to a pixel, and a sine is slow without a graphics card.
float dice(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p * 4.0)) + 65536);
  uint h = q.x * 0x9E3779B1u + q.y * 0x85EBCA77u;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) >> 8) / 16777216.0;
}
float cloud(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dice(i), dice(i + vec2(1, 0)), f.x),
             mix(dice(i + vec2(0, 1)), dice(i + vec2(1, 1)), f.x), f.y);
}
vec3 paint(int m) {
  return texelFetch(uPaints, ivec2(m, vPaint.y), 0).rgb;
}
// Every other pixel, then every fourth: how pixel art fades.
float sieve(vec2 px) {
  vec2 q = mod(floor(px), 2.0);
  return q.x == q.y ? (q.x < 0.5 ? 0.2 : 0.4) : 0.8;
}

vec4 yard(vec2 px, float strong) {
  // Soft all round, never the same twice, with no edge that shows.
  vec2 q = (px - vRect.xy - vRect.zw * 0.5) / (vRect.zw * 0.5);
  float d = length(q) + (cloud(px * 0.19 + vSeed) - 0.5) * 0.7;
  float a = (1.0 - d) * 2.4;
  if (a < sieve(px)) discard;
  vec3 c = paint(vPaint.x);
  c *= 0.97 + 0.08 * step(0.72, dice(floor(px) + vSeed)) - 0.06 * step(0.8, cloud(px * 0.5));
  return vec4(c, strong * min(1.0, 0.65 + a * 0.4));
}

vec4 street(vec2 px, float blur) {
  // From corner to corner of the rectangle, 4 pixels in.
  vec2 a = vKind == DOWN ? vRect.xy + 4.0 : vec2(vRect.x + 4.0, vRect.y + vRect.w - 4.0);
  vec2 b = vKind == DOWN ? vRect.xy + vRect.zw - 4.0 : vec2(vRect.x + vRect.z - 4.0, vRect.y + 4.0);
  vec2 ab = b - a;
  float len = max(length(ab), 0.01);
  float t = clamp(dot(px - a, ab) / (len * len), 0.0, 1.0);
  float d = distance(px, a + ab * t);
  float half_ = max(vWide * 0.5, 0.72);
  float in_ = blur > 0.8 ? clamp((half_ - d) / blur + 0.5, 0.0, 1.0) : step(d, half_);
  vec3 c = paint(vPaint.x);
  if (vDress == 2) {
    // A canal between its quays.
    float quay = half_ + 1.0;
    float all = blur > 0.8 ? clamp((quay - d) / blur + 0.5, 0.0, 1.0) : step(d, quay);
    if (all <= 0.0) discard;
    float glint = step(0.86, dice(floor(px * vec2(0.5, 1.0))));
    return vec4(mix(paint(M_STONE) * 0.9, c + glint * 0.14, in_), all);
  }
  if (in_ <= 0.0) discard;
  if (vDress == 3) {
    // Two ruts and the grass between them.
    float rut = step(0.55, d);
    return vec4(c * (0.86 + 0.06 * dice(floor(px))), in_ * mix(0.35, 0.85, rut));
  }
  c *= 0.96 + 0.06 * dice(floor(px));
  if (vDress == 1 && d < 0.6 && mod(floor(t * len + vSeed), 6.0) < 3.0) {
    c = mix(c, vec3(1.0, 0.95, 0.82), 0.7);
  }
  return vec4(c, in_ * (vWide > 1.5 ? 0.9 : 0.75));
}

vec4 plaza(vec2 px) {
  vec2 q = (px - vRect.xy - vRect.zw * 0.5) / (vRect.zw * 0.5);
  float d = pow(pow(abs(q.x), 3.0) + pow(abs(q.y), 3.0), 1.0 / 3.0);
  if (d + (cloud(px * 0.4 + vSeed) - 0.5) * 0.16 > 1.0) discard;
  vec3 c = paint(vPaint.x);
  vec2 slab = mod(floor(px), 4.0);
  c *= 1.03 - 0.05 * step(slab.x * slab.y, 0.5) - 0.12 * step(0.9, d);
  return vec4(c, 0.85);
}

vec4 rubble(vec2 px) {
  vec4 c = yard(px, 0.75);
  float h = dice(floor(px) + vSeed);
  c.rgb = mix(c.rgb * 0.62, vec3(0.2, 0.16, 0.18), step(0.55, h));
  if (h > 0.9) c.rgb = vec3(0.66, 0.6, 0.56);
  return c;
}

// From corner to corner of the rectangle, 6 pixels in.
vec4 runway(vec2 px, float blur) {
  bool falls = vKind == RUNWAY;
  vec2 a = falls ? vRect.xy + 6.0 : vec2(vRect.x + 6.0, vRect.y + vRect.w - 6.0);
  vec2 b = falls ? vRect.xy + vRect.zw - 6.0 : vec2(vRect.x + vRect.z - 6.0, vRect.y + 6.0);
  float len = length(b - a);
  vec2 u = (b - a) / len;
  float along = dot(px - a, u);
  float side = dot(px - a, vec2(-u.y, u.x));
  float end = min(along, len - along);
  float d = max(abs(side) - vWide * 0.5, -end);
  float in_ = blur > 0.8 ? clamp(0.5 - d / blur, 0.0, 1.0) : step(d, 0.0);
  if (in_ <= 0.0) discard;
  vec3 c = paint(vPaint.x) * (0.8 + 0.05 * dice(floor(px)));
  if (d > -1.0) return vec4(c * 0.84, in_);
  bool white = end > 2.0 && end < 6.0 ? mod(floor(side + 16.0), 2.0) < 1.0
             : abs(side) < 0.6 && end > 9.0 && mod(floor(along), 7.0) < 4.0;
  if (white) c = vec3(0.97, 0.95, 0.9);
  return vec4(c, in_);
}

vec4 pier(vec2 px) {
  vec2 at = px - vRect.xy;
  bool across = vRect.z > vRect.w;
  float along = across ? at.x : at.y;
  vec2 to = min(at, vRect.zw - at);
  vec3 c = paint(vPaint.x);
  c *= mod(floor(along), 3.0) < 1.0 ? 0.8 : 1.0;
  if (min(to.x, to.y) < 1.0) c *= 0.74;
  return vec4(c, 1.0);
}

// Whether a piece of land belongs to the farm this is drawn for: the land
// is cut in pieces that stay where they are whichever farm that is, and a farm
// has all those whose middle is near enough. Its edge is never a circle.
bool worked(vec2 heart, vec2 mine) {
  vec2 off = (heart - vRect.xy - vRect.zw * 0.5) / (vRect.z * 0.5 - float(HEM));
  return length(off) + (dice(mine + 7.0) - 0.5) * 0.4 < 0.84;
}

// The nearest of the jittered middles round `p`, and how far the edge is.
vec4 nearest(vec2 p, bool strips) {
  vec2 cell = floor(p);
  float first = 9.0, second = 9.0;
  vec2 mine = vec2(0.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 c = cell + vec2(i, j);
      vec2 q = p - c - 0.2 - 0.6 * vec2(dice(c), dice(c + 41.7));
      float d = strips ? abs(q.x) * 0.8 + abs(q.y) : length(q);
      if (d < first) { second = first; first = d; mine = c; }
      else if (d < second) second = d;
    }
  }
  return vec4(mine, first, second - first);
}
vec2 middleOf(vec2 cell) {
  return cell + 0.2 + 0.6 * vec2(dice(cell), dice(cell + 41.7));
}

// Whether a tree grows there, in a wood of many glades. `sides` says which of
// the eight round this one are woods too: the trees thin out where all of them
// together are too far, and each glade draws those it is the nearest of.
bool wooded(vec2 p, int sides, float chance) {
  vec2 wide = vec2(cloud(p * 0.014), cloud(p * 0.014 + 57.0)) - 0.5;
  vec2 fine = vec2(cloud(p * 0.045), cloud(p * 0.045 + 33.0)) - 0.5;
  vec2 q = (p + 60.0 * wide + 18.0 * fine - vRect.xy - vRect.zw * 0.5) / float(GLADE * PX);
  float mine = dot(q, q);
  if (mine > 0.7) return false;
  float shade = 0.0;
  int side = 0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      bool here = i == 0 && j == 0;
      if (!here && ((sides >> side++) & 1) == 0) continue;
      vec2 to = q - vec2(i, j);
      float d = dot(to, to);
      if (d < mine) return false;
      float k = max(0.0, 1.0 - d);
      shade += k * k;
    }
  }
  // Ragged at the edge, with deep bays: the glades it stands on never show.
  float bay = smoothstep(0.42, 0.85, cloud(p * 0.015 + 90.0));
  float edge = 0.23 + 0.5 * cloud(p * 0.045 + 21.0) + 0.24 * (chance - 0.5);
  if (shade < edge + 0.75 * bay) return false;
  // Clearings.
  return cloud(p * 0.024 + 5.0) + 0.3 * (chance - 0.5) > 0.17;
}

// The crowns of a wood seen from above, lit from the north west.
vec4 forest(vec2 px, float blur) {
  // From afar a wood is one soft patch: its trees would only sparkle.
  float far = smoothstep(1.1, 2.4, blur);
  vec4 n = far < 1.0 ? nearest(px / 5.5, false) : vec4(floor(px / 5.5), 0.0, 0.0);
  vec2 heart = middleOf(n.xy);
  float kind = dice(n.xy + 13.0);
  bool gap = n.z > 0.62 || kind < 0.12;
  if (gap && far <= 0.0) discard;
  vec2 at = heart * 5.5;
  if (vDress == 1) {
    if (!wooded(at, vPaint.x + int(vWide) * 64, kind)) discard;
  } else {
    vec2 off = (at - vRect.xy - vRect.zw * 0.5) / (vRect.zw * 0.5 - float(HEM));
    if (length(off) + 0.9 * (cloud(at * 0.07 + 3.0) - 0.5) + 0.3 * (kind - 0.5) > 0.9) discard;
  }
  vec2 q = px / 5.5 - heart;
  float light = 0.5 - q.x * 0.55 - q.y * 0.65;
  vec3 c = paint(kind < 0.6 ? M_LEAF2 : M_LEAF);
  float north = northOf(at.y / float(PX));
  float snow = snowAt(ivec2(floor(at / float(PX))));
  if (dice(n.xy + 71.0) < turningAt(north) * 0.85) {
    float l = dot(c, vec3(0.3, 0.55, 0.15)) * 1.7;
    c = l * (kind < 0.45 ? vec3(1.25, 0.72, 0.28) : kind < 0.75 ? vec3(1.3, 0.98, 0.34) : vec3(1.12, 0.46, 0.3));
  }
  // Snow on the crowns, the dark of the wood under it.
  c = mix(c, vec3(0.9, 0.95, 1.0), snow * (light > 0.4 ? 0.62 : 0.3));
  // Half seen through: whose land it is must still show.
  c *= light > 0.72 ? 1.2 : light > 0.4 ? 1.0 : 0.7;
  vec3 all = mix(paint(M_LEAF2), paint(M_LEAF), 0.45) * 0.95;
  all = mix(all, vec3(0.74, 0.5, 0.24), turningAt(north) * 0.6);
  all = mix(all, vec3(0.8, 0.87, 0.93), snow * 0.5);
  return vec4(mix(c, all, far * 0.8), mix(gap ? 0.0 : 0.66, 0.54, far));
}

// Still water in a rim of sand, never round.
vec4 pond(vec2 px) {
  vec2 q = (px - vRect.xy - vRect.zw * 0.5) / (vRect.zw * 0.5);
  float d = length(q) + (cloud(px * 0.13 + vSeed) - 0.5) * 0.55;
  if (d > 1.0 || (d > 0.93 && sieve(px) > 0.5)) discard;
  if (d > 0.8) return vec4(paint(M_FLAT), 0.8);
  vec3 c = paint(M_WATER) * (d > 0.7 ? 1.1 : 0.94);
  float glint = step(0.88, dice(floor(px * vec2(0.34, 1.0) + vec2(floor(uNow * 1.4), 0.0))));
  return vec4(c + glint * 0.16, 0.95);
}

// What time of its own year a piece of land is at, 0 in January: half a year
// later in the south, and never quite when the next one is. Near the equator
// each has its own. Below 0 in a game without seasons.
float monthOf(vec2 mine, vec2 heart) {
  if (uForever < 0.0) return -1.0;
  float north = northOf(heart.y / float(PX));
  float own = dice(mine + 53.0);
  if (abs(north) < 15.0) return fract(uSeason + own);
  return fract(uSeason + (north > 0.0 ? 0.0 : 0.5) + (own - 0.5) * 0.08);
}

// From one colour to the next, pixel by pixel.
vec3 turns(vec3 from, vec3 to, float t, vec2 px) {
  return mix(from, to, clamp(floor(t * 4.0 + dice(floor(px) + 5.0)) / 4.0, 0.0, 1.0));
}

// Wheat and its like: green in spring, gold in summer, mown from one side to
// the other in August and September, then stubble, ploughed land and shoots.
vec3 cereal(vec2 px, vec2 mine, vec2 heart, float size, float kind, float furrow, float blur) {
  vec3 ripe = mix(paint(M_CROP), paint(M_HAY), step(0.55, kind)) * (0.94 + 0.1 * furrow);
  float when = monthOf(mine, heart);
  if (when < 0.0) return ripe;
  vec3 green = mix(paint(M_GRASS), paint(M_LEAF), 0.4) * (0.94 + 0.1 * furrow);
  vec3 bare = paint(M_SOIL) * (0.88 + 0.14 * furrow);
  vec3 shoots = mix(bare, green, 0.45);
  // Stubble: paler than what stood there.
  vec3 cut = mix(mix(paint(M_HAY), paint(M_SOIL), 0.4), vec3(0.8, 0.76, 0.66), 0.35) * (0.88 + 0.16 * furrow);
  if (when < 0.32) return turns(shoots, green, smoothstep(0.16, 0.32, when), px);
  if (when > 0.72) {
    if (when < 0.8) return turns(cut, bare, smoothstep(0.75, 0.8, when), px);
    return turns(bare, shoots, smoothstep(0.84, 0.94, when), px);
  }
  float side = kind * 43.0;
  float along = dot(px - heart, vec2(cos(side), sin(side))) / size + 0.5;
  if (along < smoothstep(0.62, 0.72, when) * 1.6 - 0.3) {
    // A few bales wait on it.
    if (blur < 0.8 && dice(floor(px * vec2(0.34, 0.5)) + 23.0) > 0.93) return paint(M_HAY);
    return cut;
  }
  return turns(green, ripe, smoothstep(0.44, 0.56, when), px);
}

// Colza, tulips, lavender: whatever flowers there, in rows. It does for some
// weeks a year only, a field a little before the next one; the rest of it, the
// ground looks like what else is done there.
vec4 flowers(vec2 px, float blur) {
  vec4 n = nearest(px / 20.0, true);
  vec2 heart = middleOf(n.xy) * 20.0;
  if (!worked(heart, n.xy) || n.w * 20.0 < 1.2) discard;
  float kind = dice(n.xy + 13.0);
  float way = vDress == BANDS ? 0.0 : dice(vec2(vSeed)) * 3.14159;
  float across = dot(px, vec2(cos(way), sin(way)));
  // Tulips come in bands of every colour.
  vec3 bloom = paint(M_BLOOM), c = bloom;
  if (vDress == BANDS) {
    float band = mod(floor(across / 4.0) + floor(kind * 7.0), 4.0);
    c = band < 1.0 ? c : band < 2.0 ? paint(M_HAZARD) : band < 3.0 ? paint(M_WHITE) : paint(M_RED);
  }
  // What stands between the rows.
  vec3 bed = paint(M_LEAF) * 0.95;
  float when = monthOf(n.xy, heart);
  if (when >= 0.0) {
    // Lavender is a bush: it flowers in summer, and stays.
    bool bush = bloom.b > bloom.r;
    float spring = bush ? when - 0.2 : when;
    vec3 green = mix(paint(M_GRASS), paint(M_LEAF), bush ? 0.9 : 0.5);
    vec3 soil = paint(M_SOIL), idle = green;
    if (bush) idle = mix(green, vec3(0.62, 0.66, 0.6), 0.35);
    else if (vDress != MEADOW) {
      // Cut early in summer, ploughed in autumn, sown again before the frost.
      vec3 cut = vDress == BANDS ? soil : mix(mix(paint(M_HAY), soil, 0.4), vec3(0.8, 0.76, 0.66), 0.35);
      vec3 shoots = mix(soil, green, 0.45);
      idle = when < 0.25 ? turns(shoots, green, smoothstep(0.12, 0.22, when), px)
        : when < 0.6 ? turns(green, cut, smoothstep(0.46, 0.5, when), px)
        : when < 0.8 ? turns(cut, soil * 0.94, smoothstep(0.66, 0.74, when), px)
        : turns(soil * 0.94, shoots, smoothstep(0.86, 0.96, when), px);
      if (when > 0.48 || when < 0.16) bed = mix(idle, soil, 0.5);
    }
    c = turns(idle, c, smoothstep(0.23, 0.27, spring) * smoothstep(0.44, 0.4, spring), px);
  }
  float row = blur > 0.8 ? 0.66 : step(mod(floor(across), 4.0), 2.5);
  c *= 0.92 + 0.2 * step(0.6, dice(floor(px)));
  return vec4(mix(bed, c, row * 0.85), 0.62);
}

vec4 field(vec2 px, float blur) {
  bool paddy = vDress == 1, round_ = vDress == 2, square = vDress == 3;
  float size = round_ ? 27.0 : paddy ? 17.0 : square ? 24.0 : 26.0;
  vec2 mine, heart;
  float edge;
  if (round_ || square) {
    // Along straight lines, two of the small ones for some of the big.
    vec2 p = px / size;
    mine = floor(p);
    vec2 q = fract(p) - 0.5;
    heart = (mine + 0.5) * size;
    float cut = dice(mine + 3.0);
    if (square && cut < 0.5) {
      float half_ = cut < 0.25 ? q.x : q.y;
      mine += half_ < 0.0 ? 0.25 : 0.5;
      edge = min(0.5 - max(abs(q.x), abs(q.y)), abs(half_)) * size;
    } else {
      edge = (round_ ? 0.46 - length(q) : 0.5 - max(abs(q.x), abs(q.y))) * size;
    }
  } else {
    // Dikes wind along the slope, hedges don't.
    vec2 bent = paddy ? px + 7.0 * (vec2(cloud(px * 0.07), cloud(px * 0.07 + 31.0)) - 0.5) : px;
    vec4 n = nearest(bent / size, true);
    mine = n.xy;
    heart = middleOf(mine) * size;
    edge = n.w * size;
  }
  if (!worked(heart, mine)) discard;
  float kind = dice(mine + 13.0);
  float way = square ? (kind < 0.5 ? 0.0 : 1.5708) : dice(mine + 29.0) * 3.14159;
  float across = dot(px, vec2(cos(way), sin(way)));
  float furrow = blur > 0.8 ? 0.5 : step(1.5, mod(floor(across), 3.0));
  if (round_) {
    // Between the circles, the dry land.
    if (edge < 0.0) discard;
    vec2 q = px - heart;
    float arm = kind * 6.283;
    furrow = blur > 0.8 ? 0.5 : step(1.5, mod(floor(length(q)), 3.0));
    if (blur < 0.8 && abs(dot(q, vec2(sin(arm), -cos(arm)))) < 0.6 && dot(q, vec2(cos(arm), sin(arm))) > 0.0) {
      return vec4(paint(M_WHITE), 0.75);
    }
  } else if (square) {
    if (edge < 0.8) return vec4(paint(M_SOIL), 0.5);
  } else if (edge < 1.4) {
    if (paddy) return vec4(mix(paint(M_GRASS), paint(M_SOIL), 0.35), 0.62);
    // A hedge, with gaps.
    if (dice(floor(px * 0.5)) < 0.35) discard;
    return vec4(paint(M_LEAF2) * 1.05, 0.7);
  }
  vec3 c;
  float a = 0.55;
  if (vKind == WHEAT) {
    c = cereal(px, mine, heart, size, kind, furrow, blur);
  } else if (vKind == ROWS) {
    // Bushes in rows on bare earth.
    float bush = blur > 0.8 ? 0.7 : step(1.5, mod(floor(across), 4.0)) * step(0.25, dice(floor(px)));
    c = mix(paint(M_SOIL), paint(kind < 0.5 ? M_LEAF : M_LEAF2), bush);
  } else if (paddy && kind < 0.62) {
    // The sky in the water, and young rice in lines.
    float rice = blur > 0.8 ? 0.3 : step(1.5, mod(floor(across), 3.0)) * step(0.3, dice(floor(px)));
    float sky = step(0.74, cloud(px * vec2(0.12, 0.3) + 9.0));
    // It thickens and turns to gold, then the water comes back between it.
    float when = monthOf(mine, heart);
    float gold = when < 0.0 ? 0.0 : smoothstep(0.52, 0.66, when) * smoothstep(0.84, 0.7, when);
    float thick = mix(rice * (kind < 0.3 ? 0.85 : 0.4), 0.7 + 0.25 * rice, gold);
    vec3 stalks = turns(paint(M_LEAF), paint(M_CROP) * 0.97, gold * 0.9, px);
    c = mix(mix(paint(M_WATER), vec3(1.0), 0.18 + 0.3 * sky), stalks, thick);
    a = 0.6;
  } else if (kind < 0.3) {
    c = cereal(px, mine, heart, size, 0.0, furrow, blur);
  } else if (kind < 0.5) {
    c = paint(M_SOIL) * (0.88 + 0.14 * furrow);
  } else if (kind < 0.8) {
    c = mix(paint(M_GRASS), paint(M_LEAF), 0.45) * (0.94 + 0.1 * furrow);
  } else {
    c = paint(M_GRASS) * (1.0 + 0.05 * dice(floor(px)));
    a = 0.45;
  }
  return vec4(c, a);
}

void main() {
  float blur = max(fwidth(vAt.x), fwidth(vAt.y));
  vec2 px = blur > 0.8 ? vAt : floor(vAt) + 0.5;
  ivec2 t = ivec2(floor(px / float(PX)));
  uint owner = texelFetch(uTiles, t, 0).r & uint(OWNER_MASK);
  if (vKind != PIER) {
    if (vOwner != 0u && owner != vOwner) discard;
    // On nobody's land there is only what nobody made.
    if (owner == 0u && (vWild == 0 || texelFetch(uTerrain, t, 0).r < 128u)) discard;
  }
  vec4 c;
  if (vKind == YARD) c = yard(px, 0.5);
  else if (vKind == PLAZA) c = plaza(px);
  else if (vKind == DOWN || vKind == UP) c = street(px, blur);
  else if (vKind == RUNWAY || vKind == RUNWAY_UP) c = runway(px, blur);
  else if (vKind == PIER) c = pier(px);
  else if (vKind == RUBBLE) c = rubble(px);
  else if (vKind == FOREST) c = forest(px, blur);
  else if (vKind == POND) c = pond(px);
  else if (vKind == BLOOM) c = flowers(px, blur);
  else c = field(px, blur);
  if (vKind == FIELDS || vKind == WHEAT || vKind == ROWS || vKind == BLOOM || vKind == YARD) {
    c.rgb = mix(c.rgb, vec3(0.88, 0.93, 0.98), 0.72 * snowAt(ivec2(floor(px / float(PX)))));
  }
  fragColor = vec4(c.rgb, c.a * vOpen);
}
