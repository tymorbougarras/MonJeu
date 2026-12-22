#version 300 es
precision highp float;

// overlay.vert.glsl over some rectangles of the map only (utils/MapChunks.ts).

layout(location = 0) in vec2 aCorner; // [0,1]²
layout(location = 1) in vec4 aRect;   // per instance: x0, y0, x1, y1 in tiles

uniform mat3 uCamera;

out vec2 vWorldPos;

void main() {
  vec2 pos = mix(aRect.xy, aRect.zw, aCorner);
  vec3 clip = uCamera * vec3(pos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
  vWorldPos = pos;
}
