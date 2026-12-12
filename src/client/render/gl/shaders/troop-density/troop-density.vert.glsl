#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
// Per instance: x, y (tile), radius (tiles), strength (0..1)
layout(location = 1) in vec4 aBlob;
// Per instance: owner small id
layout(location = 2) in float aOwner;

uniform mat3 uCamera;

out vec2 vTile;
flat out vec4 vBlob;
flat out uint vOwner;

void main() {
  float reach = aBlob.z * 1.6 + 1.0;
  vec2 c = aBlob.xy + 0.5;
  vTile = mix(c - vec2(reach), c + vec2(reach), aPos);
  vBlob = aBlob;
  vOwner = uint(aOwner + 0.5);
  vec3 clip = uCamera * vec3(vTile, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
