#version 300 es
precision highp float;
precision highp usampler2D;

// Once: the slope of the land (toward the east, toward the north; 0.5 is
// flat), its height, and how much of the texel is land.

uniform sampler2D uAltitude;    // grey, row 0 at the north
uniform usampler2D uTerrain;    // the map's terrain bytes
uniform vec2 uSize;
out vec4 fragColor;

void main() {
  // Row 0 of the result is the north too: it is read with the map's own v.
  vec2 at = gl_FragCoord.xy / uSize;
  vec2 px = 1.2 / uSize;
  float h = textureLod(uAltitude, at, 0.0).r;
  float dx = textureLod(uAltitude, at + vec2(px.x, 0.0), 0.0).r -
             textureLod(uAltitude, at - vec2(px.x, 0.0), 0.0).r;
  float dy = textureLod(uAltitude, at - vec2(0.0, px.y), 0.0).r -
             textureLod(uAltitude, at + vec2(0.0, px.y), 0.0).r;
  ivec2 size = textureSize(uTerrain, 0);
  ivec2 t = ivec2(at * vec2(size));
  float land = 0.0;
  for (int i = 0; i < 4; i++) {
    ivec2 q = clamp(t + ivec2(i & 1, i >> 1), ivec2(0), size - 1);
    land += float(texelFetch(uTerrain, q, 0).r >> 7u) * 0.25;
  }
  // The map's frame is written as land nobody crosses: it is none.
  float edge = min(at.x, 1.0 - at.x);
  if (edge < 0.002 + 0.00054 / min(at.y, 1.0 - at.y) || at.y < 0.03) land = 0.0;
  fragColor = vec4(0.5 + clamp(vec2(dx, dy), -0.5, 0.5), h * step(0.01, land), land);
}
