#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

// Every plant of the Earth, a pixel at a time: a table says which few plants
// may cover this one (nature/Lattice.ts), the nearest to the south first; the
// first that does is drawn. It is drawn once, for the cache (land.frag.glsl).

uniform usampler2D uLayout;  // two texels to a pixel, four plants in each
uniform usampler2D uPlots;   // the picture on each plot + 1
uniform sampler2D uAtlas;    // material, shade
uniform sampler2D uPalette;  // shades of each material across, looks down
uniform float uNow;
uniform int uCoarse;         // 1, 2 or 4: pixels to one of the picture's

#include_season

in vec2 vAt;
out vec4 fragColor;

const int SUMMER = 0;
const int SPRING = 1;
const int AUTUMN = 2;
const int LATE = 3;
const int BARE = 4;
const int DRY = 5;
const vec3 SNOW = vec3(0.90, 0.94, 0.98);
// A wood in winter from afar: a haze over the land, no needles and no twigs.
const vec4 WHITE_WOOD = vec4(0.74, 0.80, 0.86, 0.62);
const vec4 BARE_WOOD = vec4(0.34, 0.27, 0.24, 0.34);

float dice(ivec2 p) {
  uvec2 q = uvec2(p + 65536);
  uint h = q.x * 0x9E3779B1u + q.y * 0x85EBCA77u;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) >> 8) / 16777216.0;
}

// What the year has made of a plant; `luck` puts it a little early or late.
int lookOf(float north, float luck) {
  if (uPolar < 0.5) return SUMMER;
  float away = abs(north);
  float year = fract(uSeason + (north > 0.0 ? 0.0 : 0.5) + (luck - 0.5) * 0.09);
  if (away < 29.0) {
    // Between the tropics there is only a season without rain.
    return away > 5.0 && (year < 0.24 || year > 0.88) ? DRY : SUMMER;
  }
  // Further north, winter is longer.
  float far = smoothstep(35.0, 62.0, away) * 0.07;
  if (year < 0.19 + far || year > 0.93 - far) return BARE;
  if (year < 0.33 + far) return SPRING;
  if (year < 0.70 - far) return SUMMER;
  return year < 0.86 - far ? AUTUMN : LATE;
}

void main() {
  ivec2 px = ivec2(vAt);
  if (uCoarse > 1) px = px / uCoarse * uCoarse;
  ivec2 at = ivec2(px.x % TURN_W, px.y % TURN_H);
  uvec4 near = texelFetch(uLayout, ivec2(at.x * 2, at.y), 0);
  uvec4 back = texelFetch(uLayout, ivec2(at.x * 2 + 1, at.y), 0);
  bool shade = false;
  for (int k = 0; k < 8; k++) {
    uint code = k < 4 ? near[k] : back[k - 4];
    if (code == 0u) break;
    ivec2 of = ivec2(int(code & 31u), int((code >> 5) & 31u));
    ivec2 foot = px - of + ivec2(FOOT_X, FOOT_Y);
    if (foot.x < 0 || foot.y < 0) continue;
    ivec2 plot = (code & 1024u) != 0u
      ? foot / ivec2(27, 24) + ivec2(0, ROWS)
      : foot / ivec2(9, 8);
    int picture = int(texelFetch(uPlots, plot, 0).r) - 1;
    if (picture < 0) continue;
    ivec2 cell = ivec2(picture % COLS, picture / COLS) * ivec2(CELL_W, CELL_H);
    ivec2 from = uCoarse == 1 ? ivec2(0) : uCoarse == 2
      ? ivec2(0, ATLAS_H)
      : ivec2(ATLAS_W / 2, ATLAS_H);
    vec2 texel = texelFetch(uAtlas, from + (cell + of) / uCoarse, 0).rg;
    int material = int(texel.r * 255.0 + 0.5);
    if (material == 0) continue;
    if (material == M_SHADOW) {
      shade = true;
      continue;
    }
    int light = int(texel.g * 255.0 + 0.5);
    // From afar a wood is one calm mass.
    if (uCoarse == 4) light = (light + 3) / 2;
    float luck = dice(plot);
    float row = float(foot.y) / float(PX);
    int look = lookOf(northOf(row), luck);
    if (material == M_EMBER) {
      // It glows, now here, now there.
      light = (light + int(uNow * 5.0 + dice(px) * 6.0)) % 5;
    }
    vec4 c = texelFetch(uPalette, ivec2(material * SHADES + light, look), 0);
    float deep = snowAt(ivec2(foot.x / PX, int(row)));
    if (uCoarse > 1 && material != M_EMBER) {
      if (c.a < 0.5) {
        fragColor = deep > 0.0 ? WHITE_WOOD : BARE_WOOD;
        return;
      }
      if (deep > 0.0) {
        fragColor = WHITE_WOOD;
        fragColor.rgb = mix(c.rgb, fragColor.rgb, 0.72 + 0.05 * float(light));
        return;
      }
    }
    // Leaves that have fallen.
    if (c.a < 0.5) continue;
    if (deep > 0.0 && material != M_EMBER) {
      // On what faces the sky, a little on the rest.
      float lies = float(light) + deep * 2.2 - 3.4 + (dice(px) - 0.5) * 0.9;
      c.rgb = mix(c.rgb, SNOW, clamp(lies, 0.0, 0.94));
    }
    if (shade) c.rgb *= 0.86;
    fragColor = vec4(c.rgb, 1.0);
    return;
  }
  // Under a white wood seen from afar there are only more needles.
  if (shade && uCoarse > 1 && snowAt(px / PX) > 0.0) shade = false;
  fragColor = shade ? vec4(0.07, 0.09, 0.17, 0.34) : vec4(0.0);
}
