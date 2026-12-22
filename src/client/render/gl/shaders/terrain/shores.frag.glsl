#version 300 es
precision highp float;

// Whether each tile is land within two tiles of water, for the coastal
// ramparts (coastal-wall.frag.glsl), which stand nowhere else: 1 by the sea
// or a lake, 0.5 along a river. Worked out once per tile (R8), and again only
// where the land changes.

uniform sampler2D uTerrain; // alpha = kind/height tag (ColorUtils.ts)

out vec4 fragColor;

const float TAG_DEEP = 32.0;
const float TAG_SHORE = 64.0;
const float TAG_LAND = 128.0;
// How far from its banks the middle of a river is at most, tiles.
const float NARROW = 3.0;

float tagAt(ivec2 t) {
  ivec2 size = textureSize(uTerrain, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) return 255.0;
  return floor(texelFetch(uTerrain, t, 0).a * 255.0 + 0.5);
}

bool isWaterAt(ivec2 t) { return tagAt(t) < TAG_LAND; }

/** Any water one or two tiles away straight, or one tile away diagonally. */
bool nearShore(ivec2 t) {
  for (int k = 1; k <= 2; k++) {
    if (
      isWaterAt(t + ivec2(-k, 0)) || isWaterAt(t + ivec2(k, 0)) ||
      isWaterAt(t + ivec2(0, -k)) || isWaterAt(t + ivec2(0, k))
    ) return true;
  }
  return
    isWaterAt(t + ivec2(-1, -1)) || isWaterAt(t + ivec2(1, 1)) ||
    isWaterAt(t + ivec2(1, -1)) || isWaterAt(t + ivec2(-1, 1));
}

/** Water too far from any bank to be a river's. */
bool nearSea(ivec2 t) {
  for (int j = -6; j <= 6; j++) {
    for (int i = -6; i <= 6; i++) {
      float tag = tagAt(t + ivec2(i, j));
      if (tag >= TAG_DEEP + NARROW && tag < TAG_SHORE) return true;
    }
  }
  return false;
}

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  float shore = 0.0;
  if (!isWaterAt(t) && nearShore(t)) shore = nearSea(t) ? 1.0 : 0.5;
  fragColor = vec4(shore, 0.0, 0.0, 1.0);
}
