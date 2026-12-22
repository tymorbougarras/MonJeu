// What the sky's shaders share: the kinds, and how thick a cloud is.
//
// Weather.ts: a shower's kind.
const int FAIR = 0;
const int RAIN = 1;
const int SNOW = 2;
const int STORM = 3;

uniform sampler2D uShapes;  // CloudShapes.ts, one outline below the other
uniform float uPixel;

in vec2 vAt;
flat in vec2 vHalf;
flat in vec4 vLook;
flat in float vDay;
flat in vec2 vMiddle;

#include_sieve

// 0..1 over `at`, tiles from the middle. A weak cloud is a smaller one.
float thickAt(vec2 at) {
  vec2 uv = at / vHalf * 0.5 + 0.5;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return 0.0;
  if (vLook.w > 0.5) uv.x = 1.0 - uv.x;
  float rows = float(SHAPE_H);
  float row = clamp(uv.y * rows, 0.5, rows - 0.5) / rows;
  float v = textureLod(uShapes, vec2(uv.x, (vLook.x + row) / float(SHAPES)), 0.0).r;
  return clamp(v - (1.0 - vLook.y) * 0.75, 0.0, 1.0);
}
