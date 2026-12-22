#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

// What an influence does to the land of the country that is under it, over
// its fields and roads, under its army, its borders and what stands there.
uniform usampler2D uTiles;
uniform uint uTarget;   // whose land
uniform float uPixel;   // side of one drawn pixel, tiles
uniform float uCalm;    // 1: nothing may flicker
uniform float uConcern; // 1: it is the player's business, 0: that of others
uniform vec2 uMapSize;
uniform int uSunMode;   // as in composite.frag.glsl
uniform vec2 uSun;
uniform float uNightAmbient;
uniform float uAmbient;

in vec2 vWorld;
out vec4 fragColor;

#include_ramp
#include_influence

const float PI = 3.14159265;

// 1 day, 0 night.
float daylightAt(vec2 at) {
  if (uSunMode == 0) {
    return clamp((uAmbient - uNightAmbient) / (1.0 - uNightAmbient), 0.0, 1.0);
  }
  vec2 w = at / uMapSize;
  float lon = w.x * 2.0 * PI - PI;
  float lat = (0.5 - w.y) * PI;
  float cosZ = sin(lat) * sin(uSun.y) + cos(lat) * cos(uSun.y) * cos(lon - uSun.x);
  return floor(clamp((cosZ + 0.32) / 0.24, 0.0, 1.0) * 5.0 + 0.5) / 5.0;
}

// The power is cut: a cold dark, district by district from the capital on.
vec4 cutOff(vec2 at, vec2 px) {
  vec4 cut = texelFetch(uInfluence, ivec2(int(uTarget), 0), 0);
  float reach = texelFetch(uInfluence, ivec2(int(uTarget), 1), 0).x;
  District d = districtOf(at);
  vec2 since = cutTimes(cut, reach, d);
  if (since.x < 0.0) discard;
  float level = uCalm > 0.5 ? step(since.y, 0.0) : cutLevel(since);

  // Lightning runs round the district as it goes.
  bool lively = uCalm < 0.5 && (uConcern > 0.5 || d.seed < 0.33);
  if (since.x < 0.36 && lively && d.edge < uPixel * 0.7) {
    float broken = influenceDice(ivec2(px * 0.34)).x;
    if (broken > 0.2 + since.x * 2.0) {
      return vec4(iceStep(0.2 + since.x * 1.9 + 0.25 * (1.0 - broken)), 0.9);
    }
  }
  // Now and then one of them tries to come back.
  if (lively && since.x > 1.0 && since.y < 0.0) {
    float beat = uInfluenceNow * 0.16 + d.seed * 17.0;
    vec2 luck = influenceDice(ivec2(d.heart) + ivec2(int(floor(beat)) * 7, 0));
    float t = (fract(beat) - luck.x * 0.8) / 0.16;
    if (luck.y > 0.72 && t > 0.0 && t < 0.4) {
      level = t < 0.1 || (t > 0.2 && t < 0.26) ? 0.35 : level;
      if (d.edge < uPixel && influenceDice(ivec2(px)).x > 0.35 + t) {
        return vec4(iceStep(0.45 + t), 0.8);
      }
    }
  }
  if (level <= 0.0) discard;
  // Slate, thick as the wave goes by, then thin enough for the country, its
  // hills and its army to show. By night it is the lights that are missing.
  float a = mix(0.3, 0.45, uConcern);
  if (since.x < 0.9) a = mix(0.45, 0.72, uConcern);
  else a *= mix(0.33, 1.0, daylightAt(at));
  return vec4(0.1, 0.13, 0.235, a * level);
}

void main() {
  vec2 px = floor(vWorld / uPixel);
  vec2 at = (px + 0.5) * uPixel;
  ivec2 t = ivec2(floor(vWorld));
  ivec2 size = textureSize(uTiles, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) discard;
  if ((texelFetch(uTiles, t, 0).r & uint(OWNER_MASK)) != uTarget) discard;
  fragColor = cutOff(at, px);
}
