#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;
// Per instance: x, y, radius (tiles), kind
layout(location = 1) in vec4 aSite;
// Per instance: owner small id, birth time (ms, same clock as uNow)
layout(location = 2) in vec2 aMeta;

uniform mat3 uCamera;
uniform float uNow;

out vec2 vTile;
flat out vec4 vSite;
flat out uint vOwner;
flat out float vAge;

void main() {
  float age = (uNow - aMeta.y) / 1000.0;
  // The placement ring reaches past the footprint for its first second.
  float reach = aSite.z + 1.0 + (age < 1.6 ? aSite.z * 0.9 + 3.0 : 0.0);
  vec2 lo = aSite.xy + 0.5 - vec2(reach);
  vec2 hi = aSite.xy + 0.5 + vec2(reach);
  vTile = mix(lo, hi, aPos);
  vSite = aSite;
  vOwner = uint(aMeta.x + 0.5);
  vAge = age;
  vec3 clip = uCamera * vec3(vTile, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
