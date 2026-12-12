#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;

uniform mat3 uCamera;
uniform vec4 uBox; // x0, y0, width, height in tiles

out vec2 vTile;

void main() {
  vTile = uBox.xy + aPos * uBox.zw;
  vec3 clip = uCamera * vec3(vTile, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
