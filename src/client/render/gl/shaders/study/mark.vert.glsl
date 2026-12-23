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
uniform float uLooked;               // the country looked at
uniform float uPale;                 // what is left of the others' pins
uniform float uThere;                // how far all pins have come, 0 to 1

out vec2 vAt;                        // from the middle of the head
flat out vec4 vWhat;
flat out vec4 vWhose;

void main() {
  float head = aWhat.x * 0.5 + 4.0;
  // Room on the left for a sign, on the right for a number, below for the
  // point: no more than it takes, there are hundreds of them.
  float digits = aWhat.w < 1.5 ? 0.0 : aWhat.w < 9.5 ? 1.0 : aWhat.w < 99.5 ? 2.0 : 3.0;
  bool signed_ = aWhose.w < 0.5 && aWhose.y >= 1.0;
  float right = aWhose.w > 0.5 ? (aWhose.w > 1.5 ? 42.0 : 28.0) : digits * 8.0;
  vec2 from = vec2(-head - (signed_ || digits > 0.0 ? 4.0 : 0.0));
  vec2 to = vec2(head + right, head + aWhat.x * PIN_POINT);
  vAt = mix(from, to, aPos);
  vWhat = aWhat;
  vWhose = aWhose;
  if (aWhose.w < 0.5) vWhose.z *= uThere * (aWhose.x == uLooked ? 1.0 : uPale);
  vec3 clip = uCamera * vec3(aAt.xy + (aAt.zw + vAt) / uZoom, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
