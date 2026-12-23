#version 300 es
precision highp float;

// The thread in the map's own pixels: thin and white behind the plane, wider
// and thinner as it grows old. Each pixel comes and goes by degrees: nothing
// in it blinks. No two pieces draw the same pixel: each stops where the next
// begins, across the way the plane went.

in vec2 vWorld;
flat in vec4 vEnds;
flat in vec4 vTimes;
flat in vec4 vLook;

uniform float uPixel;
uniform float uNow;
uniform float uStrength; // 1, less from afar

out vec4 fragColor;

float speck(vec2 at) {
  return fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453);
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
  float wide = max(vLook.w * mix(1.0, 2.4, age * age), uPixel) * 0.5;
  // Ragged where it spreads.
  wide *= 1.0 + (grain - 0.5) * age * 0.9;
  float covered = clamp((wide - across) / uPixel + 0.5, 0.0, 1.0);
  // Some of its pixels go before the others.
  float left = 1.0 - smoothstep(0.35 + 0.35 * grain, 1.0, age);
  // It leaves the engines, it doesn't start all at once.
  float fresh = smoothstep(0.0, 0.03, age);

  float alpha = strength * covered * left * fresh
    * mix(0.95, 0.5, smoothstep(0.0, 0.8, age));
  if (alpha <= 0.004) discard;
  fragColor = vec4(1.0, 1.0, 1.0, alpha);
}
