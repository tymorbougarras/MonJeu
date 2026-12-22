#version 300 es
precision highp float;

// The clouds a dive falls through: two layers that open from the middle and
// rush past the edges of the view. The place aimed at stays in sight.

#include_noise

uniform vec2 uView;     // canvas px
uniform float uPixel;   // canvas px in one drawn pixel
uniform float uPlunge;  // 0 above the clouds .. 1 below them
uniform float uSeed;    // other clouds at each dive
uniform float uDay;     // 0 night .. 1 day over the place aimed at
uniform int uStyle;
out vec4 fragColor;

float puffs(vec2 d, float seed) {
  vec3 p = vec3(d, seed);
  return noise3(p) * 0.56 + noise3(p * 2.1 + 5.3) * 0.28 + noise3(p * 4.3 + 9.1) * 0.16;
}

void main() {
  float cell = uPixel * 3.0;
  vec2 at = (floor(gl_FragCoord.xy / cell) + 0.5) * cell;
  vec2 d = (at - uView * 0.5) / min(uView.x, uView.y);
  float out1 = length(d);
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 2; i++) {
    float f = float(i);
    // Each layer has its own moment, and swells as it is reached.
    float t = clamp((uPlunge - f * 0.28) / 0.72, 0.0, 1.0);
    float shown = smoothstep(0.0, 0.25, t) * smoothstep(1.0, 0.62, t);
    if (shown <= 0.0) continue;
    float zoom = exp(-2.2 * t) * 8.5;
    vec2 q = d * zoom;
    float clear = 0.30 * smoothstep(0.55 + 0.25 * t, 0.05, out1);
    float c = puffs(q, uSeed + f * 17.0) - clear;
    float a = smoothstep(0.49, 0.585, c);
    if (a <= 0.0) continue;
    // Lit from the upper left, like the rest of the drawing.
    float lit = c - puffs(q + vec2(-0.16, 0.16), uSeed + f * 17.0) + clear;
    float tone = floor(clamp(0.70 + lit * 2.2, 0.4, 1.0) * 6.0 + 0.5) / 6.0;
    vec3 col = mix(vec3(0.42, 0.48, 0.68), vec3(0.97, 0.985, 1.0), uDay) * tone;
    if (uStyle == 1) col = mix(vec3(0.72, 0.58, 0.40), vec3(0.96, 0.88, 0.70), uDay) * tone;
    if (uStyle == 2) col = mix(vec3(0.34, 0.33, 0.32), vec3(0.62, 0.60, 0.57), uDay) * tone;
    a = floor(a * 4.0 + 0.5) / 4.0 * shown * (uStyle == 2 ? 0.5 : 0.82);
    sum = vec4(mix(sum.rgb, col, a / max(1e-3, a + sum.a * (1.0 - a))), a + sum.a * (1.0 - a));
  }
  if (sum.a <= 0.0) discard;
  fragColor = sum;
}
