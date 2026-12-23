#version 300 es
precision highp float;
// A clash, over the cells around it.
layout(location = 0) in vec2 aAt;   // cells
layout(location = 1) in vec4 aWhat; // way over the line, heat, edge
uniform vec2 uCells;
flat out vec4 vWhat;
const float WIDE = 5.0;
void main() {
  vWhat = aWhat;
  gl_PointSize = WIDE;
  gl_Position = vec4((floor(aAt) + 0.5) / uCells * 2.0 - 1.0, 0.0, 1.0);
}
