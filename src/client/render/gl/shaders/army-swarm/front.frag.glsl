#version 300 es
precision highp float;
precision highp usampler2D;

// How far the land in view is from the nearest border its country shares with
// another, so that armies draw up along it. A texel a pixel of the ground:
// the way there in pixels (rg, 128 for none), whose land it is (b, the low
// bits of the owner), and whether there is a border at all (a). First the
// borders themselves (uJump 0), then each texel asks those uJump away.
uniform usampler2D uTiles;
uniform sampler2D uFront;
uniform vec4 uWindow; // tiles
uniform int uJump;
//#window

const uint OWNER = uint(OWNER_MASK);
// A river may run along the border: this many tiles of it.
const int WIDE = 3;
out vec4 fragColor;

uint ownerAt(ivec2 t) {
  ivec2 size = textureSize(uTiles, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) return 0u;
  return texelFetch(uTiles, t, 0).r & OWNER;
}

bool borders(ivec2 t, uint owner) {
  for (int k = 0; k < 8; k++) {
    int j = k < 4 ? k : k + 1;
    ivec2 d = ivec2(j % 3 - 1, j / 3 - 1);
    for (int n = 1; n <= WIDE; n++) {
      uint there = ownerAt(t + d * n);
      if (there == owner) break;
      if (there != 0u) return true;
    }
  }
  return false;
}

vec4 told(vec2 way, float whose, bool any) {
  return vec4((way + 128.0) / 255.0, whose, any ? 1.0 : 0.0);
}

void main() {
  ivec2 b = ivec2(gl_FragCoord.xy);
  vec2 from = floor(uWindow.xy / uBlock);
  vec2 block = from + mod(vec2(b) - from, vec2(uRound + 1));
  vec2 end = floor(uWindow.zw / uBlock);
  fragColor = vec4(0.0);
  if (block.x >= end.x || block.y >= end.y) return;
  if (uJump == 0) {
    ivec2 t = ivec2(floor((block + 0.5) * uBlock));
    uint owner = ownerAt(t);
    if (owner == 0u) return;
    fragColor = told(vec2(0.0), float(owner & 255u) / 255.0, borders(t, owner));
    return;
  }
  vec4 me = texelFetch(uFront, b, 0);
  fragColor = me;
  float best = me.a > 0.5 ? length(me.rg * 255.0 - 128.0) : 1e4;
  for (int k = 0; k < 8; k++) {
    int j = k < 4 ? k : k + 1;
    ivec2 d = ivec2(j % 3 - 1, j / 3 - 1) * uJump;
    vec2 at = block + vec2(d);
    if (at.x < from.x || at.y < from.y || at.x >= end.x || at.y >= end.y) continue;
    vec4 it = texelFetch(uFront, (b + d) & uRound, 0);
    if (it.a < 0.5 || it.b != me.b) continue;
    vec2 way = floor(it.rg * 255.0 + 0.5) - 128.0 + vec2(d);
    float far = length(way);
    if (far >= best || max(abs(way.x), abs(way.y)) > 120.0) continue;
    best = far;
    fragColor = told(way, me.b, true);
  }
}
