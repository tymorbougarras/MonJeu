#version 300 es
precision highp float;
precision highp int;

// A hurricane from above: arms of cloud that wind round a clear eye, with the
// land between them and rain under them. Without an eye, a storm at sea.

#include_storm

uniform float uTurn;  // the way it turns: 1 in the north, -1 in the south
uniform float uEye;   // 1 a hurricane, 0 a storm at sea

out vec4 fragColor;

// How thick the cloud is there, 0..1, and how high it stands.
vec2 cloudAt(vec2 at) {
  float r = length(at) / uRadius;
  if (r > 1.18) return vec2(0.0);
  float wind = log(r + 0.07) * 2.9;
  float spin = uTime * 0.42;
  // The stuff of it, wound up the same way, turns with it in one piece.
  vec2 p = turned(at * vec2(1.0, uTurn), wind - spin);
  vec4 n = stuff(p, 74.0);
  float a = atan(p.y, p.x);
  float arm = 0.5 + 0.5 * cos(2.0 * a);
  float body = mix(arm, 1.0, smoothstep(0.42, 0.14, r)) - smoothstep(0.55, 1.12, r) * 0.95;
  float v = body * 0.95 + (n.r - 0.5) * 1.25 + (n.g - 0.5) * 0.3 - 0.33;
  v -= (1.0 - uStrength) * 1.1;
  v *= mix(1.0, smoothstep(0.055, 0.12, r), uEye);
  return vec2(clamp(v, 0.0, 1.0), n.g * 0.6 + n.b * 0.4);
}

void main() {
  ivec2 q = ivec2(floor(vAt / uPixel));
  vec2 at = (vec2(q) + 0.5) * uPixel;
  vec2 here = cloudAt(at);
  if (here.x < 0.16 * sieve(q)) discard;
  vec2 up = cloudAt(at - vec2(1.6, 2.0));
  // Lit from the upper left, five shades.
  float rise = (here.x * 0.8 + here.y) - (up.x * 0.8 + up.y);
  float shade = 0.62 + rise * 1.7 + here.x * 0.35;
  shade = clamp(floor(shade * 4.0 + sieve(q + 2)) / 4.0, 0.0, 1.0);
  vec3 c = mix(vec3(0.47, 0.53, 0.61), vec3(0.95, 0.96, 0.95), shade);
  fragColor = vec4(lit(c), mix(0.45, 0.8, min(here.x * 1.6, 1.0)));
}
