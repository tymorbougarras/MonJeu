#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;

uniform mat3 uCamera;
uniform vec3 uBattery; // x, y, radius in tiles

out vec2 vTile;

void main() {
  vec2 lo = uBattery.xy - vec2(uBattery.z + 2.0);
  vec2 hi = uBattery.xy + vec2(uBattery.z + 3.0);
  vTile = mix(lo, hi, aPos);
  vec3 clip = uCamera * vec3(vTile, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
