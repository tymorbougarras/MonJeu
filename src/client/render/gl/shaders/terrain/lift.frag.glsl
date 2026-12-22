#version 300 es
precision highp float;
precision highp int;

// How high each place stands on the painted map, 0..1 (MapPaint.ts), at half
// the map's size. What rises is what the rules make hard to cross, so that it
// is seen coming; the shape comes from the real mountains where there are
// some, and from ridges of our own where there are none.

uniform sampler2D uHard;     // hard.frag.glsl
uniform sampler2D uAltitude; // R8 with its smaller copies, 0 at sea level
uniform float uEarth;        // 1 when the altitude is there

out vec4 fragColor;

float dice(ivec2 p, int n) {
  uvec2 q = uvec2(p + 4096);
  uint h = q.x * 0x9E3779B1u + q.y * 0x85EBCA77u + uint(n) * 0xC2B2AE3Du;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) >> 8) / 16777216.0;
}

float cloud(vec2 p, int n) {
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dice(i, n), dice(i + ivec2(1, 0), n), f.x),
             mix(dice(i + ivec2(0, 1), n), dice(i + ivec2(1, 1), n), f.x), f.y);
}

// Sharp crests, each with smaller ones on its sides. 0..1
float ridges(vec2 at) {
  float sum = 0.0, all = 0.0, loud = 1.0, on = 1.0;
  for (int k = 0; k < 3; k++) {
    float across = k == 0 ? 20.0 : k == 1 ? 10.0 : 5.0;
    float n = pow(1.0 - abs(cloud(at / across, 31 + k) * 2.0 - 1.0), 2.2);
    sum += loud * n * on;
    on = min(1.0, n * 1.4);
    all += loud;
    loud *= 0.55;
  }
  return clamp((sum / all - 0.05) / 0.73, 0.0, 1.0);
}

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  ivec2 size = textureSize(uHard, 0);
  float hard = 0.0, land = 0.0, ofHard = 0.0, ofLand = 0.0;
  for (int j = -4; j <= 4; j++) {
    vec2 here = texelFetch(uHard, clamp(t + ivec2(0, j), ivec2(0), size - 1), 0).rg;
    float w = exp(-float(j * j) / 4.5);
    hard += w * here.r;
    ofHard += w;
    float v = exp(-float(j * j) / 0.72);
    land += v * here.g;
    ofLand += v;
  }
  hard /= ofHard;
  land /= ofLand;

  float high = 0.0; // the real height, 0..1
  float crest = 0.5; // above or below what is around it
  if (uEarth > 0.5) {
    vec2 uv = gl_FragCoord.xy / vec2(size);
    float a = textureLod(uAltitude, uv, 0.0).r * 6120.0;
    float around = textureLod(uAltitude, uv, 3.3).r * 6120.0;
    high = pow(clamp(a / 4000.0, 0.0, 1.0), 0.7);
    crest = clamp((a - around) / 420.0 + 0.5, 0.0, 1.0);
  }
  float peak = clamp(0.55 * ridges(vec2(t) * 2.0) + 0.6 * (crest - 0.25), 0.0, 1.15);
  float lift = hard * (0.42 + 0.6 * high) * (0.28 + 0.72 * peak);
  // Real mountains that are easily crossed are only hinted at.
  lift += 0.18 * high * crest * (1.0 - hard);
  fragColor = vec4(clamp(lift, 0.0, 1.0) * land, 0.0, 0.0, 1.0);
}
