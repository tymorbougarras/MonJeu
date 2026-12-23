#version 300 es
precision highp float;
precision highp usampler2D;

// Puts each soldier on its pixel of the ground in view.
uniform highp usampler2D uSoldiers;
//#window

flat out vec4 vOne;
//#soldier

void main() {
  int side = textureSize(uSoldiers, 0).x;
  Soldier s = soldierOf(texelFetch(uSoldiers, ivec2(gl_VertexID % side, gl_VertexID / side), 0));
  gl_PointSize = 1.0;
  gl_Position = vec4(-2.0, -2.0, 0.0, 1.0);
  vOne = vec4(0.0);
  if (s.owner == 0u || s.wades) return;
  // A little lighter or darker than the others: a crowd, not a blot.
  float tone = 0.8 + 0.4 * part(scramble(uint(gl_VertexID)));
  float shown = floor(s.life * 3.0 + 0.5) / 3.0;
  vOne = vec4(0.5 * tone * shown, 0.0, 0.0, 0.0);
  vec2 size = vec2(uRound + 1);
  gl_Position = vec4((vec2(blockOf(s.at)) + 0.5) / size * 2.0 - 1.0, 0.0, 1.0);
}
