#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;        // unit quad [0,1]x[0,1]
layout(location = 1) in vec4 aTo;         // how its ship glides, as in unit.vert.glsl
layout(location = 2) in vec4 aFrom;
layout(location = 3) in float aValue;     // progress, or its place in the row

uniform mat3 uCamera;
uniform vec2 uBarSize;     // (width, height) in world tiles
uniform vec2 uBarOffset;   // offset from unit center in tiles
uniform float uSolid;      // 1.0 = veterancy pip mode (aValue is its place in the row)
uniform float uPipStride;  // from one pip to the next, in tiles

#include_glide

out vec2 vLocalPos;        // [0, barWidth] x [0, barHeight]
flat out float vProgress;

void main() {
  vProgress = aValue;

  // It goes with the ship it is about.
  vec2 center = glided(aFrom, aTo) + 0.5;
  vec2 offset = uBarOffset;
  // In pip mode each instance is one of a row.
  offset.x += uSolid * aValue * uPipStride;
  vec2 barOrigin = center + offset;
  vec2 worldPos = barOrigin + aPos * uBarSize;

  vec3 clip = uCamera * vec3(worldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);

  vLocalPos = aPos * uBarSize;
}
