// What the seasons' events lay on the ground (seasons/Soil.ts): for each cell
// of two by two tiles, what lies there and since when.

uniform sampler2D uLaid;  // RG8
uniform float uSecond;    // seconds of the game, 0..256

const int FLOOD = 1;
const int DRY = 2;
const int FIRE = 3;
const int GOING = 8;
const int SETTLED = 16;
const int KEPT = 32;

float hash(ivec2 p) {
  uvec2 q = uvec2(p + 65536);
  uint h = q.x * 0x9E3779B1u + q.y * 0x85EBCA77u;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) >> 8) / 16777216.0;
}

float cloud(vec2 p) {
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + ivec2(1, 0)), f.x),
             mix(hash(i + ivec2(0, 1)), hash(i + ivec2(1, 1)), f.x), f.y);
}

int kindAt(ivec2 cell, out float age, out bool going) {
  vec2 v = floor(texelFetch(uLaid, clamp(cell, ivec2(0), textureSize(uLaid, 0) - 1), 0).rg * 255.0 + 0.5);
  int byte_ = int(v.x);
  going = (byte_ & GOING) != 0;
  age = (byte_ & SETTLED) != 0 ? 999.0 : mod(uSecond - v.y, 256.0);
  // Laid in the second to come, for a moment.
  if (age > 250.0 && age < 256.0) age = 0.0;
  return byte_ & 7;
}

// 1 where a military bridge keeps its way out of the flood.
float keptAt(ivec2 cell) {
  int byte_ = int(texelFetch(uLaid, clamp(cell, ivec2(0), textureSize(uLaid, 0) - 1), 0).r * 255.0 + 0.5);
  return (byte_ & 7) == FLOOD && (byte_ & KEPT) != 0 ? 1.0 : 0.0;
}

// How much there is to burn on that cell: 0 bare grass, 1 thick wood.
float fuelAt(ivec2 cell) {
  float v = texelFetch(uLaid, clamp(cell, ivec2(0), textureSize(uLaid, 0) - 1), 0).r;
  return float(int(v * 255.0 + 0.5) >> 5) / 7.0;
}

const float UNBURNT = -99.0;

// Seconds since a fire came by a place, less than 0 before; 999 where it is out.
// It runs ahead in tongues down the wind, late where there is little to burn,
// and what it leaves has no edge that shows.
const vec2 WIND = vec2(0.86, -0.51);
float burntAt(vec2 at, out float fuel, out float left) {
  fuel = 0.0;
  left = 1.0;
  vec2 along = vec2(dot(at, WIND), dot(at, vec2(-WIND.y, WIND.x)));
  float tongue = cloud(along / vec2(11.0, 3.6) + 20.0);
  float fine = cloud(at / 2.1 + 60.0);
  vec2 bent = at + (vec2(tongue, fine) - 0.5) * 3.6;
  ivec2 cell = ivec2(floor(bent * 0.5));
  float age;
  bool going;
  if (kindAt(cell, age, going) != FIRE) return UNBURNT;
  fuel = fuelAt(cell);
  // Eaten from its edge on, where the wind changed its mind.
  float in_ = 0.0;
  float a;
  bool g;
  for (int i = 0; i < 4; i++) {
    ivec2 to = i == 0 ? ivec2(3, 1) : i == 1 ? ivec2(-1, 3) : i == 2 ? ivec2(-3, -1) : ivec2(1, -3);
    if (kindAt(cell + to, a, g) == FIRE) in_ += 0.25;
  }
  float eats = 0.62 * tongue + 0.38 * fine;
  if (in_ < 1.0 && eats > 0.3 + 0.45 * in_ + 0.15 * fuel) return UNBURNT;
  // Bare grass burns here and there only.
  if (fuel < 0.3 && eats > 0.42 + fuel) return UNBURNT;
  if (going) {
    left = 1.0 - clamp(age / float(COMES), 0.0, 1.0);
    return 999.0;
  }
  return age - 5.0 * tongue - 1.5 * fine - 2.0 * (1.0 - fuel);
}

// Where a front flares up, and where it only smoulders, 0..1.
float flaresAt(vec2 at) {
  return smoothstep(0.32, 0.6, cloud(at / 5.0 + 7.0));
}

float amountAt(ivec2 cell, int kind) {
  float age;
  bool going;
  if (kindAt(cell, age, going) != kind) return 0.0;
  float much = clamp(age / float(COMES), 0.0, 1.0);
  return going ? 1.0 - much : much;
}

// How much of `kind` there is, smooth from one cell to the next.
float smoothAt(vec2 at, int kind) {
  vec2 p = at * 0.5 - 0.5;
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  return mix(mix(amountAt(i, kind), amountAt(i + ivec2(1, 0), kind), f.x),
             mix(amountAt(i + ivec2(0, 1), kind), amountAt(i + ivec2(1, 1), kind), f.x), f.y);
}

// How much of the ground there a bridge keeps dry, smooth from cell to cell.
float wayAt(vec2 at) {
  vec2 p = at * 0.5 - 0.5;
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  return mix(mix(keptAt(i), keptAt(i + ivec2(1, 0)), f.x),
             mix(keptAt(i + ivec2(0, 1)), keptAt(i + ivec2(1, 1)), f.x), f.y);
}

float waterAt(vec2 at, vec2 to) {
  return smoothAt(to, FLOOD) + (cloud(at / 3.3) - 0.5) * 0.6 - 0.45;
}

// How deep a flood stands on a piece of land, as it is drawn: dry at 0.
float overLand(vec2 at) {
  // The water finds its own way: no edge of it runs straight, whatever the
  // cells. Three cells at the most (Soil.ts, STRAYS).
  vec2 to = at + (vec2(cloud(at / 7.0 + 11.0), cloud(at / 7.0 + 71.0)) - 0.5) * 9.0;
  // The way over a military bridge stays dry: no water strays over it, and it
  // has no straight edge either.
  vec2 bent = at + (vec2(cloud(at / 4.0 + 31.0), cloud(at / 4.0 + 57.0)) - 0.5) * 6.0;
  return waterAt(at, to) - 1.3 * max(wayAt(at), wayAt(bent));
}
