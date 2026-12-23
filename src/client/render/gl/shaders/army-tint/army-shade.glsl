// The shade of a country's army at rest, for the army-tint shaders: put in
// place of their //#shade line (ArmyTintPass).
uniform usampler2D uTiles; // R16UI, owner in the low bits
uniform usampler2D uField; // RGBA16UI: ownerA, prevA<<8|nextA, ownerB, prevB<<8|nextB
uniform float uAlpha;
uniform float uCell;
uniform float uMax;
uniform uint uMine;   // my smallID (0: none)
uniform float uFocus; // 0..1: after H, my army lights up
uniform float uMineAlpha; // uAlpha for my own cells (G moves them faster)

const uint OWNER = uint(OWNER_MASK);

// Whether `owner` holds the middle tile of cell `c`.
bool ownsCell(ivec2 c, uint owner) {
  ivec2 t = ivec2((vec2(c) + 0.5) * uCell);
  ivec2 size = textureSize(uTiles, 0);
  t = clamp(t, ivec2(0), size - 1);
  return (texelFetch(uTiles, t, 0).r & OWNER) == owner;
}

// The armies of cell `c`; nobody's beyond the map.
uvec4 armiesIn(ivec2 c, ivec2 size) {
  if (c.x < 0 || c.y < 0 || c.x >= size.x || c.y >= size.y) return uvec4(0u);
  return texelFetch(uField, c, 0);
}

bool has(uvec4 armies, uint owner) {
  return armies.r == owner || armies.b == owner;
}

// Darkness 0..1 of `owner` among the armies of cell `c`: 0 where it holds the
// land but has no troops, -1 where the cell is someone else's (or the sea).
float cellValue(uvec4 armies, ivec2 c, ivec2 size, uint owner) {
  if (!has(armies, owner)) {
    if (c.x < 0 || c.y < 0 || c.x >= size.x || c.y >= size.y) return -1.0;
    return ownsCell(c, owner) ? 0.0 : -1.0;
  }
  uint pn = armies.r == owner ? armies.g : armies.a;
  float prev = float(pn >> 8u) / 255.0;
  float next = float(pn & 255u) / 255.0;
  return mix(prev, next, owner == uMine ? uMineAlpha : uAlpha);
}

float bayer4(ivec2 p) {
  int x = p.x & 3;
  int y = p.y & 3;
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[y * 4 + x]) + 0.5) / 16.0;
}

// How thick (0..1) `owner`'s troops stand on its tile `t`.
float thickAt(ivec2 t, uint owner) {
  // Bilinear over the four nearest cell centres; a cell where this owner
  // has nothing (another country, the sea) borrows this pixel's own cell,
  // so the shade runs right up to the border instead of fading out.
  vec2 p = (vec2(t) + 0.5) / uCell - 0.5;
  ivec2 c0 = ivec2(floor(p));
  vec2 f = fract(p);
  ivec2 size = textureSize(uField, 0);
  ivec2 c1 = c0 + 1;
  uvec4 a00 = armiesIn(c0, size);
  uvec4 a10 = armiesIn(ivec2(c1.x, c0.y), size);
  uvec4 a01 = armiesIn(ivec2(c0.x, c1.y), size);
  uvec4 a11 = armiesIn(c1, size);
  // Most of the land is far from any troops: nothing more to look up there.
  if (!has(a00, owner) && !has(a10, owner) && !has(a01, owner) && !has(a11, owner)) {
    return 0.0;
  }
  float v00 = cellValue(a00, c0, size, owner);
  float v10 = cellValue(a10, ivec2(c1.x, c0.y), size, owner);
  float v01 = cellValue(a01, ivec2(c0.x, c1.y), size, owner);
  float v11 = cellValue(a11, c1, size, owner);
  // This pixel's own cell is the nearest of the four.
  float own = f.y < 0.5 ? (f.x < 0.5 ? v00 : v10) : (f.x < 0.5 ? v01 : v11);
  own = max(0.0, own);
  v00 = v00 < 0.0 ? own : v00;
  v10 = v10 < 0.0 ? own : v10;
  v01 = v01 < 0.0 ? own : v01;
  v11 = v11 < 0.0 ? own : v11;
  float d = mix(mix(v00, v10, f.x), mix(v01, v11, f.x), f.y);
  bool mine = uMine != 0u && owner == uMine;
  if (d <= 0.004) return 0.0;

  // Contrast: a country spread thin stays light, a packed army reads dark.
  return smoothstep(mine ? 0.02 : 0.04, 0.7, d);
}

// How dark (0..1.25, times uMax) they make it: 5 dithered steps.
float shadeAt(ivec2 t, uint owner) {
  float g = thickAt(t, owner);
  return g <= 0.0 ? 0.0 : min(1.25, floor(g * 4.0 + bayer4(t)) / 4.0);
}
