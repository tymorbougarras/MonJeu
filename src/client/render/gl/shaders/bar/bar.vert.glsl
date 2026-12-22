#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;        // unit quad [0,1]x[0,1]
layout(location = 1) in vec3 aInstData;   // x, y, progress
layout(location = 2) in vec2 aInstLast;   // x, y a tick ago

uniform mat3 uCamera;
uniform vec2 uBarSize;     // (width, height) in world tiles
uniform vec2 uBarOffset;   // offset from unit center in tiles
uniform float uAlong;      // 0..1, how far into the current tick
uniform float uSolid;      // 1.0 = veterancy pip mode (aInstData.z is its place in the row)
uniform float uPipStride;  // from one pip to the next, in tiles

out vec2 vLocalPos;        // [0, barWidth] x [0, barHeight]
flat out float vProgress;

void main() {
  vProgress = aInstData.z;

  // It goes with the ship it is about.
  vec2 center = mix(aInstLast, aInstData.xy, uAlong) + 0.5;
  vec2 offset = uBarOffset;
  // In pip mode each instance is one of a row.
  offset.x += uSolid * aInstData.z * uPipStride;
  vec2 barOrigin = center + offset;
  vec2 worldPos = barOrigin + aPos * uBarSize;

  vec3 clip = uCamera * vec3(worldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);

  vLocalPos = aPos * uBarSize;
}
