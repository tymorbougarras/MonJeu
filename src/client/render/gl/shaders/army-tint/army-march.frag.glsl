#version 300 es
precision highp float;
precision highp usampler2D;

// A soldier wears its country's own colour, much deeper: never black, and
// the same over the army at rest or over somebody else's land. Its dust is
// that colour too, thinner. Only on my own land, but for those striking over
// the border.
uniform usampler2D uTiles; // R16UI, owner in the low bits
uniform sampler2D uPalette; // RGBA32F, each country's colours
uniform uint uMine;

flat in vec2 vTile;
flat in float vShade;
flat in float vDust;
out vec4 fragColor;

const uint OWNER = uint(OWNER_MASK);

void main() {
  ivec2 t = ivec2(floor(vTile));
  ivec2 size = textureSize(uTiles, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) discard;
  uint owner = texelFetch(uTiles, t, 0).r & OWNER;
  if (owner != uMine && (vShade > 0.0 || owner == 0u)) discard;
  vec3 c = texelFetch(uPalette, ivec2(int(uMine), 0), 0).rgb;
  // Darker alone would look grey: a richer colour stays the country's.
  float light = dot(c, vec3(0.299, 0.587, 0.114));
  c = max(vec3(0.0), mix(vec3(light), c, RICH));
  // On a dark country they would go unseen: there they are the lighter ones.
  bool night = light < NIGHT;
  vec3 man = night ? c * 1.7 + 0.1 : c * DEEP;
  fragColor = vDust > 0.0
    ? vec4(mix(man, c, 0.3), 0.5 * vDust)
    : vec4(man * abs(vShade), 0.92);
}
