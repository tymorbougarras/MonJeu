#version 300 es
precision highp float;

// SovNation wakes: one quad behind each ship under way.
layout(location = 0) in vec2 aCorner; // 0..1
layout(location = 1) in vec4 aTo;     // how the ship glides, as in unit.vert.glsl
layout(location = 2) in vec4 aFrom;
layout(location = 3) in vec4 aWay;
layout(location = 4) in vec4 aBody;   // length, width (tiles); power as the tick comes and at its end (0..1)

uniform mat3 uCamera;

#include_glide

out vec2 vWorld;
flat out vec2 vAt;
flat out vec2 vAxis;
flat out vec3 vBody; // length, width, power

void main() {
  vAt = glided(aFrom, aTo) + 0.5;
  float way = glided(aWay);
  vAxis = vec2(cos(way), sin(way));
  vBody = vec3(aBody.xy, mix(aBody.z, aBody.w, uPart));
  float half_ = aBody.x * 1.5;
  vWorld = vAt - vAxis * aBody.x * 0.95 + (aCorner * 2.0 - 1.0) * half_;
  vec3 clip = uCamera * vec3(vWorld, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
