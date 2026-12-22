#version 300 es
precision highp float;

// Unit quad [0,1]
layout(location = 0) in vec2 aPos;
// Per-instance: x, y, innerRadius, outerRadius
layout(location = 1) in vec4 aInstance;
// Per-instance: 0 = self, 1 = ally, 2 = enemy
layout(location = 2) in float aRelation;

uniform mat3 uCamera;

out vec2 vWorld;
flat out vec2 vCenter;
flat out float vInnerRadius;
flat out float vOuterRadius;
flat out float vRelation;

void main() {
  vInnerRadius = aInstance.z;
  vOuterRadius = aInstance.w;
  vRelation = aRelation;
  vCenter = aInstance.xy + 0.5;

  // Room around the outer circle for the sight's marks, on any zoom.
  float r = aInstance.w * 1.14 + 6.0;
  vWorld = vCenter + (aPos * 2.0 - 1.0) * r;

  vec3 clip = uCamera * vec3(vWorld, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
