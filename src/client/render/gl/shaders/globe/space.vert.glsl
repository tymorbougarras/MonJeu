#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos; // -1..1

uniform vec2 uView;
uniform float uLift; // globe centre raised by this (clip units)
out vec2 vPos;

void main() {
  // Origin at the globe's centre.
  vPos = (aPos - vec2(0.0, uLift)) * uView * 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
