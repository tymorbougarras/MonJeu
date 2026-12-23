#version 300 es
precision highp float;
precision highp usampler2D;

// The armies on screen: each soldier darkens its country's own colour, over
// the shade of the mass it is part of.
uniform usampler2D uTiles;
uniform sampler2D uGround;
uniform sampler2D uCrowd;
uniform uint uMine;
uniform float uFocus;
//#window

in vec2 vTile;
out vec4 fragColor;

const uint OWNER = uint(OWNER_MASK);

void main() {
  ivec2 size = textureSize(uTiles, 0);
  ivec2 t = ivec2(floor(vTile));
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) discard;
  uint owner = texelFetch(uTiles, t, 0).r & OWNER;
  if (owner == 0u) discard;
  ivec2 b = blockOf(vTile);
  vec4 g = texelFetch(uGround, b, 0);
  if (uint(g.a * 255.0 + 0.5) != (owner & 255u)) discard;
  float man = 2.0 * texelFetch(uCrowd, b, 0).r;
  float dark = min(MOST, DARK * man);
  // The mass they are part of, and the dust behind those that walk.
  float mass = MASS * g.r;
  float a = 1.0 - (1.0 - dark) * (1.0 - mass);
  if (a <= 0.0) discard;
  bool mine = owner == uMine && uMine != 0u;
  if (mine) {
    // Champagne light over my army for a moment after H.
    vec3 lit = vec3(0.95, 0.86, 0.62);
    fragColor = vec4(lit * uFocus, a * (1.0 + 0.4 * uFocus));
    return;
  }
  fragColor = vec4(0.0, 0.0, 0.0, a * (1.0 - 0.5 * uFocus));
}
