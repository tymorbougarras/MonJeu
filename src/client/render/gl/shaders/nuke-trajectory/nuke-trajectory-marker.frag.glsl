#version 300 es
precision highp float;

// Two signs along a bomb's way, drawn in pixels: a diamond where it gets out
// of reach of the defences and back, and a cross where one would stop it.

in vec2 vCell;          // drawn pixels from the middle
flat in float vType;    // 0 = diamond, 1 = cross

uniform float uTime;

out vec4 fragColor;

const vec3 INK = vec3(0.07, 0.03, 0.06);

void main() {
  vec2 c = floor(vCell + 0.5);
  vec2 q = abs(c);
  if (vType < 0.5) {
    float d = q.x + q.y;
    if (d > 4.0) discard;
    vec3 color = d > 3.0 ? INK : d > 1.0 ? vec3(0.97, 0.93, 0.84) : INK;
    fragColor = vec4(color, d > 3.0 ? 0.75 : 1.0);
    return;
  }
  // The cross beats: this is what makes a bomb useless.
  float big = step(0.0, sin(uTime * 7.0));
  float arm = 6.0 + big;
  float line = abs(q.x - q.y);
  float reach = max(q.x, q.y);
  if (reach > arm + 1.0 || line > 2.0) discard;
  if (line > 1.0 || reach > arm) {
    fragColor = vec4(INK, 0.85);
    return;
  }
  fragColor = vec4(line < 0.5 ? vec3(1.0, 0.55, 0.42) : vec3(0.9, 0.16, 0.16), 1.0);
}
