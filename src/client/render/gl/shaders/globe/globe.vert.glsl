#version 300 es
precision highp float;

// One point of the map sheet. Mountains stand out of it, so they break the
// edge of the ball.

#include_sheet

layout(location = 0) in vec2 aAt;

uniform sampler2D uRelief;  // slope, slope, height, land
uniform float uRise;        // how far the highest land stands out, radii
uniform float uLift;        // the whole layer above the ground, radii

out vec2 vMap;     // place on the map, 0..1
out vec2 vSheet;   // place on the sheet, 0..1
out vec3 vFacing;  // toward the viewer is +z

void main() {
  vSheet = aAt;
  vMap = mapPlace(aAt);
  float lift = uLift;
  if (uRise > 0.0) {
    vec4 land = textureLod(uRelief, vMap, 2.5);
    // The two edges stand as high as each other, or the weld would gape.
    float off = min(aAt.x, 1.0 - aAt.x);
    if (off < 0.012) {
      vec4 facing = textureLod(uRelief, mapPlace(vec2(1.0 - aAt.x, aAt.y)), 2.5);
      land = mix((land + facing) * 0.5, land, off / 0.012);
    }
    lift += uRise * (land.b * 0.93 + land.a * 0.07);
  }
  vec3 p, n;
  sheetPoint(aAt, lift, p, n);
  vFacing = n;
  gl_Position = project(p);
}
