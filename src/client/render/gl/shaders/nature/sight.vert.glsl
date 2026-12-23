#version 300 es
precision highp float;

// The part of a known place that lies in one chunk, put in the cache over what
// grows there (passes/NaturePass.ts). All in atlas pixels.

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aRect;   // that part, on the map
layout(location = 2) in vec4 aFrom;   // the picture: on the map, in the atlas
layout(location = 3) in vec4 aChunk;  // where the chunk is; how burnt it is; in
                                      // the sea

uniform vec2 uSlots;  // chunks the cache holds, across and down

out vec2 vAt;
flat out vec4 vFrom;
flat out float vBurnt;
flat out float vIsle;

void main() {
  vAt = mix(aRect.xy, aRect.zw, aPos);
  vFrom = aFrom;
  vBurnt = aChunk.z;
  vIsle = aChunk.w;
  vec2 chunk = vec2(CHUNK_W, CHUNK_H) * float(PX);
  vec2 at = (mod(aChunk.xy, uSlots) + vAt / chunk - aChunk.xy) / uSlots;
  gl_Position = vec4(at * 2.0 - 1.0, 0.0, 1.0);
}
