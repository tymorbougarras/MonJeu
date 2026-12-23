#version 300 es
precision mediump float;
flat in vec4 vOne;
out vec4 fragColor;
void main() {
  fragColor = vOne;
}
