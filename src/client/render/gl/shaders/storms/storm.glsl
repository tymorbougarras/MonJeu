// What the storms' shaders share.

uniform vec2 uMiddle;     // of the storm, tiles, on a whole drawn pixel
uniform float uRadius;    // of what it touches, tiles
uniform vec2 uWay;        // the way it goes, unit
uniform float uPixel;     // side of a drawn pixel, tiles
uniform float uTime;      // seconds, twelve pictures in each
uniform float uStrength;  // 0..1: it gathers, then goes
uniform float uSeed;      // 0..1, its own
uniform float uDay;       // 1 day, 0 night
uniform sampler2D uNoise; // Noise.ts: soft, round heads, fine, one's own

in vec2 vAt;

#include_sieve

float hash(ivec2 p) {
  uvec2 q = uvec2(p + 65536);
  uint h = q.x * 0x9E3779B1u + q.y * 0x85EBCA77u;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) >> 8) / 16777216.0;
}

// Clouds, `at` in tiles, `size` tiles before they repeat. The picture's
// biggest cloud is a quarter of that.
vec4 stuff(vec2 at, float size) {
  return textureLod(uNoise, at / size + uSeed * vec2(3.7, 9.1), 0.0);
}

vec2 turned(vec2 p, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return vec2(p.x * c - p.y * s, p.x * s + p.y * c);
}

// The storms' own light: a little less at night, and never bright on dark.
vec3 lit(vec3 c) {
  return c * mix(vec3(0.42, 0.44, 0.54), vec3(1.0), uDay);
}
