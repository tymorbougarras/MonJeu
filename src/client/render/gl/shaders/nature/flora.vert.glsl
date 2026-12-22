#version 300 es
precision highp float;

// A chunk of the land where something grows, put in its place in the cache:
// the map goes round and round in it (passes/NaturePass.ts).

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec2 aChunk;  // its number across and down

uniform vec2 uSlots;  // chunks the cache holds, across and down

out vec2 vAt;  // atlas pixels

void main() {
  vAt = (aChunk + aPos) * vec2(CHUNK_W, CHUNK_H) * float(PX);
  vec2 at = (mod(aChunk, uSlots) + aPos) / uSlots;
  gl_Position = vec4(at * 2.0 - 1.0, 0.0, 1.0);
}
