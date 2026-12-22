#version 300 es
precision highp float;

// The part of the map where a country is.

layout(location = 0) in vec2 aPos;
uniform mat3 uCamera;
uniform vec4 uArea; // tiles: from, to

out vec2 vWorld;

void main() {
  vWorld = mix(uArea.xy, uArea.zw, aPos);
  gl_Position = vec4((uCamera * vec3(vWorld, 1.0)).xy, 0.0, 1.0);
}
