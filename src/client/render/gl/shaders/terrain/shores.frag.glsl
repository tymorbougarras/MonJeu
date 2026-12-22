#version 300 es
precision highp float;

// Whether each tile is land within two tiles of water, for the coastal
// ramparts (coastal-wall.frag.glsl), which stand nowhere else. Worked out
// once per tile (R8), and again only where the land changes.

uniform sampler2D uTerrain; // alpha = kind/height tag (ColorUtils.ts)

out vec4 fragColor;

const float TAG_LAND = 128.0;

bool isWaterAt(ivec2 t) {
  ivec2 size = textureSize(uTerrain, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) return false;
  return texelFetch(uTerrain, t, 0).a * 255.0 + 0.5 < TAG_LAND;
}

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

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  fragColor = vec4(!isWaterAt(t) && nearShore(t) ? 1.0 : 0.0, 0.0, 0.0, 1.0);
}
