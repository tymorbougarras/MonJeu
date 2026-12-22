#version 300 es
precision highp float;

// First half of the relief (MapPaint.ts), at half the map's size: how hard the
// game says each place is to cross, and where the land is, spread along x.
// lift.frag.glsl spreads it along y and makes mountains of it.

uniform sampler2D uTerrain; // alpha = kind and height (ColorUtils.ts)

out vec4 fragColor;

const float TAG_LAND = 128.0;
const float TAG_BEACH = 160.0;

// Plains, highland and mountain are the three grounds of the rules.
float hardness(float tag) {
  if (tag < TAG_LAND || tag >= TAG_BEACH) return 0.0;
  float m = tag - TAG_LAND;
  return m >= 20.0 ? 1.0 : m >= 10.0 ? 0.42 : max(0.0, m - 6.0) / 44.0;
}

void main() {
  ivec2 size = textureSize(uTerrain, 0);
  ivec2 t = ivec2(gl_FragCoord.xy) * 2;
  float hard = 0.0, land = 0.0;
  float ofHard = 0.0, ofLand = 0.0;
  for (int i = -8; i <= 8; i++) {
    ivec2 q = clamp(t + ivec2(i, i & 1), ivec2(0), size - 1);
    float tag = floor(texelFetch(uTerrain, q, 0).a * 255.0 + 0.5);
    float w = exp(-float(i * i) / 18.0);
    hard += w * hardness(tag);
    ofHard += w;
    float v = exp(-float(i * i) / 2.9);
    land += v * step(TAG_LAND, tag);
    ofLand += v;
  }
  fragColor = vec4(hard / ofHard, land / ofLand, 0.0, 1.0);
}
