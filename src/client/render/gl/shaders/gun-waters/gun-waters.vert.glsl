#version 300 es
precision highp float;

// One square of GUN_SQUARE tiles per instance.

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aSquare; // x, y in squares, slot, seconds it came

uniform mat3 uCamera;
uniform float uNow;

out vec2 vTile;
flat out ivec2 vShift; // from a tile to its texel
flat out float vCome;

void main() {
  vTile = (aSquare.xy + aPos) * float(GUN_SQUARE);
  int slot = int(aSquare.z);
  ivec2 at = ivec2(slot % SLOTS_ACROSS, slot / SLOTS_ACROSS);
  vShift = (at - ivec2(aSquare.xy)) * GUN_SQUARE;
  vCome = clamp((uNow - aSquare.w) / COMES, 0.0, 1.0);
  vec3 clip = uCamera * vec3(vTile, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
