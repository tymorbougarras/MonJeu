#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;

uniform mat3 uCamera;
uniform vec4 uBox; // x0, y0, x1, y1 in tiles

out vec2 vTile;

void main() {
  vec2 pad = vec2(24.0);
  vec2 lo = uBox.xy - pad;
  vec2 hi = uBox.zw + pad;
  vTile = mix(lo, hi, aPos);
  vec3 clip = uCamera * vec3(vTile, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
