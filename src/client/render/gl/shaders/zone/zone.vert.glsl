#version 300 es
precision highp float;

// Unit quad [0,1]
layout(location = 0) in vec2 aPos;

uniform mat3 uCamera;
uniform vec4 uBounds; // world space: x0, y0, x1, y1

out vec2 vWorld;

void main() {
  vWorld = mix(uBounds.xy, uBounds.zw, aPos);
  vec3 clip = uCamera * vec3(vWorld, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
