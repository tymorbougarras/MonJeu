#version 300 es
precision highp float;

// Unit quad [0,1]
layout(location = 0) in vec2 aPos;

uniform mat3 uCamera;
uniform vec2 uCenter;   // tile coords of the centre
uniform float uRadius;  // tiles

out vec2 vLocal; // [-1.6, +1.6]: room for the organic outline's lobes

void main() {
  vLocal = (aPos * 2.0 - 1.0) * 1.6;
  vec2 worldPos = uCenter + 0.5 + vLocal * uRadius;
  vec3 clip = uCamera * vec3(worldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
