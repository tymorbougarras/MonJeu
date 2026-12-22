#version 300 es
precision highp float;

// One square of SHORE_SQUARE tiles per instance, over the battery's zone. The
// ones with no shore, or out of the zone, fold up to nothing.

layout(location = 0) in vec2 aPos;

uniform mat3 uCamera;
uniform vec3 uBattery;          // x, y, radius in tiles
uniform ivec3 uGrid;            // first square, squares per row
uniform sampler2D uShoreSquares; // shore-squares.frag.glsl

out vec2 vTile;

void main() {
  ivec2 square = uGrid.xy + ivec2(gl_InstanceID % uGrid.z, gl_InstanceID / uGrid.z);
  vec2 lo = vec2(square * SHORE_SQUARE);
  vec2 hi = lo + float(SHORE_SQUARE);
  vTile = mix(lo, hi, aPos);
  vec2 nearest = clamp(uBattery.xy + 0.5, lo, hi);
  bool inZone = distance(nearest, uBattery.xy + 0.5) <= uBattery.z + 1.0;
  if (!inZone || texelFetch(uShoreSquares, square, 0).r < 0.5) {
    gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  vec3 clip = uCamera * vec3(vTile, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
