#version 300 es
precision highp float;
precision highp usampler2D;

// Counts the soldiers of each cell: owner A's in red, B's in green.
uniform highp usampler2D uSoldiers;
uniform usampler2D uField;
uniform float uCell;

flat out vec4 vOne;
//#soldier

void main() {
  int side = textureSize(uSoldiers, 0).x;
  Soldier s = soldierOf(texelFetch(uSoldiers, ivec2(gl_VertexID % side, gl_VertexID / side), 0));
  gl_PointSize = 1.0;
  gl_Position = vec4(-2.0, -2.0, 0.0, 1.0);
  vOne = vec4(0.0);
  if (s.owner == 0u || s.gone) return;
  ivec2 size = textureSize(uField, 0);
  ivec2 c = ivec2(s.at / uCell);
  if (c.x < 0 || c.y < 0 || c.x >= size.x || c.y >= size.y) return;
  uvec4 v = texelFetch(uField, c, 0);
  vOne = vec4(v.r == s.owner ? 1.0 : 0.0, v.b == s.owner ? 1.0 : 0.0, 0.0, 0.0) / 255.0;
  gl_Position = vec4((vec2(c) + 0.5) / vec2(size) * 2.0 - 1.0, 0.0, 1.0);
}
