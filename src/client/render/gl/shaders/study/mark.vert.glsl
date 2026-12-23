#version 300 es
precision highp float;

// A pin of the study view, or one kind of a country's line, both with their
// number. Sizes are in CSS pixels.

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aAt;    // x, y on the map; then from there, pixels
layout(location = 2) in vec4 aWhat;  // size of the head, kind, stage, number
layout(location = 3) in vec4 aWhose; // owner, state (StructureRings.ts), opacity, 1: in a line, 2: how many more

uniform mat3 uCamera;
uniform float uZoom;                 // CSS pixels a tile
uniform float uDpr;

out vec2 vAt;                        // from the middle of the head
flat out vec4 vWhat;
flat out vec4 vWhose;

void main() {
  float head = aWhat.x * 0.5 + 4.0;
  // Room on the right for a number, on the left for a sign, below for the
  // point.
  vec2 from = vec2(-head - 4.0);
  vec2 to = vec2(head + (aWhose.w > 1.5 ? 42.0 : 28.0), head + aWhat.x * PIN_POINT);
  vAt = mix(from, to, aPos);
  vWhat = aWhat;
  vWhose = aWhose;
  vec3 clip = uCamera * vec3(aAt.xy + (aAt.zw + vAt) / uZoom, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
