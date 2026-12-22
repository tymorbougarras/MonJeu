#version 300 es
precision highp float;

// One square of torn ground.

layout(location = 0) in vec2 aPos;    // 0..1
layout(location = 1) in vec4 aPlace;  // first tile, slot, how worn
layout(location = 2) in float aDay;   // 1 day, 0 night

uniform mat3 uCamera;

out vec2 vTile;
flat out ivec2 vFirst;
flat out ivec2 vSlot;
flat out float vWorn;
flat out float vDay;

void main() {
  vTile = aPlace.xy + aPos * float(CELL);
  vFirst = ivec2(aPlace.xy);
  int slot = int(aPlace.z + 0.5);
  vSlot = ivec2(slot % ATLAS, slot / ATLAS) * CELL;
  vWorn = aPlace.w;
  vDay = aDay;
  vec3 clip = uCamera * vec3(vTile, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
