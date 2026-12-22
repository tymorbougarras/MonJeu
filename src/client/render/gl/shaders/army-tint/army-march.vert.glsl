#version 300 es
precision highp float;

// SovNation key G: a soldier (ArmyMarch.ts) an instance, a square on the
// map's own grid of pixels, with the dust it raises: two more behind it.
layout(location = 0) in vec4 aSoldier; // x, y (tiles), way (pixels a tick)
layout(location = 1) in float aShade; // under 0: strikes over the border

uniform mat3 uCamera;
uniform float uMan; // side of a soldier, in tiles

flat out vec2 vTile;
flat out float vShade;
flat out float vDust;

const vec2 CORNER[6] = vec2[6](
  vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0),
  vec2(1.0, 0.0), vec2(1.0, 1.0), vec2(0.0, 1.0)
);

void main() {
  // The dust first, the soldiers over it.
  int behind = 2 - gl_VertexID / 6;
  float pace = length(aSoldier.zw);
  vec2 way = pace > 0.0 ? aSoldier.zw / pace : vec2(0.0);
  vec2 at = aSoldier.xy / uMan - way * float(behind) * 1.3;
  at = floor(at) * uMan;
  vTile = at + 0.5 * uMan;
  vShade = aShade;
  vDust = behind == 0 ? 0.0 : clamp(pace * 1.5, 0.0, 1.0) / float(behind);
  vec2 corner = CORNER[gl_VertexID % 6];
  // None where it stands.
  if (behind > 0 && vDust < 0.1) corner = vec2(0.0);
  vec3 clip = uCamera * vec3(at + corner * uMan, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
