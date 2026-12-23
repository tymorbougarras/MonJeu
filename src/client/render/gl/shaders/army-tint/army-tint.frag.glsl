#version 300 es
precision highp float;
precision highp usampler2D;

// SovNation living army, seen from afar: the body each army makes, in its
// country's own hue, and its soldiers too small to be told apart, as dark all
// together as they are up close (lay.frag). It goes from one step of the
// troops to the next with the game's ticks, so a paused game stands still.
//
// The troops key G moves are drawn over it as soldiers (army-march); dust
// rises where they land (uRings).

//#shade
//#body
//#ink

uniform float uBlock; // side of a pixel of dust, in tiles
uniform vec4 uRings[RINGS]; // x, y, radius (tiles), strength
uniform int uRingCount;

in vec2 vTile;
out vec4 fragColor;

// The dust running out over pixel `t` (0..1).
float dustAt(vec2 t) {
  float light = 0.0;
  for (int i = 0; i < uRingCount; i++) {
    vec4 r = uRings[i];
    float d = abs(distance(t, r.xy) - r.z);
    float w = max(1.5 * uBlock, r.z * 0.16);
    light = max(light, r.w * (1.0 - smoothstep(0.0, w, d)));
  }
  return light;
}

float bayer4(ivec2 p) {
  int x = p.x & 3;
  int y = p.y & 3;
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[y * 4 + x]) + 0.5) / 16.0;
}

const vec3 DUST = vec3(0.86, 0.8, 0.68);

void main() {
  ivec2 t = ivec2(floor(vTile));
  ivec2 size = textureSize(uTiles, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) discard;
  uint owner = texelFetch(uTiles, t, 0).r & OWNER;
  if (owner == 0u) discard;

  if (uRingCount > 0) {
    vec2 block = floor(vec2(t) / uBlock);
    float dust = 0.7 * dustAt((block + 0.5) * uBlock);
    if (dust > bayer4(ivec2(block))) {
      fragColor = vec4(DUST, 0.4);
      return;
    }
  }

  float dark = shadeAt(t, owner);
  if (dark <= 0.004) discard;
  float thick = thickOf(levelOf(bodyAt(vec2(t) + 0.5, dark, 0.0)));
  vec4 c = vec4(inkOf(owner, 1), thick);
  c = laid(c, inkOf(owner, 0), float(SOLDIER) * float(COVER) * pow(dark, float(COVER_BEND)));
  if (uMine != 0u && owner == uMine) {
    // Champagne light over my army for a moment after H.
    fragColor = vec4(mix(c.rgb, vec3(0.95, 0.86, 0.62), uFocus), c.a);
    return;
  }
  fragColor = vec4(c.rgb, c.a * (1.0 - 0.5 * uFocus));
}
