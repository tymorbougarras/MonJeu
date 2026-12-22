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
// Troops that key G moves run: their dark pixels stream along uFlow toward
// the cursor, with a few bright ones among them, and a ring of light runs
// out from where they land (uRings).

uniform usampler2D uTiles; // R16UI, owner in the low bits
uniform usampler2D uField; // RGBA16UI: ownerA, prevA<<8|nextA, ownerB, prevB<<8|nextB
uniform float uAlpha;
uniform float uCell;
uniform float uMax;
uniform uint uMine;   // my smallID (0: none)
uniform float uFocus; // 0..1: after H, my army lights up
uniform float uMineAlpha; // uAlpha for my own cells (G moves them faster)
uniform sampler2D uFlow;  // RGBA8 per cell: direction (128 = none), amount
uniform int uFlowing;     // whether anything runs
uniform float uClock;     // blocks run so far
uniform float uBlock;     // side of a running pixel, in tiles
uniform float uBright;    // bright comets for each dark one
uniform vec4 uPool; // the pool under the cursor: x, y, radius (tiles), strength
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

float hash(ivec2 p, int k) {
  uint h = uint(p.x) * 374761393u + uint(p.y) * 668265263u + uint(k) * 2246822519u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return float((h ^ (h >> 16u)) & 0xffffu) / 65535.0;
}

// How far (blocks) a comet runs before a new one takes over, and how long
// its tail is.
const float RUN = 18.0;
const int TAIL = 7;

// Where what is on this block now was `back` blocks ago: upstream along
// `dir`, or round the pool under the cursor and from further out.
ivec2 upstream(vec2 block, vec2 dir, vec2 fromPool, float swirl, float back) {
  vec2 line = block + 0.5 - dir * back;
  if (swirl <= 0.0) return ivec2(floor(line));
  float r = max(3.0, length(fromPool));
  float a = -back / r;
  vec2 turned = mat2(cos(a), sin(a), -sin(a), cos(a)) * fromPool;
  vec2 round_ = block + 0.5 - fromPool + turned * (1.0 + 0.35 * back / r);
  return ivec2(floor(round_));
}

// Comets of blocks running that way: how strong this block is (x: a dark
// one, y: a bright one). Two sets take turns, so none stops or jumps back.
vec2 comets(vec2 block, vec2 dir, vec2 fromPool, float swirl, float many) {
  vec2 best = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    float t = uClock / RUN + 0.5 * float(i);
    float ph = fract(t);
    int cycle = int(floor(t)) * 2 + i;
    float w = min(1.0, 2.0 * (1.0 - abs(2.0 * ph - 1.0)));
    for (int k = 0; k < TAIL; k++) {
      float h = hash(
        upstream(block, dir, fromPool, swirl, ph * RUN - float(k)),
        cycle
      );
      float s = w * (1.0 - float(k) / float(TAIL));
      if (h < many) best.x = max(best.x, s);
      else if (h > 1.0 - many * uBright) best.y = max(best.y, s);
    }
  }
  return best;
}

// The light of the rings running out over pixel `t` (0..1).
float ringLight(vec2 t) {
  float light = 0.0;
  for (int i = 0; i < uRingCount; i++) {
    vec4 r = uRings[i];
    float d = abs(distance(t, r.xy) - r.z);
    float w = max(1.5 * uBlock, r.z * 0.16);
    light = max(light, r.w * (1.0 - smoothstep(0.0, w, d)));
  }
  return light;
}

const vec3 LIGHT = vec3(1.0, 0.93, 0.74); // champagne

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

  vec2 block = floor(vec2(t) / uBlock);
  if (uRingCount > 0) {
    float light = ringLight((block + 0.5) * uBlock);
    if (light > bayer4(ivec2(block))) {
      fragColor = vec4(LIGHT, 0.55);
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
  vec3 flow = vec3(0.0);
  float pool = 0.0;
  vec2 fromPool = (block + 0.5) * uBlock - uPool.xy;
  if (mine && uFlowing == 1) {
    vec3 s = texture(uFlow, (vec2(t) + 0.5) / uCell / vec2(textureSize(uFlow, 0))).rgb;
    vec2 dir = s.rg * 2.0 - 1.0;
    float len = length(dir);
    if (len > 0.05) flow = vec3(dir / len, s.b);
    if (uPool.w > 0.0) {
      pool = uPool.w * (1.0 - smoothstep(0.7, 1.1, length(fromPool) / uPool.z));
    }
  }
  if (d <= 0.004 && flow.z < 0.02 && pool < 0.02) discard;

  // Contrast: a country spread thin stays light, a packed army reads dark;
  // then 5 dithered steps.
  float g = smoothstep(mine ? 0.02 : 0.04, 0.7, d);
  float dither = bayer4(t);
  float deep = uMax;
  float run = max(flow.z, pool);
  if (run >= 0.02) {
    float edge = bayer4(ivec2(block));
    vec2 c = comets(
      block, flow.xy, fromPool / uBlock, pool > edge ? 1.0 : 0.0, 0.03 + 0.07 * run
    );
    if (c.y * run > 0.24 + 0.2 * edge) {
      fragColor = vec4(LIGHT, 0.65);
      return;
    }
    // Dark comets, on ground a little lighter than the mass there; the pool
    // itself is dark all over.
    deep = mix(uMax, 0.56, run);
    g = max(mix(g, 0.6 * g, flow.z * (1.0 - pool)), 0.95 * pool) * uMax / deep;
    if (c.x * run > 0.18 + 0.2 * edge) {
      g = 1.0;
      dither = 0.5;
    }
  }
  float q = min(1.25, floor(g * 4.0 + dither) / 4.0);
  if (q <= 0.0) discard;
  if (mine) {
    // Champagne light over my army while G is held, dark otherwise.
    vec3 lit = vec3(0.95, 0.86, 0.62);
    fragColor = vec4(lit * uFocus, deep * q * (1.0 + 0.4 * uFocus));
    return;
  }
  fragColor = vec4(0.0, 0.0, 0.0, uMax * q * (0.8 - 0.5 * uFocus));
}
