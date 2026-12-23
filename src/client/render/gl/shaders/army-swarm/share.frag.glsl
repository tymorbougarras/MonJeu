#version 300 es
precision highp float;
precision highp usampler2D;

// How much of each cell belongs to each of its two armies (r, g): the dots
// of those who stand only have that much land to be on. And whether they face
// another army there or next to there (b).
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
  bool faces = st.r != 0u && st.b != 0u;
  ivec2 end = textureSize(uStanding, 0) - 1;
  for (int k = 0; k < 4; k++) {
    ivec2 d = k < 2 ? ivec2(k * 2 - 1, 0) : ivec2(0, k * 2 - 5);
    uvec4 by = texelFetch(uStanding, clamp(c + d, ivec2(0), end), 0);
    if (by.r != 0u && by.r != st.r && by.r != st.b) faces = true;
    if (by.b != 0u && by.b != st.r && by.b != st.b) faces = true;
  }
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
  fragColor = vec4(n * 2.0 / (uCell * uCell), faces ? 1.0 : 0.0, 1.0);
}
