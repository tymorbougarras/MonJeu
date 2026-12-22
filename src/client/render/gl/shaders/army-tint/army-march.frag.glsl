#version 300 es
precision highp float;
precision highp usampler2D;

// A soldier darkens its country's own colour, as the army at rest does: the
// same colour as it, by day and by night. What is dark already under it
// counts, so the two never add up to black. Only on my own land, but for
// those striking over the border.
//#shade

flat in vec2 vTile;
flat in float vShade;
flat in float vDust;
out vec4 fragColor;

void main() {
  ivec2 t = ivec2(floor(vTile));
  ivec2 size = textureSize(uTiles, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) discard;
  uint owner = texelFetch(uTiles, t, 0).r & OWNER;
  if (owner != uMine && (vShade > 0.0 || owner == 0u)) discard;
  float dark = vDust > 0.0 ? DUST * vDust : min(MOST, DARK * abs(vShade));
  float there =
    uMax * shadeAt(t, owner) * (owner == uMine ? 1.0 : 0.8) * (1.0 - uFocus);
  float more = 1.0 - (1.0 - dark) / (1.0 - there);
  if (more <= 0.0) discard;
  fragColor = vec4(0.0, 0.0, 0.0, more);
}
