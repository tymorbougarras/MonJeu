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

const int LOOKS = 6;

// How much smoke comes from there: from where it flares up, then a wisp.
float smokes(vec2 at) {
  float fuel, left;
  float since = burntAt(at, fuel, left);
  if (since < 0.0) return 0.0;
  float front = smoothstep(0.0, 1.0, since) * smoothstep(float(BURNS) + 3.0, 2.0, since) * flaresAt(at);
  return max(front, 0.16 * smoothstep(float(SMOKES), float(BURNS), since)) * (0.3 + 0.7 * fuel);
}

float puffs(vec2 at, float t) {
  return cloud(at / 4.6) * 0.66 + cloud(at / 2.0 + vec2(0.0, t * 0.35)) * 0.34;
}

void main() {
  ivec2 q = ivec2(floor(vTile / uPixel));
  vec2 at = (vec2(q) + 0.5) * uPixel;
  // Up the wind, what burns there.
  float thick = 0.0;
  float far_ = 0.0;
  float side = (cloud(at / 6.0 + 11.0) - 0.5) * 5.0;
  for (int i = 0; i < LOOKS; i++) {
    float far = 1.5 + float(i) * float(SMOKE_REACH) / float(LOOKS);
    float s = smokes(at - WIND * far + vec2(0.51, 0.86) * side * far / 12.0) * (1.0 - far / float(SMOKE_REACH + 3));
    thick += s;
    far_ += s * far;
  }
  if (thick <= 0.02) discard;
  far_ /= thick * float(SMOKE_REACH);
  // It rolls away in puffs, twelve pictures a second.
  float t = floor(uTime * 12.0) / 12.0;
  vec2 drift = at - WIND * t * 2.4;
  float roll = puffs(drift, t);
  float v = min(thick * 0.9, 1.0) * 0.95 + (roll - 0.5) * 1.7 - 0.36;
  // Whole or not at all, and sieved where it frays: never a blur.
  if (v < 0.34 * sieve(q)) discard;
  // Four shades of the ramp: lit from the upper left, paler as it goes.
  float lit = roll - puffs(drift + 1.3, t);
  float shade = 1.55 - lit * 5.5 - 1.1 * far_ + 0.9 * min(thick, 1.0);
  shade = clamp(floor(shade + sieve(q + 2)), 0.0, 3.0);
  vec3 c = smokeStep((shade + 0.5) / 5.0) * mix(vec3(0.5, 0.48, 0.55), vec3(1.0), vDay);
  fragColor = vec4(c, 0.72 - 0.2 * far_);
}
