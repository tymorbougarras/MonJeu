#version 300 es
precision highp float;

// A strip of RING_SEGMENTS straight pieces, a little wider than the ring: the
// fragment shader finds its exact edges.

uniform mat3 uCamera;
uniform vec3 uBattery; // x, y, radius in tiles

out vec2 vTile;

const float PI = 3.14159265;
const float HALF_WIDTH = RING_HALF_WIDTH + 0.25;

void main() {
  float angle = float(gl_VertexID / 2) * 2.0 * PI / float(RING_SEGMENTS);
  // The outer corners stand a little further out, for the pieces' middles to
  // clear the circle too.
  float r = (gl_VertexID & 1) == 0
    ? uBattery.z - HALF_WIDTH
    : (uBattery.z + HALF_WIDTH) / cos(PI / float(RING_SEGMENTS));
  vTile = uBattery.xy + 0.5 + r * vec2(cos(angle), sin(angle));
  vec3 clip = uCamera * vec3(vTile, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
