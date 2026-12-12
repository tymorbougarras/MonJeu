#version 300 es
precision highp float;

// A resource region lit while its resource is being placed: a rounded box
// with a soft fill and a breathing champagne rim. Full regions are grey;
// regions where the player already has sites are mauve.

in vec2 vTile;

uniform vec4 uBox;
uniform vec3 uColor;
uniform float uTime;

out vec4 fragColor;

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  vec2 c = (uBox.xy + uBox.zw) * 0.5;
  vec2 b = (uBox.zw - uBox.xy) * 0.5;
  float r = min(min(b.x, b.y) * 0.35, 10.0);
  float d = sdRoundBox(vTile - c, b, r);
  float breathe = 0.75 + 0.25 * sin(uTime * 2.4);
  // Rim and glow in screen pixels, so the box reads at every zoom.
  float px = max(fwidth(d), 1e-4);
  float rim = smoothstep(3.0, 1.0, abs(d) / px) * breathe;
  float fill = d < 0.0 ? 0.2 : 0.0;
  float glow = d > 0.0 ? smoothstep(14.0, 0.0, d / px) * 0.35 * breathe : 0.0;
  float a = max(max(rim * 0.95, fill), glow);
  if (a < 0.003) discard;
  fragColor = vec4(uColor, a);
}
