#version 300 es
precision highp float;

// A straight piece of a railroad (utils/RailRibbon.ts).
layout(location = 0) in vec2 aPos;    // 0..1 along it, -1..1 across it
layout(location = 1) in vec4 aEnds;   // tiles; a whole number is the middle of one
layout(location = 2) in float aFar;   // how far along the railroad it begins
layout(location = 3) in vec4 aAcross; // the way across at either end, times ACROSS
layout(location = 4) in vec4 aKind;   // 1: only planned; 1: over water

uniform mat3 uCamera;
uniform highp int uPart; // -1: a line from afar

out vec2 vWorldPos;
flat out vec4 vEnds;
flat out float vFar;
flat out float vPlanned;

void main() {
  vEnds = aEnds + 0.5;
  vFar = aFar;
  vPlanned = aKind.x;
  // Two tracks and their bed, and all of the pixels they touch; a bridge has
  // girders, and piers and a shadow beside them.
  float wide = uPart < 0 ? 0.68 : aKind.y > 0.5 ? 1.75 : 1.3;
  vec2 across = mix(aAcross.xy, aAcross.zw, aPos.x) / float(ACROSS);
  vWorldPos = mix(vEnds.xy, vEnds.zw, aPos.x) + across * aPos.y * wide;
  vec3 clip = uCamera * vec3(vWorldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
