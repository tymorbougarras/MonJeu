#version 300 es
precision highp float;

// What lives and lies in the seas, seen through the water: the deeper, the more
// of the sea itself goes over it.

in vec2 vAt;
in vec2 vTile;
flat in vec4 vCell;
flat in vec2 vShadow;
flat in float vShow;
flat in float vDry;
flat in float vHigh;
flat in float vRealm;
flat in float vHurt;
flat in float vSpread;
flat in float vLuck;

uniform sampler2D uAtlas;   // R: material * 4, G: light, B: how deep
uniform sampler2D uPaints;  // colours: a material to the right, a realm down
uniform highp usampler2D uTerrain; // the map's own bytes: bit 7 land
uniform float uGrain;       // atlas pixels to a pixel of the screen
uniform float uNow;         // seconds, 0 when nothing may move
uniform float uShade;       // how dark a shadow is, 0 without any

out vec4 outColor;

float dice(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233)) + vLuck * 37.0) * 43758.5453);
}

vec4 cellAt(vec2 at) {
  if (any(lessThan(at, vec2(0.0))) || any(greaterThanEqual(at, vCell.zw))) return vec4(0.0);
  return texelFetch(uAtlas, ivec2(vCell.xy + floor(at)), 0);
}

vec4 flat4(int m, float there) {
  return vec4(texelFetch(uPaints, ivec2(m, 0), 0).rgb * there, there);
}

// Oil and silt: a pixel is reached the sooner, and goes the later, the lower
// its rank.
vec4 spread(int m, float rank, vec2 at) {
  float d = dice(at);
  float grown = 1.0 - exp(-vSpread * 9.0);
  float left = 1.0 - smoothstep(0.35, 1.0, vSpread);
  if (rank > grown || rank + d * 0.55 > left * 1.5) return vec4(0.0);
  if (m == M_SILT) return flat4(m, (0.62 - 0.3 * rank) * (0.4 + 0.6 * left));
  // Small fires here and there on it at first, fewer and fewer.
  float hot = 1.0 - smoothstep(0.08, 0.36, vSpread);
  float beat = floor(uNow * 5.0);
  float row = floor(at.y / 4.0);
  vec2 along = vec2(at.x + floor(dice(vec2(row, 3.0)) * 7.0), at.y);
  vec2 hearth = vec2(floor(along.x / 5.0), row);
  if (rank < 0.7 && dice(hearth) < 0.34 * hot) {
    // A tongue: a few pixels wide, now taller, now lower.
    vec2 off = mod(along, vec2(5.0, 4.0)) - vec2(2.0, 3.0);
    float tall = 1.6 + 2.4 * dice(hearth + beat * 7.0);
    float up = -off.y / tall + abs(off.x) * 0.42;
    if (up < 1.0) {
      vec4 fire = flat4(M_FIRE, 0.95);
      if (up > 0.66) fire.rgb = mix(fire.rgb, vec3(0.66, 0.26, 0.14), 0.75);
      if (up < 0.3) fire.rgb = vec3(0.98, 0.85, 0.52) * fire.a;
      return fire;
    }
  }
  // A film that shines here and there.
  vec4 oil = flat4(m, 0.5 - 0.22 * rank);
  if (d > 0.9) oil.rgb += vec3(0.1, 0.09, 0.14) * oil.a;
  return oil;
}

// Colour and how much of it, premultiplied.
vec4 look(vec2 at) {
  vec4 c = cellAt(at);
  int m = int(c.r * 63.75 + 0.5);
  if (m == 0) return vec4(0.0);
  vec3 paint = texelFetch(uPaints, ivec2(m, int(vRealm)), 0).rgb;
  float light = c.g;
  float there = 1.0 - c.b * (1.0 - vDry);
  if (vHurt > 0.0) {
    float d = dice(floor(at * 0.5)) * 0.6 + dice(floor(at)) * 0.4;
    if (m <= M_TIP) {
      // White first, then overgrown and grey.
      if (d < vHurt) paint = mix(paint, vec3(0.86, 0.85, 0.79), 0.88);
      if (d < vHurt - 1.0) paint = vec3(0.45, 0.44, 0.35);
    } else if (m >= M_WEED && m <= M_BLOOM && d < vHurt) {
      return vec4(0.0);
    }
  }
  if (vSpread >= 0.0) return spread(m, light, floor(at));
  vec3 lit = light <= 0.5 ? paint * mix(vec3(0.42, 0.38, 0.55), vec3(1.0), light * 2.0)
                          : mix(paint, vec3(1.0), (light - 0.5) * 0.9);
  return vec4(lit * there, there);
}

void main() {
  // What is in the water stays in it, whatever the land became.
  if (vHigh < 0.5 && (texelFetch(uTerrain, ivec2(floor(vTile)), 0).r & 128u) != 0u) discard;
  vec4 c;
  if (uGrain > 0.55) {
    float r = uGrain * 0.25;
    c = (look(vAt + vec2(-r, -r)) + look(vAt + vec2(r, -r)) + look(vAt + vec2(-r, r)) + look(vAt + r)) * 0.25;
  } else {
    c = look(vAt);
  }
  if (uShade > 0.0 && c.a < 0.98 && vShadow.x + vShadow.y > 0.0) {
    float s = cellAt(vAt - vShadow).r > 0.0 ? uShade * (1.0 - c.a) : 0.0;
    c += vec4(vec3(0.07, 0.14, 0.22) * s, s);
  }
  if (c.a < 0.01) discard;
  outColor = vec4(c.rgb / c.a, c.a * vShow);
}
