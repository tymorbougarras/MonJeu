#version 300 es
precision highp float;
precision highp usampler2D;

// SovNation living army, seen from afar: the body each army makes, in its
// country's own hue, and its soldiers too small to be told apart, as dark all
// together as they are up close (lay.frag). It goes from one step of the
// troops to the next with the game's ticks, so a paused game stands still.
//
// Dust rises where troops land.

//#shade
//#body
//#ink

//#dust

in vec2 vTile;
out vec4 fragColor;

void main() {
  ivec2 t = ivec2(floor(vTile));
  ivec2 size = textureSize(uTiles, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) discard;
  uint owner = texelFetch(uTiles, t, 0).r & OWNER;
  if (owner == 0u) discard;

  if (dusty(floor(vTile))) {
    fragColor = vec4(DUST_LIT, 0.4);
    return;
  }

  float dark = shadeAt(t, owner);
  if (dark <= 0.004) discard;
  float thick = thickOf(levelOf(bodyAt(vec2(t) + 0.5, dark, 0.0)));
  vec4 c = vec4(inkOf(owner, 1), thick);
  c = laid(c, inkOf(owner, 0), float(SOLDIER) * float(COVER) * pow(dark, float(COVER_BEND)));
  if (uMine != 0u && owner == uMine) {
    // Champagne light over my army for a moment after H.
    fragColor = vec4(mix(c.rgb, vec3(0.95, 0.86, 0.62), 0.7 * uFocus), c.a);
    return;
  }
  fragColor = vec4(c.rgb, c.a * (1.0 - 0.5 * uFocus));
}
