#version 300 es
precision highp float;
precision highp int;

#include_storm

out vec4 fragColor;

void main() {
  ivec2 q = ivec2(floor(vAt / uPixel));
  vec2 at = (vec2(q) + 0.5) * uPixel;
  float r = length(at) / uRadius;
  float v = stuff(at - uWay * uTime * 6.0, 60.0).r - smoothstep(0.5, 1.0, r);
  if (v * uStrength < sieve(q)) discard;
  fragColor = vec4(lit(vec3(0.8)), 0.6);
}
