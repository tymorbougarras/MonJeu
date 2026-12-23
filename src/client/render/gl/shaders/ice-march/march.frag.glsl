#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

// An army on the ice, from above. A soldier is two pixels: the helmet in the
// colour of its country, the body in the dark shade its armies have on land,
// and a shadow on the ice; the first of them carries the flag. They walk in
// loose rows and leave their tracks. Where the ice breaks under them they go
// through: a splash, a head that bobs, nothing.

uniform sampler2D uPalette; // RGBA32F: the colours of each country
uniform usampler2D uTiles;  // who owns each tile: nobody owns the water
uniform sampler2D uBroken;  // 1 where the ice is broken, a texel to CELL tiles
uniform bool uCracked;
uniform float uPixel;  // side of a drawn pixel, tiles
uniform float uOwner;
uniform vec2 uFrom;    // the bank they leave, tiles
uniform vec2 uWay;
uniform float uLong;
uniform float uHead;   // how far the first have walked, tiles
uniform float uShut;   // the same when the last left; under 0: still going
uniform float uSince;  // seconds since then
uniform bool uBroke;
uniform float uWide;   // half of the column, tiles
uniform float uCrowd;  // 0..1
uniform float uLeft;   // how much is left of their tracks, 0..1
uniform float uSeen;   // 0 from afar .. 1
uniform int uSeed;
uniform float uDay;    // 1 day, 0 night

in vec2 vWorld;
out vec4 fragColor;

const float ROW = 1.7;
const float FILE = 1.25;
const float FLIGHT = 5.0; // tiles a second

float dice(ivec2 p, int n) {
  uvec2 q = uvec2(p + 8192) * uvec2(1597334677u, 3812015801u);
  uint h = (q.x ^ q.y ^ uint(n + uSeed * 31) * 2798796415u) * 1597334677u;
  h ^= h >> 15;
  h *= 2246822519u;
  h ^= h >> 13;
  return float(h & 0xffffu) / 65535.0;
}

// They go round what they don't trust.
float bend(float s) {
  float middle = sin(3.14159 * clamp(s / uLong, 0.0, 1.0));
  return middle * 1.1 * sin(s * 0.55 + float(uSeed));
}

vec2 placeOf(float s, float t) {
  return uFrom + uWay * s + vec2(-uWay.y, uWay.x) * (t + bend(s));
}

bool owned(vec2 at) {
  return (texelFetch(uTiles, ivec2(at), 0).r & uint(OWNER_MASK)) != 0u;
}

bool open(vec2 at) {
  return uCracked && texelFetch(uBroken, ivec2(at) / CELL, 0).r > 0.5;
}

void main() {
  ivec2 p = ivec2(floor(vWorld / uPixel));
  vec2 here = (vec2(p) + 0.5) * uPixel;
  vec2 d = here - uFrom;
  float s = dot(d, uWay);
  float t = dot(d, vec2(-uWay.y, uWay.x)) - bend(s);
  if (dice(p, 21) > uSeen) discard;

  vec4 c = vec4(0.0);

  // Their tracks: the snow trodden down, darker in the middle.
  if (s > 0.0 && s < min(uLong, uHead) && !open(here) && !owned(here)) {
    float worn = 1.0 - abs(t) / (uWide + 0.4);
    // In files, as they walked.
    float lane = fract(t / FILE) - 0.45;
    float print = dice(p, 7) + 0.35 * abs(lane);
    if (print < worn * (0.45 + 0.3 * uCrowd) && dice(p, 8) < uLeft) {
      c = vec4(0.16, 0.2, 0.34, 0.34);
    }
  }

  // The soldiers whose pixel, shadow or splash this may be.
  int row = int(floor((s - uHead) / ROW));
  int file = int(floor(t / FILE));
  float runs = uBroke ? FLIGHT * uSince : 0.0;
  int reach = 2 + int(min(3.0, runs / ROW));
  vec3 land = texture(uPalette, vec2((uOwner + 0.5) / float(PALETTE_SIZE), 0.25)).rgb;
  vec3 body = land * 0.3 + vec3(0.02, 0.01, 0.05);
  vec3 helmet = mix(land, vec3(1.0, 0.97, 0.9), 0.3);
  int best = 0; // 1 shadow, 2 water thrown up, 3 body, 4 helmet, 5 flag
  for (int i = -reach; i <= reach && best < 3; i++) {
    for (int j = -2; j <= 2 && best < 3; j++) {
      ivec2 who = ivec2(row + i, file + j);
      if (who.x >= 0) continue;
      float walk = (float(who.x) + 0.8 * dice(who, 2)) * ROW;
      float along = walk + uHead;
      if (along < -0.6 || along > uLong + 0.8) continue;
      // The last had already left when it ended.
      if (uShut >= 0.0 && walk + uShut < -0.6) continue;
      float across = (float(who.y) + 0.1 + 0.8 * dice(who, 3)) * FILE;
      float edge = abs(across) / uWide;
      bool bearer = uLong > 4.0 && who == ivec2(-1, 0);
      if (!bearer) {
        if (edge > 0.65 + 0.35 * dice(who, 4)) continue;
        float thick = (0.6 + 0.35 * uCrowd) * (1.0 - 0.4 * edge);
        if (dice(who, 1) > thick) continue;
      }

      float sunk = -1.0;
      if (uBroke) {
        // Each has a moment before it gives way under them, and runs for it.
        float gives = 0.05 + 0.7 * dice(who, 5);
        float ran = FLIGHT * min(uSince, gives);
        float home = along < uLong * 0.5 ? -1.0 : 1.0;
        if (open(placeOf(along + home * ran, across))) {
          along += home * ran;
          sunk = uSince - gives;
        } else {
          along += home * runs;
          if (along < -0.6 || along > uLong + 0.8) continue;
        }
      }
      vec2 at = placeOf(along, across);
      ivec2 o = p - ivec2(floor(at / uPixel));
      if (abs(o.x) > 4 || abs(o.y) > 4) continue;
      // Only on the ice, and as they step on it or off it.
      if (along > 1.0 && along < uLong - 1.0 && owned(at)) continue;
      if (sunk < 0.0) {
        if (o == ivec2(0)) best = 3;
        else if (o == ivec2(0, -1)) best = 4;
        else if (bearer && o.x == 1 && o.y > -5 && o.y < 1) best = 3;
        else if (bearer && o.x > 1 && o.x < 4 && o.y > -5 && o.y < -2) best = 5;
        else if (o == ivec2(1, 0) || o == ivec2(1, 1)) best = max(best, 1);
      } else if (sunk < 0.4) {
        int far = abs(o.x) + abs(o.y);
        if (far == (sunk < 0.2 ? 1 : 2)) best = 2;
      } else if (sunk < 2.2) {
        // Up, under, up again, less and less.
        bool up = fract(sunk * 1.4 + dice(who, 6)) < 0.75 - sunk * 0.25;
        if (o == ivec2(0) && up) best = 4;
        else if (abs(o.x) == 1 && o.y == 0 && up) best = max(best, 2);
      }
    }
  }
  if (best == 1) c = vec4(0.12, 0.15, 0.3, 0.34);
  if (best == 2) c = vec4(0.9, 0.97, 1.0, 0.85);
  if (best == 3) c = vec4(body, 0.95);
  if (best == 4) c = vec4(helmet, 1.0);
  if (best == 5) c = vec4(land, 1.0);
  if (c.a == 0.0) discard;
  c.rgb *= mix(vec3(0.5, 0.5, 0.58), vec3(1.0), uDay);
  fragColor = c;
}
