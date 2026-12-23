#version 300 es
precision highp float;
precision highp usampler2D;

// Counts the soldiers of each cell: owner A's that stand and that walk in
// red and green, B's in blue and alpha.
uniform highp usampler2D uSoldiers;
uniform usampler2D uStanding;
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
  ivec2 size = textureSize(uStanding, 0);
  ivec2 c = ivec2(s.at / uCell);
  if (c.x < 0 || c.y < 0 || c.x >= size.x || c.y >= size.y) return;
  uvec4 v = texelFetch(uStanding, c, 0);
  vec2 one = (s.walks ? vec2(0.0, 1.0) : vec2(1.0, 0.0)) / 255.0;
  vOne = v.r == s.owner ? vec4(one, 0.0, 0.0) : v.b == s.owner ? vec4(0.0, 0.0, one) : vec4(0.0);
  gl_Position = vec4((vec2(c) + 0.5) / vec2(size) * 2.0 - 1.0, 0.0, 1.0);
}
