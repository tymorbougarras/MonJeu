#version 300 es
precision highp float;

// One storm: a square that travels with it.

layout(location = 0) in vec2 aPos;  // -1..1

uniform mat3 uCamera;
uniform vec2 uMiddle;  // tiles
uniform float uReach;  // half its side, tiles

out vec2 vAt;          // tiles from the middle

void main() {
  vAt = aPos * uReach;
  vec3 clip = uCamera * vec3(uMiddle + vAt, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
