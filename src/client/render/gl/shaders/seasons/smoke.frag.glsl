#version 300 es
precision highp float;
precision highp int;

// The smoke of the woods on fire: banks that roll away with the wind, over
// all that stands and under all that moves.

uniform float uPixel;  // side of a drawn pixel, tiles
uniform float uTime;   // seconds, stands still with the motions off

#include_ramp
#include_sieve
#include_laid

in vec2 vTile;
flat in float vDay;
out vec4 fragColor;

const vec2 WIND = vec2(0.86, -0.51);
const int LOOKS = 7;

// How much smoke comes from there: all of it in flames, less and less after.
float smokes(vec2 at) {
  float age;
  bool going;
  if (kindAt(ivec2(floor(at * 0.5)), age, going) != FIRE || going) return 0.0;
  return age < float(BURNS) ? smoothstep(0.0, 2.0, age) : 0.4 * smoothstep(float(SMOKES), float(BURNS), age);
}

void main() {
  ivec2 q = ivec2(floor(vTile / uPixel));
  vec2 at = (vec2(q) + 0.5) * uPixel;
  // Up the wind, what burns there.
  float thick = 0.0;
  float near = 0.0;
  float side = (cloud(at / 6.0 + 11.0) - 0.5) * 4.0;
  for (int i = 0; i < LOOKS; i++) {
    float far = 0.5 + float(i) * float(SMOKE_REACH) / float(LOOKS);
    float s = smokes(at - WIND * far + vec2(0.51, 0.86) * side * far / 12.0);
    thick += s * (1.0 - far / float(SMOKE_REACH + 4)) * 0.42;
    if (i < 2) near += s * 0.5;
  }
  if (thick <= 0.0) discard;
  // It rolls, twelve pictures a second.
  float t = floor(uTime * 12.0) / 12.0;
  vec2 drift = at - WIND * t * 2.6;
  float roll = cloud(drift / 5.5) * 0.62 + cloud(drift / 2.3 + vec2(0.0, t * 0.35)) * 0.38;
  float v = min(thick, 1.0) * 0.9 + (roll - 0.5) * 1.5 - 0.22;
  float level = floor(clamp(v, 0.0, 1.0) * 4.0 + sieve(q) * 0.9) / 4.0;
  if (level <= 0.0) discard;
  // Lit from the upper left, red under the thickest where it is young.
  float lit = roll - (cloud((drift + 1.4) / 5.5) * 0.62 + cloud((drift + 1.4) / 2.3 + vec2(0.0, t * 0.35)) * 0.38);
  vec3 c = smokeStep(clamp(0.3 - lit * 1.1 + 0.12 * level, 0.0, 0.55));
  c *= mix(vec3(0.5, 0.48, 0.55), vec3(1.0), vDay);
  if (near > 0.45 && sieve(q + 1) < 0.35 * near) c = mix(c, fireStep(0.5), 0.45);
  fragColor = vec4(c, 0.56 * level);
}
