#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

// Gold that runs along the border of a country with a price on its head
// (influence/glints.ts says where and when). Over the border line itself.
uniform usampler2D uTiles;
uniform sampler2D uBorders; // as in border-stamp.frag.glsl
uniform uint uTarget;
uniform float uPixel;    // side of one drawn pixel, tiles
uniform vec2 uHeart;     // the heart of the country
uniform vec3 uHeads[2];  // angle, way, light (0: none)
uniform vec2 uLaid;      // gold left behind on the line: how far round from
                         // the north, both ways, radians; how much, 0..1
uniform float uTwinkle;  // seconds, for what glitters; below zero: nothing does

in vec2 vWorld;
out vec4 fragColor;

const float PI = 3.14159265;
const vec3 WHITE = vec3(1.0, 0.98, 0.86);
const vec3 LIGHT = vec3(1.0, 0.87, 0.47);
const vec3 GOLD = vec3(0.87, 0.68, 0.29);
/** Drawn pixels behind the head that still shine. */
const float TAIL = 26.0;

float dice(ivec2 c) {
  uvec2 q = uvec2(c + 65536);
  uint h = q.x * 0x9E3779B1u + q.y * 0x85EBCA77u;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) & 0xffffu) / 65535.0;
}

/** The border line of the country is on this tile. */
bool lineAt(ivec2 t) {
  ivec2 size = textureSize(uTiles, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) return false;
  return texelFetch(uBorders, t, 0).r > 0.25 &&
    (texelFetch(uTiles, t, 0).r & uint(OWNER_MASK)) == uTarget;
}

/** ... on this drawn pixel, which may be many tiles from very far: then only
 *  its middle row and column are looked at, a line that crosses it cuts one. */
bool lineOn(vec2 px) {
  if (uPixel <= 1.0) return lineAt(ivec2(floor((px + 0.5) * uPixel)));
  ivec2 from = ivec2(px * uPixel);
  int n = int(uPixel);
  if (n > 4) {
    for (int i = 0; i < n; i++) {
      if (lineAt(from + ivec2(i, n / 2)) || lineAt(from + ivec2(n / 2, i))) return true;
    }
    return false;
  }
  for (int y = 0; y < n; y++) {
    for (int x = 0; x < n; x++) if (lineAt(from + ivec2(x, y))) return true;
  }
  return false;
}

bool isTheirs(vec2 at) {
  return (texelFetch(uTiles, ivec2(at), 0).r & uint(OWNER_MASK)) == uTarget;
}

/** From afar: well inside the country, or out of it, no line is close. Cheap,
 *  for nearly all of the land is. */
bool isAway(vec2 px) {
  if (uPixel < 2.0) return false;
  vec2 at = (px + 0.5) * uPixel;
  float d = 1.6 * uPixel;
  vec2 most = vec2(textureSize(uTiles, 0)) - 1.0;
  bool own = isTheirs(clamp(at, vec2(0.0), most));
  return own == isTheirs(clamp(at + vec2(d, 0.0), vec2(0.0), most)) &&
    own == isTheirs(clamp(at - vec2(d, 0.0), vec2(0.0), most)) &&
    own == isTheirs(clamp(at + vec2(0.0, d), vec2(0.0), most)) &&
    own == isTheirs(clamp(at - vec2(0.0, d), vec2(0.0), most));
}

/** How bright this place is: 1 at a head that runs, 0 where nothing is. */
float shineAt(vec2 at) {
  vec2 d = at - uHeart;
  float r = length(d);
  // A line that runs straight to the heart would light up all at once.
  float bend = 7.0 * sin(r * 0.09) + 4.0 * sin(r * 0.23 + 1.7);
  float a = atan(d.y, d.x) + bend / max(r, 20.0);
  float north = abs(mod(a + 1.5 * PI, 2.0 * PI) - PI);
  float best = north < uLaid.x ? uLaid.y : 0.0;
  for (int i = 0; i < 2; i++) {
    if (uHeads[i].z <= 0.0) continue;
    float turn = (uHeads[i].x - a) * uHeads[i].y;
    turn -= 2.0 * PI * floor((turn + PI) / (2.0 * PI));
    float behind = turn * r / uPixel;
    if (behind < -1.5 || behind > TAIL) continue;
    best = max(best, uHeads[i].z * (1.0 - max(behind, 0.0) / TAIL));
  }
  return best;
}

void main() {
  vec2 px = floor(vWorld / uPixel);
  float shine = shineAt((px + 0.5) * uPixel);
  if (shine <= 0.0) discard;
  float luck = dice(ivec2(px));
  // It breaks up into grains as it goes.
  if (shine < 0.6 && luck > shine * 1.66) discard;
  if (isAway(px)) discard;
  bool line = lineOn(px);
  if (!line) {
    // As thick again on its own side, thinner sooner.
    if (luck > shine * 1.5 - 0.25) discard;
    if ((texelFetch(uTiles, ivec2(vWorld), 0).r & uint(OWNER_MASK)) != uTarget) discard;
    bool near = lineOn(px + vec2(1, 0)) || lineOn(px - vec2(1, 0)) ||
      lineOn(px + vec2(0, 1)) || lineOn(px - vec2(0, 1));
    if (!near) discard;
  }
  vec3 c = shine > 0.88 ? WHITE : shine > 0.66 ? LIGHT : GOLD;
  if (uTwinkle >= 0.0 && fract(luck * 13.0 + uTwinkle * 0.9) < 0.12) c = WHITE;
  if (!line && shine <= 0.88) c *= 0.86;
  fragColor = vec4(c, 1.0);
}
