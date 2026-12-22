#version 300 es
precision highp float;
precision highp usampler2D;

// SovNation living army: a country's troops darken its own colour where
// they stand. The engine's troop field (cells of CELL tiles) is blended
// between cells (no squares) and between two field steps (uAlpha follows
// game ticks, so a paused game stands still). Pixel-art finish: an ordered
// dither turns the darkness into a few steps of darker pixels, more of them
// where the mass is denser. Black at most uMax opaque over the colour: the
// country's own hue, at most that much darker, never black. Other
// countries' armies read a little lighter than mine; for a moment after H
// (uFocus), mine glows champagne and the others fade.
//
// The troops key G moves are drawn over it as soldiers (army-march); dust
// rises where they land (uRings).

//#shade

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

  float q = shadeAt(t, owner);

  if (q <= 0.0) discard;
  if (uMine != 0u && owner == uMine) {
    // Champagne light over my army while G is held, dark otherwise.
    vec3 lit = vec3(0.95, 0.86, 0.62);
    fragColor = vec4(lit * uFocus, uMax * q * (1.0 + 0.4 * uFocus));
    return;
  }
  fragColor = vec4(0.0, 0.0, 0.0, uMax * q * (0.8 - 0.5 * uFocus));
}
