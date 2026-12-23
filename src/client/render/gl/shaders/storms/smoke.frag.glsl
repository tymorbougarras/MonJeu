#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

// The smoke that hangs over all the land a forest fire closes, not only where
// it burns: long wisps low over the ground, that go with the wind, a dim
// haze between them, and a spark here and there. Not over the water.

#include_storm

uniform usampler2D uTerrain;  // R8UI, the engine's bytes: 128 for land

out vec4 fragColor;

const uint LAND = 128u;
const vec3 WISP = vec3(0.76, 0.735, 0.71);
const vec3 HAZE = vec3(0.6, 0.57, 0.54);
// By night the fire under it still lights it a little.
const vec3 NIGHT = vec3(0.72, 0.62, 0.6);
const vec3 SPARK = vec3(1.0, 0.62, 0.22);

void main() {
  fragColor = vec4(0.0);
  ivec2 q = ivec2(floor(vAt / uPixel));
  vec2 at = (vec2(q) + 0.5) * uPixel;
  float far = length(at) / uRadius;
  if (far > 1.14) return;
  // The smoke belongs to the map.
  vec2 on = at + uMiddle;
  if ((texelFetch(uTerrain, clamp(ivec2(on), ivec2(0), textureSize(uTerrain, 0) - 1), 0).r & LAND) == 0u) return;
  float along = dot(on, uWay);
  float aside = dot(on, vec2(-uWay.y, uWay.x));
  // Where it is thick for a while, then the wisps in it, that sway.
  vec4 bank = stuff(vec2(along - uTime * 2.4, aside * 1.6), 170.0);
  float d = sieve(q);
  // It frays at the edge of that land, here a little short of it, there a
  // little past: a round patch would be no smoke.
  float rim = smoothstep(1.1, 0.84, far + (bank.g - 0.45) * 0.3);
  float sway = (bank.b - 0.5) * 16.0;
  vec4 wisp = stuff(vec2((along - uTime * 5.0) * 0.2, aside + sway), 46.0);
  float thick = (0.62 + 0.5 * (bank.r - 0.5)) * rim * uStrength;
  float line = 1.0 - abs(wisp.b - 0.5) * 7.0;
  float v = line * 0.6 + wisp.r * 0.5 + thick - 1.0;
  if (uPixel < 1.5 && uTime > 0.0) {
    // A spark that rises, one to a cell now and then.
    ivec2 up = ivec2(floor((on - uWay * floor(uTime * 12.0) / 12.0 * 9.0) / uPixel));
    if (hash(up) < 0.0011 * uStrength) {
      fragColor = vec4(SPARK, 0.9);
      return;
    }
  }
  vec3 light = mix(NIGHT, vec3(1.0), uDay);
  if (v > 0.12 * d) {
    fragColor = vec4(WISP * light, v > 0.3 ? 0.46 : 0.32);
    return;
  }
  float haze = floor(thick * 1.9 + d) / 2.0;
  fragColor = vec4(HAZE * light, 0.27 * haze);
}
