#version 300 es
precision highp float;
precision highp usampler2D;

// How many soldiers each cell should show, owner A in red, B in green: the
// share of the cell's pixels that are theirs, from the ground as painted last.
uniform usampler2D uField;
uniform sampler2D uGround;
uniform float uCell;
//#window

out vec4 fragColor;

const int LOOKS = 4;

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  uvec4 v = texelFetch(uField, c, 0);
  vec2 sum = vec2(0.0);
  if (v.r != 0u || v.b != 0u) {
    uint a = v.r & 255u;
    uint b = v.b & 255u;
    for (int j = 0; j < LOOKS; j++) {
      for (int i = 0; i < LOOKS; i++) {
        vec2 t = (vec2(c) + (vec2(i, j) + 0.5) / float(LOOKS)) * uCell;
        vec4 g = texelFetch(uGround, blockOf(t), 0);
        uint o = uint(g.a * 255.0 + 0.5);
        if (v.r != 0u && o == a) sum.x += g.g;
        else if (v.b != 0u && o == b) sum.y += g.g;
      }
    }
  }
  fragColor = vec4(sum / float(LOOKS * LOOKS), 0.0, 1.0);
}
