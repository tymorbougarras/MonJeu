#version 300 es
precision highp float;

// One square of ground that the season has changed.

layout(location = 0) in vec2 aPos;    // 0..1
layout(location = 1) in vec4 aPlace;  // first tile, 1 day 0 night, what lies there

uniform mat3 uCamera;

out vec2 vTile;
flat out float vDay;
flat out int vKinds;    // Soil.ts, kindsOf

void main() {
  vTile = aPlace.xy + aPos * float(SQUARE_TILES);
  vDay = aPlace.z;
  vKinds = int(aPlace.w + 0.5);
  vec3 clip = uCamera * vec3(vTile, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
