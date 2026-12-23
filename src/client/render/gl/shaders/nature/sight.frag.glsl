#version 300 es
precision highp float;
precision highp int;

// A known place (nature/Sights.ts), in the colours of the year.

uniform sampler2D uSights;   // material, shade
uniform sampler2D uPalette;  // shades of each material across, looks down
uniform float uNow;          // seconds; stands still where nothing moves
uniform int uCoarse;         // 1, 2 or 4: pixels to one of the picture's

#include_season
#include_looks

in vec2 vAt;
flat in vec4 vFrom;
flat in float vBurnt;
flat in float vIsle;
out vec4 fragColor;

void main() {
  ivec2 px = ivec2(vAt) / uCoarse * uCoarse;
  ivec2 of = px - ivec2(vFrom.xy);
  if (of.x < 0 || of.y < 0) discard;
  ivec2 from = uCoarse == 1 ? ivec2(0) : uCoarse == 2
    ? ivec2(0, SIGHTS_H)
    : ivec2(SIGHTS_W / 2, SIGHTS_H);
  vec2 texel = texelFetch(uSights, from + (of + ivec2(vFrom.zw)) / uCoarse, 0).rg;
  int material = int(texel.r * 255.0 + 0.5);
  if (material == 0) discard;
  if (material == M_SHADOW) {
    fragColor = vec4(0.07, 0.09, 0.17, 0.34 * GROWN);
    return;
  }
  int light = int(texel.g * 255.0 + 0.5);
  if (material == M_FALL && uNow > 0.0) {
    // Each thread of water comes down at its own pace.
    float way = dice(ivec2(px.x, 7));
    float run = fract(way + float(px.y) * 0.13 - uNow * (0.8 + 0.5 * way));
    light = clamp(light + (run < 0.34 ? 1 : run < 0.7 ? 0 : -2), 0, SHADES - 1);
  }
  ivec2 tile = px / PX;
  int look = lookOf(northOf(float(px.y) / float(PX)), dice(px / 24));
  vec4 c = texelFetch(uPalette, ivec2(material * SHADES + light, look), 0);
  // Its trees are part of the picture: in winter they keep their last leaves.
  if (c.a < 0.5) c = texelFetch(uPalette, ivec2(material * SHADES + light, LATE), 0);
  if (material < M_WATER) {
    float deep = snowAt(tile);
    if (deep > 0.0) {
      float lies = float(light) + deep * 2.2 - 3.4 + (dice(px) - 0.5) * 0.9;
      c.rgb = mix(c.rgb, SNOW, clamp(lies, 0.0, 0.94));
    }
    // Black where a bomb fell, by blots.
    float black = vBurnt * 1.15 - 0.6 * dice(px / 3) - 0.4 * dice(px);
    c.rgb = mix(c.rgb, vec3(0.13, 0.11, 0.13), black > 0.0 ? 0.72 : vBurnt * 0.4);
  }
  fragColor = vec4(c.rgb, vIsle > 0.5 ? 1.0 : KNOWN);
}
