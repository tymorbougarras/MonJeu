#version 300 es
precision highp float;

// The name of a great power, a strip laid along its parallel over the ball.

#include_sheet

layout(location = 0) in vec2 aCorner;  // 0..1, y down
layout(location = 1) in vec4 aPlace;   // longitude, latitude, half width, half height (rad)
layout(location = 2) in vec4 aLetters; // where it is written: left, top, right, bottom
layout(location = 3) in float aShown;

out vec2 vLetters;
out float vShown;

void main() {
  float cl = cos(aPlace.y), sl = sin(aPlace.y), co = cos(aPlace.x), so = sin(aPlace.x);
  vec3 C = vec3(cl * so, sl, cl * co);
  vec3 E = vec3(co, 0.0, -so);
  vec3 N = vec3(-sl * so, cl, -sl * co);
  vec2 off = vec2(aCorner.x * 2.0 - 1.0, 1.0 - aCorner.y * 2.0) * aPlace.zw;
  vec3 n = turned(normalize(C + E * tan(off.x) + N * off.y));
  vLetters = mix(aLetters.xy, aLetters.zw, aCorner);
  vShown = aShown * smoothstep(0.16, 0.42, n.z);
  gl_Position = project(n * 1.03);
}
