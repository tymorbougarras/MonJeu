#version 300 es
precision highp float;

uniform sampler2D uLetters; // premultiplied

in vec2 vLetters;
in float vShown;
out vec4 fragColor;

void main() {
  fragColor = texture(uLetters, vLetters) * vShown;
  if (fragColor.a < 0.02) discard;
}
