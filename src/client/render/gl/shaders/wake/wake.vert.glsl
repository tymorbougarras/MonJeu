#version 300 es
precision highp float;

// SovNation wakes: one quad behind each ship under way.
layout(location = 0) in vec2 aCorner; // 0..1
layout(location = 1) in vec4 aShip;   // x, y; x, y a tick ago (tiles)
layout(location = 2) in vec4 aBody;   // heading (rad), length, width (tiles), power (0..1)
layout(location = 3) in float aSwing; // how far it turned during the tick (rad)

uniform mat3 uCamera;
uniform float uAlong; // 0..1, how far into the current tick

out vec2 vWorld;
flat out vec2 vAt;
flat out vec2 vAxis;
flat out vec3 vBody; // length, width, power

void main() {
  vAt = mix(aShip.zw, aShip.xy, uAlong) + 0.5;
  float way = aBody.x - aSwing * (1.0 - uAlong);
  vAxis = vec2(cos(way), sin(way));
  vBody = aBody.yzw;
  float half_ = aBody.y * 1.5;
  vWorld = vAt - vAxis * aBody.y * 0.95 + (aCorner * 2.0 - 1.0) * half_;
  vec3 clip = uCamera * vec3(vWorld, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
