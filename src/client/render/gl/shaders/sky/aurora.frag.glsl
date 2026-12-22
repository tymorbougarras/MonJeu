#version 300 es
precision highp float;

// Three curtains that hang one beside the other, each with its own slant, so
// that the whole looks folded and torn. Each stands on a ragged hem and goes
// up in uneven rays, through green and teal to violet, in steps of the map's
// own pixels. Thin: the land shows through.

uniform float uPixel;
uniform float uTall;
uniform float uTime;

flat in vec4 vPlace;
flat in float vPower;
in vec2 vAt;
out vec4 fragColor;

const vec3 HEM = vec3(0.878, 1.000, 0.918);
const vec3 GREEN = vec3(0.561, 0.929, 0.706);
const vec3 LEAF = vec3(0.290, 0.784, 0.588);
const vec3 TEAL = vec3(0.235, 0.565, 0.659);
const vec3 VIOLET = vec3(0.424, 0.353, 0.663);
const float MOST = 0.3;

#include_sieve

float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

float slow(float x) {
  float i = floor(x);
  float f = x - i;
  return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f));
}

// How bright the n-th is there, and how high up its rays: 0 the hem, 1 the tips.
vec2 curtain(vec2 at, float n) {
  float die = vPlace.w + n * 7.3;
  float t = uTime * 0.1;
  float half_ = vPlace.z * (0.34 + 0.16 * hash(die));
  float x = at.x - (n - 1.0) * vPlace.z * 0.56 - (hash(die + 1.0) - 0.5) * vPlace.z * 0.16;
  float along = x / half_;
  if (abs(along) > 1.0) return vec2(0.0);
  float col = floor(at.x / uPixel);
  // The slant of a fold, the slow swell of the cloth, a ragged edge.
  float hem = uTall * (0.42 + (hash(die + 2.0) - 0.5) * 0.5)
    + along * uTall * (hash(die + 3.0) - 0.5) * 1.1
    + sin(along * 2.6 + t + die) * uTall * 0.14
    + (hash(col + floor(die)) - 0.5) * uPixel * 3.4;
  float rays = 0.4 * slow(col * 0.55 + t * 1.5 + die) + 0.6 * slow(x * 0.075 - t * 1.3 + die * 3.0);
  float high = uTall * (0.16 + 1.1 * rays * rays + 0.12 * hash(col * 1.7 + die));
  float up = (hem - at.y) / high;
  if (up < 0.0 || up > 1.0) return vec2(0.0);
  float ends = min(1.0, (1.0 - abs(along)) * 3.2);
  return vec2((1.0 - up * 0.75) * (0.3 + 0.8 * rays) * ends, up);
}

void main() {
  ivec2 q = ivec2(floor(vAt / uPixel));
  vec2 at = (vec2(q) + 0.5) * uPixel;
  vec2 it = curtain(at, 0.0);
  for (float n = 1.0; n < 3.0; n++) {
    vec2 other = curtain(at, n);
    if (other.x > it.x) it = other;
  }
  float lit = floor(min(1.0, it.x * 1.3) * 4.0 + sieve(q)) / 4.0;
  if (lit <= 0.0) discard;
  float up = it.y * 4.6 + (sieve(q.yx) - 0.5) * 0.9;
  vec3 c = up < 0.35 ? HEM : up < 1.5 ? GREEN : up < 2.6 ? LEAF : up < 3.7 ? TEAL : VIOLET;
  fragColor = vec4(c, lit * MOST * vPower);
}
