#version 300 es
precision highp float;
precision highp usampler2D;

// The thread in the map's own pixels: whole and white behind the plane, then
// fainter all along, hardly wider, and in the end a few dots, then nothing.
// Each pixel comes and goes by degrees: nothing in it blinks. No two pieces draw the same pixel: each stops where the next
// begins, across the way the plane went.

in vec2 vWorld;
flat in vec4 vEnds;
flat in vec4 vTimes;
flat in vec4 vLook;

uniform float uPixel;
uniform float uNow;
uniform float uStrength; // 1, less from afar and from near
uniform float uWide;     // 1, less from near
uniform usampler2D uTerrainBytes; // bit 7: land; bits 0-4 of water: how far from land

out vec4 fragColor;

float speck(vec2 at) {
  return fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453);
}

// White on bright water shows more than on anything else.
float discreet(ivec2 tile) {
  uint t = texelFetch(uTerrainBytes, tile, 0).r;
  if ((t & 0x80u) != 0u) return 1.0;
  return mix(0.55, 0.85, clamp(float(t & 0x1fu) / 10.0, 0.0, 1.0));
}

void main() {
  vec2 cell = floor(vWorld / uPixel);
  vec2 p = (cell + 0.5) * uPixel;
  vec2 a = vEnds.xy;
  vec2 b = vEnds.zw;
  float before = dot(p - a, vec2(cos(vLook.x), sin(vLook.x)));
  float after = dot(p - b, vec2(cos(vLook.y), sin(vLook.y)));
  if (before < 0.0 || after >= 0.0) discard;
  float t = before / max(before - after, 1e-4);

  float age = (uNow - mix(vTimes.x, vTimes.y, t)) / vLook.z;
  if (age < 0.0 || age >= 1.0) discard;
  float strength = mix(vTimes.z, vTimes.w, t) * uStrength;

  vec2 way = b - a;
  float across = abs(dot(p - a, vec2(-way.y, way.x))) / max(length(way), 1e-4);
  float grain = speck(cell);
  float wide = max(vLook.w * uWide * mix(1.0, 1.5, age), uPixel) * 0.5;
  // Ragged where it spreads.
  wide *= 1.0 + (grain - 0.5) * age * 0.9;
  float covered = clamp((wide - across) / uPixel + 0.5, 0.0, 1.0);
  // Its pixels go one after the other: dots are left of it, then none.
  float goes = 0.3 + 0.55 * grain;
  float left = 1.0 - smoothstep(goes, goes + 0.15, age);
  // It leaves the engines, it doesn't start all at once.
  float fresh = smoothstep(0.0, 0.012, age);

  float alpha = strength * covered * left * fresh
    * 0.92 * pow(1.0 - age, 1.4) * discreet(ivec2(floor(p)));
  if (alpha <= 0.004) discard;
  fragColor = vec4(1.0, 1.0, 1.0, alpha);
}
