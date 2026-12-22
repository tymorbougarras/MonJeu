#version 300 es
precision highp float;
precision highp usampler2D;

// Shell holes, dust and trenches (WarScars.ts), and a border that has
// lost some of its pixels. Small and grey brown: never a patch, and never a
// darker shade of the country's colour, which is its army.

uniform usampler2D uMarks;  // R8UI, the marks of every square
uniform sampler2D uBorder;  // R: 0.5 on a border, 1 on one that is pointed at
uniform float uPixel;
uniform float uClear;       // 0..1, less from afar

in vec2 vTile;
flat in ivec2 vFirst;
flat in ivec2 vSlot;
flat in float vWorn;
flat in float vDay;
out vec4 fragColor;

// Earth of ramp.ts, a little greyer, and never darker than its third shade:
// that would read as an army.
const vec3 LIGHT = vec3(0.925, 0.847, 0.690);
const vec3 DUST = vec3(0.745, 0.647, 0.506);
const vec3 DUG = vec3(0.541, 0.459, 0.376);

float hash(ivec2 p) {
  uint h = uint(p.x) * 0x9E3779B1u + uint(p.y) * 0x85EBCA77u;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) >> 8) / 16777216.0;
}

void main() {
  // Whole pixels of the map's own size, a tile or a part of one.
  vec2 at = (floor(vTile / uPixel) + 0.5) * uPixel;
  ivec2 tile = clamp(ivec2(floor(at)), vFirst, vFirst + CELL - 1);
  vec4 c = vec4(0.0);

  float line = texelFetch(uBorder, tile, 0).r;
  if (line > 0.25) {
    // The border itself: some of it is gone, never where one points.
    if (line < 0.75 && hash(tile) < (vWorn - 0.2) * 0.6) c = vec4(DUST, 0.7);
  } else {
    uint b = texelFetch(uMarks, vSlot + tile - vFirst, 0).r;
    int mark = int(b & 15u);
    float seen = min(1.0, (vWorn * 16.0 - float(b >> 4u)) * 0.5);
    if (mark == 0 || seen <= 0.0) discard;
    // Where in its tile: the far side of what is dug catches the sun.
    vec2 in_ = at - vec2(tile);
    bool sunny = uPixel < 0.75 && in_.x + in_.y > 1.2;
    if (mark == 1) c = vec4(DUST, 0.26);
    else if (mark == 2) c = vec4(DUG, 0.85);
    else if (mark == 3) c = vec4(DUG, 0.6);
    else if (mark == 4) c = vec4(LIGHT, 0.5);
    else if (mark == 5) c = sunny ? vec4(DUST, 0.7) : vec4(DUG, 0.9);
    else c = vec4(LIGHT, 0.3);
    c.a *= floor(seen * 2.0 + 0.99) / 2.0;
  }
  if (c.a <= 0.0) discard;
  fragColor = vec4(c.rgb * mix(0.45, 1.0, vDay), c.a * uClear);
}
