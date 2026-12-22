// What the seasons' events lay on the ground (seasons/Soil.ts): for each cell
// of two by two tiles, what lies there and since when.

uniform sampler2D uLaid;  // RG8
uniform float uNow;       // seconds of the game, 0..256

const int FLOOD = 1;
const int DRY = 2;
const int FIRE = 3;
const int GOING = 8;
const int SETTLED = 16;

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
  age = (byte_ & SETTLED) != 0 ? 999.0 : mod(uNow - v.y, 256.0);
  // Laid in the second to come, for a moment.
  if (age > 250.0 && age < 256.0) age = 0.0;
  return byte_ & 7;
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
