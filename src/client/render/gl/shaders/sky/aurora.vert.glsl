#version 300 es
precision highp float;

// One aurora: a rectangle that holds its curtains.

layout(location = 0) in vec2 aPos;    // 0..1
layout(location = 1) in vec4 aPlace;  // middle, half its length, folds
layout(location = 2) in float aPower;

uniform mat3 uCamera;
uniform float uPixel;
uniform float uTall;    // half its height, tiles

flat out vec4 vPlace;
flat out float vPower;
out vec2 vAt;           // tiles from the middle

void main() {
  vec2 middle = floor(aPlace.xy / uPixel + 0.5) * uPixel;
  vPlace = aPlace;
  vPower = aPower;
  vAt = (aPos * 2.0 - 1.0) * vec2(aPlace.z, uTall);
  vec3 clip = uCamera * vec3(middle + vAt, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
