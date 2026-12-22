#version 300 es
precision highp float;

// A chunk of the cache back on the map.

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aChunk;

uniform mat3 uCamera;
uniform vec2 uSlots;

out vec2 vUV;

void main() {
  vec2 at = aChunk + aPos;
  vUV = at / uSlots;
  vec3 clip = uCamera * vec3(at * vec2(CHUNK_W, CHUNK_H), 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
