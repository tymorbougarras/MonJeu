#version 300 es
precision highp float;

// Unit quad [-1, +1]
layout(location = 0) in vec2 aCorner;

uniform mat3 uCamera;
uniform vec2 uP0, uP1, uP2, uP3;
uniform float uPixel;           // side of a drawn pixel, in tiles
uniform vec4 uMarker;           // (t, type: 0 = diamond 1 = cross, 0, 0)

out vec2 vCell;
flat out float vType;

vec2 bezier(float t) {
  float T = 1.0 - t;
  float TT = T * T;
  float tt = t * t;
  return TT * T * uP0 + 3.0 * TT * t * uP1 + 3.0 * T * tt * uP2 + tt * t * uP3;
}

void main() {
  vType = uMarker.y;
  vCell = aCorner * 9.0;

  // On the map's grid, so that its pixels line up with the line's.
  vec2 center = (floor((bezier(uMarker.x) + 0.5) / uPixel) + 0.5) * uPixel;
  vec2 pos = center + vCell * uPixel;

  vec3 clip = uCamera * vec3(pos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
