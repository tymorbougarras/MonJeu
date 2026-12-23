#version 300 es
precision highp float;
precision highp usampler2D;

// How much of each cell belongs to each of its two armies (r, g): the dots
// of those who stand only have that much land to be on.
uniform usampler2D uTiles;
uniform usampler2D uStanding;
uniform float uCell;

out vec4 fragColor;

const uint OWNER = uint(OWNER_MASK);

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  uvec4 st = texelFetch(uStanding, c, 0);
  fragColor = vec4(0.0);
  if (st.r == 0u && st.b == 0u) return;
  ivec2 last = textureSize(uTiles, 0) - 1;
  int side = int(uCell);
  vec2 n = vec2(0.0);
  // Every other tile, as on a chessboard.
  for (int y = 0; y < side; y++) {
    for (int x = y & 1; x < side; x += 2) {
      uint o = texelFetch(uTiles, min(c * side + ivec2(x, y), last), 0).r & OWNER;
      if (o == st.r) n.x += 1.0;
      else if (o == st.b) n.y += 1.0;
    }
  }
  fragColor = vec4(n * 2.0 / (uCell * uCell), 0.0, 1.0);
}
