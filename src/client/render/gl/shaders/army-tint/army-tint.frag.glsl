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
// Where the troops key G holds gather (uPool) the shade stays light enough
// for their ranks to be seen on it (army-march), and a little dust rises
// around the spot they get to (uRings).

uniform usampler2D uTiles; // R16UI, owner in the low bits
uniform usampler2D uField; // RGBA16UI: ownerA, prevA<<8|nextA, ownerB, prevB<<8|nextB
uniform float uAlpha;
uniform float uCell;
uniform float uMax;
uniform uint uMine;   // my smallID (0: none)
uniform float uFocus; // 0..1: after H, my army lights up
uniform float uMineAlpha; // uAlpha for my own cells (G moves them faster)
uniform float uBlock; // side of a pixel of dust, in tiles
uniform vec4 uPool; // their ranks: x, y, radius (tiles), strength
uniform vec4 uRings[RINGS]; // x, y, radius (tiles), strength
uniform int uRingCount;

in vec2 vTile;
out vec4 fragColor;

const uint OWNER = uint(OWNER_MASK);

// Whether `owner` holds the middle tile of cell `c`.
bool ownsCell(ivec2 c, uint owner) {
  ivec2 t = ivec2((vec2(c) + 0.5) * uCell);
  ivec2 size = textureSize(uTiles, 0);
  t = clamp(t, ivec2(0), size - 1);
  return (texelFetch(uTiles, t, 0).r & OWNER) == owner;
}

// Darkness 0..1 of `owner` in cell `c`: 0 where it holds the land but has
// no troops, -1 where the cell is someone else's (or the sea).
float cellValue(ivec2 c, uint owner) {
  ivec2 size = textureSize(uField, 0);
  if (c.x < 0 || c.y < 0 || c.x >= size.x || c.y >= size.y) return -1.0;
  uvec4 v = texelFetch(uField, c, 0);
  uint pn;
  if (v.r == owner) pn = v.g;
  else if (v.b == owner) pn = v.a;
  else return ownsCell(c, owner) ? 0.0 : -1.0;
  float prev = float(pn >> 8u) / 255.0;
  float next = float(pn & 255u) / 255.0;
  return mix(prev, next, owner == uMine ? uMineAlpha : uAlpha);
}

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

float bayer4(ivec2 p) {
  int x = p.x & 3;
  int y = p.y & 3;
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[y * 4 + x]) + 0.5) / 16.0;
}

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

  // Bilinear over the four nearest cell centres; a cell where this owner
  // has nothing (another country, the sea) borrows this pixel's own cell,
  // so the shade runs right up to the border instead of fading out.
  vec2 p = (vec2(t) + 0.5) / uCell - 0.5;
  ivec2 c0 = ivec2(floor(p));
  vec2 f = fract(p);
  float own = max(0.0, cellValue(ivec2(floor((vec2(t) + 0.5) / uCell)), owner));
  float v00 = cellValue(c0, owner);
  float v10 = cellValue(c0 + ivec2(1, 0), owner);
  float v01 = cellValue(c0 + ivec2(0, 1), owner);
  float v11 = cellValue(c0 + ivec2(1, 1), owner);
  v00 = v00 < 0.0 ? own : v00;
  v10 = v10 < 0.0 ? own : v10;
  v01 = v01 < 0.0 ? own : v01;
  v11 = v11 < 0.0 ? own : v11;
  float d = mix(mix(v00, v10, f.x), mix(v01, v11, f.x), f.y);
  bool mine = uMine != 0u && owner == uMine;
  if (d <= 0.004) discard;

  // Contrast: a country spread thin stays light, a packed army reads dark;
  // then 5 dithered steps.
  float g = smoothstep(mine ? 0.02 : 0.04, 0.7, d);
  if (mine && uPool.w > 0.0) {
    float in_ = 1.0 - smoothstep(0.8, 1.3, distance(vec2(t) + 0.5, uPool.xy) / uPool.z);
    g = mix(g, min(g, 0.5), uPool.w * in_);
  }
  float dither = bayer4(t);
  float q = min(1.25, floor(g * 4.0 + dither) / 4.0);
  if (q <= 0.0) discard;
  if (mine) {
    // Champagne light over my army while G is held, dark otherwise.
    vec3 lit = vec3(0.95, 0.86, 0.62);
    fragColor = vec4(lit * uFocus, uMax * q * (1.0 + 0.4 * uFocus));
    return;
  }
  fragColor = vec4(0.0, 0.0, 0.0, uMax * q * (0.8 - 0.5 * uFocus));
}
