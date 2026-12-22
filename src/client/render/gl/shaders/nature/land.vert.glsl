#version 300 es
precision highp float;

// A chunk of the cache back on the map.

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec3 aChunk;  // which one, and how much of it is there

layout(location = 2) in vec4 aArmy;  // how thick the army stands at its corners

uniform mat3 uCamera;
uniform vec2 uSlots;

out vec2 vUV;
out float vThere;

void main() {
  vec2 at = aChunk.xy + aPos;
  vThere = aChunk.z * (1.0 - mix(
    mix(aArmy.x, aArmy.y, aPos.x), mix(aArmy.z, aArmy.w, aPos.x), aPos.y));
  vUV = at / uSlots;
  vec3 clip = uCamera * vec3(at * vec2(CHUNK_W, CHUNK_H), 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
