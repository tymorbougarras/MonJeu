#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

// Seen from afar, the coast round a port under embargo is taped off: a chain
// of dashes on the water a little way out, bordeaux and cream. From closer the boom itself shows
// (places/Influences.ts).
uniform usampler2D uTiles;
uniform usampler2D uTerrain;
uniform uint uTarget;
uniform float uPixel;   // side of one drawn pixel, tiles
uniform vec2 uPort;
uniform vec2 uReach;    // tiles from the port: what stays, how far it is now
uniform float uLeft;    // 0..1, what is left of the part beyond what stays
uniform float uAlpha;

in vec2 vWorld;
out vec4 fragColor;

const vec3 CREAM = vec3(0.95, 0.9, 0.82);
const vec3 WINE = vec3(0.56, 0.16, 0.26);

bool landAt(vec2 at, out bool theirs) {
  ivec2 t = ivec2(floor(at));
  ivec2 size = textureSize(uTiles, 0);
  theirs = false;
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) return true;
  theirs = (texelFetch(uTiles, t, 0).r & uint(OWNER_MASK)) == uTarget;
  return (texelFetch(uTerrain, t, 0).r & 128u) != 0u;
}

float dice(vec2 c) {
  uvec2 q = uvec2(ivec2(c) + 65536);
  uint h = q.x * 0x9E3779B1u + q.y * 0x85EBCA77u;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) & 0xffffu) / 65535.0;
}

void main() {
  vec2 px = floor(vWorld / uPixel);
  vec2 at = (px + 0.5) * uPixel;
  float far = distance(at, uPort) + 1.5 * sin(at.x * 0.5) * cos(at.y * 0.4);
  if (far > uReach.y) discard;
  if (far > uReach.x && dice(px) > uLeft) discard;
  bool theirs;
  if (landAt(at, theirs)) discard;
  // Two drawn pixels wide, two off the coast: nobody's shore is closer.
  bool near = false;
  for (int i = 0; i < 16; i++) {
    vec2 way = vec2(cos(float(i) * 0.3927), sin(float(i) * 0.3927)) * uPixel;
    if (landAt(at + way * 1.9, theirs)) discard;
    if (!near && landAt(at + way * 4.0, theirs) && theirs) near = true;
  }
  if (!near) discard;
  vec2 dash = floor(px / 3.0);
  bool pale = mod(dash.x + 2.0 * dash.y, 4.0) < 2.0;
  // Its end shines as it runs along the coast.
  if (uReach.y - far < 2.5 * uPixel && uReach.y > uReach.x + 0.5 && uLeft >= 1.0) pale = true;
  fragColor = vec4(pale ? CREAM : WINE, uAlpha);
}
