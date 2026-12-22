#version 300 es
precision highp float;

// SovNation key G: one company of soldiers (ArmyMarch.ts) an instance, six
// vertices a man. Each man stands on a grid of his own size, so he stays a
// clean square whichever way the company walks.
layout(location = 0) in vec4 aPlace; // x, y, facing x, facing y
layout(location = 1) in vec2 aStep; // men there (0..1), tiles walked

uniform mat3 uCamera;
uniform float uMan; // side of a man, in tiles

out vec2 vTile;
out vec2 vIn;

const vec2 CORNER[6] = vec2[6](
  vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0),
  vec2(1.0, 0.0), vec2(1.0, 1.0), vec2(0.0, 1.0)
);

void main() {
  int man = gl_VertexID / 6;
  vec2 corner = CORNER[gl_VertexID % 6];
  int file = man % FILES;
  int rank = man / FILES;
  if (float(man) >= aStep.x * float(FILES * RANKS) - 0.01) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    return;
  }
  vec2 ahead = aPlace.zw;
  vec2 side = vec2(-ahead.y, ahead.x);
  // In step: the two files put a foot forward in turn.
  float beat = floor(aStep.y / (uMan * 2.0)) + float(file);
  float foot = mod(beat, 2.0) * 0.5;
  vec2 at =
    aPlace.xy +
    side * (float(file) - 0.5 * float(FILES - 1)) * float(PITCH) * uMan +
    ahead * (0.5 * float(RANKS - 1) - float(rank) + foot * 0.5) * float(PITCH) * uMan;
  vec2 snapped = (floor(at / uMan) + corner) * uMan;
  vTile = (floor(at / uMan) + 0.5) * uMan;
  vIn = corner;
  vec3 clip = uCamera * vec3(snapped, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
