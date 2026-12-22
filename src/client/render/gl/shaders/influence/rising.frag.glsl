#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

// Land that goes back to those it was taken from (influence/rising.ts): their
// colour comes up through the invader's, pixel by pixel, from each hideout on.
uniform usampler2D uTiles;
uniform sampler2D uOrder;   // when each tile of the area goes over; 0: never
uniform sampler2D uPalette;
uniform vec2 uFrom;         // the tile the area begins at
uniform uint uTarget;       // the invader
uniform uint uOther;        // whose land it was
uniform float uPixel;       // side of one drawn pixel, tiles
uniform float uSpread;      // how far it has come
uniform float uLeft;        // 1, down to 0 once it is over
uniform float uAfter;       // seconds since it was over, or -1
uniform float uBeat;        // seconds, for the few pixels that waver; or -1
uniform float uStrength;

// Seconds the land takes to fill once it is won, stays bright, and calms down.
const float WON_IN = 0.45;
const float WON_STAYS = 0.25;
const float WON_GOES = 0.9;

in vec2 vWorld;
out vec4 fragColor;

float dice(ivec2 c, uint salt) {
  uvec2 q = uvec2(c + 65536);
  uint h = q.x * 0x9E3779B1u + q.y * 0x85EBCA77u + salt * 0xC2B2AE3Du;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) & 0xffffu) / 65535.0;
}

float soft(vec2 p) {
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dice(i, 1u), dice(i + ivec2(1, 0), 1u), f.x),
             mix(dice(i + ivec2(0, 1), 1u), dice(i + ivec2(1, 1), 1u), f.x), f.y);
}

void main() {
  ivec2 px = ivec2(floor(vWorld / uPixel));
  vec2 at = (vec2(px) + 0.5) * uPixel;
  ivec2 t = ivec2(floor(at));
  ivec2 cell = t - ivec2(uFrom);
  ivec2 size = textureSize(uOrder, 0);
  if (cell.x < 0 || cell.y < 0 || cell.x >= size.x || cell.y >= size.y) discard;
  float order = texelFetch(uOrder, cell, 0).r;
  if (order == 0.0) discard;
  uint owner = texelFetch(uTiles, t, 0).r & uint(OWNER_MASK);
  // The moment it is theirs again: what was missing comes in at once, bright,
  // then it is land like any other.
  bool home = uAfter >= 0.0 && owner == uOther;
  if (owner != uTarget && !home) discard;

  // Thick near the hideouts, a few pixels where it is only beginning.
  float deep = clamp((uSpread - order) * 2.6, 0.0, 1.0);
  if (deep <= 0.0) discard;
  float grain = dice(px, 7u);
  float clump = soft(at * 0.42) * 0.6 + grain * 0.4;
  // Seven pixels in ten at most: the land is still the invader's.
  float cover = mix(0.24, 0.6, deep) * (home ? 1.0 : uLeft);
  if (home) {
    cover = mix(cover, 1.01, floor(min(uAfter / WON_IN, 1.0) * 5.0) / 5.0);
    if (grain < floor((uAfter - WON_IN - WON_STAYS) / WON_GOES * 6.0) / 6.0) discard;
  }
  if (clump > cover) discard;
  // Here and there one goes out for a moment: they hide.
  if (uBeat >= 0.0 && !home) {
    float own = fract(uBeat * 0.22 + dice(px, 13u));
    if (own < 0.07 && dice(px, 17u) < 0.5) discard;
  }
  float u = (float(uOther) + 0.5) / float(textureSize(uPalette, 0).x);
  vec3 land = texture(uPalette, vec2(u, 0.25)).rgb;
  vec3 edge = texture(uPalette, vec2(u, 0.75)).rgb;
  // Its rim is a shade deeper, so that the patch reads on a near colour.
  float rim = step(cover - 0.09, clump);
  vec3 c = mix(land, edge, rim * 0.55);
  // As quiet as the rest of their land, where the ground shows through.
  c = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, 0.86);
  c *= 0.84 + 0.12 * floor(dice(px / 2, 23u) * 3.0) / 2.0;
  if (home) c = mix(c, vec3(1.0, 0.98, 0.92), 0.28 * step(uAfter, WON_IN + WON_STAYS));
  fragColor = vec4(c, home ? 1.0 : uStrength);
}
