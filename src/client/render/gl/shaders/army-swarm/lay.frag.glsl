#version 300 es
precision highp float;
precision highp usampler2D;

// The armies on screen: each soldier a dot of its country's own hue, over the
// ground that darkens as they thicken.
uniform usampler2D uTiles;
uniform sampler2D uGround;
uniform sampler2D uCrowd;
uniform uint uMine;
uniform float uFocus;
uniform float uShare;
//#window
//#cover
//#ink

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
  vec4 c = inkOf(owner, g.g, man, float(DUST) * g.r * (1.0 - g.g), uShare);
  if (c.a <= 0.0) discard;
  if (owner == uMine && uMine != 0u) {
    // Champagne light over my army for a moment after H.
    fragColor = vec4(mix(c.rgb, vec3(0.95, 0.86, 0.62), uFocus), c.a);
    return;
  }
  fragColor = vec4(c.rgb, c.a * (1.0 - 0.5 * uFocus));
}
